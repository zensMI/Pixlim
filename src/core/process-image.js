import { perceptualEncode, prepareCanvas } from './adaptive.js';
import { applyLayout } from '../pipeline/layout.js';
import { restoreCanvas, sharpenCanvas } from '../pipeline/restoration.js';
import { drawStamps } from '../pipeline/stamps.js';
import { createCanvas, canvasToBlob, compressImage, compressToTarget, renderImage } from './compressor.js';
import { detectAvifSupport, resolveOutputFormat } from './converter.js';
import { calcSize, DEFAULT_MAX_DIMENSION } from './resizer.js';
import { ANIMATION_OUTPUTS, EXTENDED_CODEC_FORMATS, LOCAL_RASTER_FORMATS } from '../codecs/formats.js';

export const ADDITIONAL_OUTPUTS = EXTENDED_CODEC_FORMATS.filter(
  ({ wasm, id, decodeOnly }) => !decodeOnly && (!wasm || ['tiff', 'mozjpeg', 'jxl', 'avif-wasm', 'avif-lossless', 'webp-lossless'].includes(id)) && id !== 'png32'
);

export async function processImage(bitmap, mode, options) {
  if (options.layout) {
    const { dpi } = options.layout;
    const output = await encodeImage(bitmap, mode, { ...options, maxW: 16384, maxH: 16384 });
    if (!dpi || !['image/png', 'image/jpeg'].includes(output.blob.type)) return output;
    const { setPrintDensity } = await import('./preset-image.js');
    const blob = await setPrintDensity(output.blob, dpi);
    return { ...output, blob, size: blob.size, dpi, targetMissed: output.targetMissed || (mode === 'target' && blob.size > options.targetBytes) };
  }
  return encodeImage(bitmap, mode, options);
}

async function encodeImage(bitmap, mode, options) {
  if (options.sharpen && !options.sharpen.sourceWidth && bitmap) {
    options = { ...options, sharpen: { ...options.sharpen, sourceWidth: bitmap.width, sourceHeight: bitmap.height } };
  }
  if (options.preset) return processPreset(bitmap, options);

  if (ANIMATION_OUTPUTS.has(options.requestedFormat)) {
    const { processAnimation } = await import('./animation-job.js');
    return processAnimation(bitmap, mode, options, editSource);
  }
  const source = options.layout || options.restore || options.cutout || options.rotation || options.steps?.length || options.stamps?.length ? await editSource(bitmap, options) : bitmap;
  const originalCodec = options.requestedFormat === 'original'
    ? LOCAL_RASTER_FORMATS.find(({ mimeType, decodeOnly }) => mimeType === options.originalType && !decodeOnly)
    : undefined;
  const codec = originalCodec || ADDITIONAL_OUTPUTS.find(({ id }) => id === options.requestedFormat);
  if (codec) return encodeAdditionalFormat(source, mode, options, codec);

  const avifSupported = await detectAvifSupport();
  let requestedFormat = options.requestedFormat;
  if (requestedFormat === 'smart') {
    const { classifySceneHeuristic } = await import('../ai/vision.js');
    const sample = renderImage(source, 256, 256);
    const pixels = sample.getContext('2d').getImageData(0, 0, sample.width, sample.height);
    const { hasRealTransparency } = await import('../codecs/registry.js');
    const scene = classifySceneHeuristic(pixels);
    const strip = createCanvas(source.width, Math.min(256,source.height));
    const ctx = strip.getContext('2d', { willReadFrequently: true });
    let alpha = false;
    ctx.globalCompositeOperation = 'copy';
    for (let y = 0; y < source.height && !alpha; y += strip.height) {
      const rows = Math.min(strip.height,source.height-y);
      ctx.drawImage(source,0,y,source.width,rows,0,0,source.width,rows);
      alpha = hasRealTransparency(ctx.getImageData(0,0,source.width,rows));
    }
    if (alpha) requestedFormat = scene.scene === 'logo' ? 'image/png' : 'image/webp';
    else if (scene.scene === 'photo') requestedFormat = avifSupported ? 'image/avif'
      : options.originalType === 'image/jpeg' ? 'image/jpeg' : 'image/webp';
    else requestedFormat = 'image/webp';
  }
  const needsAvif = !avifSupported && (requestedFormat === 'image/avif' ||
    (requestedFormat === 'original' && options.originalType === 'image/avif'));
  const wasmAvif = needsAvif && (options.adaptive?.metric || options.adaptive?.wasm);
  if (needsAvif && !wasmAvif) {
    const avif = ADDITIONAL_OUTPUTS.find(({ id }) => id === 'avif-wasm');
    try {
      return await encodeAdditionalFormat(source, mode, options, avif);
    } catch (error) {
      if (error.code !== 'WASM_ADAPTER_NOT_LOADED') throw error;
    }
  }
  const { format, fallbackUsed } = resolveOutputFormat(requestedFormat, options.originalType, avifSupported || !!wasmAvif);
  const settings = { ...options, format };
  if (wasmAvif) settings.adaptive = { ...settings.adaptive, wasm: true };
  const result = settings.adaptive?.metric
    ? await perceptualEncode(source, mode, settings, (w,h) => {
      const canvas = renderImage(source,w,h,format === 'image/jpeg' ? options.backgroundColor || '#ffffff' : null);
      sharpenCanvas(canvas,options.sharpen,format);
      return canvas;
    }, canvasToBlob, createCanvas)
    : mode === 'target'
    ? await compressToTarget(source, settings)
    : await compressImage(source, settings);

  return {
    ...result,
    size: result.blob.size,
    format: result.blob.type,
    fallbackUsed,
    attempts: result.attempts || 1,
    resizedDown: Boolean(result.resizedDown)
  };
}

async function measureSharpness(bitmap) {
  if (Math.min(bitmap.width, bitmap.height) < 3) return null;
  const { computeBlurScore } = await import('../ai/vision.js');
  const sample = renderImage(bitmap, 768, 768);
  if (Math.min(sample.width, sample.height) < 3) return null;
  return computeBlurScore(sample.getContext('2d').getImageData(0, 0, sample.width, sample.height));
}

export async function processWithThumbnail(bitmap, mode, options) {
  const sharpness = options.thumbnail ? await measureSharpness(bitmap).catch(() => null) : null;
  const result = await processImage(bitmap, mode, options);
  if (sharpness) result.sharpness = sharpness;
  if (!options.thumbnail) return result;
  try {
    const { w, h } = calcSize(result.width, result.height, 176, 176);
    const thumbnail = await createImageBitmap(result.previewBlob ?? result.blob, { resizeWidth: w, resizeHeight: h });
    try {
      return { ...result, thumbnail: await canvasToBlob(renderImage(thumbnail, w, h), 'image/webp', 0.72) };
    } finally {
      thumbnail.close();
    }
  } catch {
    return result;
  }
}

async function processPreset(bitmap, options) {
  const { exportPresetPack, fitPresetImage, setPrintDensity } = await import('./preset-image.js');
  const { preset, rotation, steps } = options;
  const source = options.layout || options.restore || options.cutout || rotation || steps?.length ? await editSource(bitmap, { ...options, stamps: [] }) : bitmap;
  if (preset.pack) return exportPresetPack(source, preset, options.stamps, options.sharpen);
  const fitted = await drawStamps(fitPresetImage(source, preset), options.stamps);
  const result = await processImage(fitted, preset.maxBytes ? 'target' : 'quality', {
    requestedFormat: preset.outputOverride ?? (preset.progressive ? 'mozjpeg' : preset.format === 'pdf' ? 'pdf' : `image/${preset.format}`),
    originalType: options.originalType,
    sharpen: options.sharpen,
    maxW: fitted.width,
    maxH: fitted.height,
    quality: preset.quality,
    maxQuality: preset.quality,
    targetBytes: preset.maxBytes,
    preserveDimensions: preset.fit !== 'max',
    minQuality: 0.05,
    backgroundColor: preset.background === 'transparent' ? undefined : preset.background ?? undefined
  });
  const blob = await setPrintDensity(result.blob, preset.dpi);
  return { ...result, blob, size: blob.size, dpi: preset.dpi };
}

async function editSource(bitmap, { rotation = 0, steps = [], maxW, maxH, stamps, cutout, restore, layout }) {
  const { runPipeline } = await import('../pipeline/pipeline.js');
  const swapsAxes = rotation % 180 !== 0;
  // Source-coordinate framing precedes all output limits and rotations.
  let source;
  const operations = [];
  if (steps[0]?.op === 'frameImage') {
    const [originalFrame, ...rest] = steps;
    const frame = { ...originalFrame };
    if (frame.orientation) {
      const { orientBitmap } = await import('../ai/orientation.js');
      bitmap = orientBitmap(bitmap, frame.orientation);
    }
    if (frame.focus || frame.privacy) {
      const { focusBox, frontalFaces } = await import('../ai/framing.js');
      const sample = renderImage(bitmap, 600, 600);
      const image = sample.getContext('2d').getImageData(0, 0, sample.width, sample.height);
      if (frame.focus) frame.box = focusBox(image, bitmap.width, bitmap.height, frame.ratio || '1:1', frame.focus).box;
      if (frame.privacy) frame.faces = frontalFaces(image);
    }
    steps = rest;
    const { box, invert } = frame;
    const maskOnly = box && !invert && !frame.faces?.length;
    if (maskOnly) {
      const x = Math.min(bitmap.width - 1, Math.round(box.x * bitmap.width));
      const y = Math.min(bitmap.height - 1, Math.round(box.y * bitmap.height));
      const width = Math.max(1, Math.min(bitmap.width - x, Math.round(box.width * bitmap.width)));
      const height = Math.max(1, Math.min(bitmap.height - y, Math.round(box.height * bitmap.height)));
      source = createCanvas(width, height);
      source.getContext('2d').drawImage(bitmap, x, y, width, height, 0, 0, width, height);
    } else source = renderImage(bitmap, bitmap.width, bitmap.height);
    if (!maskOnly || frame.shape !== 'rect' || frame.trim || frame.horizontal || frame.vertical ||
        frame.turn || frame.angle || frame.skewX || frame.skewY || frame.k1) {
      operations.push({ ...frame, box: maskOnly ? { x: 0, y: 0, width: 1, height: 1 } : box });
    }
  } else if (layout) source = renderImage(bitmap, bitmap.width, bitmap.height);
  else source = renderImage(bitmap, swapsAxes ? maxH : maxW, swapsAxes ? maxW : maxH);
  async function finish() {
    if (cutout) {
      const { applyCutout } = await import('../pipeline/cutout.js');
      source = await applyCutout(source, cutout);
    }
    await restoreCanvas(source, restore);
    await applyLayout(source, layout);
    return drawStamps(source, stamps);
  }
  if (rotation) operations.push({ op: 'rotate90', steps: rotation / 90 });
  operations.push(...steps);
  if (!operations.length) return finish();
  const edited = runPipeline(source, operations);
  source.width = edited.width;
  source.height = edited.height;
  source.getContext('2d').putImageData(edited, 0, 0);
  return finish();
}

async function encodeAdditionalFormat(bitmap, mode, options, codec) {
  if (mode === 'target' && (!Number.isFinite(options.targetBytes) || options.targetBytes < 1)) {
    throw new Error('Informe um tamanho alvo maior que zero.');
  }
  const { encodeWithCodec, decodeWithCodec } = await import('../codecs/index.js');
  const maxDimension = codec.id === 'cur' ? 256 : options.layout ? 16384 : DEFAULT_MAX_DIMENSION;
  let quality = Math.round((options.quality ?? 0.82) * 100);
  const startingQuality = quality;
  const minQuality = 100 * (options.minQuality ?? 0.25);
  const adjustableQuality = ['avif-wasm', 'mozjpeg', 'jxl'].includes(codec.id);
  const codecOptions = { effort: options.effort, ...options.codecOptions };
  const background = codec.id === 'mozjpeg' ? options.backgroundColor || '#ffffff' : null;
  const iconSizes = codecOptions?.sizes ?? [16, 32, 48, 64, 128, 256];
  let sizes = [...iconSizes];
  let canvas = renderImage(bitmap, Math.min(options.maxW ?? maxDimension, maxDimension),
    Math.min(options.maxH ?? maxDimension, maxDimension), background);
  sharpenCanvas(canvas, options.sharpen, codec.id);
  prepareCanvas(canvas, codec.mimeType, options.adaptive);
  let encoded;
  let attempts = 0;

  while (true) {
    const { width, height } = canvas;
    const pixels = canvas.getContext('2d').getImageData(0, 0, width, height);
    encoded = await encodeWithCodec(codec.id, pixels, { ...codecOptions, quality, sizes });
    attempts++;

    if (mode !== 'target' || encoded.bytes.length <= options.targetBytes) break;
    if (codec.id === 'ico') {
      if (sizes.length <= 1) break;
      const largest = Math.max(...sizes);
      sizes = sizes.filter((size) => size !== largest);
      continue;
    }
    if (adjustableQuality && quality > minQuality) {
      quality = Math.max(minQuality, quality - 15);
      continue;
    }
    if (options.preserveDimensions || (width === 1 && height === 1)) break;
    quality = startingQuality;

    const scale = Math.min(0.85, Math.sqrt(options.targetBytes / encoded.bytes.length));
    canvas = renderImage(bitmap, Math.max(1, Math.floor(width * scale)), Math.max(1, Math.floor(height * scale)), background);
    sharpenCanvas(canvas, options.sharpen, codec.id);
    prepareCanvas(canvas, codec.mimeType, options.adaptive);
  }

  const blob = new Blob([encoded.bytes], { type: encoded.mimeType });
  let previewBlob = blob;
  let { width, height } = canvas;

  if (!['png8', 'svg', 'bmp', 'mozjpeg', 'avif-wasm', 'avif-lossless', 'webp-lossless'].includes(codec.id)) {
    if (codec.id !== 'pdf') {
      const decoded = await decodeWithCodec(encoded.bytes, codec.id);
      width = decoded.width;
      height = decoded.height;
      canvas.width = width;
      canvas.height = height;
      const pixels = new ImageData(new Uint8ClampedArray(decoded.data), width, height);
      canvas.getContext('2d').putImageData(pixels, 0, 0);
    }
    previewBlob = await canvasToBlob(canvas, 'image/png');
  }

  return {
    blob, previewBlob, width, height, attempts, size: blob.size,
    format: blob.type, codecId: codec.id, resizedDown: attempts > 1
  };
}
