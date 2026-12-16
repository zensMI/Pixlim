/**
 * Visual quality & image analysis metrics:
 * SSIM, PSNR, Diff Heatmap, RGB/Luminance Histogram, Clipping Detector,
 * Unique Color Count, Shannon Entropy, Upscale & Double-JPEG heuristics,
 * and Web Health / Load-time estimator.
 * 100% local ES Module, zero external dependencies.
 */

function assertSameDimensions(imgA, imgB) {
  if (!imgA || !imgB) {
    throw new TypeError('Both images must be provided');
  }
  if (imgA.width !== imgB.width || imgA.height !== imgB.height) {
    throw new RangeError(
      `Image dimensions must match (${imgA.width}x${imgA.height} vs ${imgB.width}x${imgB.height})`
    );
  }
}

/**
 * Convert RGBA pixel buffer to Rec.709 luminance Float32Array.
 * @param {Uint8ClampedArray | Uint8Array} data
 * @param {number} pixelCount
 * @returns {Float32Array}
 */
function toLuminance(data, pixelCount) {
  const luma = new Float32Array(pixelCount);
  for (let i = 0; i < pixelCount; i++) {
    const idx = i * 4;
    luma[i] = 0.2126 * data[idx] + 0.7152 * data[idx + 1] + 0.0722 * data[idx + 2];
  }
  return luma;
}

/**
 * Compute Structural Similarity Index (SSIM) between two images.
 * Uses sliding box window (default 8x8) over Rec.709 luminance.
 * @param {{ data: Uint8ClampedArray | Uint8Array, width: number, height: number }} imgA
 * @param {{ data: Uint8ClampedArray | Uint8Array, width: number, height: number }} imgB
 * @param {{ windowSize?: number }} [options]
 * @returns {{ ssim: number, meanLumA: number, meanLumB: number }}
 */
export function computeSSIM(imgA, imgB, options = {}) {
  assertSameDimensions(imgA, imgB);
  const { width, height } = imgA;
  const pixelCount = width * height;
  if (pixelCount === 0) {
    return { ssim: 1, meanLumA: 0, meanLumB: 0 };
  }

  const lumaA = toLuminance(imgA.data, pixelCount);
  const lumaB = toLuminance(imgB.data, pixelCount);

  let sumA = 0;
  let sumB = 0;
  for (let i = 0; i < pixelCount; i++) {
    sumA += lumaA[i];
    sumB += lumaB[i];
  }
  const meanLumA = sumA / pixelCount;
  const meanLumB = sumB / pixelCount;

  const C1 = (0.01 * 255) ** 2; // 6.5025
  const C2 = (0.03 * 255) ** 2; // 58.5225
  const win = Math.max(1, Math.min(options.windowSize ?? 8, width, height));
  const step = Math.max(1, Math.floor(win / 2));

  let ssimSum = 0;
  let winCount = 0;

  for (let y = 0; y <= height - win; y += step) {
    for (let x = 0; x <= width - win; x += step) {
      let muA = 0;
      let muB = 0;
      const n = win * win;

      for (let wy = 0; wy < win; wy++) {
        const row = (y + wy) * width + x;
        for (let wx = 0; wx < win; wx++) {
          muA += lumaA[row + wx];
          muB += lumaB[row + wx];
        }
      }
      muA /= n;
      muB /= n;

      let varA = 0;
      let varB = 0;
      let covAB = 0;
      for (let wy = 0; wy < win; wy++) {
        const row = (y + wy) * width + x;
        for (let wx = 0; wx < win; wx++) {
          const da = lumaA[row + wx] - muA;
          const db = lumaB[row + wx] - muB;
          varA += da * da;
          varB += db * db;
          covAB += da * db;
        }
      }
      varA /= n;
      varB /= n;
      covAB /= n;

      const num = (2 * muA * muB + C1) * (2 * covAB + C2);
      const den = (muA * muA + muB * muB + C1) * (varA + varB + C2);
      ssimSum += den === 0 ? 1 : num / den;
      winCount++;
    }
  }

  const ssim = winCount > 0 ? ssimSum / winCount : 1;
  return {
    ssim: Math.max(-1, Math.min(1, Math.round(ssim * 100000) / 100000)),
    meanLumA: Math.round(meanLumA * 100) / 100,
    meanLumB: Math.round(meanLumB * 100) / 100
  };
}

/**
 * Compute Peak Signal-to-Noise Ratio (PSNR) in dB between two images.
 * @param {{ data: Uint8ClampedArray | Uint8Array, width: number, height: number }} imgA
 * @param {{ data: Uint8ClampedArray | Uint8Array, width: number, height: number }} imgB
 * @returns {{ psnr: number, mse: number, rmse: number }}
 */
export function computePSNR(imgA, imgB) {
  assertSameDimensions(imgA, imgB);
  const { width, height } = imgA;
  const pixelCount = width * height;
  if (pixelCount === 0) {
    return { psnr: Infinity, mse: 0, rmse: 0 };
  }

  let sqErr = 0;
  const dA = imgA.data;
  const dB = imgB.data;
  for (let i = 0; i < pixelCount; i++) {
    const idx = i * 4;
    const dr = dA[idx] - dB[idx];
    const dg = dA[idx + 1] - dB[idx + 1];
    const db = dA[idx + 2] - dB[idx + 2];
    sqErr += dr * dr + dg * dg + db * db;
  }

  const mse = sqErr / (pixelCount * 3);
  if (mse === 0) {
    return { psnr: Infinity, mse: 0, rmse: 0 };
  }
  const rmse = Math.sqrt(mse);
  const psnr = 20 * Math.log10(255 / rmse);
  return {
    psnr: Math.round(psnr * 1000) / 1000,
    mse: Math.round(mse * 10000) / 10000,
    rmse: Math.round(rmse * 10000) / 10000
  };
}

/**
 * Map a normalized intensity [0, 1] to an RGB heat color (black -> blue -> cyan -> yellow -> red).
 * @param {number} t
 * @returns {[number, number, number]}
 */
function heatColor(t) {
  if (t <= 0) return [0, 0, 0];
  if (t < 0.25) {
    const k = t / 0.25;
    return [0, 0, Math.round(k * 255)];
  }
  if (t < 0.5) {
    const k = (t - 0.25) / 0.25;
    return [0, Math.round(k * 255), 255];
  }
  if (t < 0.75) {
    const k = (t - 0.5) / 0.25;
    return [Math.round(k * 255), 255, Math.round((1 - k) * 255)];
  }
  const k = (t - 0.75) / 0.25;
  return [255, Math.round((1 - k) * 255), 0];
}

/**
 * Generate a pixel-by-pixel Difference Heatmap or amplified Difference Blend.
 * @param {{ data: Uint8ClampedArray | Uint8Array, width: number, height: number }} imgA
 * @param {{ data: Uint8ClampedArray | Uint8Array, width: number, height: number }} imgB
 * @param {{ amplify?: number, colormap?: 'heat' | 'grayscale' | 'difference', threshold?: number }} [options]
 * @returns {{ width: number, height: number, data: Uint8ClampedArray, maxDiff: number, meanDiff: number, changedPixels: number, changedPercent: number }}
 */
export function computeDiffHeatmap(imgA, imgB, options = {}) {
  assertSameDimensions(imgA, imgB);
  const { width, height } = imgA;
  const pixelCount = width * height;
  const amplify = Math.max(1, options.amplify ?? 1);
  const colormap = options.colormap ?? 'heat';
  const threshold = options.threshold ?? 0;

  const out = new Uint8ClampedArray(pixelCount * 4);
  const dA = imgA.data;
  const dB = imgB.data;

  let maxDiff = 0;
  let sumDiff = 0;
  let changedPixels = 0;
  const columns = Math.min(16, width);
  const rows = Math.min(16, height);
  const sums = new Float64Array(columns * rows);
  const counts = new Uint32Array(columns * rows);

  for (let i = 0; i < pixelCount; i++) {
    const idx = i * 4;
    const dr = Math.abs(dA[idx] - dB[idx]);
    const dg = Math.abs(dA[idx + 1] - dB[idx + 1]);
    const db = Math.abs(dA[idx + 2] - dB[idx + 2]);
    const diff = (dr + dg + db) / 3;

    const tile = Math.floor((i % width) * columns / width) + Math.floor(Math.floor(i / width) * rows / height) * columns;
    sums[tile] += diff;
    counts[tile]++;
    if (diff > maxDiff) maxDiff = diff;
    sumDiff += diff;
    if (diff > threshold) changedPixels++;

    if (colormap === 'difference') {
      out[idx] = Math.min(255, Math.round(dr * amplify));
      out[idx + 1] = Math.min(255, Math.round(dg * amplify));
      out[idx + 2] = Math.min(255, Math.round(db * amplify));
    } else if (colormap === 'grayscale') {
      const v = Math.min(255, Math.round(diff * amplify));
      out[idx] = v;
      out[idx + 1] = v;
      out[idx + 2] = v;
    } else {
      const t = Math.min(1, (diff * amplify) / 255);
      const [hr, hg, hb] = heatColor(t);
      out[idx] = hr;
      out[idx + 1] = hg;
      out[idx + 2] = hb;
    }
    out[idx + 3] = 255;
  }

  let peak = 0;
  for (let i = 1; i < sums.length; i++) {
    if (sums[i] / counts[i] > sums[peak] / counts[peak]) peak = i;
  }
  return {
    width,
    height,
    data: out,
    peakRegion: maxDiff ? {
      x: (peak % columns + .5) / columns,
      y: (Math.floor(peak / columns) + .5) / rows,
      mean: sums[peak] / counts[peak]
    } : null,
    maxDiff: Math.round(maxDiff * 100) / 100,
    meanDiff: pixelCount > 0 ? Math.round((sumDiff / pixelCount) * 100) / 100 : 0,
    changedPixels,
    changedPercent: pixelCount > 0 ? Math.round((changedPixels / pixelCount) * 10000) / 100 : 0
  };
}

/**
 * Compute RGB and Luminance histogram + basic luminance statistics.
 * @param {{ data: Uint8ClampedArray | Uint8Array, width: number, height: number }} img
 * @returns {{ r: Uint32Array, g: Uint32Array, b: Uint32Array, luma: Uint32Array, totalPixels: number, meanLuma: number, medianLuma: number, stdDevLuma: number }}
 */
export function computeHistogram(img) {
  const { data, width, height } = img;
  const totalPixels = width * height;
  const r = new Uint32Array(256);
  const g = new Uint32Array(256);
  const b = new Uint32Array(256);
  const luma = new Uint32Array(256);

  if (totalPixels === 0) {
    return { r, g, b, luma, totalPixels: 0, meanLuma: 0, medianLuma: 0, stdDevLuma: 0 };
  }

  let lumaSum = 0;
  for (let i = 0; i < totalPixels; i++) {
    const idx = i * 4;
    const rv = data[idx];
    const gv = data[idx + 1];
    const bv = data[idx + 2];
    const lv = Math.min(255, Math.max(0, Math.round(0.2126 * rv + 0.7152 * gv + 0.0722 * bv)));
    r[rv]++;
    g[gv]++;
    b[bv]++;
    luma[lv]++;
    lumaSum += lv;
  }

  const meanLuma = lumaSum / totalPixels;

  let cumulative = 0;
  let medianLuma = 0;
  const half = totalPixels / 2;
  let varianceSum = 0;

  for (let bin = 0; bin < 256; bin++) {
    const count = luma[bin];
    if (cumulative < half && cumulative + count >= half) {
      medianLuma = bin;
    }
    cumulative += count;
    const diff = bin - meanLuma;
    varianceSum += count * diff * diff;
  }

  const stdDevLuma = Math.sqrt(varianceSum / totalPixels);

  return {
    r,
    g,
    b,
    luma,
    totalPixels,
    meanLuma: Math.round(meanLuma * 100) / 100,
    medianLuma,
    stdDevLuma: Math.round(stdDevLuma * 100) / 100
  };
}

/**
 * Detect clipped highlights (pure white) and crushed shadows (pure black).
 * @param {{ data: Uint8ClampedArray | Uint8Array, width: number, height: number }} img
 * @param {{ highThreshold?: number, lowThreshold?: number, includeMask?: boolean }} [options]
 * @returns {{ highlightCount: number, shadowCount: number, highlightPercent: number, shadowPercent: number, mask?: Uint8ClampedArray }}
 */
export function detectClipping(img, options = {}) {
  const { data, width, height } = img;
  const totalPixels = width * height;
  const highThreshold = options.highThreshold ?? 255;
  const lowThreshold = options.lowThreshold ?? 0;
  const includeMask = options.includeMask ?? false;

  const mask = includeMask ? new Uint8ClampedArray(totalPixels * 4) : undefined;
  let highlightCount = 0;
  let shadowCount = 0;

  for (let i = 0; i < totalPixels; i++) {
    const idx = i * 4;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];

    const isHighlight = r >= highThreshold && g >= highThreshold && b >= highThreshold;
    const isShadow = r <= lowThreshold && g <= lowThreshold && b <= lowThreshold;

    if (isHighlight) {
      highlightCount++;
      if (mask) {
        mask[idx] = 255;
        mask[idx + 1] = 0;
        mask[idx + 2] = 0;
        mask[idx + 3] = 255;
      }
    } else if (isShadow) {
      shadowCount++;
      if (mask) {
        mask[idx] = 0;
        mask[idx + 1] = 100;
        mask[idx + 2] = 255;
        mask[idx + 3] = 255;
      }
    }
  }

  return {
    highlightCount,
    shadowCount,
    highlightPercent: totalPixels > 0 ? Math.round((highlightCount / totalPixels) * 10000) / 100 : 0,
    shadowPercent: totalPixels > 0 ? Math.round((shadowCount / totalPixels) * 10000) / 100 : 0,
    ...(mask ? { mask } : {})
  };
}

/**
 * Count unique RGB colors in an image (useful to decide PNG-8 vs WebP/AVIF).
 * @param {{ data: Uint8ClampedArray | Uint8Array, width: number, height: number }} img
 * @param {{ maxExact?: number }} [options]
 * @returns {{ uniqueColors: number, isPaletteCandidate: boolean, hasAlpha: boolean }}
 */
export function countUniqueColors(img, options = {}) {
  const { data, width, height } = img;
  const totalPixels = width * height;
  const maxExact = options.maxExact ?? 250000;
  const step = totalPixels > maxExact ? Math.ceil(totalPixels / maxExact) : 1;

  const seen = new Set();
  let hasAlpha = false;

  for (let i = 0; i < totalPixels; i += step) {
    const idx = i * 4;
    const a = data[idx + 3];
    if (a < 255) hasAlpha = true;
    const key = (data[idx] << 16) | (data[idx + 1] << 8) | data[idx + 2];
    seen.add(key);
  }

  return {
    uniqueColors: seen.size,
    isPaletteCandidate: seen.size <= 256,
    hasAlpha
  };
}

/**
 * Compute Shannon entropy (bits/pixel, 0..8) of luminance to estimate compressibility.
 * @param {{ data: Uint8ClampedArray | Uint8Array, width: number, height: number }} img
 * @returns {{ entropy: number, compressibilityScore: number }}
 */
export function computeEntropy(img) {
  const hist = computeHistogram(img);
  const total = hist.totalPixels;
  if (total === 0) return { entropy: 0, compressibilityScore: 100 };

  let entropy = 0;
  for (let i = 0; i < 256; i++) {
    const count = hist.luma[i];
    if (count === 0) continue;
    const p = count / total;
    entropy -= p * Math.log2(p);
  }

  const roundedEntropy = Math.round(entropy * 1000) / 1000;
  const compressibilityScore = Math.max(0, Math.min(100, Math.round((1 - roundedEntropy / 8) * 100)));
  return { entropy: roundedEntropy, compressibilityScore };
}

/**
 * Heuristic detector for upscaled images and double-JPEG / 8x8 blockiness artifacts.
 * @param {{ data: Uint8ClampedArray | Uint8Array, width: number, height: number }} img
 * @param {ArrayBuffer} [buffer] Optional encoded file buffer for JPEG quantization inspection
 * @returns {{
 *   likelyUpscaled: boolean,
 *   upscaleConfidence: number,
 *   likelyDoubleJpeg: boolean,
 *   blockinessScore: number,
 *   reasons: string[]
 * }}
 */
export function detectUpscaleAndDoubleJpeg(img, buffer) {
  const { data, width, height } = img;
  const reasons = [];
  if (width < 16 || height < 16) {
    return {
      likelyUpscaled: false,
      upscaleConfidence: 0,
      likelyDoubleJpeg: false,
      blockinessScore: 0,
      reasons
    };
  }

  const luma = toLuminance(data, width * height);

  // 1. 8x8 block boundary discontinuity vs intra-block difference (Wang-Bovik style)
  let boundaryDiff = 0;
  let boundaryCount = 0;
  let innerDiff = 0;
  let innerCount = 0;

  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 1; x < width; x++) {
      const diff = Math.abs(luma[row + x] - luma[row + x - 1]);
      if (x % 8 === 0) {
        boundaryDiff += diff;
        boundaryCount++;
      } else {
        innerDiff += diff;
        innerCount++;
      }
    }
  }

  for (let y = 1; y < height; y++) {
    const row = y * width;
    const prevRow = (y - 1) * width;
    for (let x = 0; x < width; x++) {
      const diff = Math.abs(luma[row + x] - luma[prevRow + x]);
      if (y % 8 === 0) {
        boundaryDiff += diff;
        boundaryCount++;
      } else {
        innerDiff += diff;
        innerCount++;
      }
    }
  }

  const avgBoundary = boundaryCount > 0 ? boundaryDiff / boundaryCount : 0;
  const avgInner = innerCount > 0 ? innerDiff / innerCount : 0;
  const blockinessRatio = avgInner > 0.2 ? avgBoundary / avgInner : avgBoundary > 1 ? 2 : 1;
  const blockinessScore = Math.max(0, Math.min(100, Math.round((blockinessRatio - 1) * 100)));

  let likelyDoubleJpeg = blockinessRatio > 1.25 && avgBoundary > 1.5;
  if (likelyDoubleJpeg) {
    reasons.push(`8x8 block boundary discontinuity ratio=${blockinessRatio.toFixed(2)}`);
  }

  // Optional JPEG DQT inspection: multiple DQT markers or low-quality tables
  if (buffer && buffer.byteLength >= 4) {
    const view = new DataView(buffer);
    if (view.getUint16(0, false) === 0xffd8) {
      let dqtCount = 0;
      let offset = 2;
      while (offset + 4 <= view.byteLength) {
        const marker = view.getUint16(offset, false);
        offset += 2;
        if (marker === 0xffda) break; // SOS
        if (marker === 0xffdb) dqtCount++;
        if ((marker & 0xff00) !== 0xff00) break;
        const len = view.getUint16(offset, false);
        if (len < 2) break;
        offset += len;
      }
      if (dqtCount > 2) {
        likelyDoubleJpeg = true;
        reasons.push(`Multiple JPEG quantization tables (${dqtCount})`);
      }
    }
  }

  // 2. Upscale heuristic: compare high-frequency 1px Laplacian energy vs 2px-step energy
  let hfEnergy = 0;
  let lfEnergy = 0;
  let samples = 0;

  for (let y = 2; y < height - 2; y += 2) {
    for (let x = 2; x < width - 2; x += 2) {
      const c = luma[y * width + x];
      const lap1 = Math.abs(
        4 * c -
          luma[y * width + (x - 1)] -
          luma[y * width + (x + 1)] -
          luma[(y - 1) * width + x] -
          luma[(y + 1) * width + x]
      );
      const lap2 = Math.abs(
        4 * c -
          luma[y * width + (x - 2)] -
          luma[y * width + (x + 2)] -
          luma[(y - 2) * width + x] -
          luma[(y + 2) * width + x]
      );
      hfEnergy += lap1;
      lfEnergy += lap2;
      samples++;
    }
  }

  const avgHf = samples > 0 ? hfEnergy / samples : 0;
  const avgLf = samples > 0 ? lfEnergy / samples : 0;
  // In bilinear/bicubic upscaled images, 1px Laplacian is much smaller than 2px Laplacian
  // while non-trivial structure exists (avgLf > 2).
  const hfRatio = avgLf > 2 ? avgHf / avgLf : 1;
  const likelyUpscaled = avgLf > 2 && hfRatio < 0.35;
  const upscaleConfidence = likelyUpscaled
    ? Math.min(1, Math.round((0.35 - hfRatio) * 300) / 100)
    : 0;

  if (likelyUpscaled) {
    reasons.push(`Low 1px/2px high-frequency ratio (${hfRatio.toFixed(2)})`);
  }

  return {
    likelyUpscaled,
    upscaleConfidence,
    likelyDoubleJpeg,
    blockinessScore,
    reasons
  };
}

/**
 * Compute Web Health score (0-100) and estimated load times on 3G, 4G, and Fiber.
 * @param {{ bytes: number, width: number, height: number, format?: string }} info
 * @returns {{ score: number, loadTimesMs: { slow3g: number, fast4g: number, fiber: number }, recommendations: string[] }}
 */
export function computeWebHealthScore({ bytes, width, height, format = '' }) {
  const recommendations = [];
  let score = 100;

  const kb = bytes / 1024;
  if (kb > 1000) {
    score -= 40;
    recommendations.push('File size exceeds 1 MB; compress or resize');
  } else if (kb > 300) {
    score -= 20;
    recommendations.push('Consider targeting < 200 KB for faster LCP');
  } else if (kb > 150) {
    score -= 8;
  }

  if (width > 2560 || height > 2560) {
    score -= 15;
    recommendations.push('Dimensions exceed 2560px; downscale for web delivery');
  }

  const fmt = format.toLowerCase();
  if (fmt.includes('bmp') || fmt.includes('tga') || fmt.includes('tiff')) {
    score -= 30;
    recommendations.push('Uncompressed/legacy format; convert to WebP or AVIF');
  } else if (fmt.includes('png') && kb > 150) {
    score -= 10;
    recommendations.push('Large PNG; consider WebP or PNG-8 quantization');
  }

  const bits = bytes * 8;
  // Speeds in bits/ms: Slow 3G = 400 kbps, Fast 4G = 10 Mbps, Fiber = 100 Mbps
  const loadTimesMs = {
    slow3g: Math.round(bits / 400),
    fast4g: Math.round(bits / 10000),
    fiber: Math.round(bits / 100000)
  };

  return {
    score: Math.max(0, Math.min(100, score)),
    loadTimesMs,
    recommendations
  };
}
