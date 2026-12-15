import { calcSize, DEFAULT_MAX_DIMENSION } from './resizer.js';

/**
 * Create a canvas (OffscreenCanvas when available, otherwise HTMLCanvasElement).
 * @param {number} w
 * @param {number} h
 * @returns {OffscreenCanvas | HTMLCanvasElement}
 */
function createCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') {
    return new OffscreenCanvas(w, h);
  }
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return canvas;
}

/**
 * Export a canvas to Blob uniformly for OffscreenCanvas and HTMLCanvasElement.
 * @param {OffscreenCanvas | HTMLCanvasElement} canvas
 * @param {string} type
 * @param {number} quality
 * @returns {Promise<Blob>}
 */
export async function canvasToBlob(canvas, type, quality) {
  if (typeof canvas.convertToBlob === 'function') {
    return await canvas.convertToBlob({ type, quality });
  }
  return await new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Falha ao gerar Blob da imagem.'))),
      type,
      quality
    );
  });
}

export function renderImage(bitmap, maxW = DEFAULT_MAX_DIMENSION, maxH = DEFAULT_MAX_DIMENSION, backgroundColor) {
  const { w, h } = calcSize(bitmap.width, bitmap.height, maxW, maxH);
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // JPEG does not support transparency: fill solid background before drawing
  if (backgroundColor) {
    ctx.fillStyle = backgroundColor;
    ctx.fillRect(0, 0, w, h);
  }

  ctx.drawImage(bitmap, 0, 0, w, h);

  return canvas;
}

/**
 * Compress and/or resize an ImageBitmap to a Blob.
 * Automatically fills background color when exporting to JPEG (no alpha channel).
 * @param {ImageBitmap} bitmap
 * @param {{ maxW?: number, maxH?: number, format?: string, quality?: number, backgroundColor?: string }} options
 * @returns {Promise<{ blob: Blob, width: number, height: number, quality: number }>}
 */
export async function compressImage(
  bitmap,
  {
    maxW = DEFAULT_MAX_DIMENSION,
    maxH = DEFAULT_MAX_DIMENSION,
    format = 'image/webp',
    quality = 0.8,
    backgroundColor = '#ffffff'
  } = {}
) {
  const canvas = renderImage(bitmap, maxW, maxH, format === 'image/jpeg' ? backgroundColor : null);
  const clampedQ = Math.min(1, Math.max(0, quality));
  const blob = await canvasToBlob(canvas, format, clampedQ);

  return { blob, width: canvas.width, height: canvas.height, quality: clampedQ };
}

/**
 * Binary-search quality (and step-down dimensions if needed) to fit within targetBytes.
 * @param {ImageBitmap} bitmap
 * @param {{ targetBytes: number, format?: string, maxW?: number, maxH?: number, backgroundColor?: string }} options
 * @returns {Promise<{ blob: Blob, width: number, height: number, quality: number, attempts: number, resizedDown: boolean }>}
 */
export async function compressToTarget(
  bitmap,
  {
    targetBytes,
    format = 'image/webp',
    maxW = DEFAULT_MAX_DIMENSION,
    maxH = DEFAULT_MAX_DIMENSION,
    backgroundColor = '#ffffff'
  }
) {
  let currentW = Math.min(bitmap.width, maxW || DEFAULT_MAX_DIMENSION);
  let currentH = Math.min(bitmap.height, maxH || DEFAULT_MAX_DIMENSION);
  let totalAttempts = 0;
  let resizedDown = false;

  // PNG is lossless and ignores quality parameter: resize down until it fits
  if (format === 'image/png') {
    for (let step = 0; step < 8; step++) {
      totalAttempts++;
      const res = await compressImage(bitmap, {
        maxW: currentW,
        maxH: currentH,
        format,
        quality: 1,
        backgroundColor
      });
      if (res.blob.size <= targetBytes || currentW <= 64 || currentH <= 64) {
        return { ...res, attempts: totalAttempts, resizedDown };
      }
      resizedDown = true;
      currentW = Math.max(64, Math.round(currentW * 0.8));
      currentH = Math.max(64, Math.round(currentH * 0.8));
    }
  }

  // Lossy formats (WebP, JPEG, AVIF): binary search quality, then step-down dimensions if needed
  for (let dimStep = 0; dimStep < 6; dimStep++) {
    let low = 0.25;
    let high = 0.95;
    let best = null;

    for (let attempt = 0; attempt < 7; attempt++) {
      totalAttempts++;
      const q = (low + high) / 2;
      const res = await compressImage(bitmap, {
        maxW: currentW,
        maxH: currentH,
        format,
        quality: q,
        backgroundColor
      });

      if (res.blob.size <= targetBytes) {
        best = res;
        low = q; // Fits! Try higher quality
      } else {
        high = q; // Too large, lower quality
      }

      if (high - low < 0.02) break;
    }

    if (best) {
      return { ...best, attempts: totalAttempts, resizedDown };
    }

    // Even at low quality it didn't fit: reduce dimensions by 15% and retry
    if (currentW <= 64 || currentH <= 64) {
      const fallback = await compressImage(bitmap, {
        maxW: currentW,
        maxH: currentH,
        format,
        quality: 0.25,
        backgroundColor
      });
      return { ...fallback, attempts: totalAttempts, resizedDown };
    }

    resizedDown = true;
    currentW = Math.max(64, Math.round(currentW * 0.85));
    currentH = Math.max(64, Math.round(currentH * 0.85));
  }

  const finalRes = await compressImage(bitmap, {
    maxW: currentW,
    maxH: currentH,
    format,
    quality: 0.25,
    backgroundColor
  });
  return { ...finalRes, attempts: totalAttempts, resizedDown };
}
