/**
 * Batch Workflow Pipeline Runner, Queue Controls, Deduplication, Dry-Run, & CSV/JSON Summary (Module 13).
 */

const VALID_STEP_TYPES = new Set([
  'auto-orient',
  'crop',
  'resize',
  'sharpen',
  'filter',
  'watermark',
  'strip-metadata',
  'encode',
  'custom'
]);

/**
 * Determine optimal worker pool concurrency based on hardwareConcurrency (Feature 302).
 * @param {{ hardwareConcurrency?: number, deviceMemory?: number }} [nav]
 * @returns {number}
 */
export function getOptimalWorkerConcurrency(nav = globalThis.navigator) {
  const cores = Number(nav?.hardwareConcurrency) || 4;
  const memory = Number(nav?.deviceMemory) || 4;
  const capacity = memory <= 2 ? 1 : memory <= 4 ? 2 : 4;
  return Math.min(capacity, Math.max(1, cores - 1));
}

/**
 * Validate and normalize a chained Workflow definition (Features 318–319).
 * @param {Record<string, any>} workflow
 */
export function validateWorkflow(workflow) {
  if (!workflow || typeof workflow !== 'object') {
    throw new Error('Workflow inválido.');
  }
  const name = String(workflow.name || 'Workflow Padrão').trim();
  if (!Array.isArray(workflow.steps) || workflow.steps.length === 0) {
    throw new Error('Workflow deve possuir pelo menos uma etapa (steps).');
  }

  const steps = workflow.steps.map((step, index) => {
    if (!step || typeof step !== 'object') {
      throw new Error(`Etapa ${index + 1} inválida.`);
    }
    const type = String(step.type || '').trim();
    if (!VALID_STEP_TYPES.has(type)) {
      throw new Error(`Tipo de etapa desconhecido no workflow: ${type}`);
    }
    return {
      ...step,
      type,
      enabled: step.enabled !== false
    };
  });

  return {
    id: String(workflow.id || `wf-${Date.now()}`),
    version: 1,
    name,
    description: String(workflow.description || ''),
    steps
  };
}

export function exportWorkflowJson(workflow) {
  return JSON.stringify(validateWorkflow(workflow), null, 2);
}

export function importWorkflowJson(jsonText) {
  const parsed = JSON.parse(jsonText);
  return validateWorkflow(parsed);
}

/**
 * Deduplicate identical batch items using SHA-256 content digest (Feature 321).
 * @param {Array<{ id?: string, name: string, data: Uint8Array | ArrayBuffer | Blob }>} items
 */
export async function deduplicateBatchByHash(items) {
  const unique = [];
  const duplicates = [];
  const seenHashes = new Map();

  for (const item of items) {
    let buf;
    if (item.data instanceof ArrayBuffer) {
      buf = item.data;
    } else if (ArrayBuffer.isView(item.data)) {
      buf = item.data.buffer.slice(item.data.byteOffset, item.data.byteOffset + item.data.byteLength);
    } else if (item.data && typeof item.data.arrayBuffer === 'function') {
      buf = await item.data.arrayBuffer();
    } else {
      unique.push(item);
      continue;
    }

    const hashBuf = await globalThis.crypto.subtle.digest('SHA-256', buf);
    const hashHex = Array.from(new Uint8Array(hashBuf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');

    if (seenHashes.has(hashHex)) {
      duplicates.push({ item, duplicateOf: seenHashes.get(hashHex), hash: hashHex });
    } else {
      seenHashes.set(hashHex, item.name);
      unique.push({ ...item, hash: hashHex });
    }
  }

  return { unique, duplicates };
}

/**
 * Sort batch items by name, originalSize, savingsPercent, area, or status (Feature 309).
 * @param {Array<Record<string, any>>} items
 * @param {'name'|'originalSize'|'savingsPercent'|'dimensions'|'status'} [by='name']
 * @param {'asc'|'desc'} [direction='asc']
 */
export function sortBatchItems(items, by = 'name', direction = 'asc') {
  const dir = direction === 'desc' ? -1 : 1;
  return items.slice().sort((a, b) => {
    if (by === 'originalSize') {
      return ((a.originalSize || 0) - (b.originalSize || 0)) * dir;
    }
    if (by === 'savingsPercent') {
      return ((a.savingsPercent || 0) - (b.savingsPercent || 0)) * dir;
    }
    if (by === 'dimensions') {
      const areaA = (a.width || 0) * (a.height || 0);
      const areaB = (b.width || 0) * (b.height || 0);
      return (areaA - areaB) * dir;
    }
    if (by === 'status') {
      return String(a.status || '').localeCompare(String(b.status || '')) * dir;
    }
    return String(a.name || '').localeCompare(String(b.name || '')) * dir;
  });
}

/**
 * Filter batch items by format, status, or byte range (Feature 310).
 * @param {Array<Record<string, any>>} items
 * @param {{ format?: string, status?: string, minBytes?: number, maxBytes?: number }} [criteria]
 */
export function filterBatchItems(items, criteria = {}) {
  return items.filter((item) => {
    if (criteria.format && String(item.format || '').toLowerCase() !== criteria.format.toLowerCase()) {
      return false;
    }
    if (criteria.status && item.status !== criteria.status) {
      return false;
    }
    const size = item.outputSize ?? item.originalSize ?? 0;
    if (criteria.minBytes != null && size < criteria.minBytes) return false;
    if (criteria.maxBytes != null && size > criteria.maxBytes) return false;
    return true;
  });
}

/**
 * Export batch execution summary as CSV (Feature 323).
 * @param {Array<{ originalName: string, outputName: string, originalSize: number, outputSize: number, format?: string, status: string }>} results
 * @returns {string}
 */
export function exportBatchSummaryCsv(results) {
  const escapeCsv = (val) => {
    const raw = String(val ?? '');
    const str = /^[\s]*[=+@-]/.test(raw) ? `'${raw}` : raw;
    return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  };

  const header = 'original_name,output_name,original_bytes,output_bytes,saved_bytes,savings_percent,format,status';
  const rows = results.map((r) => {
    const orig = Number(r.originalSize || 0);
    const out = Number(r.outputSize || 0);
    const saved = Math.max(0, orig - out);
    const pct = orig > 0 ? (((orig - out) / orig) * 100).toFixed(2) : '0.00';
    return [
      escapeCsv(r.originalName),
      escapeCsv(r.outputName),
      orig,
      r.outputSize == null ? '' : out,
      r.outputSize == null ? '' : saved,
      r.outputSize == null ? '' : pct,
      escapeCsv(r.format || ''),
      escapeCsv(r.status || 'done')
    ].join(',');
  });

  return [header, ...rows].join('\n');
}

/**
 * Export batch execution summary as JSON with aggregate totals (Feature 323).
 * @param {Array<{ originalName: string, outputName: string, originalSize: number, outputSize: number, format?: string, status: string }>} results
 */
export function exportBatchSummaryJson(results) {
  const totalOriginalBytes = results.reduce((sum, r) => sum + (r.outputSize == null ? 0 : Number(r.originalSize) || 0), 0);
  const totalOutputBytes = results.reduce((sum, r) => sum + (Number(r.outputSize) || 0), 0);
  const totalSavedBytes = Math.max(0, totalOriginalBytes - totalOutputBytes);
  const totalSavingsPercent =
    totalOriginalBytes > 0
      ? Number((((totalOriginalBytes - totalOutputBytes) / totalOriginalBytes) * 100).toFixed(2))
      : 0;

  return JSON.stringify(
    {
      count: results.length,
      totalOriginalBytes,
      totalOutputBytes,
      totalSavedBytes,
      totalSavingsPercent,
      items: results
    },
    null,
    2
  );
}

const FORMAT_COMPRESSION_RATIOS = {
  avif: 0.28,
  webp: 0.38,
  jpeg: 0.52,
  jpg: 0.52,
  png: 0.82
};

function estimateDryRunBytes(item, activeSteps, formatOverride) {
  let bytes = Number(item.originalSize ?? item.data?.byteLength ?? item.data?.size ?? 100_000);
  let width = Number(item.width || 1920);
  let height = Number(item.height || 1080);
  let targetFormat = formatOverride || item.format || 'webp';
  let capBytes = null;

  for (const step of activeSteps) {
    if (step.type === 'crop' && step.ratio) {
      bytes = Math.round(bytes * 0.85);
    } else if (step.type === 'resize') {
      const nextW = step.width ? Math.min(width, step.width) : width;
      const nextH = step.height ? Math.min(height, step.height) : height;
      const areaRatio = Math.min(1, (nextW * nextH) / Math.max(1, width * height));
      bytes = Math.round(bytes * Math.max(0.1, areaRatio));
      width = nextW;
      height = nextH;
    } else if (step.type === 'encode') {
      if (step.format) targetFormat = step.format;
      if (step.maxBytes) capBytes = step.maxBytes;
    }
  }

  const ratio = FORMAT_COMPRESSION_RATIOS[String(targetFormat).toLowerCase()] ?? 0.5;
  let estimated = Math.max(512, Math.round(bytes * ratio));
  if (capBytes) estimated = Math.min(estimated, capBytes);
  return { estimatedBytes: estimated, width, height, format: targetFormat };
}

/**
 * Create a controllable Batch Workflow Pipeline Runner supporting chained steps,
 * pause/resume/cancel, priority reordering, per-item overrides, multi-format fan-out, and dry-run.
 * @param {Object} [options]
 * @param {Record<string, any>} [options.workflow]
 * @param {Record<string, (state: any, step: any, item: any) => Promise<any> | any>} [options.stepHandlers]
 * @param {number} [options.concurrency]
 */
export function createBatchWorkflowRunner(options = {}) {
  let workflow = options.workflow
    ? validateWorkflow(options.workflow)
    : {
        id: 'default',
        version: 1,
        name: 'Default Pipeline',
        description: '',
        steps: [{ type: 'encode', format: 'webp', enabled: true }]
      };

  const stepHandlers = { ...(options.stepHandlers || {}) };
  const concurrency = Math.max(1, Number(options.concurrency) || getOptimalWorkerConcurrency());

  /** @type {Array<Record<string, any>>} */
  const queue = [];
  let paused = false;
  let cancelled = false;
  let activeController = null;
  /** @type {Array<() => void>} */
  let resumeWaiters = [];

  function waitIfPaused() {
    if (!paused) return Promise.resolve();
    return new Promise((resolve) => {
      resumeWaiters.push(resolve);
    });
  }

  async function executeItemSteps(entry, formatOverride, dryRun) {
    const activeSteps = workflow.steps.filter((s) => s.enabled !== false);
    if (dryRun) {
      const sim = estimateDryRunBytes(entry, activeSteps, formatOverride);
      return {
        outputSize: sim.estimatedBytes,
        width: sim.width,
        height: sim.height,
        format: sim.format,
        data: null,
        dryRun: true
      };
    }

    let state = {
      data: entry.data,
      width: entry.width || null,
      height: entry.height || null,
      format: formatOverride || entry.overrides?.format || entry.format || 'webp',
      quality: entry.overrides?.quality ?? 0.85,
      maxBytes: entry.overrides?.maxBytes ?? null,
      meta: {}
    };

    for (const step of activeSteps) {
      if (cancelled) throw new Error('Processamento cancelado.');
      await waitIfPaused();
      if (cancelled) throw new Error('Processamento cancelado.');

      const effectiveStep =
        step.type === 'encode'
          ? {
              ...step,
              format: formatOverride || entry.overrides?.format || step.format || state.format,
              quality: entry.overrides?.quality ?? step.quality ?? state.quality,
              maxBytes: entry.overrides?.maxBytes ?? step.maxBytes ?? state.maxBytes
            }
          : step;

      const handler = stepHandlers[effectiveStep.type] || effectiveStep.run;
      if (typeof handler === 'function') {
        const next = await handler(state, effectiveStep, entry, activeController.signal);
        if (next && typeof next === 'object') {
          state = { ...state, ...next };
        }
      } else if (effectiveStep.type === 'resize') {
        if (effectiveStep.width && state.width) {
          const scale = Math.min(1, effectiveStep.width / state.width);
          state.width = Math.round(state.width * scale);
          if (state.height) state.height = Math.round(state.height * scale);
        }
      } else if (effectiveStep.type === 'encode') {
        state.format = effectiveStep.format;
      }
    }

    activeController.signal.throwIfAborted();
    const outputSize =
      state.outputSize ??
      state.data?.byteLength ??
      state.data?.size ??
      entry.originalSize ??
      0;

    return {
      outputSize,
      width: state.width,
      height: state.height,
      format: state.format,
      data: state.data,
      dryRun: false
    };
  }

  return {
    get workflow() {
      return workflow;
    },

    setWorkflow(nextWorkflow) {
      workflow = validateWorkflow(nextWorkflow);
      return workflow;
    },

    enqueue(items) {
      const added = items.map((item, i) => ({
        id: item.id || `item-${Date.now()}-${queue.length + i}`,
        name: item.name || `image-${queue.length + i + 1}`,
        originalSize: Number(item.originalSize ?? item.data?.byteLength ?? item.data?.size ?? 0),
        width: item.width ?? null,
        height: item.height ?? null,
        format: item.format ?? null,
        data: item.data ?? null,
        overrides: item.overrides ? { ...item.overrides } : {},
        status: 'pending',
        outputSize: null,
        savingsPercent: 0,
        outputs: [],
        error: null
      }));
      queue.push(...added);
      return added;
    },

    getQueue() {
      return queue.slice();
    },

    /** Move a specific pending item to the front of the queue (Feature 325). */
    prioritize(id) {
      const idx = queue.findIndex((item) => item.id === id);
      if (idx <= 0) return idx === 0;
      const [item] = queue.splice(idx, 1);
      queue.unshift(item);
      return true;
    },

    /** Remove one or more items from the batch by ID (Feature 312). */
    remove(ids) {
      const idSet = new Set(Array.isArray(ids) ? ids : [ids]);
      let removed = 0;
      for (let i = queue.length - 1; i >= 0; i--) {
        if (idSet.has(queue[i].id)) {
          queue.splice(i, 1);
          removed++;
        }
      }
      return removed;
    },

    /** Apply per-image mode/format/quality overrides (Feature 308). */
    setItemOverride(id, overrides) {
      const item = queue.find((it) => it.id === id);
      if (!item) return null;
      item.overrides = { ...item.overrides, ...overrides };
      return item;
    },

    pause() {
      paused = true;
    },

    resume() {
      paused = false;
      const waiters = resumeWaiters;
      resumeWaiters = [];
      for (const wake of waiters) wake();
    },

    cancel() {
      cancelled = true;
      activeController?.abort();
      this.resume();
    },

    get state() {
      return { paused, cancelled, concurrency, total: queue.length };
    },

    /**
     * Execute the workflow across queued items with worker-pool concurrency.
     * @param {Object} [runOpts]
     * @param {boolean} [runOpts.dryRun=false]
     * @param {boolean} [runOpts.onlyFailedOrOversize=false]
     * @param {number} [runOpts.maxTargetBytes]
     * @param {string[]} [runOpts.outputFormats] - Multi-format output fan-out (Feature 313)
     * @param {(progress: { completed: number, total: number, item: any }) => void} [runOpts.onProgress]
     */
    async run(runOpts = {}) {
      const {
        dryRun = false,
        onlyFailedOrOversize = false,
        maxTargetBytes,
        outputFormats,
        onProgress
      } = runOpts;

      if (activeController) throw new Error('O lote já está em processamento.');
      activeController = new AbortController();
      cancelled = false;

      const targets = queue.filter((item) => {
        if (onlyFailedOrOversize) {
          const isFailed = item.status === 'error';
          const isOversize =
            maxTargetBytes != null && item.outputSize != null && item.outputSize > maxTargetBytes;
          return isFailed || isOversize;
        }
        return item.status === 'pending' || dryRun;
      });

      const remaining = new Set(targets);
      let completed = 0;
      const results = [];

      async function workerLoop() {
        while (true) {
          // Let same-turn controls change the queue before any slot claims its next item.
          await Promise.resolve();
          while (paused && !cancelled) await waitIfPaused();
          if (cancelled) break;

          const entry = queue.find((item) => remaining.has(item));
          if (!entry) break;
          remaining.delete(entry);

          if (!dryRun) entry.status = 'processing';

          try {
            const formats =
              Array.isArray(outputFormats) && outputFormats.length > 0
                ? outputFormats
                : [undefined];

            const outputs = [];
            for (const fmt of formats) {
              const out = await executeItemSteps(entry, fmt, dryRun);
              outputs.push(out);
            }

            const primary = outputs[0];
            const savings =
              entry.originalSize > 0
                ? Number((((entry.originalSize - primary.outputSize) / entry.originalSize) * 100).toFixed(2))
                : 0;

            if (!dryRun) {
              entry.status = 'done';
              entry.outputSize = primary.outputSize;
              entry.width = primary.width ?? entry.width;
              entry.height = primary.height ?? entry.height;
              entry.format = primary.format;
              entry.savingsPercent = savings;
              entry.outputs = outputs;
              entry.error = null;
            }

            const summaryItem = {
              id: entry.id,
              originalName: entry.name,
              outputName: `${entry.name.replace(/\.[^.]+$/, '')}.${primary.format === 'jpeg' ? 'jpg' : primary.format}`,
              originalSize: entry.originalSize,
              outputSize: primary.outputSize,
              savingsPercent: savings,
              format: primary.format,
              outputs,
              status: dryRun ? 'simulated' : 'done'
            };
            results.push(summaryItem);

            completed++;
            if (onProgress) {
              onProgress({ completed, total: targets.length, item: summaryItem });
            }
          } catch (err) {
            if (!dryRun) {
              entry.status = cancelled ? 'cancelled' : 'error';
              entry.error = err?.message || String(err);
            }
            const errRecord = {
              id: entry.id,
              originalName: entry.name,
              outputName: entry.name,
              originalSize: entry.originalSize,
              outputSize: entry.originalSize,
              savingsPercent: 0,
              format: entry.format || '',
              status: cancelled ? 'cancelled' : 'error',
              error: err?.message || String(err)
            };
            results.push(errRecord);
            completed++;
            if (onProgress) {
              onProgress({ completed, total: targets.length, item: errRecord });
            }
          }
        }
      }

      const poolSize = Math.min(concurrency, Math.max(1, targets.length));
      const workers = Array.from({ length: poolSize }, () => workerLoop());
      try {
        await Promise.all(workers);
        return { cancelled, dryRun, results };
      } finally {
        activeController = null;
      }
    }
  };
}
