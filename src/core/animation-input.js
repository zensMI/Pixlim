import { createCanvas } from './compressor.js';
import { decodeAnimatedGIF, decodeAPNG, parseWebPContainer } from '../codecs/animation.js';
import { checkedPixelCount } from '../codecs/raster-limits.js';

export const ANIMATION_INPUTS = new Set(['image/gif', 'image/png', 'image/apng', 'image/webp']);
const MAX_SEQUENCE_PIXELS = 48_000_000;
const MAX_FRAMES = 1000;

function checkSequence(width, height, count) {
  if (count < 1 || count > MAX_FRAMES) throw new RangeError('A animação deve conter de 1 a 1000 quadros.');
  try {
    checkedPixelCount(width, height, Math.floor(MAX_SEQUENCE_PIXELS / count));
  } catch (error) {
    throw new RangeError(error.message);
  }
}

export async function readAnimation(file, type) {
  const normalizedType = type === 'image/apng' ? 'image/png' : type;
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (typeof ImageDecoder === 'function' && await ImageDecoder.isTypeSupported(normalizedType)) {
    try {
      const animation = await readNative(bytes, normalizedType);
      if (animation.frames.length > 1 || normalizedType === 'image/gif') return animation;
      // A decoder may accept a container without exposing all of its frames.
    } catch (error) {
      if (error instanceof RangeError) throw error;
    }
  }

  if (normalizedType === 'image/gif') {
    const { width, height, loop, frames } = decodeAnimatedGIF(bytes, { maxPixels: MAX_SEQUENCE_PIXELS });
    checkSequence(width, height, frames.length);
    return { frames, plays: loop === null ? 1 : loop === 0 ? 0 : loop + 1 };
  }

  if (normalizedType === 'image/png') {
    const { width, height, plays, frames } = await decodeAPNG(bytes, { decodePixels: false });
    return composeFrames(width, height, plays, frames, 'image/png');
  }

  const webp = parseWebPContainer(bytes);
  const frames = webp.frames.length ? webp.frames : [{
    width: webp.width, height: webp.height, webpBytes: bytes, delayMs: 100
  }];
  return composeFrames(webp.width, webp.height, webp.loopCount, frames, 'image/webp');
}

async function readNative(bytes, type) {
  const decoder = new ImageDecoder({ data: bytes, type, preferAnimation: true });
  try {
    await decoder.tracks.ready;
    const track = decoder.tracks.selectedTrack;
    if (!track) throw new Error('Sem quadros decodificáveis.');
    const { frameCount, repetitionCount } = track;
    if (!frameCount || frameCount > MAX_FRAMES) throw new RangeError('A animação deve conter de 1 a 1000 quadros.');
    const frames = [];
    let canvas;
    let context;
    for (let index = 0; index < frameCount; index++) {
      const { image } = await decoder.decode({ frameIndex: index });
      try {
        if (!canvas) {
          const { displayWidth: width, displayHeight: height } = image;
          checkSequence(width, height, frameCount);
          canvas = createCanvas(width, height);
          context = canvas.getContext('2d', { willReadFrequently: true });
        }
        const { width, height } = canvas;
        context.clearRect(0, 0, width, height);
        context.drawImage(image, 0, 0, width, height);
        const { data } = context.getImageData(0, 0, width, height);
        frames.push({ width, height, data, delayMs: (image.duration ?? 100000) / 1000 });
      } finally {
        image.close();
      }
    }
    if (!frames.length) throw new Error('Sem quadros decodificáveis.');
    return { frames, plays: repetitionCount === Infinity ? 0 : repetitionCount + 1 };
  } finally {
    decoder.close();
  }
}

async function composeFrames(width, height, plays, source, type) {
  checkSequence(width, height, source.length);
  const canvas = createCanvas(width, height);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const frames = [];
  for (const frame of source) {
    const { width: w, height: h, dispose, blend, delayMs } = frame;
    const x = frame.x ?? frame.xOffset ?? 0;
    const y = frame.y ?? frame.yOffset ?? 0;
    if (x + w > width || y + h > height) throw new Error('Quadro fora dos limites da animação.');
    const previous = dispose === 2 ? context.getImageData(x, y, w, h) : null;
    const bitmap = await createImageBitmap(new Blob([frame.pngBytes ?? frame.webpBytes], { type }));
    try {
      if (!blend) context.clearRect(x, y, w, h);
      context.drawImage(bitmap, x, y, w, h);
      const { data } = context.getImageData(0, 0, width, height);
      frames.push({ width, height, data, delayMs });
      if (previous) context.putImageData(previous, x, y);
      else if (dispose === 1) context.clearRect(x, y, w, h);
    } finally {
      bitmap.close();
    }
  }
  return { frames, plays };
}
