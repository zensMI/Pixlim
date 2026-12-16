import { processWithThumbnail } from './process-image.js';
import { getOptimalWorkerConcurrency } from '../batch/workflow-runner.js';

const workerUrl = new URL('../workers/compress.worker.js', import.meta.url);
const workers = new Set();
const waiting = [];
let jobCounter = 0;

function canUseWorker() {
  return typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' &&
    workerUrl.origin === globalThis.location?.origin;
}

function finish(job, error, payload) {
  job.signal?.removeEventListener('abort', job.abort);
  if (error) job.reject(error);
  else job.resolve(payload);
}

function removeWorker(slot) {
  slot.job = null;
  workers.delete(slot);
  slot.worker.terminate();
}

export function stopSessionWorkers() {
  const error = new DOMException('Sessão encerrada.', 'AbortError');
  for (const job of waiting.splice(0)) finish(job, error);
  for (const slot of workers) {
    const job = slot.job;
    removeWorker(slot);
    if (job) finish(job, error);
  }
}

function createSlot() {
  const worker = new Worker(workerUrl, { type: 'module' });
  const slot = { worker, job: null };
  workers.add(slot);
  worker.onmessage = ({ data }) => {
    const job = slot.job;
    if (!job || job.payload.id !== data.id) return;
    slot.job = null;
    const { id, ...payload } = data;
    finish(job, payload.ok ? null : new Error(payload.error || 'Erro no processamento.'), payload);
    pumpWorkers();
  };
  const onError = (event) => {
    const job = slot.job;
    removeWorker(slot);
    if (job) finish(job, new Error(event.message || 'Worker falhou inesperadamente.'));
    pumpWorkers();
  };
  worker.onerror = onError;
  worker.onmessageerror = onError;
  return slot;
}

function pumpWorkers() {
  while (waiting.length > 0) {
    let slot = [...workers].find((candidate) => !candidate.job);
    if (!slot && workers.size >= getOptimalWorkerConcurrency()) return;
    const job = waiting.shift();
    try {
      slot ??= createSlot();
      slot.job = job;
      job.slot = slot;
      slot.worker.postMessage(job.payload, job.transfer);
    } catch (error) {
      if (slot) slot.job = null;
      finish(job, error);
    }
  }
}

/**
 * Compress an ImageBitmap in a Web Worker (or main-thread fallback).
 * Transfers ownership of bitmap when using Worker.
 * @param {ImageBitmap} bitmap
 * @param {'target'|'dimension'|'quality'} mode
 * @param {object} options
 * @returns {Promise<{ blob: Blob, size: number, width: number, height: number, quality: number, format: string, fallbackUsed: boolean, attempts: number, resizedDown: boolean }>}
 */
export async function runCompressionJob(bitmap, mode, options, signal) {
  if (canUseWorker()) {
    const id = ++jobCounter;
    try {
      const transfer = bitmap ? [bitmap] : (options.capturedFrames?.frames.map(({ data }) => data.buffer) ?? []);
      return await postJob({ id, bitmap, mode, options }, transfer, signal);
    } catch (error) {
      bitmap?.close();
      throw error;
    }
  }

  // Main-thread fallback for environments without OffscreenCanvas
  try {
    signal?.throwIfAborted();
    return await processWithThumbnail(bitmap, mode, options);
  } finally {
    if (bitmap && typeof bitmap.close === 'function') {
      bitmap.close();
    }
  }
}

export async function runDecodeJob(file, signal) {
  signal?.throwIfAborted();
  if (canUseWorker()) return postJob({ id: ++jobCounter, action: 'decode', file }, [], signal);
  const { decodeImage } = await import('./decoder.js');
  return decodeImage(file);
}

export async function runCompressionFile(file, mode, options, signal) {
  signal?.throwIfAborted();
  if (canUseWorker()) return postJob({ id: ++jobCounter, action: 'compress-file', file, mode, options }, [], signal);
  const decoded = await runDecodeJob(file, signal);
  const result = await runCompressionJob(decoded.bitmap, mode, options, signal);
  return { ...result, originalWidth: decoded.width, originalHeight: decoded.height };
}

export async function runFingerprintJob(file) {
  if (canUseWorker()) {
    const { fingerprint } = await postJob({ id: ++jobCounter, action: 'fingerprint', file }, []);
    return fingerprint;
  }
  const { imageFingerprint } = await import('../batch/similarity.js');
  return imageFingerprint(file);
}

export async function runSegmentJob(request,signal) {
  if (canUseWorker()) return postJob({ id: ++jobCounter, action: 'segment', request }, [], signal);
  const { segment } = await import('../ai/segment.js');
  return segment(request);
}

export async function runPhotoAssessment(file, signal) {
  if (canUseWorker()) return postJob({ id: ++jobCounter, action: 'photo-quality', file }, [], signal);
  const { assessPhoto } = await import('../ai/photo-quality.js');
  return assessPhoto(file);
}

export async function runSemanticJob(request, signal) {
  if (canUseWorker()) return postJob({ id: ++jobCounter, action: 'semantic', request }, [], signal);
  const { semanticJob } = await import('../ai/semantic.js');
  return semanticJob(request);
}

export async function runOrientationJob(file, signal) {
  if (canUseWorker()) return postJob({ id: ++jobCounter, action: 'orientation', file }, [], signal);
  const { detectOrientation } = await import('../ai/orientation.js');
  return detectOrientation(file);
}

export async function runDepthJob(file, bits, signal) {
  if (canUseWorker()) return postJob({ id: ++jobCounter, action: 'depth', file, bits }, [], signal);
  const { depthPng } = await import('../ai/depth.js');
  return { blob: await depthPng(file, bits) };
}

export async function runVisualAudit(request, signal) {
  signal.throwIfAborted();
  if (canUseWorker()) return postJob({ id: ++jobCounter, action: 'visual-audit', request }, [], signal);
  const { visualAudit, benchmarkFormats } = await import('../analysis/visual-audit.js');
  return request.benchmark ? benchmarkFormats(request.source, request.matchQuality) : visualAudit(request);
}

export async function runDeveloperJob(request) {
  if (canUseWorker()) return postJob({ id: ++jobCounter, action: 'developer-export', request }, []);
  const { runExportJob } = await import('../devtools/export-jobs.js');
  return runExportJob(request);
}

function postJob(payload, transfer, signal) {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const job = { payload, transfer, signal, resolve, reject, slot: null, abort: null };
    job.abort = () => {
      const index = waiting.indexOf(job);
      if (index >= 0) waiting.splice(index, 1);
      if (job.slot) removeWorker(job.slot);
      finish(job, signal.reason ?? new DOMException('Processamento cancelado.', 'AbortError'));
      pumpWorkers();
    };
    signal?.addEventListener('abort', job.abort, { once: true });
    waiting.push(job);
    pumpWorkers();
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
