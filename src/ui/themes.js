const STORAGE_KEY = 'pixlim.theme.prefs';

/**
 * Supported base themes.
 */
export const THEMES = {
  dark: {
    id: 'dark',
    colorScheme: 'dark',
    tokens: {
      '--bg': '#0f1117',
      '--surface': '#181b24',
      '--surface-elevated': '#212633',
      '--border': '#2d3344',
      '--text': '#f3f4f6',
      '--text-muted': '#9ca3af',
    },
  },
  light: {
    id: 'light',
    colorScheme: 'light',
    tokens: {
      '--bg': '#f8fafc',
      '--surface': '#ffffff',
      '--surface-elevated': '#f1f5f9',
      '--border': '#cbd5e1',
      '--text': '#0f172a',
      '--text-muted': '#475569',
    },
  },
  oled: {
    id: 'oled',
    colorScheme: 'dark',
    tokens: {
      '--bg': '#000000',
      '--surface': '#070709',
      '--surface-elevated': '#111116',
      '--border': '#22222c',
      '--text': '#ffffff',
      '--text-muted': '#a1a1aa',
    },
  },
  'high-contrast': {
    id: 'high-contrast',
    colorScheme: 'dark',
    tokens: {
      '--bg': '#000000',
      '--surface': '#0a0a0a',
      '--surface-elevated': '#141414',
      '--border': '#ffffff',
      '--text': '#ffffff',
      '--text-muted': '#e5e7eb',
    },
  },
};

/**
 * Built-in accent color palettes.
 */
export const ACCENT_COLORS = {
  indigo: { id: 'indigo', primary: '#6366f1', hover: '#4f46e5', soft: 'rgba(99, 102, 241, 0.16)' },
  emerald: { id: 'emerald', primary: '#10b981', hover: '#059669', soft: 'rgba(16, 185, 129, 0.16)' },
  amber: { id: 'amber', primary: '#f59e0b', hover: '#d97706', soft: 'rgba(245, 158, 11, 0.16)' },
  rose: { id: 'rose', primary: '#f43f5e', hover: '#e11d48', soft: 'rgba(244, 63, 94, 0.16)' },
  cyan: { id: 'cyan', primary: '#06b6d4', hover: '#0891b2', soft: 'rgba(6, 182, 212, 0.16)' },
  violet: { id: 'violet', primary: '#8b5cf6', hover: '#7c3aed', soft: 'rgba(139, 92, 246, 0.16)' },
};

/**
 * Font size scale presets.
 */
export const FONT_SCALES = {
  default: 1,
  large: 1.15,
  xlarge: 1.25,
};

const DEFAULT_PREFS = {
  theme: 'auto',
  accent: 'indigo',
  fontSize: 'default',
  reducedMotion: 'auto',
};

let currentPrefs = { ...DEFAULT_PREFS };
const listeners = new Set();

function queryMedia(win, query) {
  try {
    return Boolean(win?.matchMedia?.(query)?.matches);
  } catch {
    return false;
  }
}

/**
 * Resolve `'auto'` theme preference using system media queries.
 * @param {'auto'|'dark'|'light'|'oled'|'high-contrast'} themePref
 * @param {Window|undefined} [win=globalThis.window]
 * @returns {'dark'|'light'|'oled'|'high-contrast'}
 */
export function resolveTheme(themePref, win = globalThis.window) {
  if (themePref && themePref !== 'auto' && THEMES[themePref]) {
    return themePref;
  }
  if (queryMedia(win, '(prefers-contrast: more)')) {
    return 'high-contrast';
  }
  if (queryMedia(win, '(prefers-color-scheme: light)')) {
    return 'light';
  }
  return 'dark';
}

/**
 * Resolve reduced-motion preference (`'auto'|'on'|'off'`).
 * @param {'auto'|'on'|'off'|boolean} pref
 * @param {Window|undefined} [win=globalThis.window]
 * @returns {boolean}
 */
export function resolveReducedMotion(pref, win = globalThis.window) {
  if (pref === true || pref === 'on') return true;
  if (pref === false || pref === 'off') return false;
  return queryMedia(win, '(prefers-reduced-motion: reduce)');
}

/**
 * Resolve font scale factor from preset name or numeric value.
 * @param {'default'|'large'|'xlarge'|number} fontSize
 * @returns {number}
 */
export function resolveFontScale(fontSize) {
  if (typeof fontSize === 'number' && Number.isFinite(fontSize)) {
    return Math.min(1.5, Math.max(0.85, fontSize));
  }
  return FONT_SCALES[fontSize] ?? FONT_SCALES.default;
}

/**
 * Resolve accent palette from a preset name or custom hex color.
 * @param {string} accent
 * @returns {{ id: string, primary: string, hover: string, soft: string }}
 */
export function resolveAccent(accent) {
  if (ACCENT_COLORS[accent]) return ACCENT_COLORS[accent];
  if (typeof accent === 'string' && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(accent.trim())) {
    const hex = accent.trim();
    return {
      id: 'custom',
      primary: hex,
      hover: hex,
      soft: `${hex}29`,
    };
  }
  return ACCENT_COLORS.indigo;
}

/**
 * Get current theme preferences and resolved state.
 * @param {Window|undefined} [win=globalThis.window]
 * @returns {{
 *   prefs: typeof DEFAULT_PREFS,
 *   resolved: {
 *     theme: 'dark'|'light'|'oled'|'high-contrast',
 *     accent: { id: string, primary: string, hover: string, soft: string },
 *     fontScale: number,
 *     reducedMotion: boolean
 *   }
 * }}
 */
export function getThemeState(win = globalThis.window) {
  return {
    prefs: { ...currentPrefs },
    resolved: {
      theme: resolveTheme(currentPrefs.theme, win),
      accent: resolveAccent(currentPrefs.accent),
      fontScale: resolveFontScale(currentPrefs.fontSize),
      reducedMotion: resolveReducedMotion(currentPrefs.reducedMotion, win),
    },
  };
}

/**
 * Apply theme preferences to the document root and notify subscribers.
 * @param {Partial<typeof DEFAULT_PREFS>} [updates]
 * @param {{ persist?: boolean, doc?: Document, win?: Window, storage?: Storage }} [options]
 */
export function applyTheme(updates = {}, options = {}) {
  const {
    persist = true,
    doc = globalThis.document,
    win = globalThis.window,
    storage = globalThis.localStorage,
  } = options;

  currentPrefs = {
    ...currentPrefs,
    ...updates,
  };

  if (persist) {
    try {
      storage?.setItem?.(STORAGE_KEY, JSON.stringify(currentPrefs));
    } catch {
      // Ignore storage errors
    }
  }

  const state = getThemeState(win);
  const { theme, accent, fontScale, reducedMotion } = state.resolved;
  const themeDef = THEMES[theme];

  if (doc?.documentElement) {
    const root = doc.documentElement;
    root.dataset.theme = theme;
    root.dataset.accent = accent.id;
    root.dataset.fontSize = typeof currentPrefs.fontSize === 'string' ? currentPrefs.fontSize : 'custom';
    root.dataset.reducedMotion = reducedMotion ? 'true' : 'false';

    if (root.style?.setProperty) {
      root.style.colorScheme = themeDef.colorScheme;
      for (const [prop, val] of Object.entries(themeDef.tokens)) {
        root.style.setProperty(prop, val);
      }
      root.style.setProperty('--accent', accent.primary);
      root.style.setProperty('--accent-hover', accent.hover);
      root.style.setProperty('--accent-soft', accent.soft);
      root.style.setProperty('--font-scale', String(fontScale));
      root.style.fontSize = `${Math.round(fontScale * 100)}%`;
    }
  }

  for (const cb of listeners) {
    cb(state);
  }

  return state;
}

/**
 * Load saved theme preferences from storage and apply them.
 * Also attaches media-query listeners for live `auto` updates when `win.matchMedia` supports it.
 * @param {{ doc?: Document, win?: Window, storage?: Storage }} [options]
 * @returns {ReturnType<typeof getThemeState> & { destroy: () => void }}
 */
export function initTheme(options = {}) {
  const {
    doc = globalThis.document,
    win = globalThis.window,
    storage = globalThis.localStorage,
  } = options;

  let saved = {};
  try {
    const raw = storage?.getItem?.(STORAGE_KEY);
    if (raw) saved = JSON.parse(raw);
  } catch {
    saved = {};
  }

  currentPrefs = { ...DEFAULT_PREFS, ...(saved && typeof saved === 'object' ? saved : {}) };
  const state = applyTheme({}, { persist: false, doc, win, storage });

  const cleanups = [];
  const watchMedia = (query) => {
    const mql = win?.matchMedia?.(query);
    if (!mql?.addEventListener) return;
    const handler = () => applyTheme({}, { persist: false, doc, win, storage });
    mql.addEventListener('change', handler);
    cleanups.push(() => mql.removeEventListener('change', handler));
  };

  watchMedia('(prefers-color-scheme: light)');
  watchMedia('(prefers-contrast: more)');
  watchMedia('(prefers-reduced-motion: reduce)');

  return {
    ...state,
    destroy: () => {
      for (const fn of cleanups) fn();
    },
  };
}

/**
 * Subscribe to theme changes.
 * @param {(state: ReturnType<typeof getThemeState>) => void} callback
 * @returns {() => void}
 */
export function onThemeChange(callback) {
  listeners.add(callback);
  return () => listeners.delete(callback);
}

/**
 * Reset theme preferences back to defaults.
 * @param {{ doc?: Document, win?: Window, storage?: Storage }} [options]
 */
export function resetTheme(options = {}) {
  currentPrefs = { ...DEFAULT_PREFS };
  return applyTheme({}, { persist: true, ...options });
}
