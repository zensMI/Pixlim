/**
 * Optional neural ONNX Runtime WASM bridge for Module 16 AI tools.
 *
 * Follows Pixlim's existing ONNX Runtime WASM pattern (`public/models/ort.wasm.min.mjs`,
 * Cache Storage `'pixlim-onnx-v1'`, SHA-256 verification via `installVerified`), while
 * falling back cleanly and deterministically to each module's pure-JS engine when the
 * neural weights are not installed or unavailable offline.
 */

import { assets as coreOnnxAssets, modelStore, modelUrl, runtimeFiles } from './onnx.js';
import { installVerified } from './install.js';

const MODEL_BASE = new URL('../../public/models/', import.meta.url);

/**
 * Optional Module 16 neural ONNX model descriptors.
 * Weights are optional downloads and never required for offline operation.
 */
export const M16_ONNX_MODELS = Object.freeze({
  'plate-detect-onnx': Object.freeze({
    id: 'plate-detect-onnx',
    file: 'plate-detect.onnx',
    task: 'plate-detect',
    name: 'License Plate Detector (ONNX)',
    backend: 'onnx',
    optional: true,
    inputName: 'input',
    outputName: 'output',
    inputShape: Object.freeze([1, 3, 'H', 'W']),
    estimatedBytes: 4_800_000,
    sha256: null,
    runtimeFiles,
    url: modelUrl('plate-detect.onnx')
  }),
  'colorize-onnx': Object.freeze({
    id: 'colorize-onnx',
    file: 'colorize.onnx',
    task: 'colorize',
    name: 'B&W Photo Colorizer (ONNX)',
    backend: 'onnx',
    optional: true,
    inputName: 'input',
    outputName: 'output',
    inputShape: Object.freeze([1, 1, 'H', 'W']),
    estimatedBytes: 9_600_000,
    sha256: null,
    runtimeFiles,
    url: modelUrl('colorize.onnx')
  }),
  'night-denoise-onnx': Object.freeze({
    id: 'night-denoise-onnx',
    file: 'night-denoise.onnx',
    task: 'night-denoise',
    name: 'Night Photo Denoiser (ONNX)',
    backend: 'onnx',
    optional: true,
    inputName: 'input',
    outputName: 'output',
    inputShape: Object.freeze([1, 3, 'H', 'W']),
    estimatedBytes: 5_200_000,
    sha256: null,
    runtimeFiles,
    url: modelUrl('night-denoise.onnx')
  }),
  'face-restore-onnx': Object.freeze({
    id: 'face-restore-onnx',
    file: 'face-restore.onnx',
    task: 'face-restore',
    name: 'Face Restoration (ONNX)',
    backend: 'onnx',
    optional: true,
    inputName: 'input',
    outputName: 'output',
    inputShape: Object.freeze([1, 3, 'H', 'W']),
    estimatedBytes: 18_400_000,
    sha256: null,
    runtimeFiles,
    url: modelUrl('face-restore.onnx')
  }),
  'inpaint-onnx': Object.freeze({
    id: 'inpaint-onnx',
    file: 'inpaint.onnx',
    task: 'inpaint',
    name: 'Object Inpainting (ONNX)',
    backend: 'onnx',
    optional: true,
    inputName: 'input',
    outputName: 'output',
    inputShape: Object.freeze([1, 4, 'H', 'W']),
    estimatedBytes: 14_200_000,
    sha256: null,
    runtimeFiles,
    url: modelUrl('inpaint.onnx')
  }),
  'ocr-translate-onnx': Object.freeze({
    id: 'ocr-translate-onnx',
    file: 'ocr-translate.onnx',
    task: 'ocr-translate',
    name: 'Offline OCR Translator (ONNX)',
    backend: 'onnx',
    optional: true,
    inputName: 'input_ids',
    outputName: 'output',
    inputShape: Object.freeze([1, 'L']),
    estimatedBytes: 24_000_000,
    sha256: null,
    runtimeFiles,
    url: modelUrl('ocr-translate.onnx')
  })
});

export const M16_ONNX_MODEL_IDS = Object.freeze(Object.keys(M16_ONNX_MODELS));

/**
 * Retrieve an optional M16 ONNX model descriptor by ID.
 * @param {string} modelId
 */
export function getM16ModelDescriptor(modelId) {
  if (typeof modelId !== 'string' || !Object.hasOwn(M16_ONNX_MODELS, modelId)) {
    throw new RangeError(`Unknown M16 ONNX model id: ${String(modelId)}`);
  }
  return M16_ONNX_MODELS[modelId];
}

/**
 * Returns true when an options object opts into optional ONNX execution.
 * @param {object} [options]
 * @returns {boolean}
 */
export function shouldUseOnnx(options) {
  if (!options || typeof options !== 'object') return false;
  if (options.useOnnx === false) return false;
  return options.useOnnx === true || options.onnxSession != null;
}

async function resolveStore(options = {}) {
  if (options.store) return options.store;
  if (typeof globalThis.caches === 'undefined') return null;
  try {
    return await modelStore();
  } catch {
    return null;
  }
}

async function computeSha256Hex(buffer) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto SubtleCrypto is required for SHA-256 verification.');
  }
  const digest = await subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Check whether an optional M16 ONNX model is installed in local Cache Storage.
 * Returns false offline or when Cache Storage is unavailable.
 * @param {string} modelId
 * @param {{ store?: { match: (key: string) => Promise<any> }, url?: string }} [options]
 * @returns {Promise<boolean>}
 */
export async function isM16ModelInstalled(modelId, options = {}) {
  const descriptor = getM16ModelDescriptor(modelId);
  const store = await resolveStore(options);
  if (!store || typeof store.match !== 'function') return false;

  const targetUrl = options.url ?? descriptor.url;
  try {
    const match = await store.match(targetUrl);
    if (match) return true;
    if (targetUrl !== descriptor.file) {
      const byFile = await store.match(descriptor.file);
      return Boolean(byFile);
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Download and store an optional M16 ONNX model into Cache Storage with optional
 * SHA-256 and byte-length verification, matching `src/ai/install.js`.
 *
 * @param {string} modelId
 * @param {{
 *   store?: { put: Function, delete: Function, match?: Function },
 *   url?: string,
 *   sha256?: string | null,
 *   bytes?: number | null,
 *   includeRuntime?: boolean,
 *   fetcher?: (url: string) => Promise<Response>
 * }} [options]
 */
export async function installM16OnnxModel(modelId, options = {}) {
  const descriptor = getM16ModelDescriptor(modelId);
  const store = await resolveStore(options);
  if (!store) {
    throw new Error('Armazenamento offline (Cache Storage) indisponível.');
  }

  if (options.includeRuntime) {
    const existingKeys = typeof store.keys === 'function'
      ? new Set((await store.keys()).map((k) => (typeof k === 'string' ? k : k.url)))
      : new Set();
    const missingRuntime = runtimeFiles.filter((file) => !existingKeys.has(modelUrl(file)));
    if (missingRuntime.length > 0) {
      await installVerified(store, missingRuntime, coreOnnxAssets, modelUrl);
    }
  }

  const targetUrl = options.url ?? descriptor.url;
  const expectedSha256 = options.sha256 !== undefined ? options.sha256 : descriptor.sha256;
  const expectedBytes = options.bytes !== undefined ? options.bytes : null;

  if (expectedSha256 && Number.isFinite(expectedBytes) && !options.fetcher) {
    const manifest = { [descriptor.file]: { bytes: expectedBytes, sha256: expectedSha256 } };
    await installVerified(store, [descriptor.file], manifest, () => targetUrl);
    return {
      id: modelId,
      file: descriptor.file,
      bytes: expectedBytes,
      sha256: expectedSha256,
      cached: true
    };
  }

  const fetchFn = options.fetcher ?? globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    throw new Error('Fetch API is unavailable to download the optional model.');
  }

  const response = await fetchFn(targetUrl, { cache: 'no-store' });
  if (!response || !response.ok) {
    throw new Error(`Falha ao baixar o modelo "${modelId}".`);
  }

  const data = await response.clone().arrayBuffer();
  const actualSha256 = await computeSha256Hex(data);

  if (
    (Number.isFinite(expectedBytes) && data.byteLength !== expectedBytes) ||
    (expectedSha256 && actualSha256 !== expectedSha256.toLowerCase())
  ) {
    throw new Error('Pacote inválido');
  }

  await store.put(targetUrl, response);
  return {
    id: modelId,
    file: descriptor.file,
    bytes: data.byteLength,
    sha256: actualSha256,
    cached: true
  };
}

/**
 * Remove an installed optional M16 ONNX model from Cache Storage.
 * @param {string} modelId
 * @param {{ store?: { delete: Function }, url?: string }} [options]
 * @returns {Promise<boolean>}
 */
export async function removeM16OnnxModel(modelId, options = {}) {
  const descriptor = getM16ModelDescriptor(modelId);
  const store = await resolveStore(options);
  if (!store || typeof store.delete !== 'function') return false;
  return Boolean(await store.delete(options.url ?? descriptor.url));
}

async function loadOrtRuntime(options = {}) {
  if (options.ort) return options.ort;
  if (globalThis.ort?.InferenceSession) return globalThis.ort;
  const ort = await import('../../public/models/ort.wasm.min.mjs');
  return ort;
}

function configureOrtWasm(ort) {
  if (ort?.env?.wasm) {
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.wasmPaths = MODEL_BASE.href;
  }
}

async function resolveSession(descriptor, options = {}) {
  if (options.onnxSession) {
    if (typeof options.onnxSession.run !== 'function') {
      throw new TypeError('Invalid onnxSession: expected a .run() method');
    }
    return {
      session: options.onnxSession,
      ort: options.ort ?? globalThis.ort ?? null,
      ownsSession: false
    };
  }

  const store = await resolveStore(options);
  if (!store || typeof store.match !== 'function') {
    return null;
  }

  const targetUrl = options.url ?? descriptor.url;
  const weights = (await store.match(targetUrl)) ?? (targetUrl !== descriptor.file ? await store.match(descriptor.file) : null);
  if (!weights) {
    return null;
  }

  const ort = await loadOrtRuntime(options);
  if (!ort?.InferenceSession?.create) {
    return null;
  }
  configureOrtWasm(ort);

  const buffer = typeof weights.arrayBuffer === 'function'
    ? await weights.arrayBuffer()
    : weights;
  const session = await ort.InferenceSession.create(buffer, { executionProviders: ['wasm'] });
  return { session, ort, ownsSession: true };
}

function buildFeeds(descriptor, session, ort, resolvedInput) {
  if (resolvedInput && typeof resolvedInput === 'object' && resolvedInput.feeds) {
    return resolvedInput.feeds;
  }

  const inputName = session.inputNames?.[0] ?? descriptor.inputName ?? 'input';
  if (
    resolvedInput &&
    typeof resolvedInput === 'object' &&
    'data' in resolvedInput &&
    'dims' in resolvedInput
  ) {
    const type = resolvedInput.type ?? 'float32';
    const tensor = ort?.Tensor
      ? new ort.Tensor(type, resolvedInput.data, resolvedInput.dims)
      : { type, data: resolvedInput.data, dims: resolvedInput.dims };
    return { [inputName]: tensor };
  }

  return { [inputName]: resolvedInput };
}

/**
 * Execute an optional M16 ONNX model via an injected session or locally cached
 * ONNX Runtime WASM session, falling back cleanly and deterministically to
 * `fallbackFn` when the model is not installed or unavailable offline.
 *
 * @template T
 * @param {string} modelId
 * @param {any | (() => any | Promise<any>)} inputTensor
 * @param {() => T | Promise<T>} fallbackFn
 * @param {{
 *   useOnnx?: boolean,
 *   onnxSession?: { inputNames?: string[], outputNames?: string[], run: Function, release?: Function },
 *   ort?: object,
 *   store?: object,
 *   url?: string,
 *   strictOnnx?: boolean,
 *   postprocess?: (outputs: Record<string, any>, resolvedInput: any, options: object) => T | Promise<T>
 * }} [options]
 * @returns {Promise<{ backend: 'onnx' | 'js-fallback', modelId: string, result: T, outputs?: Record<string, any>, reason?: string, error?: string }>}
 */
export async function runOptionalOnnxModel(modelId, inputTensor, fallbackFn, options = {}) {
  const descriptor = getM16ModelDescriptor(modelId);
  if (typeof fallbackFn !== 'function') {
    throw new TypeError('fallbackFn must be a function');
  }

  if (options?.useOnnx === false) {
    const result = await fallbackFn();
    return {
      backend: 'js-fallback',
      modelId,
      result,
      reason: 'onnx-disabled'
    };
  }

  let acquired = null;
  try {
    acquired = await resolveSession(descriptor, options);
  } catch (err) {
    if (options?.strictOnnx) throw err;
    const result = await fallbackFn();
    return {
      backend: 'js-fallback',
      modelId,
      result,
      reason: 'onnx-error',
      error: err instanceof Error ? err.message : String(err)
    };
  }

  if (!acquired) {
    const result = await fallbackFn();
    return {
      backend: 'js-fallback',
      modelId,
      result,
      reason: 'model-not-installed'
    };
  }

  const { session, ort, ownsSession } = acquired;
  try {
    const resolvedInput = typeof inputTensor === 'function' ? await inputTensor() : inputTensor;
    const feeds = buildFeeds(descriptor, session, ort, resolvedInput);
    const outputs = await session.run(feeds);
    const result = typeof options?.postprocess === 'function'
      ? await options.postprocess(outputs, resolvedInput, options)
      : outputs;
    return {
      backend: 'onnx',
      modelId,
      result,
      outputs
    };
  } catch (err) {
    if (options?.strictOnnx) throw err;
    const result = await fallbackFn();
    return {
      backend: 'js-fallback',
      modelId,
      result,
      reason: 'onnx-error',
      error: err instanceof Error ? err.message : String(err)
    };
  } finally {
    if (ownsSession && typeof session.release === 'function') {
      try {
        await session.release();
      } catch {
        /* ignore release cleanup failure */
      }
    }
  }
}
