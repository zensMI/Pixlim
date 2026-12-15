import { checkedPixelCount } from './raster-limits.js';

/**
 * QOI (Quite OK Image) lossless fast encoder and decoder.
 * Full specification implementation in pure ES Module, zero dependencies.
 */

const QOI_OP_INDEX = 0x00;
const QOI_OP_DIFF = 0x40;
const QOI_OP_LUMA = 0x80;
const QOI_OP_RUN = 0xc0;
const QOI_OP_RGB = 0xfe;
const QOI_OP_RGBA = 0xff;
const QOI_MASK_2 = 0xc0;

function colorHash(r, g, b, a) {
  return (r * 3 + g * 5 + b * 7 + a * 11) & 63;
}

/**
 * Encode RGBA image data to QOI format.
 * @param {{ width: number, height: number, data: Uint8Array | Uint8ClampedArray }} image
 * @param {{ channels?: 3 | 4, colorspace?: 0 | 1 }} [options]
 * @returns {Uint8Array}
 */
export function encodeQOI(image, { channels = 4, colorspace = 0 } = {}) {
  const { width, height, data } = image;
  if (!width || !height || !data) {
    throw new Error('encodeQOI: invalid image data');
  }
  if (channels !== 3 && channels !== 4) {
    throw new Error(`encodeQOI: invalid channels ${channels}`);
  }

  const maxSize = 14 + width * height * (channels + 1) + 8;
  const out = new Uint8Array(maxSize);
  const view = new DataView(out.buffer);

  // 14-byte header ("qoif", width BE, height BE, channels, colorspace)
  out[0] = 0x71; // q
  out[1] = 0x6f; // o
  out[2] = 0x69; // i
  out[3] = 0x66; // f
  view.setUint32(4, width, false);
  view.setUint32(8, height, false);
  out[12] = channels;
  out[13] = colorspace;

  const index = new Uint8Array(64 * 4);
  let pr = 0;
  let pg = 0;
  let pb = 0;
  let pa = 255;
  let run = 0;
  let p = 14;
  const totalPixels = width * height;

  for (let i = 0; i < totalPixels; i++) {
    const si = i * 4;
    const r = data[si];
    const g = data[si + 1];
    const b = data[si + 2];
    const a = channels === 4 ? data[si + 3] : 255;

    if (r === pr && g === pg && b === pb && a === pa) {
      run++;
      if (run === 62 || i === totalPixels - 1) {
        out[p++] = QOI_OP_RUN | (run - 1);
        run = 0;
      }
      continue;
    }

    if (run > 0) {
      out[p++] = QOI_OP_RUN | (run - 1);
      run = 0;
    }

    const idx = colorHash(r, g, b, a) * 4;
    if (index[idx] === r && index[idx + 1] === g && index[idx + 2] === b && index[idx + 3] === a) {
      out[p++] = QOI_OP_INDEX | (idx >> 2);
    } else {
      index[idx] = r;
      index[idx + 1] = g;
      index[idx + 2] = b;
      index[idx + 3] = a;

      if (a === pa) {
        const vr = ((r - pr) << 24) >> 24;
        const vg = ((g - pg) << 24) >> 24;
        const vb = ((b - pb) << 24) >> 24;
        const vg_r = ((vr - vg) << 24) >> 24;
        const vg_b = ((vb - vg) << 24) >> 24;

        if (vr >= -2 && vr <= 1 && vg >= -2 && vg <= 1 && vb >= -2 && vb <= 1) {
          out[p++] = QOI_OP_DIFF | ((vr + 2) << 4) | ((vg + 2) << 2) | (vb + 2);
        } else if (vg_r >= -8 && vg_r <= 7 && vg >= -32 && vg <= 31 && vg_b >= -8 && vg_b <= 7) {
          out[p++] = QOI_OP_LUMA | (vg + 32);
          out[p++] = ((vg_r + 8) << 4) | (vg_b + 8);
        } else {
          out[p++] = QOI_OP_RGB;
          out[p++] = r;
          out[p++] = g;
          out[p++] = b;
        }
      } else {
        out[p++] = QOI_OP_RGBA;
        out[p++] = r;
        out[p++] = g;
        out[p++] = b;
        out[p++] = a;
      }
    }

    pr = r;
    pg = g;
    pb = b;
    pa = a;
  }

  // 8-byte end marker: 0x00 * 7, 0x01
  for (let k = 0; k < 7; k++) out[p++] = 0x00;
  out[p++] = 0x01;

  return out.subarray(0, p);
}

/**
 * Decode a QOI file into RGBA image data.
 * @param {Uint8Array} bytes
 * @returns {{ width: number, height: number, channels: number, colorspace: number, data: Uint8ClampedArray }}
 */
export function decodeQOI(bytes) {
  if (
    bytes.length < 22 ||
    bytes[0] !== 0x71 ||
    bytes[1] !== 0x6f ||
    bytes[2] !== 0x69 ||
    bytes[3] !== 0x66
  ) {
    throw new Error('decodeQOI: invalid QOI signature');
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(4, false);
  const height = view.getUint32(8, false);
  const channels = bytes[12];
  const colorspace = bytes[13];

  const totalPixels = checkedPixelCount(width, height);
  const data = new Uint8ClampedArray(totalPixels * 4);
  const index = new Uint8Array(64 * 4);

  let r = 0;
  let g = 0;
  let b = 0;
  let a = 255;
  let run = 0;
  let p = 14;
  const chunksEnd = bytes.length - 8;

  for (let i = 0; i < totalPixels; i++) {
    if (run > 0) {
      run--;
    } else if (p < chunksEnd) {
      const b1 = bytes[p++];
      if (b1 === QOI_OP_RGB) {
        r = bytes[p++];
        g = bytes[p++];
        b = bytes[p++];
      } else if (b1 === QOI_OP_RGBA) {
        r = bytes[p++];
        g = bytes[p++];
        b = bytes[p++];
        a = bytes[p++];
      } else if ((b1 & QOI_MASK_2) === QOI_OP_INDEX) {
        const idx = (b1 & 0x3f) * 4;
        r = index[idx];
        g = index[idx + 1];
        b = index[idx + 2];
        a = index[idx + 3];
      } else if ((b1 & QOI_MASK_2) === QOI_OP_DIFF) {
        r = (r + ((b1 >> 4) & 0x03) - 2) & 0xff;
        g = (g + ((b1 >> 2) & 0x03) - 2) & 0xff;
        b = (b + (b1 & 0x03) - 2) & 0xff;
      } else if ((b1 & QOI_MASK_2) === QOI_OP_LUMA) {
        const b2 = bytes[p++];
        const vg = (b1 & 0x3f) - 32;
        r = (r + vg - 8 + ((b2 >> 4) & 0x0f)) & 0xff;
        g = (g + vg) & 0xff;
        b = (b + vg - 8 + (b2 & 0x0f)) & 0xff;
      } else if ((b1 & QOI_MASK_2) === QOI_OP_RUN) {
        run = b1 & 0x3f;
      }

      const idx = colorHash(r, g, b, a) * 4;
      index[idx] = r;
      index[idx + 1] = g;
      index[idx + 2] = b;
      index[idx + 3] = a;
    }

    const di = i * 4;
    data[di] = r;
    data[di + 1] = g;
    data[di + 2] = b;
    data[di + 3] = a;
  }

  return { width, height, channels, colorspace, data };
}
