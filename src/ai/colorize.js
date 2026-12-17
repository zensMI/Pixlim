// Local B&W photo colorization (Module 16 #386).
// Luminance-preserving YCbCr colorization with presets and edge-aware color hints.
// No DOM / Canvas / network: runs in Node, the main thread and Web Workers.
// Input is any ImageData-like { width, height, data: Uint8ClampedArray (RGBA) }.

import { runOptionalOnnxModel, shouldUseOnnx } from './onnx-m16.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const clamp01 = v => clamp(v, 0, 1);

// BT.601 luma and chroma coefficients
const KR = 0.299;
const KG = 0.587;
const KB = 0.114;
const CB_SCALE = 0.5643340857; // 0.5 / (1 - KB)
const CR_SCALE = 0.7132667617; // 0.5 / (1 - KR)
const HINT_LUMA_SIGMA = 36;

/**
 * Colorization presets tuned for common photographic subjects.
 */
export const COLORIZE_PRESETS = Object.freeze({
  natural: Object.freeze({
    id: 'natural',
    label: 'Natural',
    midCb: -8,
    midCr: 10,
    skyCb: 20,
    skyCr: -11,
    skyStrength: 0.9,
    groundCb: -6,
    groundCr: -4,
    groundStrength: 0.7,
    shadowCb: 5,
    shadowCr: -2,
    highlightCb: -3,
    highlightCr: 4,
  }),
  portrait: Object.freeze({
    id: 'portrait',
    label: 'Portrait',
    midCb: -16,
    midCr: 23,
    skyCb: 0,
    skyCr: 0,
    skyStrength: 0,
    groundCb: 0,
    groundCr: 0,
    groundStrength: 0,
    shadowCb: -5,
    shadowCr: 8,
    highlightCb: -7,
    highlightCr: 9,
  }),
  landscape: Object.freeze({
    id: 'landscape',
    label: 'Landscape',
    midCb: -11,
    midCr: -6,
    skyCb: 28,
    skyCr: -15,
    skyStrength: 1.0,
    groundCb: -10,
    groundCr: -8,
    groundStrength: 1.0,
    shadowCb: 6,
    shadowCr: -6,
    highlightCb: -5,
    highlightCr: 6,
  }),
  vintage: Object.freeze({
    id: 'vintage',
    label: 'Vintage',
    midCb: -22,
    midCr: 17,
    skyCb: 6,
    skyCr: -2,
    skyStrength: 0.2,
    groundCb: -4,
    groundCr: 4,
    groundStrength: 0.4,
    shadowCb: 7,
    shadowCr: -4,
    highlightCb: -12,
    highlightCr: 10,
  }),
});

function validateImage(img) {
  if (
    !img ||
    !Number.isInteger(img.width) ||
    !Number.isInteger(img.height) ||
    img.width < 1 ||
    img.height < 1 ||
    !img.data
  ) {
    throw new TypeError('colorize: expected ImageData-like { width, height, data }');
  }
  if (img.data.length < img.width * img.height * 4) {
    throw new TypeError('colorize: data length does not match width*height*4');
  }
}

function makeResult(src, data) {
  if (typeof globalThis.ImageData === 'function') {
    try {
      return new globalThis.ImageData(data, src.width, src.height);
    } catch {
      /* fall through when ImageData rejects plain buffers */
    }
  }
  return { width: src.width, height: src.height, data };
}

function rgbToY(r, g, b) {
  return KR * r + KG * g + KB * b;
}

function rgbToCbCr(r, g, b) {
  const y = rgbToY(r, g, b);
  return [(b - y) * CB_SCALE, (r - y) * CR_SCALE];
}

/**
 * Returns true when an ImageData-like image has negligible color saturation
 * (allowing minor compression jitter within `options.tolerance`).
 */
export function isGrayscaleImage(imageData, options = {}) {
  validateImage(imageData);
  const { width: w, height: h, data: d } = imageData;
  const tolerance = Number.isFinite(options.tolerance) ? Math.max(0, options.tolerance) : 5;
  const step = Math.max(1, Math.ceil(Math.sqrt((w * h) / 200000)));
  const spikeThreshold = Math.max(tolerance * 2, 10);

  let sampled = 0;
  let sumSpread = 0;
  let maxSpread = 0;
  let spikeCount = 0;

  for (let y = 0; y < h; y += step) {
    const row = y * w;
    for (let x = 0; x < w; x += step) {
      const i = (row + x) * 4;
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      const spread = Math.max(r, g, b) - Math.min(r, g, b);
      sampled++;
      sumSpread += spread;
      if (spread > maxSpread) maxSpread = spread;
      if (spread > spikeThreshold) spikeCount++;
    }
  }

  if (tolerance === 0) return maxSpread === 0;
  return sumSpread / sampled <= tolerance && spikeCount / sampled <= 0.005;
}

function computeLumaPlane(data, n) {
  const Y = new Float32Array(n);
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    Y[p] = rgbToY(data[i], data[i + 1], data[i + 2]);
  }
  return Y;
}

function localTexture(Y, w, h, x, y) {
  if (w < 2 || h < 2) return 0;
  const xm = x > 0 ? x - 1 : x;
  const xp = x + 1 < w ? x + 1 : x;
  const ym = y > 0 ? y - 1 : y;
  const yp = y + 1 < h ? y + 1 : y;
  const gx = Math.abs(Y[y * w + xp] - Y[y * w + xm]);
  const gy = Math.abs(Y[yp * w + x] - Y[ym * w + x]);
  return clamp01((gx + gy) / 80);
}

function computePresetChroma(preset, yNorm, yPosNorm, texture) {
  const env = Math.pow(Math.max(0, 4 * yNorm * (1 - yNorm)), 0.7);
  const skyW =
    preset.skyStrength *
    clamp01((0.55 - yPosNorm) * 2.2) *
    clamp01((yNorm - 0.3) * 1.8) *
    (1 - 0.45 * texture);
  const groundW = preset.groundStrength * clamp01((yPosNorm - 0.42) * 2) * env;
  const shadowW = clamp01((0.32 - yNorm) * 3.1);
  const highlightW = clamp01((yNorm - 0.62) * 2.6) * (1 - yNorm) * 2.6;

  const cb =
    preset.midCb * env +
    preset.skyCb * skyW +
    preset.groundCb * groundW +
    preset.shadowCb * shadowW +
    preset.highlightCb * highlightW;
  const cr =
    preset.midCr * env +
    preset.skyCr * skyW +
    preset.groundCr * groundW +
    preset.shadowCr * shadowW +
    preset.highlightCr * highlightW;
  return [cb, cr];
}

function accumulateHints(hints, Y, w, h) {
  const n = w * h;
  const hintCb = new Float32Array(n);
  const hintCr = new Float32Array(n);
  const hintW = new Float32Array(n);
  const defaultRadius = Math.max(8, Math.round(Math.min(w, h) * 0.15));
  const inv2SigmaY2 = 1 / (2 * HINT_LUMA_SIGMA * HINT_LUMA_SIGMA);

  for (const hint of hints) {
    if (
      !hint ||
      !Number.isFinite(hint.x) ||
      !Number.isFinite(hint.y) ||
      !Number.isFinite(hint.r) ||
      !Number.isFinite(hint.g) ||
      !Number.isFinite(hint.b)
    ) {
      throw new TypeError('colorize: each hint must have finite x, y, r, g, b');
    }
    const radius = hint.radius === undefined ? defaultRadius : hint.radius;
    if (!Number.isFinite(radius)) {
      throw new TypeError('colorize: hint radius must be finite');
    }
    if (radius <= 0) continue;

    const [cbH, crH] = rgbToCbCr(
      clamp(hint.r, 0, 255),
      clamp(hint.g, 0, 255),
      clamp(hint.b, 0, 255),
    );
    const cx = clamp(Math.round(hint.x), 0, w - 1);
    const cy = clamp(Math.round(hint.y), 0, h - 1);
    const yCenter = Y[cy * w + cx];

    const outerR = radius * 1.5;
    const outerR2 = outerR * outerR;
    const invOuterR2 = 1 / outerR2;
    const x0 = Math.max(0, Math.floor(hint.x - outerR));
    const x1 = Math.min(w - 1, Math.ceil(hint.x + outerR));
    const y0 = Math.max(0, Math.floor(hint.y - outerR));
    const y1 = Math.min(h - 1, Math.ceil(hint.y + outerR));

    for (let yy = y0; yy <= y1; yy++) {
      const dy = yy - hint.y;
      const dy2 = dy * dy;
      const row = yy * w;
      for (let xx = x0; xx <= x1; xx++) {
        const dx = xx - hint.x;
        const d2 = dx * dx + dy2;
        if (d2 >= outerR2) continue;

        const p = row + xx;
        const t = 1 - d2 * invOuterR2;
        const dl = Y[p] - yCenter;
        const wt = t * t * Math.exp(-(dl * dl) * inv2SigmaY2);
        hintCb[p] += wt * cbH;
        hintCr[p] += wt * crH;
        hintW[p] += wt;
      }
    }
  }

  return { hintCb, hintCr, hintW };
}

// Scale (dR, dG, dB) uniformly so y + d*s stays within [0, 255], preserving luma.
function gamutScale(y, dR, dG, dB) {
  let s = 1;
  if (dR > 0 && y + dR > 255) s = Math.min(s, (255 - y) / dR);
  else if (dR < 0 && y + dR < 0) s = Math.min(s, -y / dR);
  if (dG > 0 && y + dG > 255) s = Math.min(s, (255 - y) / dG);
  else if (dG < 0 && y + dG < 0) s = Math.min(s, -y / dG);
  if (dB > 0 && y + dB > 255) s = Math.min(s, (255 - y) / dB);
  else if (dB < 0 && y + dB < 0) s = Math.min(s, -y / dB);
  return s < 0 ? 0 : s;
}

function attachBackend(result, backend, modelId) {
  Object.defineProperty(result, 'backend', { value: backend, enumerable: true, configurable: true });
  Object.defineProperty(result, 'modelId', { value: modelId, enumerable: true, configurable: true });
  return result;
}

function colorizeGrayscaleSync(imageData, options = {}) {
  const { width: w, height: h, data } = imageData;
  const n = w * h;
  const out = new Uint8ClampedArray(data.subarray(0, n * 4));

  const strength = clamp01(Number.isFinite(options.strength) ? options.strength : 1);
  if (strength === 0) return makeResult(imageData, out);

  const presetName = options.preset ?? 'natural';
  if (!Object.hasOwn(COLORIZE_PRESETS, presetName)) {
    throw new RangeError(`colorize: unknown preset "${String(presetName)}"`);
  }
  const preset = COLORIZE_PRESETS[presetName];

  const Y = computeLumaPlane(data, n);
  const hints = Array.isArray(options.hints) ? options.hints : [];
  const hintField = hints.length > 0 ? accumulateHints(hints, Y, w, h) : null;

  for (let y = 0; y < h; y++) {
    const yPosNorm = h > 1 ? y / (h - 1) : 0.5;
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const p = row + x;
      const luma = Y[p];
      const tex = localTexture(Y, w, h, x, y);
      let [cb, cr] = computePresetChroma(preset, luma / 255, yPosNorm, tex);

      if (hintField && hintField.hintW[p] > 0) {
        const hw = hintField.hintW[p];
        const blend = hw > 1 ? 1 : hw;
        const cbH = hintField.hintCb[p] / hw;
        const crH = hintField.hintCr[p] / hw;
        cb = cb * (1 - blend) + cbH * blend;
        cr = cr * (1 - blend) + crH * blend;
      }

      cb *= strength;
      cr *= strength;

      const dR = 1.402 * cr;
      const dG = -0.344136 * cb - 0.714136 * cr;
      const dB = 1.772 * cb;
      const s = gamutScale(luma, dR, dG, dB);

      const i = p * 4;
      out[i] = luma + dR * s;
      out[i + 1] = luma + dG * s;
      out[i + 2] = luma + dB * s;
      // out[i + 3] already copied from input
    }
  }

  return makeResult(imageData, out);
}

function buildColorizeInputTensor(imageData) {
  const { width: w, height: h, data } = imageData;
  const n = w * h;
  const Y = computeLumaPlane(data, n);
  const input = new Float32Array(n);
  for (let p = 0; p < n; p++) {
    input[p] = Y[p] / 255;
  }
  return { type: 'float32', data: input, dims: [1, 1, h, w], luma: Y };
}

function applyColorizeOnnxOutputs(outputs, imageData, lumaPlane, strength) {
  const tensor = outputs?.output ?? (outputs && typeof outputs === 'object' ? Object.values(outputs)[0] : null);
  const outData = tensor?.data;
  const { width: w, height: h, data } = imageData;
  const n = w * h;
  if (!outData || (outData.length !== 3 * n && outData.length !== 2 * n)) {
    throw new Error('colorize: unexpected ONNX output tensor length');
  }

  const out = new Uint8ClampedArray(data.subarray(0, n * 4));
  if (outData.length === 3 * n) {
    for (let p = 0; p < n; p++) {
      const i = p * 4;
      const nr = clamp(outData[p] * 255, 0, 255);
      const ng = clamp(outData[n + p] * 255, 0, 255);
      const nb = clamp(outData[2 * n + p] * 255, 0, 255);
      out[i] = data[i] + (nr - data[i]) * strength;
      out[i + 1] = data[i + 1] + (ng - data[i + 1]) * strength;
      out[i + 2] = data[i + 2] + (nb - data[i + 2]) * strength;
    }
    return makeResult(imageData, out);
  }

  for (let p = 0; p < n; p++) {
    const luma = lumaPlane[p];
    const cb = outData[p] * 255 * strength;
    const cr = outData[n + p] * 255 * strength;
    const dR = 1.402 * cr;
    const dG = -0.344136 * cb - 0.714136 * cr;
    const dB = 1.772 * cb;
    const s = gamutScale(luma, dR, dG, dB);
    const i = p * 4;
    out[i] = luma + dR * s;
    out[i + 1] = luma + dG * s;
    out[i + 2] = luma + dB * s;
  }
  return makeResult(imageData, out);
}

/**
 * Optional neural ONNX colorization with automatic pure-JS fallback.
 * @param {{ width: number, height: number, data: Uint8ClampedArray }} imageData
 * @param {object} [options]
 * @returns {Promise<{ imageData: ImageData | { width: number, height: number, data: Uint8ClampedArray }, backend: 'onnx' | 'js-fallback', modelId: string }>}
 */
export async function colorizeGrayscaleOnnx(imageData, options = {}) {
  validateImage(imageData);
  const strength = clamp01(Number.isFinite(options.strength) ? options.strength : 1);
  const presetName = options.preset ?? 'natural';
  if (!Object.hasOwn(COLORIZE_PRESETS, presetName)) {
    throw new RangeError(`colorize: unknown preset "${String(presetName)}"`);
  }

  if (strength === 0) {
    const n = imageData.width * imageData.height;
    return {
      imageData: makeResult(imageData, new Uint8ClampedArray(imageData.data.subarray(0, n * 4))),
      backend: 'js-fallback',
      modelId: 'colorize-onnx'
    };
  }

  const run = await runOptionalOnnxModel(
    'colorize-onnx',
    () => buildColorizeInputTensor(imageData),
    () => colorizeGrayscaleSync(imageData, options),
    {
      ...options,
      postprocess: (outputs, input) => applyColorizeOnnxOutputs(outputs, imageData, input.luma, strength)
    }
  );
  return {
    imageData: run.result,
    backend: run.backend,
    modelId: run.modelId
  };
}

/**
 * Colorizes a grayscale (or desaturated) ImageData-like object in pure JS,
 * or via optional ONNX Runtime WASM inference when `{ useOnnx: true, onnxSession }` is passed.
 * Input is never mutated and alpha is preserved unchanged.
 *
 * options:
 *   preset: 'natural' | 'portrait' | 'landscape' | 'vintage' (default 'natural')
 *   strength: 0..1 (default 1; 0 returns an unmodified copy)
 *   hints: Array<{ x, y, r, g, b, radius? }>
 *   useOnnx?: boolean
 *   onnxSession?: object
 */
export function colorizeGrayscale(imageData, options = {}) {
  validateImage(imageData);
  const presetName = options.preset ?? 'natural';
  if (!Object.hasOwn(COLORIZE_PRESETS, presetName)) {
    throw new RangeError(`colorize: unknown preset "${String(presetName)}"`);
  }
  if (shouldUseOnnx(options)) {
    return colorizeGrayscaleOnnx(imageData, options).then((res) =>
      attachBackend(res.imageData, res.backend, res.modelId)
    );
  }
  return colorizeGrayscaleSync(imageData, options);
}
