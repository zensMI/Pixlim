// Local night-photo denoise (Module 16 #387).
// Edge-preserving bilateral denoising of luma + chroma in pure JS.
// No DOM / Canvas / network: runs in Node, the main thread and Web Workers.
// Input is any ImageData-like { width, height, data: Uint8ClampedArray (RGBA) }.

import { runOptionalOnnxModel, shouldUseOnnx } from './onnx-m16.js';

const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);

function validate(img) {
  if (!img || !Number.isInteger(img.width) || !Number.isInteger(img.height) || img.width < 1 || img.height < 1 || !img.data) {
    throw new TypeError('night-denoise: expected ImageData-like { width, height, data }');
  }
  if (img.data.length < img.width * img.height * 4) {
    throw new TypeError('night-denoise: data length does not match width*height*4');
  }
}

function lumaPlane(img) {
  const n = img.width * img.height, d = img.data, y = new Float32Array(n);
  for (let p = 0, i = 0; p < n; p++, i += 4) y[p] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  return y;
}

/**
 * Estimates the noise standard deviation (0-255 scale) of an image using a
 * robust Laplacian-kernel estimator (Immerkaer) with a median so edges and
 * texture do not inflate the score. Flat and linear-gradient images score ~0.
 */
export function estimateNoiseLevel(img) {
  validate(img);
  const w = img.width, h = img.height;
  if (w < 3 || h < 3) return 0;
  const y = lumaPlane(img);
  const total = (w - 2) * (h - 2);
  const step = Math.max(1, Math.ceil(Math.sqrt(total / 200000)));
  const vals = [];
  for (let j = 1; j < h - 1; j += step) {
    for (let i = 1; i < w - 1; i += step) {
      const p = j * w + i;
      const c = y[p - w - 1] - 2 * y[p - w] + y[p - w + 1]
        - 2 * y[p - 1] + 4 * y[p] - 2 * y[p + 1]
        + y[p + w - 1] - 2 * y[p + w] + y[p + w + 1];
      vals.push(Math.abs(c));
    }
  }
  const arr = Float32Array.from(vals).sort();
  const median = arr[arr.length >> 1];
  // kernel response std = 6*sigma; median(|N(0,s)|) = 0.6745*s
  return median / (0.6745 * 6);
}

function buildRangeLut(sigma) {
  const lut = new Float32Array(512);
  const k = 1 / (2 * sigma * sigma);
  for (let d = 0; d < 512; d++) lut[d] = Math.exp(-d * d * k);
  return lut;
}

function spatialKernel(radius, sigma) {
  const size = 2 * radius + 1, k = new Float32Array(size * size);
  for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
    k[(dy + radius) * size + dx + radius] = Math.exp(-(dx * dx + dy * dy) / (2 * sigma * sigma));
  }
  return k;
}

// Joint bilateral filter: `src` is filtered, weights come from src differences
// (srcLut) and optionally from a guide plane (guideLut).
function bilateral(src, guide, w, h, radius, spatial, srcLut, guideLut) {
  const out = new Float32Array(src.length), size = 2 * radius + 1;
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - radius), y1 = Math.min(h - 1, y + radius);
    for (let x = 0; x < w; x++) {
      const p = y * w + x, x0 = Math.max(0, x - radius), x1 = Math.min(w - 1, x + radius);
      const sv = src[p], gv = guide ? guide[p] : 0;
      let sum = 0, wsum = 0;
      for (let yy = y0; yy <= y1; yy++) {
        const krow = (yy - y + radius) * size + radius - x;
        const row = yy * w;
        for (let xx = x0; xx <= x1; xx++) {
          const q = row + xx;
          let wt = spatial[krow + xx] * srcLut[Math.min(511, Math.round(Math.abs(src[q] - sv)))];
          if (guide) wt *= guideLut[Math.min(511, Math.round(Math.abs(guide[q] - gv)))];
          sum += wt * src[q]; wsum += wt;
        }
      }
      out[p] = sum / wsum; // center weight is always > 0
    }
  }
  return out;
}

function makeResult(src, data) {
  if (typeof globalThis.ImageData === 'function') {
    try { return new globalThis.ImageData(data, src.width, src.height); } catch { /* fall through */ }
  }
  return { width: src.width, height: src.height, data };
}

function attachBackend(result, backend, modelId) {
  Object.defineProperty(result, 'backend', { value: backend, enumerable: true, configurable: true });
  Object.defineProperty(result, 'modelId', { value: modelId, enumerable: true, configurable: true });
  return result;
}

function denoiseNightPhotoSync(img, options = {}) {
  const { width: w, height: h } = img;
  const n = w * h;
  const out = new Uint8ClampedArray(img.data.subarray(0, n * 4));
  const strength = clamp01(Number.isFinite(options.strength) ? options.strength : 0.5);
  const ls = clamp01(Number.isFinite(options.lumaStrength) ? options.lumaStrength : strength);
  const cs = clamp01(Number.isFinite(options.chromaStrength) ? options.chromaStrength : strength);
  if (ls === 0 && cs === 0) return makeResult(img, out);

  const noise = Math.max(1, Number.isFinite(options.noiseLevel) ? options.noiseLevel : estimateNoiseLevel(img));
  const baseRadius = Number.isFinite(options.radius) ? options.radius : (Math.max(ls, cs) > 0.6 ? 3 : 2);
  const radius = Math.max(1, Math.min(5, Math.round(baseRadius)));

  const d = img.data;
  const Y = new Float32Array(n), Cb = new Float32Array(n), Cr = new Float32Array(n);
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    Y[p] = y; Cb[p] = (b - y) * 0.564; Cr[p] = (r - y) * 0.713;
  }

  const sigmaYr = Math.max(1.5, noise * (0.5 + 2.5 * ls));
  const Yf = ls > 0
    ? bilateral(Y, null, w, h, radius, spatialKernel(radius, radius * 0.6 + 0.4), buildRangeLut(sigmaYr), null)
    : Y;
  let Cbf = Cb, Crf = Cr;
  if (cs > 0) {
    const cr = Math.min(6, radius * 2);
    const spatial = spatialKernel(cr, cr * 0.6 + 0.4);
    const sigmaC = Math.max(2, noise * (1 + 4 * cs));
    const lut = buildRangeLut(sigmaC), guideLut = buildRangeLut(Math.max(sigmaYr, 3 + 4 * noise));
    Cbf = bilateral(Cb, Y, w, h, cr, spatial, lut, guideLut);
    Crf = bilateral(Cr, Y, w, h, cr, spatial, lut, guideLut);
  }

  for (let p = 0, i = 0; p < n; p++, i += 4) {
    const y = Yf[p], cb = Cbf[p] / 0.564, cr = Crf[p] / 0.713;
    const r = y + cr, b = y + cb;
    const g = (y - 0.299 * r - 0.114 * b) / 0.587;
    out[i] = r; out[i + 1] = g; out[i + 2] = b; // Uint8ClampedArray rounds + clamps
    // alpha (out[i+3]) already copied from input
  }
  return makeResult(img, out);
}

function buildDenoiseInputTensor(img) {
  const { width: w, height: h, data } = img;
  const n = w * h;
  const input = new Float32Array(3 * n);
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    input[p] = data[i] / 255;
    input[n + p] = data[i + 1] / 255;
    input[2 * n + p] = data[i + 2] / 255;
  }
  return { type: 'float32', data: input, dims: [1, 3, h, w] };
}

function applyDenoiseOnnxOutputs(outputs, img, strength) {
  const tensor = outputs?.output ?? (outputs && typeof outputs === 'object' ? Object.values(outputs)[0] : null);
  const outData = tensor?.data;
  const { width: w, height: h, data } = img;
  const n = w * h;
  if (!outData || outData.length !== 3 * n) {
    throw new Error('night-denoise: unexpected ONNX output tensor length');
  }
  const out = new Uint8ClampedArray(data.subarray(0, n * 4));
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    const dr = Math.max(0, Math.min(255, outData[p] * 255));
    const dg = Math.max(0, Math.min(255, outData[n + p] * 255));
    const db = Math.max(0, Math.min(255, outData[2 * n + p] * 255));
    out[i] = data[i] + (dr - data[i]) * strength;
    out[i + 1] = data[i + 1] + (dg - data[i + 1]) * strength;
    out[i + 2] = data[i + 2] + (db - data[i + 2]) * strength;
  }
  return makeResult(img, out);
}

/**
 * Optional neural ONNX night-photo denoiser with automatic pure-JS fallback.
 * @param {{ width: number, height: number, data: Uint8ClampedArray }} img
 * @param {object} [options]
 * @returns {Promise<{ imageData: ImageData | { width: number, height: number, data: Uint8ClampedArray }, backend: 'onnx' | 'js-fallback', modelId: string }>}
 */
export async function denoiseNightPhotoOnnx(img, options = {}) {
  validate(img);
  const strength = clamp01(Number.isFinite(options.strength) ? options.strength : 0.5);
  const ls = clamp01(Number.isFinite(options.lumaStrength) ? options.lumaStrength : strength);
  const cs = clamp01(Number.isFinite(options.chromaStrength) ? options.chromaStrength : strength);
  if (ls === 0 && cs === 0) {
    const n = img.width * img.height;
    return {
      imageData: makeResult(img, new Uint8ClampedArray(img.data.subarray(0, n * 4))),
      backend: 'js-fallback',
      modelId: 'night-denoise-onnx'
    };
  }

  const blendStrength = Math.max(ls, cs);
  const run = await runOptionalOnnxModel(
    'night-denoise-onnx',
    () => buildDenoiseInputTensor(img),
    () => denoiseNightPhotoSync(img, options),
    {
      ...options,
      postprocess: (outputs) => applyDenoiseOnnxOutputs(outputs, img, blendStrength)
    }
  );
  return {
    imageData: run.result,
    backend: run.backend,
    modelId: run.modelId
  };
}

/**
 * Denoises a low-light photo. Returns a new ImageData-like object; the input is
 * never mutated and alpha is copied unchanged.
 * options: { strength = 0.5 (0..1), lumaStrength, chromaStrength, radius (1..5),
 *            noiseLevel (override estimated sigma), useOnnx, onnxSession }
 */
export function denoiseNightPhoto(img, options = {}) {
  validate(img);
  if (shouldUseOnnx(options)) {
    return denoiseNightPhotoOnnx(img, options).then((res) =>
      attachBackend(res.imageData, res.backend, res.modelId)
    );
  }
  return denoiseNightPhotoSync(img, options);
}
