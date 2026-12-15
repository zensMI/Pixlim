/**
 * Local AI Model Cache Manager.
 * Manages WebGPU / ONNX model metadata and weights in Browser Cache Storage
 * with an automatic in-memory fallback for offline / Node / Worker environments.
 * 100% local ES Module, zero external dependencies.
 */

export const DEFAULT_AI_MODELS = [
  {
    id: 'rmbg-1.4',
    name: 'RMBG 1.4 Background Removal',
    task: 'background-removal',
    backend: 'onnx',
    estimatedBytes: 44_200_000
  },
  {
    id: 'blazeface-ultra',
    name: 'BlazeFace Face Detector',
    task: 'smart-crop',
    backend: 'onnx',
    estimatedBytes: 1_250_000
  },
  {
    id: 'u2netp-saliency',
    name: 'U2Net-P Saliency Detector',
    task: 'smart-crop',
    backend: 'onnx',
    estimatedBytes: 4_700_000
  },
  {
    id: 'mobilenet-v3-scene',
    name: 'MobileNetV3 Scene Classifier',
    task: 'scene-classify',
    backend: 'onnx',
    estimatedBytes: 3_500_000
  },
  {
    id: 'realesrgan-x2-tiny',
    name: 'Real-ESRGAN x2 Tiny Upscaler',
    task: 'upscale',
    backend: 'onnx',
    estimatedBytes: 6_400_000
  },
  {
    id: 'vit-gpt2-caption',
    name: 'ViT-GPT2 Alt-Text Captioner',
    task: 'caption',
    backend: 'onnx',
    estimatedBytes: 58_000_000
  }
];

export class ModelCacheManager {
  /**
   * @param {{ cacheName?: string, models?: Array<object>, useBrowserCache?: boolean }} [options]
   */
  constructor(options = {}) {
    this.cacheName = options.cacheName ?? 'pixlim-ai-models-v1';
    this.useBrowserCache =
      (options.useBrowserCache ?? true) && typeof globalThis.caches !== 'undefined';
    /** @type {Map<string, { id: string, name: string, task: string, backend: string, estimatedBytes: number, url?: string }>} */
    this.registry = new Map();
    /** @type {Map<string, Uint8Array>} */
    this.memoryStore = new Map();
    /** @type {Map<string, number>} */
    this.cachedSizes = new Map();

    const initial = options.models ?? DEFAULT_AI_MODELS;
    for (const m of initial) {
      this.registerModel(m);
    }
  }

  /**
   * Register or update a model entry in the local catalog.
   * @param {{ id: string, name: string, task: string, backend?: string, estimatedBytes?: number, url?: string }} meta
   */
  registerModel(meta) {
    if (!meta || !meta.id) {
      throw new TypeError('Model metadata requires an id');
    }
    this.registry.set(meta.id, {
      id: meta.id,
      name: meta.name ?? meta.id,
      task: meta.task ?? 'custom',
      backend: meta.backend ?? 'onnx',
      estimatedBytes: meta.estimatedBytes ?? 0,
      ...(meta.url ? { url: meta.url } : {})
    });
  }

  _cacheKeyUrl(id) {
    return `https://pixlim.local/_ai_models/${encodeURIComponent(id)}`;
  }

  /**
   * Store model binary weights locally.
   * @param {string} id
   * @param {ArrayBuffer | Uint8Array} data
   * @returns {Promise<{ id: string, cachedBytes: number }>}
   */
  async putModel(id, data) {
    if (!this.registry.has(id)) {
      this.registerModel({ id, name: id, task: 'custom', estimatedBytes: data.byteLength });
    }
    const bytes = data instanceof Uint8Array ? new Uint8Array(data) : new Uint8Array(data);
    this.cachedSizes.set(id, bytes.byteLength);

    if (this.useBrowserCache) {
      const cache = await globalThis.caches.open(this.cacheName);
      const response = new Response(bytes, {
        headers: {
          'Content-Type': 'application/octet-stream',
          'Content-Length': String(bytes.byteLength)
        }
      });
      await cache.put(this._cacheKeyUrl(id), response);
    } else {
      this.memoryStore.set(id, bytes);
    }

    return { id, cachedBytes: bytes.byteLength };
  }

  /**
   * Retrieve cached model binary weights, or null if not cached.
   * @param {string} id
   * @returns {Promise<ArrayBuffer | null>}
   */
  async getModel(id) {
    if (this.useBrowserCache) {
      const cache = await globalThis.caches.open(this.cacheName);
      const match = await cache.match(this._cacheKeyUrl(id));
      if (!match) return null;
      const buf = await match.arrayBuffer();
      this.cachedSizes.set(id, buf.byteLength);
      return buf;
    }

    const mem = this.memoryStore.get(id);
    if (!mem) return null;
    return mem.buffer.slice(mem.byteOffset, mem.byteOffset + mem.byteLength);
  }

  /**
   * Check whether a model is currently cached.
   * @param {string} id
   * @returns {Promise<boolean>}
   */
  async hasModel(id) {
    if (this.useBrowserCache) {
      const cache = await globalThis.caches.open(this.cacheName);
      const match = await cache.match(this._cacheKeyUrl(id));
      return Boolean(match);
    }
    return this.memoryStore.has(id);
  }

  /**
   * Download (if needed) and cache a model using an explicit URL or custom fetcher.
   * @param {string} id
   * @param {{ url?: string, fetcher?: (url: string) => Promise<ArrayBuffer | Uint8Array>, force?: boolean }} [options]
   * @returns {Promise<ArrayBuffer>}
   */
  async downloadAndCacheModel(id, options = {}) {
    if (!options.force) {
      const existing = await this.getModel(id);
      if (existing) return existing;
    }

    const meta = this.registry.get(id);
    const url = options.url ?? meta?.url;
    if (!url) {
      throw new Error(`No download URL configured for model "${id}"`);
    }

    let data;
    if (options.fetcher) {
      data = await options.fetcher(url);
    } else {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Failed to fetch model "${id}": HTTP ${res.status}`);
      data = await res.arrayBuffer();
    }

    await this.putModel(id, data);
    return (await this.getModel(id)) ?? new ArrayBuffer(0);
  }

  /**
   * Delete a cached model by ID.
   * @param {string} id
   * @returns {Promise<boolean>}
   */
  async deleteModel(id) {
    this.cachedSizes.delete(id);
    if (this.useBrowserCache) {
      const cache = await globalThis.caches.open(this.cacheName);
      return cache.delete(this._cacheKeyUrl(id));
    }
    return this.memoryStore.delete(id);
  }

  /**
   * Clear all cached models and release memory.
   * @returns {Promise<void>}
   */
  async clearAll() {
    this.cachedSizes.clear();
    this.memoryStore.clear();
    if (this.useBrowserCache) {
      await globalThis.caches.delete(this.cacheName);
    }
  }

  /**
   * List all registered models with their cache status and size.
   * @returns {Promise<Array<{ id: string, name: string, task: string, backend: string, estimatedBytes: number, cached: boolean, cachedBytes: number }>>}
   */
  async listModels() {
    const out = [];
    for (const meta of this.registry.values()) {
      const cached = await this.hasModel(meta.id);
      let cachedBytes = cached ? this.cachedSizes.get(meta.id) ?? 0 : 0;
      if (cached && cachedBytes === 0 && !this.useBrowserCache) {
        cachedBytes = this.memoryStore.get(meta.id)?.byteLength ?? 0;
      }
      out.push({
        ...meta,
        cached,
        cachedBytes
      });
    }
    return out;
  }

  /**
   * Compute aggregate cache statistics.
   * @returns {Promise<{ totalRegistered: number, cachedCount: number, totalCachedBytes: number }>}
   */
  async getStats() {
    const list = await this.listModels();
    let cachedCount = 0;
    let totalCachedBytes = 0;
    for (const m of list) {
      if (m.cached) {
        cachedCount++;
        totalCachedBytes += m.cachedBytes;
      }
    }
    return {
      totalRegistered: list.length,
      cachedCount,
      totalCachedBytes
    };
  }
}

export const defaultModelCache = new ModelCacheManager();
