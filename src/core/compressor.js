import { prepareCanvas, encodeCandidate } from './adaptive.js';
import { sharpenCanvas } from '../pipeline/restoration.js';
import { calcSize, DEFAULT_MAX_DIMENSION } from './resizer.js';

/**
 * Create a canvas (OffscreenCanvas when available, otherwise HTMLCanvasElement).
 * @param {number} w
 * @param {number} h
 * @returns {OffscreenCanvas | HTMLCanvasElement}
 */
export function createCanvas(w, h) {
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
  const ctx = canvas.getContext('2d', { colorSpace: 'srgb' });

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
    sharpen, adaptive,
    backgroundColor = '#ffffff'
  } = {}
) {
  const canvas = renderImage(bitmap, maxW, maxH, format === 'image/jpeg' ? backgroundColor : null);
  sharpenCanvas(canvas, sharpen, format);
  prepareCanvas(canvas, format, adaptive);
  const clampedQ = Math.min(1, Math.max(0, quality));
  const blob = await encodeCandidate(canvas, format, clampedQ, adaptive, canvasToBlob);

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
    backgroundColor = '#ffffff',
    minQuality = 0.25,
    maxQuality = 0.95,
    sharpen, adaptive,
    preserveDimensions = false
  }
) {
  if (!Number.isFinite(targetBytes) || targetBytes < 1) {
    throw new Error('Informe um tamanho alvo maior que zero.');
  }

  const initial = calcSize(bitmap.width, bitmap.height, maxW, maxH);
  let { w, h } = initial;
  let attempts = 0;
  const lossless = format === 'image/png';

  while (true) {
    const canvas = renderImage(bitmap, w, h, format === 'image/jpeg' ? backgroundColor : null);
    sharpenCanvas(canvas, sharpen, format);
    prepareCanvas(canvas, format, adaptive);
    const encode = async (quality) => {
      attempts++;
      const blob = await encodeCandidate(canvas, format, quality, adaptive, canvasToBlob);
      return { blob, width: w, height: h, quality };
    };
    const finish = (result) => ({
      ...result, attempts, resizedDown: w !== initial.w || h !== initial.h
    });

    const maximum = await encode(lossless ? 1 : maxQuality);
    if (maximum.blob.size <= targetBytes) return finish(maximum);

    const minimum = lossless || minQuality >= maxQuality ? maximum : await encode(minQuality);
    if (minimum.blob.size <= targetBytes) {
      const closeEnough = result => adaptive?.tolerance > 0 && result.blob.size >= targetBytes * (1 - adaptive.tolerance);
      if (closeEnough(minimum)) return finish(minimum);
      let best = minimum;
      let low = minQuality;
      let high = maxQuality;
      for (let step = 0; step < 5 && high - low > 0.02; step++) {
        const quality = (high + low) / 2;
        const candidate = await encode(quality);
        if (candidate.blob.size <= targetBytes) {
          if (closeEnough(candidate)) return finish(candidate);
          best = candidate;
          low = quality;
        } else {
          high = quality;
        }
      }
      return finish(best);
    }

    if (preserveDimensions || (w === 1 && h === 1)) return finish(minimum);
    const scale = Math.min(0.9, Math.sqrt(targetBytes / minimum.blob.size));
    ({ w, h } = calcSize(
      bitmap.width, bitmap.height,
      Math.max(1, Math.floor(w * scale)),
      Math.max(1, Math.floor(h * scale))
    ));
  }
}
