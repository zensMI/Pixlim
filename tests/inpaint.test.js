import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { inpaintRegion } from '../src/ai/inpaint.js';

function makeUniform(w, h, r, g, b, aFn = () => 255) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = aFn(x, y);
    }
  }
  return { width: w, height: h, data };
}

function makeGradient(w, h, aFn = (x, y) => 100 + ((x + y) % 150)) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      data[i] = Math.round(30 + (x / (w - 1)) * 180);
      data[i + 1] = Math.round(40 + (y / (h - 1)) * 160);
      data[i + 2] = Math.round(210 - (x / (w - 1)) * 140);
      data[i + 3] = aFn(x, y);
    }
  }
  return { width: w, height: h, data };
}

function paintRedCircleMask(img, cx, cy, radius) {
  const { width: w, height: h, data } = img;
  const mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy <= radius * radius) {
        const p = y * w + x;
        const i = p * 4;
        mask[p] = 255;
        data[i] = 255;
        data[i + 1] = 10;
        data[i + 2] = 10;
      }
    }
  }
  return mask;
}

describe('inpaintRegion', () => {
  it('fills a masked bright red artifact inside a uniform background', () => {
    const W = 48, H = 48;
    const img = makeUniform(W, H, 60, 130, 190);
    const mask = paintRedCircleMask(img, 24, 24, 7);

    const out = inpaintRegion(img, mask);
    assert.equal(out.width, W);
    assert.equal(out.height, H);

    let maxErr = 0;
    for (let p = 0; p < W * H; p++) {
      if (mask[p] === 0) continue;
      const i = p * 4;
      maxErr = Math.max(
        maxErr,
        Math.abs(out.data[i] - 60),
        Math.abs(out.data[i + 1] - 130),
        Math.abs(out.data[i + 2] - 190)
      );
    }
    assert.ok(maxErr <= 2, `expected uniform fill max error <= 2, got ${maxErr}`);
  });

  it('fills a masked bright red artifact inside a smooth gradient background', () => {
    const W = 64, H = 48;
    const truth = makeGradient(W, H);
    const noisy = { width: W, height: H, data: new Uint8ClampedArray(truth.data) };
    const mask = paintRedCircleMask(noisy, 32, 24, 8);

    const out = inpaintRegion(noisy, mask, { iterations: 160 });

    let absSum = 0;
    let maxErr = 0;
    let count = 0;
    for (let p = 0; p < W * H; p++) {
      if (mask[p] === 0) continue;
      const i = p * 4;
      for (let c = 0; c < 3; c++) {
        const err = Math.abs(out.data[i + c] - truth.data[i + c]);
        absSum += err;
        if (err > maxErr) maxErr = err;
        count++;
      }
    }
    const mae = absSum / count;
    assert.ok(mae < 2.5, `expected gradient fill MAE < 2.5, got ${mae}`);
    assert.ok(maxErr <= 6, `expected gradient fill max error <= 6, got ${maxErr}`);
  });

  it('keeps unmasked pixels bit-for-bit identical, preserves alpha, and never mutates input', () => {
    const W = 40, H = 36;
    const img = makeGradient(W, H, (x, y) => 75 + ((x * 7 + y * 13) % 175));
    const mask = paintRedCircleMask(img, 20, 18, 6);
    const snapshot = Uint8ClampedArray.from(img.data);
    const maskSnapshot = Uint8Array.from(mask);

    const out = inpaintRegion(img, mask);

    assert.notEqual(out.data, img.data);
    assert.deepEqual(Array.from(img.data), Array.from(snapshot));
    assert.deepEqual(Array.from(mask), Array.from(maskSnapshot));

    for (let p = 0; p < W * H; p++) {
      const i = p * 4;
      assert.equal(out.data[i + 3], img.data[i + 3], `alpha mismatch at pixel ${p}`);
      if (mask[p] === 0) {
        assert.equal(out.data[i], img.data[i]);
        assert.equal(out.data[i + 1], img.data[i + 1]);
        assert.equal(out.data[i + 2], img.data[i + 2]);
      }
    }
  });

  it('returns an unmodified copy when the mask is empty', () => {
    const W = 24, H = 20;
    const img = makeGradient(W, H);
    const emptyMask = new Uint8Array(W * H);

    const out = inpaintRegion(img, emptyMask);
    assert.notEqual(out.data, img.data);
    assert.equal(out.width, W);
    assert.equal(out.height, H);
    assert.deepEqual(Array.from(out.data), Array.from(img.data));
  });

  it('handles border-touching masks, all-masked images, and invalid inputs', () => {
    const W = 32, H = 32;
    const img = makeUniform(W, H, 90, 160, 110);
    const borderMask = paintRedCircleMask(img, 2, 2, 5);
    const outBorder = inpaintRegion(img, borderMask);
    for (let p = 0; p < W * H; p++) {
      if (borderMask[p] === 0) continue;
      const i = p * 4;
      assert.ok(Math.abs(outBorder.data[i] - 90) <= 2);
      assert.ok(Math.abs(outBorder.data[i + 1] - 160) <= 2);
      assert.ok(Math.abs(outBorder.data[i + 2] - 110) <= 2);
    }

    const fullMask = new Uint8Array(W * H).fill(1);
    const outFull = inpaintRegion(img, fullMask);
    assert.notEqual(outFull.data, img.data);
    assert.deepEqual(Array.from(outFull.data), Array.from(img.data));

    assert.throws(() => inpaintRegion(null, empty(W, H)), TypeError);
    assert.throws(() => inpaintRegion({ width: 0, height: 4, data: new Uint8ClampedArray(16) }, new Uint8Array(4)), TypeError);
    assert.throws(() => inpaintRegion(img, new Uint8Array(W * H - 1)), TypeError);
    assert.throws(() => inpaintRegion(img, null), TypeError);
  });
});

function empty(w, h) {
  return new Uint8Array(w * h);
}
