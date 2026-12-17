import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { estimateNoiseLevel, denoiseNightPhoto } from '../src/ai/night-denoise.js';

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function gauss(r) {
  return Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
}
const clamp = v => Math.max(0, Math.min(255, Math.round(v)));

// Dark scene: left half ~20, right half ~200 (sharp edge at x = w/2).
function scene(w, h, sigma, seed = 1) {
  const r = rng(seed);
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    const base = x < w / 2 ? 20 : 200;
    data[i] = clamp(base + sigma * gauss(r));
    data[i + 1] = clamp(base * 0.9 + sigma * gauss(r));
    data[i + 2] = clamp(base * 0.8 + sigma * gauss(r));
    data[i + 3] = 100 + ((x + y) % 150); // varying alpha
  }
  return { width: w, height: h, data };
}
function clean(w, h) { return scene(w, h, 0); }
function gradient(w, h) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    const v = 10 + Math.round((x / w) * 40);
    data[i] = v; data[i + 1] = v; data[i + 2] = v; data[i + 3] = 255;
  }
  return { width: w, height: h, data };
}
function mse(a, b) {
  let s = 0, n = 0;
  for (let i = 0; i < a.data.length; i += 4) for (let c = 0; c < 3; c++) {
    const d = a.data[i + c] - b.data[i + c]; s += d * d; n++;
  }
  return s / n;
}
function meanLuma(img, x0, x1, y0, y1) {
  let s = 0, n = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = (y * img.width + x) * 4;
    s += 0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2]; n++;
  }
  return s / n;
}

describe('estimateNoiseLevel', () => {
  it('is near zero on flat and gradient dark images', () => {
    const flat = { width: 32, height: 32, data: new Uint8ClampedArray(32 * 32 * 4).fill(15) };
    assert.ok(estimateNoiseLevel(flat) < 0.5);
    assert.ok(estimateNoiseLevel(gradient(64, 32)) < 1);
    assert.ok(estimateNoiseLevel(clean(64, 32)) < 1);
  });
  it('is significantly higher on a noisy dark image and grows with noise', () => {
    const low = estimateNoiseLevel(scene(64, 64, 4));
    const high = estimateNoiseLevel(scene(64, 64, 12));
    assert.ok(low > 2, `low=${low}`);
    assert.ok(high > low * 1.5, `high=${high} low=${low}`);
    assert.ok(high > 5 * estimateNoiseLevel(clean(64, 64)) + 3);
  });
  it('handles tiny images', () => {
    assert.equal(estimateNoiseLevel({ width: 2, height: 2, data: new Uint8ClampedArray(16) }), 0);
  });
});

describe('denoiseNightPhoto', () => {
  const W = 64, H = 48;
  const truth = clean(W, H);
  const noisy = scene(W, H, 10, 7);

  it('reduces MSE against the clean image', () => {
    const out = denoiseNightPhoto(noisy, { strength: 0.7 });
    const before = mse(noisy, truth), after = mse(out, truth);
    assert.ok(after < before * 0.5, `before=${before} after=${after}`);
    assert.ok(estimateNoiseLevel(out) < estimateNoiseLevel(noisy) * 0.6);
  });

  it('preserves a sharp high-contrast edge', () => {
    const out = denoiseNightPhoto(noisy, { strength: 0.7 });
    const mid = W / 2;
    const contrast = img => meanLuma(img, mid, mid + 2, 4, H - 4) - meanLuma(img, mid - 2, mid, 4, H - 4);
    const c0 = contrast(truth), c1 = contrast(out);
    assert.ok(c1 > c0 * 0.9, `edge ${c1} vs ${c0}`);
    // no halo bleeding across the edge
    assert.ok(Math.abs(meanLuma(out, 4, 12, 4, H - 4) - meanLuma(truth, 4, 12, 4, H - 4)) < 3);
  });

  it('preserves alpha, dimensions and does not mutate input', () => {
    const snapshot = Uint8ClampedArray.from(noisy.data);
    const out = denoiseNightPhoto(noisy, { strength: 1 });
    assert.deepEqual(Array.from(noisy.data), Array.from(snapshot));
    assert.notEqual(out.data, noisy.data);
    assert.equal(out.width, W); assert.equal(out.height, H);
    assert.equal(out.data.length, noisy.data.length);
    for (let i = 3; i < out.data.length; i += 4) assert.equal(out.data[i], noisy.data[i]);
  });

  it('strength 0 returns an unmodified copy', () => {
    const out = denoiseNightPhoto(noisy, { strength: 0 });
    assert.notEqual(out.data, noisy.data);
    assert.deepEqual(Array.from(out.data), Array.from(noisy.data));
  });

  it('stronger settings smooth more and invalid options are rejected or clamped', () => {
    const a = denoiseNightPhoto(noisy, { strength: 0.2 });
    const b = denoiseNightPhoto(noisy, { strength: 1 });
    assert.ok(estimateNoiseLevel(b) <= estimateNoiseLevel(a));
    assert.throws(() => denoiseNightPhoto({ width: 2, height: 2, data: new Uint8ClampedArray(3) }));
    const c = denoiseNightPhoto(noisy, { strength: 5 });
    assert.equal(c.data.length, noisy.data.length);
  });

  it('leaves a clean image essentially unchanged', () => {
    const out = denoiseNightPhoto(truth, { strength: 0.8 });
    assert.ok(mse(out, truth) < 1);
  });
});
