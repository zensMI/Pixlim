/**
 * SVG Bitmap Vectorizer (Tracer) & SVG Optimizer/Minifier.
 * Pure ES Module, zero dependencies.
 */

import { quantizeImageData } from './png8.js';

function rgbToHex(r, g, b) {
  return (
    '#' +
    r.toString(16).padStart(2, '0') +
    g.toString(16).padStart(2, '0') +
    b.toString(16).padStart(2, '0')
  );
}

/**
 * Trace a raster RGBA image into a clean, compact SVG vector string.
 * Merges contiguous horizontal runs and vertically matching rectangles into compound `<path>`s per color.
 *
 * @param {{ width: number, height: number, data: Uint8Array | Uint8ClampedArray }} image
 * @param {{ mode?: 'color' | 'bw', maxColors?: number, threshold?: number, scale?: number, alphaThreshold?: number }} [options]
 * @returns {string}
 */
export function traceBitmapToSVG(
  image,
  {
    mode = 'color',
    maxColors = 8,
    threshold = 128,
    scale = 1,
    alphaThreshold = 16
  } = {}
) {
  const { width, height, data } = image;
  if (!width || !height || !data) {
    throw new Error('traceBitmapToSVG: invalid image data');
  }

  let palette;
  let indices;

  if (mode === 'bw') {
    palette = [
      [0, 0, 0, 0], // background / white / transparent
      [0, 0, 0, 255] // black foreground
    ];
    indices = new Uint8Array(width * height);
    for (let i = 0; i < width * height; i++) {
      const si = i * 4;
      if (data[si + 3] < alphaThreshold) {
        indices[i] = 0;
      } else {
        const luma = 0.2126 * data[si] + 0.7152 * data[si + 1] + 0.0722 * data[si + 2];
        indices[i] = luma < threshold ? 1 : 0;
      }
    }
  } else {
    const q = quantizeImageData(image, { maxColors, dither: false });
    palette = q.palette;
    indices = q.indices;
  }

  // Group horizontal spans per color and merge vertically identical spans into rectangles
  const pathsByColor = new Map();
  let activeRects = new Map(); // key `${colorIdx}:${x}:${w}` -> { colorIdx, x, y, w, h }

  const flushRect = (rect) => {
    let list = pathsByColor.get(rect.colorIdx);
    if (!list) {
      list = [];
      pathsByColor.set(rect.colorIdx, list);
    }
    const sx = rect.x * scale;
    const sy = rect.y * scale;
    const sw = rect.w * scale;
    const sh = rect.h * scale;
    list.push(`M${sx} ${sy}h${sw}v${sh}h-${sw}Z`);
  };

  for (let y = 0; y < height; y++) {
    const nextRects = new Map();
    let x = 0;
    const rowOff = y * width;

    while (x < width) {
      const cIdx = indices[rowOff + x];
      let w = 1;
      while (x + w < width && indices[rowOff + x + w] === cIdx) {
        w++;
      }

      if (palette[cIdx][3] >= alphaThreshold) {
        const key = `${cIdx}:${x}:${w}`;
        const existing = activeRects.get(key);
        if (existing) {
          existing.h += 1;
          nextRects.set(key, existing);
          activeRects.delete(key);
        } else {
          nextRects.set(key, { colorIdx: cIdx, x, y, w, h: 1 });
        }
      }
      x += w;
    }

    for (const finished of activeRects.values()) {
      flushRect(finished);
    }
    activeRects = nextRects;
  }

  for (const finished of activeRects.values()) {
    flushRect(finished);
  }

  const outW = width * scale;
  const outH = height * scale;
  const elements = [];

  for (const [cIdx, subpaths] of pathsByColor.entries()) {
    const [r, g, b, a] = palette[cIdx];
    const fill = rgbToHex(r, g, b);
    const opacityAttr = a < 255 ? ` fill-opacity="${Number((a / 255).toFixed(3))}"` : '';
    elements.push(`<path fill="${fill}"${opacityAttr} d="${subpaths.join('')}"/>`);
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${outW} ${outH}" width="${outW}" height="${outH}" shape-rendering="crispEdges">${elements.join('')}</svg>`;
}

/**
 * Optimize & minify an SVG string locally (removes comments, metadata, unused IDs,
 * editor namespaces, collapses whitespace, and rounds decimal coordinates).
 *
 * @param {string} svgText
 * @param {{ precision?: number, removeComments?: boolean, removeMetadata?: boolean, removeIds?: boolean }} [options]
 * @returns {string}
 */
export function optimizeSVG(
  svgText,
  {
    precision = 2,
    removeComments = true,
    removeMetadata = true,
    removeIds = true
  } = {}
) {
  if (typeof svgText !== 'string') {
    throw new Error('optimizeSVG: expected SVG string');
  }

  let out = svgText;

  // Strip XML declaration and DOCTYPE
  out = out.replace(/<\?xml[\s\S]*?\?>/gi, '');
  out = out.replace(/<!DOCTYPE[\s\S]*?>/gi, '');

  if (removeComments) {
    out = out.replace(/<!--[\s\S]*?-->/g, '');
  }

  if (removeMetadata) {
    out = out.replace(/<metadata[\s\S]*?<\/metadata>/gi, '');
    out = out.replace(/<(sodipodi|inkscape):[\w.-]+[\s\S]*?(?:\/>|<\/\1:[\w.-]+>)/gi, '');
    out = out.replace(/\s+(?:xmlns:(?:inkscape|sodipodi)|inkscape:[\w.-]+|sodipodi:[\w.-]+)="[^"]*"/gi, '');
  }

  if (removeIds) {
    // Only strip id="..." that are not referenced via url(#id) or href="#id"
    const referenced = new Set();
    for (const m of out.matchAll(/(?:url\(#|href="#)([^")]+)[")]/g)) {
      referenced.add(m[1]);
    }
    out = out.replace(/\s+id="([^"]+)"/g, (full, id) => (referenced.has(id) ? full : ''));
  }

  // Round floating point numbers to target precision
  if (typeof precision === 'number' && precision >= 0) {
    const factor = 10 ** precision;
    out = out.replace(/-?\d+\.\d+/g, (numStr) => {
      const rounded = Math.round(Number(numStr) * factor) / factor;
      return String(rounded);
    });
  }

  // Collapse inter-tag and excess internal whitespace
  out = out
    .replace(/>\s+</g, '><')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+\/>/g, '/>')
    .trim();

  return out;
}
