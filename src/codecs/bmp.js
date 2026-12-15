/**
 * BMP (Windows Bitmap) 24-bit & 32-bit encoder and decoder.
 * Pure ES Module, zero dependencies.
 */

/**
 * Encode RGBA image data into a 24-bit or 32-bit BMP file.
 * @param {{ width: number, height: number, data: Uint8Array | Uint8ClampedArray }} image
 * @param {{ bpp?: 24 | 32 }} [options]
 * @returns {Uint8Array}
 */
export function encodeBMP(image, { bpp = 32 } = {}) {
  const { width, height, data } = image;
  if (!width || !height || !data) {
    throw new Error('encodeBMP: invalid image data');
  }
  if (bpp !== 24 && bpp !== 32) {
    throw new Error(`encodeBMP: unsupported bpp ${bpp} (expected 24 or 32)`);
  }

  const bytesPerPixel = bpp / 8;
  const rawRowSize = width * bytesPerPixel;
  const rowSize = (rawRowSize + 3) & ~3; // 4-byte aligned
  const pixelArraySize = rowSize * height;
  const headerSize = 14 + 40; // BITMAPFILEHEADER + BITMAPINFOHEADER
  const fileSize = headerSize + pixelArraySize;

  const out = new Uint8Array(fileSize);
  const view = new DataView(out.buffer);

  // BITMAPFILEHEADER (14 bytes)
  out[0] = 0x42; // 'B'
  out[1] = 0x4d; // 'M'
  view.setUint32(2, fileSize, true);
  view.setUint32(6, 0, true); // reserved
  view.setUint32(10, headerSize, true);

  // BITMAPINFOHEADER (40 bytes)
  view.setUint32(14, 40, true); // biSize
  view.setInt32(18, width, true);
  view.setInt32(22, height, true); // positive = bottom-up
  view.setUint16(26, 1, true); // biPlanes
  view.setUint16(28, bpp, true); // biBitCount
  view.setUint32(30, 0, true); // biCompression = BI_RGB
  view.setUint32(34, pixelArraySize, true);
  view.setInt32(38, 2835, true); // 72 DPI
  view.setInt32(42, 2835, true);
  view.setUint32(46, 0, true);
  view.setUint32(50, 0, true);

  // Bottom-up BGRA/BGR pixel rows
  for (let y = 0; y < height; y++) {
    const srcRow = (height - 1 - y) * width * 4;
    const dstRow = headerSize + y * rowSize;
    for (let x = 0; x < width; x++) {
      const si = srcRow + x * 4;
      const di = dstRow + x * bytesPerPixel;
      out[di] = data[si + 2];     // B
      out[di + 1] = data[si + 1]; // G
      out[di + 2] = data[si];     // R
      if (bpp === 32) {
        out[di + 3] = data[si + 3]; // A
      }
    }
  }

  return out;
}

/**
 * Decode a 24-bit or 32-bit uncompressed BMP file into RGBA ImageData-like object.
 * @param {Uint8Array} bytes
 * @returns {{ width: number, height: number, bpp: number, data: Uint8ClampedArray }}
 */
export function decodeBMP(bytes) {
  if (bytes.length < 54 || bytes[0] !== 0x42 || bytes[1] !== 0x4d) {
    throw new Error('decodeBMP: invalid BMP signature');
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const pixelOffset = view.getUint32(10, true);
  const dibSize = view.getUint32(14, true);
  if (dibSize < 40) {
    throw new Error(`decodeBMP: unsupported DIB header size ${dibSize}`);
  }

  const width = view.getInt32(18, true);
  const rawHeight = view.getInt32(22, true);
  const topDown = rawHeight < 0;
  const height = Math.abs(rawHeight);
  const bpp = view.getUint16(28, true);
  const compression = view.getUint32(30, true);

  if (bpp !== 24 && bpp !== 32) {
    throw new Error(`decodeBMP: unsupported bpp ${bpp}`);
  }
  if (compression !== 0 && compression !== 3) {
    throw new Error(`decodeBMP: unsupported compression ${compression}`);
  }

  const bytesPerPixel = bpp / 8;
  const rowSize = (width * bytesPerPixel + 3) & ~3;
  const data = new Uint8ClampedArray(width * height * 4);

  for (let y = 0; y < height; y++) {
    const srcY = topDown ? y : height - 1 - y;
    const srcRow = pixelOffset + srcY * rowSize;
    const dstRow = y * width * 4;
    for (let x = 0; x < width; x++) {
      const si = srcRow + x * bytesPerPixel;
      const di = dstRow + x * 4;
      data[di] = bytes[si + 2];     // R
      data[di + 1] = bytes[si + 1]; // G
      data[di + 2] = bytes[si];     // B
      data[di + 3] = bpp === 32 ? bytes[si + 3] : 255;
    }
  }

  return { width, height, bpp, data };
}
