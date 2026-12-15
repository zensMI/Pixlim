/**
 * Local AI Runtime & WebGPU / ONNX Adapter Registry.
 * Detects WebGPU, WASM, ONNX Runtime Web, and native BarcodeDetector capabilities,
 * allowing optional local neural backends to be plugged in while providing
 * deterministic, zero-dependency heuristic fallbacks out of the box.
 */

/**
 * Inspect local hardware/runtime capabilities without network calls.
 * @returns {{ webgpu: boolean, wasm: boolean, onnxRuntime: boolean, barcodeDetector: boolean }}
 */
export function detectAICapabilities() {
  const nav = globalThis.navigator;
  return {
    webgpu: Boolean(nav && 'gpu' in nav && nav.gpu),
    wasm: typeof WebAssembly === 'object' && typeof WebAssembly.instantiate === 'function',
    onnxRuntime: Boolean(globalThis.ort && typeof globalThis.ort.InferenceSession === 'function'),
    barcodeDetector: typeof globalThis.BarcodeDetector === 'function'
  };
}

export class AIRuntimeRegistry {
  constructor() {
    /** @type {Map<string, { provider: string, handler: (input: any, options?: any) => Promise<any> | any }>} */
    this.adapters = new Map();
  }

  /**
   * Register a WebGPU / ONNX / custom local adapter for an AI task.
   * @param {string} task e.g. 'scene-classify', 'smart-crop', 'background-removal', 'qr-barcode', 'caption'
   * @param {(input: any, options?: any) => Promise<any> | any} handler
   * @param {string} [provider='onnx-webgpu']
   */
  registerAdapter(task, handler, provider = 'onnx-webgpu') {
    if (typeof handler !== 'function') {
      throw new TypeError('Adapter handler must be a function');
    }
    this.adapters.set(task, { provider, handler });
  }

  /**
   * Remove a registered adapter, reverting the task to its built-in local heuristic.
   * @param {string} task
   * @returns {boolean}
   */
  unregisterAdapter(task) {
    return this.adapters.delete(task);
  }

  /**
   * Get the active provider name for a task.
   * @param {string} task
   * @returns {string}
   */
  getProvider(task) {
    return this.adapters.get(task)?.provider ?? 'heuristic';
  }

  /**
   * Execute a task via its registered WebGPU/ONNX adapter, falling back cleanly
   * to the local heuristic implementation when no model is loaded or on error.
   * @template T
   * @param {string} task
   * @param {any} input
   * @param {any} options
   * @param {(input: any, options?: any) => T | Promise<T>} heuristicFn
   * @returns {Promise<T>}
   */
  async execute(task, input, options, heuristicFn) {
    const entry = this.adapters.get(task);
    if (entry && !options?.forceHeuristic) {
      try {
        const res = await entry.handler(input, options);
        if (res && typeof res === 'object') {
          return { ...res, provider: res.provider ?? entry.provider };
        }
        return res;
      } catch (err) {
        if (options?.strictAdapter) throw err;
      }
    }
    const fallback = await heuristicFn(input, options);
    if (fallback && typeof fallback === 'object' && !fallback.provider) {
      return { ...fallback, provider: 'heuristic' };
    }
    return fallback;
  }
}

/**
 * Helper to create an ONNX Runtime Web session adapter using WebGPU with WASM fallback.
 * @param {{
 *   ort?: any,
 *   modelBuffer: ArrayBuffer | Uint8Array,
 *   preprocess: (input: any, ort: any) => Record<string, any>,
 *   postprocess: (outputs: Record<string, any>, input: any, options?: any) => any
 * }} config
 */
export async function createOnnxSessionAdapter(config) {
  const ort = config.ort ?? globalThis.ort;
  if (!ort?.InferenceSession) {
    throw new Error('ONNX Runtime Web (ort.InferenceSession) is not available');
  }
  const caps = detectAICapabilities();
  const executionProviders = caps.webgpu ? ['webgpu', 'wasm'] : ['wasm'];
  const session = await ort.InferenceSession.create(config.modelBuffer, { executionProviders });
  const provider = caps.webgpu ? 'onnx-webgpu' : 'onnx-wasm';

  return {
    provider,
    async handler(input, options) {
      const feeds = await config.preprocess(input, ort, options);
      const outputs = await session.run(feeds);
      return config.postprocess(outputs, input, options);
    }
  };
}

export const defaultAIRuntime = new AIRuntimeRegistry();
