import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  isGrayscaleImage,
  COLORIZE_PRESETS,
  colorizeGrayscale,
} from '../src/ai/colorize.js';

function makeGrayscaleGradient(w, h) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const v = Math.round(((x + y) / Math.max(1, w + h - 2)) * 220) + 16;
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = 90 + ((x * 7 + y * 13) % 166);
    }
  }
  return { width: w, height: h, data };
}

function makeFlatGray(w, h, v = 128, alpha = 255) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = v;
    data[i + 1] = v;
    data[i + 2] = v;
    data[i + 3] = alpha;
  }
  return { width: w, height: h, data };
}

function makeColorImage(w, h) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      data[i] = Math.round((x / Math.max(1, w - 1)) * 255);
      data[i + 1] = Math.round((y / Math.max(1, h - 1)) * 200);
      data[i + 2] = 220 - Math.round((x / Math.max(1, w - 1)) * 180);
      data[i + 3] = 255;
    }
  }
  return { width: w, height: h, data };
}

function luma(r, g, b) {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function meanChroma(img) {
  let sum = 0;
  const n = img.width * img.height;
  for (let i = 0; i < n * 4; i += 4) {
    const r = img.data[i], g = img.data[i + 1], b = img.data[i + 2];
    sum += Math.max(r, g, b) - Math.min(r, g, b);
  }
  return sum / n;
}

function pixelAt(img, x, y) {
  const i = (y * img.width + x) * 4;
  return [img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]];
}

describe('isGrayscaleImage', () => {
  it('returns true for pure grayscale flat and gradient images', () => {
    assert.equal(isGrayscaleImage(makeFlatGray(16, 16, 128)), true);
    assert.equal(isGrayscaleImage(makeGrayscaleGradient(32, 24)), true);
  });

  it('returns true for grayscale with minor +/-2 compression jitter', () => {
    const img = makeFlatGray(16, 16, 120);
    for (let i = 0; i < img.data.length; i += 4) {
      img.data[i] += 1;
      img.data[i + 2] -= 1;
    }
    assert.equal(isGrayscaleImage(img), true);
  });

  it('returns false for saturated color images and partially colored images', () => {
    assert.equal(isGrayscaleImage(makeColorImage(24, 24)), false);

    const partial = makeFlatGray(20, 20, 128);
    for (let y = 5; y < 10; y++) {
      for (let x = 5; x < 10; x++) {
        const i = (y * 20 + x) * 4;
        partial.data[i] = 230;
        partial.data[i + 1] = 30;
        partial.data[i + 2] = 30;
      }
    }
    assert.equal(isGrayscaleImage(partial), false);
  });

  it('throws on invalid ImageData', () => {
    assert.throws(() => isGrayscaleImage(null), TypeError);
    assert.throws(() => isGrayscaleImage({ width: 4, height: 4, data: new Uint8ClampedArray(8) }), TypeError);
  });
});

describe('COLORIZE_PRESETS', () => {
  it('exports natural, portrait, landscape, and vintage presets', () => {
    for (const name of ['natural', 'portrait', 'landscape', 'vintage']) {
      assert.ok(Object.hasOwn(COLORIZE_PRESETS, name), `missing preset ${name}`);
      assert.equal(typeof COLORIZE_PRESETS[name], 'object');
    }
  });
});

describe('colorizeGrayscale', () => {
  it('produces non-zero chroma across all presets on grayscale inputs', () => {
    const grad = makeGrayscaleGradient(48, 36);
    const flat = makeFlatGray(24, 24, 128);
    const outputs = {};

    for (const preset of ['natural', 'portrait', 'landscape', 'vintage']) {
      const outGrad = colorizeGrayscale(grad, { preset, strength: 1 });
      const outFlat = colorizeGrayscale(flat, { preset, strength: 1 });
      assert.ok(meanChroma(outGrad) > 4, `${preset} gradient chroma too low`);
      assert.ok(meanChroma(outFlat) > 4, `${preset} flat chroma too low`);
      assert.equal(isGrayscaleImage(outGrad), false);
      outputs[preset] = outGrad;
    }

    // Distinct presets produce distinct colorizations
    const names = Object.keys(outputs);
    for (let a = 0; a < names.length; a++) {
      for (let b = a + 1; b < names.length; b++) {
        const da = outputs[names[a]].data;
        const db = outputs[names[b]].data;
        let diff = 0;
        for (let i = 0; i < da.length; i += 4) {
          diff += Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]);
        }
        assert.ok(diff / (grad.width * grad.height) > 3, `${names[a]} and ${names[b]} too similar`);
      }
    }
  });

  it('preserves luminance closely, preserves alpha, and does not mutate input', () => {
    const input = makeGrayscaleGradient(48, 36);
    const snapshot = Uint8ClampedArray.from(input.data);
    const out = colorizeGrayscale(input, { preset: 'portrait', strength: 1 });

    assert.deepEqual(Array.from(input.data), Array.from(snapshot));
    assert.notEqual(out.data, input.data);
    assert.equal(out.width, input.width);
    assert.equal(out.height, input.height);
    assert.equal(out.data.length, input.data.length);

    let sumLumaErr = 0;
    let maxLumaErr = 0;
    const n = input.width * input.height;
    for (let i = 0; i < n * 4; i += 4) {
      assert.equal(out.data[i + 3], input.data[i + 3]);
      const y0 = luma(input.data[i], input.data[i + 1], input.data[i + 2]);
      const y1 = luma(out.data[i], out.data[i + 1], out.data[i + 2]);
      const err = Math.abs(y1 - y0);
      sumLumaErr += err;
      if (err > maxLumaErr) maxLumaErr = err;
    }
    assert.ok(sumLumaErr / n < 1.2, `mean luma error ${sumLumaErr / n}`);
    assert.ok(maxLumaErr < 2.5, `max luma error ${maxLumaErr}`);
  });

  it('strength 0 returns an unmodified copy and chroma scales with strength', () => {
    const input = makeColorImage(24, 24);
    const copy = colorizeGrayscale(input, { strength: 0 });
    assert.notEqual(copy.data, input.data);
    assert.deepEqual(Array.from(copy.data), Array.from(input.data));

    const gray = makeGrayscaleGradient(32, 32);
    const low = colorizeGrayscale(gray, { preset: 'natural', strength: 0.25 });
    const high = colorizeGrayscale(gray, { preset: 'natural', strength: 1.0 });
    assert.ok(meanChroma(high) > meanChroma(low) * 2);
  });

  it('applies color hint strokes locally and respects luminance edges', () => {
    // Left half bright gray (170), right half dark gray (35)
    const w = 48, h = 32;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const v = x < 24 ? 170 : 35;
        data[i] = v; data[i + 1] = v; data[i + 2] = v; data[i + 3] = 255;
      }
    }
    const img = { width: w, height: h, data };
    const out = colorizeGrayscale(img, {
      preset: 'natural',
      strength: 1,
      hints: [
        { x: 20, y: 16, r: 40, g: 120, b: 255, radius: 10 }, // strong blue near edge on left
        { x: 36, y: 16, r: 240, g: 50, b: 40, radius: 8 },   // strong red on right
      ],
    });

    const [lr, lg, lb] = pixelAt(out, 20, 16);
    assert.ok(lb > lr + 20 && lb > lg, `expected blue-dominant at (20,16), got ${lr},${lg},${lb}`);

    // Across the sharp edge at (25, 16) (distance 5 from blue hint, inside radius 10, but dark side),
    // blue should NOT bleed strongly across the luminance edge.
    const [er, , eb] = pixelAt(out, 25, 16);
    assert.ok(eb - er < 12, `expected minimal blue bleed across edge, got R=${er}, B=${eb}`);

    // Red hint center on right half should be red-dominant while preserving luminance closely
    const [rr, rg, rb] = pixelAt(out, 36, 16);
    assert.ok(rr > rg + 10 && rr > rb + 10, `expected red-dominant at (36,16), got ${rr},${rg},${rb}`);
    assert.ok(Math.abs(luma(rr, rg, rb) - 35) < 2);
  });

  it('handles 1x1 images and rejects invalid inputs or unknown presets', () => {
    const tiny = makeFlatGray(1, 1, 128);
    const out = colorizeGrayscale(tiny, { preset: 'vintage', strength: 1 });
    assert.equal(out.width, 1);
    assert.equal(out.height, 1);
    assert.throws(() => colorizeGrayscale(tiny, { preset: 'unknown-preset' }), RangeError);
    assert.throws(() => colorizeGrayscale({ width: 0, height: 2, data: new Uint8ClampedArray(0) }), TypeError);
  });
});
