/**
 * Core ImageData helpers, color parsing, and pixel sampling utilities.
 * Works identically in browser (DOM/Worker ImageData) and Node.js tests.
 */

const NAMED_COLORS = {
  transparent: [0, 0, 0, 0],
  black: [0, 0, 0, 255],
  white: [255, 255, 255, 255],
  red: [255, 0, 0, 255],
  green: [0, 128, 0, 255],
  blue: [0, 0, 255, 255],
  yellow: [255, 255, 0, 255],
  cyan: [0, 255, 255, 255],
  magenta: [255, 0, 255, 255],
  gray: [128, 128, 128, 255],
  grey: [128, 128, 128, 255]
};

/**
 * Clamp a numeric value between min and max.
 * @param {number} v
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

/**
 * Clamp and round a value to an integer byte [0, 255].
 * @param {number} v
 * @returns {number}
 */
export function clampByte(v) {
  if (v <= 0) return 0;
  if (v >= 255) return 255;
  return (v + 0.5) | 0;
}

/**
 * Create an ImageData-compatible object.
 * Uses native globalThis.ImageData when available, otherwise returns a plain object.
 * @param {number} width
 * @param {number} height
 * @param {Uint8ClampedArray} [data]
 * @returns {{ width: number, height: number, data: Uint8ClampedArray }}
 */
export function createImageData(width, height, data) {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const buf = data instanceof Uint8ClampedArray
    ? data
    : new Uint8ClampedArray(w * h * 4);

  if (typeof globalThis.ImageData === 'function') {
    try {
      return new globalThis.ImageData(buf, w, h);
    } catch {
      // Fallback if environment ImageData constructor rejects detached/custom buffers
    }
  }
  return { width: w, height: h, data: buf };
}

/**
 * Clone an ImageData-compatible object.
 * @param {{ width: number, height: number, data: Uint8ClampedArray }} img
 * @returns {{ width: number, height: number, data: Uint8ClampedArray }}
 */
export function cloneImageData(img) {
  return createImageData(img.width, img.height, new Uint8ClampedArray(img.data));
}

/**
 * Parse a color string or RGBA array into [r, g, b, a] (0..255).
 * @param {string | number[] | { r: number, g: number, b: number, a?: number }} color
 * @returns {[number, number, number, number]}
 */
export function parseColor(color) {
  if (!color) return [0, 0, 0, 255];
  if (Array.isArray(color)) {
    return [
      clampByte(color[0] ?? 0),
      clampByte(color[1] ?? 0),
      clampByte(color[2] ?? 0),
      clampByte(color[3] ?? 255)
    ];
  }
  if (typeof color === 'object') {
    return [
      clampByte(color.r ?? 0),
      clampByte(color.g ?? 0),
      clampByte(color.b ?? 0),
      clampByte(color.a ?? 255)
    ];
  }
  const str = String(color).trim().toLowerCase();
  if (NAMED_COLORS[str]) return [...NAMED_COLORS[str]];

  if (str.startsWith('#')) {
    const hex = str.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      const r = parseInt(hex[0] + hex[0], 16);
      const g = parseInt(hex[1] + hex[1], 16);
      const b = parseInt(hex[2] + hex[2], 16);
      const a = hex.length === 4 ? parseInt(hex[3] + hex[3], 16) : 255;
      return [r, g, b, a];
    }
    if (hex.length === 6 || hex.length === 8) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) : 255;
      return [r, g, b, a];
    }
  }

  const rgbaMatch = str.match(/^rgba?\(\s*([^)]+)\s*\)$/);
  if (rgbaMatch) {
    const parts = rgbaMatch[1].split(/[,\s/]+/).filter(Boolean).map(Number);
    const r = clampByte(parts[0] ?? 0);
    const g = clampByte(parts[1] ?? 0);
    const b = clampByte(parts[2] ?? 0);
    const aRaw = parts[3];
    const a = aRaw === undefined ? 255 : (aRaw <= 1 ? clampByte(aRaw * 255) : clampByte(aRaw));
    return [r, g, b, a];
  }

  return [0, 0, 0, 255];
}

/**
 * Rec.709 relative luminance in [0, 255].
 * @param {number} r
 * @param {number} g
 * @param {number} b
 * @returns {number}
 */
export function luminance(r, g, b) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Convert RGB (0..255) to HSL (h in 0..360, s in 0..1, l in 0..1).
 * @param {number} r
 * @param {number} g
 * @param {number} b
 * @returns {[number, number, number]}
 */
export function rgbToHsl(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
  else if (max === gn) h = ((bn - rn) / d + 2) * 60;
  else h = ((rn - gn) / d + 4) * 60;
  return [h, s, l];
}

/**
 * Convert HSL (h in 0..360, s in 0..1, l in 0..1) to RGB (0..255).
 * @param {number} h
 * @param {number} s
 * @param {number} l
 * @returns {[number, number, number]}
 */
export function hslToRgb(h, s, l) {
  if (s <= 0) {
    const v = clampByte(l * 255);
    return [v, v, v];
  }
  const hn = (((h % 360) + 360) % 360) / 360;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue2rgb = (t) => {
    let tn = t;
    if (tn < 0) tn += 1;
    if (tn > 1) tn -= 1;
    if (tn < 1 / 6) return p + (q - p) * 6 * tn;
    if (tn < 1 / 2) return q;
    if (tn < 2 / 3) return p + (q - p) * (2 / 3 - tn) * 6;
    return p;
  };
  return [
    clampByte(hue2rgb(hn + 1 / 3) * 255),
    clampByte(hue2rgb(hn) * 255),
    clampByte(hue2rgb(hn - 1 / 3) * 255)
  ];
}

/**
 * Nearest-neighbor pixel sample, clamped to image bounds.
 * @param {{ width: number, height: number, data: Uint8ClampedArray }} img
 * @param {number} x
 * @param {number} y
 * @returns {[number, number, number, number]}
 */
export function sampleNearest(img, x, y) {
  const ix = clamp(Math.round(x), 0, img.width - 1);
  const iy = clamp(Math.round(y), 0, img.height - 1);
  const idx = (iy * img.width + ix) * 4;
  return [img.data[idx], img.data[idx + 1], img.data[idx + 2], img.data[idx + 3]];
}

/**
 * Bilinear pixel sample, clamped to image bounds.
 * @param {{ width: number, height: number, data: Uint8ClampedArray }} img
 * @param {number} x
 * @param {number} y
 * @returns {[number, number, number, number]}
 */
export function sampleBilinear(img, x, y) {
  const { width, height, data } = img;
  x = clamp(x, 0, width - 1);
  y = clamp(y, 0, height - 1);
  const x0 = Math.floor(x);
  const y0 = clamp(Math.floor(y), 0, height - 1);
  const x1 = clamp(x0 + 1, 0, width - 1);
  const y1 = clamp(y0 + 1, 0, height - 1);
  const fx = clamp(x - Math.floor(x), 0, 1);
  const fy = clamp(y - Math.floor(y), 0, 1);

  const i00 = (y0 * width + x0) * 4;
  const i10 = (y0 * width + x1) * 4;
  const i01 = (y1 * width + x0) * 4;
  const i11 = (y1 * width + x1) * 4;

  const w00 = (1 - fx) * (1 - fy);
  const w10 = fx * (1 - fy);
  const w01 = (1 - fx) * fy;
  const w11 = fx * fy;

  return [
    data[i00] * w00 + data[i10] * w10 + data[i01] * w01 + data[i11] * w11,
    data[i00 + 1] * w00 + data[i10 + 1] * w10 + data[i01 + 1] * w01 + data[i11 + 1] * w11,
    data[i00 + 2] * w00 + data[i10 + 2] * w10 + data[i01 + 2] * w01 + data[i11 + 2] * w11,
    data[i00 + 3] * w00 + data[i10 + 3] * w10 + data[i01 + 3] * w01 + data[i11 + 3] * w11
  ];
}

function cubicWeight(t) {
  const a = -0.5;
  const absT = Math.abs(t);
  if (absT <= 1) return (a + 2) * absT ** 3 - (a + 3) * absT ** 2 + 1;
  if (absT < 2) return a * absT ** 3 - 5 * a * absT ** 2 + 8 * a * absT - 4 * a;
  return 0;
}

/**
 * Bicubic (Catmull-Rom) pixel sample, clamped to image bounds.
 * @param {{ width: number, height: number, data: Uint8ClampedArray }} img
 * @param {number} x
 * @param {number} y
 * @returns {[number, number, number, number]}
 */
export function sampleBicubic(img, x, y) {
  const { width, height, data } = img;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;

  let r = 0, g = 0, b = 0, a = 0;
  for (let m = -1; m <= 2; m++) {
    const wy = cubicWeight(fy - m);
    const sy = clamp(iy + m, 0, height - 1);
    for (let n = -1; n <= 2; n++) {
      const w = wy * cubicWeight(fx - n);
      const sx = clamp(ix + n, 0, width - 1);
      const idx = (sy * width + sx) * 4;
      r += data[idx] * w;
      g += data[idx + 1] * w;
      b += data[idx + 2] * w;
      a += data[idx + 3] * w;
    }
  }
  return [clampByte(r), clampByte(g), clampByte(b), clampByte(a)];
}

/**
 * Create a Canvas2D context if running in a browser/OffscreenCanvas environment.
 * Returns null in headless Node without canvas support.
 * @param {number} width
 * @param {number} height
 * @returns {{ canvas: any, ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D } | null}
 */
export function createCanvas2D(width, height) {
  if (typeof globalThis.OffscreenCanvas === 'function') {
    const canvas = new globalThis.OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (ctx) return { canvas, ctx };
  }
  if (typeof globalThis.document?.createElement === 'function') {
    const canvas = globalThis.document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx) return { canvas, ctx };
  }
  return null;
}

/**
 * Convert a Canvas to ImageData.
 * @param {HTMLCanvasElement | OffscreenCanvas} canvas
 * @returns {ImageData}
 */
export function canvasToImageData(canvas) {
  const ctx = canvas.getContext('2d');
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

/**
 * Draw ImageData onto a new Canvas (browser/OffscreenCanvas).
 * @param {{ width: number, height: number, data: Uint8ClampedArray }} img
 * @returns {HTMLCanvasElement | OffscreenCanvas | null}
 */
export function imageDataToCanvas(img) {
  const pair = createCanvas2D(img.width, img.height);
  if (!pair) return null;
  const nativeData = createImageData(img.width, img.height, img.data);
  pair.ctx.putImageData(nativeData, 0, 0);
  return pair.canvas;
}
