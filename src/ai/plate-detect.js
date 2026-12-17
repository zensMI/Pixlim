/**
 * Local, zero-dependency license plate detection and privacy redaction (Module 16 #380).
 * Runs purely on RGBA ImageData-like objects { data, width, height } in Node and Web Workers.
 */

import { clamp, cloneImageData, createImageData } from '../pipeline/image-data.js';
import { gaussianBlur, pixelate } from '../pipeline/filters.js';
import { runOptionalOnnxModel, shouldUseOnnx } from './onnx-m16.js';

const DEFAULT_OPTIONS = {
  minWidth: 24,
  minHeight: 8,
  minAspectRatio: 1.6,
  maxAspectRatio: 6.0,
  edgeThreshold: 28,
  minConfidence: 0.4,
  maxPlates: 12,
  padding: 0,
  maxDimension: 1024
};

/**
 * Validate an ImageData-like object { data, width, height }.
 * @param {any} imageData
 */
function assertImageData(imageData) {
  if (
    !imageData ||
    typeof imageData !== 'object' ||
    !imageData.data ||
    typeof imageData.data.length !== 'number' ||
    !Number.isInteger(imageData.width) ||
    !Number.isInteger(imageData.height) ||
    imageData.width <= 0 ||
    imageData.height <= 0 ||
    imageData.data.length < imageData.width * imageData.height * 4
  ) {
    throw new TypeError('Expected an ImageData-like object { data, width, height }.');
  }
}

/**
 * Extract grayscale Rec.709 luminance, optionally downsampling large images.
 * @param {{ data: Uint8ClampedArray | Uint8Array, width: number, height: number }} imageData
 * @param {number} maxDimension
 * @returns {{ luma: Float32Array, width: number, height: number, scale: number }}
 */
function extractLuminance(imageData, maxDimension) {
  const { data, width, height } = imageData;
  const maxSide = Math.max(width, height);
  const scale = maxSide > maxDimension ? maxDimension / maxSide : 1;
  const sw = scale < 1 ? Math.max(1, Math.round(width * scale)) : width;
  const sh = scale < 1 ? Math.max(1, Math.round(height * scale)) : height;
  const luma = new Float32Array(sw * sh);

  if (scale === 1) {
    for (let i = 0, p = 0; i < luma.length; i++, p += 4) {
      luma[i] = 0.2126 * data[p] + 0.7152 * data[p + 1] + 0.0722 * data[p + 2];
    }
    return { luma, width: sw, height: sh, scale };
  }

  const invScale = 1 / scale;
  for (let y = 0; y < sh; y++) {
    const sy = Math.min(height - 1, Math.floor(y * invScale));
    const srcRow = sy * width;
    const dstRow = y * sw;
    for (let x = 0; x < sw; x++) {
      const sx = Math.min(width - 1, Math.floor(x * invScale));
      const p = (srcRow + sx) * 4;
      luma[dstRow + x] = 0.2126 * data[p] + 0.7152 * data[p + 1] + 0.0722 * data[p + 2];
    }
  }
  return { luma, width: sw, height: sh, scale };
}

/**
 * Compute horizontal gradient magnitude (vertical edge response) using Sobel-X.
 * @param {Float32Array} luma
 * @param {number} width
 * @param {number} height
 * @returns {Float32Array}
 */
function computeSobelX(luma, width, height) {
  const gx = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    const ym = y > 0 ? y - 1 : 0;
    const yp = y < height - 1 ? y + 1 : height - 1;
    const rowM = ym * width;
    const rowC = y * width;
    const rowP = yp * width;

    for (let x = 0; x < width; x++) {
      const xm = x > 0 ? x - 1 : 0;
      const xp = x < width - 1 ? x + 1 : width - 1;
      const sx =
        -luma[rowM + xm] + luma[rowM + xp] -
        2 * luma[rowC + xm] + 2 * luma[rowC + xp] -
        luma[rowP + xm] + luma[rowP + xp];
      gx[rowC + x] = Math.abs(sx) * 0.25;
    }
  }
  return gx;
}

/**
 * Separable 1D horizontal morphological dilation or erosion on a binary mask.
 */
function morphHorizontal(src, dst, width, height, radius, erode) {
  const r = Math.max(0, radius);
  if (r === 0) {
    dst.set(src);
    return;
  }
  for (let y = 0; y < height; y++) {
    const row = y * width;
    const initEnd = Math.min(width - 1, r);
    let count = 0;
    for (let k = 0; k <= initEnd; k++) count += src[row + k];

    for (let x = 0; x < width; x++) {
      if (erode) {
        const winStart = Math.max(0, x - r);
        const winEnd = Math.min(width - 1, x + r);
        dst[row + x] = count === (winEnd - winStart + 1) ? 1 : 0;
      } else {
        dst[row + x] = count > 0 ? 1 : 0;
      }
      const left = x - r;
      if (left >= 0) count -= src[row + left];
      const right = x + r + 1;
      if (right < width) count += src[row + right];
    }
  }
}

/**
 * Separable 1D vertical morphological dilation or erosion on a binary mask.
 */
function morphVertical(src, dst, width, height, radius, erode) {
  const r = Math.max(0, radius);
  if (r === 0) {
    dst.set(src);
    return;
  }
  const initEnd = Math.min(height - 1, r);
  for (let x = 0; x < width; x++) {
    let count = 0;
    for (let k = 0; k <= initEnd; k++) count += src[k * width + x];

    for (let y = 0; y < height; y++) {
      if (erode) {
        const winStart = Math.max(0, y - r);
        const winEnd = Math.min(height - 1, y + r);
        dst[y * width + x] = count === (winEnd - winStart + 1) ? 1 : 0;
      } else {
        dst[y * width + x] = count > 0 ? 1 : 0;
      }
      const top = y - r;
      if (top >= 0) count -= src[top * width + x];
      const bottom = y + r + 1;
      if (bottom < height) count += src[bottom * width + x];
    }
  }
}

/**
 * Perform separable rectangular morphological closing (dilate then erode).
 */
function morphClose(edges, width, height, rx, ry, tmpA, tmpB) {
  morphHorizontal(edges, tmpA, width, height, rx, false);
  morphVertical(tmpA, tmpB, width, height, ry, false);
  morphHorizontal(tmpB, tmpA, width, height, rx, true);
  morphVertical(tmpA, tmpB, width, height, ry, true);
  return tmpB;
}

/**
 * Score a candidate bounding box directly against original luminance and edge features.
 */
function scoreCandidate(box, luma, gx, imgWidth, imgHeight, opts) {
  const { x, y, width: bw, height: bh } = box;
  if (bw < opts.minWidth || bh < opts.minHeight) return null;
  if (bw >= imgWidth * 0.96 && bh >= imgHeight * 0.96) return null;

  const aspectRatio = bw / bh;
  if (aspectRatio < opts.minAspectRatio || aspectRatio > opts.maxAspectRatio) return null;

  const x1 = x + bw - 1;
  const y1 = y + bh - 1;
  const bins = 6;
  const binEdges = new Int32Array(bins);
  const binPixels = new Int32Array(bins);

  let minL = Infinity;
  let maxL = -Infinity;
  let edgeCount = 0;

  for (let py = y; py <= y1; py++) {
    const row = py * imgWidth;
    for (let px = x; px <= x1; px++) {
      const idx = row + px;
      const v = luma[idx];
      if (v < minL) minL = v;
      if (v > maxL) maxL = v;

      const bin = Math.min(bins - 1, Math.floor(((px - x) * bins) / bw));
      binPixels[bin]++;
      if (gx[idx] >= opts.edgeThreshold) {
        edgeCount++;
        binEdges[bin]++;
      }
    }
  }

  const contrast = maxL - minL;
  if (contrast < 40) return null;

  const area = bw * bh;
  const edgeDensity = edgeCount / area;
  if (edgeDensity < 0.06) return null;

  let coveredBins = 0;
  for (let b = 0; b < bins; b++) {
    if (binPixels[b] > 0 && binEdges[b] / binPixels[b] >= 0.04) {
      coveredBins++;
    }
  }
  if (coveredBins < 4) return null;

  // Count high-contrast horizontal luminance transitions per row with hysteresis deadband
  const mid = 0.5 * (minL + maxL);
  const deadband = Math.max(8, contrast * 0.12);
  let activeRows = 0;
  let activeTransSum = 0;

  for (let py = y; py <= y1; py++) {
    const row = py * imgWidth;
    let state = 0;
    let transitions = 0;
    for (let px = x; px <= x1; px++) {
      const v = luma[row + px];
      if (v < mid - deadband) {
        if (state === 1) transitions++;
        state = -1;
      } else if (v > mid + deadband) {
        if (state === -1) transitions++;
        state = 1;
      }
    }
    if (transitions >= 6) {
      activeRows++;
      activeTransSum += transitions;
    }
  }

  const activeRowsFraction = activeRows / bh;
  const meanActiveTransitions = activeRows > 0 ? activeTransSum / activeRows : 0;
  if (activeRowsFraction < 0.32 || meanActiveTransitions < 6) return null;

  const edgeScore = clamp(edgeDensity / 0.3, 0, 1);
  const transScore = clamp((meanActiveTransitions - 4) / 12, 0, 1);
  const rowScore = clamp(activeRowsFraction / 0.75, 0, 1);
  const contrastScore = clamp((contrast - 30) / 150, 0, 1);
  const coverageScore = coveredBins / bins;

  let aspectScore = 1;
  if (aspectRatio < 2.0) {
    aspectScore = clamp(0.6 + 0.4 * ((aspectRatio - opts.minAspectRatio) / (2.0 - opts.minAspectRatio || 1)), 0.6, 1);
  } else if (aspectRatio > 5.0) {
    aspectScore = clamp(0.6 + 0.4 * ((opts.maxAspectRatio - aspectRatio) / (opts.maxAspectRatio - 5.0 || 1)), 0.6, 1);
  }

  const rawConfidence =
    (0.25 * edgeScore +
      0.3 * transScore +
      0.2 * rowScore +
      0.15 * contrastScore +
      0.1 * coverageScore) *
    (0.7 + 0.3 * aspectScore);

  const confidence = Math.round(clamp(rawConfidence, 0, 1) * 1000) / 1000;
  if (confidence < opts.minConfidence) return null;

  return { x, y, width: bw, height: bh, confidence, aspectRatio };
}

/**
 * Extract connected components from a binary mask using a reusable BFS queue.
 */
function findComponents(mask, width, height, visited, queue) {
  visited.fill(0);
  const boxes = [];

  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const start = row + x;
      if (mask[start] === 0 || visited[start] !== 0) continue;

      let head = 0;
      let tail = 0;
      queue[tail++] = start;
      visited[start] = 1;

      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      let area = 0;

      while (head < tail) {
        const idx = queue[head++];
        const cx = idx % width;
        const cy = (idx - cx) / width;
        area++;

        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        if (cx > 0) {
          const n = idx - 1;
          if (mask[n] !== 0 && visited[n] === 0) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
        if (cx + 1 < width) {
          const n = idx + 1;
          if (mask[n] !== 0 && visited[n] === 0) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
        if (cy > 0) {
          const n = idx - width;
          if (mask[n] !== 0 && visited[n] === 0) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
        if (cy + 1 < height) {
          const n = idx + width;
          if (mask[n] !== 0 && visited[n] === 0) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
      }

      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      if (area / (bw * bh) >= 0.35) {
        boxes.push({ x: minX, y: minY, width: bw, height: bh });
      }
    }
  }
  return boxes;
}

/**
 * Suppress overlapping candidate boxes via IoU and containment thresholds.
 */
function nonMaxSuppression(candidates, maxPlates) {
  const sorted = [...candidates].sort((a, b) => b.confidence - a.confidence);
  const kept = [];

  for (const cand of sorted) {
    let suppressed = false;
    for (const prev of kept) {
      const ix0 = Math.max(cand.x, prev.x);
      const iy0 = Math.max(cand.y, prev.y);
      const ix1 = Math.min(cand.x + cand.width, prev.x + prev.width);
      const iy1 = Math.min(cand.y + cand.height, prev.y + prev.height);
      const iw = Math.max(0, ix1 - ix0);
      const ih = Math.max(0, iy1 - iy0);
      const inter = iw * ih;
      if (inter > 0) {
        const areaA = cand.width * cand.height;
        const areaB = prev.width * prev.height;
        const iou = inter / (areaA + areaB - inter);
        const containment = inter / Math.min(areaA, areaB);
        if (iou > 0.35 || containment > 0.55) {
          suppressed = true;
          break;
        }
      }
    }
    if (!suppressed) {
      kept.push(cand);
      if (kept.length >= maxPlates) break;
    }
  }
  return kept;
}

/**
 * Normalize a bounding box to integer pixel bounds inside [0, width] x [0, height].
 */
function normalizeRegion(region, maxW, maxH, padding = 0) {
  const pad = Math.max(0, Math.round(padding));
  const x0 = clamp(Math.floor(region.x) - pad, 0, maxW);
  const y0 = clamp(Math.floor(region.y) - pad, 0, maxH);
  const x1 = clamp(Math.ceil(region.x + region.width) + pad, 0, maxW);
  const y1 = clamp(Math.ceil(region.y + region.height) + pad, 0, maxH);
  const width = x1 - x0;
  const height = y1 - y0;
  if (width <= 0 || height <= 0) return null;
  return {
    x: x0,
    y: y0,
    width,
    height,
    confidence: region.confidence ?? 1,
    aspectRatio: Math.round((width / height) * 1000) / 1000
  };
}

function detectLicensePlatesSync(imageData, options = {}) {
  assertImageData(imageData);
  const opts = { ...DEFAULT_OPTIONS, ...options };

  if (imageData.width < opts.minWidth || imageData.height < opts.minHeight) {
    return [];
  }

  const { luma, width, height, scale } = extractLuminance(imageData, opts.maxDimension);
  const scaledOpts = scale < 1
    ? {
        ...opts,
        minWidth: Math.max(12, Math.round(opts.minWidth * scale)),
        minHeight: Math.max(6, Math.round(opts.minHeight * scale))
      }
    : opts;

  if (width < scaledOpts.minWidth || height < scaledOpts.minHeight) {
    return [];
  }

  const gx = computeSobelX(luma, width, height);
  const edges = new Uint8Array(width * height);
  let totalEdges = 0;
  for (let i = 0; i < gx.length; i++) {
    if (gx[i] >= scaledOpts.edgeThreshold) {
      edges[i] = 1;
      totalEdges++;
    }
  }
  if (totalEdges === 0) return [];

  const tmpA = new Uint8Array(width * height);
  const tmpB = new Uint8Array(width * height);
  const visited = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);

  const scales = [[4, 1], [9, 2]];
  if (width >= 240) scales.push([16, 3]);

  const candidates = [];
  for (const [rx, ry] of scales) {
    if (rx * 2 >= width || ry * 2 >= height) continue;
    const closed = morphClose(edges, width, height, rx, ry, tmpA, tmpB);
    const boxes = findComponents(closed, width, height, visited, queue);
    for (const box of boxes) {
      const scored = scoreCandidate(box, luma, gx, width, height, scaledOpts);
      if (scored) candidates.push(scored);
    }
  }

  if (candidates.length === 0) return [];

  const merged = nonMaxSuppression(candidates, opts.maxPlates);
  const invScale = 1 / scale;
  const results = [];
  for (const r of merged) {
    const mapped = scale < 1
      ? {
          x: r.x * invScale,
          y: r.y * invScale,
          width: r.width * invScale,
          height: r.height * invScale,
          confidence: r.confidence
        }
      : r;
    const norm = normalizeRegion(mapped, imageData.width, imageData.height, opts.padding);
    if (norm && norm.width >= opts.minWidth && norm.height >= opts.minHeight) {
      results.push(norm);
    }
  }
  return results;
}

function buildPlateInputTensor(imageData, maxDimension) {
  const { data, width, height } = imageData;
  const maxSide = Math.max(width, height);
  const scale = maxSide > maxDimension ? maxDimension / maxSide : 1;
  const sw = scale < 1 ? Math.max(1, Math.round(width * scale)) : width;
  const sh = scale < 1 ? Math.max(1, Math.round(height * scale)) : height;
  const area = sw * sh;
  const tensor = new Float32Array(3 * area);
  const invScale = 1 / scale;

  for (let y = 0; y < sh; y++) {
    const sy = scale < 1 ? Math.min(height - 1, Math.floor(y * invScale)) : y;
    for (let x = 0; x < sw; x++) {
      const sx = scale < 1 ? Math.min(width - 1, Math.floor(x * invScale)) : x;
      const src = (sy * width + sx) * 4;
      const dst = y * sw + x;
      tensor[dst] = data[src] / 255;
      tensor[area + dst] = data[src + 1] / 255;
      tensor[2 * area + dst] = data[src + 2] / 255;
    }
  }

  return { type: 'float32', data: tensor, dims: [1, 3, sh, sw], scale };
}

function parsePlateOnnxOutputs(outputs, imageData, opts, scale) {
  if (!outputs || typeof outputs !== 'object') {
    throw new Error('Invalid ONNX plate-detect output');
  }

  const candidates = [];
  if (outputs.boxes?.data && outputs.scores?.data) {
    const boxes = outputs.boxes.data;
    const scores = outputs.scores.data;
    const count = Math.min(scores.length, Math.floor(boxes.length / 4));
    for (let i = 0; i < count; i++) {
      const conf = scores[i];
      if (!Number.isFinite(conf) || conf < opts.minConfidence) continue;
      let x = boxes[i * 4];
      let y = boxes[i * 4 + 1];
      let w = boxes[i * 4 + 2];
      let h = boxes[i * 4 + 3];
      const normalized = x >= 0 && y >= 0 && w > 0 && h > 0 && w <= 1 && h <= 1 && x + w <= 1.05 && y + h <= 1.05;
      if (normalized) {
        x = Math.round(x * imageData.width);
        y = Math.round(y * imageData.height);
        w = Math.round(w * imageData.width);
        h = Math.round(h * imageData.height);
      } else if (scale < 1) {
        x /= scale;
        y /= scale;
        w /= scale;
        h /= scale;
      }
      const norm = normalizeRegion({ x, y, width: w, height: h, confidence: Math.round(clamp(conf, 0, 1) * 1000) / 1000 }, imageData.width, imageData.height, opts.padding);
      if (norm && norm.width >= opts.minWidth && norm.height >= opts.minHeight) {
        candidates.push(norm);
      }
    }
    return nonMaxSuppression(candidates, opts.maxPlates);
  }

  const tensor = outputs.output ?? outputs.detections ?? Object.values(outputs)[0];
  if (!tensor || !tensor.data || typeof tensor.data.length !== 'number') {
    throw new Error('Invalid ONNX plate-detect tensor output');
  }
  const data = tensor.data;
  if (data.length % 5 !== 0) {
    throw new Error('Expected ONNX plate-detect output stride of 5 [x, y, w, h, confidence]');
  }

  for (let i = 0; i < data.length; i += 5) {
    let x = data[i];
    let y = data[i + 1];
    let w = data[i + 2];
    let h = data[i + 3];
    const conf = data[i + 4];
    if (!Number.isFinite(conf) || conf < opts.minConfidence) continue;
    const normalized = x >= 0 && y >= 0 && w > 0 && h > 0 && w <= 1 && h <= 1 && x + w <= 1.05 && y + h <= 1.05;
    if (normalized) {
      x = Math.round(x * imageData.width);
      y = Math.round(y * imageData.height);
      w = Math.round(w * imageData.width);
      h = Math.round(h * imageData.height);
    } else if (scale < 1) {
      x /= scale;
      y /= scale;
      w /= scale;
      h /= scale;
    }
    const norm = normalizeRegion(
      { x, y, width: w, height: h, confidence: Math.round(clamp(conf, 0, 1) * 1000) / 1000 },
      imageData.width,
      imageData.height,
      opts.padding
    );
    if (norm && norm.width >= opts.minWidth && norm.height >= opts.minHeight) {
      candidates.push(norm);
    }
  }

  return nonMaxSuppression(candidates, opts.maxPlates);
}

function attachArrayBackend(arr, backend, modelId) {
  Object.defineProperty(arr, 'backend', { value: backend, enumerable: false, configurable: true });
  Object.defineProperty(arr, 'modelId', { value: modelId, enumerable: false, configurable: true });
  return arr;
}

/**
 * Optional neural ONNX license plate detector with automatic pure-JS fallback.
 * @param {{ data: Uint8ClampedArray | Uint8Array, width: number, height: number }} imageData
 * @param {object} [options]
 * @returns {Promise<{ regions: Array<object>, backend: 'onnx' | 'js-fallback', modelId: string }>}
 */
export async function detectLicensePlatesOnnx(imageData, options = {}) {
  assertImageData(imageData);
  const opts = { ...DEFAULT_OPTIONS, ...options };
  if (imageData.width < opts.minWidth || imageData.height < opts.minHeight) {
    return { regions: [], backend: 'js-fallback', modelId: 'plate-detect-onnx' };
  }

  const run = await runOptionalOnnxModel(
    'plate-detect-onnx',
    () => buildPlateInputTensor(imageData, opts.maxDimension),
    () => detectLicensePlatesSync(imageData, opts),
    {
      ...options,
      postprocess: (outputs, input) => parsePlateOnnxOutputs(outputs, imageData, opts, input.scale)
    }
  );
  return {
    regions: run.result,
    backend: run.backend,
    modelId: run.modelId
  };
}

/**
 * Detect candidate license plate regions in an RGBA ImageData-like object.
 * Uses pure JS Sobel-X horizontal edge density, multi-scale morphological closing,
 * and row-wise luminance transition verification with zero external dependencies,
 * or optional ONNX Runtime WASM inference when `{ useOnnx: true, onnxSession }` is passed.
 *
 * @param {{ data: Uint8ClampedArray | Uint8Array, width: number, height: number }} imageData
 * @param {object} [options]
 * @returns {Array<{ x: number, y: number, width: number, height: number, confidence: number, aspectRatio: number }> | Promise<Array<{ x: number, y: number, width: number, height: number, confidence: number, aspectRatio: number }>>}
 */
export function detectLicensePlates(imageData, options = {}) {
  assertImageData(imageData);
  if (shouldUseOnnx(options)) {
    return detectLicensePlatesOnnx(imageData, options).then((res) =>
      attachArrayBackend(res.regions, res.backend, res.modelId)
    );
  }
  return detectLicensePlatesSync(imageData, options);
}

/**
 * Blur a single rectangular region in-place on `out` using a padded Gaussian blur crop
 * so pixels outside the region remain untouched.
 */
function blurRegionInPlace(out, region, radius) {
  const pad = Math.ceil(radius);
  const cx0 = Math.max(0, region.x - pad);
  const cy0 = Math.max(0, region.y - pad);
  const cx1 = Math.min(out.width, region.x + region.width + pad);
  const cy1 = Math.min(out.height, region.y + region.height + pad);
  const cw = cx1 - cx0;
  const ch = cy1 - cy0;

  const crop = createImageData(cw, ch);
  for (let y = 0; y < ch; y++) {
    const srcStart = ((cy0 + y) * out.width + cx0) * 4;
    const dstStart = y * cw * 4;
    crop.data.set(out.data.subarray(srcStart, srcStart + cw * 4), dstStart);
  }

  const blurred = gaussianBlur(crop, { radius });
  const rx1 = region.x + region.width;
  const ry1 = region.y + region.height;

  for (let y = region.y; y < ry1; y++) {
    const srcStart = ((y - cy0) * cw + (region.x - cx0)) * 4;
    const dstStart = (y * out.width + region.x) * 4;
    out.data.set(blurred.data.subarray(srcStart, srcStart + region.width * 4), dstStart);
  }
}

function applyPlateRedaction(imageData, regions, mode, options) {
  let out = cloneImageData(imageData);
  if (regions.length === 0) {
    return { imageData: out, regions: [] };
  }

  if (mode === 'pixelate') {
    const blockSize = Math.max(2, Math.round(options.blockSize ?? options.strength ?? 8));
    for (const region of regions) {
      out = pixelate(out, {
        x: region.x,
        y: region.y,
        width: region.width,
        height: region.height,
        blockSize
      });
    }
  } else {
    const radius = Math.max(1, Number(options.radius ?? options.strength ?? 8));
    for (const region of regions) {
      blurRegionInPlace(out, region, radius);
    }
  }

  return { imageData: out, regions };
}

/**
 * Async ONNX-capable license plate detection and redaction with automatic pure-JS fallback.
 * @param {{ data: Uint8ClampedArray | Uint8Array, width: number, height: number }} imageData
 * @param {object} [options]
 * @returns {Promise<{ imageData: { data: Uint8ClampedArray, width: number, height: number }, regions: Array<object>, backend: 'onnx' | 'js-fallback', modelId: string }>}
 */
export async function blurLicensePlatesOnnx(imageData, options = {}) {
  assertImageData(imageData);
  const mode = options.mode ?? 'pixelate';
  if (mode !== 'pixelate' && mode !== 'blur') {
    throw new RangeError(`Unsupported license plate redaction mode: ${mode}`);
  }

  let regions;
  let backend = 'js-fallback';
  const modelId = 'plate-detect-onnx';
  if (Array.isArray(options.regions)) {
    regions = options.regions
      .map((r) => normalizeRegion(r, imageData.width, imageData.height, 0))
      .filter(Boolean);
  } else {
    const detected = await detectLicensePlatesOnnx(imageData, options);
    regions = detected.regions;
    backend = detected.backend;
  }

  const redacted = applyPlateRedaction(imageData, regions, mode, options);
  return { ...redacted, backend, modelId };
}

/**
 * Detect license plates and redact them via `'pixelate'` or `'blur'` without mutating input.
 *
 * @param {{ data: Uint8ClampedArray | Uint8Array, width: number, height: number }} imageData
 * @param {object} [options]
 * @returns {{ imageData: { data: Uint8ClampedArray, width: number, height: number }, regions: Array<{ x: number, y: number, width: number, height: number, confidence: number, aspectRatio: number }> } | Promise<{ imageData: { data: Uint8ClampedArray, width: number, height: number }, regions: Array<{ x: number, y: number, width: number, height: number, confidence: number, aspectRatio: number }>, backend: 'onnx' | 'js-fallback', modelId: string }>}
 */
export function blurLicensePlates(imageData, options = {}) {
  assertImageData(imageData);
  const mode = options.mode ?? 'pixelate';
  if (mode !== 'pixelate' && mode !== 'blur') {
    throw new RangeError(`Unsupported license plate redaction mode: ${mode}`);
  }

  if (shouldUseOnnx(options) && !Array.isArray(options.regions)) {
    return blurLicensePlatesOnnx(imageData, options);
  }

  const regions = Array.isArray(options.regions)
    ? options.regions
        .map((r) => normalizeRegion(r, imageData.width, imageData.height, 0))
        .filter(Boolean)
    : detectLicensePlatesSync(imageData, options);

  return applyPlateRedaction(imageData, regions, mode, options);
}
