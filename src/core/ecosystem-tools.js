/**
 * Ecosystem Tools (Module 20, Features #493, #495, #497, #498).
 * Zero-dependency ES module safe for Node, main thread, and Web Workers.
 *
 * - #493: Web Share API helper (`shareOptimizedFile`)
 * - #495: Local Codec Benchmark (`runCodecBenchmark`)
 * - #497: Sustainability / CO2 saved metrics exporter (`calculateSustainabilityMetrics`, `formatSustainabilityReport`)
 * - #498: Local CC0 codec comparison gallery catalog (`CC0_BENCHMARK_GALLERY`, `buildComparisonGallery`)
 */

const BYTES_PER_MB = 1024 * 1024;
const BYTES_PER_GB = 1024 * 1024 * 1024;

export const SUSTAINABILITY_CONSTANTS = Object.freeze({
  DEFAULT_KWH_PER_GB: 0.06,
  DEFAULT_CO2_GRAMS_PER_KWH: 442,
  BYTES_PER_GB
});

export const CC0_BENCHMARK_GALLERY = Object.freeze([
  Object.freeze({
    id: 'cc0-portrait-studio',
    name: 'Studio Portrait',
    license: 'CC0-1.0',
    category: 'portrait',
    width: 1920,
    height: 2560,
    sourceFormat: 'png',
    inputBytes: 4_200_000,
    description: 'High-detail skin tones and soft studio bokeh.'
  }),
  Object.freeze({
    id: 'cc0-landscape-alpine',
    name: 'Alpine Landscape',
    license: 'CC0-1.0',
    category: 'landscape',
    width: 3840,
    height: 2160,
    sourceFormat: 'jpeg',
    inputBytes: 6_800_000,
    description: '4K mountain horizon with fine foliage and sky gradients.'
  }),
  Object.freeze({
    id: 'cc0-ui-vector-raster',
    name: 'UI Dashboard Capture',
    license: 'CC0-1.0',
    category: 'ui',
    width: 1440,
    height: 900,
    sourceFormat: 'png',
    inputBytes: 980_000,
    description: 'Crisp typography, flat surfaces, and subtle drop shadows.'
  }),
  Object.freeze({
    id: 'cc0-product-macro',
    name: 'Product Macro',
    license: 'CC0-1.0',
    category: 'macro',
    width: 2400,
    height: 2400,
    sourceFormat: 'png',
    inputBytes: 5_100_000,
    description: 'Reflective metallic and glass textures on neutral backdrop.'
  })
]);

function nowMs() {
  if (typeof globalThis.performance?.now === 'function') {
    return globalThis.performance.now();
  }
  return Date.now();
}

function assertNonNegativeFinite(value, label) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative finite number.`);
  }
}

function resolveInputBytes(sample) {
  if (typeof sample.inputBytes === 'number') return sample.inputBytes;
  if (typeof sample.size === 'number') return sample.size;
  if (typeof sample.data?.byteLength === 'number') return sample.data.byteLength;
  if (typeof sample.data?.length === 'number') return sample.data.length;
  return 0;
}

function resolveOutputBytes(result) {
  if (typeof result === 'number') return result;
  if (result && typeof result === 'object') {
    if (typeof result.outputBytes === 'number') return result.outputBytes;
    if (typeof result.size === 'number') return result.size;
    if (typeof result.byteLength === 'number') return result.byteLength;
    if (typeof result.data?.byteLength === 'number') return result.data.byteLength;
    if (typeof result.data?.length === 'number') return result.data.length;
    if (typeof result.blob?.size === 'number') return result.blob.size;
  }
  throw new TypeError('encodeFn must return a byte count or an object with outputBytes/size.');
}

function compareBenchmarkEntries(a, b) {
  if (a.compressionRatio !== b.compressionRatio) {
    return a.compressionRatio - b.compressionRatio;
  }
  if (a.durationMs !== b.durationMs) {
    return a.durationMs - b.durationMs;
  }
  const formatCmp = a.format.localeCompare(b.format);
  if (formatCmp !== 0) return formatCmp;
  return a.id.localeCompare(b.id);
}

/**
 * #493: Share an optimized file using an injected Web Share API navigator object.
 * Never reads global `navigator`.
 *
 * @param {object} file
 * @param {{ title?: string, text?: string, url?: string }} [options]
 * @param {{ canShare?: (data: object) => boolean, share?: (data: object) => Promise<void> } | null | undefined} [nav]
 * @returns {Promise<{ shared: boolean, reason?: string, error?: string }>}
 */
export async function shareOptimizedFile(file, options = {}, nav = undefined) {
  if (!file || typeof file !== 'object') {
    throw new TypeError('A file object is required to share.');
  }

  if (!nav || typeof nav.share !== 'function') {
    return { shared: false, reason: 'unsupported' };
  }

  const payload = { files: [file] };
  if (options && typeof options === 'object') {
    if (typeof options.title === 'string') payload.title = options.title;
    if (typeof options.text === 'string') payload.text = options.text;
    if (typeof options.url === 'string') payload.url = options.url;
  }

  if (typeof nav.canShare === 'function') {
    let canShare = false;
    try {
      canShare = Boolean(nav.canShare(payload));
    } catch {
      canShare = false;
    }
    if (!canShare) {
      return { shared: false, reason: 'unsupported' };
    }
  }

  try {
    await nav.share(payload);
    return { shared: true };
  } catch (err) {
    if (err && typeof err === 'object' && err.name === 'AbortError') {
      return { shared: false, reason: 'aborted' };
    }
    return {
      shared: false,
      reason: 'error',
      error: err instanceof Error ? err.message : String(err)
    };
  }
}

/**
 * #495: Benchmark local codec encoding across samples.
 * Measures duration (ms), throughput (MB/s), and compression ratio per format/sample,
 * returning a deterministic sorted summary.
 *
 * @param {Array<object>} samples
 * @param {(sample: object) => Promise<number|object>|number|object} encodeFn
 */
export async function runCodecBenchmark(samples, encodeFn) {
  if (!Array.isArray(samples)) {
    throw new TypeError('samples must be an array.');
  }
  if (typeof encodeFn !== 'function') {
    throw new TypeError('encodeFn must be a function.');
  }

  const rawResults = [];

  for (let i = 0; i < samples.length; i += 1) {
    const sample = samples[i];
    if (!sample || typeof sample !== 'object') {
      throw new TypeError(`Sample at index ${i} must be an object.`);
    }

    const inputBytes = resolveInputBytes(sample);
    assertNonNegativeFinite(inputBytes, `samples[${i}].inputBytes`);

    const id = String(sample.id ?? sample.name ?? `sample-${i}`);
    const name = String(sample.name ?? id);
    const format = String(sample.format ?? sample.targetFormat ?? 'unknown').toLowerCase();

    const start = nowMs();
    const encoded = await encodeFn(sample);
    const end = nowMs();

    const measuredMs = Math.max(0, end - start);
    const durationMs =
      encoded && typeof encoded === 'object' && typeof encoded.durationMs === 'number' && Number.isFinite(encoded.durationMs)
        ? Math.max(0, encoded.durationMs)
        : measuredMs;

    const outputBytes = resolveOutputBytes(encoded);
    assertNonNegativeFinite(outputBytes, `outputBytes for ${id} (${format})`);

    const compressionRatio = inputBytes > 0 ? outputBytes / inputBytes : 0;
    const bytesSaved = Math.max(0, inputBytes - outputBytes);
    const savingsPercent = inputBytes > 0 ? ((inputBytes - outputBytes) / inputBytes) * 100 : 0;
    const throughputMBps =
      durationMs > 0 ? inputBytes / BYTES_PER_MB / (durationMs / 1000) : 0;

    rawResults.push({
      id,
      name,
      format,
      inputBytes,
      outputBytes,
      bytesSaved,
      compressionRatio,
      savingsPercent,
      durationMs,
      throughputMBps
    });
  }

  const results = [...rawResults].sort(compareBenchmarkEntries);

  let totalInputBytes = 0;
  let totalOutputBytes = 0;
  let totalBytesSaved = 0;
  let totalDurationMs = 0;
  let ratioSum = 0;
  let throughputSum = 0;
  let fastest = null;
  let smallest = null;

  for (const item of results) {
    totalInputBytes += item.inputBytes;
    totalOutputBytes += item.outputBytes;
    totalBytesSaved += item.bytesSaved;
    totalDurationMs += item.durationMs;
    ratioSum += item.compressionRatio;
    throughputSum += item.throughputMBps;

    if (!fastest || item.durationMs < fastest.durationMs) {
      fastest = item;
    }
    if (!smallest || item.compressionRatio < smallest.compressionRatio) {
      smallest = item;
    }
  }

  const sampleCount = results.length;

  return {
    results,
    totals: {
      sampleCount,
      totalInputBytes,
      totalOutputBytes,
      totalBytesSaved,
      totalDurationMs,
      averageCompressionRatio: sampleCount > 0 ? ratioSum / sampleCount : 0,
      averageThroughputMBps: sampleCount > 0 ? throughputSum / sampleCount : 0
    },
    fastest,
    smallest
  };
}

/**
 * #497: Estimate energy (kWh) and CO2 saved (grams) from bytes saved.
 *
 * @param {number} bytesSaved
 * @param {{ transferCount?: number, kwhPerGb?: number, co2GramsPerKwh?: number }} [options]
 */
export function calculateSustainabilityMetrics(bytesSaved, options = {}) {
  assertNonNegativeFinite(bytesSaved, 'bytesSaved');

  const transferCount = options?.transferCount ?? 1;
  assertNonNegativeFinite(transferCount, 'options.transferCount');

  const kwhPerGb = options?.kwhPerGb ?? SUSTAINABILITY_CONSTANTS.DEFAULT_KWH_PER_GB;
  assertNonNegativeFinite(kwhPerGb, 'options.kwhPerGb');

  const co2GramsPerKwh =
    options?.co2GramsPerKwh ?? SUSTAINABILITY_CONSTANTS.DEFAULT_CO2_GRAMS_PER_KWH;
  assertNonNegativeFinite(co2GramsPerKwh, 'options.co2GramsPerKwh');

  const effectiveBytesSaved = bytesSaved * transferCount;
  const gigabytesSaved = effectiveBytesSaved / BYTES_PER_GB;
  const energySavedKwh = gigabytesSaved * kwhPerGb;
  const co2SavedGrams = energySavedKwh * co2GramsPerKwh;

  return {
    bytesSaved,
    transferCount,
    effectiveBytesSaved,
    gigabytesSaved,
    energySavedKwh,
    co2SavedGrams,
    methodology: {
      kwhPerGb,
      co2GramsPerKwh,
      bytesPerGb: BYTES_PER_GB,
      formula: '(bytesSaved * transferCount / bytesPerGb) * kwhPerGb * co2GramsPerKwh'
    }
  };
}

/**
 * #497: Format sustainability metrics into JSON and Markdown summaries.
 *
 * @param {ReturnType<typeof calculateSustainabilityMetrics>} metrics
 * @returns {{ json: string, markdown: string }}
 */
export function formatSustainabilityReport(metrics) {
  if (!metrics || typeof metrics !== 'object' || !metrics.methodology) {
    throw new TypeError('metrics must be a valid sustainability metrics object.');
  }

  const json = JSON.stringify(metrics, null, 2);
  const markdown = [
    '# Sustainability Report',
    '',
    `- **Bytes saved (per transfer):** ${metrics.bytesSaved}`,
    `- **Transfers:** ${metrics.transferCount}`,
    `- **Total data saved:** ${metrics.gigabytesSaved.toFixed(6)} GB (${metrics.effectiveBytesSaved} bytes)`,
    `- **Energy saved:** ${metrics.energySavedKwh.toFixed(6)} kWh`,
    `- **CO2 saved:** ${metrics.co2SavedGrams.toFixed(4)} gCO2e`,
    '',
    '## Methodology',
    '',
    `- Energy intensity: ${metrics.methodology.kwhPerGb} kWh/GB`,
    `- Grid carbon intensity: ${metrics.methodology.co2GramsPerKwh} gCO2e/kWh`,
    `- Formula: \`${metrics.methodology.formula}\``
  ].join('\n');

  return { json, markdown };
}

/**
 * #498: Build a deterministic side-by-side codec comparison gallery table.
 *
 * @param {Array<object>} [entries]
 */
export function buildComparisonGallery(entries = []) {
  if (!Array.isArray(entries)) {
    throw new TypeError('entries must be an array.');
  }

  const codecSet = new Set();
  const bySample = new Map();

  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    if (!entry || typeof entry !== 'object') {
      throw new TypeError(`Entry at index ${i} must be an object.`);
    }

    const id = String(entry.id ?? entry.sampleId ?? entry.name ?? `sample-${i}`);
    const name = String(entry.name ?? id);
    const format = String(entry.format ?? entry.codec ?? 'unknown').toLowerCase();
    const inputBytes = resolveInputBytes(entry);
    const outputBytes = Number(entry.outputBytes ?? entry.size ?? 0);

    assertNonNegativeFinite(inputBytes, `entries[${i}].inputBytes`);
    assertNonNegativeFinite(outputBytes, `entries[${i}].outputBytes`);

    codecSet.add(format);

    if (!bySample.has(id)) {
      bySample.set(id, {
        id,
        name,
        inputBytes,
        codecs: {}
      });
    }

    const row = bySample.get(id);
    const compressionRatio =
      typeof entry.compressionRatio === 'number'
        ? entry.compressionRatio
        : inputBytes > 0
          ? outputBytes / inputBytes
          : 0;
    const savingsPercent =
      inputBytes > 0 ? ((inputBytes - outputBytes) / inputBytes) * 100 : 0;

    row.codecs[format] = {
      outputBytes,
      compressionRatio,
      savingsPercent,
      durationMs: typeof entry.durationMs === 'number' ? entry.durationMs : null,
      throughputMBps: typeof entry.throughputMBps === 'number' ? entry.throughputMBps : null
    };
  }

  const codecs = [...codecSet].sort((a, b) => a.localeCompare(b));
  const rows = [...bySample.values()].sort((a, b) => a.id.localeCompare(b.id));

  const header = ['Sample', 'Input', ...codecs];
  const divider = header.map(() => '---');
  const lines = [
    `| ${header.join(' | ')} |`,
    `| ${divider.join(' | ')} |`
  ];

  for (const row of rows) {
    const cells = [row.name, `${row.inputBytes} B`];
    for (const codec of codecs) {
      const cell = row.codecs[codec];
      if (!cell) {
        cells.push('-');
      } else {
        const parts = [
          `${cell.outputBytes} B`,
          `${cell.savingsPercent.toFixed(1)}% saved`
        ];
        if (cell.durationMs !== null) {
          parts.push(`${cell.durationMs.toFixed(1)} ms`);
        }
        cells.push(`${parts[0]} (${parts.slice(1).join(', ')})`);
      }
    }
    lines.push(`| ${cells.join(' | ')} |`);
  }

  return {
    codecs,
    rows,
    markdown: lines.join('\n')
  };
}
