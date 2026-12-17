// Local brush inpainting / object removal (Module 16 #389).
// Boundary-inward peeling initialization followed by iterative harmonic (Laplace) SOR diffusion.
// Pure JS with zero DOM / Canvas / network dependencies: runs in Node, main thread, and Web Workers.

import { runOptionalOnnxModel, shouldUseOnnx } from './onnx-m16.js';

const AXIAL_OFFSETS = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];

const STENCIL_8 = [
  [-1, 0, 4],
  [1, 0, 4],
  [0, -1, 4],
  [0, 1, 4],
  [-1, -1, 1],
  [1, -1, 1],
  [-1, 1, 1],
  [1, 1, 1],
];

const PEEL_8 = [
  [-1, 0, 1],
  [1, 0, 1],
  [0, -1, 1],
  [0, 1, 1],
  [-1, -1, Math.SQRT1_2],
  [1, -1, Math.SQRT1_2],
  [-1, 1, Math.SQRT1_2],
  [1, 1, Math.SQRT1_2],
];

const clamp255 = v => (v < 0 ? 0 : v > 255 ? 255 : v);

function validateImage(img) {
  if (
    !img ||
    !Number.isInteger(img.width) ||
    !Number.isInteger(img.height) ||
    img.width < 1 ||
    img.height < 1 ||
    !img.data
  ) {
    throw new TypeError('inpaint: expected ImageData-like { width, height, data }');
  }
  if (img.data.length < img.width * img.height * 4) {
    throw new TypeError('inpaint: data length does not match width*height*4');
  }
}

function extractBinaryMask(mask, width, height, threshold) {
  const total = width * height;
  if (!mask) {
    throw new TypeError('inpaint: expected binary mask array of length width*height');
  }
  const bin = new Uint8Array(total);
  if (typeof mask.length === 'number') {
    if (mask.length < total) {
      throw new TypeError('inpaint: mask length is smaller than width*height');
    }
    for (let p = 0; p < total; p++) {
      if (mask[p] > threshold) bin[p] = 1;
    }
    return bin;
  }
  if (mask.data && mask.width === width && mask.height === height) {
    if (mask.data.length === total) {
      for (let p = 0; p < total; p++) {
        if (mask.data[p] > threshold) bin[p] = 1;
      }
      return bin;
    }
    if (mask.data.length >= total * 4) {
      for (let p = 0; p < total; p++) {
        if (mask.data[p * 4 + 3] > threshold) bin[p] = 1;
      }
      return bin;
    }
  }
  throw new TypeError('inpaint: invalid mask format');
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

// Peel the masked region from boundary inward so interior pixels begin with a smooth estimate.
function initializeInward(w, h, bin, R, G, B, maskedCount) {
  const total = w * h;
  const known = new Uint8Array(total);
  const queued = new Uint8Array(total);
  const queue = new Int32Array(maskedCount);
  const order = new Int32Array(maskedCount);

  for (let p = 0; p < total; p++) {
    if (bin[p] === 0) known[p] = 1;
  }

  let qHead = 0;
  let qTail = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (bin[p] === 0) continue;
      for (let k = 0; k < AXIAL_OFFSETS.length; k++) {
        const nx = x + AXIAL_OFFSETS[k][0];
        const ny = y + AXIAL_OFFSETS[k][1];
        if (nx >= 0 && nx < w && ny >= 0 && ny < h && known[ny * w + nx] === 1) {
          queued[p] = 1;
          queue[qTail++] = p;
          break;
        }
      }
    }
  }

  let orderLen = 0;
  let layers = 0;
  while (qHead < qTail) {
    const levelEnd = qTail;
    layers++;
    for (let qi = qHead; qi < levelEnd; qi++) {
      const p = queue[qi];
      const x = p % w;
      const y = (p - x) / w;
      let sr = 0, sg = 0, sb = 0, sw = 0;
      for (let k = 0; k < PEEL_8.length; k++) {
        const nx = x + PEEL_8[k][0];
        const ny = y + PEEL_8[k][1];
        if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
        const np = ny * w + nx;
        if (known[np] === 1) {
          const wt = PEEL_8[k][2];
          sr += R[np] * wt;
          sg += G[np] * wt;
          sb += B[np] * wt;
          sw += wt;
        } else if (k < 4 && queued[np] === 0) {
          queued[np] = 1;
          queue[qTail++] = np;
        }
      }
      if (sw > 0) {
        R[p] = sr / sw;
        G[p] = sg / sw;
        B[p] = sb / sw;
      }
      order[orderLen++] = p;
    }
    for (let qi = qHead; qi < levelEnd; qi++) {
      known[queue[qi]] = 1;
    }
    qHead = levelEnd;
  }

  return { order, orderLen, layers };
}

// Harmonic Laplace relaxation using Gauss-Seidel Successive Over-Relaxation (SOR).
function harmonicRelax(w, h, R, G, B, order, orderLen, iterations, omega, tolerance) {
  for (let iter = 0; iter < iterations; iter++) {
    let maxDelta = 0;
    for (let idx = 0; idx < orderLen; idx++) {
      const p = order[idx];
      const x = p % w;
      const y = (p - x) / w;
      let sr = 0, sg = 0, sb = 0, sw = 0;
      for (let k = 0; k < STENCIL_8.length; k++) {
        const nx = x + STENCIL_8[k][0];
        const ny = y + STENCIL_8[k][1];
        if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
        const np = ny * w + nx;
        const wt = STENCIL_8[k][2];
        sr += R[np] * wt;
        sg += G[np] * wt;
        sb += B[np] * wt;
        sw += wt;
      }
      if (sw === 0) continue;
      const invW = 1 / sw;
      const r0 = R[p], g0 = G[p], b0 = B[p];
      const nr = clamp255(r0 + omega * (sr * invW - r0));
      const ng = clamp255(g0 + omega * (sg * invW - g0));
      const nb = clamp255(b0 + omega * (sb * invW - b0));
      R[p] = nr;
      G[p] = ng;
      B[p] = nb;

      const d = Math.max(Math.abs(nr - r0), Math.abs(ng - g0), Math.abs(nb - b0));
      if (d > maxDelta) maxDelta = d;
    }
    if (maxDelta <= tolerance) break;
  }
}

function attachBackend(result, backend, modelId) {
  Object.defineProperty(result, 'backend', { value: backend, enumerable: true, configurable: true });
  Object.defineProperty(result, 'modelId', { value: modelId, enumerable: true, configurable: true });
  return result;
}

function inpaintRegionSync(imageData, bin, maskedCount, options = {}) {
  const w = imageData.width;
  const h = imageData.height;
  const total = w * h;
  const out = new Uint8ClampedArray(imageData.data.subarray(0, total * 4));
  if (maskedCount === 0 || maskedCount === total) {
    return makeResult(imageData, out);
  }

  const R = new Float32Array(total);
  const G = new Float32Array(total);
  const B = new Float32Array(total);
  for (let p = 0, i = 0; p < total; p++, i += 4) {
    if (bin[p] === 0) {
      R[p] = out[i];
      G[p] = out[i + 1];
      B[p] = out[i + 2];
    }
  }

  const { order, orderLen, layers } = initializeInward(w, h, bin, R, G, B, maskedCount);
  const iterations = Number.isFinite(options.iterations)
    ? Math.max(0, Math.round(options.iterations))
    : Math.min(400, Math.max(80, layers * 6));
  const rawOmega = Number.isFinite(options.omega) ? options.omega : 1.6;
  const omega = Math.max(0.1, Math.min(1.9, rawOmega));
  const tolerance = Number.isFinite(options.tolerance) ? Math.max(0, options.tolerance) : 0.02;

  if (iterations > 0 && orderLen > 0) {
    harmonicRelax(w, h, R, G, B, order, orderLen, iterations, omega, tolerance);
  }

  for (let idx = 0; idx < orderLen; idx++) {
    const p = order[idx];
    const i = p * 4;
    out[i] = R[p];
    out[i + 1] = G[p];
    out[i + 2] = B[p];
  }

  return makeResult(imageData, out);
}

function buildInpaintInputTensor(imageData, bin) {
  const { width: w, height: h, data } = imageData;
  const total = w * h;
  const input = new Float32Array(4 * total);
  for (let p = 0, i = 0; p < total; p++, i += 4) {
    const m = bin[p] !== 0 ? 1 : 0;
    if (m === 0) {
      input[p] = data[i] / 255;
      input[total + p] = data[i + 1] / 255;
      input[2 * total + p] = data[i + 2] / 255;
    }
    input[3 * total + p] = m;
  }
  return { type: 'float32', data: input, dims: [1, 4, h, w] };
}

function applyInpaintOnnxOutputs(outputs, imageData, bin) {
  const tensor = outputs?.output ?? (outputs && typeof outputs === 'object' ? Object.values(outputs)[0] : null);
  const outData = tensor?.data;
  const { width: w, height: h, data } = imageData;
  const total = w * h;
  if (!outData || outData.length !== 3 * total) {
    throw new Error('inpaint: unexpected ONNX output tensor length');
  }

  const out = new Uint8ClampedArray(data.subarray(0, total * 4));
  for (let p = 0; p < total; p++) {
    if (bin[p] === 0) continue;
    const i = p * 4;
    out[i] = clamp255(outData[p] * 255);
    out[i + 1] = clamp255(outData[total + p] * 255);
    out[i + 2] = clamp255(outData[2 * total + p] * 255);
  }
  return makeResult(imageData, out);
}

/**
 * Optional neural ONNX inpainting with automatic pure-JS fallback.
 * @param {{ width: number, height: number, data: Uint8ClampedArray }} imageData
 * @param {Uint8Array|Uint8ClampedArray|number[]|{ width: number, height: number, data: Uint8Array|Uint8ClampedArray }} mask
 * @param {object} [options]
 * @returns {Promise<{ imageData: ImageData | { width: number, height: number, data: Uint8ClampedArray }, backend: 'onnx' | 'js-fallback', modelId: string }>}
 */
export async function inpaintRegionOnnx(imageData, mask, options = {}) {
  validateImage(imageData);
  const w = imageData.width;
  const h = imageData.height;
  const total = w * h;
  const threshold = Number.isFinite(options.threshold) ? options.threshold : 0;
  const bin = extractBinaryMask(mask, w, h, threshold);

  let maskedCount = 0;
  for (let p = 0; p < total; p++) {
    if (bin[p] !== 0) maskedCount++;
  }
  if (maskedCount === 0 || maskedCount === total) {
    return {
      imageData: makeResult(imageData, new Uint8ClampedArray(imageData.data.subarray(0, total * 4))),
      backend: 'js-fallback',
      modelId: 'inpaint-onnx'
    };
  }

  const run = await runOptionalOnnxModel(
    'inpaint-onnx',
    () => buildInpaintInputTensor(imageData, bin),
    () => inpaintRegionSync(imageData, bin, maskedCount, options),
    {
      ...options,
      postprocess: (outputs) => applyInpaintOnnxOutputs(outputs, imageData, bin)
    }
  );
  return {
    imageData: run.result,
    backend: run.backend,
    modelId: run.modelId
  };
}

/**
 * Removes/inpaints masked regions in an ImageData-like object via boundary-inward
 * initialization and iterative harmonic diffusion, or via optional ONNX Runtime WASM
 * inference when `{ useOnnx: true, onnxSession }` is passed.
 * Pixels outside the mask remain bit-for-bit identical, alpha is preserved, and
 * neither `imageData` nor `mask` is mutated.
 *
 * @param {{ width: number, height: number, data: Uint8ClampedArray }} imageData
 * @param {Uint8Array|Uint8ClampedArray|number[]|{ width: number, height: number, data: Uint8Array|Uint8ClampedArray }} mask
 * @param {{ iterations?: number, omega?: number, tolerance?: number, threshold?: number, useOnnx?: boolean, onnxSession?: object }} [options]
 */
export function inpaintRegion(imageData, mask, options = {}) {
  validateImage(imageData);
  const w = imageData.width;
  const h = imageData.height;
  const total = w * h;
  const threshold = Number.isFinite(options.threshold) ? options.threshold : 0;
  const bin = extractBinaryMask(mask, w, h, threshold);

  if (shouldUseOnnx(options)) {
    return inpaintRegionOnnx(imageData, mask, options).then((res) =>
      attachBackend(res.imageData, res.backend, res.modelId)
    );
  }

  let maskedCount = 0;
  for (let p = 0; p < total; p++) {
    if (bin[p] !== 0) maskedCount++;
  }
  return inpaintRegionSync(imageData, bin, maskedCount, options);
}
