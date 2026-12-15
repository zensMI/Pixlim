/**
 * Transparency, background removal, masks, morphology, outlines, and blending operations.
 * Covers Módulo 8.
 */

import {
  clamp,
  clampByte,
  cloneImageData,
  createImageData,
  luminance,
  parseColor
} from './image-data.js';
import { gaussianBlur } from './filters.js';

function colorDistance(r1, g1, b1, r2, g2, b2) {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

/**
 * Chroma Key: remove a solid background color with tolerance, soft feather ramp, and optional spill suppression.
 */
export function chromaKey(img, opts = {}) {
  const {
    keyColor = '#00ff00',
    tolerance = 45,
    feather = 20,
    spillSuppression = 0.5
  } = opts;
  const [kr, kg, kb] = parseColor(keyColor);
  const out = cloneImageData(img);
  const d = out.data;
  const tol = Math.max(0, tolerance);
  const ramp = Math.max(1, feather);

  for (let i = 0; i < d.length; i += 4) {
    const dist = colorDistance(d[i], d[i + 1], d[i + 2], kr, kg, kb);
    if (dist <= tol) {
      d[i + 3] = 0;
    } else if (dist < tol + ramp) {
      const alphaFactor = (dist - tol) / ramp;
      d[i + 3] = clampByte(d[i + 3] * alphaFactor);
      if (spillSuppression > 0) {
        const lum = luminance(d[i], d[i + 1], d[i + 2]);
        const mix = (1 - alphaFactor) * clamp(spillSuppression, 0, 1);
        d[i] = clampByte(d[i] * (1 - mix) + lum * mix);
        d[i + 1] = clampByte(d[i + 1] * (1 - mix) + lum * mix);
        d[i + 2] = clampByte(d[i + 2] * (1 - mix) + lum * mix);
      }
    }
  }
  return out;
}

/**
 * Magic Wand background removal by seed coordinate (x, y) using BFS flood-fill (or non-contiguous global match).
 */
export function magicWand(img, opts = {}) {
  const {
    x = 0,
    y = 0,
    tolerance = 32,
    contiguous = true,
    feather = 0
  } = opts;

  const { width, height, data } = img;
  const sx = clamp(Math.round(x), 0, width - 1);
  const sy = clamp(Math.round(y), 0, height - 1);
  const seedIdx = (sy * width + sx) * 4;
  const sr = data[seedIdx], sg = data[seedIdx + 1], sb = data[seedIdx + 2];

  const out = cloneImageData(img);
  const total = width * height;
  const visited = new Uint8Array(total);

  if (!contiguous) {
    for (let p = 0; p < total; p++) {
      const idx = p * 4;
      if (colorDistance(data[idx], data[idx + 1], data[idx + 2], sr, sg, sb) <= tolerance) {
        out.data[idx + 3] = 0;
      }
    }
    return feather > 0 ? featherAlpha(out, { radius: feather }) : out;
  }

  const queue = new Int32Array(total);
  let head = 0, tail = 0;
  const startP = sy * width + sx;
  visited[startP] = 1;
  queue[tail++] = startP;

  while (head < tail) {
    const p = queue[head++];
    const idx = p * 4;
    out.data[idx + 3] = 0;

    const px = p % width;
    const py = (p - px) / width;

    const neighbors = [];
    if (px > 0) neighbors.push(p - 1);
    if (px < width - 1) neighbors.push(p + 1);
    if (py > 0) neighbors.push(p - width);
    if (py < height - 1) neighbors.push(p + width);

    for (let n = 0; n < neighbors.length; n++) {
      const np = neighbors[n];
      if (visited[np]) continue;
      visited[np] = 1;
      const nIdx = np * 4;
      if (colorDistance(data[nIdx], data[nIdx + 1], data[nIdx + 2], sr, sg, sb) <= tolerance) {
        queue[tail++] = np;
      }
    }
  }

  return feather > 0 ? featherAlpha(out, { radius: feather }) : out;
}

/**
 * Convert white background (product shots, scanned signatures, logos) into clean transparency.
 */
export function removeWhiteBackground(img, opts = {}) {
  const { threshold = 240, feather = 25 } = opts;
  const out = cloneImageData(img);
  const d = out.data;
  const ramp = Math.max(1, feather);

  for (let i = 0; i < d.length; i += 4) {
    const minCh = Math.min(d[i], d[i + 1], d[i + 2]);
    if (minCh >= threshold) {
      d[i + 3] = 0;
    } else if (minCh > threshold - ramp) {
      const factor = (threshold - minCh) / ramp;
      d[i + 3] = clampByte(d[i + 3] * factor);
    }
  }
  return out;
}

/**
 * Replace transparent background with a solid color, linear gradient, or background ImageData.
 */
export function replaceTransparency(img, opts = {}) {
  const {
    color = '#ffffff',
    gradient = null, // { from: '#fff', to: '#000', direction: 'vertical' | 'horizontal' }
    backgroundImage = null
  } = opts;

  const { width, height } = img;
  const out = createImageData(width, height);
  const solid = parseColor(color);
  const gFrom = gradient ? parseColor(gradient.from) : null;
  const gTo = gradient ? parseColor(gradient.to) : null;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      let br = solid[0], bg = solid[1], bb = solid[2], ba = solid[3];

      if (backgroundImage) {
        const bx = clamp(x, 0, backgroundImage.width - 1);
        const by = clamp(y, 0, backgroundImage.height - 1);
        const bIdx = (by * backgroundImage.width + bx) * 4;
        br = backgroundImage.data[bIdx];
        bg = backgroundImage.data[bIdx + 1];
        bb = backgroundImage.data[bIdx + 2];
        ba = backgroundImage.data[bIdx + 3];
      } else if (gradient && gFrom && gTo) {
        const t = gradient.direction === 'horizontal'
          ? x / Math.max(1, width - 1)
          : y / Math.max(1, height - 1);
        br = clampByte(gFrom[0] + (gTo[0] - gFrom[0]) * t);
        bg = clampByte(gFrom[1] + (gTo[1] - gFrom[1]) * t);
        bb = clampByte(gFrom[2] + (gTo[2] - gFrom[2]) * t);
        ba = clampByte(gFrom[3] + (gTo[3] - gFrom[3]) * t);
      }

      const fa = img.data[idx + 3] / 255;
      const bAlpha = ba / 255;
      const outA = fa + bAlpha * (1 - fa);
      if (outA > 0) {
        out.data[idx] = clampByte((img.data[idx] * fa + br * bAlpha * (1 - fa)) / outA);
        out.data[idx + 1] = clampByte((img.data[idx + 1] * fa + bg * bAlpha * (1 - fa)) / outA);
        out.data[idx + 2] = clampByte((img.data[idx + 2] * fa + bb * bAlpha * (1 - fa)) / outA);
        out.data[idx + 3] = clampByte(outA * 255);
      }
    }
  }
  return out;
}

/**
 * Invert alpha channel (transparent <-> opaque).
 */
export function invertAlpha(img) {
  const out = cloneImageData(img);
  for (let i = 3; i < out.data.length; i += 4) {
    out.data[i] = 255 - out.data[i];
  }
  return out;
}

/**
 * Morphological erode (shrink) on the alpha mask by radius in pixels.
 */
export function erodeAlpha(img, opts = {}) {
  const radius = Math.max(1, Math.round(typeof opts === 'number' ? opts : (opts.radius ?? 1)));
  const { width, height, data } = img;
  const out = cloneImageData(img);
  const rSq = radius * radius;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let minA = 255;
      for (let dy = -radius; dy <= radius; dy++) {
        const ny = y + dy;
        for (let dx = -radius; dx <= radius; dx++) {
          if (dx * dx + dy * dy > rSq) continue;
          const nx = x + dx;
          if (nx < 0 || nx >= width || ny < 0 || ny >= height) {
            minA = 0;
          } else {
            const a = data[(ny * width + nx) * 4 + 3];
            if (a < minA) minA = a;
          }
        }
      }
      out.data[(y * width + x) * 4 + 3] = minA;
    }
  }
  return out;
}

/**
 * Morphological dilate (expand) on the alpha mask by radius in pixels.
 */
export function dilateAlpha(img, opts = {}) {
  const radius = Math.max(1, Math.round(typeof opts === 'number' ? opts : (opts.radius ?? 1)));
  const { width, height, data } = img;
  const out = cloneImageData(img);
  const rSq = radius * radius;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let maxA = 0;
      let bestIdx = (y * width + x) * 4;
      for (let dy = -radius; dy <= radius; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -radius; dx <= radius; dx++) {
          if (dx * dx + dy * dy > rSq) continue;
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          const nIdx = (ny * width + nx) * 4;
          const a = data[nIdx + 3];
          if (a > maxA) {
            maxA = a;
            bestIdx = nIdx;
          }
        }
      }
      const dIdx = (y * width + x) * 4;
      if (data[dIdx + 3] === 0 && maxA > 0) {
        out.data[dIdx] = data[bestIdx];
        out.data[dIdx + 1] = data[bestIdx + 1];
        out.data[dIdx + 2] = data[bestIdx + 2];
      }
      out.data[dIdx + 3] = maxA;
    }
  }
  return out;
}

/**
 * Smooth / feather the alpha channel edges using Gaussian blur on alpha only.
 */
export function featherAlpha(img, opts = {}) {
  const radius = typeof opts === 'number' ? opts : (opts.radius ?? 2);
  if (radius <= 0) return cloneImageData(img);

  const alphaImg = createImageData(img.width, img.height);
  for (let i = 0; i < img.data.length; i += 4) {
    alphaImg.data[i] = img.data[i + 3];
    alphaImg.data[i + 1] = img.data[i + 3];
    alphaImg.data[i + 2] = img.data[i + 3];
    alphaImg.data[i + 3] = 255;
  }
  const blurred = gaussianBlur(alphaImg, { radius });
  const out = cloneImageData(img);
  for (let i = 0; i < out.data.length; i += 4) {
    out.data[i + 3] = blurred.data[i];
  }
  return out;
}

/**
 * Add a colored sticker outline / stroke around non-transparent pixels.
 */
export function strokeOutline(img, opts = {}) {
  const {
    width: strokeW = 4,
    color = '#ffffff',
    alphaThreshold = 16
  } = opts;
  const r = Math.max(1, Math.round(strokeW));
  const sc = parseColor(color);
  const { width, height, data } = img;
  const out = createImageData(width, height);
  const rSq = r * r;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let maxNeighborA = 0;
      for (let dy = -r; dy <= r; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -r; dx <= r; dx++) {
          if (dx * dx + dy * dy > rSq) continue;
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          const a = data[(ny * width + nx) * 4 + 3];
          if (a > maxNeighborA) maxNeighborA = a;
        }
      }

      const idx = (y * width + x) * 4;
      const fgA = data[idx + 3] / 255;

      if (maxNeighborA >= alphaThreshold) {
        const strokeA = (maxNeighborA / 255) * (sc[3] / 255);
        const outA = fgA + strokeA * (1 - fgA);
        if (outA > 0) {
          out.data[idx] = clampByte((data[idx] * fgA + sc[0] * strokeA * (1 - fgA)) / outA);
          out.data[idx + 1] = clampByte((data[idx + 1] * fgA + sc[1] * strokeA * (1 - fgA)) / outA);
          out.data[idx + 2] = clampByte((data[idx + 2] * fgA + sc[2] * strokeA * (1 - fgA)) / outA);
          out.data[idx + 3] = clampByte(outA * 255);
        }
      } else {
        out.data[idx] = data[idx];
        out.data[idx + 1] = data[idx + 1];
        out.data[idx + 2] = data[idx + 2];
        out.data[idx + 3] = data[idx + 3];
      }
    }
  }
  return out;
}

/**
 * Zero out RGB channels on 100% transparent pixels to prevent interpolation color bleed.
 */
export function cleanTransparentPixels(img) {
  const out = cloneImageData(img);
  const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) {
      d[i] = 0;
      d[i + 1] = 0;
      d[i + 2] = 0;
    }
  }
  return out;
}

/**
 * Export alpha channel as a grayscale B&W ImageData mask.
 */
export function exportAlphaMask(img) {
  const out = createImageData(img.width, img.height);
  for (let i = 0; i < img.data.length; i += 4) {
    const a = img.data[i + 3];
    out.data[i] = a;
    out.data[i + 1] = a;
    out.data[i + 2] = a;
    out.data[i + 3] = 255;
  }
  return out;
}

/**
 * Apply an external grayscale ImageData as the alpha channel.
 */
export function applyAlphaMask(img, maskImg) {
  const out = cloneImageData(img);
  for (let y = 0; y < img.height; y++) {
    const my = clamp(y, 0, maskImg.height - 1);
    for (let x = 0; x < img.width; x++) {
      const mx = clamp(x, 0, maskImg.width - 1);
      const mIdx = (my * maskImg.width + mx) * 4;
      const dIdx = (y * img.width + x) * 4;
      out.data[dIdx + 3] = clampByte(luminance(maskImg.data[mIdx], maskImg.data[mIdx + 1], maskImg.data[mIdx + 2]));
    }
  }
  return out;
}

/**
 * Premultiply or unpremultiply RGB channels by alpha.
 */
export function premultiplyAlpha(img, unpremultiply = false) {
  const out = cloneImageData(img);
  const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3] / 255;
    if (unpremultiply) {
      if (a > 0) {
        d[i] = clampByte(d[i] / a);
        d[i + 1] = clampByte(d[i + 1] / a);
        d[i + 2] = clampByte(d[i + 2] / a);
      }
    } else {
      d[i] = clampByte(d[i] * a);
      d[i + 1] = clampByte(d[i + 1] * a);
      d[i + 2] = clampByte(d[i + 2] * a);
    }
  }
  return out;
}

export function blendChannel(base, over, mode) {
  const b = base / 255;
  const o = over / 255;
  let res;
  switch (mode) {
    case 'multiply':
      res = b * o;
      break;
    case 'screen':
      res = 1 - (1 - b) * (1 - o);
      break;
    case 'overlay':
      res = b < 0.5 ? 2 * b * o : 1 - 2 * (1 - b) * (1 - o);
      break;
    case 'soft-light':
      res = o < 0.5
        ? b - (1 - 2 * o) * b * (1 - b)
        : b + (2 * o - 1) * ((b <= 0.25 ? ((16 * b - 12) * b + 4) * b : Math.sqrt(b)) - b);
      break;
    case 'difference':
      res = Math.abs(b - o);
      break;
    case 'normal':
    default:
      res = o;
      break;
  }
  return clampByte(res * 255);
}

/**
 * Composite overlayImg onto baseImg with blend modes ('normal' | 'multiply' | 'screen' | 'overlay' | 'soft-light' | 'difference').
 */
export function blendImages(baseImg, overlayImg, opts = {}) {
  const {
    mode = 'normal',
    opacity = 1.0,
    x: offX = 0,
    y: offY = 0
  } = opts;
  const out = cloneImageData(baseImg);
  const op = clamp(opacity, 0, 1);

  for (let oy = 0; oy < overlayImg.height; oy++) {
    const dy = Math.round(offY) + oy;
    if (dy < 0 || dy >= out.height) continue;
    for (let ox = 0; ox < overlayImg.width; ox++) {
      const dx = Math.round(offX) + ox;
      if (dx < 0 || dx >= out.width) continue;

      const sIdx = (oy * overlayImg.width + ox) * 4;
      const dIdx = (dy * out.width + dx) * 4;

      const srcA = (overlayImg.data[sIdx + 3] / 255) * op;
      if (srcA <= 0) continue;

      const dstA = out.data[dIdx + 3] / 255;
      const mr = blendChannel(out.data[dIdx], overlayImg.data[sIdx], mode);
      const mg = blendChannel(out.data[dIdx + 1], overlayImg.data[sIdx + 1], mode);
      const mb = blendChannel(out.data[dIdx + 2], overlayImg.data[sIdx + 2], mode);

      const outA = srcA + dstA * (1 - srcA);
      if (outA > 0) {
        out.data[dIdx] = clampByte((mr * srcA + out.data[dIdx] * dstA * (1 - srcA)) / outA);
        out.data[dIdx + 1] = clampByte((mg * srcA + out.data[dIdx + 1] * dstA * (1 - srcA)) / outA);
        out.data[dIdx + 2] = clampByte((mb * srcA + out.data[dIdx + 2] * dstA * (1 - srcA)) / outA);
        out.data[dIdx + 3] = clampByte(outA * 255);
      }
    }
  }
  return out;
}
