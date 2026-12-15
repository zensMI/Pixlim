import { processImage } from './process-image.js';

const workerUrl = new URL('../workers/compress.worker.js', import.meta.url);

let workerInstance = null;
let jobCounter = 0;
const pendingJobs = new Map();

function canUseWorker() {
  return typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' &&
    workerUrl.origin === globalThis.location?.origin;
}

function getWorker() {
  if (workerInstance) return workerInstance;
  workerInstance = new Worker(workerUrl, { type: 'module' });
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
    try {
      const transfer = bitmap ? [bitmap] : (options.capturedFrames?.frames.map(({ data }) => data.buffer) ?? []);
      return await postJob({ id, bitmap, mode, options }, transfer);
    } catch (error) {
      bitmap?.close();
      throw error;
    }
  }

  // Main-thread fallback for environments without OffscreenCanvas
  try {
    return await processImage(bitmap, mode, options);
  } finally {
    if (bitmap && typeof bitmap.close === 'function') {
      bitmap.close();
    }
  }
}

export async function runDecodeJob(file) {
  if (canUseWorker()) return postJob({ id: ++jobCounter, action: 'decode', file }, []);
  const { decodeImage } = await import('./decoder.js');
  return decodeImage(file);
}

export async function runDeveloperJob(request) {
  if (canUseWorker()) return postJob({ id: ++jobCounter, action: 'developer-export', request }, []);
  const { runExportJob } = await import('../devtools/export-jobs.js');
  return runExportJob(request);
}

function postJob(payload, transfer) {
  return new Promise((resolve, reject) => {
    const worker = getWorker();
    worker.postMessage(payload, transfer);
    pendingJobs.set(payload.id, { resolve, reject });
  });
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
