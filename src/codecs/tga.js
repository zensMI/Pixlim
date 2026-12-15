import { checkedPixelCount } from './raster-limits.js';

/**
 * TGA (Truevision Targa) 24-bit & 32-bit encoder and decoder.
 * Supports uncompressed (type 2) and RLE-compressed (type 10) true-color images.
 * Pure ES Module, zero dependencies.
 */

/**
 * Encode RGBA image data to TGA (24-bit BGR or 32-bit BGRA).
 * @param {{ width: number, height: number, data: Uint8Array | Uint8ClampedArray }} image
 * @param {{ bpp?: 24 | 32, rle?: boolean }} [options]
 * @returns {Uint8Array}
 */
export function encodeTGA(image, { bpp = 32, rle = false } = {}) {
  const { width, height, data } = image;
  if (!width || !height || !data) {
    throw new Error('encodeTGA: invalid image data');
  }
  if (bpp !== 24 && bpp !== 32) {
    throw new Error(`encodeTGA: unsupported bpp ${bpp} (expected 24 or 32)`);
  }

  const bytesPerPixel = bpp / 8;
  const header = new Uint8Array(18);
  const view = new DataView(header.buffer);

  header[0] = 0; // ID length
  header[1] = 0; // Color map type
  header[2] = rle ? 10 : 2; // Image type: 2 = uncompressed RGB, 10 = RLE RGB
  view.setUint16(12, width, true);
  view.setUint16(14, height, true);
  header[16] = bpp;
  // Bit 5 = 1 (top-left origin), bits 0..3 = alpha bits (8 for 32-bit, 0 for 24-bit)
  header[17] = 0x20 | (bpp === 32 ? 8 : 0);

  if (!rle) {
    const out = new Uint8Array(18 + width * height * bytesPerPixel);
    out.set(header, 0);
    let di = 18;
    for (let i = 0; i < width * height; i++) {
      const si = i * 4;
      out[di++] = data[si + 2]; // B
      out[di++] = data[si + 1]; // G
      out[di++] = data[si];     // R
      if (bpp === 32) {
        out[di++] = data[si + 3]; // A
      }
    }
    return out;
  }

  // RLE encoding per scanline
  const chunks = [header];
  const pixelEqual = (i1, i2) => {
    const a = i1 * 4;
    const b = i2 * 4;
    if (data[a] !== data[b] || data[a + 1] !== data[b + 1] || data[a + 2] !== data[b + 2]) {
      return false;
    }
    return bpp === 24 || data[a + 3] === data[b + 3];
  };

  const writePixel = (buf, offset, pxIndex) => {
    const si = pxIndex * 4;
    buf[offset] = data[si + 2];
    buf[offset + 1] = data[si + 1];
    buf[offset + 2] = data[si];
    if (bpp === 32) buf[offset + 3] = data[si + 3];
  };

  for (let y = 0; y < height; y++) {
    const rowStart = y * width;
    const rowEnd = rowStart + width;
    const rowBuf = new Uint8Array(width * (bytesPerPixel + 1));
    let rp = 0;
    let x = rowStart;

    while (x < rowEnd) {
      let runLen = 1;
      while (x + runLen < rowEnd && runLen < 128 && pixelEqual(x, x + runLen)) {
        runLen++;
      }

      if (runLen >= 2) {
        rowBuf[rp++] = 0x80 | (runLen - 1);
        writePixel(rowBuf, rp, x);
        rp += bytesPerPixel;
        x += runLen;
      } else {
        let rawLen = 1;
        while (
          x + rawLen < rowEnd &&
          rawLen < 128 &&
          (x + rawLen + 1 >= rowEnd || !pixelEqual(x + rawLen, x + rawLen + 1))
        ) {
          rawLen++;
        }
        rowBuf[rp++] = rawLen - 1;
        for (let k = 0; k < rawLen; k++) {
          writePixel(rowBuf, rp, x + k);
          rp += bytesPerPixel;
        }
        x += rawLen;
      }
    }
    chunks.push(rowBuf.subarray(0, rp));
  }

  const total = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

/**
 * Decode a 24-bit or 32-bit TGA file (uncompressed or RLE) into RGBA.
 * @param {Uint8Array} bytes
 * @returns {{ width: number, height: number, bpp: number, data: Uint8ClampedArray }}
 */
export function decodeTGA(bytes) {
  if (bytes.length < 18) {
    throw new Error('decodeTGA: truncated header');
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const idLength = bytes[0];
  const colorMapType = bytes[1];
  const imageType = bytes[2];
  const width = view.getUint16(12, true);
  const height = view.getUint16(14, true);
  const bpp = bytes[16];
  const descriptor = bytes[17];
  const topOrigin = Boolean(descriptor & 0x20);

  if (colorMapType !== 0) {
    throw new Error('decodeTGA: color-mapped TGA not supported');
  }
  if (imageType !== 2 && imageType !== 10) {
    throw new Error(`decodeTGA: unsupported image type ${imageType}`);
  }
  if (bpp !== 24 && bpp !== 32) {
    throw new Error(`decodeTGA: unsupported bpp ${bpp}`);
  }

  const bytesPerPixel = bpp / 8;
  const totalPixels = checkedPixelCount(width, height);
  const raw = new Uint8ClampedArray(totalPixels * 4);
  let src = 18 + idLength;

  if (imageType === 2) {
    if (src + totalPixels * bytesPerPixel > bytes.length) throw new Error('TGA incompleto.');
    for (let i = 0; i < totalPixels; i++) {
      const di = i * 4;
      raw[di] = bytes[src + 2];
      raw[di + 1] = bytes[src + 1];
      raw[di + 2] = bytes[src];
      raw[di + 3] = bpp === 32 ? bytes[src + 3] : 255;
      src += bytesPerPixel;
    }
  } else {
    let px = 0;
    while (px < totalPixels) {
      const packet = bytes[src++];
      const count = (packet & 0x7f) + 1;
      const packetBytes = (packet & 0x80 ? 1 : count) * bytesPerPixel;
      if (src + packetBytes > bytes.length || px + count > totalPixels) throw new Error('TGA incompleto.');
      if (packet & 0x80) {
        const b = bytes[src++];
        const g = bytes[src++];
        const r = bytes[src++];
        const a = bpp === 32 ? bytes[src++] : 255;
        for (let k = 0; k < count && px < totalPixels; k++, px++) {
          const di = px * 4;
          raw[di] = r;
          raw[di + 1] = g;
          raw[di + 2] = b;
          raw[di + 3] = a;
        }
      } else {
        for (let k = 0; k < count && px < totalPixels; k++, px++) {
          const di = px * 4;
          raw[di + 2] = bytes[src++];
          raw[di + 1] = bytes[src++];
          raw[di] = bytes[src++];
          raw[di + 3] = bpp === 32 ? bytes[src++] : 255;
        }
      }
    }
  }

  if (topOrigin) {
    return { width, height, bpp, data: raw };
  }

  // Flip bottom-up to top-down
  const flipped = new Uint8ClampedArray(totalPixels * 4);
  const rowBytes = width * 4;
  for (let y = 0; y < height; y++) {
    const srcRow = (height - 1 - y) * rowBytes;
    flipped.set(raw.subarray(srcRow, srcRow + rowBytes), y * rowBytes);
  }
  return { width, height, bpp, data: flipped };
}
