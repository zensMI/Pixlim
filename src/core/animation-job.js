import { restoreCanvas, sharpenCanvas } from '../pipeline/restoration.js';
import { canvasToBlob, createCanvas, renderImage } from './compressor.js';
import { readAnimation } from './animation-input.js';
import { createZipBlob } from './zip.js';
import { encodeAnimatedGIF, encodeAnimatedWebPContainer, encodeAPNG } from '../codecs/animation.js';
import { encodePNG32 } from '../codecs/png8.js';

export async function processAnimation(bitmap, mode, options, edit) {
  const { requestedFormat, animationFile, originalType, capturedFrames, poster } = options;
  const extract = requestedFormat === 'animation-frames';
  if (extract && !animationFile && !capturedFrames) throw new Error('Selecione uma animação GIF, APNG ou WebP.');
  if (mode === 'target' && !extract && (!Number.isFinite(options.targetBytes) || options.targetBytes < 1)) {
    throw new Error('Informe um tamanho alvo maior que zero.');
  }
  const { frames, plays } = capturedFrames ?? (animationFile
    ? await readAnimation(animationFile, originalType)
    : { frames: [readCanvas(renderImage(bitmap, options.maxW, options.maxH))], plays: 1 });
  const frameCount = frames.length;

  if (extract) {
    if (frameCount < 2) throw new Error('A imagem selecionada tem apenas um quadro.');
    const entries = [];
    for (const [index, frame] of frames.entries()) {
      if (options.journalism) {
        const { runPipeline } = await import('../pipeline/pipeline.js');
        const noisy = runPipeline(frame, [{ op: 'privacyNoise' }]);
        frame.data = noisy.data;
      }
      if (options.stamps?.length || options.cutout || options.restore || options.sharpen) {
        const { drawStamps } = await import('../pipeline/stamps.js');
        const canvas = createCanvas(frame.width, frame.height);
        const ctx = canvas.getContext('2d');
        ctx.putImageData(new ImageData(frame.data, frame.width, frame.height), 0, 0);
        const target = options.cutout ? await (await import('../pipeline/cutout.js')).applyCutout(canvas, options.cutout) : canvas;
        await restoreCanvas(target, options.restore);
        sharpenCanvas(target, options.sharpen, 'png');
        await drawStamps(target, options.stamps);
        frame.width = target.width;
        frame.height = target.height;
        frame.data = target.getContext('2d').getImageData(0, 0, target.width, target.height).data;
      }
      entries.push({ name: `quadro-${String(index + 1).padStart(3, '0')}.png`, data: await encodePNG32(frame) });
    }
    const blob = await createZipBlob(entries);
    const { width, height } = frames[0];
    return { blob, previewBlob: poster ?? animationFile, width, height, frameCount, size: blob.size, format: 'application/zip' };
  }

  let edited = [];
  for (const frame of frames) {
    const canvas = createCanvas(frame.width, frame.height);
    canvas.getContext('2d').putImageData(new ImageData(frame.data, frame.width, frame.height), 0, 0);
    const output = options.restore || options.cutout || options.rotation || options.steps?.length || options.stamps?.length
      ? await edit(canvas, options)
      : renderImage(canvas, options.maxW, options.maxH);
    if (options.sharpen) sharpenCanvas(output, {
      ...options.sharpen, sourceWidth: frame.width, sourceHeight: frame.height
    }, requestedFormat);
    edited.push(readCanvas(output, frame.delayMs));
  }

  let quality = options.quality ?? 0.82;
  let attempts = 0;
  while (true) {
    attempts++;
    const { width, height } = edited[0];
    const result = await encodeFrames(edited, requestedFormat, plays, quality);
    if (mode !== 'target' || result.blob.size <= options.targetBytes || (width === 1 && height === 1)) {
      return {
        ...result, width, height, frameCount, attempts, size: result.blob.size,
        resizedDown: width !== frames[0].width || height !== frames[0].height
      };
    }

    if (requestedFormat === 'webp-animation' && quality > (options.minQuality ?? 0.25)) {
      quality = Math.max(options.minQuality ?? 0.25, quality - 0.15);
      continue;
    }

    const scale = Math.min(0.8, Math.sqrt(options.targetBytes / result.blob.size));
    const maxW = Math.max(1, Math.floor(width * scale));
    const maxH = Math.max(1, Math.floor(height * scale));
    edited = edited.map((frame) => {
      const canvas = createCanvas(frame.width, frame.height);
      canvas.getContext('2d').putImageData(new ImageData(frame.data, frame.width, frame.height), 0, 0);
      return readCanvas(renderImage(canvas, maxW, maxH), frame.delayMs);
    });
  }
}

function readCanvas(canvas, delayMs = 100) {
  const { width, height } = canvas;
  const { data } = canvas.getContext('2d').getImageData(0, 0, width, height);
  return { width, height, data, delayMs };
}

async function encodeFrames(frames, format, plays, quality) {
  if (format === 'gif') {
    const loop = plays === 0 ? 0 : plays === 1 ? null : Math.min(65535, plays - 1);
    const bytes = encodeAnimatedGIF(frames, { loop, maxColors: Math.max(2, Math.round(256 * quality)) });
    return { blob: new Blob([bytes], { type: 'image/gif' }), format: 'image/gif' };
  }

  if (format === 'apng') {
    return {
      blob: new Blob([await encodeAPNG(frames, { plays })], { type: 'image/png' }),
      codecId: 'apng', format: 'image/apng'
    };
  }

  const canvas = createCanvas(frames[0].width, frames[0].height);
  const context = canvas.getContext('2d');
  const webpFrames = [];
  for (const { data, width, height, delayMs } of frames) {
    context.putImageData(new ImageData(data, width, height), 0, 0);
    const blob = await canvasToBlob(canvas, 'image/webp', quality);
    if (blob.type !== 'image/webp') throw new Error('Este navegador não oferece codificação WebP.');
    webpFrames.push({
      webpBytes: new Uint8Array(await blob.arrayBuffer()), width, height,
      delayMs: Math.min(0xffffff, Math.max(0, Math.round(delayMs))), blend: false
    });
  }
  const bytes = encodeAnimatedWebPContainer(webpFrames, { loopCount: Math.min(65535, plays) });
  return { blob: new Blob([bytes], { type: 'image/webp' }), format: 'image/webp' };
}
