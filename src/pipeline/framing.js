import { pixelate } from './filters.js';
import { clamp, createImageData, luminance, sampleBilinear } from './image-data.js';
import { addPadding, autoTrim, crop, flip, lensDistortion, perspectiveTransform, rotate, rotate90, skew } from './geometry.js';

export function detectDocument({ width, height, data }) {
  // Find outer extrema of a bright sheet against a darker surround.
  const hist = new Uint32Array(256);
  let sum = 0, count = 0;
  const light = i => Math.round(luminance(data[i], data[i + 1], data[i + 2]));
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue;
    const l = light(i);
    hist[l]++;
    sum += l;
    count++;
  }
  let best = 0, threshold = 0, weight = 0, subtotal = 0;
  for (let l = 0; l < 255; l++) {
    weight += hist[l];
    subtotal += hist[l] * l;
    if (!weight || weight === count) continue;
    const variance = (subtotal * count - sum * weight) ** 2 / (weight * (count - weight));
    if (variance > best) { best = variance; threshold = l; }
  }
  const points = [], scores = Array(4).fill(-Infinity);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = 4 * (y * width + x);
    if (!data[i + 3] || light(i) <= threshold) continue;
    const u = x / (width - 1), v = y / (height - 1);
    // Break diagonal ties along the top and bottom edges of a rasterized page.
    const vertical = v * (1 + 1e-8);
    const values = [-u - vertical, u - vertical, u + vertical, vertical - u];
    for (let k = 0; k < 4; k++) if (values[k] > scores[k]) {
      scores[k] = values[k];
      points[k] = [u, v];
    }
  }
  if (!best || !validQuad(points)) throw new Error('Ajuste os quatro cantos manualmente. Use um fundo escuro para detectar a folha.');
  return points;
}

export function validQuad(points) {
  return points.length === 4 && points.every(([x, y], i) => {
    const [u, v] = points[(i + 1) % 4], [a, b] = points[(i + 2) % 4];
    return (u - x) * (b - y) - (v - y) * (a - x) > .0001;
  });
}

export function quadSize(points, w, h) {
  const corners = points.map(([x, y]) => [x * (w - 1), y * (h - 1)]);
  function side(i) {
    const [x, y] = corners[i], [u, v] = corners[(i + 1) % 4];
    return Math.hypot(x - u, y - v);
  }
  return { corners, width: 1 + Math.round(Math.max(side(0), side(2))), height: 1 + Math.round(Math.max(side(1), side(3))) };
}

export function frameImage(image, p) {
  let img = image;
  if (p.privacy) {
    for (const face of p.faces ?? []) {
      const width = face.width * img.width, height = face.height * img.height;
      img = pixelate(img, {
        x: face.x * img.width - width * .15, y: face.y * img.height - height * .25,
        width: width * 1.3, height: height * 1.4, blockSize: Math.max(3, width / 6)
      });
    }
  }
  if (p.points) {
    if (!validQuad(p.points)) throw new Error('Os cantos da perspectiva não podem se cruzar.');
    const { corners, width, height } = quadSize(p.points, img.width, img.height);
    img = perspectiveTransform(img, corners, { width, height });
  } else if (p.box) {
    img = crop(img, { ...p.box, relative: true, shape: p.shape, invert: p.invert });
  }
  if (p.trim === 'center') {
    const obj = autoTrim(img, { mode: 'alpha', tolerance: 0 });
    const dx = img.width - obj.width, dy = img.height - obj.height;
    img = addPadding(obj, { top: Math.floor(dy / 2), bottom: Math.ceil(dy / 2), left: Math.floor(dx / 2), right: Math.ceil(dx / 2), color: [0, 0, 0, 0] });
  } else if (p.trim) {
    img = autoTrim(img, { mode: p.trim, tolerance: p.tolerance, color: p.trim === 'black' ? '#000000' : undefined });
  }
  if (p.horizontal || p.vertical) img = flip(img, p);
  if (p.turn) img = rotate90(img, p.turn);
  if (p.angle) img = rotate(img, p.angle, { autoCrop: p.autoCrop });
  if (p.skewX || p.skewY) img = skew(img, p);
  if (p.k1) img = lensDistortion(img, p);
  return img;
}

export const cubeFaces = {
  px: (u, v) => [1, -v, -u], nx: (u, v) => [-1, -v, u],
  py: (u, v) => [u, 1, v], ny: (u, v) => [u, -1, -v],
  pz: (u, v) => [u, -v, 1], nz: (u, v) => [-u, -v, -1]
};

export function cubeFace(image, face, size) {
  const { width, height } = image;
  const out = createImageData(size, size);
  const direction = cubeFaces[face];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const [a, b, c] = direction((2 * x + 1) / size - 1, (2 * y + 1) / size - 1);
    const u = (Math.atan2(a, c) / (2 * Math.PI) + .5) * width - .5;
    const v = clamp((.5 - Math.atan2(b, Math.hypot(a, c)) / Math.PI) * height - .5, 0, height - 1);
    const pixel = sampleBilinear(image, clamp(u, 0, width - 1), v);
    if (u < 0 || u > width - 1) {
      const across = sampleBilinear(image, u < 0 ? width - 1 : 0, v);
      const mix = u < 0 ? -u : u - width + 1;
      for (let k = 0; k < 4; k++) pixel[k] += (across[k] - pixel[k]) * mix;
    }
    out.data.set(pixel, (y * size + x) * 4);
  }
  return out;
}
