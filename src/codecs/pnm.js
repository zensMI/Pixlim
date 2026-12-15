import { checkedPixelCount } from './raster-limits.js';

/**
 * Netpbm (PPM / PGM / PBM) ASCII and binary encoder & decoder.
 * Supports P1..P6 in pure ES Module, zero dependencies.
 */

const textEncoder = new TextEncoder();

/**
 * Encode RGBA image data to PPM (Portable PixMap, RGB).
 * @param {{ width: number, height: number, data: Uint8Array | Uint8ClampedArray }} image
 * @param {{ binary?: boolean }} [options]
 * @returns {Uint8Array}
 */
export function encodePPM(image, { binary = true } = {}) {
  const { width, height, data } = image;
  const total = width * height;

  if (binary) {
    const header = textEncoder.encode(`P6\n${width} ${height}\n255\n`);
    const out = new Uint8Array(header.length + total * 3);
    out.set(header, 0);
    let p = header.length;
    for (let i = 0; i < total; i++) {
      const si = i * 4;
      out[p++] = data[si];
      out[p++] = data[si + 1];
      out[p++] = data[si + 2];
    }
    return out;
  }

  const lines = [`P3`, `${width} ${height}`, `255`];
  for (let i = 0; i < total; i++) {
    const si = i * 4;
    lines.push(`${data[si]} ${data[si + 1]} ${data[si + 2]}`);
  }
  return textEncoder.encode(lines.join('\n') + '\n');
}

/**
 * Encode RGBA image data to PGM (Portable GrayMap, Rec.709 luminance).
 * @param {{ width: number, height: number, data: Uint8Array | Uint8ClampedArray }} image
 * @param {{ binary?: boolean }} [options]
 * @returns {Uint8Array}
 */
export function encodePGM(image, { binary = true } = {}) {
  const { width, height, data } = image;
  const total = width * height;

  const lumaAt = (i) => {
    const si = i * 4;
    return Math.round(0.2126 * data[si] + 0.7152 * data[si + 1] + 0.0722 * data[si + 2]);
  };

  if (binary) {
    const header = textEncoder.encode(`P5\n${width} ${height}\n255\n`);
    const out = new Uint8Array(header.length + total);
    out.set(header, 0);
    for (let i = 0; i < total; i++) {
      out[header.length + i] = lumaAt(i);
    }
    return out;
  }

  const vals = [];
  for (let i = 0; i < total; i++) vals.push(String(lumaAt(i)));
  return textEncoder.encode(`P2\n${width} ${height}\n255\n${vals.join(' ')}\n`);
}

/**
 * Encode RGBA image data to PBM (Portable BitMap, 1-bit monochrome; 1 = black, 0 = white).
 * @param {{ width: number, height: number, data: Uint8Array | Uint8ClampedArray }} image
 * @param {{ binary?: boolean, threshold?: number }} [options]
 * @returns {Uint8Array}
 */
export function encodePBM(image, { binary = true, threshold = 128 } = {}) {
  const { width, height, data } = image;

  const isBlack = (x, y) => {
    const si = (y * width + x) * 4;
    const luma = 0.2126 * data[si] + 0.7152 * data[si + 1] + 0.0722 * data[si + 2];
    return luma < threshold ? 1 : 0;
  };

  if (binary) {
    const header = textEncoder.encode(`P4\n${width} ${height}\n`);
    const rowBytes = (width + 7) >> 3;
    const out = new Uint8Array(header.length + rowBytes * height);
    out.set(header, 0);
    let p = header.length;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (isBlack(x, y)) {
          out[p + (x >> 3)] |= 0x80 >> (x & 7);
        }
      }
      p += rowBytes;
    }
    return out;
  }

  const rows = [`P1`, `${width} ${height}`];
  for (let y = 0; y < height; y++) {
    const bits = [];
    for (let x = 0; x < width; x++) bits.push(String(isBlack(x, y)));
    rows.push(bits.join(' '));
  }
  return textEncoder.encode(rows.join('\n') + '\n');
}

function isWhitespace(b) {
  return b === 0x20 || b === 0x09 || b === 0x0a || b === 0x0d;
}

/**
 * Decode any PNM (P1..P6: PBM, PGM, PPM) into RGBA image data.
 * @param {Uint8Array} bytes
 * @returns {{ format: string, width: number, height: number, maxval: number, data: Uint8ClampedArray }}
 */
export function decodePNM(bytes) {
  if (bytes.length < 7 || bytes[0] !== 0x50) {
    throw new Error('decodePNM: invalid magic header');
  }
  const magic = String.fromCharCode(bytes[0], bytes[1]);
  if (!['P1', 'P2', 'P3', 'P4', 'P5', 'P6'].includes(magic)) {
    throw new Error(`decodePNM: unsupported PNM type ${magic}`);
  }

  let pos = 2;
  const nextToken = () => {
    while (pos < bytes.length) {
      if (bytes[pos] === 0x23) {
        // Skip comment until newline
        while (pos < bytes.length && bytes[pos] !== 0x0a) pos++;
      } else if (isWhitespace(bytes[pos])) {
        pos++;
      } else {
        break;
      }
    }
    const start = pos;
    while (pos < bytes.length && !isWhitespace(bytes[pos]) && bytes[pos] !== 0x23) {
      pos++;
    }
    if (start === pos) return null;
    return new TextDecoder().decode(bytes.subarray(start, pos));
  };

  const width = Number(nextToken());
  const height = Number(nextToken());
  const isPbm = magic === 'P1' || magic === 'P4';
  const maxval = isPbm ? 1 : Number(nextToken());

  // Binary formats consume exactly one whitespace character after the last header token
  if (magic === 'P4' || magic === 'P5' || magic === 'P6') {
    if (bytes[pos] === 0x0d && bytes[pos + 1] === 0x0a) {
      pos += 2;
    } else if (isWhitespace(bytes[pos])) {
      pos += 1;
    }
  }

  const total = checkedPixelCount(width, height);
  const data = new Uint8ClampedArray(total * 4);
  const scale = 255 / maxval;

  if (magic === 'P6') {
    for (let i = 0; i < total; i++) {
      const di = i * 4;
      data[di] = Math.round(bytes[pos++] * scale);
      data[di + 1] = Math.round(bytes[pos++] * scale);
      data[di + 2] = Math.round(bytes[pos++] * scale);
      data[di + 3] = 255;
    }
  } else if (magic === 'P5') {
    for (let i = 0; i < total; i++) {
      const v = Math.round(bytes[pos++] * scale);
      const di = i * 4;
      data[di] = v;
      data[di + 1] = v;
      data[di + 2] = v;
      data[di + 3] = 255;
    }
  } else if (magic === 'P4') {
    const rowBytes = (width + 7) >> 3;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const bit = (bytes[pos + (x >> 3)] >> (7 - (x & 7))) & 1;
        const v = bit ? 0 : 255;
        const di = (y * width + x) * 4;
        data[di] = v;
        data[di + 1] = v;
        data[di + 2] = v;
        data[di + 3] = 255;
      }
      pos += rowBytes;
    }
  } else if (magic === 'P3') {
    for (let i = 0; i < total; i++) {
      const di = i * 4;
      data[di] = Math.round(Number(nextToken()) * scale);
      data[di + 1] = Math.round(Number(nextToken()) * scale);
      data[di + 2] = Math.round(Number(nextToken()) * scale);
      data[di + 3] = 255;
    }
  } else if (magic === 'P2') {
    for (let i = 0; i < total; i++) {
      const v = Math.round(Number(nextToken()) * scale);
      const di = i * 4;
      data[di] = v;
      data[di + 1] = v;
      data[di + 2] = v;
      data[di + 3] = 255;
    }
  } else if (magic === 'P1') {
    // P1 bits can be space-separated or adjacent '0'/'1' chars
    let i = 0;
    while (i < total && pos < bytes.length) {
      const b = bytes[pos++];
      if (b === 0x23) {
        while (pos < bytes.length && bytes[pos] !== 0x0a) pos++;
      } else if (b === 0x30 || b === 0x31) {
        const v = b === 0x31 ? 0 : 255;
        const di = i * 4;
        data[di] = v;
        data[di + 1] = v;
        data[di + 2] = v;
        data[di + 3] = 255;
        i++;
      }
    }
  }

  return { format: magic, width, height, maxval, data };
}
