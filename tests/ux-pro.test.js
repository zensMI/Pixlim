import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILT_IN_SAMPLES,
  ONBOARDING_TIPS,
  compareConfigs,
  copyImageToClipboard,
  createUxModeState,
  duplicateBatchItem,
  evaluateQualityTrafficLight,
  exportUserBackup,
  getContextualHint,
  importUserBackup,
  reorderBatchItems
} from '../src/ui/ux-pro.js';

describe('ux-pro module', () => {
  describe('copyImageToClipboard (#403)', () => {
    it('returns { copied: true } when nav.clipboard.write succeeds without globals', async () => {
      let written = null;
      const nav = {
        clipboard: {
          write: async (items) => {
            written = items;
          }
        }
      };
      const blob = new Blob(['png-bytes'], { type: 'image/png' });
      const result = await copyImageToClipboard(blob, nav);
      assert.deepEqual(result, { copied: true });
      assert.ok(Array.isArray(written) && written.length === 1);
    });

    it('returns { copied: false, reason: "unsupported" } when clipboard API is unavailable or blob is missing', async () => {
      const blob = new Blob(['png-bytes'], { type: 'image/png' });
      assert.deepEqual(await copyImageToClipboard(blob, null), { copied: false, reason: 'unsupported' });
      assert.deepEqual(await copyImageToClipboard(blob, {}), { copied: false, reason: 'unsupported' });
      assert.deepEqual(await copyImageToClipboard(blob, { clipboard: {} }), { copied: false, reason: 'unsupported' });
      assert.deepEqual(
        await copyImageToClipboard(null, { clipboard: { write: async () => {} } }),
        { copied: false, reason: 'unsupported' }
      );
    });
  });

  describe('compareConfigs (#406)', () => {
    it('returns empty diff keys and summary when configs match', () => {
      const res = compareConfigs({ format: 'webp', quality: 80 }, { format: 'webp', quality: 80 });
      assert.equal(res.equal, true);
      assert.deepEqual(res.keys, []);
      assert.deepEqual(res.diffs, []);
      assert.match(res.summary, /no differences/i);
    });

    it('returns diff keys and readable summary when configs differ', () => {
      const res = compareConfigs(
        { format: 'webp', quality: 80, stripMetadata: true },
        { format: 'avif', quality: 65, stripMetadata: true }
      );
      assert.equal(res.equal, false);
      assert.deepEqual(res.keys, ['format', 'quality']);
      assert.equal(res.diffs.length, 2);
      assert.match(res.summary, /format/);
      assert.match(res.summary, /quality/);
    });
  });

  describe('batch item helpers (#411, #415)', () => {
    it('reorders batch items immutably', () => {
      const items = [
        { id: 'a', name: 'one.png' },
        { id: 'b', name: 'two.png' },
        { id: 'c', name: 'three.png' }
      ];
      const snapshot = structuredClone(items);
      const reordered = reorderBatchItems(items, 0, 2);

      assert.deepEqual(items, snapshot);
      assert.deepEqual(reordered.map((x) => x.id), ['b', 'c', 'a']);
      assert.notEqual(reordered, items);
    });

    it('returns a shallow copy when reorder indices are invalid or equal', () => {
      const items = [{ id: 'a' }, { id: 'b' }];
      assert.deepEqual(reorderBatchItems(items, 1, 1), items);
      assert.deepEqual(reorderBatchItems(items, -1, 1), items);
      assert.deepEqual(reorderBatchItems(items, 0, 5), items);
      assert.notEqual(reorderBatchItems(items, 0, 0), items);
    });

    it('duplicates a batch item immutably right after the original', () => {
      const items = [
        { id: 'a', quality: 80 },
        { id: 'b', quality: 90 }
      ];
      const snapshot = structuredClone(items);
      const duplicated = duplicateBatchItem(items, 'a', 'a-copy');

      assert.deepEqual(items, snapshot);
      assert.deepEqual(duplicated, [
        { id: 'a', quality: 80 },
        { id: 'a-copy', quality: 80 },
        { id: 'b', quality: 90 }
      ]);
      duplicated[1].quality = 50;
      assert.equal(items[0].quality, 80);
    });
  });

  describe('evaluateQualityTrafficLight (#421)', () => {
    it('returns excellent, good, or aggressive based on quality and format', () => {
      assert.equal(evaluateQualityTrafficLight(85, 'image/jpeg'), 'excellent');
      assert.equal(evaluateQualityTrafficLight(70, 'image/jpeg'), 'good');
      assert.equal(evaluateQualityTrafficLight(40, 'image/jpeg'), 'aggressive');
      assert.equal(evaluateQualityTrafficLight(68, 'image/avif'), 'excellent');
      assert.equal(evaluateQualityTrafficLight(50, 'image/avif'), 'good');
      assert.equal(evaluateQualityTrafficLight(30, 'image/avif'), 'aggressive');
      assert.equal(evaluateQualityTrafficLight(10, 'image/png'), 'excellent');
    });
  });

  describe('getContextualHint (#422)', () => {
    it('suggests WebP for opaque PNGs', () => {
      const hint = getContextualHint({ mimeType: 'image/png', hasAlpha: false, bytes: 500_000 });
      assert.ok(hint);
      assert.equal(hint.suggestedFormat, 'image/webp');
      assert.match(hint.message, /webp/i);
    });

    it('suggests AVIF or WebP for large JPEGs and returns null for small optimal files', () => {
      const largeJpeg = getContextualHint({ mimeType: 'image/jpeg', hasAlpha: false, bytes: 3 * 1024 * 1024 });
      assert.ok(largeJpeg);
      assert.equal(largeJpeg.suggestedFormat, 'image/avif');

      const smallWebp = getContextualHint({ mimeType: 'image/webp', hasAlpha: false, bytes: 40_000 });
      assert.equal(smallWebp, null);
    });
  });

  describe('samples, onboarding, UX mode state, and backup (#407, #409, #410, #412, #416, #424, #425)', () => {
    it('provides built-in samples and 3 onboarding tips', () => {
      assert.ok(Array.isArray(BUILT_IN_SAMPLES) && BUILT_IN_SAMPLES.length >= 3);
      for (const sample of BUILT_IN_SAMPLES) {
        assert.ok(sample.id && sample.name && sample.mimeType);
      }
      assert.ok(Array.isArray(ONBOARDING_TIPS) && ONBOARDING_TIPS.length === 3);
      for (const tip of ONBOARDING_TIPS) {
        assert.ok(tip.id && tip.title && tip.description);
      }
    });

    it('creates UX mode state with Zen, Kiosk, Drop & Go, and List/Grid view', () => {
      const defaults = createUxModeState();
      assert.deepEqual(defaults, {
        zenMode: false,
        kioskMode: false,
        dropAndGo: false,
        viewMode: 'grid'
      });

      const custom = createUxModeState({
        zenMode: true,
        kioskMode: true,
        dropAndGo: true,
        viewMode: 'list'
      });
      assert.deepEqual(custom, {
        zenMode: true,
        kioskMode: true,
        dropAndGo: true,
        viewMode: 'list'
      });
    });

    it('exports and imports user backup JSON round-trip and rejects invalid backups', () => {
      const state = {
        ux: createUxModeState({ zenMode: true, viewMode: 'list' }),
        presets: [{ name: 'Blog', format: 'webp', quality: 82 }]
      };
      const json = exportUserBackup(state);
      assert.equal(typeof json, 'string');
      const restored = importUserBackup(json);
      assert.deepEqual(restored, state);

      assert.throws(() => importUserBackup('not-json'));
      assert.throws(() => importUserBackup(JSON.stringify({ version: 999, state: {} })));
      assert.throws(() => importUserBackup(JSON.stringify({ version: 1 })));
    });
  });
});
