import { createSessionUrl, releaseSessionUrl } from '../utils/session-urls.js';
import { canvasToBlob, createCanvas } from '../core/compressor.js';
import { calcSize } from '../core/resizer.js';

export async function captureVideoPoster(file) {
  return withVideo(file, async (video) => {
    const width = video.videoWidth;
    const height = video.videoHeight;
    const { w, h } = calcSize(width, height, 1024, 1024);
    const canvas = createCanvas(w, h);
    canvas.getContext('2d').drawImage(video, 0, 0, w, h);
    return { width, height, preview: await canvasToBlob(canvas, 'image/png') };
  });
}

export async function captureVideoFrames(file, { maxW = 720, maxH = 720, fps = 12, signal } = {}) {
  return withVideo(file, async (video) => {
    const period = 1 / fps;
    const frameCount = Math.ceil(video.duration * fps);
    const measured = calcSize(video.videoWidth, video.videoHeight, Math.min(maxW, 720), Math.min(maxH, 720));
    const scale = Math.min(1, Math.sqrt(48_000_000 / (measured.w * measured.h * frameCount)));
    const width = Math.max(1, Math.floor(measured.w * scale));
    const height = Math.max(1, Math.floor(measured.h * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';

    const frames = [];
    for (let index = 0; index < frameCount; index++) {
      signal?.throwIfAborted();
      const time = index * period;
      if (index > 0) {
        await waitForVideo(video, 'seeked', () => { video.currentTime = time; }, signal);
      }
      ctx.drawImage(video, 0, 0, width, height);
      const { data } = ctx.getImageData(0, 0, width, height);
      const delayMs = Math.round(1000 * Math.min(time + period, video.duration)) - Math.round(1000 * time);
      frames.push({ width, height, data, delayMs });
    }
    return { frames, plays: 0 };
  });
}

async function withVideo(file, process) {
  const video = document.createElement('video');
  const url = createSessionUrl(file);
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  try {
    await waitForVideo(video, 'loadedmetadata', () => { video.src = url; });
    if (!Number.isFinite(video.duration) || video.duration <= 0 || video.duration > 15) {
      throw new Error('Use um vídeo de até 15 segundos.');
    }
    if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) await waitForVideo(video, 'loadeddata');
    return await process(video);
  } finally {
    video.removeAttribute('src');
    video.load();
    releaseSessionUrl(url);
  }
}

function waitForVideo(video, eventName, start, signal) {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const controller = new AbortController();
    const fail = (message) => {
      clearTimeout(timeout);
      controller.abort();
      reject(new Error(message));
    };
    const timeout = setTimeout(() => fail('O navegador demorou para decodificar o vídeo.'), 15000);
    signal?.addEventListener('abort', () => {
      clearTimeout(timeout);
      controller.abort();
      reject(signal.reason);
    }, { signal: controller.signal });
    video.addEventListener(eventName, () => {
      clearTimeout(timeout);
      controller.abort();
      resolve();
    }, { signal: controller.signal });
    video.addEventListener('error', () => fail('Não foi possível decodificar o vídeo neste navegador.'), {
      signal: controller.signal
    });
    start?.();
  });
}
