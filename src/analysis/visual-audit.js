import { createCanvas, renderImage } from '../core/compressor.js';
import { classifySceneHeuristic, suggestAltTextAndFilenameHeuristic } from '../ai/vision.js';
import { extractDominantPalette } from './color.js';
import { computeHistogram, computeSSIM, computePSNR, computeWebHealthScore, detectUpscaleAndDoubleJpeg } from './metrics.js';

// Tile both axes to bound canvas allocation even for very wide panoramas.
export function scanPixels(bitmap) {
  const { width, height } = bitmap;
  const canvas = createCanvas(Math.min(1024, width), Math.min(512, height));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const seen = new Uint8Array(1 << 21);
  let colors = 0;
  const channels = ['r', 'g', 'b', 'luma'];
  const histogram = Object.fromEntries(channels.map((key) => [key, new Uint32Array(256)]));
  for (let y = 0; y < height; y += canvas.height) {
    for (let x = 0; x < width; x += canvas.width) {
      const w = Math.min(canvas.width, width - x);
      const h = Math.min(canvas.height, height - y);
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(bitmap, x, y, w, h, 0, 0, w, h);
      const pixels = ctx.getImageData(0, 0, w, h);
      const counts = computeHistogram(pixels);
      for (const key of channels) {
        for (let i = 0; i < 256; i++) histogram[key][i] += counts[key][i];
      }
      const { data } = pixels;
      for (let i = 0; i < data.length; i += 4) {
        const rgb = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
        const index = rgb >>> 3;
        const bit = 1 << (rgb & 7);
        if (!(seen[index] & bit)) {
          seen[index] |= bit;
          colors++;
        }
      }
    }
  }
  let entropy = 0;
  for (const count of histogram.luma) {
    const p = count / (width * height);
    if (p) entropy -= p * Math.log2(p);
  }
  return { width, height, histogram, colors, entropy };
}

function sample(bitmap, w, h) {
  const canvas = w ? createCanvas(w, h) : renderImage(bitmap, 1536, 1536);
  const ctx = canvas.getContext('2d');
  if (w) ctx.drawImage(bitmap, 0, 0, w, h);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

async function decodeCodes(pixels) {
  const { prepareZXingModule, readBarcodes } = await import('../../public/codecs/zxing/reader.js');
  const wasm = new URL('../../public/codecs/zxing/zxing_reader.wasm', import.meta.url);
  prepareZXingModule({ overrides: { locateFile: () => wasm.href } });
  const results = await readBarcodes(pixels);
  return results.map(({ format, text }) => ({ format, text }));
}

export async function visualAudit({ source, result, file, info }) {
  const jpeg = file.type === 'image/jpeg';
  const header = jpeg ? await file.slice(0, 262144).arrayBuffer() : null;
  const a = await createImageBitmap(source);
  let original, pixels, defects;
  try {
    original = scanPixels(a);
    pixels = sample(a);
    // Inspect native pixels so resampling cannot introduce or hide JPEG block edges.
    const w = Math.min(a.width, 1024);
    const h = Math.min(a.height, 1024);
    const ctx = createCanvas(w, h).getContext('2d');
    ctx.drawImage(a, Math.floor((a.width - w) / 16) * 8, Math.floor((a.height - h) / 16) * 8, w, h, 0, 0, w, h);
    defects = detectUpscaleAndDoubleJpeg(ctx.getImageData(0, 0, w, h), header);
    defects.likelyDoubleJpeg &&= jpeg;
  } finally {
    a.close();
  }
  const b = await createImageBitmap(result);
  try {
    const output = scanPixels(b);
    const comparable = Math.abs((original.width / original.height) / (b.width / b.height) - 1) < .02;
    const comparison = comparable ? sample(b, pixels.width, pixels.height) : null;
    return {
      original, output, defects,
      codes: await decodeCodes(pixels).catch(() => null),
      scene: classifySceneHeuristic(pixels),
      suggestion: suggestAltTextAndFilenameHeuristic(comparison ?? sample(b), {
        outputWidth: info.width, outputHeight: info.height, extension: info.extension, keywords: info.keywords
      }),
      palettes: [5, 6, 7, 8, 9, 10].map((count) => extractDominantPalette(pixels, count)),
      health: computeWebHealthScore(info),
      similarity: comparison ? {
        width: pixels.width, height: pixels.height,
        ssim: computeSSIM(pixels, comparison).ssim,
        psnr: computePSNR(pixels, comparison).psnr
      } : null
    };
  } finally {
    b.close();
  }
}

// Encode a shared opaque frame so JPEG, WebP and AVIF get identical input.
export async function benchmarkFormats(source, matchQuality) {
  const { processImage } = await import('../core/process-image.js');
  const bitmap = await createImageBitmap(source);
  let frame;
  try {
    frame = renderImage(bitmap, 2048, 2048, matchQuality ? '#ffffff' : null);
  } finally {
    bitmap.close();
  }
  const reference = sample(frame);
  const results = [];
  let target;
  for (const type of ['webp', 'avif', 'jpeg']) {
    let best;
    let lo = 1, hi = 100, quality = 82;
    const requestedFormat = 'image/' + type;
    try {
      for (let attempt = 0; attempt < 8; attempt++) {
        const { blob } = await processImage(frame, 'quality', {
          requestedFormat, quality: quality / 100, maxW: frame.width, maxH: frame.height
        });
        if (blob.type !== requestedFormat) break;
        const decoded = await createImageBitmap(blob);
        let ssim;
        try {
          ssim = computeSSIM(reference, sample(decoded, reference.width, reference.height)).ssim;
        } finally {
          decoded.close();
        }
        if (matchQuality && type === 'webp') target = ssim;
        const error = Math.abs(ssim - (target ?? ssim));
        if (!best || error < best.error || (error === best.error && blob.size < best.blob.size)) {
          best = { blob, ssim, quality, error };
        }
        if (target == null || error <= .005) break;
        if (ssim < target) lo = quality + 1;
        else hi = quality - 1;
        if (hi < lo) break;
        quality = Math.floor((lo + hi) / 2);
      }
    } catch {
      // Keep a successful earlier trial when an encoder fails on a later quality.
    }
    results.push({ label: type.toUpperCase(), ...best });
  }
  return { results, target, width: reference.width, height: reference.height };
}
