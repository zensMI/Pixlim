import { checkedPixelCount } from './raster-limits.js';
/**
 * PNG-8 Quantizer (Median-Cut 2..256 RGBA colors), Floyd-Steinberg Dithering,
 * PNG-8 / PNG-32 binary encoder & decoder, and PNG chunk optimizer.
 * Pure ES Module, zero external dependencies.
 */

import { crc32 } from '../core/zip.js';

const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export async function zlibCompress(bytes) {
  const cs = new CompressionStream('deflate');
  const writer = cs.writable.getWriter();
  writer.write(bytes);
  writer.close();
  return new Uint8Array(await new Response(cs.readable).arrayBuffer());
}

export async function zlibDecompress(bytes, maxLength) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
  if (maxLength === undefined) return new Uint8Array(await new Response(stream).arrayBuffer());
  const reader = stream.getReader();
  const chunks = [];
  let length = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > maxLength) {
        await reader.cancel();
        throw new Error('Os dados comprimidos ultrapassam as dimensões declaradas.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const output = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.length;
  }
  return output;
}

/**
 * Build a PNG chunk: length (4B BE) + type (4B ASCII) + data + CRC32(type+data) (4B BE).
 * @param {string} type
 * @param {Uint8Array} data
 * @returns {Uint8Array}
 */
export function makePngChunk(type, data) {
  const typeBytes = textEncoder.encode(type);
  const chunk = new Uint8Array(12 + data.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length, false);
  chunk.set(typeBytes, 4);
  chunk.set(data, 8);
  const crc = crc32(chunk.subarray(4, 8 + data.length));
  view.setUint32(8 + data.length, crc, false);
  return chunk;
}

/**
 * Parse PNG chunks from a PNG/APNG buffer.
 * @param {Uint8Array} bytes
 * @returns {Array<{ type: string, data: Uint8Array }>}
 */
export function readPngChunks(bytes) {
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) {
      throw new Error('readPngChunks: invalid PNG signature');
    }
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks = [];
  let pos = 8;
  while (pos + 12 <= bytes.length) {
    const len = view.getUint32(pos, false);
    const type = textDecoder.decode(bytes.subarray(pos + 4, pos + 8));
    const data = bytes.subarray(pos + 8, pos + 8 + len);
    chunks.push({ type, data });
    pos += 12 + len;
    if (type === 'IEND') break;
  }
  return chunks;
}

/**
 * Strip non-essential metadata chunks from a PNG while keeping critical/animation chunks.
 * @param {Uint8Array} pngBytes
 * @param {{ keepColorProfile?: boolean }} [options]
 * @returns {Uint8Array}
 */
export function optimizePNGChunks(pngBytes, { keepColorProfile = false } = {}) {
  const chunks = readPngChunks(pngBytes);
  const essential = new Set(['IHDR', 'PLTE', 'tRNS', 'acTL', 'fcTL', 'IDAT', 'fdAT', 'IEND']);
  if (keepColorProfile) {
    essential.add('iCCP');
    essential.add('sRGB');
    essential.add('gAMA');
    essential.add('cHRM');
  }

  const kept = chunks.filter((c) => essential.has(c.type)).map((c) => makePngChunk(c.type, c.data));
  const total = 8 + kept.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(total);
  out.set(PNG_SIGNATURE, 0);
  let off = 8;
  for (const c of kept) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

function buildMedianCutPalette(data, maxColors) {
  // Sample pixels (up to ~32k samples for speed on huge images) into 16-bit packed histogram or direct list
  const totalPixels = data.length >> 2;
  const step = Math.max(1, Math.floor(totalPixels / 32768));
  const colorCounts = new Map();
  let hasZeroAlpha = false;

  for (let i = 0; i < totalPixels; i += step) {
    const si = i * 4;
    const a = data[si + 3];
    if (a === 0) {
      hasZeroAlpha = true;
      continue;
    }
    // Quantize key slightly to 6-bit per channel if many unique colors
    const r = data[si];
    const g = data[si + 1];
    const b = data[si + 2];
    const key = ((r >> 2) << 18) | ((g >> 2) << 12) | ((b >> 2) << 6) | (a >> 2);
    let entry = colorCounts.get(key);
    if (!entry) {
      entry = { count: 0, rSum: 0, gSum: 0, bSum: 0, aSum: 0 };
      colorCounts.set(key, entry);
    }
    entry.count++;
    entry.rSum += r;
    entry.gSum += g;
    entry.bSum += b;
    entry.aSum += a;
  }

  // Sampling must never discard the only transparent or visible pixels.
  if (step > 1 && (!hasZeroAlpha || !colorCounts.size)) {
    for (let i = 0; i < data.length; i += 4) {
      if (!data[i+3]) hasZeroAlpha = true;
      else if (!colorCounts.size) {
        colorCounts.set(0, { count: 1, rSum: data[i], gSum: data[i+1], bSum: data[i+2], aSum: data[i+3] });
      }
      if (hasZeroAlpha && colorCounts.size) break;
    }
  }
  const items = [];
  for (const e of colorCounts.values()) {
    items.push({
      r: Math.round(e.rSum / e.count),
      g: Math.round(e.gSum / e.count),
      b: Math.round(e.bSum / e.count),
      a: Math.round(e.aSum / e.count),
      count: e.count
    });
  }

  const targetOpaqueColors = hasZeroAlpha ? Math.max(1, maxColors - 1) : maxColors;
  if (items.length === 0) {
    return [[0, 0, 0, 0]];
  }

  const createBox = (list) => {
    let rMin = 255, rMax = 0, gMin = 255, gMax = 0, bMin = 255, bMax = 0, aMin = 255, aMax = 0;
    let total = 0;
    for (const c of list) {
      if (c.r < rMin) rMin = c.r;
      if (c.r > rMax) rMax = c.r;
      if (c.g < gMin) gMin = c.g;
      if (c.g > gMax) gMax = c.g;
      if (c.b < bMin) bMin = c.b;
      if (c.b > bMax) bMax = c.b;
      if (c.a < aMin) aMin = c.a;
      if (c.a > aMax) aMax = c.a;
      total += c.count;
    }
    const rRange = rMax - rMin;
    const gRange = gMax - gMin;
    const bRange = bMax - bMin;
    const aRange = aMax - aMin;
    const maxRange = Math.max(rRange, gRange, bRange, aRange);
    return { list, rRange, gRange, bRange, aRange, maxRange, total };
  };

  const boxes = [createBox(items)];

  while (boxes.length < targetOpaqueColors) {
    // Pick splittable box with largest range * log(population)
    let bestIdx = -1;
    let bestScore = 0;
    for (let i = 0; i < boxes.length; i++) {
      const box = boxes[i];
      if (box.list.length > 1 && box.maxRange > 0) {
        const score = box.maxRange * Math.sqrt(box.total);
        if (score > bestScore) {
          bestScore = score;
          bestIdx = i;
        }
      }
    }
    if (bestIdx === -1) break;

    const box = boxes[bestIdx];
    let channel = 'r';
    if (box.gRange >= box.rRange && box.gRange >= box.bRange && box.gRange >= box.aRange) channel = 'g';
    else if (box.bRange >= box.rRange && box.bRange >= box.gRange && box.bRange >= box.aRange) channel = 'b';
    else if (box.aRange >= box.rRange && box.aRange >= box.gRange && box.aRange >= box.bRange) channel = 'a';

    box.list.sort((x, y) => x[channel] - y[channel]);
    const halfCount = box.total / 2;
    let acc = 0;
    let splitAt = 1;
    for (let i = 0; i < box.list.length - 1; i++) {
      acc += box.list[i].count;
      if (acc >= halfCount) {
        splitAt = i + 1;
        break;
      }
    }

    const left = createBox(box.list.slice(0, splitAt));
    const right = createBox(box.list.slice(splitAt));
    boxes.splice(bestIdx, 1, left, right);
  }

  const palette = [];
  if (hasZeroAlpha) {
    palette.push([0, 0, 0, 0]);
  }

  for (const box of boxes) {
    let rSum = 0, gSum = 0, bSum = 0, aSum = 0, count = 0;
    for (const c of box.list) {
      rSum += c.r * c.count;
      gSum += c.g * c.count;
      bSum += c.b * c.count;
      aSum += c.a * c.count;
      count += c.count;
    }
    palette.push([
      Math.round(rSum / count),
      Math.round(gSum / count),
      Math.round(bSum / count),
      Math.round(aSum / count)
    ]);
  }

  return palette;
}

function findNearestPaletteIndex(r, g, b, a, palette, hasZeroAlphaEntry) {
  if (a === 0 && hasZeroAlphaEntry) return 0;

  let bestIdx = hasZeroAlphaEntry && palette.length > 1 ? 1 : 0;
  let bestDist = Infinity;
  const start = hasZeroAlphaEntry && palette.length > 1 ? 1 : 0;

  for (let i = start; i < palette.length; i++) {
    const p = palette[i];
    const dr = r - p[0];
    const dg = g - p[1];
    const db = b - p[2];
    const da = a - p[3];
    // Perceptually weighted Euclidean distance
    const dist = dr * dr * 2 + dg * dg * 4 + db * db * 1 + da * da * 2;
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
      if (dist === 0) break;
    }
  }
  return bestIdx;
}

/**
 * Quantize RGBA image data to 2..256 colors with optional Floyd-Steinberg error-diffusion dithering.
 * @param {{ width: number, height: number, data: Uint8Array | Uint8ClampedArray }} image
 * @param {{ maxColors?: number, dither?: boolean, ditherStrength?: number }} [options]
 * @returns {{ width: number, height: number, palette: Array<[number,number,number,number]>, indices: Uint8Array, data: Uint8ClampedArray }}
 */
export function quantizeImageData(
  image,
  { maxColors = 256, dither = true, ditherStrength = 1.0 } = {}
) {
  const { width, height, data } = image;
  const clampedMax = Math.max(2, Math.min(256, Math.floor(maxColors)));
  const palette = buildMedianCutPalette(data, clampedMax);
  const hasZeroAlphaEntry = palette[0][3] === 0;

  const total = width * height;
  const indices = new Uint8Array(total);
  const outData = new Uint8ClampedArray(total * 4);
  const cache = new Int16Array(65536).fill(-1);

  if (!dither || ditherStrength <= 0) {
    for (let i = 0; i < total; i++) {
      const si = i * 4;
      const r = data[si];
      const g = data[si + 1];
      const b = data[si + 2];
      const a = data[si + 3];
      let idx;
      if (a === 0 && hasZeroAlphaEntry) {
        idx = 0;
      } else {
        const key = ((r >> 4) << 12) | ((g >> 4) << 8) | ((b >> 4) << 4) | (a >> 4);
        idx = cache[key];
        if (idx === -1) {
          idx = findNearestPaletteIndex(r, g, b, a, palette, hasZeroAlphaEntry);
          cache[key] = idx;
        }
      }
      indices[i] = idx;
      const p = palette[idx];
      outData[si] = p[0];
      outData[si + 1] = p[1];
      outData[si + 2] = p[2];
      outData[si + 3] = p[3];
    }
    return { width, height, palette, indices, data: outData };
  }

  // Floyd-Steinberg dithering with floating-point error buffer
  const strength = Math.max(0, Math.min(1, ditherStrength));
  const work = new Float32Array(data.length);
  for (let i = 0; i < data.length; i++) work[i] = data[i];

  const clamp255 = (v) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const si = i * 4;
      const aOrig = data[si + 3];

      if (aOrig === 0 && hasZeroAlphaEntry) {
        indices[i] = 0;
        continue;
      }

      const r = clamp255(work[si]);
      const g = clamp255(work[si + 1]);
      const b = clamp255(work[si + 2]);
      const a = clamp255(work[si + 3]);

      const idx = findNearestPaletteIndex(r, g, b, a, palette, hasZeroAlphaEntry);
      indices[i] = idx;
      const p = palette[idx];

      outData[si] = p[0];
      outData[si + 1] = p[1];
      outData[si + 2] = p[2];
      outData[si + 3] = p[3];

      const er = (r - p[0]) * strength;
      const eg = (g - p[1]) * strength;
      const eb = (b - p[2]) * strength;
      const ea = (a - p[3]) * strength;

      const diffuse = (nx, ny, weight) => {
        if (nx < 0 || nx >= width || ny >= height) return;
        const ni = (ny * width + nx) * 4;
        if (data[ni + 3] === 0) return; // Don't bleed RGB error into transparent pixels
        work[ni] += er * weight;
        work[ni + 1] += eg * weight;
        work[ni + 2] += eb * weight;
        work[ni + 3] += ea * weight;
      };

      diffuse(x + 1, y, 7 / 16);
      diffuse(x - 1, y + 1, 3 / 16);
      diffuse(x, y + 1, 5 / 16);
      diffuse(x + 1, y + 1, 1 / 16);
    }
  }

  return { width, height, palette, indices, data: outData };
}

/**
 * Encode RGBA image data into a quantized PNG-8 (indexed palette with full alpha tRNS support).
 * @param {{ width: number, height: number, data: Uint8Array | Uint8ClampedArray }} image
 * @param {{ maxColors?: number, dither?: boolean, ditherStrength?: number }} [options]
 * @returns {Promise<Uint8Array>}
 */
export async function encodePNG8(image, options = {}) {
  const { width, height, palette, indices } = quantizeImageData(image, options);

  // IHDR (13 bytes): width, height, bitDepth=8, colorType=3 (indexed)
  const ihdr = new Uint8Array(13);
  const iv = new DataView(ihdr.buffer);
  iv.setUint32(0, width, false);
  iv.setUint32(4, height, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 3; // indexed-color

  // PLTE (3 bytes * N)
  const plte = new Uint8Array(palette.length * 3);
  let hasAlpha = false;
  for (let i = 0; i < palette.length; i++) {
    plte[i * 3] = palette[i][0];
    plte[i * 3 + 1] = palette[i][1];
    plte[i * 3 + 2] = palette[i][2];
    if (palette[i][3] < 255) hasAlpha = true;
  }

  // Raw scanlines: 1 filter byte (0 = None) + width index bytes per row
  const rawScanlines = new Uint8Array(height * (width + 1));
  for (let y = 0; y < height; y++) {
    const dstOff = y * (width + 1);
    rawScanlines[dstOff] = 0;
    rawScanlines.set(indices.subarray(y * width, (y + 1) * width), dstOff + 1);
  }
  const idatPayload = await zlibCompress(rawScanlines);

  const chunks = [makePngChunk('IHDR', ihdr), makePngChunk('PLTE', plte)];
  if (hasAlpha) {
    const trns = new Uint8Array(palette.length);
    for (let i = 0; i < palette.length; i++) trns[i] = palette[i][3];
    chunks.push(makePngChunk('tRNS', trns));
  }
  chunks.push(makePngChunk('IDAT', idatPayload));
  chunks.push(makePngChunk('IEND', new Uint8Array(0)));

  const total = 8 + chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(total);
  out.set(PNG_SIGNATURE, 0);
  let off = 8;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

/**
 * Encode RGBA image data into lossless 32-bit RGBA PNG.
 * @param {{ width: number, height: number, data: Uint8Array | Uint8ClampedArray }} image
 * @returns {Promise<Uint8Array>}
 */
export async function encodePNG32(image) {
  const { width, height, data } = image;
  const ihdr = new Uint8Array(13);
  const iv = new DataView(ihdr.buffer);
  iv.setUint32(0, width, false);
  iv.setUint32(4, height, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA

  const rowBytes = width * 4;
  const rawScanlines = new Uint8Array(height * (rowBytes + 1));
  for (let y = 0; y < height; y++) {
    const dstOff = y * (rowBytes + 1);
    rawScanlines[dstOff] = 0; // Filter: None
    rawScanlines.set(data.subarray(y * rowBytes, (y + 1) * rowBytes), dstOff + 1);
  }
  return packPNG(ihdr, rawScanlines);
}

export function encodeGrayPNG(width, height, bits, sample) {
  checkedPixelCount(width, height);
  if (bits !== 8 && bits !== 16) throw new RangeError('Use 8 ou 16 bits.');
  const ihdr = new Uint8Array(13);
  const header = new DataView(ihdr.buffer);
  header.setUint32(0, width);
  header.setUint32(4, height);
  ihdr[8] = bits;
  const stride = 1 + width * (bits / 8);
  const rows = new Uint8Array(height * stride);
  const max = (1 << bits)-1;
  for (let y = 0; y < height; y++) {
    let i = y*stride+1;
    for (let x = 0; x < width; x++) {
      const value = Math.round(max * Math.max(0, Math.min(1, sample(x,y))));
      if (bits === 16) rows[i++] = value >>> 8;
      rows[i++] = value & 255;
    }
  }
  return packPNG(ihdr, rows);
}

async function packPNG(ihdr, rawScanlines) {
  const idatPayload = await zlibCompress(rawScanlines);
  const chunks = [
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', idatPayload),
    makePngChunk('IEND', new Uint8Array(0))
  ];
  const total = 8 + chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(total);
  out.set(PNG_SIGNATURE, 0);
  let off = 8;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/**
 * Decode 8-bit PNG (colorType 2 RGB, 3 Indexed PNG-8, or 6 RGBA) into RGBA ImageData.
 * @param {Uint8Array} bytes
 * @returns {Promise<{ width: number, height: number, colorType: number, data: Uint8ClampedArray }>}
 */
export async function decodePNG(bytes) {
  const chunks = readPngChunks(bytes);
  const ihdrChunk = chunks.find((c) => c.type === 'IHDR');
  if (!ihdrChunk) throw new Error('decodePNG: missing IHDR');

  const iv = new DataView(ihdrChunk.data.buffer, ihdrChunk.data.byteOffset, ihdrChunk.data.byteLength);
  const width = iv.getUint32(0, false);
  const height = iv.getUint32(4, false);
  const bitDepth = ihdrChunk.data[8];
  const colorType = ihdrChunk.data[9];

  if (bitDepth !== 8) {
    throw new Error(`decodePNG: only 8-bit depth supported directly (got ${bitDepth})`);
  }

  const plteChunk = chunks.find((c) => c.type === 'PLTE');
  const trnsChunk = chunks.find((c) => c.type === 'tRNS');
  const idatChunks = chunks.filter((c) => c.type === 'IDAT');
  const idatLen = idatChunks.reduce((s, c) => s + c.data.length, 0);
  const idatCombined = new Uint8Array(idatLen);
  let off = 0;
  for (const c of idatChunks) {
    idatCombined.set(c.data, off);
    off += c.data.length;
  }

  checkedPixelCount(width, height);
  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 3 ? 1 : 0;
  if (!bpp) {
    throw new Error(`decodePNG: unsupported colorType ${colorType}`);
  }

  const stride = width * bpp;
  const rowBytes = height * (stride + 1);
  const inflated = await zlibDecompress(idatCombined, rowBytes);
  if (inflated.length !== rowBytes) throw new Error('PNG incompleto ou entrelaçado.');
  const unfiltered = new Uint8Array(height * stride);

  for (let y = 0; y < height; y++) {
    const filter = inflated[y * (stride + 1)];
    const srcOff = y * (stride + 1) + 1;
    const dstOff = y * stride;
    const prevOff = (y - 1) * stride;

    for (let x = 0; x < stride; x++) {
      const raw = inflated[srcOff + x];
      const left = x >= bpp ? unfiltered[dstOff + x - bpp] : 0;
      const up = y > 0 ? unfiltered[prevOff + x] : 0;
      const upLeft = y > 0 && x >= bpp ? unfiltered[prevOff + x - bpp] : 0;

      if (filter === 0) unfiltered[dstOff + x] = raw;
      else if (filter === 1) unfiltered[dstOff + x] = (raw + left) & 0xff;
      else if (filter === 2) unfiltered[dstOff + x] = (raw + up) & 0xff;
      else if (filter === 3) unfiltered[dstOff + x] = (raw + ((left + up) >> 1)) & 0xff;
      else if (filter === 4) unfiltered[dstOff + x] = (raw + paethPredictor(left, up, upLeft)) & 0xff;
      else throw new Error(`decodePNG: invalid scanline filter ${filter}`);
    }
  }

  const data = new Uint8ClampedArray(width * height * 4);
  if (colorType === 6) {
    data.set(unfiltered);
  } else if (colorType === 2) {
    for (let i = 0; i < width * height; i++) {
      data[i * 4] = unfiltered[i * 3];
      data[i * 4 + 1] = unfiltered[i * 3 + 1];
      data[i * 4 + 2] = unfiltered[i * 3 + 2];
      data[i * 4 + 3] = 255;
    }
  } else if (colorType === 3) {
    if (!plteChunk) throw new Error('decodePNG: indexed PNG missing PLTE');
    const plte = plteChunk.data;
    const trns = trnsChunk ? trnsChunk.data : null;
    for (let i = 0; i < width * height; i++) {
      const idx = unfiltered[i];
      data[i * 4] = plte[idx * 3];
      data[i * 4 + 1] = plte[idx * 3 + 1];
      data[i * 4 + 2] = plte[idx * 3 + 2];
      data[i * 4 + 3] = trns && idx < trns.length ? trns[idx] : 255;
    }
  }

  return { width, height, colorType, data };
}
