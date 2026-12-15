import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  SUPPORTED_LOCALES,
  detectLocale,
  setLocale,
  getLocale,
  t,
  formatBytesLocalized,
  formatNumber,
  isRTL,
  getDirection,
  registerLocale,
  onLocaleChange,
} from '../src/ui/i18n.js';

import {
  THEMES,
  ACCENT_COLORS,
  applyTheme,
  getThemeState,
  initTheme,
  resetTheme,
  resolveTheme,
  resolveReducedMotion,
  onThemeChange,
} from '../src/ui/themes.js';

import { CommandRegistry, mountCommandPalette } from '../src/ui/command-palette.js';

import {
  ShortcutManager,
  DEFAULT_SHORTCUTS,
  normalizeCombo,
  formatComboForDisplay,
} from '../src/ui/shortcuts.js';

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

function createMockDocument() {
  const props = new Map();
  const root = {
    lang: '',
    dir: '',
    dataset: {},
    style: {
      colorScheme: '',
      fontSize: '',
      setProperty: (k, v) => props.set(k, v),
      getPropertyValue: (k) => props.get(k) || '',
    },
  };
  return { documentElement: root };
}

describe('ui/i18n', () => {
  it('supports pt-BR, en, es, fr, de, and ja locales', () => {
    const codes = SUPPORTED_LOCALES.map((l) => l.code);
    assert.deepEqual(codes, ['pt-BR', 'en', 'es', 'fr', 'de', 'ja']);

    for (const code of codes) {
      const translated = t('action.compress', {}, code);
      assert.ok(translated && translated !== 'action.compress', `Missing translation for ${code}`);
    }
  });

  it('interpolates parameters and falls back cleanly', () => {
    assert.equal(t('status.done', { percent: 68 }, 'en'), 'Done! Saved 68%');
    assert.equal(t('status.processing', { count: 4 }, 'pt-BR'), 'Processando 4 imagem(ns)...');
    assert.equal(t('nonexistent.key', {}, 'en'), 'nonexistent.key');
  });

  it('formats bytes and numbers according to locale', () => {
    const threeMB = 3 * 1024 * 1024;
    assert.equal(formatBytesLocalized(0, 1, 'en'), '0 B');
    assert.equal(formatBytesLocalized(threeMB, 1, 'en'), '3.0 MB');
    assert.equal(formatBytesLocalized(threeMB, 1, 'pt-BR'), '3,0 MB');
    assert.equal(formatBytesLocalized(threeMB, 1, 'de'), '3,0 MB');
    assert.equal(formatBytesLocalized(threeMB, 1, 'ja'), '3.0 MB');
    assert.equal(formatNumber(1234.5, { minimumFractionDigits: 1 }, 'en'), '1,234.5');
  });

  it('detects locale from storage and navigator with prefix fallback', () => {
    const storage = createMemoryStorage({ 'pixlim.locale': 'fr' });
    assert.equal(detectLocale({ languages: ['en-US'] }, storage), 'fr');

    const emptyStorage = createMemoryStorage();
    assert.equal(detectLocale({ languages: ['ja-JP', 'en-US'] }, emptyStorage), 'ja');
    assert.equal(detectLocale({ language: 'pt-PT' }, emptyStorage), 'pt-BR');
    assert.equal(detectLocale({ language: 'xx-XX' }, emptyStorage), 'pt-BR');
  });

  it('handles RTL flag, document attributes, and change subscribers', () => {
    const doc = createMockDocument();
    const storage = createMemoryStorage();
    const events = [];
    const unsub = onLocaleChange((loc, meta) => events.push({ loc, meta }));

    registerLocale('ar', { 'action.compress': 'ضغط' }, { rtl: true });
    setLocale('ar', { doc, storage });

    assert.equal(getLocale(), 'ar');
    assert.equal(isRTL(), true);
    assert.equal(getDirection(), 'rtl');
    assert.equal(doc.documentElement.lang, 'ar');
    assert.equal(doc.documentElement.dir, 'rtl');
    assert.equal(events.length, 1);
    assert.equal(events[0].meta.rtl, true);

    setLocale('en', { doc, storage });
    assert.equal(isRTL(), false);
    assert.equal(getDirection(), 'ltr');
    unsub();
  });
});

describe('ui/themes', () => {
  it('applies dark, light, oled, and high-contrast themes with tokens', () => {
    const doc = createMockDocument();
    const storage = createMemoryStorage();

    for (const themeId of Object.keys(THEMES)) {
      const state = applyTheme({ theme: themeId }, { doc, storage });
      assert.equal(state.resolved.theme, themeId);
      assert.equal(doc.documentElement.dataset.theme, themeId);
    }

    applyTheme({ theme: 'oled' }, { doc, storage });
    assert.equal(doc.documentElement.style.getPropertyValue('--bg'), '#000000');

    applyTheme({ theme: 'high-contrast' }, { doc, storage });
    assert.equal(doc.documentElement.style.getPropertyValue('--border'), '#ffffff');
  });

  it('supports accent presets, custom hex, font scaling, and reduced motion', () => {
    const doc = createMockDocument();
    const storage = createMemoryStorage();

    applyTheme(
      { theme: 'dark', accent: 'emerald', fontSize: 'large', reducedMotion: 'on' },
      { doc, storage }
    );
    assert.equal(doc.documentElement.style.getPropertyValue('--accent'), ACCENT_COLORS.emerald.primary);
    assert.equal(doc.documentElement.style.fontSize, '115%');
    assert.equal(doc.documentElement.dataset.reducedMotion, 'true');

    applyTheme({ accent: '#ff5500', fontSize: 1.25 }, { doc, storage });
    assert.equal(doc.documentElement.dataset.accent, 'custom');
    assert.equal(doc.documentElement.style.getPropertyValue('--accent'), '#ff5500');
    assert.equal(doc.documentElement.style.fontSize, '125%');
  });

  it('resolves auto theme and reduced-motion from media queries', () => {
    const winLight = {
      matchMedia: (q) => ({ matches: q === '(prefers-color-scheme: light)' }),
    };
    const winContrast = {
      matchMedia: (q) => ({ matches: q === '(prefers-contrast: more)' || q === '(prefers-reduced-motion: reduce)' }),
    };

    assert.equal(resolveTheme('auto', winLight), 'light');
    assert.equal(resolveTheme('auto', winContrast), 'high-contrast');
    assert.equal(resolveReducedMotion('auto', winContrast), true);
    assert.equal(resolveReducedMotion('off', winContrast), false);
  });

  it('persists via initTheme, notifies listeners, and resets defaults', () => {
    const doc = createMockDocument();
    const storage = createMemoryStorage({
      'pixlim.theme.prefs': JSON.stringify({ theme: 'oled', accent: 'rose', fontSize: 'large', reducedMotion: 'on' }),
    });

    const notified = [];
    const unsub = onThemeChange((s) => notified.push(s.resolved.theme));

    const handle = initTheme({ doc, storage });
    assert.equal(handle.resolved.theme, 'oled');
    assert.equal(getThemeState().resolved.accent.id, 'rose');

    resetTheme({ doc, storage });
    assert.equal(getThemeState().prefs.theme, 'auto');
    assert.ok(notified.includes('oled'));

    handle.destroy();
    unsub();
  });
});

describe('ui/command-palette', () => {
  it('registers, searches accent-insensitively, filters, and executes commands', async () => {
    const registry = new CommandRegistry();
    let ran = null;

    registry.registerMany([
      {
        id: 'compress-webp',
        title: 'Converter para WebP (Qualidade 82%)',
        category: 'preset',
        keywords: ['webp', 'compressao', 'otimizar'],
        run: () => {
          ran = 'webp';
          return 'ok';
        },
      },
      {
        id: 'toggle-theme',
        title: 'Alternar Tema Escuro',
        category: 'theme',
        keywords: ['dark', 'oled'],
        when: () => true,
        run: () => {
          ran = 'theme';
        },
      },
      {
        id: 'hidden-cmd',
        title: 'Hidden Command',
        when: () => false,
        run: () => {},
      },
    ]);

    const byAccent = registry.search('compressão');
    assert.equal(byAccent.length, 1);
    assert.equal(byAccent[0].id, 'compress-webp');

    const byCategory = registry.search('', { category: 'theme' });
    assert.equal(byCategory.length, 1);
    assert.equal(byCategory[0].id, 'toggle-theme');

    assert.equal(registry.search('Hidden').length, 0);

    const res = await registry.execute('compress-webp');
    assert.equal(res, 'ok');
    assert.equal(ran, 'webp');
    assert.equal(registry.getRecent()[0].id, 'compress-webp');
  });

  it('toggles on Ctrl+K / Cmd+K via mountCommandPalette', () => {
    const registry = new CommandRegistry();
    registry.register({ id: 'ping', title: 'Ping', run: () => 'pong' });

    const listeners = new Map();
    const mockWin = {
      addEventListener: (ev, fn) => listeners.set(ev, fn),
      removeEventListener: (ev) => listeners.delete(ev),
    };

    const palette = mountCommandPalette({ registry, win: mockWin, doc: undefined });
    assert.equal(palette.isOpen(), false);

    let prevented = false;
    listeners.get('keydown')({
      key: 'k',
      ctrlKey: true,
      preventDefault: () => { prevented = true; },
    });
    assert.equal(prevented, true);
    assert.equal(palette.isOpen(), true);

    listeners.get('keydown')({
      key: 'Escape',
      preventDefault: () => {},
    });
    assert.equal(palette.isOpen(), false);

    palette.destroy();
    assert.equal(listeners.has('keydown'), false);
  });
});

describe('ui/shortcuts', () => {
  it('normalizes and formats shortcut combos', () => {
    assert.equal(normalizeCombo('Mod+Shift+Z'), 'mod+shift+z');
    assert.equal(normalizeCombo('Cmd+Shift+Z'), 'meta+shift+z');
    assert.equal(normalizeCombo('Ctrl + S'), 'ctrl+s');
    assert.equal(normalizeCombo('Space'), 'space');
    assert.equal(formatComboForDisplay('mod+s', { isMac: false }), 'Ctrl+S');
    assert.equal(formatComboForDisplay('mod+shift+z', { isMac: true }), '⌘⇧Z');
  });

  it('matches shortcuts, respects input focus, and produces ? help overlay data', () => {
    const manager = new ShortcutManager();
    const calls = [];

    manager.registerMany([
      {
        combo: 'mod+s',
        category: 'file',
        description: 'Download image',
        handler: () => calls.push('save'),
      },
      {
        combo: 'r',
        category: 'editor',
        description: 'Rotate 90°',
        handler: () => calls.push('rotate'),
      },
      {
        combo: '?',
        category: 'navigation',
        description: 'Show help',
        handler: () => calls.push('help'),
      },
    ]);

    // Single-key ignored inside input, mod+s still allowed
    assert.equal(manager.handleKeydown({ key: 'r', target: { tagName: 'INPUT' } }), false);
    assert.equal(manager.handleKeydown({ key: 's', ctrlKey: true, target: { tagName: 'INPUT' }, preventDefault() {} }), true);

    // '?' with shiftKey matches '?'
    assert.equal(manager.handleKeydown({ key: '?', shiftKey: true, preventDefault() {} }), true);
    assert.equal(manager.handleKeydown({ key: 'r', preventDefault() {} }), true);

    assert.deepEqual(calls, ['save', 'help', 'rotate']);

    const help = manager.getHelpData({ isMac: false });
    assert.equal(help.all.length, 3);
    assert.equal(help.groups.length, 3);
    assert.ok(DEFAULT_SHORTCUTS.some((s) => s.combo === '?'));
  });
});
