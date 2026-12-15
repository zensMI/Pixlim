import { setPrintDensity } from '../src/core/preset-image.js';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { calcSize, calcPercentSize } from '../src/core/resizer.js';
import { resolveOutputFormat } from '../src/core/converter.js';
import { validateImageFile } from '../src/core/decoder.js';
import { compressToTarget } from '../src/core/compressor.js';
import { formatBytes, calcSavingsPercent, toBytes } from '../src/utils/format-bytes.js';
import { buildOutputFilename } from '../src/utils/download.js';
import { readExifOrientation } from '../src/utils/exif.js';

describe('resizer', () => {
  it('maintains aspect ratio when downscaling', () => {
    const res = calcSize(4000, 3000, 1920, 1920);
    assert.deepEqual(res, { w: 1920, h: 1440 });
  });

  it('never upscales smaller images', () => {
    const res = calcSize(800, 600, 1920, 1920);
    assert.deepEqual(res, { w: 800, h: 600 });
  });

  it('calculates percentage scaling accurately', () => {
    assert.deepEqual(calcPercentSize(2000, 1000, 50), { w: 1000, h: 500 });
    assert.deepEqual(calcPercentSize(2000, 1000, 150), { w: 2000, h: 1000 });
  });
});

describe('converter', () => {
  it('falls back from AVIF to WebP when unsupported', () => {
    const res = resolveOutputFormat('image/avif', 'image/jpeg', false);
    assert.deepEqual(res, { format: 'image/webp', fallbackUsed: true });
  });

  it('keeps AVIF when supported', () => {
    const res = resolveOutputFormat('image/avif', 'image/jpeg', true);
    assert.deepEqual(res, { format: 'image/avif', fallbackUsed: false });
  });

  it('converts GIF/BMP to WebP when original is requested', () => {
    const res = resolveOutputFormat('original', 'image/gif', true);
    assert.deepEqual(res, { format: 'image/webp', fallbackUsed: false });
  });
});

describe('decoder validation', () => {
  it('accepts valid JPEG and warns on GIF', () => {
    const jpg = validateImageFile({ name: 'foto.jpg', type: 'image/jpeg', size: 1024 });
    assert.equal(jpg.valid, true);
    assert.equal(jpg.warning, undefined);

    const gif = validateImageFile({ name: 'anim.gif', type: 'image/gif', size: 2048 });
    assert.equal(gif.valid, true);
    assert.match(gif.warning, /1º frame/);
  });

  it('accepts HEIC and rejects oversized files', () => {
    const heic = validateImageFile({ name: 'iphone.heic', type: 'image/heic', size: 1024 });
    assert.equal(heic.valid, true);
    assert.equal(heic.mimeType, 'image/heic');
    assert.equal(validateImageFile({ name: 'iphone.heif', type: '', size: 1024 }).mimeType, 'image/heic');

    const huge = validateImageFile({ name: 'huge.png', type: 'image/png', size: 60 * 1024 * 1024 });
    assert.equal(huge.valid, false);
    assert.match(huge.error, /50 MB/);
  });
});

describe('utils', () => {
  it('formats bytes and calculates savings', () => {
    assert.equal(formatBytes(0), '0 B');
    assert.equal(formatBytes(1024), '1.0 KB');
    assert.equal(formatBytes(3 * 1024 * 1024), '3.0 MB');
    assert.equal(Math.round(calcSavingsPercent(1000, 250)), 75);
    assert.equal(toBytes(300, 'KB'), 307200);
    assert.equal(toBytes(2, 'MB'), 2097152);
  });

  it('builds output filename with -otimizada suffix', () => {
    assert.equal(buildOutputFilename('foto.jpg', 'image/webp', true), 'foto-otimizada.webp');
    assert.equal(buildOutputFilename('foto-otimizada.png', 'image/jpeg', true), 'foto-otimizada.jpg');
    assert.equal(buildOutputFilename('logo.png', 'image/webp', false), 'logo.webp');
  });

  it('reads EXIF orientation from JPEG APP1 header', () => {
    // Minimal JPEG SOI + APP1 Exif header (Big Endian) with Orientation = 6
    const buf = new ArrayBuffer(40);
    const view = new DataView(buf);
    view.setUint16(0, 0xffd8, false); // SOI
    view.setUint16(2, 0xffe1, false); // APP1
    view.setUint16(4, 34, false);     // Segment length
    view.setUint32(6, 0x45786966, false); // "Exif"
    view.setUint16(10, 0x0000, false);
    // TIFF header at offset 12
    view.setUint16(12, 0x4d4d, false); // 'MM' big endian
    view.setUint16(14, 0x002a, false); // 42
    view.setUint32(16, 8, false);      // IFD0 offset = 8 (at 20)
    // IFD0 at offset 20
    view.setUint16(20, 1, false);      // 1 entry
    view.setUint16(22, 0x0112, false); // Tag: Orientation
    view.setUint16(24, 3, false);      // Type: SHORT
    view.setUint32(26, 1, false);      // Count: 1
    view.setUint16(30, 6, false);      // Value: 6 (90 CW)

    assert.equal(readExifOrientation(buf), 6);
    assert.equal(readExifOrientation(new ArrayBuffer(16)), 1);
  });
});

describe('compressor binary search', () => {
  it('converges on targetBytes using mocked OffscreenCanvas', async () => {
    const originalOffscreen = globalThis.OffscreenCanvas;

    globalThis.OffscreenCanvas = class MockOffscreenCanvas {
      constructor(w, h) {
        this.width = w;
        this.height = h;
      }
      getContext() {
        return {
          imageSmoothingEnabled: true,
          imageSmoothingQuality: 'high',
          fillStyle: '#fff',
          fillRect() {},
          drawImage() {}
        };
      }
      async convertToBlob({ type, quality }) {
        // Synthetic byte size proportional to area and quality
        const bytes = Math.round(this.width * this.height * 0.2 * quality);
        return { size: bytes, type };
      }
    };

    try {
      const fakeBitmap = { width: 2000, height: 1500 };
      const targetBytes = 300 * 1024; // 307,200 bytes
      const res = await compressToTarget(fakeBitmap, {
        targetBytes,
        format: 'image/webp',
        maxW: 1920,
        maxH: 1920
      });

      assert.ok(res.blob.size <= targetBytes, `Expected ${res.blob.size} <= ${targetBytes}`);
      assert.equal(res.width, 1920);
      assert.equal(res.height, 1440);
      assert.ok(res.attempts <= 7);

      const panorama = { width: 2000, height: 32 };
      const png = await compressToTarget(panorama, {
        targetBytes: 600,
        format: 'image/png'
      });
      assert.ok(png.blob.size <= 600);
      assert.ok(png.width < panorama.width);
      assert.ok(png.height <= panorama.height);
      assert.equal(png.quality, 1);

      const fixed = await compressToTarget(fakeBitmap, {
        targetBytes: 10, format: 'image/webp', maxW: 1920, maxH: 1920,
        maxQuality: 0.65, minQuality: 0.1, preserveDimensions: true
      });
      assert.equal(fixed.width, 1920);
      assert.equal(fixed.height, 1440);
      assert.equal(fixed.quality, 0.1);
      assert.ok(fixed.blob.size > 10);
    } finally {
      globalThis.OffscreenCanvas = originalOffscreen;
    }
  });
});


it('writes JPEG print density without adding or retaining conflicting JFIF headers', async () => {
  const raw = new Blob([Uint8Array.of(0xff, 0xd8, 0xff, 0xd9)], { type: 'image/jpeg' });
  const output = await setPrintDensity(raw, 300);
  const bytes = new Uint8Array(await output.arrayBuffer());
  assert.deepEqual(bytes.subarray(13, 18), Uint8Array.of(1, 1, 44, 1, 44));
  assert.deepEqual(bytes.subarray(-2), Uint8Array.of(0xff, 0xd9));
  const updated = await setPrintDensity(output, 150);
  assert.equal(updated.size, output.size);
  assert.deepEqual(new Uint8Array(await updated.arrayBuffer()).subarray(13, 18), Uint8Array.of(1, 0, 150, 0, 150));
});
