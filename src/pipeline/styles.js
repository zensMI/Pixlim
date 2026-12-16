import { cloneImageData, createImageData } from './image-data.js';
import { gaussianBlur, pixelate, sobel } from './filters.js';

export function windowFrame(img, { theme = 'mac' }) {
  const { width: w, height: h } = img;
  const bar = Math.min(38, Math.max(8, Math.round(w / 10)));
  const out = createImageData(w, h + bar);
  out.data.set(img.data, 4 * bar * w);
  const r = Math.min(w / 12, bar / 6);
  const colors = [[255, 95, 87], [255, 189, 46], [40, 200, 64]];
  for (let y = 0; y < bar; y++) for (let x = 0; x < w; x++) {
    const i = 4 * (y * w + x);
    const address = theme === 'browser' && x > 11 * r && x < w - r && Math.abs(y - bar / 2) < 1.7 * r;
    out.data.fill(address ? 255 : 230, i, i + 3);
    out.data[i + 3] = 255;
    for (let k = 0; k < 3; k++) {
      if (Math.hypot(x - (2 + 3 * k) * r, y - bar / 2) <= r) out.data.set(colors[k], i);
    }
  }
  return out;
}

export function reflection(img, { fraction = .4 }) {
  const { width, height, data } = img;
  const rows = Math.max(1, Math.min(height, Math.round(height * fraction)));
  const out = createImageData(width, height + rows);
  out.data.set(data);
  for (let y = 0; y < rows; y++) {
    const start = (height - 1 - y) * width * 4;
    const dest = (height + y) * width * 4;
    out.data.set(data.subarray(start, start + width * 4), dest);
    for (let i = dest + 3; i < dest + width * 4; i += 4) out.data[i] *= .48 * (1 - y / rows) ** 2;
  }
  return out;
}

export function glitch(img, { distance = 8 }) {
  const out = cloneImageData(img);
  const { width, height, data } = img;
  for (let y = 0; y < height; y++) {
    const shift = Math.round(distance * Math.sin(Math.floor(y / 7) * 17 + 1));
    for (let x = 0; x < width; x++) {
      const i = 4 * (y * width + x);
      out.data[i] = data[4 * (y * width + Math.min(width - 1, Math.max(0, x + shift)))];
      out.data[i + 2] = data[4 * (y * width + Math.min(width - 1, Math.max(0, x - shift))) + 2];
    }
  }
  return out;
}

export function heatmap(img) {
  const out = gaussianBlur(sobel(img), { radius: 5 });
  for (let i = 0; i < out.data.length; i += 4) {
    const t = Math.min(1, out.data[i] / 160);
    out.data[i] = 510 * t;
    out.data[i + 1] = 255 * (1 - Math.abs(t * 2 - 1));
    out.data[i + 2] = 255 * (1 - 2 * t);
    out.data[i + 3] = img.data[i + 3];
  }
  return out;
}

// Rasterize each path continuously, even with sparse pointer events.
export function brushEffects(img, strokes) {
  const { width, height } = img;
  const out = cloneImageData(img);
  const layers = new Map();
  for (const { kind, radius, path } of strokes) {
    const key = kind === 'mosaic' ? kind : 'blur';
    if (!layers.has(key)) layers.set(key, key === 'blur'
      ? gaussianBlur(img, { radius: 10 }) : pixelate(img, { blockSize: 16 }));
    const layer = layers.get(key).data;
    const r = Math.max(1, radius * Math.min(width, height) / 100);
    let prev = path[0];
    for (const point of path) {
      const dx = (point.x - prev.x) * width, dy = (point.y - prev.y) * height;
      const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / (.5 * r)));
      for (let n = prev === point ? 0 : 1; n <= steps; n++) {
        const cx = prev.x * width + dx * n / steps, cy = prev.y * height + dy * n / steps;
        for (let y = Math.max(0, Math.floor(cy - r)); y < Math.min(height, cy + r); y++) {
          const span = Math.sqrt(Math.max(0, r * r - (y - cy) ** 2));
          for (let x = Math.max(0, Math.ceil(cx - span)); x <= Math.min(width - 1, cx + span); x++) {
            const i = 4 * (y * width + x);
            for (let c = i; c < i + 3; c++) out.data[c] = kind === 'glass' ? layer[c] * .73 + 69 : layer[c];
          }
        }
      }
      prev = point;
    }
  }
  return out;
}
