/**
 * Module 19: Accessibility, Glossary, Voice & Colorblind Palettes.
 * Pure, dependency-free ES module utilities for ARIA live-region announcements,
 * accessibility media preference resolution, inline technical glossary,
 * offline privacy statement, colorblind-safe palettes, PT/EN voice command
 * parsing, and batch discard confirmation guards.
 */

const COLORBLIND_PALETTES = Object.freeze({
  viridis: Object.freeze([
    Object.freeze([68, 1, 84]),
    Object.freeze([59, 82, 139]),
    Object.freeze([33, 145, 140]),
    Object.freeze([94, 201, 98]),
    Object.freeze([253, 231, 37])
  ]),
  cividis: Object.freeze([
    Object.freeze([0, 32, 76]),
    Object.freeze([65, 77, 107]),
    Object.freeze([124, 123, 120]),
    Object.freeze([189, 175, 111]),
    Object.freeze([255, 234, 70])
  ])
});

const VOICE_COMMAND_MAP = Object.freeze({
  baixar: 'download',
  download: 'download',
  salvar: 'download',
  save: 'download',
  exportar: 'download',
  export: 'download',
  resetar: 'reset',
  reset: 'reset',
  limpar: 'reset',
  clear: 'reset',
  redefinir: 'reset',
  rotacionar: 'rotate',
  girar: 'rotate',
  rotate: 'rotate',
  zen: 'zen',
  'modo zen': 'zen',
  'zen mode': 'zen',
  foco: 'zen',
  focus: 'zen',
  desfazer: 'undo',
  undo: 'undo',
  refazer: 'redo',
  redo: 'redo',
  comparar: 'compare',
  compare: 'compare',
  comprimir: 'compress',
  compress: 'compress',
  otimizar: 'compress',
  optimize: 'compress'
});

/**
 * Inline technical glossary for image formats and quality metrics (#464).
 */
export const INLINE_GLOSSARY = Object.freeze({
  WebP: Object.freeze({
    term: 'WebP',
    fullName: 'Web Picture Format',
    description: 'Modern web image format supporting lossy, lossless, and alpha transparency with smaller file sizes than JPEG or PNG.'
  }),
  AVIF: Object.freeze({
    term: 'AVIF',
    fullName: 'AV1 Image File Format',
    description: 'High-efficiency next-generation image format derived from AV1 video keyframes, offering superior compression at low bitrates.'
  }),
  EXIF: Object.freeze({
    term: 'EXIF',
    fullName: 'Exchangeable Image File Format',
    description: 'Metadata embedded by cameras and phones (such as camera model, exposure, orientation, and optional GPS coordinates).'
  }),
  SSIM: Object.freeze({
    term: 'SSIM',
    fullName: 'Structural Similarity Index Measure',
    description: 'Perceptual quality metric from 0 to 1 comparing structural similarity between original and compressed images.'
  }),
  PSNR: Object.freeze({
    term: 'PSNR',
    fullName: 'Peak Signal-to-Noise Ratio',
    description: 'Logarithmic quality metric in decibels (dB) measuring pixel-level reconstruction error; higher values indicate closer fidelity.'
  })
});

/**
 * Offline-first privacy guarantee statement (#475).
 */
export const OFFLINE_PRIVACY_STATEMENT = Object.freeze({
  title: '100% Local & Offline Processing',
  summary: 'All image compression, conversion, and analysis run locally in your browser with zero server uploads.',
  guarantees: Object.freeze([
    'Images never leave your device or get transmitted to external servers.',
    'Works offline once loaded via local browser codecs and Web Workers.',
    'No tracking pixels, analytics beacons, or remote storage of your files.'
  ])
});

/**
 * Creates an ARIA live-region announcer backed by an injected sink (#451).
 * Supports either a callback `(message, politeness) => void` or a DOM-like
 * element object with `textContent` and optional `setAttribute`.
 *
 * @param {Function | { textContent?: string, setAttribute?: Function, announce?: Function }} sink
 */
export function createAriaAnnouncer(sink) {
  function emit(text, politeness) {
    if (typeof sink === 'function') {
      sink(text, politeness);
      return;
    }
    if (sink && typeof sink === 'object') {
      if (typeof sink.setAttribute === 'function') {
        sink.setAttribute('aria-live', politeness);
      }
      if ('textContent' in sink) {
        sink.textContent = text;
      } else if (typeof sink.announce === 'function') {
        sink.announce(text, politeness);
      }
    }
  }

  function announce(message, politeness = 'polite') {
    const text = String(message ?? '').trim();
    if (!text) return null;
    const level = politeness === 'assertive' ? 'assertive' : 'polite';
    emit(text, level);
    return { message: text, politeness: level };
  }

  return {
    announce,
    polite: (message) => announce(message, 'polite'),
    assertive: (message) => announce(message, 'assertive'),
    clear: () => emit('', 'polite')
  };
}

/**
 * Resolves accessibility preferences from an injected media-query function (#453-#454, #461).
 *
 * @param {Function | null | undefined} mediaQueryFn
 * @param {{ fontScale?: 'normal' | 'large', largeText?: boolean, rootFontSize?: number }} [options]
 * @returns {{ highContrast: boolean, reducedMotion: boolean, fontScale: 'normal' | 'large' }}
 */
export function resolveA11yPreferences(mediaQueryFn, options = {}) {
  const matches = (query) => {
    if (typeof mediaQueryFn !== 'function') return false;
    const res = mediaQueryFn(query);
    if (typeof res === 'boolean') return res;
    return Boolean(res && res.matches);
  };

  const highContrast = matches('(prefers-contrast: more)');
  const reducedMotion = matches('(prefers-reduced-motion: reduce)');
  const isLargeFont =
    options?.fontScale === 'large' ||
    options?.largeText === true ||
    (typeof options?.rootFontSize === 'number' && options.rootFontSize >= 18);

  return {
    highContrast,
    reducedMotion,
    fontScale: isLargeFont ? 'large' : 'normal'
  };
}

/**
 * Maps a normalized value `t` in `[0, 1]` to an `[r, g, b]` tuple using a
 * colorblind-safe perceptual palette (`'viridis'` or `'cividis'`) (#469).
 *
 * @param {number} t
 * @param {'viridis' | 'cividis'} [palette='viridis']
 * @returns {[number, number, number]}
 */
export function mapToColorblindPalette(t, palette = 'viridis') {
  const key = String(palette ?? 'viridis').toLowerCase();
  const stops = COLORBLIND_PALETTES[key];
  if (!stops) {
    throw new RangeError(`Unsupported colorblind palette: ${palette}`);
  }

  const clamped = Number.isFinite(t) ? Math.min(1, Math.max(0, t)) : 0;
  const scaled = clamped * (stops.length - 1);
  const idx = Math.min(stops.length - 2, Math.floor(scaled));
  const frac = scaled - idx;

  const c0 = stops[idx];
  const c1 = stops[idx + 1];

  return [
    Math.round(c0[0] + (c1[0] - c0[0]) * frac),
    Math.round(c0[1] + (c1[1] - c0[1]) * frac),
    Math.round(c0[2] + (c1[2] - c0[2]) * frac)
  ];
}

/**
 * Parses a spoken PT/EN voice transcript into a canonical action name (#467).
 *
 * @param {string} transcript
 * @returns {string | null}
 */
export function parseVoiceCommand(transcript) {
  const normalized = String(transcript ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) return null;
  return VOICE_COMMAND_MAP[normalized] ?? null;
}

/**
 * Returns `true` when a batch contains at least one unexported/undownloaded item (#470).
 *
 * @param {Array<Record<string, any>> | null | undefined} items
 * @returns {boolean}
 */
export function shouldConfirmBatchDiscard(items) {
  if (!Array.isArray(items) || items.length === 0) return false;

  return items.some((item) => {
    if (!item || typeof item !== 'object') return false;
    const isSaved =
      item.exported === true ||
      item.downloaded === true ||
      Boolean(item.exportedAt) ||
      Boolean(item.downloadedAt) ||
      item.status === 'exported' ||
      item.status === 'downloaded';
    return !isSaved;
  });
}
