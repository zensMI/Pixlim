/**
 * Module 17: UX & Productivity helpers.
 * Pure, dependency-free ES module utilities for clipboard copy, config diffing,
 * batch item manipulation, quality traffic light, contextual hints, onboarding,
 * built-in samples, UX mode state, and user backup import/export.
 */

const BACKUP_VERSION = 1;

const LOSSLESS_FORMATS = new Set([
  'png',
  'image/png',
  'bmp',
  'image/bmp',
  'tga',
  'image/tga',
  'tiff',
  'image/tiff',
  'svg',
  'image/svg+xml',
  'lossless'
]);

const QUALITY_THRESHOLDS = {
  avif: { excellent: 65, good: 45 },
  webp: { excellent: 75, good: 55 },
  jxl: { excellent: 75, good: 55 },
  default: { excellent: 80, good: 60 }
};

export const BUILT_IN_SAMPLES = Object.freeze([
  Object.freeze({
    id: 'sample-photo',
    name: 'Studio Portrait',
    mimeType: 'image/jpeg',
    width: 1600,
    height: 1200,
    description: 'High-detail photographic sample for testing lossy compression.'
  }),
  Object.freeze({
    id: 'sample-ui-png',
    name: 'Product UI Screenshot',
    mimeType: 'image/png',
    width: 1440,
    height: 900,
    description: 'Sharp interface graphic with flat colors and crisp typography.'
  }),
  Object.freeze({
    id: 'sample-alpha-badge',
    name: 'Transparent Badge',
    mimeType: 'image/png',
    width: 512,
    height: 512,
    description: 'Alpha-channel asset for testing transparency preservation.'
  })
]);

export const ONBOARDING_TIPS = Object.freeze([
  Object.freeze({
    id: 'tip-drop',
    title: 'Drop anywhere to start',
    description: 'Drag one or more images onto the window, or pick a built-in sample to preview compression.'
  }),
  Object.freeze({
    id: 'tip-format',
    title: 'Watch the quality indicator',
    description: 'Use WebP or AVIF for smaller files, and check the traffic-light indicator before exporting.'
  }),
  Object.freeze({
    id: 'tip-modes',
    title: 'Work faster with UX modes',
    description: 'Toggle Zen, Kiosk, or Drop & Go mode and switch between Grid and List batch views.'
  })
]);

/**
 * Copies an image blob to the clipboard using the injected navigator-like object.
 * Avoids reading global `navigator` or `ClipboardItem`.
 */
export async function copyImageToClipboard(blob, nav) {
  if (!blob || typeof nav?.clipboard?.write !== 'function') {
    return { copied: false, reason: 'unsupported' };
  }

  const mimeType = blob.type || 'image/png';
  const ClipboardItemCtor = nav.ClipboardItem;
  const item = typeof ClipboardItemCtor === 'function'
    ? new ClipboardItemCtor({ [mimeType]: blob })
    : { types: [mimeType], getType: async () => blob };

  try {
    await nav.clipboard.write([item]);
    return { copied: true };
  } catch {
    return { copied: false, reason: 'unsupported' };
  }
}

function valuesEqual(a, b) {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
    return false;
  }
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Compares two configuration objects and returns diff keys and a human-readable summary.
 */
export function compareConfigs(configA = {}, configB = {}) {
  const a = configA && typeof configA === 'object' ? configA : {};
  const b = configB && typeof configB === 'object' ? configB : {};
  const allKeys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();

  const diffs = [];
  for (const key of allKeys) {
    if (!valuesEqual(a[key], b[key])) {
      diffs.push({ key, before: a[key], after: b[key] });
    }
  }

  const keys = diffs.map((d) => d.key);
  const summary = diffs.length === 0
    ? 'No differences'
    : `${diffs.length} difference${diffs.length === 1 ? '' : 's'}: ${diffs
        .map((d) => `${d.key} (${String(d.before)} -> ${String(d.after)})`)
        .join(', ')}`;

  return {
    equal: diffs.length === 0,
    keys,
    diffs,
    summary
  };
}

/**
 * Returns a new array with the item at `fromIndex` moved to `toIndex`.
 */
export function reorderBatchItems(items, fromIndex, toIndex) {
  if (!Array.isArray(items)) return [];
  const copy = [...items];
  const validFrom = Number.isInteger(fromIndex) && fromIndex >= 0 && fromIndex < copy.length;
  const validTo = Number.isInteger(toIndex) && toIndex >= 0 && toIndex < copy.length;
  if (!validFrom || !validTo || fromIndex === toIndex) {
    return copy;
  }
  const [moved] = copy.splice(fromIndex, 1);
  copy.splice(toIndex, 0, moved);
  return copy;
}

/**
 * Returns a new array with a cloned copy of the item matching `id` inserted right after it.
 */
export function duplicateBatchItem(items, id, nextId) {
  if (!Array.isArray(items)) return [];
  const copy = items.map((item) => (item && typeof item === 'object' ? { ...item } : item));
  const index = copy.findIndex((item) => item && item.id === id);
  if (index === -1) return copy;

  const original = copy[index];
  const duplicate = {
    ...original,
    id: nextId !== undefined ? nextId : `${String(id)}-copy`
  };
  copy.splice(index + 1, 0, duplicate);
  return copy;
}

/**
 * Evaluates a quality value for a given output format into a traffic-light rating.
 * @returns {'excellent' | 'good' | 'aggressive'}
 */
export function evaluateQualityTrafficLight(quality, format = 'image/jpeg') {
  const normalizedFormat = String(format || '').toLowerCase();
  if (LOSSLESS_FORMATS.has(normalizedFormat)) {
    return 'excellent';
  }

  const raw = Number(quality);
  const q = Number.isFinite(raw) ? (raw > 0 && raw <= 1 ? raw * 100 : raw) : 0;

  let thresholds = QUALITY_THRESHOLDS.default;
  if (normalizedFormat.includes('avif')) thresholds = QUALITY_THRESHOLDS.avif;
  else if (normalizedFormat.includes('webp')) thresholds = QUALITY_THRESHOLDS.webp;
  else if (normalizedFormat.includes('jxl')) thresholds = QUALITY_THRESHOLDS.jxl;

  if (q >= thresholds.excellent) return 'excellent';
  if (q >= thresholds.good) return 'good';
  return 'aggressive';
}

/**
 * Returns a contextual optimization hint based on image metadata, or null if none applies.
 */
export function getContextualHint({ mimeType, hasAlpha, bytes } = {}) {
  const type = String(mimeType || '').toLowerCase();
  const size = Number(bytes) || 0;

  if (type === 'image/png' && hasAlpha === false) {
    return {
      id: 'png-opaque-webp',
      suggestedFormat: 'image/webp',
      message: 'Opaque PNG detected — WebP or AVIF can reduce file size significantly.'
    };
  }

  if (type === 'image/png' && hasAlpha === true) {
    return {
      id: 'png-alpha-webp',
      suggestedFormat: 'image/webp',
      message: 'Transparent PNG — WebP preserves alpha with smaller file sizes.'
    };
  }

  if (type === 'image/jpeg' && size > 2 * 1024 * 1024) {
    return {
      id: 'large-jpeg-avif',
      suggestedFormat: 'image/avif',
      message: 'Large JPEG (>2 MB) — AVIF offers stronger compression at comparable quality.'
    };
  }

  if (type === 'image/gif') {
    return {
      id: 'gif-webp',
      suggestedFormat: 'image/webp',
      message: 'GIF detected — WebP provides much smaller animated or static output.'
    };
  }

  if (size > 5 * 1024 * 1024) {
    return {
      id: 'large-file-resize',
      suggestedFormat: null,
      message: 'Large image (>5 MB) — consider resizing or using adaptive quality.'
    };
  }

  return null;
}

/**
 * Creates the UX mode state object (Zen, Kiosk, Drop & Go, and List/Grid view).
 */
export function createUxModeState(initial = {}) {
  const src = initial && typeof initial === 'object' ? initial : {};
  return {
    zenMode: Boolean(src.zenMode),
    kioskMode: Boolean(src.kioskMode),
    dropAndGo: Boolean(src.dropAndGo),
    viewMode: src.viewMode === 'list' ? 'list' : 'grid'
  };
}

/**
 * Serializes user preferences and presets into a versioned JSON backup string.
 */
export function exportUserBackup(state = {}) {
  return JSON.stringify({
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    state: state && typeof state === 'object' ? state : {}
  });
}

/**
 * Parses and validates a user backup JSON string, returning the restored state object.
 */
export function importUserBackup(json) {
  if (typeof json !== 'string') {
    throw new TypeError('Backup payload must be a JSON string.');
  }
  const parsed = JSON.parse(json);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid backup format.');
  }
  if (parsed.version !== BACKUP_VERSION) {
    throw new Error(`Unsupported backup version: ${String(parsed.version)}`);
  }
  if (!parsed.state || typeof parsed.state !== 'object' || Array.isArray(parsed.state)) {
    throw new Error('Backup is missing a valid state object.');
  }
  return parsed.state;
}
