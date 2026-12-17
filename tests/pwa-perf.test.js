import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTileGrid,
  detectBrowserCapabilities,
  createPerfTelemetry,
  evaluateMemoryWatchdog,
  compactHistoryEntries,
  validateImageHeader
} from '../src/core/pwa-perf.js';

describe('computeTileGrid', () => {
  it('returns a single tile when image fits within maxTileSize', () => {
    const grid = computeTileGrid(4000, 3000, 16384);
    assert.equal(grid.cols, 1);
    assert.equal(grid.rows, 1);
    assert.equal(grid.tiles.length, 1);
    assert.deepEqual(grid.tiles[0], { row: 0, col: 0, x: 0, y: 0, width: 4000, height: 3000 });
  });

  it('splits images > 16384px into non-overlapping tiles covering 100% of canvas', () => {
    const width = 40000;
    const height = 25000;
    const maxTileSize = 16384;
    const grid = computeTileGrid(width, height, maxTileSize);

    assert.equal(grid.cols, 3);
    assert.equal(grid.rows, 2);
    assert.equal(grid.tiles.length, 6);

    let coveredArea = 0;
    for (let i = 0; i < grid.tiles.length; i++) {
      const a = grid.tiles[i];
      assert.ok(a.width > 0 && a.width <= maxTileSize);
      assert.ok(a.height > 0 && a.height <= maxTileSize);
      assert.ok(a.x + a.width <= width);
      assert.ok(a.y + a.height <= height);
      coveredArea += a.width * a.height;

      for (let j = i + 1; j < grid.tiles.length; j++) {
        const b = grid.tiles[j];
        const overlapsX = a.x < b.x + b.width && a.x + a.width > b.x;
        const overlapsY = a.y < b.y + b.height && a.y + a.height > b.y;
        assert.equal(overlapsX && overlapsY, false);
      }
    }
    assert.equal(coveredArea, width * height);
  });

  it('throws RangeError on non-positive dimensions', () => {
    assert.throws(() => computeTileGrid(0, 100, 16384), RangeError);
    assert.throws(() => computeTileGrid(100, -5, 16384), RangeError);
    assert.throws(() => computeTileGrid(100, 100, 0), RangeError);
  });
});

describe('detectBrowserCapabilities', () => {
  it('detects full native capabilities from injected env without touching globals', () => {
    const env = {
      navigator: {
        gpu: {},
        storage: { getDirectory: async () => ({}) }
      },
      WebGL2RenderingContext: function WebGL2RenderingContext() {},
      OffscreenCanvas: function OffscreenCanvas() {},
      SharedArrayBuffer: function SharedArrayBuffer() {},
      showOpenFilePicker: async () => [],
      WebAssembly: {}
    };

    const result = detectBrowserCapabilities(env);
    assert.deepEqual(result.capabilities, {
      webgpu: true,
      webgl2: true,
      offscreenCanvas: true,
      opfs: true,
      sharedArrayBuffer: true,
      fileSystemAccess: true,
      wasm: true
    });
    assert.equal(result.mode, 'native');
    assert.equal(result.preferredBackend, 'webgpu');
    assert.equal(result.summary.wasm, true);
    assert.ok(result.summary.native.includes('webgpu'));
    assert.ok(result.summary.native.includes('opfs'));
  });

  it('falls back to wasm summary when native GPU/storage APIs are absent', () => {
    const env = {
      WebAssembly: {}
    };
    const result = detectBrowserCapabilities(env);
    assert.equal(result.capabilities.webgpu, false);
    assert.equal(result.capabilities.webgl2, false);
    assert.equal(result.capabilities.opfs, false);
    assert.equal(result.mode, 'wasm');
    assert.equal(result.preferredBackend, 'wasm');
    assert.equal(result.summary.native.length, 0);
    assert.equal(result.summary.wasm, true);
  });
});

describe('createPerfTelemetry', () => {
  it('records decode and encode timings and computes MB/s throughput', () => {
    const telemetry = createPerfTelemetry();
    telemetry.record({ stage: 'decode', durationMs: 500, bytes: 2 * 1024 * 1024 });
    telemetry.record({ stage: 'encode', durationMs: 1000, bytes: 4 * 1024 * 1024 });

    const summary = telemetry.getSummary();
    assert.equal(summary.count, 2);
    assert.equal(summary.totalBytes, 6 * 1024 * 1024);
    assert.equal(summary.totalDurationMs, 1500);
    assert.equal(summary.overallMBps, 4);
    assert.equal(summary.byStage.decode.throughputMBps, 4);
    assert.equal(summary.byStage.encode.throughputMBps, 4);

    telemetry.reset();
    assert.equal(telemetry.getSummary().count, 0);
  });
});

describe('evaluateMemoryWatchdog', () => {
  it('keeps configured worker concurrency when memory is healthy', () => {
    const res = evaluateMemoryWatchdog({ usedMB: 500, limitMB: 2048, workers: 4, batterySaver: false });
    assert.equal(res.status, 'healthy');
    assert.equal(res.recommendedWorkers, 4);
    assert.equal(res.shouldAbort, false);
  });

  it('reduces concurrency to 1 in battery saver or critical memory (>85%)', () => {
    const battery = evaluateMemoryWatchdog({ usedMB: 400, limitMB: 2048, workers: 6, batterySaver: true });
    assert.equal(battery.status, 'throttled');
    assert.equal(battery.recommendedWorkers, 1);
    assert.equal(battery.shouldAbort, false);

    const critical = evaluateMemoryWatchdog({ usedMB: 900, limitMB: 1000, workers: 6, batterySaver: false });
    assert.equal(critical.status, 'critical');
    assert.equal(critical.recommendedWorkers, 1);
    assert.equal(critical.shouldAbort, false);
  });

  it('signals abort when memory usage exceeds 95%', () => {
    const abort = evaluateMemoryWatchdog({ usedMB: 960, limitMB: 1000, workers: 4, batterySaver: false });
    assert.equal(abort.status, 'abort');
    assert.equal(abort.shouldAbort, true);
    assert.equal(abort.recommendedWorkers, 0);
  });
});

describe('compactHistoryEntries', () => {
  it('prunes expired and excess entries without mutating input', () => {
    const now = 10_000;
    const entries = [
      { id: 'old', timestamp: 1000 },
      { id: 'a', timestamp: 8000 },
      { id: 'b', timestamp: 9000 },
      { id: 'c', timestamp: 9500 }
    ];
    const snapshot = structuredClone(entries);

    const result = compactHistoryEntries(entries, { maxEntries: 2, maxAgeMs: 3000, now });
    assert.deepEqual(entries, snapshot);
    assert.deepEqual(result.entries.map(e => e.id), ['c', 'b']);
    assert.equal(result.keptCount, 2);
    assert.equal(result.removedCount, 2);
  });
});

describe('validateImageHeader', () => {
  it('detects valid PNG, JPEG, WebP, and GIF magic headers', () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
    const webp = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00,
      0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20
    ]);
    const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00]);

    assert.deepEqual(validateImageHeader(png), { valid: true, format: 'png', mimeType: 'image/png', reason: null });
    assert.deepEqual(validateImageHeader(jpeg), { valid: true, format: 'jpeg', mimeType: 'image/jpeg', reason: null });
    assert.deepEqual(validateImageHeader(webp), { valid: true, format: 'webp', mimeType: 'image/webp', reason: null });
    assert.deepEqual(validateImageHeader(gif), { valid: true, format: 'gif', mimeType: 'image/gif', reason: null });
  });

  it('rejects truncated and corrupted buffers', () => {
    const empty = new Uint8Array([]);
    const truncatedPng = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const truncatedWebp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00]);
    const corrupted = new Uint8Array([0x00, 0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77]);

    assert.equal(validateImageHeader(empty).valid, false);
    assert.equal(validateImageHeader(empty).reason, 'truncated');
    assert.equal(validateImageHeader(truncatedPng).valid, false);
    assert.equal(validateImageHeader(truncatedPng).reason, 'truncated');
    assert.equal(validateImageHeader(truncatedWebp).valid, false);
    assert.equal(validateImageHeader(truncatedWebp).reason, 'truncated');
    assert.equal(validateImageHeader(corrupted).valid, false);
    assert.equal(validateImageHeader(corrupted).reason, 'corrupted');
  });
});
