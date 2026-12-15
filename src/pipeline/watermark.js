/**
 * Watermarking, text/logo/tiled stamps, local QR code generator, EXIF stamps, and LSB steganography.
 * Covers Módulo 9.
 */

import {
  clamp,
  clampByte,
  cloneImageData,
  createCanvas2D,
  createImageData,
  luminance,
  parseColor
} from './image-data.js';
import { resize, rotate } from './geometry.js';
import { blendImages, strokeOutline } from './transparency.js';

/**
 * Compact 5x7 printable ASCII bitmap font (each char is 7 rows of 5-bit masks, MSB = left).
 * Ensures crisp, zero-dependency text watermarking in both headless Node.js and Web Workers.
 */
const FONT_5X7 = {
  ' ': [0, 0, 0, 0, 0, 0, 0],
  '!': [4, 4, 4, 4, 4, 0, 4],
  '"': [10, 10, 10, 0, 0, 0, 0],
  '#': [10, 31, 10, 10, 31, 10, 0],
  '$': [4, 15, 20, 14, 5, 30, 4],
  '%': [24, 25, 2, 4, 8, 19, 3],
  '&': [12, 18, 20, 8, 21, 18, 13],
  "'": [4, 4, 8, 0, 0, 0, 0],
  '(': [2, 4, 8, 8, 8, 4, 2],
  ')': [8, 4, 2, 2, 2, 4, 8],
  '*': [0, 4, 21, 14, 21, 4, 0],
  '+': [0, 4, 4, 31, 4, 4, 0],
  ',': [0, 0, 0, 0, 4, 4, 8],
  '-': [0, 0, 0, 31, 0, 0, 0],
  '.': [0, 0, 0, 0, 0, 12, 12],
  '/': [1, 1, 2, 4, 8, 16, 16],
  '0': [14, 17, 19, 21, 25, 17, 14],
  '1': [4, 12, 4, 4, 4, 4, 14],
  '2': [14, 17, 1, 6, 8, 16, 31],
  '3': [31, 2, 4, 6, 1, 17, 14],
  '4': [2, 6, 10, 18, 31, 2, 2],
  '5': [31, 16, 30, 1, 1, 17, 14],
  '6': [6, 8, 16, 30, 17, 17, 14],
  '7': [31, 1, 2, 4, 8, 8, 8],
  '8': [14, 17, 17, 14, 17, 17, 14],
  '9': [14, 17, 17, 15, 1, 2, 12],
  ':': [0, 12, 12, 0, 12, 12, 0],
  ';': [0, 12, 12, 0, 12, 4, 8],
  '<': [2, 4, 8, 16, 8, 4, 2],
  '=': [0, 0, 31, 0, 31, 0, 0],
  '>': [8, 4, 2, 1, 2, 4, 8],
  '?': [14, 17, 1, 2, 4, 0, 4],
  '@': [14, 17, 23, 21, 23, 16, 14],
  A: [14, 17, 17, 31, 17, 17, 17],
  B: [30, 17, 17, 30, 17, 17, 30],
  C: [14, 17, 16, 16, 16, 17, 14],
  D: [30, 17, 17, 17, 17, 17, 30],
  E: [31, 16, 16, 30, 16, 16, 31],
  F: [31, 16, 16, 30, 16, 16, 16],
  G: [14, 17, 16, 23, 17, 17, 15],
  H: [17, 17, 17, 31, 17, 17, 17],
  I: [14, 4, 4, 4, 4, 4, 14],
  J: [7, 2, 2, 2, 2, 18, 12],
  K: [17, 18, 20, 24, 20, 18, 17],
  L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 21, 17, 17, 17],
  N: [17, 25, 21, 19, 17, 17, 17],
  O: [14, 17, 17, 17, 17, 17, 14],
  P: [30, 17, 17, 30, 16, 16, 16],
  Q: [14, 17, 17, 17, 21, 18, 13],
  R: [30, 17, 17, 30, 20, 18, 17],
  S: [15, 16, 16, 14, 1, 1, 30],
  T: [31, 4, 4, 4, 4, 4, 4],
  U: [17, 17, 17, 17, 17, 17, 14],
  V: [17, 17, 17, 17, 17, 10, 4],
  W: [17, 17, 17, 21, 21, 27, 17],
  X: [17, 17, 10, 4, 10, 17, 17],
  Y: [17, 17, 10, 4, 4, 4, 4],
  Z: [31, 1, 2, 4, 8, 16, 31],
  '[': [14, 8, 8, 8, 8, 8, 14],
  '\\': [16, 16, 8, 4, 2, 1, 1],
  ']': [14, 2, 2, 2, 2, 2, 14],
  '^': [4, 10, 17, 0, 0, 0, 0],
  _: [0, 0, 0, 0, 0, 0, 31],
  '©': [14, 17, 21, 21, 21, 17, 14]
};

function normalizeGlyphChar(ch) {
  if (FONT_5X7[ch]) return ch;
  const up = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  return FONT_5X7[up] ? up : '?';
}

/**
 * Render a text string into an isolated ImageData stamp (uses Canvas2D if available & requested, else built-in bitmap font).
 */
export function renderTextStamp(text, opts = {}) {
  const {
    fontSize = 21,
    fontFamily = 'sans-serif',
    color = '#ffffff',
    strokeColor = null,
    strokeWidth = 0,
    shadowColor = null,
    useCanvas2D = false
  } = opts;

  const str = String(text || '');
  if (!str) return createImageData(1, 1);

  if (useCanvas2D) {
    const probe = createCanvas2D(16, 16);
    if (probe) {
      probe.ctx.font = `bold ${fontSize}px ${fontFamily}`;
      const metrics = probe.ctx.measureText(str);
      const pad = Math.ceil(strokeWidth * 2 + 8);
      const w = Math.max(1, Math.ceil(metrics.width) + pad * 2);
      const h = Math.max(1, Math.ceil(fontSize * 1.4) + pad * 2);
      const surface = createCanvas2D(w, h);
      if (surface) {
        surface.ctx.font = `bold ${fontSize}px ${fontFamily}`;
        surface.ctx.textAlign = 'center';
        surface.ctx.textBaseline = 'middle';
        if (strokeColor && strokeWidth > 0) {
          surface.ctx.strokeStyle = strokeColor;
          surface.ctx.lineWidth = strokeWidth * 2;
          surface.ctx.strokeText(str, w / 2, h / 2);
        }
        surface.ctx.fillStyle = typeof color === 'string' ? color : `rgba(${parseColor(color).join(',')})`;
        surface.ctx.fillText(str, w / 2, h / 2);
        return surface.ctx.getImageData(0, 0, w, h);
      }
    }
  }

  // Deterministic 5x7 bitmap font scaled to fontSize
  const scale = Math.max(1, Math.round(fontSize / 7));
  const charAdvance = 6 * scale;
  const pad = Math.max(2, Math.ceil(strokeWidth) + (shadowColor ? scale : 0));
  const textW = str.length * charAdvance - scale;
  const textH = 7 * scale;
  const outW = Math.max(1, textW + pad * 2);
  const outH = Math.max(1, textH + pad * 2);

  let stamp = createImageData(outW, outH);
  const fg = parseColor(color);
  const sh = shadowColor ? parseColor(shadowColor) : null;

  const drawPass = (ox, oy, rgba) => {
    for (let i = 0; i < str.length; i++) {
      const glyph = FONT_5X7[normalizeGlyphChar(str[i])];
      const baseX = ox + i * charAdvance;
      for (let gr = 0; gr < 7; gr++) {
        const rowBits = glyph[gr];
        for (let gc = 0; gc < 5; gc++) {
          if ((rowBits >> (4 - gc)) & 1) {
            for (let sy = 0; sy < scale; sy++) {
              const py = oy + gr * scale + sy;
              if (py < 0 || py >= outH) continue;
              for (let sx = 0; sx < scale; sx++) {
                const px = baseX + gc * scale + sx;
                if (px < 0 || px >= outW) continue;
                const idx = (py * outW + px) * 4;
                stamp.data[idx] = rgba[0];
                stamp.data[idx + 1] = rgba[1];
                stamp.data[idx + 2] = rgba[2];
                stamp.data[idx + 3] = rgba[3];
              }
            }
          }
        }
      }
    }
  };

  if (sh) {
    drawPass(pad + Math.max(1, Math.round(scale * 0.5)), pad + Math.max(1, Math.round(scale * 0.5)), sh);
  }
  drawPass(pad, pad, fg);

  if (strokeColor && strokeWidth > 0) {
    stamp = strokeOutline(stamp, { width: strokeWidth, color: strokeColor });
  }
  return stamp;
}

/**
 * Compute 9-point grid coordinates ('top-left', 'top-center', 'top-right', 'middle-left', 'center',
 * 'middle-right', 'bottom-left', 'bottom-center', 'bottom-right') with safeArea and pixel offsets.
 */
export function ninePointPosition(canvasW, canvasH, itemW, itemH, opts = {}) {
  const {
    position = 'bottom-right',
    offsetX = 12,
    offsetY = 12,
    safeArea = 0 // e.g. 0.08 for 8% safe zone margin on Reels/TikTok
  } = opts;

  const marginX = Math.round(canvasW * safeArea) + offsetX;
  const marginY = Math.round(canvasH * safeArea) + offsetY;

  let x = marginX;
  let y = marginY;

  if (position.includes('center') || position === 'middle') {
    if (position.startsWith('top-') || position.startsWith('bottom-')) {
      x = Math.round((canvasW - itemW) / 2);
    } else if (position === 'center') {
      x = Math.round((canvasW - itemW) / 2);
      y = Math.round((canvasH - itemH) / 2);
    }
  }
  if (position.endsWith('right')) {
    x = canvasW - itemW - marginX;
  } else if (position.endsWith('left')) {
    x = marginX;
  }

  if (position.startsWith('middle-')) {
    y = Math.round((canvasH - itemH) / 2);
  } else if (position.startsWith('bottom-')) {
    y = canvasH - itemH - marginY;
  } else if (position.startsWith('top-')) {
    y = marginY;
  }

  return { x, y };
}

/**
 * Choose an adaptive light or dark color based on average background luminance in the target region.
 */
export function adaptiveContrastColor(img, x, y, w, h, lightColor = '#ffffff', darkColor = '#111111') {
  const x0 = clamp(Math.round(x), 0, img.width - 1);
  const y0 = clamp(Math.round(y), 0, img.height - 1);
  const x1 = clamp(Math.round(x + w), x0 + 1, img.width);
  const y1 = clamp(Math.round(y + h), y0 + 1, img.height);

  let lumSum = 0, count = 0;
  for (let py = y0; py < y1; py++) {
    for (let px = x0; px < x1; px++) {
      const idx = (py * img.width + px) * 4;
      lumSum += luminance(img.data[idx], img.data[idx + 1], img.data[idx + 2]);
      count++;
    }
  }
  const avgLum = count > 0 ? lumSum / count : 128;
  return avgLum > 140 ? darkColor : lightColor;
}

/**
 * Apply a text watermark with 9-point placement, rotation, blend mode, shadow/stroke, and adaptive color.
 */
export function watermarkText(img, opts = {}) {
  const {
    text = 'PIXLIM',
    fontSize = Math.max(14, Math.round(img.width * 0.05)),
    color = '#ffffff',
    adaptive = false,
    opacity = 0.85,
    position = 'bottom-right',
    offsetX = 12,
    offsetY = 12,
    safeArea = 0,
    rotation = 0,
    blendMode = 'normal',
    strokeColor = null,
    strokeWidth = 0,
    shadowColor = null
  } = opts;

  let probeStamp = renderTextStamp(text, { fontSize, color, strokeColor, strokeWidth, shadowColor });
  if (rotation !== 0) probeStamp = rotate(probeStamp, rotation);

  const pos = ninePointPosition(img.width, img.height, probeStamp.width, probeStamp.height, {
    position,
    offsetX,
    offsetY,
    safeArea
  });

  if (adaptive) {
    const chosen = adaptiveContrastColor(img, pos.x, pos.y, probeStamp.width, probeStamp.height);
    probeStamp = renderTextStamp(text, { fontSize, color: chosen, strokeColor, strokeWidth, shadowColor });
    if (rotation !== 0) probeStamp = rotate(probeStamp, rotation);
  }

  return blendImages(img, probeStamp, {
    mode: blendMode,
    opacity,
    x: pos.x,
    y: pos.y
  });
}

/**
 * Apply an image/logo watermark with proportional scaling, 9-point placement, rotation, opacity, and blend mode.
 */
export function watermarkLogo(img, logoImg, opts = {}) {
  if (!logoImg || !logoImg.data) throw new Error('watermarkLogo requires a valid logo ImageData');
  const {
    scale = 0.2, // fraction of base image width if <= 1, or explicit pixel width if > 1
    opacity = 0.85,
    position = 'bottom-right',
    offsetX = 12,
    offsetY = 12,
    safeArea = 0,
    rotation = 0,
    blendMode = 'normal'
  } = opts;

  const targetW = scale <= 1
    ? Math.max(1, Math.round(img.width * scale))
    : Math.max(1, Math.round(scale));
  let stamp = targetW === logoImg.width ? logoImg : resize(logoImg, { width: targetW });
  if (rotation !== 0) stamp = rotate(stamp, rotation);

  const pos = ninePointPosition(img.width, img.height, stamp.width, stamp.height, {
    position,
    offsetX,
    offsetY,
    safeArea
  });

  return blendImages(img, stamp, {
    mode: blendMode,
    opacity,
    x: pos.x,
    y: pos.y
  });
}

/**
 * Diagonal repeating tiled watermark across the entire image (text or logo).
 */
export function watermarkTiled(img, opts = {}) {
  const {
    text = 'CONFIDENCIAL',
    logo = null,
    fontSize = 18,
    color = '#ffffff',
    opacity = 0.25,
    angle = -30,
    gapX = 40,
    gapY = 40,
    blendMode = 'normal'
  } = opts;

  let tile = logo
    ? cloneImageData(logo)
    : renderTextStamp(text, { fontSize, color });
  if (angle !== 0) tile = rotate(tile, angle);

  const stepX = Math.max(8, tile.width + gapX);
  const stepY = Math.max(8, tile.height + gapY);

  let out = cloneImageData(img);
  for (let y = -tile.height; y < img.height + tile.height; y += stepY) {
    const rowShift = (Math.floor(y / stepY) & 1) ? Math.round(stepX / 2) : 0;
    for (let x = -tile.width + rowShift; x < img.width + tile.width; x += stepX) {
      out = blendImages(out, tile, { mode: blendMode, opacity, x, y });
    }
  }
  return out;
}

/**
 * EXIF date/time or filename photo corner stamp.
 */
export function watermarkExifStamp(img, opts = {}) {
  const {
    date = '2026-01-01',
    filename = '',
    color = '#ff9800',
    shadowColor = 'rgba(0,0,0,0.75)',
    position = 'bottom-right',
    fontSize = Math.max(14, Math.round(img.width * 0.04)),
    opacity = 0.95
  } = opts;

  const label = [filename, date].filter(Boolean).join('  ');
  return watermarkText(img, {
    text: label,
    fontSize,
    color,
    shadowColor,
    position,
    opacity
  });
}

/**
 * One-click protection banner ("AMOSTRA", "CONFIDENCIAL").
 */
export function protectionBanner(img, opts = {}) {
  const {
    label = 'AMOSTRA',
    opacity = 0.45,
    color = '#ff1744'
  } = opts;
  return watermarkText(img, {
    text: label,
    fontSize: Math.max(21, Math.round(img.width * 0.12)),
    color,
    strokeColor: '#ffffff',
    strokeWidth: 1,
    position: 'center',
    rotation: -25,
    opacity
  });
}

// ============================================================================
// 100% Local ISO/IEC 18004 QR Code Generator (Byte Mode, Versions 1..5, ECC-L)
// ============================================================================

const QR_VERSION_L_SPECS = [
  null,
  { version: 1, size: 21, dataBytes: 19, ecBytes: 7, align: [] },
  { version: 2, size: 25, dataBytes: 34, ecBytes: 10, align: [6, 18] },
  { version: 3, size: 29, dataBytes: 55, ecBytes: 15, align: [6, 22] },
  { version: 4, size: 33, dataBytes: 80, ecBytes: 20, align: [6, 26] },
  { version: 5, size: 37, dataBytes: 108, ecBytes: 26, align: [6, 30] }
];

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function rsEncode(data, ecLen) {
  const gen = rsGeneratorPoly(ecLen);
  const rem = new Uint8Array(ecLen);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecLen - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecLen; j++) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return rem;
}

function qrFormatBits(ecIndicator, mask) {
  const data = ((ecIndicator & 3) << 3) | (mask & 7);
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) {
    if ((rem >> i) & 1) rem ^= 0x537 << (i - 10);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

/**
 * Generate a boolean 2D matrix (true = dark module) for a standard QR Code.
 * @param {string} text - UTF-8 string up to 106 bytes
 * @returns {boolean[][]}
 */
export function generateQrMatrix(text) {
  const utf8 = new TextEncoder().encode(String(text));
  const spec = QR_VERSION_L_SPECS.find((s) => s && utf8.length + 2 <= s.dataBytes);
  if (!spec) {
    throw new Error(`QR payload too long (${utf8.length} bytes; max 106 bytes supported)`);
  }

  const { size, dataBytes, ecBytes, align } = spec;

  // Encode Byte Mode (0100) + 8-bit length + bytes + terminator + pad bytes
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };
  pushBits(0b0100, 4);
  pushBits(utf8.length, 8);
  for (const b of utf8) pushBits(b, 8);

  const maxDataBits = dataBytes * 8;
  for (let i = 0; i < 4 && bits.length < maxDataBits; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords = new Uint8Array(dataBytes);
  for (let i = 0; i < bits.length / 8; i++) {
    let byte = 0;
    for (let b = 0; b < 8; b++) byte = (byte << 1) | bits[i * 8 + b];
    codewords[i] = byte;
  }
  const pads = [0xec, 0x11];
  for (let i = bits.length / 8, p = 0; i < dataBytes; i++, p++) {
    codewords[i] = pads[p & 1];
  }

  const ec = rsEncode(codewords, ecBytes);
  const allBytes = new Uint8Array(dataBytes + ecBytes);
  allBytes.set(codewords, 0);
  allBytes.set(ec, dataBytes);

  const modules = Array.from({ length: size }, () => Array(size).fill(false));
  const isFunction = Array.from({ length: size }, () => Array(size).fill(false));

  const setFunc = (r, c, dark) => {
    if (r >= 0 && r < size && c >= 0 && c < size) {
      modules[r][c] = Boolean(dark);
      isFunction[r][c] = true;
    }
  };

  // Finder patterns + separators
  const placeFinder = (topR, leftC) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const dist = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
        const dark = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6 && (dist === 3 || dist <= 1);
        setFunc(topR + dr, leftC + dc, dark);
      }
    }
  };
  placeFinder(0, 0);
  placeFinder(0, size - 7);
  placeFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  for (const ar of align) {
    for (const ac of align) {
      if ((ar === 6 && ac === 6) || (ar === 6 && ac === size - 7) || (ar === size - 7 && ac === 6)) {
        continue;
      }
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFunc(ar + dr, ac + dc, dist !== 1);
        }
      }
    }
  }

  // Reserve format info & dark module
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      if (!isFunction[8][i]) setFunc(8, i, false);
      if (!isFunction[i][8]) setFunc(i, 8, false);
    }
  }
  for (let i = 0; i < 8; i++) {
    setFunc(8, size - 1 - i, false);
    setFunc(size - 1 - i, 8, false);
  }
  setFunc(size - 8, 8, true); // Dark module

  // Place data bits in upward/downward 2-col zigzag
  let bitIdx = 0;
  const totalBits = allBytes.length * 8;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      const r = upward ? size - 1 - vert : vert;
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        if (!isFunction[r][c]) {
          let dark = false;
          if (bitIdx < totalBits) {
            dark = ((allBytes[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1) === 1;
            bitIdx++;
          }
          // Apply Mask 0: (r + c) % 2 === 0
          if ((r + c) % 2 === 0) dark = !dark;
          modules[r][c] = dark;
        }
      }
    }
    upward = !upward;
  }

  // Write Format Information (ECC Level L = 0b01, Mask = 0)
  const fmt = qrFormatBits(0b01, 0);
  for (let i = 0; i <= 5; i++) setFunc(8, i, ((fmt >> (14 - i)) & 1) === 1);
  setFunc(8, 7, ((fmt >> 8) & 1) === 1);
  setFunc(8, 8, ((fmt >> 7) & 1) === 1);
  setFunc(7, 8, ((fmt >> 6) & 1) === 1);
  for (let i = 9; i < 15; i++) setFunc(14 - i, 8, ((fmt >> (14 - i)) & 1) === 1);

  for (let i = 0; i < 8; i++) setFunc(8, size - 1 - i, ((fmt >> i) & 1) === 1);
  for (let i = 8; i < 15; i++) setFunc(size - 15 + i, 8, ((fmt >> i) & 1) === 1);

  return modules;
}

/**
 * Render a QR code matrix into an ImageData object.
 */
export function renderQrImageData(text, opts = {}) {
  const {
    moduleSize = 3,
    margin = 2,
    darkColor = '#000000',
    lightColor = '#ffffff'
  } = opts;
  const matrix = generateQrMatrix(text);
  const n = matrix.length;
  const ms = Math.max(1, Math.round(moduleSize));
  const mg = Math.max(0, Math.round(margin));
  const dim = (n + mg * 2) * ms;
  const out = createImageData(dim, dim);
  const dark = parseColor(darkColor);
  const light = parseColor(lightColor);

  for (let y = 0; y < dim; y++) {
    const mr = Math.floor(y / ms) - mg;
    for (let x = 0; x < dim; x++) {
      const mc = Math.floor(x / ms) - mg;
      const isDark = mr >= 0 && mr < n && mc >= 0 && mc < n && matrix[mr][mc];
      const c = isDark ? dark : light;
      const idx = (y * dim + x) * 4;
      out.data[idx] = c[0];
      out.data[idx + 1] = c[1];
      out.data[idx + 2] = c[2];
      out.data[idx + 3] = c[3];
    }
  }
  return out;
}

/**
 * Generate a local QR Code and apply it as a corner watermark.
 */
export function watermarkQr(img, opts = {}) {
  const {
    text = 'https://pixlim.app',
    size = Math.max(42, Math.round(Math.min(img.width, img.height) * 0.2)),
    position = 'bottom-right',
    offsetX = 8,
    offsetY = 8,
    opacity = 0.95,
    darkColor = '#000000',
    lightColor = '#ffffff'
  } = opts;

  const matrix = generateQrMatrix(text);
  const moduleSize = Math.max(1, Math.floor(size / (matrix.length + 4)));
  const qrImg = renderQrImageData(text, { moduleSize, margin: 2, darkColor, lightColor });

  const pos = ninePointPosition(img.width, img.height, qrImg.width, qrImg.height, {
    position,
    offsetX,
    offsetY
  });

  return blendImages(img, qrImg, { opacity, x: pos.x, y: pos.y });
}

// ============================================================================
// Invisible LSB Steganography Watermark (Embedder & Reader)
// ============================================================================

const LSB_MAGIC = [0x50, 0x58, 0x4c, 0x4d]; // "PXLM"

function crc16(bytes) {
  let crc = 0xffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i] << 8;
    for (let b = 0; b < 8; b++) {
      crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc;
}

/**
 * Embed an invisible authorship string in the RGB least-significant bits of ImageData.
 * Packet format: 4-byte magic "PXLM" + 2-byte big-endian payload length + UTF-8 payload + 2-byte CRC-16.
 */
export function embedLsbWatermark(img, message) {
  const payload = new TextEncoder().encode(String(message));
  if (payload.length > 65535) {
    throw new Error('LSB message exceeds 65535 bytes');
  }
  const packetLen = 4 + 2 + payload.length + 2;
  const requiredBits = packetLen * 8;
  const availableBits = img.width * img.height * 3; // R, G, B channels
  if (requiredBits > availableBits) {
    throw new Error(`Image too small for LSB watermark: needs ${requiredBits} bits, has ${availableBits}`);
  }

  const packet = new Uint8Array(packetLen);
  packet.set(LSB_MAGIC, 0);
  packet[4] = (payload.length >> 8) & 0xff;
  packet[5] = payload.length & 0xff;
  packet.set(payload, 6);
  const checksum = crc16(payload);
  packet[6 + payload.length] = (checksum >> 8) & 0xff;
  packet[7 + payload.length] = checksum & 0xff;

  const out = cloneImageData(img);
  const d = out.data;
  let bitIdx = 0;

  for (let i = 0; i < d.length && bitIdx < requiredBits; i += 4) {
    for (let c = 0; c < 3 && bitIdx < requiredBits; c++) {
      const bit = (packet[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1;
      d[i + c] = (d[i + c] & 0xfe) | bit;
      bitIdx++;
    }
  }
  return out;
}

/**
 * Extract an invisible LSB steganography watermark from ImageData.
 * Returns the decoded UTF-8 string, or null if no valid watermark is present.
 */
export function extractLsbWatermark(img) {
  const d = img.data;
  const totalBits = img.width * img.height * 3;
  if (totalBits < 64) return null; // Minimum 8 bytes (magic + len + crc)

  const readByteAtBit = (startBit) => {
    let val = 0;
    for (let b = 0; b < 8; b++) {
      const bitPos = startBit + b;
      const pixelIdx = Math.floor(bitPos / 3) * 4;
      const ch = bitPos % 3;
      val = (val << 1) | (d[pixelIdx + ch] & 1);
    }
    return val;
  };

  for (let i = 0; i < 4; i++) {
    if (readByteAtBit(i * 8) !== LSB_MAGIC[i]) return null;
  }

  const payloadLen = (readByteAtBit(32) << 8) | readByteAtBit(40);
  const totalBytes = 8 + payloadLen;
  if (totalBytes * 8 > totalBits) return null;

  const payload = new Uint8Array(payloadLen);
  for (let i = 0; i < payloadLen; i++) {
    payload[i] = readByteAtBit((6 + i) * 8);
  }
  const expectedCrc = (readByteAtBit((6 + payloadLen) * 8) << 8) | readByteAtBit((7 + payloadLen) * 8);
  if (crc16(payload) !== expectedCrc) return null;

  return new TextDecoder().decode(payload);
}
