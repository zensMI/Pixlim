import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import {
  buildVerificationMatrix,
  runReleaseVerification,
  formatReleaseReport
} from '../scripts/verify-release.mjs';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLI_PATH = path.resolve(__dirname, '../scripts/verify-release.mjs');

describe('buildVerificationMatrix', () => {
  it('generates full matrix across formats, transparency, EXIF, and target-size checks', () => {
    const matrix = buildVerificationMatrix();
    assert.ok(Array.isArray(matrix));
    // 4 formats × 2 transparency × 2 EXIF × 2 target-size = 32
    assert.equal(matrix.length, 32);

    const formats = new Set(matrix.map((entry) => entry.format));
    const transparencies = new Set(matrix.map((entry) => entry.transparency));
    const exifModes = new Set(matrix.map((entry) => entry.exif));
    const targetSizes = new Set(matrix.map((entry) => entry.targetSizeBytes));

    assert.deepEqual(formats, new Set(['webp', 'avif', 'jpeg', 'png']));
    assert.deepEqual(transparencies, new Set(['opaque', 'alpha']));
    assert.deepEqual(exifModes, new Set(['strip', 'keep']));
    assert.ok(targetSizes.has(null));
    assert.ok([...targetSizes].some((size) => typeof size === 'number' && size > 0));

    const names = new Set(matrix.map((entry) => entry.name));
    assert.equal(names.size, matrix.length);
  });

  it('marks jpeg alpha entries as unsupported for alpha while keeping them in the matrix', () => {
    const matrix = buildVerificationMatrix();
    const jpegAlpha = matrix.filter((e) => e.format === 'jpeg' && e.transparency === 'alpha');
    const webpAlpha = matrix.filter((e) => e.format === 'webp' && e.transparency === 'alpha');

    assert.ok(jpegAlpha.length > 0);
    assert.ok(jpegAlpha.every((e) => e.supportsAlpha === false));
    assert.ok(webpAlpha.every((e) => e.supportsAlpha === true));
  });
});

describe('runReleaseVerification', () => {
  it('executes async check runners and computes passing summary', async () => {
    const summary = await runReleaseVerification([
      {
        name: 'webp/opaque/strip/unbounded',
        run: async () => ({ passed: true, detail: 'encoded 1200B' })
      },
      {
        name: 'avif/alpha/keep/50kb',
        run: async () => true
      }
    ]);

    assert.equal(summary.passed, true);
    assert.equal(summary.total, 2);
    assert.equal(summary.passedCount, 2);
    assert.equal(summary.failedCount, 0);
    assert.equal(typeof summary.durationMs, 'number');
    assert.ok(summary.durationMs >= 0);
    assert.equal(summary.results.length, 2);

    assert.equal(summary.results[0].name, 'webp/opaque/strip/unbounded');
    assert.equal(summary.results[0].passed, true);
    assert.equal(summary.results[0].detail, 'encoded 1200B');
    assert.equal(typeof summary.results[0].durationMs, 'number');

    assert.equal(summary.results[1].name, 'avif/alpha/keep/50kb');
    assert.equal(summary.results[1].passed, true);
  });

  it('never swallows thrown errors and records them as failed checks', async () => {
    const summary = await runReleaseVerification([
      {
        name: 'passing-check',
        run: async () => ({ passed: true, detail: 'ok' })
      },
      {
        name: 'throwing-check',
        run: async () => {
          throw new Error('codec initialization failed');
        }
      },
      {
        name: 'explicit-fail',
        run: async () => ({ passed: false, detail: 'exceeded target size' })
      }
    ]);

    assert.equal(summary.passed, false);
    assert.equal(summary.total, 3);
    assert.equal(summary.passedCount, 1);
    assert.equal(summary.failedCount, 2);

    const thrownResult = summary.results.find((r) => r.name === 'throwing-check');
    assert.ok(thrownResult);
    assert.equal(thrownResult.passed, false);
    assert.match(thrownResult.detail, /codec initialization failed/);
    assert.equal(typeof thrownResult.durationMs, 'number');
  });

  it('throws TypeError when checks is not an array', async () => {
    await assert.rejects(() => runReleaseVerification(null), TypeError);
  });
});

describe('formatReleaseReport', () => {
  const sampleSummary = {
    passed: false,
    total: 2,
    passedCount: 1,
    failedCount: 1,
    durationMs: 12.5,
    timestamp: '2026-12-17T00:00:00.000Z',
    results: [
      { name: 'webp/opaque/strip', passed: true, durationMs: 4.2, detail: 'ok' },
      { name: 'avif/alpha/keep', passed: false, durationMs: 8.3, detail: 'size | limit exceeded' }
    ]
  };

  it('outputs valid JSON when format is "json"', () => {
    const output = formatReleaseReport(sampleSummary, 'json');
    const parsed = JSON.parse(output);
    assert.equal(parsed.passed, false);
    assert.equal(parsed.total, 2);
    assert.equal(parsed.results.length, 2);
    assert.equal(parsed.results[1].name, 'avif/alpha/keep');
  });

  it('outputs a Markdown table when format is "markdown"', () => {
    const output = formatReleaseReport(sampleSummary, 'markdown');
    assert.match(output, /^# /m);
    assert.match(output, /\| Check \| Status \| Duration \(ms\) \| Detail \|/);
    assert.match(output, /\| --- \| --- \| ---: \| --- \|/);
    assert.match(output, /\| webp\/opaque\/strip \| PASS \| 4\.20 \| ok \|/);
    assert.match(output, /\| avif\/alpha\/keep \| FAIL \| 8\.30 \| size \\\| limit exceeded \|/);
  });

  it('throws RangeError for unsupported report formats', () => {
    assert.throws(() => formatReleaseReport(sampleSummary, 'xml'), RangeError);
  });
});

describe('verify-release CLI', () => {
  it('runs directly as a CLI script and outputs valid JSON with --format=json', async () => {
    const { stdout } = await execFileAsync(process.execPath, [CLI_PATH, '--format=json']);
    const parsed = JSON.parse(stdout);
    assert.equal(parsed.passed, true);
    assert.equal(parsed.total, 32);
    assert.equal(parsed.passedCount, 32);
  });
});
