/**
 * Lazy WASM Codec Adapter Registry (MozJPEG, JPEG XL, libheif, TIFF)
 * + Smart Compression Engine helpers (Módulo 2) & Runtime Diagnostics / Telemetry (Módulo 18).
 *
 * 100% local, zero mandatory external network requests:
 * - Loads WASM adapters strictly on demand via dynamic `import()` or custom loader callbacks.
 * - Detects `SharedArrayBuffer` & `crossOriginIsolated` for multi-threaded WASM with automatic
 *   single-thread fallback.
 * - Supports `AbortSignal` cancellation, `CacheStorage` versioned WASM binary caching,
 *   `requestIdleCallback` preloading, and clean local fallbacks.
 */

import { encodeTIFF, decodeTIFF } from './tiff.js';

export class CodecUnavailableError extends Error {
  /**
   * @param {string} codecId
   * @param {string} message
   */
  constructor(codecId, message) {
    super(message);
    this.name = 'CodecUnavailableError';
    this.code = 'WASM_ADAPTER_NOT_LOADED';
    this.codecId = codecId;
  }
}

/**
 * Detect browser / worker / Node runtime capabilities (Módulo 18 #436, #437, #444, #445).
 */
export function detectRuntimeCapabilities() {
  const crossOriginIsolated =
    typeof globalThis.crossOriginIsolated === 'boolean' ? globalThis.crossOriginIsolated : false;
  const sharedArrayBuffer = typeof SharedArrayBuffer !== 'undefined';
  const multiThreadWasm = sharedArrayBuffer && (crossOriginIsolated || typeof process !== 'undefined');

  return {
    sharedArrayBuffer,
    crossOriginIsolated,
    multiThreadWasm,
    threads: multiThreadWasm
      ? Math.max(1, globalThis.navigator?.hardwareConcurrency || 4)
      : 1,
    offscreenCanvas: typeof OffscreenCanvas !== 'undefined',
    webgpu: Boolean(globalThis.navigator?.gpu),
    compressionStream: typeof CompressionStream !== 'undefined',
    cacheStorage: typeof caches !== 'undefined',
    opfs: Boolean(globalThis.navigator?.storage?.getDirectory),
    fileSystemAccess: typeof globalThis.showSaveFilePicker === 'function'
  };
}

/**
 * Fetch and cache a WASM binary in `CacheStorage` with version key (Módulo 18 #442).
 * @param {string} url
 * @param {{ cacheVersion?: string, signal?: AbortSignal, fetchFn?: typeof fetch }} [options]
 * @returns {Promise<ArrayBuffer>}
 */
export async function loadCachedWasmBinary(
  url,
  { cacheVersion = 'v1', signal, fetchFn = globalThis.fetch } = {}
) {
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const cacheName = `pixlim-wasm-${cacheVersion}`;
  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(cacheName);
      const hit = await cache.match(url);
      if (hit) return hit.arrayBuffer();
      const res = await fetchFn(url, { signal });
      if (!res.ok) throw new Error(`Failed to fetch WASM (${res.status}): ${url}`);
      await cache.put(url, res.clone());
      return res.arrayBuffer();
    } catch (err) {
      if (err?.name === 'AbortError') throw err;
    }
  }

  if (typeof fetchFn !== 'function') {
    throw new Error(`fetch unavailable to load WASM from ${url}`);
  }
  const res = await fetchFn(url, { signal });
  if (!res.ok) throw new Error(`Failed to fetch WASM (${res.status}): ${url}`);
  return res.arrayBuffer();
}

async function canvasEncodeFallback(image, mimeType, quality = 0.85) {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(image.width, image.height);
    const ctx = canvas.getContext('2d');
    const imgData = new ImageData(
      new Uint8ClampedArray(image.data),
      image.width,
      image.height
    );
    ctx.putImageData(imgData, 0, 0);
    const blob = await canvas.convertToBlob({ type: mimeType, quality });
    if (blob && blob.type === mimeType) {
      return new Uint8Array(await blob.arrayBuffer());
    }
  }
  return null;
}

async function nativeBitmapDecodeFallback(bytes, mimeType) {
  if (typeof createImageBitmap === 'function' && typeof OffscreenCanvas !== 'undefined') {
    const blob = new Blob([bytes], { type: mimeType });
    const bmp = await createImageBitmap(blob);
    try {
      const canvas = new OffscreenCanvas(bmp.width, bmp.height);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(bmp, 0, 0);
      const imgData = ctx.getImageData(0, 0, bmp.width, bmp.height);
      return { width: bmp.width, height: bmp.height, data: imgData.data };
    } finally {
      if (typeof bmp.close === 'function') bmp.close();
    }
  }
  return null;
}

export class CodecRegistry {
  constructor() {
    /** @type {Map<string, any>} */
    this.adapters = new Map();
    /** @type {Map<string, Promise<any>>} */
    this.loadingPromises = new Map();
    /** @type {Map<string, any>} */
    this.instances = new Map();

    this._registerDefaults();
  }

  _registerDefaults() {
    // 1. MozJPEG (Progressive JPEG + Chroma Subsampling 4:4:4 / 4:2:2 / 4:2:0)
    this.register('mozjpeg', {
      mimeType: 'image/jpeg',
      extensions: ['jpg', 'jpeg'],
      moduleUrl: null,
      supportsMultiThread: false,
      fallbackEncode: async (image, options = {}) => {
        const qualityNorm = Math.max(0.01, Math.min(1, (options.quality ?? 82) / 100));
        const encoded = await canvasEncodeFallback(image, 'image/jpeg', qualityNorm);
        if (encoded) return { bytes: encoded, mimeType: 'image/jpeg' };
        throw new CodecUnavailableError(
          'mozjpeg',
          'MozJPEG WASM adapter is not configured and OffscreenCanvas JPEG fallback is unavailable in this environment.'
        );
      },
      fallbackDecode: async (bytes) => {
        const decoded = await nativeBitmapDecodeFallback(bytes, 'image/jpeg');
        if (decoded) return decoded;
        throw new CodecUnavailableError('mozjpeg', 'JPEG decode unavailable without browser Canvas or MozJPEG WASM.');
      }
    });

    // 2. JPEG XL (libjxl WASM)
    this.register('jxl', {
      mimeType: 'image/jxl',
      extensions: ['jxl'],
      moduleUrl: null,
      supportsMultiThread: true,
      fallbackEncode: async (image, options = {}) => {
        const qualityNorm = Math.max(0.01, Math.min(1, (options.quality ?? 80) / 100));
        // Try native JXL if browser ever exposes it
        const nativeJxl = await canvasEncodeFallback(image, 'image/jxl', qualityNorm);
        if (nativeJxl) return { bytes: nativeJxl, mimeType: 'image/jxl' };

        if (options.allowFormatFallback) {
          const avifOrWebp =
            (await canvasEncodeFallback(image, 'image/avif', qualityNorm)) ||
            (await canvasEncodeFallback(image, 'image/webp', qualityNorm));
          if (avifOrWebp) {
            return { bytes: avifOrWebp, mimeType: 'image/webp' };
          }
        }
        throw new CodecUnavailableError(
          'jxl',
          'JPEG XL (libjxl) WASM module is not loaded. Register a libjxl WASM loader or enable allowFormatFallback.'
        );
      },
      fallbackDecode: async (bytes) => {
        const native = await nativeBitmapDecodeFallback(bytes, 'image/jxl');
        if (native) return native;
        throw new CodecUnavailableError(
          'jxl',
          'JPEG XL decoding requires libjxl WASM in browsers without native image/jxl support.'
        );
      }
    });

    // 3. libheif (HEIC / HEIF decoder for iPhone/iOS photos)
    this.register('libheif', {
      mimeType: 'image/heic',
      extensions: ['heic', 'heif'],
      moduleUrl: null,
      supportsMultiThread: false,
      fallbackEncode: async () => {
        throw new CodecUnavailableError('libheif', 'HEIC encoding is not available without a libheif WASM encoder.');
      },
      fallbackDecode: async (bytes) => {
        const native = await nativeBitmapDecodeFallback(bytes, 'image/heic');
        if (native) return native;
        throw new CodecUnavailableError(
          'libheif',
          'HEIC/HEIF decoding requires libheif WASM in browsers without native HEIC support.'
        );
      }
    });

    // 4. TIFF (UTIF / WASM + 100% local pure-JS baseline/Deflate fallback)
    this.register('tiff', {
      mimeType: 'image/tiff',
      extensions: ['tif', 'tiff'],
      moduleUrl: null,
      supportsMultiThread: false,
      fallbackEncode: async (image, options = {}) => {
        const bytes = await encodeTIFF(image, options);
        return { bytes, mimeType: 'image/tiff' };
      },
      fallbackDecode: async (bytes) => decodeTIFF(bytes)
    });
  }

  /**
   * Register or override a lazy codec adapter.
   * @param {string} id
   * @param {{
   *   mimeType: string,
   *   extensions?: string[],
   *   moduleUrl?: string | null,
   *   singleThreadModuleUrl?: string | null,
   *   multiThreadModuleUrl?: string | null,
   *   supportsMultiThread?: boolean,
   *   version?: string,
   *   loader?: (ctx: { multiThread: boolean, threads: number, signal?: AbortSignal }) => Promise<any>,
   *   fallbackEncode?: (image: any, options?: any) => Promise<{ bytes: Uint8Array, mimeType: string }>,
   *   fallbackDecode?: (bytes: Uint8Array, options?: any) => Promise<any>
   * }} config
   */
  register(id, config) {
    const existing = this.adapters.get(id) || {};
    this.adapters.set(id, { ...existing, ...config, id });
    this.instances.delete(id);
    this.loadingPromises.delete(id);
  }

  /**
   * Configure URLs or custom loader on an existing adapter without wiping its fallbacks.
   * @param {string} id
   * @param {Record<string, any>} patch
   */
  configure(id, patch) {
    if (!this.adapters.has(id)) {
      throw new Error(`CodecRegistry.configure: unknown codec "${id}"`);
    }
    this.register(id, patch);
  }

  /**
   * List registered adapters and their load state.
   */
  list() {
    return Array.from(this.adapters.values()).map((a) => ({
      id: a.id,
      mimeType: a.mimeType,
      extensions: a.extensions || [],
      loaded: this.instances.has(a.id),
      hasCustomLoader: Boolean(a.loader || a.moduleUrl || a.multiThreadModuleUrl || a.singleThreadModuleUrl),
      supportsMultiThread: Boolean(a.supportsMultiThread)
    }));
  }

  /**
   * Lazily load an adapter instance via dynamic `import()` or custom `loader`,
   * selecting multi-thread or single-thread variant automatically.
   * @param {string} id
   * @param {{ signal?: AbortSignal }} [options]
   * @returns {Promise<any | null>}
   */
  async load(id, { signal } = {}) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const adapter = this.adapters.get(id);
    if (!adapter) {
      throw new Error(`CodecRegistry.load: unknown codec "${id}"`);
    }
    if (this.instances.has(id)) {
      return this.instances.get(id);
    }
    if (this.loadingPromises.has(id)) {
      return this.loadingPromises.get(id);
    }

    const caps = detectRuntimeCapabilities();
    const useMultiThread = Boolean(adapter.supportsMultiThread && caps.multiThreadWasm);
    const chosenUrl = useMultiThread
      ? adapter.multiThreadModuleUrl || adapter.moduleUrl
      : adapter.singleThreadModuleUrl || adapter.moduleUrl;

    if (!adapter.loader && !chosenUrl) {
      return null;
    }

    const promise = (async () => {
      try {
        let mod;
        if (adapter.loader) {
          mod = await adapter.loader({
            multiThread: useMultiThread,
            threads: useMultiThread ? caps.threads : 1,
            signal
          });
        } else {
          mod = await import(chosenUrl);
        }
        const instance = mod?.default && typeof mod.default === 'object' ? mod.default : mod;
        if (signal?.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        this.instances.set(id, instance);
        return instance;
      } finally {
        this.loadingPromises.delete(id);
      }
    })();

    this.loadingPromises.set(id, promise);
    return promise;
  }

  /**
   * Schedule idle preloading of one or more codecs using `requestIdleCallback` (Módulo 18 #435).
   * @param {string[]} codecIds
   */
  preloadOnIdle(codecIds) {
    const schedule =
      typeof globalThis.requestIdleCallback === 'function'
        ? globalThis.requestIdleCallback
        : (cb) => setTimeout(cb, 50);

    return new Promise((resolve) => {
      schedule(async () => {
        const results = {};
        for (const id of codecIds) {
          try {
            results[id] = Boolean(await this.load(id));
          } catch {
            results[id] = false;
          }
        }
        resolve(results);
      });
    });
  }

  /**
   * Encode image data using the requested codec's WASM module, or cleanly fall back when unavailable.
   * Includes local telemetry (`encodeMs`, `throughputMBps`, `fallbackUsed`).
   *
   * @param {string} id
   * @param {{ width: number, height: number, data: Uint8Array | Uint8ClampedArray }} image
   * @param {Record<string, any>} [options]
   * @returns {Promise<{ bytes: Uint8Array, mimeType: string, fallbackUsed: boolean, telemetry: { encodeMs: number, throughputMBps: number } }>}
   */
  async encode(id, image, options = {}) {
    const { signal } = options;
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

    const adapter = this.adapters.get(id);
    if (!adapter) throw new Error(`CodecRegistry.encode: unknown codec "${id}"`);

    const t0 = performance.now();
    const rawMegabytes = (image.width * image.height * 4) / (1024 * 1024);

    let instance = null;
    try {
      instance = await this.load(id, { signal });
    } catch (err) {
      if (err?.name === 'AbortError') throw err;
      instance = null;
    }

    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

    if (instance && typeof instance.encode === 'function') {
      const res = await instance.encode(image, options);
      const bytes = res instanceof Uint8Array ? res : res.bytes || new Uint8Array(res);
      const encodeMs = Math.max(0.01, performance.now() - t0);
      return {
        bytes,
        mimeType: res?.mimeType || adapter.mimeType,
        fallbackUsed: false,
        telemetry: {
          encodeMs,
          throughputMBps: Number(((rawMegabytes / encodeMs) * 1000).toFixed(2))
        }
      };
    }

    if (adapter.fallbackEncode) {
      const fb = await adapter.fallbackEncode(image, options);
      const encodeMs = Math.max(0.01, performance.now() - t0);
      return {
        bytes: fb.bytes,
        mimeType: fb.mimeType || adapter.mimeType,
        fallbackUsed: true,
        telemetry: {
          encodeMs,
          throughputMBps: Number(((rawMegabytes / encodeMs) * 1000).toFixed(2))
        }
      };
    }

    throw new CodecUnavailableError(id, `No WASM encoder or fallback available for "${id}"`);
  }

  /**
   * Decode encoded bytes using the requested codec's WASM module or clean fallback.
   * @param {string} id
   * @param {Uint8Array} bytes
   * @param {Record<string, any>} [options]
   */
  async decode(id, bytes, options = {}) {
    const { signal } = options;
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

    const adapter = this.adapters.get(id);
    if (!adapter) throw new Error(`CodecRegistry.decode: unknown codec "${id}"`);

    const t0 = performance.now();
    let instance = null;
    try {
      instance = await this.load(id, { signal });
    } catch (err) {
      if (err?.name === 'AbortError') throw err;
      instance = null;
    }

    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

    if (instance && typeof instance.decode === 'function') {
      const decoded = await instance.decode(bytes, options);
      const decodeMs = Math.max(0.01, performance.now() - t0);
      return { ...decoded, fallbackUsed: false, telemetry: { decodeMs } };
    }

    if (adapter.fallbackDecode) {
      const decoded = await adapter.fallbackDecode(bytes, options);
      const decodeMs = Math.max(0.01, performance.now() - t0);
      return { ...decoded, fallbackUsed: true, telemetry: { decodeMs } };
    }

    throw new CodecUnavailableError(id, `No WASM decoder or fallback available for "${id}"`);
  }
}

export const codecRegistry = new CodecRegistry();
codecRegistry.register('avif-wasm', { mimeType: 'image/avif', loader: async () => (await import('./wasm-codecs.js')).avif });
codecRegistry.register('webp-lossless', { mimeType: 'image/webp', loader: async () => (await import('./wasm-codecs.js')).webp });
if (typeof location !== 'undefined' && ['http:', 'https:'].includes(location.protocol)) {
  codecRegistry.configure('mozjpeg', { loader: async () => (await import('./wasm-codecs.js')).mozjpeg });
  codecRegistry.configure('libheif', { loader: () => import('./heif.js') });
  codecRegistry.configure('jxl', { loader: async () => (await import('./wasm-codecs.js')).jxl });
}

/* ============================================================================
 * Smart Compression Helpers (Módulo 2)
 * ========================================================================== */

/**
 * Check whether an RGBA image actually contains any non-opaque pixel (alpha < 255) (Módulo 2 #027).
 * @param {{ data: Uint8Array | Uint8ClampedArray }} image
 * @returns {boolean}
 */
export function hasRealTransparency(image) {
  const { data } = image;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 255) return true;
  }
  return false;
}

/**
 * Zero out RGB channels on completely transparent pixels (alpha === 0) so PNG/WebP/QOI
 * compressors achieve higher compression ratios without visual change (Módulo 2 #034).
 * @param {{ width: number, height: number, data: Uint8Array | Uint8ClampedArray }} image
 * @returns {{ width: number, height: number, data: Uint8ClampedArray }}
 */
export function cleanTransparentPixels(image) {
  const out = new Uint8ClampedArray(image.data);
  for (let i = 0; i < out.length; i += 4) {
    if (out[i + 3] === 0) {
      out[i] = 0;
      out[i + 1] = 0;
      out[i + 2] = 0;
    }
  }
  return { width: image.width, height: image.height, data: out };
}

/**
 * Smart format recommender ("Auto Inteligente", Módulo 2 #026, #028):
 * Inspects real transparency, unique color count sample, and browser capabilities.
 * @param {{ width: number, height: number, data: Uint8Array | Uint8ClampedArray }} image
 * @param {{ avif?: boolean, webp?: boolean, jxl?: boolean }} [capabilities]
 * @returns {{ mimeType: string, codec: string, hasAlpha: boolean, isLowColorGraphic: boolean }}
 */
export function recommendSmartFormat(
  image,
  { avif = false, webp = true, jxl = false } = {}
) {
  const hasAlpha = hasRealTransparency(image);
  const totalPixels = image.width * image.height;
  const step = Math.max(1, Math.floor(totalPixels / 4096));
  const seenColors = new Set();

  for (let i = 0; i < totalPixels && seenColors.size <= 256; i += step) {
    const si = i * 4;
    const key =
      ((image.data[si] >> 2) << 18) |
      ((image.data[si + 1] >> 2) << 12) |
      ((image.data[si + 2] >> 2) << 6) |
      (image.data[si + 3] >> 2);
    seenColors.add(key);
  }

  const isLowColorGraphic = seenColors.size <= 128;

  if (isLowColorGraphic && hasAlpha) {
    return {
      mimeType: webp ? 'image/webp' : 'image/png',
      codec: webp ? 'webp-lossless' : 'png8',
      hasAlpha,
      isLowColorGraphic
    };
  }

  if (jxl) {
    return { mimeType: 'image/jxl', codec: 'jxl', hasAlpha, isLowColorGraphic };
  }
  if (avif) {
    return { mimeType: 'image/avif', codec: 'avif', hasAlpha, isLowColorGraphic };
  }
  if (webp) {
    return { mimeType: 'image/webp', codec: 'webp', hasAlpha, isLowColorGraphic };
  }
  return {
    mimeType: hasAlpha ? 'image/png' : 'image/jpeg',
    codec: hasAlpha ? 'png8' : 'mozjpeg',
    hasAlpha,
    isLowColorGraphic
  };
}

/**
 * Guard that prevents emitting an output larger than the original when format didn't need to change
 * ("Nunca gerar arquivo maior que o original", Módulo 2 #040 & #050).
 * @param {{ bytes: Uint8Array, mimeType: string }} original
 * @param {{ bytes: Uint8Array, mimeType: string }} candidate
 * @param {{ allowSameFormatOnly?: boolean }} [options]
 */
export function enforceNeverLarger(
  original,
  candidate,
  { allowSameFormatOnly = false } = {}
) {
  const canKeepOriginal = !allowSameFormatOnly || original.mimeType === candidate.mimeType;
  if (canKeepOriginal && candidate.bytes.length >= original.bytes.length) {
    return { bytes: original.bytes, mimeType: original.mimeType, keptOriginal: true };
  }
  return { bytes: candidate.bytes, mimeType: candidate.mimeType, keptOriginal: false };
}

/**
 * Monthly bandwidth savings simulator (Módulo 2 #044).
 * @param {number} savedBytesPerImage
 * @param {number} monthlyViews
 */
export function simulateBandwidthSavings(savedBytesPerImage, monthlyViews = 10000) {
  const savedBytesTotal = Math.max(0, savedBytesPerImage) * Math.max(0, monthlyViews);
  return {
    savedBytesTotal,
    savedMB: Number((savedBytesTotal / (1024 * 1024)).toFixed(2)),
    savedGB: Number((savedBytesTotal / (1024 * 1024 * 1024)).toFixed(3))
  };
}
