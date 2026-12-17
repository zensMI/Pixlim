import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  INLINE_GLOSSARY,
  OFFLINE_PRIVACY_STATEMENT,
  createAriaAnnouncer,
  mapToColorblindPalette,
  parseVoiceCommand,
  resolveA11yPreferences,
  shouldConfirmBatchDiscard
} from '../src/ui/a11y-tools.js';

describe('a11y-tools module', () => {
  describe('createAriaAnnouncer (#451)', () => {
    it('emits polite and assertive messages to a function sink', () => {
      const events = [];
      const announcer = createAriaAnnouncer((message, politeness) => {
        events.push({ message, politeness });
      });

      const first = announcer.announce('Image compressed');
      const second = announcer.assertive('Export failed');
      const third = announcer.polite('3 files queued');

      assert.deepEqual(first, { message: 'Image compressed', politeness: 'polite' });
      assert.deepEqual(second, { message: 'Export failed', politeness: 'assertive' });
      assert.deepEqual(third, { message: '3 files queued', politeness: 'polite' });
      assert.deepEqual(events, [
        { message: 'Image compressed', politeness: 'polite' },
        { message: 'Export failed', politeness: 'assertive' },
        { message: '3 files queued', politeness: 'polite' }
      ]);
    });

    it('updates aria-live and textContent on an element-like sink and ignores blank messages', () => {
      const attrs = {};
      const elementSink = {
        textContent: '',
        setAttribute(name, value) {
          attrs[name] = value;
        }
      };

      const announcer = createAriaAnnouncer(elementSink);
      assert.equal(announcer.announce('   '), null);
      assert.equal(elementSink.textContent, '');

      announcer.announce('Batch ready', 'assertive');
      assert.equal(attrs['aria-live'], 'assertive');
      assert.equal(elementSink.textContent, 'Batch ready');

      announcer.announce('Fallback politeness', 'unknown');
      assert.equal(attrs['aria-live'], 'polite');
      assert.equal(elementSink.textContent, 'Fallback politeness');

      announcer.clear();
      assert.equal(elementSink.textContent, '');
    });
  });

  describe('resolveA11yPreferences (#453-#454, #461)', () => {
    it('detects high contrast, reduced motion, and large font scale from injected mediaQueryFn', () => {
      const mq = (query) => ({
        matches:
          query.includes('prefers-contrast: more') ||
          query.includes('prefers-reduced-motion: reduce')
      });

      const prefs = resolveA11yPreferences(mq, { fontScale: 'large' });
      assert.deepEqual(prefs, {
        highContrast: true,
        reducedMotion: true,
        fontScale: 'large'
      });
    });

    it('defaults safely when mediaQueryFn is missing or returns booleans', () => {
      assert.deepEqual(resolveA11yPreferences(null), {
        highContrast: false,
        reducedMotion: false,
        fontScale: 'normal'
      });

      const boolMq = (query) => query.includes('prefers-reduced-motion: reduce');
      assert.deepEqual(resolveA11yPreferences(boolMq, { rootFontSize: 20 }), {
        highContrast: false,
        reducedMotion: true,
        fontScale: 'large'
      });
    });
  });

  describe('INLINE_GLOSSARY (#464) and OFFLINE_PRIVACY_STATEMENT (#475)', () => {
    it('provides frozen glossary entries for key image formats and metrics', () => {
      assert.ok(Object.isFrozen(INLINE_GLOSSARY));
      for (const key of ['WebP', 'AVIF', 'EXIF', 'SSIM', 'PSNR']) {
        assert.ok(INLINE_GLOSSARY[key], `Missing glossary entry for ${key}`);
        assert.equal(typeof INLINE_GLOSSARY[key].term, 'string');
        assert.equal(typeof INLINE_GLOSSARY[key].fullName, 'string');
        assert.equal(typeof INLINE_GLOSSARY[key].description, 'string');
        assert.ok(INLINE_GLOSSARY[key].description.length > 10);
      }
    });

    it('provides a clear offline privacy statement', () => {
      assert.ok(Object.isFrozen(OFFLINE_PRIVACY_STATEMENT));
      assert.equal(typeof OFFLINE_PRIVACY_STATEMENT.title, 'string');
      assert.equal(typeof OFFLINE_PRIVACY_STATEMENT.summary, 'string');
      assert.match(OFFLINE_PRIVACY_STATEMENT.summary, /local|offline|browser/i);
      assert.ok(Array.isArray(OFFLINE_PRIVACY_STATEMENT.guarantees));
      assert.ok(OFFLINE_PRIVACY_STATEMENT.guarantees.length >= 2);
    });
  });

  describe('mapToColorblindPalette (#469)', () => {
    it('maps t in [0, 1] to valid RGB tuples for viridis and cividis', () => {
      for (const palette of ['viridis', 'cividis']) {
        const start = mapToColorblindPalette(0, palette);
        const mid = mapToColorblindPalette(0.5, palette);
        const end = mapToColorblindPalette(1, palette);

        for (const rgb of [start, mid, end]) {
          assert.equal(rgb.length, 3);
          for (const ch of rgb) {
            assert.ok(Number.isInteger(ch));
            assert.ok(ch >= 0 && ch <= 255);
          }
        }
        assert.notDeepEqual(start, end);
      }
    });

    it('clamps out-of-range t values and rejects unknown palettes', () => {
      assert.deepEqual(mapToColorblindPalette(-0.5, 'viridis'), mapToColorblindPalette(0, 'viridis'));
      assert.deepEqual(mapToColorblindPalette(1.8, 'cividis'), mapToColorblindPalette(1, 'cividis'));
      assert.throws(() => mapToColorblindPalette(0.5, 'rainbow'), RangeError);
    });
  });

  describe('parseVoiceCommand (#467)', () => {
    it('maps spoken PT and EN commands to canonical action names', () => {
      assert.equal(parseVoiceCommand('baixar'), 'download');
      assert.equal(parseVoiceCommand('Download'), 'download');
      assert.equal(parseVoiceCommand('  resetar  '), 'reset');
      assert.equal(parseVoiceCommand('Reset'), 'reset');
      assert.equal(parseVoiceCommand('rotacionar'), 'rotate');
      assert.equal(parseVoiceCommand('rotate'), 'rotate');
      assert.equal(parseVoiceCommand('zen'), 'zen');
      assert.equal(parseVoiceCommand('modo zen'), 'zen');
    });

    it('normalizes accents/punctuation and returns null for unknown or empty transcripts', () => {
      assert.equal(parseVoiceCommand('Baixar!'), 'download');
      assert.equal(parseVoiceCommand(''), null);
      assert.equal(parseVoiceCommand('   '), null);
      assert.equal(parseVoiceCommand('play music'), null);
    });
  });

  describe('shouldConfirmBatchDiscard (#470)', () => {
    it('returns true when at least one item is unexported/undownloaded', () => {
      assert.equal(
        shouldConfirmBatchDiscard([
          { id: '1', exported: true },
          { id: '2', exported: false }
        ]),
        true
      );
      assert.equal(
        shouldConfirmBatchDiscard([{ id: '1', downloaded: false }]),
        true
      );
    });

    it('returns false for empty lists or when all items are exported/downloaded', () => {
      assert.equal(shouldConfirmBatchDiscard([]), false);
      assert.equal(shouldConfirmBatchDiscard(null), false);
      assert.equal(
        shouldConfirmBatchDiscard([
          { id: '1', exported: true },
          { id: '2', downloaded: true },
          { id: '3', exportedAt: 1700000000000 }
        ]),
        false
      );
    });
  });
});
