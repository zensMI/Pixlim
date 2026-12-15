import { compressImage, compressToTarget } from './compressor.js';
import { detectAvifSupport, resolveOutputFormat } from './converter.js';

let workerInstance = null;
let jobCounter = 0;
const pendingJobs = new Map();

function canUseWorker() {
  return typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined';
}

function getWorker() {
  if (workerInstance) return workerInstance;
  workerInstance = new Worker(
    new URL('../workers/compress.worker.js', import.meta.url),
    { type: 'module' }
  );
  workerInstance.onmessage = (event) => {
    const { id, ...payload } = event.data;
    const job = pendingJobs.get(id);
    if (!job) return;
    pendingJobs.delete(id);
    if (payload.ok) {
      job.resolve(payload);
    } else {
      job.reject(new Error(payload.error || 'Erro no processamento.'));
    }
  };
  workerInstance.onerror = (err) => {
    for (const [, job] of pendingJobs) {
      job.reject(new Error(err?.message || 'Worker falhou inesperadamente.'));
    }
    pendingJobs.clear();
    workerInstance.terminate();
    workerInstance = null;
  };
  return workerInstance;
}

/**
 * Compress an ImageBitmap in a Web Worker (or main-thread fallback).
 * Transfers ownership of bitmap when using Worker.
 * @param {ImageBitmap} bitmap
 * @param {'target'|'dimension'|'quality'} mode
 * @param {object} options
 * @returns {Promise<{ blob: Blob, size: number, width: number, height: number, quality: number, format: string, fallbackUsed: boolean, attempts: number, resizedDown: boolean }>}
 */
export async function runCompressionJob(bitmap, mode, options) {
  if (canUseWorker()) {
    const id = ++jobCounter;
    return new Promise((resolve, reject) => {
      pendingJobs.set(id, { resolve, reject });
      const worker = getWorker();
      worker.postMessage({ id, bitmap, mode, options }, [bitmap]);
    });
  }

  // Main-thread fallback for environments without OffscreenCanvas
  try {
    const avifSupported = await detectAvifSupport();
    const { format, fallbackUsed } = resolveOutputFormat(
      options.requestedFormat,
      options.originalType,
      avifSupported
    );
    const result =
      mode === 'target'
        ? await compressToTarget(bitmap, {
            targetBytes: options.targetBytes,
            format,
            maxW: options.maxW,
            maxH: options.maxH,
            backgroundColor: options.backgroundColor
          })
        : await compressImage(bitmap, {
            maxW: options.maxW,
            maxH: options.maxH,
            format,
            quality: options.quality,
            backgroundColor: options.backgroundColor
          });

    return {
      blob: result.blob,
      size: result.blob.size,
      width: result.width,
      height: result.height,
      quality: result.quality,
      format,
      fallbackUsed,
      attempts: result.attempts || 1,
      resizedDown: Boolean(result.resizedDown)
    };
  } finally {
    if (bitmap && typeof bitmap.close === 'function') {
      bitmap.close();
    }
  }
}

/**
 * Process a batch of items with bounded concurrency (default = 2).
 * @template T, R
 * @param {T[]} items
 * @param {(item: T, index: number) => Promise<R>} handler
 * @param {number} [concurrency=2]
 * @returns {Promise<R[]>}
 */
export async function runWithConcurrency(items, handler, concurrency = 2) {
  const results = new Array(items.length);
  let nextIndex = 0;

  async function workerLoop() {
    while (nextIndex < items.length) {
      const current = nextIndex++;
      results[current] = await handler(items[current], current);
    }
  }

  const workers = Array.from(
    { length: Math.min(concurrency, items.length) },
    () => workerLoop()
  );
  await Promise.all(workers);
  return results;
}
