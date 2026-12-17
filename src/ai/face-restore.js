// Local light facial restoration (Module 16 #388).
// Edge-preserving skin smoothing + micro-contrast detail enhancement in pure JS.
// No DOM / Canvas / network: runs in Node, the main thread, and Web Workers.
// Input is any ImageData-like { width, height, data: Uint8ClampedArray (RGBA) }.

import { runOptionalOnnxModel, shouldUseOnnx } from './onnx-m16.js';

const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);

function validateImage(img) {
  if (!img || !Number.isInteger(img.width) || !Number.isInteger(img.height) || img.width < 1 || img.height < 1 || !img.data) {
    throw new TypeError('face-restore: expected ImageData-like { width, height, data }');
  }
  if (img.data.length < img.width * img.height * 4) {
    throw new TypeError('face-restore: data length does not match width*height*4');
  }
}

function resolveRegion(region, width, height) {
  if (region === undefined || region === null) {
    return { x0: 0, y0: 0, x1: width, y1: height };
  }
  if (typeof region !== 'object') {
    throw new TypeError('face-restore: region must be an object { x, y, width, height }');
  }
  const { x, y, width: rw, height: rh } = region;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(rw) || !Number.isFinite(rh)) {
    throw new TypeError('face-restore: region coordinates must be finite numbers');
  }
  const x0 = Math.max(0, Math.floor(x));
  const y0 = Math.max(0, Math.floor(y));
  const x1 = Math.min(width, Math.ceil(x + rw));
  const y1 = Math.min(height, Math.ceil(y + rh));
  return { x0, y0, x1, y1 };
}

function makeResult(src, data) {
  if (typeof globalThis.ImageData === 'function') {
    try {
      return new globalThis.ImageData(data, src.width, src.height);
    } catch {
      /* fall through */
    }
  }
  return { width: src.width, height: src.height, data };
}

function buildRangeLut(sigma, maxDist = 512) {
  const lut = new Float32Array(maxDist);
  const inv2s2 = 1 / (2 * sigma * sigma);
  for (let d = 0; d < maxDist; d++) {
    lut[d] = Math.exp(-d * d * inv2s2);
  }
  return lut;
}

function buildSpatialKernel(radius, sigma) {
  const size = 2 * radius + 1;
  const kernel = new Float32Array(size * size);
  const inv2s2 = 1 / (2 * sigma * sigma);
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      kernel[(dy + radius) * size + dx + radius] = Math.exp(-(dx * dx + dy * dy) * inv2s2);
    }
  }
  return { kernel, size };
}

function coring(val, threshold) {
  const abs = Math.abs(val);
  if (abs <= threshold) return 0;
  return val > 0 ? abs - threshold : -(abs - threshold);
}

/**
 * Performs edge-preserving skin smoothing with small-blemish suppression on the
 * padded ROI [px0, px1) x [py0, py1).
 */
function smoothSkinRoi(srcR, srcG, srcB, pw, ph, radius, smoothing) {
  const n = pw * ph;
  if (smoothing <= 0) {
    return {
      r: Float32Array.from(srcR),
      g: Float32Array.from(srcG),
      b: Float32Array.from(srcB)
    };
  }

  const sigmaR = 10 + 16 * smoothing;
  const rangeLut = buildRangeLut(sigmaR);
  const wideLut = buildRangeLut(Math.max(140, sigmaR * 5));
  const { kernel, size } = buildSpatialKernel(radius, radius * 0.65 + 0.5);

  const outR = new Float32Array(n);
  const outG = new Float32Array(n);
  const outB = new Float32Array(n);
  const blemishThresh = 0.25;

  for (let y = 0; y < ph; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(ph - 1, y + radius);
    for (let x = 0; x < pw; x++) {
      const p = y * pw + x;
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(pw - 1, x + radius);

      const cr = srcR[p];
      const cg = srcG[p];
      const cb = srcB[p];

      let sumR = 0, sumG = 0, sumB = 0, wSum = 0;
      let nwSum = 0, localNeighborSpatialSum = 0;
      let wWideR = 0, wWideG = 0, wWideB = 0, wWideSum = 0;

      for (let yy = y0; yy <= y1; yy++) {
        const kRow = (yy - y + radius) * size + radius - x;
        const row = yy * pw;
        for (let xx = x0; xx <= x1; xx++) {
          const q = row + xx;
          const sw = kernel[kRow + xx];
          const dr = srcR[q] - cr;
          const dg = srcG[q] - cg;
          const db = srcB[q] - cb;
          const dist = Math.min(511, Math.round(Math.sqrt(dr * dr + dg * dg + db * db)));
          const wt = sw * rangeLut[dist];

          sumR += wt * srcR[q];
          sumG += wt * srcG[q];
          sumB += wt * srcB[q];
          wSum += wt;

          if (q !== p) {
            nwSum += wt;
            localNeighborSpatialSum += sw;

            const ww = sw * wideLut[dist];
            wWideR += ww * srcR[q];
            wWideG += ww * srcG[q];
            wWideB += ww * srcB[q];
            wWideSum += ww;
          }
        }
      }

      let fr = sumR / wSum;
      let fg = sumG / wSum;
      let fb = sumB / wSum;

      // Isolated 1-2px blemishes have very low neighbor agreement compared to real edges/lines.
      const support = localNeighborSpatialSum > 0 ? nwSum / localNeighborSpatialSum : 1;
      if (support < blemishThresh && wWideSum > 0) {
        const blend = clamp01(((blemishThresh - support) / (blemishThresh * 0.35)) * smoothing);
        const wr = wWideR / wWideSum;
        const wg = wWideG / wWideSum;
        const wb = wWideB / wWideSum;
        fr = fr + (wr - fr) * blend;
        fg = fg + (wg - fg) * blend;
        fb = fb + (wb - fb) * blend;
      }

      outR[p] = fr;
      outG[p] = fg;
      outB[p] = fb;
    }
  }

  return { r: outR, g: outG, b: outB };
}

/**
 * Computes a coarse bilateral luma plane for edge-aware micro-contrast enhancement.
 */
function bilateralLuma(luma, pw, ph, radius, sigmaR) {
  const out = new Float32Array(luma.length);
  const lut = buildRangeLut(sigmaR);
  const { kernel, size } = buildSpatialKernel(radius, radius * 0.7 + 0.5);

  for (let y = 0; y < ph; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(ph - 1, y + radius);
    for (let x = 0; x < pw; x++) {
      const p = y * pw + x;
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(pw - 1, x + radius);
      const cy = luma[p];
      let sum = 0, wSum = 0;

      for (let yy = y0; yy <= y1; yy++) {
        const kRow = (yy - y + radius) * size + radius - x;
        const row = yy * pw;
        for (let xx = x0; xx <= x1; xx++) {
          const q = row + xx;
          const dist = Math.min(511, Math.round(Math.abs(luma[q] - cy)));
          const wt = kernel[kRow + xx] * lut[dist];
          sum += wt * luma[q];
          wSum += wt;
        }
      }
      out[p] = sum / wSum;
    }
  }
  return out;
}

function attachBackend(result, backend, modelId) {
  Object.defineProperty(result, 'backend', { value: backend, enumerable: true, configurable: true });
  Object.defineProperty(result, 'modelId', { value: modelId, enumerable: true, configurable: true });
  return result;
}

function restoreFaceRegionSync(imageData, region, options = {}) {
  const { width: w, height: h, data: src } = imageData;
  const totalPixels = w * h;
  const out = new Uint8ClampedArray(src.subarray(0, totalPixels * 4));

  const { x0, y0, x1, y1 } = resolveRegion(region, w, h);
  if (x1 <= x0 || y1 <= y0) {
    return makeResult(imageData, out);
  }

  const opts = options && typeof options === 'object' ? options : {};
  const strength = clamp01(Number.isFinite(opts.strength) ? opts.strength : 0.6);
  const smoothing = clamp01(Number.isFinite(opts.smoothing) ? opts.smoothing : strength);
  const detail = clamp01(Number.isFinite(opts.detail) ? opts.detail : strength * 0.5);
  if (smoothing === 0 && detail === 0) {
    return makeResult(imageData, out);
  }

  const defaultRadius = smoothing > 0.6 ? 3 : 2;
  const radius = Math.max(1, Math.min(5, Math.round(Number.isFinite(opts.radius) ? opts.radius : defaultRadius)));
  const coarseRadius = Math.min(5, radius + 1);
  const feather = Math.max(0, Number.isFinite(opts.feather) ? opts.feather : 0);

  const pad = Math.max(radius, coarseRadius);
  const px0 = Math.max(0, x0 - pad);
  const py0 = Math.max(0, y0 - pad);
  const px1 = Math.min(w, x1 + pad);
  const py1 = Math.min(h, y1 + pad);
  const pw = px1 - px0;
  const ph = py1 - py0;
  const pn = pw * ph;

  const roiR = new Float32Array(pn);
  const roiG = new Float32Array(pn);
  const roiB = new Float32Array(pn);

  for (let y = py0; y < py1; y++) {
    const ry = (y - py0) * pw;
    const sy = y * w;
    for (let x = px0; x < px1; x++) {
      const idx = (sy + x) * 4;
      const p = ry + (x - px0);
      roiR[p] = src[idx];
      roiG[p] = src[idx + 1];
      roiB[p] = src[idx + 2];
    }
  }

  const smoothed = smoothSkinRoi(roiR, roiG, roiB, pw, ph, radius, smoothing);

  let coarseLuma = null;
  let smoothLuma = null;
  if (detail > 0) {
    smoothLuma = new Float32Array(pn);
    for (let p = 0; p < pn; p++) {
      smoothLuma[p] = 0.299 * smoothed.r[p] + 0.587 * smoothed.g[p] + 0.114 * smoothed.b[p];
    }
    coarseLuma = bilateralLuma(smoothLuma, pw, ph, coarseRadius, 42);
  }

  const detailGain = detail * 1.5;
  const coringThresh = 1.5;
  const maxDetailDelta = 16;

  for (let y = y0; y < y1; y++) {
    const ry = (y - py0) * pw;
    const sy = y * w;
    for (let x = x0; x < x1; x++) {
      const rx = x - px0;
      const p = ry + rx;
      let rr = smoothed.r[p];
      let rg = smoothed.g[p];
      let rb = smoothed.b[p];

      if (detail > 0) {
        const hp = coring(smoothLuma[p] - coarseLuma[p], coringThresh);
        const delta = Math.max(-maxDetailDelta, Math.min(maxDetailDelta, hp * detailGain));
        if (delta !== 0) {
          // Clamp detail enhancement to the local 3x3 input extrema to prevent halos/overshoot.
          const lx0 = Math.max(0, rx - 1), lx1 = Math.min(pw - 1, rx + 1);
          const ly0 = Math.max(0, (y - py0) - 1), ly1 = Math.min(ph - 1, (y - py0) + 1);
          let minR = 255, maxR = 0, minG = 255, maxG = 0, minB = 255, maxB = 0;
          for (let ly = ly0; ly <= ly1; ly++) {
            const lrow = ly * pw;
            for (let lx = lx0; lx <= lx1; lx++) {
              const q = lrow + lx;
              const qr = roiR[q], qg = roiG[q], qb = roiB[q];
              if (qr < minR) minR = qr;
              if (qr > maxR) maxR = qr;
              if (qg < minG) minG = qg;
              if (qg > maxG) maxG = qg;
              if (qb < minB) minB = qb;
              if (qb > maxB) maxB = qb;
            }
          }
          rr = Math.max(minR, Math.min(maxR, rr + delta));
          rg = Math.max(minG, Math.min(maxG, rg + delta));
          rb = Math.max(minB, Math.min(maxB, rb + delta));
        }
      }

      const idx = (sy + x) * 4;
      if (feather > 0) {
        const edgeDist = Math.min(x - x0 + 0.5, x1 - x - 0.5, y - y0 + 0.5, y1 - y - 0.5);
        const t = clamp01(edgeDist / feather);
        out[idx] = src[idx] + (rr - src[idx]) * t;
        out[idx + 1] = src[idx + 1] + (rg - src[idx + 1]) * t;
        out[idx + 2] = src[idx + 2] + (rb - src[idx + 2]) * t;
      } else {
        out[idx] = rr;
        out[idx + 1] = rg;
        out[idx + 2] = rb;
      }
      // Alpha out[idx + 3] remains untouched from initial copy.
    }
  }

  return makeResult(imageData, out);
}

function buildFaceRestoreInputTensor(imageData, bounds) {
  const { width: w, data: src } = imageData;
  const { x0, y0, x1, y1 } = bounds;
  const rw = x1 - x0;
  const rh = y1 - y0;
  const rn = rw * rh;
  const input = new Float32Array(3 * rn);
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const srcIdx = (y * w + x) * 4;
      const p = (y - y0) * rw + (x - x0);
      input[p] = src[srcIdx] / 255;
      input[rn + p] = src[srcIdx + 1] / 255;
      input[2 * rn + p] = src[srcIdx + 2] / 255;
    }
  }
  return { type: 'float32', data: input, dims: [1, 3, rh, rw] };
}

function applyFaceRestoreOnnxOutputs(outputs, imageData, bounds, strength, feather) {
  const tensor = outputs?.output ?? (outputs && typeof outputs === 'object' ? Object.values(outputs)[0] : null);
  const outData = tensor?.data;
  const { width: w, height: h, data: src } = imageData;
  const { x0, y0, x1, y1 } = bounds;
  const rw = x1 - x0;
  const rh = y1 - y0;
  const rn = rw * rh;
  if (!outData || outData.length !== 3 * rn) {
    throw new Error('face-restore: unexpected ONNX output tensor length');
  }

  const out = new Uint8ClampedArray(src.subarray(0, w * h * 4));
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const idx = (y * w + x) * 4;
      const p = (y - y0) * rw + (x - x0);
      const rr = Math.max(0, Math.min(255, outData[p] * 255));
      const rg = Math.max(0, Math.min(255, outData[rn + p] * 255));
      const rb = Math.max(0, Math.min(255, outData[2 * rn + p] * 255));
      const featherWeight = feather > 0
        ? clamp01(Math.min(x - x0 + 0.5, x1 - x - 0.5, y - y0 + 0.5, y1 - y - 0.5) / feather)
        : 1;
      const t = strength * featherWeight;
      out[idx] = src[idx] + (rr - src[idx]) * t;
      out[idx + 1] = src[idx + 1] + (rg - src[idx + 1]) * t;
      out[idx + 2] = src[idx + 2] + (rb - src[idx + 2]) * t;
    }
  }
  return makeResult(imageData, out);
}

/**
 * Optional neural ONNX facial restoration with automatic pure-JS fallback.
 * @param {{ width: number, height: number, data: Uint8ClampedArray }} imageData
 * @param {{ x: number, y: number, width: number, height: number } | null | undefined} region
 * @param {object} [options]
 * @returns {Promise<{ imageData: ImageData | { width: number, height: number, data: Uint8ClampedArray }, backend: 'onnx' | 'js-fallback', modelId: string }>}
 */
export async function restoreFaceRegionOnnx(imageData, region, options = {}) {
  validateImage(imageData);
  const { width: w, height: h, data: src } = imageData;
  const bounds = resolveRegion(region, w, h);
  const opts = options && typeof options === 'object' ? options : {};
  const strength = clamp01(Number.isFinite(opts.strength) ? opts.strength : 0.6);
  const smoothing = clamp01(Number.isFinite(opts.smoothing) ? opts.smoothing : strength);
  const detail = clamp01(Number.isFinite(opts.detail) ? opts.detail : strength * 0.5);
  const feather = Math.max(0, Number.isFinite(opts.feather) ? opts.feather : 0);

  if (bounds.x1 <= bounds.x0 || bounds.y1 <= bounds.y0 || (smoothing === 0 && detail === 0)) {
    return {
      imageData: makeResult(imageData, new Uint8ClampedArray(src.subarray(0, w * h * 4))),
      backend: 'js-fallback',
      modelId: 'face-restore-onnx'
    };
  }

  const blendStrength = Math.max(smoothing, detail);
  const run = await runOptionalOnnxModel(
    'face-restore-onnx',
    () => buildFaceRestoreInputTensor(imageData, bounds),
    () => restoreFaceRegionSync(imageData, region, options),
    {
      ...opts,
      postprocess: (outputs) => applyFaceRestoreOnnxOutputs(outputs, imageData, bounds, blendStrength, feather)
    }
  );
  return {
    imageData: run.result,
    backend: run.backend,
    modelId: run.modelId
  };
}

/**
 * Applies local light facial restoration (edge-preserving skin smoothing +
 * micro-contrast detail enhancement) inside `region` of an ImageData-like object,
 * or via optional ONNX Runtime WASM inference when `{ useOnnx: true, onnxSession }` is passed.
 * Pixels outside `region` are bit-for-bit unchanged, alpha is preserved, and the
 * input `imageData` is never mutated.
 *
 * @param {{ width: number, height: number, data: Uint8ClampedArray }} imageData
 * @param {{ x: number, y: number, width: number, height: number } | null | undefined} region
 * @param {{ strength?: number, smoothing?: number, detail?: number, radius?: number, feather?: number, useOnnx?: boolean, onnxSession?: object }} [options]
 * @returns {ImageData | { width: number, height: number, data: Uint8ClampedArray } | Promise<ImageData | { width: number, height: number, data: Uint8ClampedArray }>}
 */
export function restoreFaceRegion(imageData, region, options = {}) {
  validateImage(imageData);
  resolveRegion(region, imageData.width, imageData.height);
  if (shouldUseOnnx(options)) {
    return restoreFaceRegionOnnx(imageData, region, options).then((res) =>
      attachBackend(res.imageData, res.backend, res.modelId)
    );
  }
  return restoreFaceRegionSync(imageData, region, options);
}
