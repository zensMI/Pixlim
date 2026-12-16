import { encodeLZW, decodeLZW } from './tiff-lzw.js';
import { checkedPixelCount } from './raster-limits.js';

/**
 * Baseline & Deflate-compressed TIFF (.tif / .tiff) encoder and decoder.
 * Serves both as a standalone ES Module codec (Módulo 1 #009) and as the 100% offline
 * fallback for the lazy TIFF WASM/UTIF adapter in `registry.js`.
 */

import { zlibCompress, zlibDecompress } from './png8.js';

/**
 * Encode RGBA image data into a TIFF 6.0 file (uncompressed or Deflate/Adobe-Deflate).
 * @param {{ width: number, height: number, data: Uint8Array | Uint8ClampedArray }} image
 * @param {{ compression?: 'none' | 'lzw' | 'deflate', includeAlpha?: boolean, dpi?: number }} [options]
 * @returns {Promise<Uint8Array>}
 */
export async function encodeTIFF(
  image,
  { compression = 'deflate', includeAlpha = true, dpi = 72 } = {}
) {
  const { width, height, data } = image;
  if (!width || !height || !data) {
    throw new Error('encodeTIFF: invalid image data');
  }

  const samples = includeAlpha ? 4 : 3;
  const rawPixels = new Uint8Array(width * height * samples);
  if (samples === 4) {
    rawPixels.set(data.subarray(0, width * height * 4));
  } else {
    for (let i = 0; i < width * height; i++) {
      rawPixels[i * 3] = data[i * 4];
      rawPixels[i * 3 + 1] = data[i * 4 + 1];
      rawPixels[i * 3 + 2] = data[i * 4 + 2];
    }
  }

  // Compression tag: 1 = None, 5 = LZW, 8 = Adobe Deflate (zlib)
  const compCode = compression === 'deflate' ? 8 : compression === 'lzw' ? 5 : 1;
  const stripBytes = compCode === 8 ? await zlibCompress(rawPixels) : compCode === 5 ? encodeLZW(rawPixels) : rawPixels;

  // Layout (Little-Endian 'II' * 42):
  // 0..7: Header (8 bytes)
  // 8..(8 + numTags*12 + 4): IFD
  // Extra data: BitsPerSample array (samples * 2 bytes), XResolution (8B), YResolution (8B)
  // Strip pixel data
  const tags = [
    { tag: 256, type: 4, count: 1, value: width },         // ImageWidth
    { tag: 257, type: 4, count: 1, value: height },        // ImageLength
    { tag: 258, type: 3, count: samples, extra: 'bps' },   // BitsPerSample
    { tag: 259, type: 3, count: 1, value: compCode },      // Compression
    { tag: 262, type: 3, count: 1, value: 2 },             // PhotometricInterpretation = RGB
    { tag: 273, type: 4, count: 1, extra: 'stripOffset' }, // StripOffsets
    { tag: 277, type: 3, count: 1, value: samples },       // SamplesPerPixel
    { tag: 278, type: 4, count: 1, value: height },        // RowsPerStrip
    { tag: 279, type: 4, count: 1, value: stripBytes.length }, // StripByteCounts
    { tag: 282, type: 5, count: 1, extra: 'xres' },        // XResolution
    { tag: 283, type: 5, count: 1, extra: 'yres' },        // YResolution
    { tag: 296, type: 3, count: 1, value: 2 }              // ResolutionUnit = Inch
  ];

  if (samples === 4) {
    tags.push({ tag: 338, type: 3, count: 1, value: 2 });  // ExtraSamples = Unassociated Alpha
  }
  tags.sort((a, b) => a.tag - b.tag);

  const ifdOffset = 8;
  const ifdSize = 2 + tags.length * 12 + 4;
  const bpsOffset = ifdOffset + ifdSize;
  const bpsSize = samples * 2;
  const xresOffset = bpsOffset + bpsSize;
  const yresOffset = xresOffset + 8;
  const stripOffset = yresOffset + 8;
  const totalSize = stripOffset + stripBytes.length;

  const out = new Uint8Array(totalSize);
  const view = new DataView(out.buffer);

  // Header: 'II', 42, ifdOffset
  out[0] = 0x49;
  out[1] = 0x49;
  view.setUint16(2, 42, true);
  view.setUint32(4, ifdOffset, true);

  // Extra values
  for (let i = 0; i < samples; i++) {
    view.setUint16(bpsOffset + i * 2, 8, true);
  }
  view.setUint32(xresOffset, dpi, true);
  view.setUint32(xresOffset + 4, 1, true);
  view.setUint32(yresOffset, dpi, true);
  view.setUint32(yresOffset + 4, 1, true);

  // IFD
  view.setUint16(ifdOffset, tags.length, true);
  let pos = ifdOffset + 2;
  for (const t of tags) {
    view.setUint16(pos, t.tag, true);
    view.setUint16(pos + 2, t.type, true);
    view.setUint32(pos + 4, t.count, true);
    if (t.extra === 'bps') {
      view.setUint32(pos + 8, bpsOffset, true);
    } else if (t.extra === 'xres') {
      view.setUint32(pos + 8, xresOffset, true);
    } else if (t.extra === 'yres') {
      view.setUint32(pos + 8, yresOffset, true);
    } else if (t.extra === 'stripOffset') {
      view.setUint32(pos + 8, stripOffset, true);
    } else if (t.type === 3) {
      view.setUint16(pos + 8, t.value, true);
    } else {
      view.setUint32(pos + 8, t.value, true);
    }
    pos += 12;
  }
  view.setUint32(pos, 0, true); // next IFD = 0

  out.set(stripBytes, stripOffset);
  return out;
}

/**
 * Decode an 8-bit RGB/RGBA/Grayscale uncompressed or Deflate-compressed TIFF into RGBA.
 * @param {Uint8Array} bytes
 * @returns {Promise<{ width: number, height: number, compression: number, data: Uint8ClampedArray }>}
 */
export async function decodeTIFF(bytes) {
  if (bytes.length < 8) {
    throw new Error('decodeTIFF: truncated header');
  }
  const le = bytes[0] === 0x49 && bytes[1] === 0x49;
  const be = bytes[0] === 0x4d && bytes[1] === 0x4d;
  if (!le && !be) {
    throw new Error('decodeTIFF: invalid TIFF byte-order mark');
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint16(2, le) !== 42) {
    throw new Error('decodeTIFF: invalid TIFF magic 42');
  }

  const ifdOffset = view.getUint32(4, le);
  const entryCount = view.getUint16(ifdOffset, le);

  const readValues = (type, count, valOffsetPos) => {
    const unitSize = type === 1 || type === 2 ? 1 : type === 3 ? 2 : type === 4 ? 4 : 8;
    const totalBytes = unitSize * count;
    const dataPos = totalBytes <= 4 ? valOffsetPos : view.getUint32(valOffsetPos, le);
    if (dataPos + totalBytes > bytes.length) throw new Error('Dados TIFF incompletos.');
    const vals = [];
    for (let i = 0; i < count; i++) {
      const p = dataPos + i * unitSize;
      if (type === 1) vals.push(bytes[p]);
      else if (type === 3) vals.push(view.getUint16(p, le));
      else if (type === 4) vals.push(view.getUint32(p, le));
      else if (type === 5) vals.push(view.getUint32(p, le) / (view.getUint32(p + 4, le) || 1));
    }
    return vals;
  };

  const tagMap = new Map();
  for (let i = 0; i < entryCount; i++) {
    const ePos = ifdOffset + 2 + i * 12;
    const tag = view.getUint16(ePos, le);
    const type = view.getUint16(ePos + 2, le);
    const count = view.getUint32(ePos + 4, le);
    tagMap.set(tag, readValues(type, count, ePos + 8));
  }

  const width = tagMap.get(256)?.[0];
  const height = tagMap.get(257)?.[0];
  const compression = tagMap.get(259)?.[0] ?? 1;
  const samples = tagMap.get(277)?.[0] ?? 1;
  const stripOffsets = tagMap.get(273) || [];
  const stripCounts = tagMap.get(279) || [];

  if (!width || !height || stripOffsets.length === 0) {
    throw new Error('decodeTIFF: missing required image geometry/strip tags');
  }

  const totalPixels = checkedPixelCount(width, height);
  if (![1, 3, 4].includes(samples)) throw new Error('Configuração de canais TIFF incompatível.');
  const expectedBytes = totalPixels * samples;
  let totalRaw = 0;
  const stripChunks = [];
  for (let i = 0; i < stripOffsets.length; i++) {
    const rawStrip = bytes.subarray(stripOffsets[i], stripOffsets[i] + stripCounts[i]);
    if (compression === 1) {
      stripChunks.push(rawStrip);
    } else if (compression === 5) {
      const rows = Math.min(tagMap.get(278)?.[0] || height,height);
      stripChunks.push(decodeLZW(rawStrip, Math.min(rows*width*samples,expectedBytes-totalRaw)));
    } else if (compression === 8 || compression === 32946) {
      stripChunks.push(await zlibDecompress(rawStrip, expectedBytes - totalRaw));
    } else {
      throw new Error(`decodeTIFF: compression ${compression} requires WASM/UTIF adapter`);
    }
    totalRaw += stripChunks.at(-1).length;
    if (totalRaw > expectedBytes) throw new Error('Dados TIFF maiores que as dimensões declaradas.');
  }
  if (totalRaw !== expectedBytes) throw new Error('Dados TIFF incompletos.');

  const rawPixels = new Uint8Array(totalRaw);
  let off = 0;
  for (const c of stripChunks) {
    rawPixels.set(c, off);
    off += c.length;
  }

  const predictor = tagMap.get(317)?.[0] ?? 1;
  if (predictor === 2) {
    const stride = width * samples;
    for (let y = 0; y < height; y++) {
      for (let i = y*stride + samples; i < (y+1)*stride; i++) rawPixels[i] += rawPixels[i-samples];
    }
  } else if (predictor !== 1) throw new Error('Preditor TIFF incompatível.');
  const data = new Uint8ClampedArray(totalPixels * 4);
  if (samples === 4) {
    data.set(rawPixels.subarray(0, totalPixels * 4));
  } else if (samples === 3) {
    for (let i = 0; i < totalPixels; i++) {
      data[i * 4] = rawPixels[i * 3];
      data[i * 4 + 1] = rawPixels[i * 3 + 1];
      data[i * 4 + 2] = rawPixels[i * 3 + 2];
      data[i * 4 + 3] = 255;
    }
  } else if (samples === 1) {
    for (let i = 0; i < totalPixels; i++) {
      const v = rawPixels[i];
      data[i * 4] = v;
      data[i * 4 + 1] = v;
      data[i * 4 + 2] = v;
      data[i * 4 + 3] = 255;
    }
  }

  return { width, height, compression, data };
}
