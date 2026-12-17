import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { restoreFaceRegion } from '../src/ai/face-restore.js';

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

/**
 * Builds a synthetic portrait patch:
 * - Warm skin base (214, 166, 138)
 * - Dark brow bar & eye block inside the face region (strong feature edges)
 * - Medium-contrast iris/lash detail inside the eye
 * - Optional Gaussian skin noise + small 1-2px blemishes
 * - Varying alpha channel everywhere
 */
function makePortraitPatch(w, h, { noiseSigma = 0, addBlemishes = false, seed = 42 } = {}) {
  const r = rng(seed);
  const data = new Uint8ClampedArray(w * h * 4);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      let cr = 214, cg = 166, cb = 138;

      // Strong feature 1: eyebrow bar at x in [24, 48), y in [18, 22)
      const isBrow = x >= 24 && x < 48 && y >= 18 && y < 22;
      // Strong feature 2: eye block at x in [26, 46), y in [28, 36) with medium-contrast iris detail
      const isEye = x >= 26 && x < 46 && y >= 28 && y < 36;
      const isPupil = x >= 33 && x < 39 && y >= 30 && y < 34;

      if (isBrow) {
        cr = 48; cg = 34; cb = 28;
      } else if (isPupil) {
        cr = 28; cg = 24; cb = 22;
      } else if (isEye) {
        // Medium-contrast iris/sclera micro-texture
        const stripe = ((x + y) % 2 === 0) ? 14 : -14;
        cr = 105 + stripe; cg = 88 + stripe; cb = 78 + stripe;
      } else if (noiseSigma > 0) {
        const n1 = noiseSigma * gauss(r);
        const n2 = noiseSigma * 0.7 * gauss(r);
        const n3 = noiseSigma * 0.7 * gauss(r);
        cr += n1; cg += n2; cb += n3;
      }

      data[i] = clamp(cr);
      data[i + 1] = clamp(cg);
      data[i + 2] = clamp(cb);
      data[i + 3] = 80 + ((x * 3 + y * 5) % 175);
    }
  }

  if (addBlemishes) {
    // Small 1px and 2x2 blemishes on flat cheek/forehead skin inside region
    const spots = [
      [18, 42, 165, 110, 92],
      [52, 44, 170, 118, 98],
      [53, 44, 170, 118, 98],
      [52, 45, 170, 118, 98],
      [53, 45, 170, 118, 98],
      [40, 50, 245, 220, 200]
    ];
    for (const [bx, by, sr, sg, sb] of spots) {
      if (bx < w && by < h) {
        const i = (by * w + bx) * 4;
        data[i] = sr; data[i + 1] = sg; data[i + 2] = sb;
      }
    }
  }

  return { width: w, height: h, data };
}

function regionMse(a, b, x0, y0, x1, y1) {
  let s = 0, n = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * a.width + x) * 4;
      for (let c = 0; c < 3; c++) {
        const d = a.data[i + c] - b.data[i + c];
        s += d * d;
        n++;
      }
    }
  }
  return s / n;
}

function meanLuma(img, x0, y0, x1, y1) {
  let s = 0, n = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * img.width + x) * 4;
      s += 0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2];
      n++;
    }
  }
  return s / n;
}

function localLumaContrast(img, x0, y0, x1, y1) {
  let sum = 0, count = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1 - 1; x++) {
      const i = (y * img.width + x) * 4;
      const j = i + 4;
      const yA = 0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2];
      const yB = 0.299 * img.data[j] + 0.587 * img.data[j + 1] + 0.114 * img.data[j + 2];
      sum += Math.abs(yA - yB);
      count++;
    }
  }
  return sum / count;
}

describe('restoreFaceRegion', () => {
  const W = 72, H = 72;
  const region = { x: 12, y: 12, width: 48, height: 48 };
  const clean = makePortraitPatch(W, H, { noiseSigma: 0, addBlemishes: false });
  const noisy = makePortraitPatch(W, H, { noiseSigma: 10, addBlemishes: true, seed: 11 });

  it('smooths small blemishes and noise in skin-like flat areas', () => {
    const out = restoreFaceRegion(noisy, region, { strength: 0.75 });
    // Cheek skin region: x in [14, 24), y in [38, 56)
    const beforeMse = regionMse(noisy, clean, 14, 38, 24, 56);
    const afterMse = regionMse(out, clean, 14, 38, 24, 56);
    assert.ok(afterMse < beforeMse * 0.4, `expected skin MSE drop: before=${beforeMse}, after=${afterMse}`);

    // Blemish at (18, 42) and 2x2 blemish at (52..53, 44..45) should be strongly attenuated
    const idx1 = (42 * W + 18) * 4;
    const diffBefore1 = Math.abs(noisy.data[idx1] - 214) + Math.abs(noisy.data[idx1 + 1] - 166);
    const diffAfter1 = Math.abs(out.data[idx1] - 214) + Math.abs(out.data[idx1 + 1] - 166);
    assert.ok(diffAfter1 < diffBefore1 * 0.5, `1px blemish not smoothed: ${diffBefore1} -> ${diffAfter1}`);

    const idx2 = (44 * W + 52) * 4;
    const diffBefore2 = Math.abs(noisy.data[idx2] - 214) + Math.abs(noisy.data[idx2 + 1] - 166);
    const diffAfter2 = Math.abs(out.data[idx2] - 214) + Math.abs(out.data[idx2 + 1] - 166);
    assert.ok(diffAfter2 < diffBefore2 * 0.65, `2x2 blemish not smoothed: ${diffBefore2} -> ${diffAfter2}`);
  });

  it('preserves strong feature edges (eyes/brows) and micro-contrast detail', () => {
    const out = restoreFaceRegion(noisy, region, { strength: 0.75 });

    // Brow edge contrast: skin above brow [26..46, 15..17) vs brow [26..46, 18..21)
    const origContrast = meanLuma(clean, 26, 15, 46, 17) - meanLuma(clean, 26, 18, 46, 21);
    const outContrast = meanLuma(out, 26, 15, 46, 17) - meanLuma(out, 26, 18, 46, 21);
    assert.ok(outContrast > origContrast * 0.9, `brow edge degraded: ${outContrast} vs ${origContrast}`);

    // Eye pupil vs surrounding skin contrast
    const pupilMean = meanLuma(out, 34, 31, 38, 33);
    const cleanPupil = meanLuma(clean, 34, 31, 38, 33);
    assert.ok(Math.abs(pupilMean - cleanPupil) < 6, `pupil shifted: ${pupilMean} vs ${cleanPupil}`);

    // Micro-contrast inside iris region [27..32, 29..35) should remain crisp and beat detail: 0
    const cleanMicro = localLumaContrast(clean, 27, 29, 32, 35);
    const outMicro = localLumaContrast(out, 27, 29, 32, 35);
    const noDetail = restoreFaceRegion(noisy, region, { strength: 0.75, detail: 0 });
    const noDetailMicro = localLumaContrast(noDetail, 27, 29, 32, 35);
    assert.ok(outMicro >= cleanMicro * 0.85, `iris micro-contrast lost: ${outMicro} vs ${cleanMicro}`);
    assert.ok(outMicro > noDetailMicro, `detail enhancement did not increase micro-contrast: ${outMicro} vs ${noDetailMicro}`);
  });

  it('leaves pixels outside region bit-for-bit unchanged', () => {
    const out = restoreFaceRegion(noisy, region, { strength: 0.9 });
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const inside = x >= region.x && x < region.x + region.width && y >= region.y && y < region.y + region.height;
        if (inside) continue;
        const i = (y * W + x) * 4;
        assert.equal(out.data[i], noisy.data[i], `R changed outside region at (${x},${y})`);
        assert.equal(out.data[i + 1], noisy.data[i + 1], `G changed outside region at (${x},${y})`);
        assert.equal(out.data[i + 2], noisy.data[i + 2], `B changed outside region at (${x},${y})`);
        assert.equal(out.data[i + 3], noisy.data[i + 3], `A changed outside region at (${x},${y})`);
      }
    }
  });

  it('preserves alpha channel and never mutates input imageData', () => {
    const snapshot = Uint8ClampedArray.from(noisy.data);
    const out = restoreFaceRegion(noisy, region, { strength: 1 });
    assert.deepEqual(Array.from(noisy.data), Array.from(snapshot));
    assert.notEqual(out.data, noisy.data);
    assert.equal(out.width, W);
    assert.equal(out.height, H);
    assert.equal(out.data.length, noisy.data.length);
    for (let i = 3; i < out.data.length; i += 4) {
      assert.equal(out.data[i], noisy.data[i]);
    }
  });

  it('strength 0 returns an unmodified copy', () => {
    const out = restoreFaceRegion(noisy, region, { strength: 0 });
    assert.notEqual(out.data, noisy.data);
    assert.equal(out.width, W);
    assert.equal(out.height, H);
    assert.deepEqual(Array.from(out.data), Array.from(noisy.data));
  });

  it('supports omitted or empty regions and rejects invalid inputs', () => {
    const full = restoreFaceRegion(noisy, undefined, { strength: 0.6 });
    assert.ok(regionMse(full, clean, 2, 2, 10, 10) < regionMse(noisy, clean, 2, 2, 10, 10) * 0.5);

    const empty = restoreFaceRegion(noisy, { x: 10, y: 10, width: 0, height: 10 }, { strength: 0.8 });
    assert.notEqual(empty.data, noisy.data);
    assert.deepEqual(Array.from(empty.data), Array.from(noisy.data));

    const outOfBounds = restoreFaceRegion(noisy, { x: 200, y: 200, width: 20, height: 20 }, { strength: 0.8 });
    assert.deepEqual(Array.from(outOfBounds.data), Array.from(noisy.data));

    assert.throws(() => restoreFaceRegion({ width: 4, height: 4, data: new Uint8ClampedArray(8) }, region), TypeError);
    assert.throws(() => restoreFaceRegion(noisy, 'bad-region'), TypeError);
  });

  it('stronger strength smooths flat skin more and leaves clean regions nearly untouched', () => {
    const mild = restoreFaceRegion(noisy, region, { strength: 0.25 });
    const strong = restoreFaceRegion(noisy, region, { strength: 0.95 });
    const mseMild = regionMse(mild, clean, 14, 38, 24, 56);
    const mseStrong = regionMse(strong, clean, 14, 38, 24, 56);
    assert.ok(mseStrong <= mseMild, `expected stronger smoothing: mild=${mseMild}, strong=${mseStrong}`);

    const cleanOut = restoreFaceRegion(clean, region, { strength: 0.8 });
    assert.ok(regionMse(cleanOut, clean, 14, 38, 24, 56) < 0.5);

    const feathered = restoreFaceRegion(noisy, region, { strength: 0.8, feather: 4 });
    assert.equal(feathered.data[(11 * W + 12) * 4], noisy.data[(11 * W + 12) * 4]);
    assert.ok(regionMse(feathered, clean, 18, 42, 24, 54) < regionMse(noisy, clean, 18, 42, 24, 54) * 0.5);

    const tiny = { width: 1, height: 1, data: new Uint8ClampedArray([200, 150, 120, 210]) };
    const tinyOut = restoreFaceRegion(tiny, { x: 0, y: 0, width: 1, height: 1 }, { strength: 0.8 });
    assert.deepEqual(Array.from(tinyOut.data), [200, 150, 120, 210]);
  });
});
