/**
 * Local Computer Vision & AI tasks:
 * - Scene Classifier (photo / ui / document / logo)
 * - Face & Saliency Smart-Crop Box Detector
 * - Blur / Sharpness Score
 * - Background Removal Adapter
 * - QR Code & 1D Barcode Detector
 * - Alt-Text & SEO Filename Suggester
 *
 * All functions work 100% offline via WebGPU/ONNX adapters when registered
 * in `defaultAIRuntime`, with deterministic pure-JS CV heuristics built in.
 */

import { defaultAIRuntime } from './runtime.js';
import { extractDominantPalette, rgbToHsl } from '../analysis/color.js';

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

/**
 * Compute sharpness / blur score (0-100, higher = sharper).
 * Uses discrete 3x3 Laplacian variance and Sobel edge energy.
 * @param {{ data: Uint8ClampedArray | Uint8Array, width: number, height: number }} img
 * @param {{ blurThreshold?: number }} [options]
 * @returns {{ score: number, isBlurry: boolean, laplacianVariance: number, edgeEnergy: number, qualityLabel: 'sharp' | 'acceptable' | 'blurry' }}
 */
export function computeBlurScore(img, options = {}) {
  const { data, width, height } = img;
  const threshold = options.blurThreshold ?? 25;
  const total = width * height;
  if (!data || width < 3 || height < 3) {
    return {
      score: 0,
      isBlurry: true,
      laplacianVariance: 0,
      edgeEnergy: 0,
      qualityLabel: 'blurry'
    };
  }

  const luma = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    const idx = i * 4;
    luma[i] = 0.2126 * data[idx] + 0.7152 * data[idx + 1] + 0.0722 * data[idx + 2];
  }

  let lapSum = 0;
  let lapSqSum = 0;
  let sobelSum = 0;
  let count = 0;

  for (let y = 1; y < height - 1; y++) {
    const row = y * width;
    for (let x = 1; x < width - 1; x++) {
      const c = luma[row + x];
      const top = luma[row - width + x];
      const bot = luma[row + width + x];
      const left = luma[row + x - 1];
      const right = luma[row + x + 1];

      const lap = top + bot + left + right - 4 * c;
      lapSum += lap;
      lapSqSum += lap * lap;

      const tl = luma[row - width + x - 1];
      const tr = luma[row - width + x + 1];
      const bl = luma[row + width + x - 1];
      const br = luma[row + width + x + 1];

      const gx = -tl + tr - 2 * left + 2 * right - bl + br;
      const gy = -tl - 2 * top - tr + bl + 2 * bot + br;
      sobelSum += Math.sqrt(gx * gx + gy * gy);
      count++;
    }
  }

  const meanLap = lapSum / count;
  const lapVar = Math.max(0, lapSqSum / count - meanLap * meanLap);
  const edgeEnergy = sobelSum / count;

  // Map Laplacian variance (typical blurry < 80, sharp > 600) smoothly into 0..100
  const rawScore = 100 * (1 - Math.exp(-lapVar / 450));
  const score = Math.round(clamp(rawScore, 0, 100) * 10) / 10;
  const isBlurry = score < threshold;
  const qualityLabel = score >= 55 ? 'sharp' : score >= threshold ? 'acceptable' : 'blurry';

  return {
    score,
    isBlurry,
    laplacianVariance: Math.round(lapVar * 100) / 100,
    edgeEnergy: Math.round(edgeEnergy * 100) / 100,
    qualityLabel
  };
}

/**
 * Pure-JS heuristic scene classifier: distinguishes 'photo', 'ui', 'document', and 'logo'.
 * @param {{ data: Uint8ClampedArray | Uint8Array, width: number, height: number }} img
 */
export function classifySceneHeuristic(img) {
  const { data, width, height } = img;
  const total = width * height;
  if (!data || total === 0) {
    return {
      scene: 'photo',
      confidence: 0,
      scores: { photo: 0.25, ui: 0.25, document: 0.25, logo: 0.25 },
      recommendedFormat: 'image/webp',
      provider: 'heuristic'
    };
  }

  const step = Math.max(1, Math.floor(total / 32768));
  const quantizedColors = new Set();
  let transparentCount = 0;
  let whitePaperCount = 0;
  let darkInkCount = 0;
  let saturatedCount = 0;
  let sampleCount = 0;

  for (let i = 0; i < total; i += step) {
    const idx = i * 4;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    const a = data[idx + 3];
    sampleCount++;

    if (a < 200) {
      transparentCount++;
      continue;
    }

    // 5-bit per channel quantized bucket
    quantizedColors.add(((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3));

    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    const sat = maxC === 0 ? 0 : (maxC - minC) / maxC;

    if (sat > 0.22) saturatedCount++;
    if (luma > 215 && sat < 0.12) whitePaperCount++;
    else if (luma < 85 && sat < 0.2) darkInkCount++;
  }

  const alphaRatio = transparentCount / sampleCount;
  const paperRatio = whitePaperCount / sampleCount;
  const inkRatio = darkInkCount / sampleCount;
  const satRatio = saturatedCount / sampleCount;
  const colorDiversity = quantizedColors.size / Math.min(sampleCount, 4096);

  // Measure flat pixel runs vs smooth gradients and axis-aligned vs diagonal edges
  let flatPairs = 0;
  let smoothGradPairs = 0;
  let totalPairs = 0;
  let axisEdges = 0;
  let diagEdges = 0;

  const yStep = Math.max(1, Math.floor(height / 128));
  const xStep = Math.max(1, Math.floor(width / 128));

  for (let y = 1; y < height - 1; y += yStep) {
    for (let x = 1; x < width - 1; x += xStep) {
      const idx = (y * width + x) * 4;
      const rIdx = idx + 4;
      const bIdx = idx + width * 4;
      const dIdx = bIdx + 4;

      const diffH =
        Math.abs(data[idx] - data[rIdx]) +
        Math.abs(data[idx + 1] - data[rIdx + 1]) +
        Math.abs(data[idx + 2] - data[rIdx + 2]);
      const diffV =
        Math.abs(data[idx] - data[bIdx]) +
        Math.abs(data[idx + 1] - data[bIdx + 1]) +
        Math.abs(data[idx + 2] - data[bIdx + 2]);
      const diffD =
        Math.abs(data[idx] - data[dIdx]) +
        Math.abs(data[idx + 1] - data[dIdx + 1]) +
        Math.abs(data[idx + 2] - data[dIdx + 2]);

      totalPairs++;
      if (diffH === 0 && diffV === 0) {
        flatPairs++;
      } else if (diffH > 0 && diffH < 28 && diffV > 0 && diffV < 28) {
        smoothGradPairs++;
      }

      if ((diffH > 45 && diffV < 10) || (diffV > 45 && diffH < 10)) {
        axisEdges++;
      } else if (diffH > 30 && diffV > 30 && diffD > 30) {
        diagEdges++;
      }
    }
  }

  const flatRatio = totalPairs > 0 ? flatPairs / totalPairs : 0;
  const smoothRatio = totalPairs > 0 ? smoothGradPairs / totalPairs : 0;
  const totalEdges = axisEdges + diagEdges;
  const axisEdgeRatio = totalEdges > 0 ? axisEdges / totalEdges : 0.5;

  // Measure outer border color uniformity (logos on solid backgrounds have 1 border color; UIs have navbars/sidebars)
  const borderBuckets = new Map();
  let borderSamples = 0;
  const recordBorder = (x, y) => {
    const idx = (y * width + x) * 4;
    if (data[idx + 3] < 200) return;
    const key = ((data[idx] >> 3) << 10) | ((data[idx + 1] >> 3) << 5) | (data[idx + 2] >> 3);
    borderBuckets.set(key, (borderBuckets.get(key) ?? 0) + 1);
    borderSamples++;
  };
  for (let x = 0; x < width; x += Math.max(1, Math.floor(width / 64))) {
    recordBorder(x, 0);
    if (height > 1) recordBorder(x, height - 1);
  }
  for (let y = 1; y < height - 1; y += Math.max(1, Math.floor(height / 64))) {
    recordBorder(0, y);
    if (width > 1) recordBorder(width - 1, y);
  }
  let maxBorderBucket = 0;
  for (const c of borderBuckets.values()) {
    if (c > maxBorderBucket) maxBorderBucket = c;
  }
  const uniformBorderRatio = borderSamples > 0 ? maxBorderBucket / borderSamples : 1;

  // Compute raw affinity scores for each class
  let logoScore = 0.05;
  if (alphaRatio > 0.12) {
    logoScore += 0.75 + alphaRatio * 0.4;
  } else if (uniformBorderRatio > 0.9 && quantizedColors.size <= 16 && flatRatio > 0.55) {
    logoScore += 0.65;
  }

  let docScore = 0.05;
  if (paperRatio > 0.55 && satRatio < 0.12) {
    docScore += 0.55;
    if (inkRatio >= 0.01 && inkRatio <= 0.4) {
      docScore += 0.45;
      if (paperRatio + inkRatio > 0.95 && satRatio < 0.03) docScore += 0.2;
    }
  }

  let uiScore = 0.05;
  if (flatRatio > 0.45 && alphaRatio <= 0.12) {
    uiScore += 0.35;
    if (axisEdgeRatio > 0.58) uiScore += 0.4;
    if (uniformBorderRatio < 0.88) uiScore += 0.3;
    if (satRatio >= 0.05 && quantizedColors.size >= 3) uiScore += 0.25;
  }

  let photoScore = 0.05;
  photoScore += Math.min(0.6, colorDiversity * 1.4);
  photoScore += smoothRatio * 0.6;
  if (flatRatio < 0.35) photoScore += 0.3;
  if (alphaRatio < 0.01 && quantizedColors.size > 64) photoScore += 0.25;

  const sum = logoScore + docScore + uiScore + photoScore;
  const scores = {
    photo: Math.round((photoScore / sum) * 1000) / 1000,
    ui: Math.round((uiScore / sum) * 1000) / 1000,
    document: Math.round((docScore / sum) * 1000) / 1000,
    logo: Math.round((logoScore / sum) * 1000) / 1000
  };

  /** @type {'photo' | 'ui' | 'document' | 'logo'} */
  let scene = 'photo';
  let best = scores.photo;
  for (const key of /** @type {const} */ (['ui', 'document', 'logo'])) {
    if (scores[key] > best) {
      best = scores[key];
      scene = key;
    }
  }

  const formatMap = {
    photo: 'image/avif',
    ui: 'image/webp',
    document: 'image/webp',
    logo: 'image/png'
  };

  return {
    scene,
    confidence: best,
    scores,
    recommendedFormat: formatMap[scene],
    provider: 'heuristic'
  };
}

/**
 * Classify image scene ('photo' | 'ui' | 'document' | 'logo') using WebGPU/ONNX adapter or local heuristic.
 * @param {{ data: Uint8ClampedArray | Uint8Array, width: number, height: number }} img
 * @param {object} [options]
 */
export async function classifyScene(img, options = {}) {
  return defaultAIRuntime.execute('scene-classify', img, options, classifySceneHeuristic);
}

/**
 * Pure-JS face + saliency smart-crop detector using border-contrast saliency,
 * YCbCr skin-tone cluster boost, and O(W*H) integral-image crop search.
 * @param {{ data: Uint8ClampedArray | Uint8Array, width: number, height: number }} img
 * @param {number} [targetAspect=1] Desired width / height ratio (e.g. 1 for 1:1, 16/9, 4/5)
 * @param {object} [options]
 */
export function detectSmartCropHeuristic(img, targetAspect = 1, options = {}) {
  const { data, width, height } = img;
  if (!data || width <= 0 || height <= 0 || targetAspect <= 0) {
    throw new RangeError('Valid image and positive targetAspect are required');
  }

  // Compute maximum crop dimensions that fit inside (width, height) at targetAspect
  let cropW = width;
  let cropH = Math.round(width / targetAspect);
  if (cropH > height) {
    cropH = height;
    cropW = Math.round(height * targetAspect);
  }
  cropW = clamp(cropW, 1, width);
  cropH = clamp(cropH, 1, height);

  if (options.scale && options.scale > 0 && options.scale < 1) {
    cropW = Math.max(1, Math.round(cropW * options.scale));
    cropH = Math.max(1, Math.round(cropH * options.scale));
  }

  // Estimate average border color as background reference
  let br = 0, bg = 0, bb = 0, bCount = 0;
  for (let x = 0; x < width; x++) {
    const topIdx = x * 4;
    const botIdx = ((height - 1) * width + x) * 4;
    br += data[topIdx] + data[botIdx];
    bg += data[topIdx + 1] + data[botIdx + 1];
    bb += data[topIdx + 2] + data[botIdx + 2];
    bCount += 2;
  }
  for (let y = 1; y < height - 1; y++) {
    const leftIdx = y * width * 4;
    const rightIdx = (y * width + width - 1) * 4;
    br += data[leftIdx] + data[rightIdx];
    bg += data[leftIdx + 1] + data[rightIdx + 1];
    bb += data[leftIdx + 2] + data[rightIdx + 2];
    bCount += 2;
  }
  br /= Math.max(1, bCount);
  bg /= Math.max(1, bCount);
  bb /= Math.max(1, bCount);

  const saliency = new Float32Array(width * height);
  let skinPixels = 0;
  let weightedX = 0;
  let weightedY = 0;
  let totalWeight = 0;

  for (let y = 0; y < height; y++) {
    const ny = (y + 0.5) / height - 0.5;
    for (let x = 0; x < width; x++) {
      const nx = (x + 0.5) / width - 0.5;
      const idx = (y * width + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const a = data[idx + 3] / 255;

      // Color contrast against border background
      const distBg =
        (Math.abs(r - br) + Math.abs(g - bg) + Math.abs(b - bb)) / (3 * 255);

      // Local edge contrast
      let edge = 0;
      if (x + 1 < width && y + 1 < height) {
        const rIdx = idx + 4;
        const dIdx = idx + width * 4;
        edge =
          (Math.abs(r - data[rIdx]) +
            Math.abs(g - data[rIdx + 1]) +
            Math.abs(b - data[rIdx + 2]) +
            Math.abs(r - data[dIdx]) +
            Math.abs(g - data[dIdx + 1]) +
            Math.abs(b - data[dIdx + 2])) /
          (6 * 255);
      }

      // YCbCr skin-tone detection boost (protects faces/heads from cropping)
      const yVal = 0.299 * r + 0.587 * g + 0.114 * b;
      const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
      const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
      const isSkin = yVal > 50 && cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173 && r > g && r > b;
      if (isSkin) skinPixels++;

      // Gentle rule-of-thirds / center bias
      const centerPrior = 1 - 0.25 * (nx * nx + ny * ny);
      const score = (distBg * 0.55 + edge * 0.35 + (isSkin ? 0.55 : 0)) * a * centerPrior;
      saliency[y * width + x] = score;

      weightedX += x * score;
      weightedY += y * score;
      totalWeight += score;
    }
  }

  // Build 2D Integral Image ( (width + 1) x (height + 1) )
  const stride = width + 1;
  const sat = new Float64Array(stride * (height + 1));
  for (let y = 1; y <= height; y++) {
    let rowSum = 0;
    for (let x = 1; x <= width; x++) {
      rowSum += saliency[(y - 1) * width + (x - 1)];
      sat[y * stride + x] = sat[(y - 1) * stride + x] + rowSum;
    }
  }

  const maxX = width - cropW;
  const maxY = height - cropH;
  const stepX = Math.max(1, Math.floor(maxX / 64));
  const stepY = Math.max(1, Math.floor(maxY / 64));

  let bestX = Math.floor(maxX / 2);
  let bestY = Math.floor(maxY / 2);
  const focalPoint =
    totalWeight > 0
      ? {
          x: Math.round(weightedX / totalWeight),
          y: Math.round(weightedY / totalWeight)
        }
      : { x: Math.round(width / 2), y: Math.round(height / 2) };

  let bestScore = -1;
  let bestRawSum = 0;

  const evalBox = (bx, by) => {
    const x2 = bx + cropW;
    const y2 = by + cropH;
    const rawSum =
      sat[y2 * stride + x2] -
      sat[by * stride + x2] -
      sat[y2 * stride + bx] +
      sat[by * stride + bx];
    // Give headroom/centering bonus when box center aligns near the salient focal point
    const cx = bx + cropW * 0.5;
    const cy = by + cropH * 0.5;
    const dx = (cx - focalPoint.x) / Math.max(1, width);
    const dy = (cy - focalPoint.y) / Math.max(1, height);
    const alignBonus = 1 - 0.18 * Math.hypot(dx, dy);
    return { rawSum, weighted: rawSum * alignBonus };
  };

  for (let y = 0; y <= maxY; y += stepY) {
    for (let x = 0; x <= maxX; x += stepX) {
      const { rawSum, weighted } = evalBox(x, y);
      if (weighted > bestScore) {
        bestScore = weighted;
        bestRawSum = rawSum;
        bestX = x;
        bestY = y;
      }
    }
  }
  // Always evaluate exact focal-centered and bottom/right edge candidates
  const idealX = clamp(Math.round(focalPoint.x - cropW / 2), 0, maxX);
  const idealY = clamp(Math.round(focalPoint.y - cropH / 2), 0, maxY);
  for (const [cx, cy] of [
    [idealX, idealY],
    [maxX, bestY],
    [bestX, maxY],
    [maxX, maxY]
  ]) {
    const { rawSum, weighted } = evalBox(cx, cy);
    if (weighted > bestScore) {
      bestScore = weighted;
      bestRawSum = rawSum;
      bestX = cx;
      bestY = cy;
    }
  }

  const faceDetected = skinPixels / (width * height) >= 0.015;
  const saliencyScore =
    cropW * cropH > 0 ? Math.round(clamp(bestRawSum / (cropW * cropH), 0, 1) * 1000) / 1000 : 0;

  return {
    x: bestX,
    y: bestY,
    width: cropW,
    height: cropH,
    focalPoint,
    faceDetected,
    saliencyScore,
    provider: 'heuristic'
  };
}

/**
 * Detect optimal smart-crop bounding box preserving faces and salient objects.
 * @param {{ data: Uint8ClampedArray | Uint8Array, width: number, height: number }} img
 * @param {number} [targetAspect=1]
 * @param {object} [options]
 */
export async function detectSmartCrop(img, targetAspect = 1, options = {}) {
  return defaultAIRuntime.execute(
    'smart-crop',
    img,
    { ...options, targetAspect },
    (input, opts) => detectSmartCropHeuristic(input, opts.targetAspect, opts)
  );
}

/**
 * Pure-JS border-seeded flood + color-distance alpha matting background removal fallback.
 * @param {{ data: Uint8ClampedArray | Uint8Array, width: number, height: number }} img
 * @param {{ tolerance?: number, feather?: number }} [options]
 */
export function removeBackgroundHeuristic(img, options = {}) {
  const { data, width, height } = img;
  const total = width * height;
  const tolerance = options.tolerance ?? 38;
  const feather = Math.max(1, options.feather ?? 18);

  const out = new Uint8ClampedArray(data);
  const mask = new Uint8Array(total);
  if (total === 0) {
    return { width, height, data: out, mask, foregroundRatio: 0, provider: 'heuristic' };
  }

  // Sample border pixels to estimate background color centroid
  let sumR = 0, sumG = 0, sumB = 0, count = 0;
  const addSample = (x, y) => {
    const idx = (y * width + x) * 4;
    sumR += data[idx];
    sumG += data[idx + 1];
    sumB += data[idx + 2];
    count++;
  };
  for (let x = 0; x < width; x++) {
    addSample(x, 0);
    if (height > 1) addSample(x, height - 1);
  }
  for (let y = 1; y < height - 1; y++) {
    addSample(0, y);
    if (width > 1) addSample(width - 1, y);
  }

  const bgR = sumR / Math.max(1, count);
  const bgG = sumG / Math.max(1, count);
  const bgB = sumB / Math.max(1, count);

  const colorDist = (p) => {
    const idx = p * 4;
    const dr = data[idx] - bgR;
    const dg = data[idx + 1] - bgG;
    const db = data[idx + 2] - bgB;
    return Math.sqrt(dr * dr + dg * dg + db * db);
  };

  // Flood-fill background starting from all outer border pixels within tolerance + feather
  const visited = new Uint8Array(total);
  const isBg = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;
  const maxFloodDist = tolerance + feather;

  const tryEnqueue = (p) => {
    if (visited[p]) return;
    visited[p] = 1;
    if (colorDist(p) <= maxFloodDist) {
      isBg[p] = 1;
      queue[tail++] = p;
    }
  };

  for (let x = 0; x < width; x++) {
    tryEnqueue(x);
    if (height > 1) tryEnqueue((height - 1) * width + x);
  }
  for (let y = 1; y < height - 1; y++) {
    tryEnqueue(y * width);
    if (width > 1) tryEnqueue(y * width + width - 1);
  }

  while (head < tail) {
    const p = queue[head++];
    const x = p % width;
    const y = (p - x) / width;
    if (x > 0) tryEnqueue(p - 1);
    if (x + 1 < width) tryEnqueue(p + 1);
    if (y > 0) tryEnqueue(p - width);
    if (y + 1 < height) tryEnqueue(p + width);
  }

  let fgCount = 0;
  for (let p = 0; p < total; p++) {
    const idx = p * 4;
    if (!isBg[p]) {
      mask[p] = out[idx + 3];
      if (mask[p] > 127) fgCount++;
    } else {
      const dist = colorDist(p);
      let alpha = 0;
      if (dist > tolerance) {
        alpha = Math.round(((dist - tolerance) / feather) * out[idx + 3]);
      }
      out[idx + 3] = clamp(alpha, 0, 255);
      mask[p] = out[idx + 3];
      if (mask[p] > 127) fgCount++;
    }
  }

  return {
    width,
    height,
    data: out,
    mask,
    foregroundRatio: Math.round((fgCount / total) * 1000) / 1000,
    provider: 'heuristic'
  };
}

/**
 * Remove image background using registered WebGPU/ONNX model (RMBG/U2Net) or local matting heuristic.
 * @param {{ data: Uint8ClampedArray | Uint8Array, width: number, height: number }} img
 * @param {{ tolerance?: number, feather?: number }} [options]
 */
export async function removeBackground(img, options = {}) {
  return defaultAIRuntime.execute('background-removal', img, options, removeBackgroundHeuristic);
}

/**
 * Check if 5 consecutive run lengths match QR finder pattern 1:1:3:1:1 ratio.
 * @param {number[]} counts
 * @returns {boolean}
 */
function isQrFinderRatio(counts) {
  let total = 0;
  for (let i = 0; i < 5; i++) {
    if (counts[i] === 0) return false;
    total += counts[i];
  }
  if (total < 7) return false;
  const moduleSize = total / 7;
  const maxVar = moduleSize * 0.65;
  return (
    Math.abs(moduleSize - counts[0]) < maxVar &&
    Math.abs(moduleSize - counts[1]) < maxVar &&
    Math.abs(3 * moduleSize - counts[2]) < 3 * maxVar &&
    Math.abs(moduleSize - counts[3]) < maxVar &&
    Math.abs(moduleSize - counts[4]) < maxVar
  );
}

/**
 * Pure-JS QR finder pattern (1:1:3:1:1) & 1D barcode transition detector.
 * @param {{ data: Uint8ClampedArray | Uint8Array, width: number, height: number }} img
 */
export function detectQRAndBarcodeHeuristic(img) {
  const { data, width, height } = img;
  const total = width * height;
  if (!data || width < 14 || height < 14) {
    return { detected: false, codes: [], provider: 'heuristic' };
  }

  // Compute adaptive threshold via mean luminance
  const luma = new Uint8Array(total);
  let sum = 0;
  for (let i = 0; i < total; i++) {
    const idx = i * 4;
    const v = Math.round(0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2]);
    luma[i] = v;
    sum += v;
  }
  const thresh = sum / total;
  const isDark = (x, y) => luma[y * width + x] < thresh;

  // 1. Scan for QR 1:1:3:1:1 finder centers horizontally and verify vertically
  const centers = [];

  const checkVerticalRatio = (cx, cy, maxModule) => {
    const vCounts = [0, 0, 0, 0, 0];
    let y = cy;
    while (y >= 0 && isDark(cx, y)) {
      vCounts[2]++;
      y--;
    }
    if (y < 0) return null;
    while (y >= 0 && !isDark(cx, y) && vCounts[1] <= maxModule * 3) {
      vCounts[1]++;
      y--;
    }
    if (y < 0 || vCounts[1] > maxModule * 3) return null;
    while (y >= 0 && isDark(cx, y) && vCounts[0] <= maxModule * 3) {
      vCounts[0]++;
      y--;
    }

    y = cy + 1;
    while (y < height && isDark(cx, y)) {
      vCounts[2]++;
      y++;
    }
    if (y >= height) return null;
    while (y < height && !isDark(cx, y) && vCounts[3] <= maxModule * 3) {
      vCounts[3]++;
      y++;
    }
    if (y >= height || vCounts[3] > maxModule * 3) return null;
    while (y < height && isDark(cx, y) && vCounts[4] <= maxModule * 3) {
      vCounts[4]++;
      y++;
    }

    if (!isQrFinderRatio(vCounts)) return null;
    const totalV = vCounts[0] + vCounts[1] + vCounts[2] + vCounts[3] + vCounts[4];
    const centerY = y - vCounts[4] - vCounts[3] - vCounts[2] / 2;
    return { centerY, size: totalV };
  };

  for (let y = 0; y < height; y++) {
    const counts = [0, 0, 0, 0, 0];
    let state = 0;
    for (let x = 0; x < width; x++) {
      if (isDark(x, y)) {
        if ((state & 1) === 1) state++;
        counts[state]++;
      } else {
        if ((state & 1) === 1) {
          counts[state]++;
        } else if (state === 4) {
          if (isQrFinderRatio(counts)) {
            const totalH = counts[0] + counts[1] + counts[2] + counts[3] + counts[4];
            const cx = Math.round(x - counts[4] - counts[3] - counts[2] / 2);
            const vCheck = checkVerticalRatio(clamp(cx, 0, width - 1), y, totalH / 5);
            if (vCheck) {
              const modSize = (totalH + vCheck.size) / 14;
              let merged = false;
              for (const c of centers) {
                if (Math.hypot(c.x - cx, c.y - vCheck.centerY) <= modSize * 4) {
                  c.x = (c.x * c.hits + cx) / (c.hits + 1);
                  c.y = (c.y * c.hits + vCheck.centerY) / (c.hits + 1);
                  c.moduleSize = (c.moduleSize * c.hits + modSize) / (c.hits + 1);
                  c.hits++;
                  merged = true;
                  break;
                }
              }
              if (!merged) {
                centers.push({ x: cx, y: vCheck.centerY, moduleSize: modSize, hits: 1 });
              }
            }
          }
          counts[0] = counts[2];
          counts[1] = counts[3];
          counts[2] = counts[4];
          counts[3] = 1;
          counts[4] = 0;
          state = 3;
        } else {
          state++;
          counts[state]++;
        }
      }
    }
  }

  const codes = [];
  if (centers.length >= 3) {
    centers.sort((a, b) => b.hits - a.hits);
    const top3 = centers.slice(0, 3);
    const pad = top3.reduce((s, c) => s + c.moduleSize * 3.5, 0) / 3;
    const minX = clamp(Math.round(Math.min(...top3.map((c) => c.x)) - pad), 0, width - 1);
    const minY = clamp(Math.round(Math.min(...top3.map((c) => c.y)) - pad), 0, height - 1);
    const maxX = clamp(Math.round(Math.max(...top3.map((c) => c.x)) + pad), minX + 1, width);
    const maxY = clamp(Math.round(Math.max(...top3.map((c) => c.y)) + pad), minY + 1, height);

    codes.push({
      format: 'qr_code',
      rawValue: null,
      boundingBox: { x: minX, y: minY, width: maxX - minX, height: maxY - minY },
      confidence: 0.9
    });
  }

  // 2. If no QR code found, scan for 1D Barcode (vertically consistent dense horizontal bar transitions)
  if (codes.length === 0) {
    let matchingRows = 0;
    let firstRow = -1;
    let lastRow = -1;
    let minBarX = width;
    let maxBarX = 0;

    for (let y = 1; y < height - 1; y++) {
      let transitions = 0;
      let verticalConsistency = 0;
      let prev = isDark(0, y);
      let rowStart = -1;
      let rowEnd = -1;

      for (let x = 1; x < width; x++) {
        const cur = isDark(x, y);
        if (cur !== prev) {
          transitions++;
          if (rowStart === -1) rowStart = x;
          rowEnd = x;
          if (isDark(x, y - 1) === cur && isDark(x, y + 1) === cur) {
            verticalConsistency++;
          }
          prev = cur;
        }
      }

      if (transitions >= 18 && verticalConsistency / transitions >= 0.75) {
        matchingRows++;
        if (firstRow === -1) firstRow = y;
        lastRow = y;
        if (rowStart < minBarX) minBarX = rowStart;
        if (rowEnd > maxBarX) maxBarX = rowEnd;
      }
    }

    if (matchingRows >= 6 && maxBarX > minBarX) {
      codes.push({
        format: 'barcode_1d',
        rawValue: null,
        boundingBox: {
          x: Math.max(0, minBarX - 2),
          y: Math.max(0, firstRow - 1),
          width: Math.min(width, maxBarX - minBarX + 4),
          height: Math.min(height, lastRow - firstRow + 3)
        },
        confidence: 0.8
      });
    }
  }

  return {
    detected: codes.length > 0,
    codes,
    provider: 'heuristic'
  };
}

/**
 * Detect QR codes and 1D barcodes using native BarcodeDetector, registered adapter, or local scanner.
 * @param {{ data: Uint8ClampedArray | Uint8Array, width: number, height: number }} img
 * @param {object} [options]
 */
export async function detectQRAndBarcode(img, options = {}) {
  if (
    !options.forceHeuristic &&
    defaultAIRuntime.getProvider('qr-barcode') === 'heuristic' &&
    typeof globalThis.BarcodeDetector === 'function' &&
    typeof ImageData !== 'undefined' &&
    img instanceof ImageData
  ) {
    try {
      const detector = new globalThis.BarcodeDetector();
      const found = await detector.detect(img);
      return {
        detected: found.length > 0,
        codes: found.map((c) => ({
          format: c.format,
          rawValue: c.rawValue ?? null,
          boundingBox: {
            x: Math.round(c.boundingBox.x),
            y: Math.round(c.boundingBox.y),
            width: Math.round(c.boundingBox.width),
            height: Math.round(c.boundingBox.height)
          },
          confidence: 1
        })),
        provider: 'native-browser'
      };
    } catch {
      // Fall through to pure-JS heuristic
    }
  }

  return defaultAIRuntime.execute('qr-barcode', img, options, detectQRAndBarcodeHeuristic);
}

function nameColorFromHsl({ h, s, l }, lang = 'pt-BR') {
  const en = lang.startsWith('en');
  if (l <= 14) return en ? 'black' : 'preto';
  if (l >= 90 && s <= 15) return en ? 'white' : 'branco';
  if (s <= 14) return l < 50 ? (en ? 'dark gray' : 'cinza escuro') : (en ? 'light gray' : 'cinza claro');

  if (h < 15 || h >= 345) return en ? 'red' : 'vermelho';
  if (h < 45) return en ? 'orange' : 'laranja';
  if (h < 70) return en ? 'yellow' : 'amarelo';
  if (h < 165) return en ? 'green' : 'verde';
  if (h < 200) return en ? 'cyan' : 'ciano';
  if (h < 255) return en ? 'blue' : 'azul';
  if (h < 290) return en ? 'purple' : 'roxo';
  return en ? 'pink' : 'rosa';
}

function slugify(text) {
  return String(text)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

function extractMeaningfulBaseName(originalName) {
  if (!originalName) return '';
  const base = originalName.replace(/\.[^.]+$/, '');
  // Strip generic camera/screenshot/UUID prefixes
  if (/^(img|dsc|dcim|pxl|photo|image|screenshot|captura|whatsapp[-_ ]image|untitled)[-_ ]?\d*$/i.test(base)) {
    return '';
  }
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(base) || /^\d{6,}$/.test(base)) {
    return '';
  }
  return base.replace(/[-_]+/g, ' ').trim();
}

/**
 * Pure-JS accessible alt-text and SEO-friendly filename generator.
 * @param {{ data: Uint8ClampedArray | Uint8Array, width: number, height: number }} img
 * @param {{
 *   lang?: 'pt-BR' | 'en',
 *   originalName?: string,
 *   keywords?: string[],
 *   ocrText?: string,
 *   extension?: string
 * }} [context]
 */
export function suggestAltTextAndFilenameHeuristic(img, context = {}) {
  const lang = context.lang ?? 'pt-BR';
  const en = lang.startsWith('en');
  const sceneInfo = classifySceneHeuristic(img);
  const palette = extractDominantPalette(img, 3);
  const primaryHsl = palette[0]?.hsl ?? rgbToHsl(128, 128, 128);
  const dominantColorName = nameColorFromHsl(primaryHsl, lang);

  const ratio = img.width / Math.max(1, img.height);
  const orientation =
    ratio > 1.15
      ? en
        ? 'landscape'
        : 'horizontal'
      : ratio < 0.85
        ? en
          ? 'portrait'
          : 'vertical'
        : en
          ? 'square'
          : 'quadrada';

  const sceneLabels = en
    ? {
        photo: 'Photograph',
        ui: 'Interface screenshot',
        document: 'Scanned document',
        logo: 'Graphic logo'
      }
    : {
        photo: 'Fotografia',
        ui: 'Captura de tela de interface',
        document: 'Documento digitalizado',
        logo: 'Logotipo gráfico'
      };

  const sceneSlugMap = en
    ? { photo: 'photo', ui: 'ui-screenshot', document: 'document', logo: 'logo' }
    : { photo: 'foto', ui: 'captura-interface', document: 'documento', logo: 'logotipo' };

  const cleanBase = extractMeaningfulBaseName(context.originalName);
  const kwList = Array.isArray(context.keywords) ? context.keywords.filter(Boolean) : [];
  const ocrSnippet = context.ocrText
    ? context.ocrText.trim().split(/\s+/).slice(0, 6).join(' ')
    : '';

  const subjectParts = [];
  if (kwList.length > 0) subjectParts.push(kwList.join(', '));
  else if (cleanBase) subjectParts.push(cleanBase);
  if (ocrSnippet) subjectParts.push(`"${ocrSnippet}"`);

  const sceneLabel = sceneLabels[sceneInfo.scene];
  const colorPhrase = en
    ? `with predominant ${dominantColorName} tones`
    : `em tons predominantes de ${dominantColorName}`;

  const altText =
    subjectParts.length > 0
      ? `${sceneLabel} (${orientation}) — ${subjectParts.join(' — ')}, ${colorPhrase}`
      : `${sceneLabel} ${orientation} ${colorPhrase}`;

  const slugTokens = [
    ...(kwList.length > 0 ? kwList : cleanBase ? [cleanBase] : [sceneSlugMap[sceneInfo.scene]]),
    dominantColorName,
    `${context.outputWidth ?? img.width}x${context.outputHeight ?? img.height}`
  ];
  const rawExt = (context.extension ?? sceneInfo.recommendedFormat.split('/')[1] ?? 'webp').replace(
    /^\./,
    ''
  );
  const ext = rawExt === 'jpeg' ? 'jpg' : rawExt;
  const seoFilename = `${slugify(slugTokens.join('-'))}.${ext}`;

  const tags = [
    sceneSlugMap[sceneInfo.scene],
    orientation,
    slugify(dominantColorName),
    ...kwList.map(slugify)
  ].filter(Boolean);

  return {
    altText,
    seoFilename,
    tags: [...new Set(tags)],
    scene: sceneInfo.scene,
    dominantColorName,
    provider: 'heuristic'
  };
}

/**
 * Suggest accessible alt-text and SEO-friendly filename using captioning model or local heuristic.
 * @param {{ data: Uint8ClampedArray | Uint8Array, width: number, height: number }} img
 * @param {object} [context]
 */
export async function suggestAltTextAndFilename(img, context = {}) {
  return defaultAIRuntime.execute('caption', img, context, suggestAltTextAndFilenameHeuristic);
}
