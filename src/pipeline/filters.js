/**
 * Stylistic filters, blurs, dithering, edge detection, sharpening, denoising, and restoration.
 * Covers Módulos 6 & 7.
 */

import {
  clamp,
  clampByte,
  cloneImageData,
  createImageData,
  luminance,
  parseColor,
  sampleBilinear
} from './image-data.js';
import { contrast, duotone, saturation, sepia, temperature } from './color.js';

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildGaussianKernel1D(radius) {
  const r = Math.max(1, Math.ceil(radius));
  const sigma = Math.max(0.5, radius / 2);
  const twoSigmaSq = 2 * sigma * sigma;
  const kernel = new Float32Array(2 * r + 1);
  let sum = 0;
  for (let i = -r; i <= r; i++) {
    const w = Math.exp(-(i * i) / twoSigmaSq);
    kernel[i + r] = w;
    sum += w;
  }
  for (let i = 0; i < kernel.length; i++) kernel[i] /= sum;
  return { kernel, r };
}

/**
 * Separable 1D Gaussian blur.
 */
export function gaussianBlur(img, opts = {}) {
  const radius = typeof opts === 'number' ? opts : (opts.radius ?? 3);
  if (radius <= 0) return cloneImageData(img);

  const { width, height, data } = img;
  const { kernel, r } = buildGaussianKernel1D(radius);
  const tmp = new Float32Array(data.length);
  const out = createImageData(width, height);

  // Horizontal pass
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      let cr = 0, cg = 0, cb = 0, ca = 0;
      for (let k = -r; k <= r; k++) {
        const sx = clamp(x + k, 0, width - 1);
        const w = kernel[k + r];
        const idx = (rowOff + sx) * 4;
        cr += data[idx] * w;
        cg += data[idx + 1] * w;
        cb += data[idx + 2] * w;
        ca += data[idx + 3] * w;
      }
      const dIdx = (rowOff + x) * 4;
      tmp[dIdx] = cr;
      tmp[dIdx + 1] = cg;
      tmp[dIdx + 2] = cb;
      tmp[dIdx + 3] = ca;
    }
  }

  // Vertical pass
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let cr = 0, cg = 0, cb = 0, ca = 0;
      for (let k = -r; k <= r; k++) {
        const sy = clamp(y + k, 0, height - 1);
        const w = kernel[k + r];
        const idx = (sy * width + x) * 4;
        cr += tmp[idx] * w;
        cg += tmp[idx + 1] * w;
        cb += tmp[idx + 2] * w;
        ca += tmp[idx + 3] * w;
      }
      const dIdx = (y * width + x) * 4;
      out.data[dIdx] = clampByte(cr);
      out.data[dIdx + 1] = clampByte(cg);
      out.data[dIdx + 2] = clampByte(cb);
      out.data[dIdx + 3] = clampByte(ca);
    }
  }
  return out;
}

/**
 * Directional motion blur.
 */
export function motionBlur(img, opts = {}) {
  const { distance = 9, angle = 0 } = opts;
  const dist = Math.max(1, Math.round(distance));
  if (dist <= 1) return cloneImageData(img);

  const rad = (angle * Math.PI) / 180;
  const dx = Math.cos(rad);
  const dy = Math.sin(rad);
  const samples = dist;
  const half = (samples - 1) / 2;
  const out = createImageData(img.width, img.height);

  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let s = 0; s < samples; s++) {
        const t = s - half;
        const [sr, sg, sb, sa] = sampleBilinear(img, x + t * dx, y + t * dy);
        r += sr;
        g += sg;
        b += sb;
        a += sa;
      }
      const idx = (y * img.width + x) * 4;
      out.data[idx] = clampByte(r / samples);
      out.data[idx + 1] = clampByte(g / samples);
      out.data[idx + 2] = clampByte(b / samples);
      out.data[idx + 3] = clampByte(a / samples);
    }
  }
  return out;
}

/**
 * Radial (zoom/spin) or Tilt-Shift miniature blur.
 */
export function radialBlur(img, opts = {}) {
  const {
    amount = 10,
    mode = 'zoom', // 'zoom' | 'spin' | 'tilt-shift'
    centerX = 0.5,
    centerY = 0.5,
    focusRadius = 0.25,
    samples = 9
  } = opts;

  if (amount <= 0) return cloneImageData(img);

  if (mode === 'tilt-shift') {
    const blurred = gaussianBlur(img, { radius: Math.max(1, amount / 2) });
    const out = createImageData(img.width, img.height);
    const focusY = centerY * img.height;
    const band = Math.max(1, focusRadius * img.height);
    for (let y = 0; y < img.height; y++) {
      const mix = clamp((Math.abs(y - focusY) - band * 0.5) / band, 0, 1);
      for (let x = 0; x < img.width; x++) {
        const idx = (y * img.width + x) * 4;
        out.data[idx] = clampByte(img.data[idx] * (1 - mix) + blurred.data[idx] * mix);
        out.data[idx + 1] = clampByte(img.data[idx + 1] * (1 - mix) + blurred.data[idx + 1] * mix);
        out.data[idx + 2] = clampByte(img.data[idx + 2] * (1 - mix) + blurred.data[idx + 2] * mix);
        out.data[idx + 3] = img.data[idx + 3];
      }
    }
    return out;
  }

  const cx = centerX * img.width;
  const cy = centerY * img.height;
  const numSamples = Math.max(3, Math.round(samples));
  const out = createImageData(img.width, img.height);
  const strength = amount / 100;

  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const vx = x - cx;
      const vy = y - cy;
      let r = 0, g = 0, b = 0, a = 0;

      for (let s = 0; s < numSamples; s++) {
        const t = (s / (numSamples - 1) - 0.5) * strength;
        let sx, sy;
        if (mode === 'spin') {
          const cos = Math.cos(t);
          const sin = Math.sin(t);
          sx = cx + vx * cos - vy * sin;
          sy = cy + vx * sin + vy * cos;
        } else {
          sx = cx + vx * (1 + t);
          sy = cy + vy * (1 + t);
        }
        const [sr, sg, sb, sa] = sampleBilinear(img, sx, sy);
        r += sr;
        g += sg;
        b += sb;
        a += sa;
      }
      const idx = (y * img.width + x) * 4;
      out.data[idx] = clampByte(r / numSamples);
      out.data[idx + 1] = clampByte(g / numSamples);
      out.data[idx + 2] = clampByte(b / numSamples);
      out.data[idx + 3] = clampByte(a / numSamples);
    }
  }
  return out;
}

/**
 * Pixelate / mosaic full image or rectangular region.
 */
export function pixelate(img, opts = {}) {
  const {
    blockSize = 8,
    x = 0,
    y = 0,
    width = img.width,
    height = img.height
  } = opts;
  const bs = Math.max(1, Math.round(blockSize));
  if (bs <= 1) return cloneImageData(img);

  const out = cloneImageData(img);
  const x0 = clamp(Math.round(x), 0, img.width);
  const y0 = clamp(Math.round(y), 0, img.height);
  const x1 = clamp(Math.round(x + width), 0, img.width);
  const y1 = clamp(Math.round(y + height), 0, img.height);

  for (let by = y0; by < y1; by += bs) {
    for (let bx = x0; bx < x1; bx += bs) {
      let r = 0, g = 0, b = 0, a = 0, count = 0;
      const maxY = Math.min(by + bs, y1);
      const maxX = Math.min(bx + bs, x1);
      for (let py = by; py < maxY; py++) {
        for (let px = bx; px < maxX; px++) {
          const idx = (py * img.width + px) * 4;
          r += img.data[idx];
          g += img.data[idx + 1];
          b += img.data[idx + 2];
          a += img.data[idx + 3];
          count++;
        }
      }
      r = clampByte(r / count);
      g = clampByte(g / count);
      b = clampByte(b / count);
      a = clampByte(a / count);
      for (let py = by; py < maxY; py++) {
        for (let px = bx; px < maxX; px++) {
          const idx = (py * img.width + px) * 4;
          out.data[idx] = r;
          out.data[idx + 1] = g;
          out.data[idx + 2] = b;
          out.data[idx + 3] = a;
        }
      }
    }
  }
  return out;
}

/**
 * Censor a rectangular region using either 'pixelate' or 'blur'.
 */
export function censorRegion(img, opts = {}) {
  const {
    x = 0,
    y = 0,
    width = img.width,
    height = img.height,
    mode = 'pixelate',
    strength = 10
  } = opts;
  if (mode === 'blur') {
    const blurred = gaussianBlur(img, { radius: strength });
    const out = cloneImageData(img);
    const x0 = clamp(Math.round(x), 0, img.width);
    const y0 = clamp(Math.round(y), 0, img.height);
    const x1 = clamp(Math.round(x + width), 0, img.width);
    const y1 = clamp(Math.round(y + height), 0, img.height);
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        const idx = (py * img.width + px) * 4;
        out.data[idx] = blurred.data[idx];
        out.data[idx + 1] = blurred.data[idx + 1];
        out.data[idx + 2] = blurred.data[idx + 2];
        out.data[idx + 3] = blurred.data[idx + 3];
      }
    }
    return out;
  }
  return pixelate(img, { x, y, width, height, blockSize: strength });
}

/**
 * Configurable vignette effect.
 */
export function vignette(img, opts = {}) {
  const {
    intensity = 0.5,
    radius = 0.75,
    softness = 0.45,
    color = [0, 0, 0, 255]
  } = opts;
  const vc = parseColor(color);
  const out = cloneImageData(img);
  const cx = img.width / 2;
  const cy = img.height / 2;
  const maxDist = Math.hypot(cx, cy) || 1;
  const soft = Math.max(0.01, softness);

  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const dist = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / maxDist;
      const t = clamp((dist - (radius - soft)) / soft, 0, 1);
      const smooth = t * t * (3 - 2 * t) * clamp(intensity, 0, 1);
      const idx = (y * img.width + x) * 4;
      out.data[idx] = clampByte(out.data[idx] * (1 - smooth) + vc[0] * smooth);
      out.data[idx + 1] = clampByte(out.data[idx + 1] * (1 - smooth) + vc[1] * smooth);
      out.data[idx + 2] = clampByte(out.data[idx + 2] * (1 - smooth) + vc[2] * smooth);
    }
  }
  return out;
}

/**
 * Analog film grain with deterministic seed and configurable grain size.
 */
export function filmGrain(img, opts = {}) {
  const {
    amount = 20,
    size = 1,
    monochrome = true,
    seed = 42
  } = opts;
  const rand = mulberry32(seed);
  const gs = Math.max(1, Math.round(size));
  const gw = Math.ceil(img.width / gs);
  const gh = Math.ceil(img.height / gs);
  const noise = new Float32Array(gw * gh * 3);

  for (let i = 0; i < gw * gh; i++) {
    if (monochrome) {
      const n = (rand() + rand() - 1) * amount;
      noise[i * 3] = n;
      noise[i * 3 + 1] = n;
      noise[i * 3 + 2] = n;
    } else {
      noise[i * 3] = (rand() + rand() - 1) * amount;
      noise[i * 3 + 1] = (rand() + rand() - 1) * amount;
      noise[i * 3 + 2] = (rand() + rand() - 1) * amount;
    }
  }

  const out = cloneImageData(img);
  for (let y = 0; y < img.height; y++) {
    const gy = Math.floor(y / gs);
    for (let x = 0; x < img.width; x++) {
      const gx = Math.floor(x / gs);
      const nIdx = (gy * gw + gx) * 3;
      const idx = (y * img.width + x) * 4;
      out.data[idx] = clampByte(out.data[idx] + noise[nIdx]);
      out.data[idx + 1] = clampByte(out.data[idx + 1] + noise[nIdx + 1]);
      out.data[idx + 2] = clampByte(out.data[idx + 2] + noise[nIdx + 2]);
    }
  }
  return out;
}

/**
 * Stylized chromatic aberration (RGB channel offset).
 */
export function chromaticAberration(img, opts = {}) {
  const { offsetX = 3, offsetY = 0 } = opts;
  const out = cloneImageData(img);
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const idx = (y * img.width + x) * 4;
      const [rr] = sampleBilinear(img, x + offsetX, y + offsetY);
      const [, , bb] = sampleBilinear(img, x - offsetX, y - offsetY);
      out.data[idx] = clampByte(rr);
      out.data[idx + 2] = clampByte(bb);
    }
  }
  return out;
}

/**
 * Newspaper halftone screen filter.
 */
export function halftone(img, opts = {}) {
  const {
    dotSize = 6,
    angle = 45,
    color = '#000000',
    background = '#ffffff'
  } = opts;
  const fg = parseColor(color);
  const bg = parseColor(background);
  const cell = Math.max(2, dotSize);
  const rad = (angle * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const out = createImageData(img.width, img.height);

  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      // Rotate into halftone grid space
      const gx = x * cos + y * sin;
      const gy = -x * sin + y * cos;
      const cx = (Math.floor(gx / cell) + 0.5) * cell;
      const cy = (Math.floor(gy / cell) + 0.5) * cell;

      // Inverse rotate cell center back to image space
      const sx = clamp(cx * cos - cy * sin, 0, img.width - 1);
      const sy = clamp(cx * sin + cy * cos, 0, img.height - 1);
      const [sr, sg, sb, sa] = sampleBilinear(img, sx, sy);
      const darkness = 1 - luminance(sr, sg, sb) / 255;

      const maxR = cell * 0.7071;
      const dotR = Math.sqrt(darkness) * maxR;
      const dist = Math.hypot(gx - cx, gy - cy);
      const idx = (y * img.width + x) * 4;

      if (dist <= dotR) {
        out.data[idx] = fg[0];
        out.data[idx + 1] = fg[1];
        out.data[idx + 2] = fg[2];
        out.data[idx + 3] = clampByte(sa);
      } else {
        out.data[idx] = bg[0];
        out.data[idx + 1] = bg[1];
        out.data[idx + 2] = bg[2];
        out.data[idx + 3] = clampByte(sa);
      }
    }
  }
  return out;
}

const BAYER_4X4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5]
];

/**
 * Artistic / quantization dithering: 'floyd-steinberg' | 'atkinson' | 'bayer4x4' | 'sierra'.
 */
export function dither(img, opts = {}) {
  const {
    algorithm = 'atkinson',
    levels = 2,
    monochrome = false
  } = opts;
  const lv = Math.max(2, Math.round(levels));
  const step = 255 / (lv - 1);
  const quant = (v) => Math.round(clamp(v, 0, 255) / step) * step;

  const { width, height } = img;
  const out = cloneImageData(img);

  if (monochrome) {
    for (let i = 0; i < out.data.length; i += 4) {
      const g = luminance(out.data[i], out.data[i + 1], out.data[i + 2]);
      out.data[i] = g;
      out.data[i + 1] = g;
      out.data[i + 2] = g;
    }
  }

  if (algorithm === 'bayer4x4') {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const thresholdShift = (BAYER_4X4[y & 3][x & 3] / 16 - 0.5) * step;
        const idx = (y * width + x) * 4;
        out.data[idx] = clampByte(quant(out.data[idx] + thresholdShift));
        out.data[idx + 1] = clampByte(quant(out.data[idx + 1] + thresholdShift));
        out.data[idx + 2] = clampByte(quant(out.data[idx + 2] + thresholdShift));
      }
    }
    return out;
  }

  const buf = new Float32Array(out.data.length);
  for (let i = 0; i < out.data.length; i++) buf[i] = out.data[i];

  const kernels = {
    'floyd-steinberg': [
      [1, 0, 7 / 16],
      [-1, 1, 3 / 16],
      [0, 1, 5 / 16],
      [1, 1, 1 / 16]
    ],
    atkinson: [
      [1, 0, 1 / 8],
      [2, 0, 1 / 8],
      [-1, 1, 1 / 8],
      [0, 1, 1 / 8],
      [1, 1, 1 / 8],
      [0, 2, 1 / 8]
    ],
    sierra: [
      [1, 0, 5 / 32],
      [2, 0, 3 / 32],
      [-2, 1, 2 / 32],
      [-1, 1, 4 / 32],
      [0, 1, 5 / 32],
      [1, 1, 4 / 32],
      [2, 1, 2 / 32],
      [-1, 2, 2 / 32],
      [0, 2, 3 / 32],
      [1, 2, 2 / 32]
    ]
  };
  const taps = kernels[algorithm] || kernels['floyd-steinberg'];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) {
        const oldVal = buf[idx + c];
        const newVal = quant(oldVal);
        buf[idx + c] = newVal;
        out.data[idx + c] = clampByte(newVal);
        const err = oldVal - newVal;
        for (const [dx, dy, w] of taps) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
            buf[(ny * width + nx) * 4 + c] += err * w;
          }
        }
      }
    }
  }
  return out;
}

/**
 * Sobel edge detection (and optional pencil-sketch inversion).
 */
export function sobel(img, opts = {}) {
  const { invert = false, threshold: cutoff = 0 } = opts;
  const { width, height, data } = img;
  const lum = new Float32Array(width * height);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    lum[p] = luminance(data[i], data[i + 1], data[i + 2]);
  }

  const out = createImageData(width, height);
  const getL = (x, y) => lum[clamp(y, 0, height - 1) * width + clamp(x, 0, width - 1)];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const gx =
        -getL(x - 1, y - 1) + getL(x + 1, y - 1) +
        -2 * getL(x - 1, y) + 2 * getL(x + 1, y) +
        -getL(x - 1, y + 1) + getL(x + 1, y + 1);
      const gy =
        -getL(x - 1, y - 1) - 2 * getL(x, y - 1) - getL(x + 1, y - 1) +
        getL(x - 1, y + 1) + 2 * getL(x, y + 1) + getL(x + 1, y + 1);
      let mag = Math.hypot(gx, gy);
      if (cutoff > 0 && mag < cutoff) mag = 0;
      let val = clampByte(mag);
      if (invert) val = 255 - val;
      const idx = (y * width + x) * 4;
      out.data[idx] = val;
      out.data[idx + 1] = val;
      out.data[idx + 2] = val;
      out.data[idx + 3] = data[idx + 3];
    }
  }
  return out;
}

/**
 * Emboss relief filter.
 */
export function emboss(img, opts = {}) {
  const { strength = 1, bias = 128 } = opts;
  const { width, height, data } = img;
  const out = createImageData(width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const tl = (clamp(y - 1, 0, height - 1) * width + clamp(x - 1, 0, width - 1)) * 4;
      const br = (clamp(y + 1, 0, height - 1) * width + clamp(x + 1, 0, width - 1)) * 4;
      const idx = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) {
        out.data[idx + c] = clampByte((data[br + c] - data[tl + c]) * strength + bias);
      }
      out.data[idx + 3] = data[idx + 3];
    }
  }
  return out;
}

/**
 * Soft bloom / glow on highlights.
 */
export function bloom(img, opts = {}) {
  const { threshold = 200, radius = 6, intensity = 0.6 } = opts;
  const bright = createImageData(img.width, img.height);
  for (let i = 0; i < img.data.length; i += 4) {
    const l = luminance(img.data[i], img.data[i + 1], img.data[i + 2]);
    if (l >= threshold) {
      bright.data[i] = img.data[i];
      bright.data[i + 1] = img.data[i + 1];
      bright.data[i + 2] = img.data[i + 2];
      bright.data[i + 3] = 255;
    }
  }
  const blurred = gaussianBlur(bright, { radius });
  const out = cloneImageData(img);
  for (let i = 0; i < out.data.length; i += 4) {
    out.data[i] = clampByte(out.data[i] + blurred.data[i] * intensity);
    out.data[i + 1] = clampByte(out.data[i + 1] + blurred.data[i + 1] * intensity);
    out.data[i + 2] = clampByte(out.data[i + 2] + blurred.data[i + 2] * intensity);
  }
  return out;
}

/**
 * Retro CRT scanlines.
 */
export function crtScanlines(img, opts = {}) {
  const { spacing = 2, opacity = 0.3 } = opts;
  const out = cloneImageData(img);
  const mult = 1 - clamp(opacity, 0, 1);
  const step = Math.max(2, Math.round(spacing));
  for (let y = 0; y < img.height; y++) {
    if (y % step === 0) {
      for (let x = 0; x < img.width; x++) {
        const idx = (y * img.width + x) * 4;
        out.data[idx] = clampByte(out.data[idx] * mult);
        out.data[idx + 1] = clampByte(out.data[idx + 1] * mult);
        out.data[idx + 2] = clampByte(out.data[idx + 2] * mult);
      }
    }
  }
  return out;
}

/**
 * Accessibility color-blindness simulation ('protanopia' | 'deuteranopia' | 'tritanopia').
 */
export function colorBlindness(img, type = 'protanopia') {
  const matrices = {
    protanopia: [
      [0.56667, 0.43333, 0],
      [0.55833, 0.44167, 0],
      [0, 0.24167, 0.75833]
    ],
    deuteranopia: [
      [0.625, 0.375, 0],
      [0.7, 0.3, 0],
      [0, 0.3, 0.7]
    ],
    tritanopia: [
      [0.95, 0.05, 0],
      [0, 0.43333, 0.56667],
      [0, 0.475, 0.525]
    ]
  };
  const m = matrices[type] || matrices.protanopia;
  const out = cloneImageData(img);
  const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    d[i] = clampByte(r * m[0][0] + g * m[0][1] + b * m[0][2]);
    d[i + 1] = clampByte(r * m[1][0] + g * m[1][1] + b * m[1][2]);
    d[i + 2] = clampByte(r * m[2][0] + g * m[2][1] + b * m[2][2]);
  }
  return out;
}

/**
 * Photographic style presets ('cinematic' | 'vintage' | 'portra' | 'noir' | 'pastel' | 'cyberpunk').
 */
export function filterPreset(img, preset = 'cinematic') {
  switch (preset) {
    case 'vintage':
      return vignette(sepia(contrast(img, 10), 0.45), { intensity: 0.35 });
    case 'portra':
      return saturation(temperature(contrast(img, 6), 15), -8);
    case 'noir':
      return vignette(contrast(saturation(img, -100), 35), { intensity: 0.4 });
    case 'pastel':
      return saturation(contrast(img, -15), -20);
    case 'cyberpunk':
      return duotone(contrast(img, 25), { shadowColor: '#120458', highlightColor: '#ff00a0', intensity: 0.45 });
    case 'cinematic':
    default:
      return vignette(contrast(temperature(img, -10), 18), { intensity: 0.3 });
  }
}

/**
 * Unsharp Mask (amount in 0..5 or percentage 0..500, radius in px, threshold in 0..255).
 */
export function unsharpMask(img, opts = {}) {
  const {
    amount = 1.0,
    radius = 1.5,
    threshold = 2
  } = opts;
  const amt = amount > 10 ? amount / 100 : amount;
  if (amt <= 0 || radius <= 0) return cloneImageData(img);

  const blurred = gaussianBlur(img, { radius });
  const out = cloneImageData(img);
  for (let i = 0; i < out.data.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      const diff = img.data[i + c] - blurred.data[i + c];
      if (Math.abs(diff) >= threshold) {
        out.data[i + c] = clampByte(img.data[i + c] + diff * amt);
      }
    }
  }
  return out;
}

/**
 * High-pass microcontrast / clarity enhancer.
 */
export function highPass(img, opts = {}) {
  const { radius = 3, strength = 0.5 } = opts;
  const blurred = gaussianBlur(img, { radius });
  const out = cloneImageData(img);
  for (let i = 0; i < out.data.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      const detail = img.data[i + c] - blurred.data[i + c];
      out.data[i + c] = clampByte(img.data[i + c] + detail * strength);
    }
  }
  return out;
}

/**
 * Edge-preserving Bilateral Filter for luminance/chroma noise reduction,
 * plus optional median mode for salt-and-pepper scanner dust.
 */
export function denoise(img, opts = {}) {
  const {
    mode = 'bilateral', // 'bilateral' | 'median'
    radius = 2,
    spatialSigma = 2.0,
    colorSigma = 25.0
  } = opts;

  const r = clamp(Math.round(radius), 1, 5);
  const { width, height, data } = img;
  const out = createImageData(width, height);

  if (mode === 'median') {
    const winSize = (2 * r + 1) ** 2;
    const rs = new Uint8Array(winSize);
    const gs = new Uint8Array(winSize);
    const bs = new Uint8Array(winSize);
    const mid = winSize >> 1;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let k = 0;
        for (let dy = -r; dy <= r; dy++) {
          const sy = clamp(y + dy, 0, height - 1);
          for (let dx = -r; dx <= r; dx++) {
            const sx = clamp(x + dx, 0, width - 1);
            const idx = (sy * width + sx) * 4;
            rs[k] = data[idx];
            gs[k] = data[idx + 1];
            bs[k] = data[idx + 2];
            k++;
          }
        }
        rs.sort();
        gs.sort();
        bs.sort();
        const dIdx = (y * width + x) * 4;
        out.data[dIdx] = rs[mid];
        out.data[dIdx + 1] = gs[mid];
        out.data[dIdx + 2] = bs[mid];
        out.data[dIdx + 3] = data[dIdx + 3];
      }
    }
    return out;
  }

  const twoSpatialSq = 2 * spatialSigma * spatialSigma;
  const twoColorSq = 2 * colorSigma * colorSigma;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const cIdx = (y * width + x) * 4;
      const cr = data[cIdx], cg = data[cIdx + 1], cb = data[cIdx + 2];
      let sr = 0, sg = 0, sb = 0, wSum = 0;

      for (let dy = -r; dy <= r; dy++) {
        const sy = clamp(y + dy, 0, height - 1);
        for (let dx = -r; dx <= r; dx++) {
          const sx = clamp(x + dx, 0, width - 1);
          const nIdx = (sy * width + sx) * 4;
          const nr = data[nIdx], ng = data[nIdx + 1], nb = data[nIdx + 2];
          const spatialDistSq = dx * dx + dy * dy;
          const colorDistSq = ((nr - cr) ** 2 + (ng - cg) ** 2 + (nb - cb) ** 2) / 3;
          const w = Math.exp(-spatialDistSq / twoSpatialSq - colorDistSq / twoColorSq);
          sr += nr * w;
          sg += ng * w;
          sb += nb * w;
          wSum += w;
        }
      }
      out.data[cIdx] = clampByte(sr / wSum);
      out.data[cIdx + 1] = clampByte(sg / wSum);
      out.data[cIdx + 2] = clampByte(sb / wSum);
      out.data[cIdx + 3] = data[cIdx + 3];
    }
  }
  return out;
}

/**
 * JPEG 8x8 block artifact removal (deblocking filter across block boundaries).
 */
export function deblock(img, opts = {}) {
  const { blockSize = 8, strength = 0.5, maxDelta = 36 } = opts;
  const bs = Math.max(4, Math.round(blockSize));
  const s = clamp(strength, 0, 1);
  const out = cloneImageData(img);
  const { width, height } = out;
  const d = out.data;

  // Vertical block boundaries (x = k * bs)
  for (let bx = bs; bx < width - 1; bx += bs) {
    for (let y = 0; y < height; y++) {
      const p0 = (y * width + (bx - 1)) * 4;
      const q0 = (y * width + bx) * 4;
      const p1 = (y * width + Math.max(0, bx - 2)) * 4;
      const q1 = (y * width + Math.min(width - 1, bx + 1)) * 4;
      for (let c = 0; c < 3; c++) {
        const diff = q0_val(d, q0 + c) - q0_val(d, p0 + c);
        if (Math.abs(diff) < maxDelta) {
          const adj = clamp(((d[p1 + c] - d[q1 + c]) + 4 * diff) / 8, -Math.abs(diff) / 2, Math.abs(diff) / 2) * s;
          d[p0 + c] = clampByte(d[p0 + c] + adj);
          d[q0 + c] = clampByte(d[q0 + c] - adj);
        }
      }
    }
  }

  // Horizontal block boundaries (y = k * bs)
  for (let by = bs; by < height - 1; by += bs) {
    for (let x = 0; x < width; x++) {
      const p0 = ((by - 1) * width + x) * 4;
      const q0 = (by * width + x) * 4;
      const p1 = (Math.max(0, by - 2) * width + x) * 4;
      const q1 = (Math.min(height - 1, by + 1) * width + x) * 4;
      for (let c = 0; c < 3; c++) {
        const diff = d[q0 + c] - d[p0 + c];
        if (Math.abs(diff) < maxDelta) {
          const adj = clamp(((d[p1 + c] - d[q1 + c]) + 4 * diff) / 8, -Math.abs(diff) / 2, Math.abs(diff) / 2) * s;
          d[p0 + c] = clampByte(d[p0 + c] + adj);
          d[q0 + c] = clampByte(d[q0 + c] - adj);
        }
      }
    }
  }
  return out;
}

function q0_val(arr, idx) {
  return arr[idx];
}

/**
 * Restore scanned document: divides by local background illumination estimate for clean white paper
 * and sharpens dark text ink.
 */
export function restoreScannedDoc(img, opts = {}) {
  const {
    bgRadius = 8,
    whiteClip = 0.92,
    blackClip = 0.25,
    binarize = false
  } = opts;

  const bgEstimate = gaussianBlur(img, { radius: bgRadius });
  const out = createImageData(img.width, img.height);
  const span = Math.max(0.05, whiteClip - blackClip);

  for (let i = 0; i < img.data.length; i += 4) {
    const fgLum = luminance(img.data[i], img.data[i + 1], img.data[i + 2]);
    const bgLum = Math.max(32, luminance(bgEstimate.data[i], bgEstimate.data[i + 1], bgEstimate.data[i + 2]));
    const ratio = fgLum / bgLum; // ~1.0 on paper, <0.6 on ink
    let norm = clamp((ratio - blackClip) / span, 0, 1);
    if (binarize) norm = norm >= 0.5 ? 1 : 0;
    const v = clampByte(norm * 255);
    out.data[i] = v;
    out.data[i + 1] = v;
    out.data[i + 2] = v;
    out.data[i + 3] = img.data[i + 3];
  }
  return out;
}

/**
 * Fix gradient banding by adding subtle zero-mean micro-dither.
 */
export function deband(img, opts = {}) {
  const { strength = 2.0, seed = 1337 } = opts;
  return filmGrain(img, { amount: strength, size: 1, monochrome: false, seed });
}
