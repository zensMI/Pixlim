const MODIFIERS = new Set(['ctrl', 'control', 'meta', 'cmd', 'command', 'mod', 'alt', 'option', 'shift']);

const KEY_ALIASES = {
  ' ': 'space',
  spacebar: 'space',
  esc: 'escape',
  del: 'delete',
  return: 'enter',
  up: 'arrowup',
  down: 'arrowdown',
  left: 'arrowleft',
  right: 'arrowright',
};

/**
 * Default Pixlim shortcut definitions (descriptions can be overridden or localized).
 */
export const DEFAULT_SHORTCUTS = [
  { combo: 'mod+k', category: 'navigation', description: 'Abrir paleta de comandos' },
  { combo: '?', category: 'navigation', description: 'Mostrar atalhos de teclado' },
  { combo: 'mod+v', category: 'file', description: 'Colar imagem da área de transferência' },
  { combo: 'mod+s', category: 'file', description: 'Baixar imagem otimizada' },
  { combo: 'space', category: 'view', description: 'Alternar comparação antes/depois' },
  { combo: 'r', category: 'editor', description: 'Rotacionar imagem 90°' },
  { combo: 'c', category: 'editor', description: 'Ativar recorte (Crop)' },
  { combo: 'mod+z', category: 'editor', description: 'Desfazer última edição' },
  { combo: 'mod+shift+z', category: 'editor', description: 'Refazer edição' },
];

/**
 * Normalize a key name into a canonical lowercase token.
 * @param {string} key
 * @returns {string}
 */
export function normalizeKey(key) {
  const lower = String(key || '').toLowerCase();
  return KEY_ALIASES[lower] || lower;
}

/**
 * Normalize a shortcut combo string (e.g. `'Cmd+Shift+Z'` -> `'mod+shift+z'`).
 * @param {string} combo
 * @returns {string}
 */
export function normalizeCombo(combo) {
  if (!combo || typeof combo !== 'string') {
    throw new TypeError('Shortcut combo must be a non-empty string');
  }

  const parts = combo
    .split('+')
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);

  let mod = false;
  let ctrl = false;
  let meta = false;
  let alt = false;
  let shift = false;
  let key = '';

  for (const part of parts) {
    if (part === 'mod') {
      mod = true;
    } else if (part === 'ctrl' || part === 'control') {
      ctrl = true;
    } else if (part === 'meta' || part === 'cmd' || part === 'command') {
      meta = true;
    } else if (part === 'alt' || part === 'option') {
      alt = true;
    } else if (part === 'shift') {
      shift = true;
    } else if (!MODIFIERS.has(part)) {
      key = normalizeKey(part);
    }
  }

  if (!key) {
    throw new TypeError(`Invalid shortcut combo (missing key): "${combo}"`);
  }

  const tokens = [];
  if (mod) tokens.push('mod');
  if (ctrl) tokens.push('ctrl');
  if (meta) tokens.push('meta');
  if (alt) tokens.push('alt');
  if (shift) tokens.push('shift');
  tokens.push(key);

  return tokens.join('+');
}

/**
 * Format a normalized combo for human-readable UI display.
 * @param {string} combo
 * @param {{ isMac?: boolean }} [options]
 * @returns {string}
 */
export function formatComboForDisplay(combo, options = {}) {
  const isMac = options.isMac ?? (typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform || ''));
  const parts = normalizeCombo(combo).split('+');

  return parts
    .map((part) => {
      if (part === 'mod') return isMac ? '⌘' : 'Ctrl';
      if (part === 'ctrl') return 'Ctrl';
      if (part === 'meta') return isMac ? '⌘' : 'Meta';
      if (part === 'alt') return isMac ? '⌥' : 'Alt';
      if (part === 'shift') return isMac ? '⇧' : 'Shift';
      if (part === 'space') return 'Space';
      if (part === 'escape') return 'Esc';
      if (part.length === 1) return part.toUpperCase();
      return part.charAt(0).toUpperCase() + part.slice(1);
    })
    .join(isMac ? '' : '+');
}

function isEditableTarget(target) {
  if (!target || typeof target !== 'object') return false;
  if (target.isContentEditable) return true;
  const tag = String(target.tagName || '').toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

function matchesEvent(normalizedCombo, event) {
  const parts = normalizedCombo.split('+');
  const expectedKey = parts[parts.length - 1];
  const eventKey = normalizeKey(event.key === ' ' ? 'space' : event.key);

  if (eventKey !== expectedKey) return false;

  const wantsMod = parts.includes('mod');
  const wantsCtrl = parts.includes('ctrl');
  const wantsMeta = parts.includes('meta');
  const wantsAlt = parts.includes('alt');
  const wantsShift = parts.includes('shift');

  const hasCtrl = Boolean(event.ctrlKey);
  const hasMeta = Boolean(event.metaKey);
  const hasAlt = Boolean(event.altKey);
  const hasShift = Boolean(event.shiftKey);

  if (hasAlt !== wantsAlt) return false;

  // '?' is produced with Shift on most keyboards, so allow shiftKey when matching '?'
  if (expectedKey !== '?' && hasShift !== wantsShift) return false;

  if (wantsMod) {
    return (hasCtrl || hasMeta) && !(hasCtrl && hasMeta);
  }

  return hasCtrl === wantsCtrl && hasMeta === wantsMeta;
}

/**
 * Keyboard shortcut manager with `?` help overlay data generation.
 */
export class ShortcutManager {
  constructor() {
    /** @type {Map<string, object>} */
    this.shortcuts = new Map();
    this.helpOpen = false;
  }

  /**
   * Register a keyboard shortcut.
   * @param {{
   *   combo: string,
   *   description: string,
   *   category?: string,
   *   allowInInput?: boolean,
   *   preventDefault?: boolean,
   *   when?: () => boolean,
   *   handler: (event: KeyboardEvent) => any
   * }} config
   */
  register(config) {
    if (!config || typeof config.handler !== 'function') {
      throw new TypeError('Shortcut must provide a handler function');
    }
    const normalized = normalizeCombo(config.combo);
    this.shortcuts.set(normalized, {
      category: 'general',
      allowInInput: false,
      preventDefault: true,
      ...config,
      combo: normalized,
    });
    return this;
  }

  /**
   * Register multiple shortcuts at once.
   * @param {Array<Parameters<ShortcutManager['register']>[0]>} list
   */
  registerMany(list) {
    for (const item of list) {
      this.register(item);
    }
    return this;
  }

  /**
   * Unregister a shortcut by combo string.
   * @param {string} combo
   * @returns {boolean}
   */
  unregister(combo) {
    return this.shortcuts.delete(normalizeCombo(combo));
  }

  /**
   * Clear all registered shortcuts.
   */
  clear() {
    this.shortcuts.clear();
  }

  /**
   * Handle a keydown event against registered shortcuts.
   * @param {KeyboardEvent} event
   * @returns {boolean} True if a shortcut matched and ran
   */
  handleKeydown(event) {
    if (!event || !event.key) return false;

    const inInput = isEditableTarget(event.target);
    const hasPrimaryModifier = Boolean(event.ctrlKey || event.metaKey);

    for (const entry of this.shortcuts.values()) {
      if (!matchesEvent(entry.combo, event)) continue;
      if (inInput && !entry.allowInInput && !hasPrimaryModifier && entry.combo !== 'escape') {
        continue;
      }
      if (typeof entry.when === 'function' && !entry.when()) {
        continue;
      }

      if (entry.preventDefault && typeof event.preventDefault === 'function') {
        event.preventDefault();
      }
      entry.handler(event);
      return true;
    }

    return false;
  }

  /**
   * Attach keydown listener to a target (defaults to `window`).
   * @param {EventTarget|undefined} [target=globalThis.window]
   * @returns {() => void} Unbind function
   */
  bind(target = globalThis.window) {
    if (!target?.addEventListener) return () => {};
    const listener = (e) => this.handleKeydown(e);
    target.addEventListener('keydown', listener);
    return () => target.removeEventListener?.('keydown', listener);
  }

  /**
   * Generate structured shortcut documentation for the `?` help overlay.
   * @param {{ isMac?: boolean, includeInactive?: boolean }} [options]
   */
  getHelpData(options = {}) {
    const { isMac, includeInactive = false } = options;
    const all = [];
    const byCategory = new Map();

    for (const entry of this.shortcuts.values()) {
      if (!includeInactive && typeof entry.when === 'function' && !entry.when()) {
        continue;
      }
      const item = {
        combo: entry.combo,
        displayCombo: formatComboForDisplay(entry.combo, { isMac }),
        description: entry.description,
        category: entry.category,
      };
      all.push(item);

      if (!byCategory.has(entry.category)) {
        byCategory.set(entry.category, []);
      }
      byCategory.get(entry.category).push(item);
    }

    const groups = Array.from(byCategory.entries()).map(([category, items]) => ({
      category,
      items,
    }));

    return { groups, all };
  }
}
