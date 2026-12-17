const BYTES_PER_MIB = 1024 * 1024;
const DEFAULT_MAX_TILE_SIZE = 16384;
const DEFAULT_MAX_ENTRIES = 50;
const DEFAULT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG_MAGIC = [0xff, 0xd8, 0xff];
const RIFF_MAGIC = [0x52, 0x49, 0x46, 0x46];
const WEBP_MAGIC = [0x57, 0x45, 0x42, 0x50];
const GIF87A_MAGIC = [0x47, 0x49, 0x46, 0x38, 0x37, 0x61];
const GIF89A_MAGIC = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61];

function assertPositiveFinite(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${name} must be a positive finite number`);
  }
}

function assertNonNegativeFinite(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative finite number`);
  }
}

function matchesPrefix(bytes, signature, offset = 0) {
  if (bytes.length < offset + signature.length) {
    return false;
  }
  for (let i = 0; i < signature.length; i++) {
    if (bytes[offset + i] !== signature[i]) {
      return false;
    }
  }
  return true;
}

function isTruncatedPrefix(bytes, signature) {
  if (bytes.length === 0 || bytes.length >= signature.length) {
    return false;
  }
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] !== signature[i]) {
      return false;
    }
  }
  return true;
}

function computeMBps(bytes, durationMs) {
  if (durationMs <= 0 || bytes <= 0) {
    return 0;
  }
  return (bytes / BYTES_PER_MIB) / (durationMs / 1000);
}

/**
 * Splits a canvas of (width x height) into non-overlapping tiles bounded by maxTileSize.
 * @param {number} width
 * @param {number} height
 * @param {number} [maxTileSize=16384]
 */
export function computeTileGrid(width, height, maxTileSize = DEFAULT_MAX_TILE_SIZE) {
  assertPositiveFinite(width, 'width');
  assertPositiveFinite(height, 'height');
  assertPositiveFinite(maxTileSize, 'maxTileSize');

  const cols = Math.ceil(width / maxTileSize);
  const rows = Math.ceil(height / maxTileSize);
  const tiles = [];

  for (let row = 0; row < rows; row++) {
    const y = row * maxTileSize;
    const tileHeight = Math.min(maxTileSize, height - y);
    for (let col = 0; col < cols; col++) {
      const x = col * maxTileSize;
      const tileWidth = Math.min(maxTileSize, width - x);
      tiles.push({ row, col, x, y, width: tileWidth, height: tileHeight });
    }
  }

  return { cols, rows, tiles };
}

/**
 * Inspects an injected browser-like environment object for GPU, Canvas, Storage, and WASM capabilities.
 * @param {Record<string, any>} [env={}]
 */
export function detectBrowserCapabilities(env = {}) {
  const safeEnv = env && typeof env === 'object' ? env : {};
  const nav = safeEnv.navigator && typeof safeEnv.navigator === 'object' ? safeEnv.navigator : {};

  const capabilities = {
    webgpu: Boolean(nav.gpu || safeEnv.gpu),
    webgl2: Boolean(safeEnv.WebGL2RenderingContext || safeEnv.webgl2),
    offscreenCanvas: Boolean(safeEnv.OffscreenCanvas || safeEnv.offscreenCanvas),
    opfs: Boolean(nav.storage?.getDirectory || safeEnv.opfs),
    sharedArrayBuffer: Boolean(safeEnv.SharedArrayBuffer || safeEnv.sharedArrayBuffer),
    fileSystemAccess: Boolean(
      safeEnv.showOpenFilePicker || safeEnv.showSaveFilePicker || safeEnv.fileSystemAccess
    ),
    wasm: Boolean(safeEnv.WebAssembly || safeEnv.wasm)
  };

  const nativeFeatures = ['webgpu', 'webgl2', 'offscreenCanvas', 'opfs', 'sharedArrayBuffer', 'fileSystemAccess']
    .filter(key => capabilities[key]);

  let preferredBackend = 'canvas2d';
  if (capabilities.webgpu) {
    preferredBackend = 'webgpu';
  } else if (capabilities.webgl2) {
    preferredBackend = 'webgl2';
  } else if (capabilities.wasm) {
    preferredBackend = 'wasm';
  }

  const mode = capabilities.webgpu || capabilities.webgl2
    ? 'native'
    : (capabilities.wasm ? 'wasm' : 'fallback');

  return {
    capabilities,
    mode,
    preferredBackend,
    summary: {
      native: nativeFeatures,
      wasm: capabilities.wasm
    }
  };
}

/**
 * Creates a performance telemetry collector for decode/encode stages and MB/s throughput.
 */
export function createPerfTelemetry() {
  const entries = [];

  return {
    record({ stage, durationMs, bytes }) {
      if (typeof stage !== 'string' || stage.trim() === '') {
        throw new TypeError('stage must be a non-empty string');
      }
      assertNonNegativeFinite(durationMs, 'durationMs');
      assertNonNegativeFinite(bytes, 'bytes');

      const entry = {
        stage,
        durationMs,
        bytes,
        throughputMBps: computeMBps(bytes, durationMs)
      };
      entries.push(entry);
      return entry;
    },

    getSummary() {
      let totalBytes = 0;
      let totalDurationMs = 0;
      const byStage = {};

      for (const entry of entries) {
        totalBytes += entry.bytes;
        totalDurationMs += entry.durationMs;

        if (!byStage[entry.stage]) {
          byStage[entry.stage] = { count: 0, totalBytes: 0, totalDurationMs: 0, throughputMBps: 0 };
        }
        const bucket = byStage[entry.stage];
        bucket.count += 1;
        bucket.totalBytes += entry.bytes;
        bucket.totalDurationMs += entry.durationMs;
      }

      for (const bucket of Object.values(byStage)) {
        bucket.throughputMBps = computeMBps(bucket.totalBytes, bucket.totalDurationMs);
      }

      return {
        count: entries.length,
        totalBytes,
        totalDurationMs,
        overallMBps: computeMBps(totalBytes, totalDurationMs),
        byStage,
        entries: entries.map(e => ({ ...e }))
      };
    },

    reset() {
      entries.length = 0;
    }
  };
}

/**
 * Evaluates memory pressure and battery saver mode to determine safe worker concurrency.
 * @param {{ usedMB: number, limitMB: number, workers?: number, batterySaver?: boolean }} state
 */
export function evaluateMemoryWatchdog({ usedMB, limitMB, workers = 4, batterySaver = false }) {
  assertNonNegativeFinite(usedMB, 'usedMB');
  assertPositiveFinite(limitMB, 'limitMB');
  assertPositiveFinite(workers, 'workers');

  const ratio = usedMB / limitMB;
  const shouldAbort = ratio > 0.95;
  const isCritical = ratio > 0.85;

  let status = 'healthy';
  let recommendedWorkers = Math.max(1, Math.floor(workers));

  if (shouldAbort) {
    status = 'abort';
    recommendedWorkers = 0;
  } else if (isCritical) {
    status = 'critical';
    recommendedWorkers = 1;
  } else if (batterySaver) {
    status = 'throttled';
    recommendedWorkers = 1;
  }

  return {
    ratio,
    status,
    recommendedWorkers,
    shouldAbort
  };
}

/**
 * Prunes expired and excess history entries without mutating the input array.
 * @param {Array<{ timestamp?: number, createdAt?: number }>} entries
 * @param {{ maxEntries?: number, maxAgeMs?: number, now?: number }} [options]
 */
export function compactHistoryEntries(
  entries,
  { maxEntries = DEFAULT_MAX_ENTRIES, maxAgeMs = DEFAULT_MAX_AGE_MS, now = Date.now() } = {}
) {
  if (!Array.isArray(entries)) {
    throw new TypeError('entries must be an array');
  }
  assertNonNegativeFinite(maxEntries, 'maxEntries');
  assertNonNegativeFinite(maxAgeMs, 'maxAgeMs');
  assertNonNegativeFinite(now, 'now');

  const fresh = entries
    .filter(entry => {
      if (!entry || typeof entry !== 'object') {
        return false;
      }
      const ts = entry.timestamp ?? entry.createdAt;
      return typeof ts === 'number' && Number.isFinite(ts) && (now - ts) <= maxAgeMs && ts <= now;
    })
    .sort((a, b) => (b.timestamp ?? b.createdAt) - (a.timestamp ?? a.createdAt));

  const kept = fresh.slice(0, Math.floor(maxEntries));
  return {
    entries: kept,
    keptCount: kept.length,
    removedCount: entries.length - kept.length
  };
}

/**
 * Validates image file magic headers (PNG, JPEG, WebP, GIF) and distinguishes truncated vs corrupted buffers.
 * @param {Uint8Array | ArrayBuffer} input
 */
export function validateImageHeader(input) {
  let bytes;
  if (input instanceof Uint8Array) {
    bytes = input;
  } else if (input instanceof ArrayBuffer) {
    bytes = new Uint8Array(input);
  } else {
    throw new TypeError('bytes must be a Uint8Array or ArrayBuffer');
  }

  if (matchesPrefix(bytes, PNG_MAGIC)) {
    return { valid: true, format: 'png', mimeType: 'image/png', reason: null };
  }
  if (matchesPrefix(bytes, JPEG_MAGIC)) {
    return { valid: true, format: 'jpeg', mimeType: 'image/jpeg', reason: null };
  }
  if (bytes.length >= 12 && matchesPrefix(bytes, RIFF_MAGIC, 0) && matchesPrefix(bytes, WEBP_MAGIC, 8)) {
    return { valid: true, format: 'webp', mimeType: 'image/webp', reason: null };
  }
  if (matchesPrefix(bytes, GIF87A_MAGIC) || matchesPrefix(bytes, GIF89A_MAGIC)) {
    return { valid: true, format: 'gif', mimeType: 'image/gif', reason: null };
  }

  const isTruncated =
    bytes.length < 3 ||
    isTruncatedPrefix(bytes, PNG_MAGIC) ||
    isTruncatedPrefix(bytes, JPEG_MAGIC) ||
    isTruncatedPrefix(bytes, GIF87A_MAGIC) ||
    isTruncatedPrefix(bytes, GIF89A_MAGIC) ||
    (bytes.length < 12 && (isTruncatedPrefix(bytes, RIFF_MAGIC) || matchesPrefix(bytes, RIFF_MAGIC, 0)));

  return {
    valid: false,
    format: null,
    mimeType: null,
    reason: isTruncated ? 'truncated' : 'corrupted'
  };
}
