import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  SUSTAINABILITY_CONSTANTS,
  CC0_BENCHMARK_GALLERY,
  shareOptimizedFile,
  runCodecBenchmark,
  calculateSustainabilityMetrics,
  formatSustainabilityReport,
  buildComparisonGallery
} from '../src/core/ecosystem-tools.js';

describe('ecosystem-tools (#493 Web Share API helper)', () => {
  it('returns { shared: true } when nav.canShare and nav.share succeed', async () => {
    const calls = [];
    const file = { name: 'photo.webp', size: 12345, type: 'image/webp' };
    const nav = {
      canShare(payload) {
        calls.push({ type: 'canShare', payload });
        return true;
      },
      async share(payload) {
        calls.push({ type: 'share', payload });
      }
    };

    const result = await shareOptimizedFile(
      file,
      { title: 'Optimized photo', text: 'Saved 70%' },
      nav
    );

    assert.deepEqual(result, { shared: true });
    assert.equal(calls.length, 2);
    assert.equal(calls[0].type, 'canShare');
    assert.deepEqual(calls[0].payload.files, [file]);
    assert.equal(calls[0].payload.title, 'Optimized photo');
    assert.equal(calls[0].payload.text, 'Saved 70%');
    assert.equal(calls[1].type, 'share');
  });

  it('returns { shared: false, reason: "unsupported" } when nav is missing or lacks share', async () => {
    const file = { name: 'photo.webp', size: 12345, type: 'image/webp' };

    assert.deepEqual(await shareOptimizedFile(file, {}, undefined), {
      shared: false,
      reason: 'unsupported'
    });
    assert.deepEqual(await shareOptimizedFile(file, {}, null), {
      shared: false,
      reason: 'unsupported'
    });
    assert.deepEqual(await shareOptimizedFile(file, {}, {}), {
      shared: false,
      reason: 'unsupported'
    });
  });

  it('returns { shared: false, reason: "unsupported" } when nav.canShare returns false', async () => {
    const file = { name: 'photo.avif', size: 9000, type: 'image/avif' };
    let shareCalled = false;
    const nav = {
      canShare: () => false,
      async share() {
        shareCalled = true;
      }
    };

    const result = await shareOptimizedFile(file, {}, nav);
    assert.deepEqual(result, { shared: false, reason: 'unsupported' });
    assert.equal(shareCalled, false);
  });

  it('returns { shared: false, reason: "aborted" } when user cancels share', async () => {
    const file = { name: 'photo.webp', size: 1024, type: 'image/webp' };
    const nav = {
      canShare: () => true,
      async share() {
        const err = new Error('User cancelled');
        err.name = 'AbortError';
        throw err;
      }
    };

    const result = await shareOptimizedFile(file, {}, nav);
    assert.deepEqual(result, { shared: false, reason: 'aborted' });
  });
});

describe('ecosystem-tools (#495 Local Codec Benchmark)', () => {
  it('measures duration, throughput, and compression ratio and returns a deterministic sorted summary', async () => {
    const samples = [
      { id: 'img-1', name: 'sample.png', format: 'webp', inputBytes: 2 * 1024 * 1024 },
      { id: 'img-1', name: 'sample.png', format: 'avif', inputBytes: 2 * 1024 * 1024 },
      { id: 'img-1', name: 'sample.png', format: 'jpeg', inputBytes: 2 * 1024 * 1024 }
    ];

    const outputs = {
      webp: 512 * 1024,
      avif: 256 * 1024,
      jpeg: 1024 * 1024
    };

    const summary = await runCodecBenchmark(samples, async (sample) => {
      return { outputBytes: outputs[sample.format] };
    });

    assert.equal(summary.results.length, 3);
    assert.deepEqual(
      summary.results.map((r) => r.format),
      ['avif', 'webp', 'jpeg']
    );

    const avif = summary.results[0];
    assert.equal(avif.inputBytes, 2 * 1024 * 1024);
    assert.equal(avif.outputBytes, 256 * 1024);
    assert.equal(avif.compressionRatio, 0.125);
    assert.equal(avif.bytesSaved, 1792 * 1024);
    assert.ok(typeof avif.durationMs === 'number' && avif.durationMs >= 0);
    assert.ok(typeof avif.throughputMBps === 'number' && avif.throughputMBps >= 0);

    assert.equal(summary.totals.sampleCount, 3);
    assert.equal(summary.totals.totalInputBytes, 6 * 1024 * 1024);
    assert.equal(summary.totals.totalOutputBytes, 1792 * 1024);
    assert.equal(summary.smallest.format, 'avif');
    assert.ok(summary.fastest !== null);
  });

  it('handles empty samples cleanly', async () => {
    const summary = await runCodecBenchmark([], async () => 0);
    assert.deepEqual(summary.results, []);
    assert.equal(summary.totals.sampleCount, 0);
    assert.equal(summary.fastest, null);
    assert.equal(summary.smallest, null);
  });
});

describe('ecosystem-tools (#497 Sustainability / CO2 metrics exporter)', () => {
  it('calculates energy and CO2 saved with transparent methodology constants', () => {
    const oneGb = SUSTAINABILITY_CONSTANTS.BYTES_PER_GB;
    const metrics = calculateSustainabilityMetrics(oneGb, { transferCount: 10 });

    assert.equal(metrics.bytesSaved, oneGb);
    assert.equal(metrics.transferCount, 10);
    assert.equal(metrics.effectiveBytesSaved, oneGb * 10);
    assert.equal(metrics.gigabytesSaved, 10);
    assert.equal(
      metrics.energySavedKwh,
      10 * SUSTAINABILITY_CONSTANTS.DEFAULT_KWH_PER_GB
    );
    assert.equal(
      metrics.co2SavedGrams,
      10 *
        SUSTAINABILITY_CONSTANTS.DEFAULT_KWH_PER_GB *
        SUSTAINABILITY_CONSTANTS.DEFAULT_CO2_GRAMS_PER_KWH
    );
    assert.equal(metrics.methodology.kwhPerGb, SUSTAINABILITY_CONSTANTS.DEFAULT_KWH_PER_GB);
    assert.equal(
      metrics.methodology.co2GramsPerKwh,
      SUSTAINABILITY_CONSTANTS.DEFAULT_CO2_GRAMS_PER_KWH
    );
  });

  it('exports valid JSON and Markdown summary via formatSustainabilityReport', () => {
    const metrics = calculateSustainabilityMetrics(512 * 1024 * 1024, {
      kwhPerGb: 0.1,
      co2GramsPerKwh: 400
    });

    const report = formatSustainabilityReport(metrics);
    const parsed = JSON.parse(report.json);
    assert.equal(parsed.bytesSaved, 512 * 1024 * 1024);
    assert.equal(parsed.methodology.kwhPerGb, 0.1);
    assert.equal(parsed.methodology.co2GramsPerKwh, 400);

    assert.ok(report.markdown.includes('# Sustainability Report'));
    assert.ok(report.markdown.includes('kWh'));
    assert.ok(report.markdown.includes('gCO2e'));
    assert.ok(report.markdown.includes('0.1'));
    assert.ok(report.markdown.includes('400'));
  });
});

describe('ecosystem-tools (#498 CC0 benchmark gallery catalog)', () => {
  it('provides built-in CC0 reference sample descriptors', () => {
    assert.ok(Array.isArray(CC0_BENCHMARK_GALLERY));
    assert.ok(CC0_BENCHMARK_GALLERY.length >= 3);
    for (const item of CC0_BENCHMARK_GALLERY) {
      assert.equal(item.license, 'CC0-1.0');
      assert.ok(typeof item.id === 'string' && item.id.length > 0);
      assert.ok(typeof item.name === 'string' && item.name.length > 0);
      assert.ok(typeof item.inputBytes === 'number' && item.inputBytes > 0);
      assert.ok(typeof item.width === 'number' && item.width > 0);
      assert.ok(typeof item.height === 'number' && item.height > 0);
    }
  });

  it('formats a side-by-side comparison table across codecs', () => {
    const entries = [
      {
        id: 'cc0-portrait-studio',
        name: 'Studio Portrait',
        format: 'webp',
        inputBytes: 1_000_000,
        outputBytes: 300_000,
        durationMs: 12.4
      },
      {
        id: 'cc0-portrait-studio',
        name: 'Studio Portrait',
        format: 'avif',
        inputBytes: 1_000_000,
        outputBytes: 200_000,
        durationMs: 45.2
      },
      {
        id: 'cc0-landscape-alpine',
        name: 'Alpine Landscape',
        format: 'webp',
        inputBytes: 2_000_000,
        outputBytes: 800_000,
        durationMs: 20.0
      }
    ];

    const gallery = buildComparisonGallery(entries);
    assert.deepEqual(gallery.codecs, ['avif', 'webp']);
    assert.equal(gallery.rows.length, 2);
    assert.equal(gallery.rows[0].id, 'cc0-landscape-alpine');
    assert.equal(gallery.rows[1].id, 'cc0-portrait-studio');

    assert.ok(gallery.markdown.includes('| Sample | Input | avif | webp |'));
    assert.ok(gallery.markdown.includes('Alpine Landscape'));
    assert.ok(gallery.markdown.includes('Studio Portrait'));
    assert.ok(gallery.markdown.includes('80.0% saved'));
  });
});
