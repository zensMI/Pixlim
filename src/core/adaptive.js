import { computePSNR, computeSSIM } from '../analysis/metrics.js';
import { gaussianBlur } from '../pipeline/filters.js';
import { cloneImageData } from '../pipeline/image-data.js';
import { calcSize } from './resizer.js';

// Preserve the focus region and attenuate high frequencies toward its perimeter.
export function preparePixels(img, format, settings) {
  const { roi, smooth } = settings;
  const out = cloneImageData(img);
  const blurred = roi || (smooth && format === 'image/jpeg') ? gaussianBlur(img, { radius: roi ? 3 : 1 }) : null;
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
    const i = (y * img.width + x) * 4;
    if (!img.data[i+3]) {
      out.data.fill(0,i,i+3);
      continue;
    }
    if (!blurred) continue;
    const distance = roi ? Math.hypot((x+.5)/img.width - roi.x, (y+.5)/img.height - roi.y) : 0;
    const weight = roi ? .85 * Math.min(1, Math.max(0,(distance - roi.radius) / .22)) : .35;
    for (let c = i; c < i+3; c++) out.data[c] += (blurred.data[c]-img.data[c])*weight;
  }
  return out;
}

export async function encodeCandidate(canvas, format, quality, settings, nativeEncode) {
  if (settings?.wasm && ['image/webp','image/avif'].includes(format)) {
    const { avif, webp } = await import('../codecs/wasm-codecs.js');
    const pixels = canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height);
    const bytes = await (format === 'image/webp' ? webp : avif).encode(pixels, {
      effort: settings.effort, quality: Math.round(100*quality), lossless: false
    });
    return new Blob([bytes],{ type: format });
  }
  const blob = await nativeEncode(canvas,format,quality);
  if (format === 'image/png' && settings?.compact) {
    const { optimizePNGChunks } = await import('../codecs/png8.js');
    return new Blob([optimizePNGChunks(new Uint8Array(await blob.arrayBuffer()), { keepColorProfile: true })], { type: format });
  }
  return blob;
}

export function prepareCanvas(canvas, format, settings) {
  if (!settings?.roi && !(settings?.smooth && format === 'image/jpeg') && !settings?.clean) return;
  const ctx = canvas.getContext('2d');
  const img = ctx.getImageData(0,0,canvas.width,canvas.height);
  ctx.putImageData(preparePixels(img, format, settings),0,0);
}

export async function searchQuality(evaluate, meets, floor = 0, ceiling = 100) {
  let best = await evaluate(ceiling);
  if (!meets(best)) return { ...best, metricMissed: true };
  let low = floor, high = ceiling;
  while (low < high) {
    const mid = Math.floor((low+high)/2);
    const candidate = await evaluate(mid);
    if (meets(candidate)) {
      if (candidate.blob.size < best.blob.size) best = candidate;
      high = mid;
    } else low = mid+1;
  }
  return best;
}

export async function perceptualEncode(source, mode, options, render, nativeEncode, createCanvas) {
  const { format, adaptive, targetBytes, maxW, maxH } = options;
  const { metric, minimum } = adaptive;
  const target = mode === 'target' ? targetBytes : Infinity;
  if (!(target > 0)) throw new Error('Informe um tamanho alvo maior que zero.');
  const initial = calcSize(source.width,source.height,maxW,maxH);
  let { w,h } = initial;
  let attempts = 0;
  while (true) {
    const canvas = render(w,h);
    const reference = canvas.getContext('2d').getImageData(0,0,w,h);
    prepareCanvas(canvas,format,adaptive);
    const evaluation = createCanvas(w,h);
    const ctx = evaluation.getContext('2d',{ willReadFrequently: true });
    const evaluate = async q => {
      attempts++;
      const quality = q/100;
      const blob = await encodeCandidate(canvas,format,quality,adaptive,nativeEncode);
      const decoded = await createImageBitmap(blob);
      try {
        ctx.clearRect(0,0,w,h);
        ctx.drawImage(decoded,0,0);
        const pixels = ctx.getImageData(0,0,w,h);
        const score = metric === 'ssim' ? computeSSIM(reference,pixels).ssim : computePSNR(reference,pixels).psnr;
        return { blob, quality, score };
      } finally { decoded.close(); }
    };
    const floor = format === 'image/png' ? 100 : mode === 'target' ? Math.round((options.minQuality ?? .25)*100) : 0;
    const best = await searchQuality(evaluate, c => c.score >= minimum, floor);
    if (best.blob.size <= target || options.preserveDimensions || (w === 1 && h === 1)) {
      return { ...best, attempts, metric, minimum, width: w, height: h, resizedDown: w !== initial.w || h !== initial.h };
    }
    const ratio = Math.min(.9, Math.sqrt(target / best.blob.size));
    ({ w,h } = calcSize(source.width,source.height,Math.max(1,Math.floor(w*ratio)),Math.max(1,Math.floor(h*ratio))));
  }
}
