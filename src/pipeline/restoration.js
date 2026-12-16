import { brushEffects } from './styles.js';
import { cloneImageData, createImageData, luminance } from './image-data.js';
import { deblock, deband, denoise, gaussianBlur, highPass, restoreScannedDoc, sobel, unsharpMask } from './filters.js';
import { autoLevels, highlightsShadows } from './color.js';

const luma = (d, i) => luminance(d[i], d[i + 1], d[i + 2]);

export function reduceNoise(image, kind, strength) {
  if (!strength) return image;
  const smooth = kind === 'median' ? denoise(image, { mode: 'median', radius: strength > .7 ? 2 : 1 }) : kind === 'moire' ? gaussianBlur(image, { radius: 2 }) :
    denoise(image, { radius: 2, colorSigma: kind === 'chroma' ? 55 : 32 });
  const out = cloneImageData(image);
  for (let i = 0; i < image.data.length; i += 4) {
    const delta = luma(smooth.data, i) - luma(image.data, i);
    // Retain fine texture and strong transitions outside the middle frequency band.
    const softness = kind === 'skin' ? .85 * Math.min(1, Math.abs(delta) / 5, Math.max(0, (24 - Math.abs(delta)) / 12)) : 1;
    for (let j = i; j < i + 3; j++) {
      const chroma = smooth.data[j] - image.data[j] - delta;
      let correction = kind === 'luma' ? delta : chroma;
      if (kind === 'skin' || kind === 'median') correction = (smooth.data[j] - image.data[j]) * softness;
      if (kind === 'moire') correction += delta * .25;
      out.data[j] += strength * correction;
    }
  }
  return out;
}

export function edgeSharpen(image, amount, radius, threshold) {
  const edges = sobel(image);
  const out = unsharpMask(image, { amount, radius, threshold });
  for (let i = 0; i < out.data.length; i += 4) {
    const mix = Math.max(0, Math.min(1, (edges.data[i] - 28) / 100));
    for (let j = i; j < i + 3; j++) out.data[j] = image.data[j] + (out.data[j] - image.data[j]) * mix;
  }
  return out;
}

export function retouch(image, points) {
  const out = cloneImageData(image);
  const { width, height, data } = out;
  for (const point of points) {
    const cx = Math.min(width - 1, Math.floor(point.x * width));
    const cy = Math.min(height - 1, Math.floor(point.y * height));
    const radius = Math.max(1, Math.min(width, height) * point.radius / 100);
    const reach = radius + Math.max(1.5, radius * .3);
    const left = Math.max(0, Math.floor(cx - reach)), top = Math.max(0, Math.floor(cy - reach));
    const right = Math.min(width - 1, Math.ceil(cx + reach)), bottom = Math.min(height - 1, Math.ceil(cy + reach));
    const means = [0, 0, 0];
    let count = 0;
    if (point.kind === 'spot') {
      for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
        const dist = Math.hypot(x - cx, y - cy);
        const i = 4 * (y * width + x);
        if (dist <= radius || dist > reach || !data[i + 3]) continue;
        for (let c = 0; c < 3; c++) means[c] += data[i + c];
        count++;
      }
      if (!count) continue;
    }
    for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
      const dist = Math.hypot(x - cx, y - cy);
      if (dist > radius) continue;
      const i = 4 * (y * width + x);
      const weight = Math.min(1, 3 * (1 - dist / radius));
      if (point.kind === 'eye') {
        const other = (data[i + 1] + data[i + 2]) / 2;
        if (data[i] > 1.45 * other + 25) data[i] += (other - data[i]) * weight;
      } else {
        for (let c = 0; c < 3; c++) data[i+c] += (means[c] / count - data[i+c]) * weight;
      }
    }
  }
  return out;
}

// Fill only enclosed transparent components. A gap connected to the exterior
// belongs to the background, even if only one pixel wide.
export function fillHoles(image, limit) {
  const { width, height, data } = image;
  const out = cloneImageData(image);
  const visited = new Uint8Array(width * height);
  const queue = new Uint32Array(width * height);
  for (let start = 0; start < visited.length; start++) {
    if (visited[start] || data[start * 4 + 3]) continue;
    let head = 0, tail = 1, count = 0, exterior = false;
    const sum = [0, 0, 0, 0];
    queue[0] = start;
    visited[start] = 1;
    function visit(p) {
      if (data[4 * p + 3]) {
        for (let c = 0; c < 4; c++) sum[c] += data[p * 4 + c];
        count++;
      } else if (!visited[p]) {
        visited[p] = 1;
        queue[tail++] = p;
      }
    }
    while (head < tail) {
      const p = queue[head++], x = p % width;
      if (x === 0 || x === width - 1 || p < width || p >= visited.length - width) exterior = true;
      if (x) visit(p - 1);
      if (x < width - 1) visit(p + 1);
      if (p >= width) visit(p - width);
      if (p < visited.length - width) visit(p + width);
    }
    if (!exterior && count && tail <= limit) {
      const color = sum.map((v) => v / count);
      for (let i = 0; i < tail; i++) out.data.set(color, 4 * queue[i]);
    }
  }
  return out;
}

export function refineEdges(image, { fringe, antialias }) {
  const { data, width, height } = image;
  const out = cloneImageData(image);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4;
    const alpha = data[i + 3] / 255;
    if (fringe && alpha > 0 && alpha < 1) {
      const matte = fringe === 'white' ? 255 : 0;
      for (let c = 0; c < 3; c++) out.data[i + c] = (data[i + c] - matte * (1 - alpha)) / alpha;
    }
    if (!antialias) continue;
    const neighbors = [x ? i - 4 : i, x + 1 < width ? i + 4 : i, y ? i - 4 * width : i, y + 1 < height ? i + 4 * width : i];
    let sum = 0, source = i;
    for (const p of neighbors) {
      sum += data[p + 3];
      if (data[p + 3] > data[source + 3]) source = p;
    }
    if (alpha === 0 && sum) out.data.set(data.subarray(source, source + 3), i);
    out.data[i + 3] = (data[i + 3] * 4 + sum) / 8;
  }
  return out;
}

function barcode(image) {
  const bins = new Uint32Array(256);
  let total = 0, sum = 0;
  for (let i = 0; i < image.data.length; i += 4) {
    const value = Math.round(luma(image.data, i));
    if (!image.data[i + 3]) continue;
    bins[value]++;
    sum += value;
    total++;
  }
  let weight = 0, partial = 0, best = 0, threshold = 127;
  for (let i = 0; i < 256; i++) {
    weight += bins[i];
    partial += i * bins[i];
    if (!weight || weight === total) continue;
    const score = (sum * weight - partial * total) ** 2 / (weight * (total - weight));
    if (score > best) { threshold = i; best = score; }
  }
  const out = cloneImageData(image);
  for (let i = 0; i < out.data.length; i += 4) {
    const value = Math.round(luma(image.data, i)) > threshold ? 255 : 0;
    out.data[i] = out.data[i + 1] = out.data[i + 2] = value;
  }
  return out;
}

let hqxReady;
async function upscale(image, factor) {
  const width = image.width * factor, height = image.height * factor;
  if (width > 4096 || height > 4096) throw new Error('HQX exige uma saída de até 4096 px por lado. Reduza a imagem ou o fator.');
  const codec = await import('../../public/codecs/hqx/squooshhqx.js');
  hqxReady ??= codec.default().catch((error) => { hqxReady = null; throw error; });
  await hqxReady;
  const result = codec.resize(new Uint32Array(image.data.buffer, image.data.byteOffset, image.width * image.height), image.width, image.height, factor);
  return createImageData(width, height, new Uint8ClampedArray(result.buffer, result.byteOffset, result.byteLength));
}

export async function restoreCanvas(canvas, config) {
  if (!config) return canvas;
  const ctx = canvas.getContext('2d');
  let img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  if (config.points?.length) {
    const spots = config.points.filter(point => !point.path);
    const strokes = config.points.filter(point => point.path);
    if (spots.length) img = retouch(img, spots);
    if (strokes.length) img = brushEffects(img, strokes);
  }
  if (config.deblock) img = deblock(img, { strength: config.strength });
  if (config.noise) img = reduceNoise(img, config.noise, config.strength);
  if (config.profile === 'doc') img = restoreScannedDoc(img);
  if (config.profile === 'code') img = barcode(img);
  if (config.profile === 'dark') img = highlightsShadows(autoLevels(img), { shadows: 32 });
  if (config.profile === 'glare') img = highlightsShadows(img, { highlights: -38, whites: -12 });
  if (config.profile === 'text') img = edgeSharpen(img, 1.2, 1.2, 2);
  if (config.profile === 'small') img = edgeSharpen(highPass(img, { radius: 1, strength: .45 }), .9, 1, 1);
  if (config.clarity) img = highPass(img, { radius: 3, strength: config.clarity });
  if (config.holes) img = fillHoles(img, config.holes);
  if (config.antialias || config.fringe) img = refineEdges(img, config);
  if (config.deband) img = deband(img);
  if (config.neural) {
    const { superResolve } = await import('../ai/super-resolution.js');
    img = await superResolve(img, config.factor);
  } else if (config.factor > 1) img = await upscale(img, config.factor);
  if (canvas.width !== img.width || canvas.height !== img.height) {
    canvas.width = img.width;
    canvas.height = img.height;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

export function sharpenCanvas(canvas, settings, format) {
  if (!settings) return;
  const { method, amount, radius, threshold, sourceWidth, sourceHeight } = settings;
  const reduction = Math.min(canvas.width / sourceWidth, canvas.height / sourceHeight);
  if (method === 'auto' && !(reduction < 1)) return;
  if (method === 'safe' && !/webp|avif/.test(format)) return;
  const ctx = canvas.getContext('2d');
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const result = method === 'auto' ? edgeSharpen(img, Math.min(.55, .25 + (1 - reduction) * .4), 1, 3)
    : method === 'safe' ? unsharpMask(img, { amount: .25, radius: 1, threshold: 4 })
    : method === 'edges' ? edgeSharpen(img, amount, radius, threshold)
    : unsharpMask(img, { amount, radius, threshold });
  ctx.putImageData(result, 0, 0);
}
