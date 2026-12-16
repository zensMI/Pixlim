/**
 * Color analysis utilities: palette extraction, WCAG contrast, and color conversions.
 * 100% local ES Module, zero external dependencies.
 */

/**
 * Clamp a number between min and max.
 * @param {number} v
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

/**
 * Convert RGB (0-255) to HEX string (#rrggbb).
 * @param {number} r
 * @param {number} g
 * @param {number} b
 * @returns {string}
 */
export function rgbToHex(r, g, b) {
  const toHex = (n) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/**
 * Parse a HEX color string (#rgb or #rrggbb) into { r, g, b }.
 * @param {string} hex
 * @returns {{ r: number, g: number, b: number }}
 */
export function hexToRgb(hex) {
  if (typeof hex !== 'string') {
    throw new TypeError('Expected hex color string');
  }
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    return {
      r: parseInt(clean[0] + clean[0], 16),
      g: parseInt(clean[1] + clean[1], 16),
      b: parseInt(clean[2] + clean[2], 16)
    };
  }
  if (clean.length === 6) {
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16)
    };
  }
  throw new RangeError(`Invalid hex color: ${hex}`);
}

/**
 * Convert RGB (0-255) to HSL ({ h: 0-360, s: 0-100, l: 0-100 }).
 * @param {number} r
 * @param {number} g
 * @param {number} b
 * @returns {{ h: number, s: number, l: number }}
 */
export function rgbToHsl(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }

  return {
    h: Math.round(h * 360),
    s: Math.round(s * 100),
    l: Math.round(l * 100)
  };
}

/**
 * Normalize a color input (hex string or { r, g, b }) to { r, g, b }.
 * @param {string | { r: number, g: number, b: number }} color
 * @returns {{ r: number, g: number, b: number }}
 */
function normalizeColor(color) {
  if (typeof color === 'string') return hexToRgb(color);
  if (color && typeof color.r === 'number' && typeof color.g === 'number' && typeof color.b === 'number') {
    return { r: clamp(color.r, 0, 255), g: clamp(color.g, 0, 255), b: clamp(color.b, 0, 255) };
  }
  throw new TypeError('Color must be a hex string or { r, g, b } object');
}

/**
 * Compute WCAG 2.1 relative luminance for an sRGB color.
 * @param {{ r: number, g: number, b: number }} rgb
 * @returns {number}
 */
export function relativeLuminance({ r, g, b }) {
  const linearize = (channel) => {
    const c = channel / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
}

/**
 * Check WCAG 2.1 contrast ratio between two colors.
 * @param {string | { r: number, g: number, b: number }} colorA
 * @param {string | { r: number, g: number, b: number }} colorB
 * @returns {{ ratio: number, aaNormal: boolean, aaLarge: boolean, aaaNormal: boolean, aaaLarge: boolean, level: 'AAA' | 'AA' | 'AA Large' | 'Fail' }}
 */
export function checkWCAGContrast(colorA, colorB) {
  const lumA = relativeLuminance(normalizeColor(colorA));
  const lumB = relativeLuminance(normalizeColor(colorB));
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  const raw = (lighter + 0.05) / (darker + 0.05);
  const ratio = Math.round(raw * 100) / 100;

  const aaNormal = raw >= 4.5;
  const aaLarge = raw >= 3.0;
  const aaaNormal = raw >= 7.0;
  const aaaLarge = raw >= 4.5;

  let level = 'Fail';
  if (aaaNormal) level = 'AAA';
  else if (aaNormal) level = 'AA';
  else if (aaLarge) level = 'AA Large';

  return { ratio, aaNormal, aaLarge, aaaNormal, aaaLarge, level };
}

/**
 * Extract dominant color palette using median-cut quantization.
 * @param {{ data: Uint8ClampedArray | Uint8Array, width: number, height: number }} img
 * @param {number} [count=6] Number of palette colors (1-16)
 * @returns {Array<{ hex: string, rgb: { r: number, g: number, b: number }, hsl: { h: number, s: number, l: number }, percentage: number }>}
 */
export function extractDominantPalette(img, count = 6) {
  const { data, width, height } = img;
  const targetCount = clamp(Math.floor(count), 1, 16);
  const totalPixels = width * height;
  if (!data || totalPixels === 0) return [];

  // Sample up to ~16,384 pixels for fast deterministic quantization
  const step = Math.max(1, Math.floor(totalPixels / 16384));
  const samples = [];
  for (let i = 0; i < totalPixels; i += step) {
    const idx = i * 4;
    if (data[idx + 3] < 16) continue; // skip mostly transparent pixels
    samples.push([data[idx], data[idx + 1], data[idx + 2]]);
  }

  if (samples.length === 0) return [];

  const getBounds = (bucket) => {
    let minR = 255, maxR = 0, minG = 255, maxG = 0, minB = 255, maxB = 0;
    for (let i = 0; i < bucket.length; i++) {
      const [r, g, b] = bucket[i];
      if (r < minR) minR = r;
      if (r > maxR) maxR = r;
      if (g < minG) minG = g;
      if (g > maxG) maxG = g;
      if (b < minB) minB = b;
      if (b > maxB) maxB = b;
    }
    const rRange = maxR - minR;
    const gRange = maxG - minG;
    const bRange = maxB - minB;
    const maxRange = Math.max(rRange, gRange, bRange);
    const channel = maxRange === rRange ? 0 : maxRange === gRange ? 1 : 2;
    return { channel, range: maxRange };
  };

  let buckets = [samples];
  while (buckets.length < targetCount) {
    let bestIdx = -1;
    let bestScore = -1;
    let bestChannel = 0;

    for (let i = 0; i < buckets.length; i++) {
      if (buckets[i].length < 2) continue;
      const { channel, range } = getBounds(buckets[i]);
      const score = range * Math.sqrt(buckets[i].length);
      if (range > 0 && score > bestScore) {
        bestScore = score;
        bestIdx = i;
        bestChannel = channel;
      }
    }

    if (bestIdx === -1) break;
    const bucket = buckets.splice(bestIdx, 1)[0];
    let channelSum = 0;
    for (let i = 0; i < bucket.length; i++) {
      channelSum += bucket[i][bestChannel];
    }
    const meanVal = channelSum / bucket.length;
    const lower = [];
    const upper = [];
    for (let i = 0; i < bucket.length; i++) {
      if (bucket[i][bestChannel] < meanVal) lower.push(bucket[i]);
      else upper.push(bucket[i]);
    }
    if (lower.length > 0 && upper.length > 0) {
      buckets.push(lower, upper);
    } else {
      bucket.sort((a, b) => a[bestChannel] - b[bestChannel]);
      const mid = Math.floor(bucket.length / 2);
      buckets.push(bucket.slice(0, mid), bucket.slice(mid));
    }
  }

  const totalSamples = samples.length;
  const palette = buckets.map((bucket) => {
    let sumR = 0, sumG = 0, sumB = 0;
    for (let i = 0; i < bucket.length; i++) {
      sumR += bucket[i][0];
      sumG += bucket[i][1];
      sumB += bucket[i][2];
    }
    const n = bucket.length;
    const r = Math.round(sumR / n);
    const g = Math.round(sumG / n);
    const b = Math.round(sumB / n);
    return {
      hex: rgbToHex(r, g, b),
      rgb: { r, g, b },
      hsl: rgbToHsl(r, g, b),
      percentage: Math.round((n / totalSamples) * 1000) / 10
    };
  });

  palette.sort((a, b) => b.percentage - a.percentage);
  return palette;
}

/**
 * Format an extracted palette as CSS custom properties.
 * @param {Array<{ hex: string }>} palette
 * @param {string} [prefix='color']
 * @returns {string}
 */
export function paletteToCSS(palette, prefix = 'color') {
  const lines = palette.map((c, i) => `  --${prefix}-${i + 1}: ${c.hex};`);
  return `:root {\n${lines.join('\n')}\n}`;
}

/**
 * Format an extracted palette as JSON string.
 * @param {Array<object>} palette
 * @returns {string}
 */
export function paletteToJSON(palette) {
  return JSON.stringify(palette, null, 2);
}
