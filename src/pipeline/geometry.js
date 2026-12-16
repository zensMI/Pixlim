/**
 * Geometry, resizing, framing, cropping, rotation, perspective, and stitching operations.
 * Covers Módulos 3 & 4.
 */

import {
  clamp,
  clampByte,
  createCanvas2D,
  createImageData,
  parseColor,
  sampleBicubic,
  sampleBilinear,
  sampleNearest
} from './image-data.js';

const ASPECT_RATIOS = {
  '1:1': 1,
  '4:5': 4 / 5,
  '5:4': 5 / 4,
  '4:3': 4 / 3,
  '3:4': 3 / 4,
  '3:2': 3 / 2,
  '2:3': 2 / 3,
  '16:9': 16 / 9,
  '9:16': 9 / 16,
  '21:9': 21 / 9,
  a4: 210 / 297,
  'a4-landscape': 297 / 210
};

function parseAspectRatio(ratio) {
  if (typeof ratio === 'number' && ratio > 0) return ratio;
  const key = String(ratio).trim().toLowerCase();
  if (ASPECT_RATIOS[key]) return ASPECT_RATIOS[key];
  const parts = key.split(':').map(Number);
  if (parts.length === 2 && parts[0] > 0 && parts[1] > 0) {
    return parts[0] / parts[1];
  }
  throw new Error(`Invalid aspect ratio: ${ratio}`);
}

function sinc(x) {
  if (x === 0) return 1;
  const px = Math.PI * x;
  return Math.sin(px) / px;
}

function lanczos3Kernel(x) {
  const ax = Math.abs(x);
  if (ax >= 3) return 0;
  return sinc(x) * sinc(x / 3);
}

function sampleLanczos3(img, x, y) {
  const { width, height, data } = img;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let r = 0, g = 0, b = 0, a = 0, wSum = 0;

  for (let m = -2; m <= 3; m++) {
    const wy = lanczos3Kernel(y - (iy + m));
    if (wy === 0) continue;
    const sy = clamp(iy + m, 0, height - 1);
    for (let n = -2; n <= 3; n++) {
      const wx = lanczos3Kernel(x - (ix + n));
      const w = wx * wy;
      if (w === 0) continue;
      const sx = clamp(ix + n, 0, width - 1);
      const idx = (sy * width + sx) * 4;
      r += data[idx] * w;
      g += data[idx + 1] * w;
      b += data[idx + 2] * w;
      a += data[idx + 3] * w;
      wSum += w;
    }
  }
  if (wSum === 0) return sampleNearest(img, x, y);
  return [
    clampByte(r / wSum),
    clampByte(g / wSum),
    clampByte(b / wSum),
    clampByte(a / wSum)
  ];
}

function getSampler(interpolation) {
  switch (interpolation) {
    case 'nearest':
    case 'pixel-art':
      return sampleNearest;
    case 'bicubic':
      return sampleBicubic;
    case 'lanczos3':
      return sampleLanczos3;
    case 'bilinear':
    default:
      return sampleBilinear;
  }
}

/** Resolve output dimensions before allocating the destination buffer. */
export function resizePlan(img, opts = {}) {
  const {
    width: reqW,
    height: reqH,
    mode = 'contain',
    longEdge,
    shortEdge,
    megapixels,
    percent,
    powerOf2 = false,
    noUpscale = false,
    onlyIfLargerThan
  } = opts;

  if (onlyIfLargerThan && img.width <= onlyIfLargerThan && img.height <= onlyIfLargerThan) {
    return { width: img.width, height: img.height, skip: true };
  }

  let targetW = reqW;
  let targetH = reqH;

  if (percent != null) {
    const scale = clamp(Number(percent), 1, 400) / 100;
    targetW = Math.max(1, Math.round(img.width * scale));
    targetH = Math.max(1, Math.round(img.height * scale));
  } else if (megapixels != null && megapixels > 0) {
    const targetPixels = megapixels * 1_000_000;
    const currentPixels = img.width * img.height;
    const scale = Math.sqrt(targetPixels / currentPixels);
    targetW = Math.max(1, Math.round(img.width * scale));
    targetH = Math.max(1, Math.round(img.height * scale));
  } else if (longEdge != null && longEdge > 0) {
    const scale = longEdge / Math.max(img.width, img.height);
    targetW = Math.max(1, Math.round(img.width * scale));
    targetH = Math.max(1, Math.round(img.height * scale));
  } else if (shortEdge != null && shortEdge > 0) {
    const scale = shortEdge / Math.min(img.width, img.height);
    targetW = Math.max(1, Math.round(img.width * scale));
    targetH = Math.max(1, Math.round(img.height * scale));
  } else if (targetW && !targetH) {
    targetH = Math.max(1, Math.round((img.height / img.width) * targetW));
  } else if (targetH && !targetW) {
    targetW = Math.max(1, Math.round((img.width / img.height) * targetH));
  } else if (!targetW && !targetH) {
    targetW = img.width;
    targetH = img.height;
  }

  if (powerOf2) {
    const snapPow2 = (v) => Math.max(1, 2 ** Math.round(Math.log2(v)));
    targetW = snapPow2(targetW);
    targetH = snapPow2(targetH);
  }

  if (noUpscale && (targetW > img.width || targetH > img.height)) {
    const scale = Math.min(1, targetW / img.width, targetH / img.height);
    targetW = Math.min(img.width, Math.max(1, Math.round(img.width * scale)));
    targetH = Math.min(img.height, Math.max(1, Math.round(img.height * scale)));
  }


  if (mode === 'contain' && reqW && reqH) {
    const scale = Math.min(targetW / img.width, targetH / img.height);
    targetW = Math.max(1, Math.round(img.width * scale));
    targetH = Math.max(1, Math.round(img.height * scale));
  }

  return { width: Math.round(targetW), height: Math.round(targetH) };
}

export function resize(img, opts = {}) {
  const { width: targetW, height: targetH, skip } = resizePlan(img, opts);
  if (skip) return createImageData(img.width, img.height, new Uint8ClampedArray(img.data));
  const { mode = 'contain', interpolation = 'bilinear', padColor = [0, 0, 0, 0] } = opts;
  const sampler = getSampler(interpolation);
  const out = createImageData(targetW, targetH);
  const bg = parseColor(padColor);

  if (mode === 'pad') {
    const scale = Math.min(targetW / img.width, targetH / img.height);
    const drawW = Math.max(1, Math.round(img.width * scale));
    const drawH = Math.max(1, Math.round(img.height * scale));
    const offX = Math.floor((targetW - drawW) / 2);
    const offY = Math.floor((targetH - drawH) / 2);

    for (let y = 0; y < targetH; y++) {
      for (let x = 0; x < targetW; x++) {
        const dstIdx = (y * targetW + x) * 4;
        if (x < offX || x >= offX + drawW || y < offY || y >= offY + drawH) {
          out.data[dstIdx] = bg[0];
          out.data[dstIdx + 1] = bg[1];
          out.data[dstIdx + 2] = bg[2];
          out.data[dstIdx + 3] = bg[3];
        } else {
          const sx = ((x - offX + 0.5) / drawW) * img.width - 0.5;
          const sy = ((y - offY + 0.5) / drawH) * img.height - 0.5;
          const [r, g, b, a] = sampler(img, sx, sy);
          out.data[dstIdx] = clampByte(r);
          out.data[dstIdx + 1] = clampByte(g);
          out.data[dstIdx + 2] = clampByte(b);
          out.data[dstIdx + 3] = clampByte(a);
        }
      }
    }
    return out;
  }

  if (mode === 'cover') {
    const scale = Math.max(targetW / img.width, targetH / img.height);
    const srcW = targetW / scale;
    const srcH = targetH / scale;
    const srcX0 = (img.width - srcW) / 2;
    const srcY0 = (img.height - srcH) / 2;

    for (let y = 0; y < targetH; y++) {
      const sy = srcY0 + ((y + 0.5) / targetH) * srcH - 0.5;
      for (let x = 0; x < targetW; x++) {
        const sx = srcX0 + ((x + 0.5) / targetW) * srcW - 0.5;
        const [r, g, b, a] = sampler(img, sx, sy);
        const dstIdx = (y * targetW + x) * 4;
        out.data[dstIdx] = clampByte(r);
        out.data[dstIdx + 1] = clampByte(g);
        out.data[dstIdx + 2] = clampByte(b);
        out.data[dstIdx + 3] = clampByte(a);
      }
    }
    return out;
  }

  // 'stretch' or aspect-preserving computed targetW x targetH
  for (let y = 0; y < targetH; y++) {
    const sy = ((y + 0.5) / targetH) * img.height - 0.5;
    for (let x = 0; x < targetW; x++) {
      const sx = ((x + 0.5) / targetW) * img.width - 0.5;
      const [r, g, b, a] = sampler(img, sx, sy);
      const dstIdx = (y * targetW + x) * 4;
      out.data[dstIdx] = clampByte(r);
      out.data[dstIdx + 1] = clampByte(g);
      out.data[dstIdx + 2] = clampByte(b);
      out.data[dstIdx + 3] = clampByte(a);
    }
  }
  return out;
}

/**
 * Crop an image by coordinates, optional shape mask ('rect' | 'circle' | 'oval' | 'squircle'),
 * and optional invert selection.
 * @param {{ width: number, height: number, data: Uint8ClampedArray }} img
 * @param {object} opts
 * @returns {{ width: number, height: number, data: Uint8ClampedArray }}
 */
export function crop(img, opts = {}) {
  const {
    x = 0,
    y = 0,
    width = img.width,
    height = img.height,
    relative = false,
    shape = 'rect',
    invert = false,
    background = [0, 0, 0, 0]
  } = opts;

  const rx = relative ? Math.round(x * img.width) : Math.round(x);
  const ry = relative ? Math.round(y * img.height) : Math.round(y);
  const rw = relative ? Math.round(width * img.width) : Math.round(width);
  const rh = relative ? Math.round(height * img.height) : Math.round(height);

  const cx = clamp(rx, 0, img.width - 1);
  const cy = clamp(ry, 0, img.height - 1);
  const cw = clamp(rw, 1, img.width - cx);
  const ch = clamp(rh, 1, img.height - cy);
  const bg = parseColor(background);

  const out = invert ? createImageData(img.width, img.height, new Uint8ClampedArray(img.data)) : createImageData(cw, ch);
  for (let py = 0; py < ch; py++) {
    for (let px = 0; px < cw; px++) {
      const inside = shape === 'rect' || withinMask(shape, (2 * px + 1) / cw - 1, (2 * py + 1) / ch - 1);
      if (invert) {
        if (inside) out.data.set(bg, ((cy + py) * img.width + cx + px) * 4);
        continue;
      }
      const dstIdx = (py * cw + px) * 4;
      if (!inside) {
        out.data[dstIdx] = bg[0];
        out.data[dstIdx + 1] = bg[1];
        out.data[dstIdx + 2] = bg[2];
        out.data[dstIdx + 3] = bg[3];
      } else {
        const srcIdx = ((cy + py) * img.width + (cx + px)) * 4;
        out.data[dstIdx] = img.data[srcIdx];
        out.data[dstIdx + 1] = img.data[srcIdx + 1];
        out.data[dstIdx + 2] = img.data[srcIdx + 2];
        out.data[dstIdx + 3] = img.data[srcIdx + 3];
      }
    }
  }
  return out;
}

/**
 * Frame or crop an image to a standard aspect ratio ('1:1', '4:5', '16:9', '9:16', '3:2', '21:9', etc.).
 * @param {{ width: number, height: number, data: Uint8ClampedArray }} img
 * @param {string | number} ratio
 * @param {object} [opts]
 * @returns {{ width: number, height: number, data: Uint8ClampedArray }}
 */
export function cropToAspectRatio(img, ratio, opts = {}) {
  const { mode = 'crop', anchor = 'center', padColor = [0, 0, 0, 255] } = opts;
  const targetRatio = parseAspectRatio(ratio);
  const currentRatio = img.width / img.height;

  if (mode === 'pad') {
    let outW = img.width;
    let outH = img.height;
    if (currentRatio > targetRatio) {
      outH = Math.max(1, Math.round(img.width / targetRatio));
    } else {
      outW = Math.max(1, Math.round(img.height * targetRatio));
    }
    const offX = Math.floor((outW - img.width) / 2);
    const offY = Math.floor((outH - img.height) / 2);
    return addPadding(img, {
      left: offX,
      right: outW - img.width - offX,
      top: offY,
      bottom: outH - img.height - offY,
      color: padColor
    });
  }

  let cropW = img.width;
  let cropH = img.height;
  if (currentRatio > targetRatio) {
    cropW = Math.max(1, Math.round(img.height * targetRatio));
  } else {
    cropH = Math.max(1, Math.round(img.width / targetRatio));
  }

  let x = Math.floor((img.width - cropW) / 2);
  let y = Math.floor((img.height - cropH) / 2);
  if (anchor === 'top') y = 0;
  else if (anchor === 'bottom') y = img.height - cropH;
  else if (anchor === 'left') x = 0;
  else if (anchor === 'right') x = img.width - cropW;

  return crop(img, { x, y, width: cropW, height: cropH });
}

/**
 * Exact 90-degree clockwise rotation (steps = 1, 2, 3, or -1).
 * @param {{ width: number, height: number, data: Uint8ClampedArray }} img
 * @param {number} [steps=1]
 * @returns {{ width: number, height: number, data: Uint8ClampedArray }}
 */
export function rotate90(img, steps = 1) {
  const norm = ((Math.round(steps) % 4) + 4) % 4;
  if (norm === 0) return createImageData(img.width, img.height, new Uint8ClampedArray(img.data));

  const outW = norm % 2 === 1 ? img.height : img.width;
  const outH = norm % 2 === 1 ? img.width : img.height;
  const out = createImageData(outW, outH);

  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      let nx, ny;
      if (norm === 1) {
        nx = img.height - 1 - y;
        ny = x;
      } else if (norm === 2) {
        nx = img.width - 1 - x;
        ny = img.height - 1 - y;
      } else {
        nx = y;
        ny = img.width - 1 - x;
      }
      const s = (y * img.width + x) * 4;
      const d = (ny * outW + nx) * 4;
      out.data[d] = img.data[s];
      out.data[d + 1] = img.data[s + 1];
      out.data[d + 2] = img.data[s + 2];
      out.data[d + 3] = img.data[s + 3];
    }
  }
  return out;
}

/**
 * Free-angle rotation around image center with optional autoCrop to remove empty corners.
 * @param {{ width: number, height: number, data: Uint8ClampedArray }} img
 * @param {number} angleDeg
 * @param {object} [opts]
 * @returns {{ width: number, height: number, data: Uint8ClampedArray }}
 */
export function rotate(img, angleDeg = 0, opts = {}) {
  const { background = [0, 0, 0, 0], autoCrop = false } = opts;
  const norm = ((angleDeg % 360) + 360) % 360;
  if (norm === 0) return rotate90(img, 0);
  if (norm === 90) return rotate90(img, 1);
  if (norm === 180) return rotate90(img, 2);
  if (norm === 270) return rotate90(img, 3);

  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const absCos = Math.abs(cos);
  const absSin = Math.abs(sin);

  let outW, outH;
  if (autoCrop) {
    // Largest axis-aligned rectangle of same aspect ratio inside rotated rectangle
    const w = img.width;
    const h = img.height;
    const sideLong = Math.max(w, h);
    const sideShort = Math.min(w, h);
    const wr = w >= h ? sideLong : sideShort;
    const hr = w >= h ? sideShort : sideLong;
    const sin2a = absSin;
    const cos2a = absCos;
    let cropW, cropH;
    if (sideShort <= 2 * sin2a * cos2a * sideLong || Math.abs(wr * cos2a - hr * sin2a) < 1e-6) {
      const x = 0.5 * sideShort;
      cropW = w >= h ? x / sin2a : x / cos2a;
      cropH = w >= h ? x / cos2a : x / sin2a;
    } else {
      const cosDiff = cos2a * cos2a - sin2a * sin2a;
      cropW = (w * cos2a - h * sin2a) / cosDiff;
      cropH = (h * cos2a - w * sin2a) / cosDiff;
    }
    outW = Math.max(1, Math.floor(Math.abs(cropW)));
    outH = Math.max(1, Math.floor(Math.abs(cropH)));
  } else {
    outW = Math.max(1, Math.ceil(img.width * absCos + img.height * absSin));
    outH = Math.max(1, Math.ceil(img.width * absSin + img.height * absCos));
  }

  const out = createImageData(outW, outH);
  const bg = parseColor(background);
  const srcCx = (img.width - 1) / 2;
  const srcCy = (img.height - 1) / 2;
  const dstCx = (outW - 1) / 2;
  const dstCy = (outH - 1) / 2;

  for (let y = 0; y < outH; y++) {
    const dy = y - dstCy;
    for (let x = 0; x < outW; x++) {
      const dx = x - dstCx;
      const sx = dx * cos + dy * sin + srcCx;
      const sy = -dx * sin + dy * cos + srcCy;
      const dstIdx = (y * outW + x) * 4;
      if (sx < -0.5 || sx > img.width - 0.5 || sy < -0.5 || sy > img.height - 0.5) {
        out.data[dstIdx] = bg[0];
        out.data[dstIdx + 1] = bg[1];
        out.data[dstIdx + 2] = bg[2];
        out.data[dstIdx + 3] = bg[3];
      } else {
        const [r, g, b, a] = sampleBilinear(img, sx, sy);
        out.data[dstIdx] = clampByte(r);
        out.data[dstIdx + 1] = clampByte(g);
        out.data[dstIdx + 2] = clampByte(b);
        out.data[dstIdx + 3] = clampByte(a);
      }
    }
  }
  return out;
}

/**
 * Flip image horizontally and/or vertically.
 * @param {{ width: number, height: number, data: Uint8ClampedArray }} img
 * @param {{ horizontal?: boolean, vertical?: boolean }} [opts]
 * @returns {{ width: number, height: number, data: Uint8ClampedArray }}
 */
export function flip(img, opts = {}) {
  const { horizontal = false, vertical = false } = opts;
  const out = createImageData(img.width, img.height);
  for (let y = 0; y < img.height; y++) {
    const sy = vertical ? img.height - 1 - y : y;
    for (let x = 0; x < img.width; x++) {
      const sx = horizontal ? img.width - 1 - x : x;
      const s = (sy * img.width + sx) * 4;
      const d = (y * img.width + x) * 4;
      out.data[d] = img.data[s];
      out.data[d + 1] = img.data[s + 1];
      out.data[d + 2] = img.data[s + 2];
      out.data[d + 3] = img.data[s + 3];
    }
  }
  return out;
}

/**
 * Affine skew transform in X and/or Y (angles in degrees).
 * @param {{ width: number, height: number, data: Uint8ClampedArray }} img
 * @param {{ skewX?: number, skewY?: number, background?: any }} [opts]
 * @returns {{ width: number, height: number, data: Uint8ClampedArray }}
 */
export function skew(img, opts = {}) {
  const { skewX = 0, skewY = 0, background = [0, 0, 0, 0] } = opts;
  const tx = Math.tan((skewX * Math.PI) / 180);
  const ty = Math.tan((skewY * Math.PI) / 180);
  const det = 1 - tx * ty;
  if (Math.abs(det) < 1e-6) {
    throw new Error('Degenerate skew angles');
  }

  const outW = Math.max(1, Math.ceil(img.width + Math.abs(tx) * img.height));
  const outH = Math.max(1, Math.ceil(img.height + Math.abs(ty) * img.width));
  const out = createImageData(outW, outH);
  const bg = parseColor(background);

  const srcCx = (img.width - 1) / 2;
  const srcCy = (img.height - 1) / 2;
  const dstCx = (outW - 1) / 2;
  const dstCy = (outH - 1) / 2;

  for (let y = 0; y < outH; y++) {
    const dy = y - dstCy;
    for (let x = 0; x < outW; x++) {
      const dx = x - dstCx;
      const sx = (dx - tx * dy) / det + srcCx;
      const sy = (dy - ty * dx) / det + srcCy;
      const d = (y * outW + x) * 4;
      if (sx < 0 || sx > img.width - 1 || sy < 0 || sy > img.height - 1) {
        out.data[d] = bg[0];
        out.data[d + 1] = bg[1];
        out.data[d + 2] = bg[2];
        out.data[d + 3] = bg[3];
      } else {
        const [r, g, b, a] = sampleBilinear(img, sx, sy);
        out.data[d] = clampByte(r);
        out.data[d + 1] = clampByte(g);
        out.data[d + 2] = clampByte(b);
        out.data[d + 3] = clampByte(a);
      }
    }
  }
  return out;
}

function solveLinearSystem(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let maxRow = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(M[row][col]) > Math.abs(M[maxRow][col])) maxRow = row;
    }
    [M[col], M[maxRow]] = [M[maxRow], M[col]];
    const pivot = M[col][col];
    if (Math.abs(pivot) < 1e-12) throw new Error('Singular perspective matrix');
    for (let j = col; j <= n; j++) M[col][j] /= pivot;
    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = M[row][col];
      for (let j = col; j <= n; j++) M[row][j] -= factor * M[col][j];
    }
  }
  return M.map((row) => row[n]);
}

/**
 * 4-point perspective correction / homography warp.
 * Maps dstPoints (or full output rectangle) back to srcPoints in the source image.
 * @param {{ width: number, height: number, data: Uint8ClampedArray }} img
 * @param {Array<[number, number]>} srcPoints - 4 corners [TL, TR, BR, BL] in source image
 * @param {object} [opts]
 * @returns {{ width: number, height: number, data: Uint8ClampedArray }}
 */
export function perspectiveTransform(img, srcPoints, opts = {}) {
  const {
    width: outW = img.width,
    height: outH = img.height,
    dstPoints = [
      [0, 0],
      [outW - 1, 0],
      [outW - 1, outH - 1],
      [0, outH - 1]
    ],
    background = [0, 0, 0, 0]
  } = opts;

  if (!Array.isArray(srcPoints) || srcPoints.length !== 4) {
    throw new Error('perspectiveTransform requires 4 srcPoints');
  }

  // Solve homography H mapping dst (x, y) -> src (u, v)
  const A = [];
  const b = [];
  for (let i = 0; i < 4; i++) {
    const [dx, dy] = dstPoints[i];
    const [sx, sy] = srcPoints[i];
    A.push([dx, dy, 1, 0, 0, 0, -sx * dx, -sx * dy]);
    b.push(sx);
    A.push([0, 0, 0, dx, dy, 1, -sy * dx, -sy * dy]);
    b.push(sy);
  }
  const h = solveLinearSystem(A, b);
  const out = createImageData(outW, outH);
  const bg = parseColor(background);

  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const denom = h[6] * x + h[7] * y + 1;
      const sx = (h[0] * x + h[1] * y + h[2]) / denom;
      const sy = (h[3] * x + h[4] * y + h[5]) / denom;
      const d = (y * outW + x) * 4;
      if (sx < 0 || sx > img.width - 1 || sy < 0 || sy > img.height - 1 || !Number.isFinite(sx) || !Number.isFinite(sy)) {
        out.data[d] = bg[0];
        out.data[d + 1] = bg[1];
        out.data[d + 2] = bg[2];
        out.data[d + 3] = bg[3];
      } else {
        const [r, g, bVal, a] = sampleBilinear(img, sx, sy);
        out.data[d] = clampByte(r);
        out.data[d + 1] = clampByte(g);
        out.data[d + 2] = clampByte(bVal);
        out.data[d + 3] = clampByte(a);
      }
    }
  }
  return out;
}

/**
 * Barrel / pincushion lens distortion correction.
 * @param {{ width: number, height: number, data: Uint8ClampedArray }} img
 * @param {{ k1?: number, k2?: number, background?: any }} [opts]
 * @returns {{ width: number, height: number, data: Uint8ClampedArray }}
 */
export function lensDistortion(img, opts = {}) {
  const { k1 = 0, k2 = 0, background = [0, 0, 0, 0] } = opts;
  const out = createImageData(img.width, img.height);
  const bg = parseColor(background);
  const cx = (img.width - 1) / 2;
  const cy = (img.height - 1) / 2;
  const norm = Math.max(cx, cy, 1);

  for (let y = 0; y < img.height; y++) {
    const ny = (y - cy) / norm;
    for (let x = 0; x < img.width; x++) {
      const nx = (x - cx) / norm;
      const r2 = nx * nx + ny * ny;
      const factor = 1 + k1 * r2 + k2 * r2 * r2;
      const sx = cx + nx * factor * norm;
      const sy = cy + ny * factor * norm;
      const d = (y * img.width + x) * 4;
      if (sx < 0 || sx > img.width - 1 || sy < 0 || sy > img.height - 1) {
        out.data[d] = bg[0];
        out.data[d + 1] = bg[1];
        out.data[d + 2] = bg[2];
        out.data[d + 3] = bg[3];
      } else {
        const [r, g, b, a] = sampleBilinear(img, sx, sy);
        out.data[d] = clampByte(r);
        out.data[d + 1] = clampByte(g);
        out.data[d + 2] = clampByte(b);
        out.data[d + 3] = clampByte(a);
      }
    }
  }
  return out;
}

/**
 * Auto-trim transparent or solid-color borders (whitespace / letterbox).
 * @param {{ width: number, height: number, data: Uint8ClampedArray }} img
 * @param {{ mode?: 'auto' | 'alpha' | 'color', tolerance?: number, color?: any }} [opts]
 * @returns {{ width: number, height: number, data: Uint8ClampedArray }}
 */
export function autoTrim(img, opts = {}) {
  const { mode = 'auto', tolerance = 10, color } = opts;
  const { width, height, data } = img;

  const isAlphaMode = mode === 'alpha' || (mode === 'auto' && data[3] < 255);
  const refColor = color
    ? parseColor(color)
    : [data[0], data[1], data[2], data[3]];

  const isBackground = (idx) => {
    if (isAlphaMode) return data[idx + 3] <= tolerance;
    return (
      Math.abs(data[idx] - refColor[0]) <= tolerance &&
      Math.abs(data[idx + 1] - refColor[1]) <= tolerance &&
      Math.abs(data[idx + 2] - refColor[2]) <= tolerance &&
      Math.abs(data[idx + 3] - refColor[3]) <= tolerance
    );
  };

  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      if (!isBackground(idx)) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return createImageData(1, 1);
  }
  return crop(img, {
    x: minX,
    y: minY,
    width: maxX - minX + 1,
    height: maxY - minY + 1
  });
}

/**
 * Split an image into an NxM grid or fixed-size slices (for carousels / feed grids).
 * @param {{ width: number, height: number, data: Uint8ClampedArray }} img
 * @param {{ cols?: number, rows?: number, sliceWidth?: number, sliceHeight?: number }} [opts]
 * @returns {Array<{ width: number, height: number, data: Uint8ClampedArray }>}
 */
export function splitImage(img, opts = {}) {
  const { cols, rows, sliceWidth, sliceHeight } = opts;
  const numCols = cols || (sliceWidth ? Math.ceil(img.width / sliceWidth) : 1);
  const numRows = rows || (sliceHeight ? Math.ceil(img.height / sliceHeight) : 1);

  const tiles = [];
  for (let r = 0; r < numRows; r++) {
    const y0 = sliceHeight ? r * sliceHeight : Math.round((r * img.height) / numRows);
    const y1 = sliceHeight
      ? Math.min(img.height, (r + 1) * sliceHeight)
      : Math.round(((r + 1) * img.height) / numRows);
    for (let c = 0; c < numCols; c++) {
      const x0 = sliceWidth ? c * sliceWidth : Math.round((c * img.width) / numCols);
      const x1 = sliceWidth
        ? Math.min(img.width, (c + 1) * sliceWidth)
        : Math.round(((c + 1) * img.width) / numCols);
      if (x1 > x0 && y1 > y0) {
        tiles.push(crop(img, { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }));
      }
    }
  }
  return tiles;
}

/**
 * Stitch multiple images horizontally or vertically.
 * @param {Array<{ width: number, height: number, data: Uint8ClampedArray }>} images
 * @param {{ direction?: 'horizontal' | 'vertical', gap?: number, background?: any, align?: 'start' | 'center' | 'end' }} [opts]
 * @returns {{ width: number, height: number, data: Uint8ClampedArray }}
 */
export function stitchImages(images, opts = {}) {
  if (!images || images.length === 0) throw new Error('stitchImages requires at least one image');
  const {
    direction = 'horizontal',
    gap = 0,
    background = [0, 0, 0, 0],
    align = 'center'
  } = opts;
  const bg = parseColor(background);

  const isHoriz = direction === 'horizontal';
  const totalW = isHoriz
    ? images.reduce((sum, im) => sum + im.width, 0) + gap * (images.length - 1)
    : Math.max(...images.map((im) => im.width));
  const totalH = isHoriz
    ? Math.max(...images.map((im) => im.height))
    : images.reduce((sum, im) => sum + im.height, 0) + gap * (images.length - 1);

  const out = createImageData(totalW, totalH);
  for (let i = 0; i < out.data.length; i += 4) {
    out.data[i] = bg[0];
    out.data[i + 1] = bg[1];
    out.data[i + 2] = bg[2];
    out.data[i + 3] = bg[3];
  }

  let cursor = 0;
  for (const im of images) {
    let offX = 0;
    let offY = 0;
    if (isHoriz) {
      offX = cursor;
      if (align === 'center') offY = Math.floor((totalH - im.height) / 2);
      else if (align === 'end') offY = totalH - im.height;
      cursor += im.width + gap;
    } else {
      offY = cursor;
      if (align === 'center') offX = Math.floor((totalW - im.width) / 2);
      else if (align === 'end') offX = totalW - im.width;
      cursor += im.height + gap;
    }

    for (let y = 0; y < im.height; y++) {
      for (let x = 0; x < im.width; x++) {
        const s = (y * im.width + x) * 4;
        const d = ((offY + y) * totalW + (offX + x)) * 4;
        out.data[d] = im.data[s];
        out.data[d + 1] = im.data[s + 1];
        out.data[d + 2] = im.data[s + 2];
        out.data[d + 3] = im.data[s + 3];
      }
    }
  }
  return out;
}

/**
 * Add padding / margin around an image.
 * @param {{ width: number, height: number, data: Uint8ClampedArray }} img
 * @param {object} [opts]
 * @returns {{ width: number, height: number, data: Uint8ClampedArray }}
 */
export function addPadding(img, opts = {}) {
  const {
    padding = 0,
    top = padding,
    right = padding,
    bottom = padding,
    left = padding,
    color = [0, 0, 0, 0]
  } = opts;
  const bg = parseColor(color);
  const outW = img.width + left + right;
  const outH = img.height + top + bottom;
  const out = createImageData(outW, outH);

  for (let i = 0; i < out.data.length; i += 4) {
    out.data[i] = bg[0];
    out.data[i + 1] = bg[1];
    out.data[i + 2] = bg[2];
    out.data[i + 3] = bg[3];
  }

  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const s = (y * img.width + x) * 4;
      const d = ((y + top) * outW + (x + left)) * 4;
      out.data[d] = img.data[s];
      out.data[d + 1] = img.data[s + 1];
      out.data[d + 2] = img.data[s + 2];
      out.data[d + 3] = img.data[s + 3];
    }
  }
  return out;
}

/**
 * Apply rounded corners (border-radius) with transparent or solid background.
 * @param {{ width: number, height: number, data: Uint8ClampedArray }} img
 * @param {{ radius?: number, background?: any }} [opts]
 * @returns {{ width: number, height: number, data: Uint8ClampedArray }}
 */
export function borderRadius(img, opts = {}) {
  const { radius = 16, background = [0, 0, 0, 0] } = opts;
  const r = clamp(radius, 0, Math.min(img.width, img.height) / 2);
  const bg = parseColor(background);
  const out = createImageData(img.width, img.height, new Uint8ClampedArray(img.data));

  if (r <= 0) return out;

  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      let cx = -1, cy = -1;
      if (x < r && y < r) { cx = r; cy = r; }
      else if (x >= img.width - r && y < r) { cx = img.width - r; cy = r; }
      else if (x < r && y >= img.height - r) { cx = r; cy = img.height - r; }
      else if (x >= img.width - r && y >= img.height - r) { cx = img.width - r; cy = img.height - r; }

      if (cx >= 0) {
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        const dist = Math.hypot(dx, dy);
        if (dist > r + 0.5) {
          const idx = (y * img.width + x) * 4;
          out.data[idx] = bg[0];
          out.data[idx + 1] = bg[1];
          out.data[idx + 2] = bg[2];
          out.data[idx + 3] = bg[3];
        } else if (dist > r - 0.5) {
          const cov = clamp(r + 0.5 - dist, 0, 1);
          const idx = (y * img.width + x) * 4;
          out.data[idx] = clampByte(out.data[idx] * cov + bg[0] * (1 - cov));
          out.data[idx + 1] = clampByte(out.data[idx + 1] * cov + bg[1] * (1 - cov));
          out.data[idx + 2] = clampByte(out.data[idx + 2] * cov + bg[2] * (1 - cov));
          out.data[idx + 3] = clampByte(out.data[idx + 3] * cov + bg[3] * (1 - cov));
        }
      }
    }
  }
  return out;
}

/**
 * Wrap image in a Polaroid / gallery frame with optional caption.
 * @param {{ width: number, height: number, data: Uint8ClampedArray }} img
 * @param {object} [opts]
 * @returns {{ width: number, height: number, data: Uint8ClampedArray }}
 */
export function polaroidFrame(img, opts = {}) {
  const {
    border = Math.max(12, Math.round(Math.min(img.width, img.height) * 0.06)),
    bottomBorder = border * 3,
    background = '#ffffff',
    caption = '',
    captionColor = '#222222'
  } = opts;

  const framed = addPadding(img, {
    top: border,
    left: border,
    right: border,
    bottom: bottomBorder,
    color: background
  });

  if (caption) {
    const pair = createCanvas2D(framed.width, framed.height);
    if (pair) {
      const nativeData = createImageData(framed.width, framed.height, framed.data);
      pair.ctx.putImageData(nativeData, 0, 0);
      pair.ctx.fillStyle = captionColor;
      const fontSize = Math.max(12, Math.round(bottomBorder * 0.4));
      pair.ctx.font = `${fontSize}px sans-serif`;
      pair.ctx.textAlign = 'center';
      pair.ctx.textBaseline = 'middle';
      pair.ctx.fillText(caption, framed.width / 2, framed.height - bottomBorder / 2);
      return pair.ctx.getImageData(0, 0, framed.width, framed.height);
    }
  }
  return framed;
}

/**
 * Add a drop shadow behind an image (respecting alpha channel).
 * @param {{ width: number, height: number, data: Uint8ClampedArray }} img
 * @param {object} [opts]
 * @returns {{ width: number, height: number, data: Uint8ClampedArray }}
 */
export function dropShadow(img, opts = {}) {
  const {
    offsetX = 4,
    offsetY = 6,
    blur = 6,
    color = [0, 0, 0, 128]
  } = opts;
  const sc = parseColor(color);
  const pad = Math.ceil(blur * 2) + Math.max(Math.abs(offsetX), Math.abs(offsetY));
  const outW = img.width + pad * 2;
  const outH = img.height + pad * 2;

  // Build shadow alpha map
  const alphaMap = new Float32Array(outW * outH);
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const dx = x + pad + offsetX;
      const dy = y + pad + offsetY;
      if (dx >= 0 && dx < outW && dy >= 0 && dy < outH) {
        alphaMap[dy * outW + dx] = img.data[(y * img.width + x) * 4 + 3] / 255;
      }
    }
  }

  // Box blur approximation on shadow alpha
  const r = Math.max(0, Math.round(blur));
  if (r > 0) {
    const tmp = new Float32Array(outW * outH);
    const win = r * 2 + 1;
    // The transparent padding extends at least r pixels beyond the shadow.
    for (let y = 0; y < outH; y++) {
      const row = y * outW;
      let sum = 0;
      for (let x = 0; x <= r; x++) sum += alphaMap[row + x];
      for (let x = 0; x < outW; x++) {
        tmp[row + x] = sum / win;
        if (x >= r) sum -= alphaMap[row + x - r];
        if (x + r + 1 < outW) sum += alphaMap[row + x + r + 1];
      }
    }
    for (let x = 0; x < outW; x++) {
      let sum = 0;
      for (let y = 0; y <= r; y++) sum += tmp[y * outW + x];
      for (let y = 0; y < outH; y++) {
        alphaMap[y * outW + x] = sum / win;
        if (y >= r) sum -= tmp[(y - r) * outW + x];
        if (y + r + 1 < outH) sum += tmp[(y + r + 1) * outW + x];
      }
    }
  }

  const out = createImageData(outW, outH);
  for (let i = 0; i < outW * outH; i++) {
    const sa = alphaMap[i] * (sc[3] / 255);
    const idx = i * 4;
    out.data[idx] = sc[0];
    out.data[idx + 1] = sc[1];
    out.data[idx + 2] = sc[2];
    out.data[idx + 3] = clampByte(sa * 255);
  }

  // Composite original image over shadow
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const s = (y * img.width + x) * 4;
      const d = ((y + pad) * outW + (x + pad)) * 4;
      const fa = img.data[s + 3] / 255;
      const ba = out.data[d + 3] / 255;
      const oa = fa + ba * (1 - fa);
      if (oa > 0) {
        out.data[d] = clampByte((img.data[s] * fa + out.data[d] * ba * (1 - fa)) / oa);
        out.data[d + 1] = clampByte((img.data[s + 1] * fa + out.data[d + 1] * ba * (1 - fa)) / oa);
        out.data[d + 2] = clampByte((img.data[s + 2] * fa + out.data[d + 2] * ba * (1 - fa)) / oa);
        out.data[d + 3] = clampByte(oa * 255);
      }
    }
  }
  return out;
}

function withinMask(shape, x, y) {
  if (shape === 'circle' || shape === 'oval') return x * x + y * y <= 1;
  if (shape === 'squircle') return x ** 4 + y ** 4 <= 1;
  if (shape === 'hexagon') return Math.abs(x) + .5 * Math.abs(y) <= 1;
  if (shape === 'star') {
    const a = Math.PI / 5;
    const t = Math.abs(((Math.atan2(x, -y) + 11 * a) % (2 * a)) - a);
    const inner = .42;
    return Math.hypot(x, y) * (Math.sin(t) + inner * Math.sin(a - t)) <= inner * Math.sin(a);
  }
  return true;
}
