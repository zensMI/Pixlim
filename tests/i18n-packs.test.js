import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  SUPPORTED_LOCALES,
  OLED_THEME_TOKENS,
  isRtlLocale,
  detectPreferredLocale,
  translateKey,
  formatLocalizedBytes,
  buildThemeTokens,
} from '../src/ui/i18n-packs.js';

describe('i18n-packs module (#456-#460)', () => {
  describe('SUPPORTED_LOCALES (#457, #460)', () => {
    it('includes pt-BR, en, es, fr, de, ja, ar, and he', () => {
      const expected = ['pt-BR', 'en', 'es', 'fr', 'de', 'ja', 'ar', 'he'];
      for (const locale of expected) {
        assert.ok(
          SUPPORTED_LOCALES.includes(locale),
          `Expected SUPPORTED_LOCALES to include ${locale}`
        );
      }
      assert.equal(SUPPORTED_LOCALES.length, expected.length);
    });
  });

  describe('isRtlLocale (#460)', () => {
    it('returns true for Arabic and Hebrew locales including regional variants', () => {
      assert.equal(isRtlLocale('ar'), true);
      assert.equal(isRtlLocale('he'), true);
      assert.equal(isRtlLocale('ar-SA'), true);
      assert.equal(isRtlLocale('he-IL'), true);
      assert.equal(isRtlLocale('AR_EG'), true);
    });

    it('returns false for LTR locales and invalid inputs', () => {
      for (const locale of ['pt-BR', 'en', 'en-US', 'es', 'fr', 'de', 'ja', '', null, undefined]) {
        assert.equal(isRtlLocale(locale), false, `Expected ${String(locale)} to be LTR`);
      }
    });
  });

  describe('detectPreferredLocale (#458)', () => {
    it('matches exact and regional navigator language lists to SUPPORTED_LOCALES', () => {
      assert.equal(detectPreferredLocale(['es-MX', 'en-US']), 'es');
      assert.equal(detectPreferredLocale(['fr-CA', 'de']), 'fr');
      assert.equal(detectPreferredLocale(['ar-SA', 'en']), 'ar');
      assert.equal(detectPreferredLocale(['he-IL']), 'he');
      assert.equal(detectPreferredLocale(['pt-PT', 'en']), 'pt-BR');
      assert.equal(detectPreferredLocale(['ja-JP']), 'ja');
      assert.equal(detectPreferredLocale(['EN-GB']), 'en');
    });

    it('skips unsupported languages and falls back to pt-BR when none match', () => {
      assert.equal(detectPreferredLocale(['ko-KR', 'zh-CN', 'de-AT']), 'de');
      assert.equal(detectPreferredLocale(['ko-KR', 'zh-CN']), 'pt-BR');
      assert.equal(detectPreferredLocale([]), 'pt-BR');
      assert.equal(detectPreferredLocale(null), 'pt-BR');
      assert.equal(detectPreferredLocale(undefined), 'pt-BR');
    });
  });

  describe('translateKey (#457)', () => {
    const coreKeys = [
      'app.title',
      'dropzone.title',
      'action.compress',
      'action.download',
      'settings.format',
      'settings.quality',
      'status.done',
      'theme.oled',
    ];

    it('returns non-empty translated strings for core UI keys across all supported locales', () => {
      for (const locale of SUPPORTED_LOCALES) {
        for (const key of coreKeys) {
          const translated = translateKey(locale, key);
          assert.equal(typeof translated, 'string');
          assert.ok(
            translated.trim().length > 0 && translated !== key,
            `Expected non-empty translation for ${locale}:${key}`
          );
        }
      }
    });

    it('resolves regional locales and uses fallback when key is missing', () => {
      assert.equal(translateKey('en-US', 'action.compress'), translateKey('en', 'action.compress'));
      assert.equal(translateKey('ar-SA', 'action.compress'), translateKey('ar', 'action.compress'));
      assert.equal(translateKey('en', 'nonexistent.key', 'Fallback Label'), 'Fallback Label');
    });
  });

  describe('formatLocalizedBytes (#459)', () => {
    it('formats byte values with localized decimal separators and units', () => {
      const threeMb = 3 * 1024 * 1024;
      assert.equal(formatLocalizedBytes(threeMb, 'pt-BR'), '3,0 MB');
      assert.equal(formatLocalizedBytes(threeMb, 'en'), '3.0 MB');
      assert.equal(formatLocalizedBytes(512, 'en'), '512 B');
      assert.equal(formatLocalizedBytes(0, 'en'), '0 B');
      assert.equal(formatLocalizedBytes(-10, 'pt-BR'), '0 B');
    });

    it('formats bytes for all supported locales without throwing', () => {
      for (const locale of SUPPORTED_LOCALES) {
        const formatted = formatLocalizedBytes(1536, locale);
        assert.equal(typeof formatted, 'string');
        assert.match(formatted, /KB$/);
      }
    });
  });

  describe('OLED_THEME_TOKENS & buildThemeTokens (#456)', () => {
    it('exposes OLED_THEME_TOKENS with pure black --bg', () => {
      assert.equal(OLED_THEME_TOKENS['--bg'], '#000000');
      assert.ok(OLED_THEME_TOKENS['--surface']);
      assert.ok(OLED_THEME_TOKENS['--text']);
    });

    it('builds tokens for dark, light, and oled modes with validated hex accents', () => {
      const oled = buildThemeTokens('oled', '#10b981');
      assert.equal(oled['--bg'], '#000000');
      assert.equal(oled['--accent'], '#10b981');
      assert.ok(oled['--accent-hover']);
      assert.ok(oled['--accent-soft']);

      const dark = buildThemeTokens('dark', '#F43F5E');
      assert.notEqual(dark['--bg'], '#000000');
      assert.equal(dark['--accent'], '#f43f5e');

      const light = buildThemeTokens('light', '#0af');
      assert.notEqual(light['--bg'], '#000000');
      assert.equal(light['--accent'], '#00aaff');
    });

    it('rejects unsupported theme modes and invalid hex accent colors', () => {
      assert.throws(() => buildThemeTokens('neon', '#6366f1'), RangeError);
      assert.throws(() => buildThemeTokens('oled', 'not-a-hex'), RangeError);
      assert.throws(() => buildThemeTokens('dark', '#12345'), RangeError);
      assert.throws(() => buildThemeTokens('light', '#zzzzzz'), RangeError);
      assert.throws(() => buildThemeTokens('oled', ''), RangeError);
    });
  });
});
