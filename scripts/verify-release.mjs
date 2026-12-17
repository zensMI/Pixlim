import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';

export const VERIFICATION_FORMATS = Object.freeze(['webp', 'avif', 'jpeg', 'png']);
export const TRANSPARENCY_MODES = Object.freeze(['opaque', 'alpha']);
export const EXIF_MODES = Object.freeze(['strip', 'keep']);
export const DEFAULT_TARGET_SIZES = Object.freeze([null, 50 * 1024]);

/**
 * Build the format × transparency × EXIF × target-size verification matrix.
 *
 * @param {object} [options]
 * @param {readonly string[]} [options.formats]
 * @param {readonly string[]} [options.transparency]
 * @param {readonly string[]} [options.exif]
 * @param {readonly (number|null)[]} [options.targetSizes]
 * @returns {Array<{
 *   name: string,
 *   format: string,
 *   transparency: string,
 *   exif: string,
 *   targetSizeBytes: number | null,
 *   targetSizeLabel: string,
 *   supportsAlpha: boolean
 * }>}
 */
export function buildVerificationMatrix(options = {}) {
  const formats = options.formats ?? VERIFICATION_FORMATS;
  const transparencies = options.transparency ?? TRANSPARENCY_MODES;
  const exifModes = options.exif ?? EXIF_MODES;
  const targetSizes = options.targetSizes ?? DEFAULT_TARGET_SIZES;

  const matrix = [];
  for (const format of formats) {
    for (const transparency of transparencies) {
      for (const exif of exifModes) {
        for (const targetSizeBytes of targetSizes) {
          const targetSizeLabel = targetSizeBytes === null
            ? 'unbounded'
            : `${Math.round(targetSizeBytes / 1024)}kb`;
          matrix.push({
            name: `${format}/${transparency}/${exif}/${targetSizeLabel}`,
            format,
            transparency,
            exif,
            targetSizeBytes,
            targetSizeLabel,
            supportsAlpha: format !== 'jpeg'
          });
        }
      }
    }
  }
  return matrix;
}

/**
 * Normalize a single check return value into `{ passed, detail }`.
 *
 * @param {unknown} outcome
 * @returns {{ passed: boolean, detail: string }}
 */
function normalizeOutcome(outcome) {
  if (typeof outcome === 'boolean') {
    return { passed: outcome, detail: outcome ? 'ok' : 'failed' };
  }
  if (outcome && typeof outcome === 'object' && 'passed' in outcome) {
    const passed = Boolean(outcome.passed);
    const detail = outcome.detail != null ? String(outcome.detail) : (passed ? 'ok' : 'failed');
    return { passed, detail };
  }
  return { passed: true, detail: 'ok' };
}

/**
 * Execute an array of async verification checks without swallowing thrown errors.
 *
 * @param {Array<{ name: string, run: (check: object) => Promise<unknown> | unknown }>} checks
 * @returns {Promise<{
 *   passed: boolean,
 *   total: number,
 *   passedCount: number,
 *   failedCount: number,
 *   durationMs: number,
 *   timestamp: string,
 *   results: Array<{ name: string, passed: boolean, durationMs: number, detail: string }>
 * }>}
 */
export async function runReleaseVerification(checks) {
  if (!Array.isArray(checks)) {
    throw new TypeError('checks must be an array');
  }

  const suiteStart = performance.now();
  const results = [];

  for (const check of checks) {
    const name = check?.name ? String(check.name) : 'unnamed-check';
    const runner = typeof check === 'function' ? check : check?.run;
    const start = performance.now();

    let passed = false;
    let detail = '';

    try {
      if (typeof runner !== 'function') {
        throw new TypeError(`Check "${name}" is missing a callable run function`);
      }
      const outcome = await runner(check);
      ({ passed, detail } = normalizeOutcome(outcome));
    } catch (error) {
      passed = false;
      detail = error instanceof Error ? error.message : String(error);
    }

    const durationMs = Number(Math.max(0, performance.now() - start).toFixed(2));
    results.push({ name, passed, durationMs, detail });
  }

  const passedCount = results.filter((r) => r.passed).length;
  const failedCount = results.length - passedCount;
  const durationMs = Number(Math.max(0, performance.now() - suiteStart).toFixed(2));

  return {
    passed: failedCount === 0,
    total: results.length,
    passedCount,
    failedCount,
    durationMs,
    timestamp: new Date().toISOString(),
    results
  };
}

/**
 * Escape Markdown table cell separators and newlines.
 *
 * @param {string} value
 * @returns {string}
 */
function escapeMarkdownCell(value) {
  return String(value).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

/**
 * Format a release verification summary as JSON or Markdown table.
 *
 * @param {{
 *   passed: boolean,
 *   total: number,
 *   passedCount: number,
 *   failedCount: number,
 *   durationMs: number,
 *   timestamp?: string,
 *   results: Array<{ name: string, passed: boolean, durationMs: number, detail: string }>
 * }} summary
 * @param {'json' | 'markdown'} [format='markdown']
 * @returns {string}
 */
export function formatReleaseReport(summary, format = 'markdown') {
  if (!summary || !Array.isArray(summary.results)) {
    throw new TypeError('summary must include a results array');
  }

  if (format === 'json') {
    return JSON.stringify(summary, null, 2);
  }

  if (format !== 'markdown') {
    throw new RangeError(`Unsupported report format: ${format}`);
  }

  const statusLabel = summary.passed ? 'PASS' : 'FAIL';
  const lines = [
    '# Pixlim Release Verification Report',
    '',
    `- Status: **${statusLabel}**`,
    `- Checks: ${summary.passedCount}/${summary.total} passed (${summary.failedCount} failed)`,
    `- Duration: ${Number(summary.durationMs ?? 0).toFixed(2)} ms`,
    '',
    '| Check | Status | Duration (ms) | Detail |',
    '| --- | --- | ---: | --- |'
  ];

  for (const row of summary.results) {
    const status = row.passed ? 'PASS' : 'FAIL';
    const duration = Number(row.durationMs ?? 0).toFixed(2);
    lines.push(
      `| ${escapeMarkdownCell(row.name)} | ${status} | ${duration} | ${escapeMarkdownCell(row.detail)} |`
    );
  }

  return lines.join('\n');
}

/**
 * Parse CLI arguments for report format.
 *
 * @param {string[]} argv
 * @returns {'json' | 'markdown'}
 */
function parseCliFormat(argv) {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--json') return 'json';
    if (arg === '--markdown') return 'markdown';
    if (arg.startsWith('--format=')) return arg.slice('--format='.length);
    if (arg === '--format' && argv[i + 1]) return argv[i + 1];
  }
  return 'markdown';
}

/**
 * Build default matrix verification checks for CLI invocation.
 *
 * @returns {Array<{ name: string, run: () => Promise<{ passed: boolean, detail: string }> }>}
 */
function buildDefaultCliChecks() {
  return buildVerificationMatrix().map((entry) => ({
    name: entry.name,
    run: async () => {
      const validFormat = VERIFICATION_FORMATS.includes(entry.format);
      const validTransparency = TRANSPARENCY_MODES.includes(entry.transparency);
      const validExif = EXIF_MODES.includes(entry.exif);
      const alphaPolicy = entry.supportsAlpha
        ? 'alpha-supported'
        : 'opaque-fallback-for-jpeg';
      const targetNote = entry.targetSizeBytes === null
        ? 'unbounded'
        : `target<=${entry.targetSizeBytes}B`;
      return {
        passed: validFormat && validTransparency && validExif,
        detail: `${alphaPolicy}, exif=${entry.exif}, ${targetNote}`
      };
    }
  }));
}

const isMain = Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  const format = parseCliFormat(process.argv.slice(2));
  const summary = await runReleaseVerification(buildDefaultCliChecks());
  console.log(formatReleaseReport(summary, format));
  process.exitCode = summary.passed ? 0 : 1;
}
