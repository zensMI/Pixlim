/**
 * Color, light, tone mapping, curves, levels, HSL, duotone, and .cube 3D LUT operations.
 * Covers Módulo 5.
 */

import {
  clamp,
  clampByte,
  cloneImageData,
  createImageData,
  hslToRgb,
  luminance,
  parseColor,
  rgbToHsl
} from './image-data.js';

/**
 * Adjust brightness (-100 to +100).
 */
export function brightness(img, amount = 0) {
  const delta = (clamp(Number(amount) || 0, -100, 100) / 100) * 255;
  const out = cloneImageData(img);
  const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = clampByte(d[i] + delta);
    d[i + 1] = clampByte(d[i + 1] + delta);
    d[i + 2] = clampByte(d[i + 2] + delta);
  }
  return out;
}

/**
 * Adjust contrast (-100 to +100).
 */
export function contrast(img, amount = 0) {
  const c = clamp(Number(amount) || 0, -100, 100) * 2.55;
  const factor = (259 * (c + 255)) / (255 * (259 - c));
  const out = cloneImageData(img);
  const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = clampByte(factor * (d[i] - 128) + 128);
    d[i + 1] = clampByte(factor * (d[i + 1] - 128) + 128);
    d[i + 2] = clampByte(factor * (d[i + 2] - 128) + 128);
  }
  return out;
}

/**
 * Adjust saturation (-100 to +100).
 */
export function saturation(img, amount = 0) {
  const factor = 1 + clamp(Number(amount) || 0, -100, 100) / 100;
  const out = cloneImageData(img);
  const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    const lum = luminance(d[i], d[i + 1], d[i + 2]);
    d[i] = clampByte(lum + (d[i] - lum) * factor);
    d[i + 1] = clampByte(lum + (d[i + 1] - lum) * factor);
    d[i + 2] = clampByte(lum + (d[i + 2] - lum) * factor);
  }
  return out;
}

/**
 * Adjust vibrance (-100 to +100), boosting muted colors while protecting saturated colors and skin tones.
 */
export function vibrance(img, amount = 0) {
  const amt = clamp(Number(amount) || 0, -100, 100) / 100;
  const out = cloneImageData(img);
  const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const sat = max === 0 ? 0 : (max - min) / max;
    // Skin-tone protection around warm orange-red hues
    const isWarmSkin = r > g && g > b && (r - b) > 25;
    const skinWeight = isWarmSkin ? 0.5 : 1.0;
    const boost = 1 + amt * (1 - sat) * skinWeight;
    const avg = (r + g + b) / 3;
    d[i] = clampByte(avg + (r - avg) * boost);
    d[i + 1] = clampByte(avg + (g - avg) * boost);
    d[i + 2] = clampByte(avg + (b - avg) * boost);
  }
  return out;
}

function kelvinToRgbMultipliers(kelvin) {
  const temp = clamp(kelvin, 1000, 40000) / 100;
  let r, g, b;
  if (temp <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(temp) - 161.1195681661;
    b = temp <= 19 ? 0 : 138.5177312231 * Math.log(temp - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * (temp - 60) ** -0.1332047592;
    g = 288.1221695283 * (temp - 60) ** -0.0755148492;
    b = 255;
  }
  return [clamp(r, 0, 255) / 255, clamp(g, 0, 255) / 255, clamp(b, 0, 255) / 255];
}

/**
 * Adjust color temperature.
 * Accepts either a relative shift (-100..+100, positive = warmer) or Kelvin (>= 1000, neutral = 6500K).
 */
export function temperature(img, value = 0) {
  const out = cloneImageData(img);
  const d = out.data;
  const num = Number(value) || 0;

  if (num >= 1000) {
    const [kr, kg, kb] = kelvinToRgbMultipliers(num);
    const [nr, ng, nb] = kelvinToRgbMultipliers(6500);
    // Normalize multipliers to preserve Rec.709 luminance
    let mr = nr / Math.max(0.05, kr);
    let mg = ng / Math.max(0.05, kg);
    let mb = nb / Math.max(0.05, kb);
    const lumScale = 0.2126 * mr + 0.7152 * mg + 0.0722 * mb;
    mr /= lumScale;
    mg /= lumScale;
    mb /= lumScale;
    for (let i = 0; i < d.length; i += 4) {
      d[i] = clampByte(d[i] * mr);
      d[i + 1] = clampByte(d[i + 1] * mg);
      d[i + 2] = clampByte(d[i + 2] * mb);
    }
    return out;
  }

  const shift = clamp(num, -100, 100) * 0.8;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = clampByte(d[i] + shift);
    d[i + 1] = clampByte(d[i + 1] + shift * 0.15);
    d[i + 2] = clampByte(d[i + 2] - shift);
  }
  return out;
}

/**
 * Adjust green/magenta tint (-100 to +100).
 */
export function tint(img, amount = 0) {
  const shift = clamp(Number(amount) || 0, -100, 100) * 0.6;
  const out = cloneImageData(img);
  const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = clampByte(d[i] + shift * 0.5);
    d[i + 1] = clampByte(d[i + 1] - shift);
    d[i + 2] = clampByte(d[i + 2] + shift * 0.5);
  }
  return out;
}

/**
 * Adjust photographic exposure in EV stops (-5 to +5).
 */
export function exposure(img, ev = 0) {
  const mult = 2 ** clamp(Number(ev) || 0, -8, 8);
  const out = cloneImageData(img);
  const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = clampByte(d[i] * mult);
    d[i + 1] = clampByte(d[i + 1] * mult);
    d[i + 2] = clampByte(d[i + 2] * mult);
  }
  return out;
}

/**
 * Adjust highlights and shadows independently (-100 to +100 each).
 */
export function highlightsShadows(img, opts = {}) {
  const { highlights = 0, shadows = 0, whites = 0, blacks = 0 } = opts;
  const hAmt = clamp(highlights, -100, 100) / 100;
  const sAmt = clamp(shadows, -100, 100) / 100;
  const wAmt = clamp(whites, -100, 100) / 100;
  const bAmt = clamp(blacks, -100, 100) / 100;

  const out = cloneImageData(img);
  const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    const lum = luminance(d[i], d[i + 1], d[i + 2]) / 255;
    const shadowMask = (1 - lum) ** 2;
    const highlightMask = lum ** 2;
    const whiteMask = lum ** 4;
    const blackMask = (1 - lum) ** 4;

    const delta =
      (sAmt * shadowMask * 90) +
      (hAmt * highlightMask * 90) +
      (wAmt * whiteMask * 60) +
      (bAmt * blackMask * 60);

    d[i] = clampByte(d[i] + delta);
    d[i + 1] = clampByte(d[i + 1] + delta);
    d[i + 2] = clampByte(d[i + 2] + delta);
  }
  return out;
}

/**
 * Apply gamma correction (gamma > 0).
 */
export function gamma(img, gammaValue = 1.0) {
  const g = clamp(Number(gammaValue) || 1, 0.05, 10);
  const inv = 1 / g;
  const lut = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    lut[i] = clampByte(255 * (i / 255) ** inv);
  }
  const out = cloneImageData(img);
  const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = lut[d[i]];
    d[i + 1] = lut[d[i + 1]];
    d[i + 2] = lut[d[i + 2]];
  }
  return out;
}

/**
 * Build a 256-entry LUT from sorted control points [[x0, y0], [x1, y1], ...] using monotone cubic interpolation.
 * @param {Array<[number, number]>} points
 * @returns {Uint8Array}
 */
export function buildCurveLut(points) {
  const lut = new Uint8Array(256);
  if (!points || points.length === 0) {
    for (let i = 0; i < 256; i++) lut[i] = i;
    return lut;
  }
  const sorted = [...points]
    .map(([x, y]) => [clamp(x, 0, 255), clamp(y, 0, 255)])
    .sort((a, b) => a[0] - b[0]);

  if (sorted.length === 1) {
    lut.fill(clampByte(sorted[0][1]));
    return lut;
  }

  // Deduplicate identical X coordinates
  const pts = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i][0] > pts[pts.length - 1][0]) pts.push(sorted[i]);
    else pts[pts.length - 1] = sorted[i];
  }

  const n = pts.length;
  if (n === 1) {
    lut.fill(clampByte(pts[0][1]));
    return lut;
  }

  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const dys = [];
  const dxs = [];
  const ms = [];
  for (let i = 0; i < n - 1; i++) {
    const dx = xs[i + 1] - xs[i];
    const dy = ys[i + 1] - ys[i];
    dxs.push(dx);
    dys.push(dy);
    ms.push(dy / dx);
  }

  const c1s = [ms[0]];
  for (let i = 0; i < dxs.length - 1; i++) {
    const m = ms[i], mNext = ms[i + 1];
    if (m * mNext <= 0) {
      c1s.push(0);
    } else {
      const dx = dxs[i], dxNext = dxs[i + 1], common = dx + dxNext;
      c1s.push((3 * common) / ((common + dxNext) / m + (common + dx) / mNext));
    }
  }
  c1s.push(ms[ms.length - 1]);

  const c2s = [];
  const c3s = [];
  for (let i = 0; i < c1s.length - 1; i++) {
    const c1 = c1s[i], m = ms[i], invDx = 1 / dxs[i], common = c1 + c1s[i + 1] - m - m;
    c2s.push((m - c1 - common) * invDx);
    c3s.push(common * invDx * invDx);
  }

  for (let x = 0; x < 256; x++) {
    if (x <= xs[0]) {
      lut[x] = clampByte(ys[0]);
    } else if (x >= xs[n - 1]) {
      lut[x] = clampByte(ys[n - 1]);
    } else {
      let seg = 0;
      while (seg < n - 2 && x > xs[seg + 1]) seg++;
      const diff = x - xs[seg];
      const y = ys[seg] + c1s[seg] * diff + c2s[seg] * diff ** 2 + c3s[seg] * diff ** 3;
      lut[x] = clampByte(y);
    }
  }
  return lut;
}

/**
 * Apply RGB & Master tone curves.
 * @param {{ width: number, height: number, data: Uint8ClampedArray }} img
 * @param {{ master?: Array<[number, number]>, r?: Array<[number, number]>, g?: Array<[number, number]>, b?: Array<[number, number]> }} curvesSpec
 */
export function curves(img, curvesSpec = {}) {
  const mLut = buildCurveLut(curvesSpec.master);
  const rLut = buildCurveLut(curvesSpec.r);
  const gLut = buildCurveLut(curvesSpec.g);
  const bLut = buildCurveLut(curvesSpec.b);

  const out = cloneImageData(img);
  const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = rLut[mLut[d[i]]];
    d[i + 1] = gLut[mLut[d[i + 1]]];
    d[i + 2] = bLut[mLut[d[i + 2]]];
  }
  return out;
}

/**
 * Adjust input/output levels and midtone gamma.
 */
export function levels(img, opts = {}) {
  const {
    inBlack = 0,
    inWhite = 255,
    gamma: midGamma = 1.0,
    outBlack = 0,
    outWhite = 255
  } = opts;
  const inRange = Math.max(1, inWhite - inBlack);
  const outRange = outWhite - outBlack;
  const invGamma = 1 / clamp(midGamma, 0.05, 10);

  const lut = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    const norm = clamp((i - inBlack) / inRange, 0, 1);
    const g = norm ** invGamma;
    lut[i] = clampByte(outBlack + g * outRange);
  }

  const out = cloneImageData(img);
  const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = lut[d[i]];
    d[i + 1] = lut[d[i + 1]];
    d[i + 2] = lut[d[i + 2]];
  }
  return out;
}

/**
 * Auto-levels / auto-contrast by stretching histogram with optional percentile clipping.
 */
export function autoLevels(img, opts = {}) {
  const { clipPercent = 0.5 } = opts;
  const hist = new Uint32Array(256);
  const d = img.data;
  const totalPixels = img.width * img.height;
  for (let i = 0; i < d.length; i += 4) {
    hist[clampByte(luminance(d[i], d[i + 1], d[i + 2]))]++;
  }
  const clipCount = Math.floor((totalPixels * clipPercent) / 100);
  let acc = 0, inBlack = 0;
  while (inBlack < 255 && acc + hist[inBlack] <= clipCount) {
    acc += hist[inBlack++];
  }
  acc = 0;
  let inWhite = 255;
  while (inWhite > inBlack + 1 && acc + hist[inWhite] <= clipCount) {
    acc += hist[inWhite--];
  }
  return levels(img, { inBlack, inWhite });
}

/**
 * Gray-world auto white balance.
 */
export function autoWhiteBalance(img) {
  const d = img.data;
  let rSum = 0, gSum = 0, bSum = 0, count = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    rSum += d[i];
    gSum += d[i + 1];
    bSum += d[i + 2];
    count++;
  }
  if (count === 0) return cloneImageData(img);
  const rAvg = rSum / count || 1;
  const gAvg = gSum / count || 1;
  const bAvg = bSum / count || 1;
  const gray = (rAvg + gAvg + bAvg) / 3;
  const mr = gray / rAvg;
  const mg = gray / gAvg;
  const mb = gray / bAvg;

  const out = cloneImageData(img);
  for (let i = 0; i < out.data.length; i += 4) {
    out.data[i] = clampByte(out.data[i] * mr);
    out.data[i + 1] = clampByte(out.data[i + 1] * mg);
    out.data[i + 2] = clampByte(out.data[i + 2] * mb);
  }
  return out;
}

const HSL_BAND_CENTERS = {
  red: 0,
  orange: 30,
  yellow: 60,
  green: 120,
  cyan: 180,
  blue: 240,
  purple: 275,
  magenta: 315
};

function circularHueDistance(h1, h2) {
  const diff = Math.abs(((h1 - h2) % 360 + 540) % 360 - 180);
  return diff;
}

/**
 * Global and/or selective per-band HSL adjustments.
 * @param {{ width: number, height: number, data: Uint8ClampedArray }} img
 * @param {object} opts - { hue, saturation, lightness, bands: { red: { hue, saturation, lightness }, ... } }
 */
export function hsl(img, opts = {}) {
  const {
    hue = 0,
    saturation: satShift = 0,
    lightness = 0,
    bands = null
  } = opts;

  const out = cloneImageData(img);
  const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    let [h, s, l] = rgbToHsl(d[i], d[i + 1], d[i + 2]);
    let dh = hue;
    let ds = satShift / 100;
    let dl = lightness / 100;

    if (bands) {
      for (const [bandName, adj] of Object.entries(bands)) {
        const center = HSL_BAND_CENTERS[bandName];
        if (center === undefined || !adj) continue;
        const dist = circularHueDistance(h, center);
        const width = 45;
        if (dist < width) {
          const weight = 1 - dist / width;
          dh += (adj.hue || 0) * weight;
          ds += ((adj.saturation || 0) / 100) * weight;
          dl += ((adj.lightness || 0) / 100) * weight;
        }
      }
    }

    h = ((h + dh) % 360 + 360) % 360;
    s = clamp(s + ds, 0, 1);
    l = clamp(l + dl, 0, 1);
    const [nr, ng, nb] = hslToRgb(h, s, l);
    d[i] = nr;
    d[i + 1] = ng;
    d[i + 2] = nb;
  }
  return out;
}

/**
 * 3x3 RGB Channel Mixer.
 */
export function channelMixer(img, matrix = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) {
  const out = cloneImageData(img);
  const d = out.data;
  const [rRow, gRow, bRow] = matrix;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    d[i] = clampByte(r * rRow[0] + g * rRow[1] + b * rRow[2]);
    d[i + 1] = clampByte(r * gRow[0] + g * gRow[1] + b * gRow[2]);
    d[i + 2] = clampByte(r * bRow[0] + g * bRow[1] + b * bRow[2]);
  }
  return out;
}

/**
 * Convert to Rec.709 luminance-weighted grayscale.
 */
export function grayscale(img, opts = {}) {
  const { weights = [0.2126, 0.7152, 0.0722] } = opts;
  const out = cloneImageData(img);
  const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    const g = clampByte(d[i] * weights[0] + d[i + 1] * weights[1] + d[i + 2] * weights[2]);
    d[i] = g;
    d[i + 1] = g;
    d[i + 2] = g;
  }
  return out;
}

/**
 * Invert RGB colors (negative).
 */
export function invert(img) {
  const out = cloneImageData(img);
  const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = 255 - d[i];
    d[i + 1] = 255 - d[i + 1];
    d[i + 2] = 255 - d[i + 2];
  }
  return out;
}

/**
 * Posterize (reduce tonal levels per channel).
 */
export function posterize(img, numLevels = 4) {
  const lv = Math.max(2, Math.round(numLevels));
  const step = 255 / (lv - 1);
  const out = cloneImageData(img);
  const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = clampByte(Math.round(d[i] / step) * step);
    d[i + 1] = clampByte(Math.round(d[i + 1] / step) * step);
    d[i + 2] = clampByte(Math.round(d[i + 2] / step) * step);
  }
  return out;
}

/**
 * Pure black-and-white threshold.
 */
export function threshold(img, cutoff = 128) {
  const out = cloneImageData(img);
  const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    const v = luminance(d[i], d[i + 1], d[i + 2]) >= cutoff ? 255 : 0;
    d[i] = v;
    d[i + 1] = v;
    d[i + 2] = v;
  }
  return out;
}

/**
 * Configurable sepia tone (intensity 0..1).
 */
export function sepia(img, intensity = 1.0) {
  const t = clamp(intensity, 0, 1);
  const out = cloneImageData(img);
  const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const sr = Math.min(255, r * 0.393 + g * 0.769 + b * 0.189);
    const sg = Math.min(255, r * 0.349 + g * 0.686 + b * 0.168);
    const sb = Math.min(255, r * 0.272 + g * 0.534 + b * 0.131);
    d[i] = clampByte(r + (sr - r) * t);
    d[i + 1] = clampByte(g + (sg - g) * t);
    d[i + 2] = clampByte(b + (sb - b) * t);
  }
  return out;
}

/**
 * Map shadows and highlights to two brand colors (Duotone).
 */
export function duotone(img, opts = {}) {
  const {
    shadowColor = '#1a1a2e',
    highlightColor = '#e94560',
    intensity = 1.0
  } = opts;
  const sc = parseColor(shadowColor);
  const hc = parseColor(highlightColor);
  const mix = clamp(intensity, 0, 1);

  const out = cloneImageData(img);
  const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    const lum = luminance(d[i], d[i + 1], d[i + 2]) / 255;
    const dr = sc[0] + (hc[0] - sc[0]) * lum;
    const dg = sc[1] + (hc[1] - sc[1]) * lum;
    const db = sc[2] + (hc[2] - sc[2]) * lum;
    d[i] = clampByte(d[i] + (dr - d[i]) * mix);
    d[i + 1] = clampByte(d[i + 1] + (dg - d[i + 1]) * mix);
    d[i + 2] = clampByte(d[i + 2] + (db - d[i + 2]) * mix);
  }
  return out;
}

/**
 * Simple dark-channel dehaze / local contrast recovery (-100 to +100).
 */
export function dehaze(img, amount = 30) {
  const amt = clamp(amount, -100, 100) / 100;
  const out = cloneImageData(img);
  const d = out.data;
  const airlight = 235;
  const { width, data } = img;
  const light = i => luminance(data[i], data[i + 1], data[i + 2]);
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const x = (i / 4) % width;
    const center = light(i);
    const left = x ? i - 4 : i, right = x + 1 < width ? i + 4 : i;
    const up = i >= width * 4 ? i - width * 4 : i;
    const down = i + width * 4 < d.length ? i + width * 4 : i;
    const visible = p => data[p + 3] ? light(p) : center;
    const detail = amt * .45 * (center - (visible(left) + visible(right) + visible(up) + visible(down)) / 4);
    const dark = Math.min(d[i], d[i + 1], d[i + 2]) / airlight;
    const transmission = clamp(1 - amt * 0.85 * dark, 0.15, 1.8);
    d[i] = clampByte((d[i] - airlight * (1 - transmission)) / transmission + detail);
    d[i + 1] = clampByte((d[i + 1] - airlight * (1 - transmission)) / transmission + detail);
    d[i + 2] = clampByte((d[i + 2] - airlight * (1 - transmission)) / transmission + detail);
  }
  return out;
}

/**
 * Parse an Adobe/Resolve .cube 3D (or 1D) LUT file string.
 * @param {string} cubeText
 * @returns {{ title: string, type: '3D' | '1D', size: number, domainMin: [number, number, number], domainMax: [number, number, number], table: Float32Array }}
 */
export function parseCubeLut(cubeText) {
  if (typeof cubeText !== 'string') {
    throw new Error('parseCubeLut expects a .cube string');
  }
  let title = '';
  let size = 0;
  let type = '3D';
  let domainMin = [0, 0, 0];
  let domainMax = [1, 1, 1];
  const values = [];

  const lines = cubeText.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.split('#', 1)[0].trim();
    if (!line || line.startsWith('#')) continue;

    if (line.startsWith('TITLE')) {
      const m = line.match(/TITLE\s+"?([^"]*)"?/i);
      if (m) title = m[1];
      continue;
    }
    if (line.startsWith('LUT_3D_SIZE')) {
      type = '3D';
      size = Number(line.split(/\s+/)[1]);
      continue;
    }
    if (line.startsWith('LUT_1D_SIZE')) {
      type = '1D';
      size = Number(line.split(/\s+/)[1]);
      continue;
    }
    if (line.startsWith('DOMAIN_MIN')) {
      const parts = line.split(/\s+/).slice(1).map(Number);
      domainMin = parts;
      continue;
    }
    if (line.startsWith('DOMAIN_MAX')) {
      const parts = line.split(/\s+/).slice(1).map(Number);
      domainMax = parts;
      continue;
    }
    if (/^[A-Za-z_]/.test(line)) continue;

    const nums = line.split(/\s+/).map(Number);
    if (nums.length >= 3 && nums.every(Number.isFinite)) {
      values.push(nums[0], nums[1], nums[2]);
    }
  }

  const expected = type === '3D' ? size * size * size * 3 : size * 3;
  if (domainMin.length !== 3 || domainMax.length !== 3 ||
      domainMin.some((v, i) => !Number.isFinite(v) || !Number.isFinite(domainMax[i]) || v >= domainMax[i])) {
    throw new Error('Invalid .cube domain');
  }
  if (!Number.isInteger(size) || size < 2 || values.length !== expected) {
    throw new Error(`Invalid .cube LUT: expected ${expected} values for size ${size}, got ${values.length}`);
  }

  return {
    title,
    type,
    size,
    domainMin,
    domainMax,
    table: new Float32Array(values)
  };
}

/**
 * Apply a parsed .cube 3D (trilinear interpolation) or 1D LUT to ImageData.
 * In .cube format, Red varies fastest, then Green, then Blue: index = ((b * N + g) * N + r) * 3.
 * @param {{ width: number, height: number, data: Uint8ClampedArray }} img
 * @param {ReturnType<typeof parseCubeLut> | string} lutOrText
 * @param {{ intensity?: number }} [opts]
 */
export function applyCubeLut(img, lutOrText, opts = {}) {
  const lut = typeof lutOrText === 'string' ? parseCubeLut(lutOrText) : lutOrText;
  const intensity = clamp(opts.intensity ?? 1.0, 0, 1);
  const { size, domainMin, domainMax, table, type } = lut;
  const out = createImageData(img.width, img.height, new Uint8ClampedArray(img.data));
  const d = out.data;

  const spanR = domainMax[0] - domainMin[0] || 1;
  const spanG = domainMax[1] - domainMin[1] || 1;
  const spanB = domainMax[2] - domainMin[2] || 1;
  const maxIdx = size - 1;

  if (type === '1D') {
    for (let i = 0; i < d.length; i += 4) {
      const origR = d[i], origG = d[i + 1], origB = d[i + 2];
      const coords = [
        clamp(((origR / 255) - domainMin[0]) / spanR, 0, 1) * maxIdx,
        clamp(((origG / 255) - domainMin[1]) / spanG, 0, 1) * maxIdx,
        clamp(((origB / 255) - domainMin[2]) / spanB, 0, 1) * maxIdx
      ];
      for (let c = 0; c < 3; c++) {
        const i0 = Math.floor(coords[c]);
        const i1 = Math.min(maxIdx, i0 + 1);
        const f = coords[c] - i0;
        const v = table[i0 * 3 + c] * (1 - f) + table[i1 * 3 + c] * f;
        const mapped = clampByte(v * 255);
        d[i + c] = clampByte(d[i + c] + (mapped - d[i + c]) * intensity);
      }
    }
    return out;
  }

  // 3D LUT trilinear interpolation
  const idx3 = (r, g, b) => ((b * size + g) * size + r) * 3;

  for (let i = 0; i < d.length; i += 4) {
    const rNorm = clamp(((d[i] / 255) - domainMin[0]) / spanR, 0, 1) * maxIdx;
    const gNorm = clamp(((d[i + 1] / 255) - domainMin[1]) / spanG, 0, 1) * maxIdx;
    const bNorm = clamp(((d[i + 2] / 255) - domainMin[2]) / spanB, 0, 1) * maxIdx;

    const r0 = Math.floor(rNorm), r1 = Math.min(maxIdx, r0 + 1), fr = rNorm - r0;
    const g0 = Math.floor(gNorm), g1 = Math.min(maxIdx, g0 + 1), fg = gNorm - g0;
    const b0 = Math.floor(bNorm), b1 = Math.min(maxIdx, b0 + 1), fb = bNorm - b0;

    const c000 = idx3(r0, g0, b0);
    const c100 = idx3(r1, g0, b0);
    const c010 = idx3(r0, g1, b0);
    const c110 = idx3(r1, g1, b0);
    const c001 = idx3(r0, g0, b1);
    const c101 = idx3(r1, g0, b1);
    const c011 = idx3(r0, g1, b1);
    const c111 = idx3(r1, g1, b1);

    for (let ch = 0; ch < 3; ch++) {
      const c00 = table[c000 + ch] * (1 - fr) + table[c100 + ch] * fr;
      const c10 = table[c010 + ch] * (1 - fr) + table[c110 + ch] * fr;
      const c01 = table[c001 + ch] * (1 - fr) + table[c101 + ch] * fr;
      const c11 = table[c011 + ch] * (1 - fr) + table[c111 + ch] * fr;
      const c0 = c00 * (1 - fg) + c10 * fg;
      const c1 = c01 * (1 - fg) + c11 * fg;
      const val = (c0 * (1 - fb) + c1 * fb) * 255;
      d[i + ch] = clampByte(d[i + ch] + (val - d[i + ch]) * intensity);
    }
  }
  return out;
}

// Equalize visible luminance in clipped tiles, interpolating between tile centers.
export function clahe(img, { clip = 2, grid = 8 } = {}) {
  const { width, height, data } = img;
  const out = cloneImageData(img);
  grid = clamp(Math.round(grid) || 1, 1, 32);
  const cols = Math.min(grid, Math.max(1, Math.floor(width / 16)));
  const rows = Math.min(grid, Math.max(1, Math.floor(height / 16)));
  const tw = width / cols, th = height / rows;
  const maps = [];
  for (let ty = 0; ty < rows; ty++) for (let tx = 0; tx < cols; tx++) {
    const hist = new Uint32Array(256);
    let count = 0;
    for (let y = Math.floor(ty * th); y < Math.floor((ty + 1) * th); y++) {
      for (let x = Math.floor(tx * tw); x < Math.floor((tx + 1) * tw); x++) {
        const i = (width * y + x) * 4;
        if (!data[i + 3]) continue;
        hist[clampByte(luminance(data[i], data[i + 1], data[i + 2]))]++;
        count++;
      }
    }
    const limit = Math.max(1, Math.round(count * clip / 256));
    let excess = 0;
    for (let k = 0; k < 256; k++) {
      excess += Math.max(0, hist[k] - limit);
      hist[k] = Math.min(hist[k], limit);
    }
    let sum = 0;
    maps.push(Float32Array.from(hist, (n, k) => {
      sum += n + excess / 256;
      return count ? 255 * sum / count : k;
    }));
  }
  for (let y = 0; y < height; y++) {
    const v = clamp((y + .5) / th - .5, 0, rows - 1);
    const top = Math.floor(v), bottom = Math.min(top + 1, rows - 1), fy = v - top;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (!data[i + 3]) continue;
      const u = clamp((x + .5) / tw - .5, 0, cols - 1);
      const left = Math.floor(u), right = Math.min(left + 1, cols - 1), fx = u - left;
      const l = clampByte(luminance(data[i], data[i + 1], data[i + 2]));
      const a = maps[top * cols + left][l] * (1 - fx) + maps[top * cols + right][l] * fx;
      const b = maps[bottom * cols + left][l] * (1 - fx) + maps[bottom * cols + right][l] * fx;
      const delta = a * (1 - fy) + b * fy - l;
      for (let c = i; c < i + 3; c++) out.data[c] += delta;
    }
  }
  return out;
}
