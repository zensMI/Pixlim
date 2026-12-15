/**
 * ICO (Windows Icon, multi-resolution 16–256px) & CUR (Windows Cursor with hotspot)
 * encoder and decoder. Pure ES Module, zero dependencies.
 */

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function isPngBytes(bytes) {
  if (!bytes || bytes.length < 8) return false;
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== PNG_MAGIC[i]) return false;
  }
  return true;
}

/**
 * Simple bilinear RGBA resizer for generating multi-resolution icon layers.
 * @param {{ width: number, height: number, data: Uint8Array | Uint8ClampedArray }} src
 * @param {number} targetW
 * @param {number} targetH
 * @returns {{ width: number, height: number, data: Uint8ClampedArray }}
 */
export function resizeRgbaBilinear(src, targetW, targetH) {
  if (src.width === targetW && src.height === targetH) {
    return {
      width: targetW,
      height: targetH,
      data: new Uint8ClampedArray(src.data)
    };
  }

  const dst = new Uint8ClampedArray(targetW * targetH * 4);
  const scaleX = src.width / targetW;
  const scaleY = src.height / targetH;

  for (let y = 0; y < targetH; y++) {
    const fy = (y + 0.5) * scaleY - 0.5;
    const y0 = Math.max(0, Math.floor(fy));
    const y1 = Math.min(src.height - 1, y0 + 1);
    const wy = fy - y0;

    for (let x = 0; x < targetW; x++) {
      const fx = (x + 0.5) * scaleX - 0.5;
      const x0 = Math.max(0, Math.floor(fx));
      const x1 = Math.min(src.width - 1, x0 + 1);
      const wx = fx - x0;

      const i00 = (y0 * src.width + x0) * 4;
      const i10 = (y0 * src.width + x1) * 4;
      const i01 = (y1 * src.width + x0) * 4;
      const i11 = (y1 * src.width + x1) * 4;
      const di = (y * targetW + x) * 4;

      for (let c = 0; c < 4; c++) {
        const top = src.data[i00 + c] * (1 - wx) + src.data[i10 + c] * wx;
        const bot = src.data[i01 + c] * (1 - wx) + src.data[i11 + c] * wx;
        dst[di + c] = Math.round(top * (1 - wy) + bot * wy);
      }
    }
  }

  return { width: targetW, height: targetH, data: dst };
}

/**
 * Encode RGBA pixels into an ICO/CUR DIB (BITMAPINFOHEADER + 32-bit BGRA XOR + 1-bit AND mask).
 * @param {{ width: number, height: number, data: Uint8Array | Uint8ClampedArray }} image
 * @returns {Uint8Array}
 */
function encodeDibEntry(image) {
  const { width, height, data } = image;
  const xorSize = width * height * 4;
  const andRowSize = ((width + 31) >> 5) * 4;
  const andSize = andRowSize * height;
  const dib = new Uint8Array(40 + xorSize + andSize);
  const view = new DataView(dib.buffer);

  // BITMAPINFOHEADER (40 bytes)
  view.setUint32(0, 40, true);
  view.setInt32(4, width, true);
  view.setInt32(8, height * 2, true); // doubled height for XOR + AND masks
  view.setUint16(12, 1, true);         // planes
  view.setUint16(14, 32, true);        // bpp
  view.setUint32(16, 0, true);         // BI_RGB
  view.setUint32(20, xorSize + andSize, true);

  // XOR mask: bottom-up BGRA
  for (let y = 0; y < height; y++) {
    const srcRow = (height - 1 - y) * width * 4;
    const dstRow = 40 + y * width * 4;
    for (let x = 0; x < width; x++) {
      const si = srcRow + x * 4;
      const di = dstRow + x * 4;
      dib[di] = data[si + 2];     // B
      dib[di + 1] = data[si + 1]; // G
      dib[di + 2] = data[si];     // R
      dib[di + 3] = data[si + 3]; // A
    }
  }

  // AND mask: 1 bit per pixel, 1 = transparent (alpha === 0), bottom-up
  const andOffset = 40 + xorSize;
  for (let y = 0; y < height; y++) {
    const srcRow = (height - 1 - y) * width * 4;
    const dstRow = andOffset + y * andRowSize;
    for (let x = 0; x < width; x++) {
      const alpha = data[srcRow + x * 4 + 3];
      if (alpha === 0) {
        dib[dstRow + (x >> 3)] |= 0x80 >> (x & 7);
      }
    }
  }

  return dib;
}

function encodeIconContainer(entries, type) {
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new Error('encodeIconContainer: at least one image entry is required');
  }

  const payloads = entries.map((entry) => {
    const w = entry.width;
    const h = entry.height;
    if (!w || !h || w > 256 || h > 256) {
      throw new Error(`ICO/CUR dimensions must be 1..256px (got ${w}x${h})`);
    }
    const payload = entry.pngBytes ? new Uint8Array(entry.pngBytes) : encodeDibEntry(entry);
    return {
      width: w,
      height: h,
      hotspotX: entry.hotspotX ?? 0,
      hotspotY: entry.hotspotY ?? 0,
      payload
    };
  });

  const headerSize = 6 + payloads.length * 16;
  const totalSize = headerSize + payloads.reduce((s, p) => s + p.payload.length, 0);
  const out = new Uint8Array(totalSize);
  const view = new DataView(out.buffer);

  // ICONDIR header
  view.setUint16(0, 0, true);              // idReserved
  view.setUint16(2, type, true);           // 1 = ICO, 2 = CUR
  view.setUint16(4, payloads.length, true);// idCount

  let dataOffset = headerSize;
  for (let i = 0; i < payloads.length; i++) {
    const p = payloads[i];
    const dirOff = 6 + i * 16;
    out[dirOff] = p.width === 256 ? 0 : p.width;
    out[dirOff + 1] = p.height === 256 ? 0 : p.height;
    out[dirOff + 2] = 0; // colorCount
    out[dirOff + 3] = 0; // reserved
    if (type === 2) {
      view.setUint16(dirOff + 4, p.hotspotX, true);
      view.setUint16(dirOff + 6, p.hotspotY, true);
    } else {
      view.setUint16(dirOff + 4, 1, true);  // planes
      view.setUint16(dirOff + 6, 32, true); // bpp
    }
    view.setUint32(dirOff + 8, p.payload.length, true);
    view.setUint32(dirOff + 12, dataOffset, true);

    out.set(p.payload, dataOffset);
    dataOffset += p.payload.length;
  }

  return out;
}

/**
 * Encode one or more images (16..256px) into a multi-resolution ICO file.
 * @param {Array<{ width: number, height: number, data?: Uint8Array | Uint8ClampedArray, pngBytes?: Uint8Array }>} images
 * @returns {Uint8Array}
 */
export function encodeICO(images) {
  return encodeIconContainer(images, 1);
}

/**
 * Generate a multi-resolution ICO from a single source image.
 * @param {{ width: number, height: number, data: Uint8Array | Uint8ClampedArray }} source
 * @param {number[]} [sizes]
 * @returns {Uint8Array}
 */
export function encodeMultiResICO(source, sizes = [16, 32, 48, 64, 128, 256]) {
  const layers = sizes.map((size) => resizeRgbaBilinear(source, size, size));
  return encodeICO(layers);
}

/**
 * Encode one or more cursor images with hotspot X/Y into a CUR file.
 * @param {Array<{ width: number, height: number, hotspotX?: number, hotspotY?: number, data?: Uint8Array | Uint8ClampedArray, pngBytes?: Uint8Array }>} images
 * @returns {Uint8Array}
 */
export function encodeCUR(images) {
  return encodeIconContainer(images, 2);
}

function decodeDibEntry(payload) {
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  const dibSize = view.getUint32(0, true);
  const width = view.getInt32(4, true);
  const height = Math.abs(view.getInt32(8, true)) / 2;
  const bpp = view.getUint16(14, true);

  if (bpp !== 32) {
    throw new Error(`decodeICO: only 32-bit DIB entries are supported directly (got ${bpp}-bit)`);
  }

  if (!Number.isInteger(height) || width < 1 || width > 256 || height < 1 || height > 256 ||
      dibSize < 40 || dibSize + width * height * 4 > payload.length) {
    throw new Error('Geometria ICO/CUR inválida.');
  }
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const srcRow = dibSize + (height - 1 - y) * width * 4;
    const dstRow = y * width * 4;
    for (let x = 0; x < width; x++) {
      const si = srcRow + x * 4;
      const di = dstRow + x * 4;
      data[di] = payload[si + 2];     // R
      data[di + 1] = payload[si + 1]; // G
      data[di + 2] = payload[si];     // B
      data[di + 3] = payload[si + 3]; // A
    }
  }
  return { width, height, bpp, data };
}

function decodeIconContainer(bytes, expectedType) {
  if (bytes.length < 6) {
    throw new Error('decodeIconContainer: truncated header');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const reserved = view.getUint16(0, true);
  const type = view.getUint16(2, true);
  const count = view.getUint16(4, true);

  if (reserved !== 0 || (expectedType && type !== expectedType)) {
    throw new Error(`decodeIconContainer: invalid type ${type} (expected ${expectedType})`);
  }

  if (!count || count > 256 || 6 + count * 16 > bytes.length) {
    throw new Error('Diretório ICO/CUR inválido.');
  }
  const entries = [];
  for (let i = 0; i < count; i++) {
    const dirOff = 6 + i * 16;
    const width = bytes[dirOff] === 0 ? 256 : bytes[dirOff];
    const height = bytes[dirOff + 1] === 0 ? 256 : bytes[dirOff + 1];
    const field4 = view.getUint16(dirOff + 4, true);
    const field6 = view.getUint16(dirOff + 6, true);
    const size = view.getUint32(dirOff + 8, true);
    const offset = view.getUint32(dirOff + 12, true);
    if (size > bytes.length - offset) throw new Error('Dados ICO/CUR incompletos.');
    const payload = bytes.subarray(offset, offset + size);
    const isPng = isPngBytes(payload);

    const decoded = isPng ? { width, height, bpp: 32, data: null, pngBytes: payload } : decodeDibEntry(payload);
    entries.push({
      width,
      height,
      bpp: decoded.bpp,
      isPng,
      data: decoded.data,
      pngBytes: isPng ? payload : null,
      ...(type === 2 ? { hotspotX: field4, hotspotY: field6 } : { planes: field4 })
    });
  }

  return entries;
}

/**
 * Decode an ICO file into its constituent resolution entries.
 * @param {Uint8Array} bytes
 */
export function decodeICO(bytes) {
  return decodeIconContainer(bytes, 1);
}

/**
 * Decode a CUR file into its constituent cursor entries (including hotspotX/hotspotY).
 * @param {Uint8Array} bytes
 */
export function decodeCUR(bytes) {
  return decodeIconContainer(bytes, 2);
}
