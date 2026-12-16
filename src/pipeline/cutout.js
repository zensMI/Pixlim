import { createCanvas } from '../core/compressor.js';
import { createImageData, cloneImageData } from './image-data.js';
import {
  applyAlphaMask, chromaKey, cleanTransparentPixels, dilateAlpha, erodeAlpha, exportAlphaMask,
  featherAlpha, invertAlpha, magicWand, premultiplyAlpha, removeWhiteBackground, strokeOutline
} from './transparency.js';

export function uniformBorder({ width, height, data }) {
  const samples = [];
  const add = (x, y) => {
    const i = 4 * (y * width + x);
    if (data[i + 3] > 245) samples.push([data[i], data[i + 1], data[i + 2]]);
  };
  for (let i = 0; i < 64; i++) {
    const x = Math.floor(width * i / 64), y = Math.floor(height * i / 64);
    add(x, 0);
    add(x, height - 1);
    add(0, y);
    add(width - 1, y);
  }
  if (samples.length < 220) return null;
  const median = [0, 1, 2].map((i) => samples.map((s) => s[i]).sort((a, b) => a - b)[samples.length >> 1]);
  const near = samples.filter((s) => s.every((v, i) => Math.abs(v - median[i]) <= 15));
  if (near.length < samples.length * .92) return null;
  return '#' + median.map((v) => v.toString(16).padStart(2, '0')).join('');
}

function inkMask(img) {
  const result = cloneImageData(img);
  const d = result.data;
  for (let i = 0; i < d.length; i += 4) {
    const alpha = 1 - Math.min(d[i], d[i + 1], d[i + 2]) / 255;
    d[i + 3] *= alpha < .06 ? 0 : alpha;
    if (alpha > 0) {
      for (let c = i; c < i + 3; c++) d[c] = 255 - (255 - d[c]) / alpha;
    }
  }
  return result;
}

function drawPath(img, original, stroke) {
  const { width, height, data } = img;
  const { points, tool, tolerance } = stroke;
  const x = (p) => Math.min(width - 1, Math.floor(p.x * width));
  const y = (p) => Math.min(height - 1, Math.floor(p.y * height));
  if (tool === 'wand') return magicWand(img, { x: x(points[0]), y: y(points[0]), tolerance });
  const size = Math.max(1, stroke.size * Math.min(width, height) / 100);
  const keepInside = tool === 'lasso' || tool === 'polygon';
  // Erasing small strokes only needs a mask around the path.
  let left = 0, top = 0, right = width, bottom = height;
  if (!keepInside) {
    left = width;
    top = height;
    right = bottom = 0;
    const padding = Math.ceil(size / 2) + 2;
    for (const p of points) {
      left = Math.min(left, x(p) - padding);
      top = Math.min(top, y(p) - padding);
      right = Math.max(right, x(p) + padding);
      bottom = Math.max(bottom, y(p) + padding);
    }
    left = Math.max(0, left);
    top = Math.max(0, top);
    right = Math.min(width, right);
    bottom = Math.min(height, bottom);
  }
  const surface = createCanvas(right - left, bottom - top);
  const ctx = surface.getContext('2d');
  ctx.translate(-left, -top);
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.lineWidth = size;
  ctx.beginPath();
  for (const p of points) ctx.lineTo(x(p) + .5, y(p) + .5);
  if (keepInside) ctx.fill();
  else {
    if (points.every((p) => x(p) === x(points[0]) && y(p) === y(points[0]))) ctx.lineTo(x(points[0]) + .51, y(points[0]) + .51);
    ctx.stroke();
  }
  const mask = ctx.getImageData(0, 0, surface.width, surface.height).data;
  const seed = 4 * (y(points[0]) * width + x(points[0]));
  for (let pixel = 0; pixel < mask.length / 4; pixel++) {
    const i = ((top + Math.floor(pixel / surface.width)) * width + left + pixel % surface.width) * 4;
    const coverage = mask[pixel * 4 + 3] / 255;
    if (keepInside) data[i + 3] *= coverage;
    else if (coverage > 0) {
      if (tool === 'edge' && Math.hypot(data[i] - data[seed], data[i+1] - data[seed+1], data[i+2] - data[seed+2]) > tolerance) continue;
      if (tool === 'restore') {
        for (let c = i; c < i + 4; c++) data[c] += (original.data[c] - data[c]) * coverage;
      } else data[i + 3] *= 1 - coverage;
    }
  }
  return img;
}

async function fitFile(file, width, height, cover) {
  const image = await createImageBitmap(file);
  try {
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');
    const ratio = Math.max(width / image.width, height / image.height);
    const w = cover ? image.width * ratio : width;
    const h = cover ? image.height * ratio : height;
    ctx.drawImage(image, (width - w) / 2, (height - h) / 2, w, h);
    return canvas;
  } finally {
    image.close();
  }
}

function bounds({ width, height, data }) {
  let left = width, right = -1, top = height, bottom = -1;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 8) continue;
    const p = i >> 2, x = p % width, y = Math.floor(p / width);
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  return right < 0 ? null : { left, top, w: right - left + 1, h: bottom - top + 1 };
}

function center(canvas, rect, margin) {
  const { width, height } = canvas;
  const out = createCanvas(width, height);
  const pad = Math.min(width, height) * margin / 100;
  const ratio = Math.min((width - 2 * pad) / rect.w, (height - 2 * pad) / rect.h);
  const w = rect.w * ratio, h = rect.h * ratio;
  out.getContext('2d').drawImage(canvas, rect.left, rect.top, rect.w, rect.h, (width - w) / 2, (height - h) / 2, w, h);
  return out;
}

export async function applyCutout(canvas, options) {
  const { width, height } = canvas;
  const ctx = canvas.getContext('2d');
  const original = ctx.getImageData(0, 0, width, height);
  const { removal, tolerance, ramp, background, mask, photo, strokes = [] } = options;
  let img = original;
  if (options.portrait) {
    const { estimateDepth, portrait } = await import('../ai/depth.js');
    img = portrait(img, await estimateDepth(canvas), options.focus / 100, options.radius);
  }
  if (mask) {
    const gray = await fitFile(mask, width, height, false);
    img = applyAlphaMask(img, gray.getContext('2d').getImageData(0, 0, width, height));
  }
  if (removal === 'white') img = removeWhiteBackground(img, { threshold: 255 - tolerance, feather: ramp });
  if (removal === 'ink') img = inkMask(img);
  if (removal === 'key') img = chromaKey(img, { keyColor: options.key, tolerance, feather: ramp });
  if (removal === 'u2netp') {
    const { isolateForeground } = await import('../ai/foreground.js');
    img = await isolateForeground(canvas, img);
  }
  if (removal === 'border') {
    const { removeBackgroundHeuristic } = await import('../ai/vision.js');
    img = createImageData(width, height, removeBackgroundHeuristic(img, { tolerance, feather: ramp }).data);
  }
  if (options.invert) img = invertAlpha(img);
  if (strokes.length && img === original) img = cloneImageData(img);
  // Every SAM step is a refinement of the entire point set. Only the latest
  // mask intersects the current alpha, then brushes can restore or erase.
  const selection = strokes.findLast(stroke => stroke.tool === 'sam');
  if (selection) {
    const layer = await fitFile(selection.mask,width,height,false);
    const pixels = layer.getContext('2d').getImageData(0,0,width,height).data;
    for (let i=3; i<pixels.length; i+=4) img.data[i] *= pixels[i]/255;
  }
  for (const stroke of strokes) {
    if (stroke.tool !== 'sam') img = drawPath(img, original, stroke);
  }
  if (options.expand > 0) img = dilateAlpha(img, options.expand);
  if (options.expand < 0) img = erodeAlpha(img, -options.expand);
  if (options.feather) img = featherAlpha(img, options.feather);
  if (options.outline) img = strokeOutline(img, { width: options.outline, color: options.strokeColor });
  if (options.alpha) img = premultiplyAlpha(img, options.alpha === 'undo');
  if (options.clean) img = cleanTransparentPixels(img);
  ctx.putImageData(img, 0, 0);
  const rect = options.center || options.shadow ? bounds(img) : null;
  const foreground = options.center && rect ? center(canvas, rect, options.margin) : canvas;
  if (options.maskOnly) {
    const target = foreground.getContext('2d');
    target.putImageData(exportAlphaMask(target.getImageData(0, 0, width, height)), 0, 0);
    return foreground;
  }
  if (!options.shadow && !background) return foreground;
  const stories = background === 'stories';
  const unit = Math.max(1, Math.floor(Math.max(width, height) / 16));
  if ((background === 'photo' || background === 'blend') && !photo) {
    throw new Error('Selecione uma imagem local para o fundo ou a mesclagem.');
  }
  const out = stories ? createCanvas(unit * 9, unit * 16) : createCanvas(width, height);
  const dest = out.getContext('2d');
  if (background === 'solid' || background === 'gradient') {
    const gradient = dest.createLinearGradient(0, 0, 0, height);
    gradient.addColorStop(0, options.from);
    gradient.addColorStop(1, options.to);
    dest.fillStyle = background === 'gradient' ? gradient : options.from;
    dest.fillRect(0, 0, width, height);
  } else if (background === 'photo' && photo) dest.drawImage(await fitFile(photo, width, height, true), 0, 0);
  else if (background === 'blur' || stories) {
    const base = createCanvas(width, height);
    base.getContext('2d').putImageData(original, 0, 0);
    dest.save();
    dest.filter = 'blur(' + Math.max(2, Math.min(out.width, out.height) * .035) + 'px)';
    const cover = Math.max(out.width / width, out.height / height) * 1.3;
    dest.drawImage(base, (out.width - width * cover) / 2, (out.height - height * cover) / 2, width * cover, height * cover);
    dest.restore();
  }
  if (stories) {
    const fit = Math.min(out.width / width, out.height / height);
    dest.translate((out.width - width * fit) / 2, (out.height - height * fit) / 2);
    dest.scale(fit, fit);
  }
  if (options.shadow && rect) {
    const box = options.center ? bounds(foreground.getContext('2d').getImageData(0, 0, width, height)) : rect;
    if (box) {
      dest.save();
      dest.translate(box.left + box.w / 2, box.top + box.h);
      dest.scale(box.w * .65, Math.max(1, box.h * .09));
      const shade = dest.createRadialGradient(0, 0, 0, 0, 0, 1);
      shade.addColorStop(0, '#0009');
      shade.addColorStop(1, '#0000');
      dest.fillStyle = shade;
      dest.fillRect(-1, -1, 2, 2);
      dest.restore();
    }
  }
  dest.drawImage(foreground, 0, 0);
  if (background === 'blend' && photo) {
    dest.globalAlpha = options.opacity / 100;
    dest.globalCompositeOperation = options.blend;
    dest.drawImage(await fitFile(photo, width, height, true), 0, 0);
  }
  return out;
}
