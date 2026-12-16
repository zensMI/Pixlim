/**
 * GIF, APNG, and Animated WebP frame encoders, decoders, container muxers/demuxers,
 * and ZIP frame extractor.
 * Pure ES Module, zero external dependencies.
 */

import { checkedPixelCount } from './raster-limits.js';
import { createZipBlob } from '../core/zip.js';
import {
  quantizeImageData,
  makePngChunk,
  readPngChunks,
  zlibCompress,
  encodePNG32,
  decodePNG
} from './png8.js';

const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

/* ============================================================================
 * 1. GIF89a Animated Encoder & Decoder (LZW)
 * ========================================================================== */

function lzwEncode(indices, minCodeSize) {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;

  const bytes = [];
  let bitBuf = 0;
  let bitCount = 0;

  const emit = (code, size) => {
    bitBuf |= code << bitCount;
    bitCount += size;
    while (bitCount >= 8) {
      bytes.push(bitBuf & 0xff);
      bitBuf >>>= 8;
      bitCount -= 8;
    }
  };

  let codeSize = minCodeSize + 1;
  let nextCode = eoiCode + 1;
  // Dictionary key: (prefix << 8) | suffix
  let dict = new Map();

  emit(clearCode, codeSize);
  if (indices.length === 0) {
    emit(eoiCode, codeSize);
    if (bitCount > 0) bytes.push(bitBuf & 0xff);
    return new Uint8Array(bytes);
  }

  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = (prefix << 8) | k;
    const found = dict.get(key);
    if (found !== undefined) {
      prefix = found;
    } else {
      emit(prefix, codeSize);
      if (nextCode < 4096) {
        dict.set(key, nextCode++);
        if (nextCode > (1 << codeSize) && codeSize < 12) {
          codeSize++;
        }
      } else {
        emit(clearCode, codeSize);
        dict.clear();
        codeSize = minCodeSize + 1;
        nextCode = eoiCode + 1;
      }
      prefix = k;
    }
  }

  emit(prefix, codeSize);
  emit(eoiCode, codeSize);
  if (bitCount > 0) {
    bytes.push(bitBuf & 0xff);
  }

  return new Uint8Array(bytes);
}

function lzwDecode(subBlockData, minCodeSize, expectedPixels) {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  const MAX_CODES = 4096;

  const prefix = new Int32Array(MAX_CODES);
  const suffix = new Uint8Array(MAX_CODES);
  const stack = new Uint8Array(MAX_CODES);
  const out = new Uint8Array(expectedPixels);

  let codeSize = minCodeSize + 1;
  let codeMask = (1 << codeSize) - 1;
  let avail = eoiCode + 1;
  let oldCode = -1;
  let firstChar = 0;

  for (let i = 0; i < clearCode; i++) {
    prefix[i] = -1;
    suffix[i] = i;
  }

  let bitPos = 0;
  const totalBits = subBlockData.length * 8;
  let outPos = 0;

  const readCode = () => {
    if (bitPos + codeSize > totalBits) return -1;
    const byteIdx = bitPos >> 3;
    const bitOff = bitPos & 7;
    const raw =
      (subBlockData[byteIdx] |
        ((subBlockData[byteIdx + 1] || 0) << 8) |
        ((subBlockData[byteIdx + 2] || 0) << 16)) >>>
      bitOff;
    bitPos += codeSize;
    return raw & codeMask;
  };

  while (outPos < expectedPixels) {
    const code = readCode();
    if (code === -1 || code === eoiCode) break;

    if (code === clearCode) {
      codeSize = minCodeSize + 1;
      codeMask = (1 << codeSize) - 1;
      avail = eoiCode + 1;
      oldCode = -1;
      continue;
    }

    if (oldCode === -1) {
      out[outPos++] = suffix[code];
      oldCode = code;
      firstChar = suffix[code];
      continue;
    }

    let inCode = code;
    let sp = 0;
    if (code >= avail) {
      stack[sp++] = firstChar;
      inCode = oldCode;
    }

    while (inCode >= clearCode) {
      stack[sp++] = suffix[inCode];
      inCode = prefix[inCode];
    }
    firstChar = suffix[inCode];
    stack[sp++] = firstChar;

    while (sp > 0 && outPos < expectedPixels) {
      out[outPos++] = stack[--sp];
    }

    if (avail < MAX_CODES) {
      prefix[avail] = oldCode;
      suffix[avail] = firstChar;
      avail++;
      if (avail === codeMask + 1 && avail < MAX_CODES) {
        codeSize++;
        codeMask = (1 << codeSize) - 1;
      }
    }

    oldCode = code;
  }

  return out;
}

/**
 * Encode one or more RGBA frames into an animated (or static) GIF89a binary.
 * @param {Array<{ width: number, height: number, data: Uint8Array | Uint8ClampedArray, delayMs?: number }>} frames
 * @param {{ width?: number, height?: number, loop?: number, delayMs?: number, maxColors?: number, dither?: boolean }} [options]
 * @returns {Uint8Array}
 */
export function encodeAnimatedGIF(
  frames,
  {
    width = frames[0]?.width,
    height = frames[0]?.height,
    loop = 0,
    delayMs = 100,
    maxColors = 256,
    dither = false, ditherStrength = 1
  } = {}
) {
  if (!Array.isArray(frames) || frames.length === 0 || !width || !height) {
    throw new Error('encodeAnimatedGIF: valid frames with dimensions are required');
  }

  const parts = [];
  const push = (...arrs) => parts.push(...arrs);

  // Header "GIF89a" + Logical Screen Descriptor (no Global Color Table; each frame carries LCT)
  const header = new Uint8Array(13);
  header.set(textEncoder.encode('GIF89a'), 0);
  const hv = new DataView(header.buffer);
  hv.setUint16(6, width, true);
  hv.setUint16(8, height, true);
  header[10] = 0x70; // no GCT, 8-bit color resolution
  header[11] = 0;
  header[12] = 0;
  push(header);

  // Netscape 2.0 Application Extension for looping animations
  if (frames.length > 1 && loop !== null) {
    const netscape = new Uint8Array([
      0x21, 0xff, 0x0b,
      ...textEncoder.encode('NETSCAPE2.0'),
      0x03, 0x01,
      loop & 0xff, (loop >> 8) & 0xff,
      0x00
    ]);
    push(netscape);
  }

  for (const frame of frames) {
    const pixels = new Uint8ClampedArray(frame.data);
    for (let i = 3; i < pixels.length; i += 4) pixels[i] = pixels[i] < 128 ? 0 : 255;
    const q = quantizeImageData({ width: frame.width, height: frame.height, data: pixels }, {
      maxColors: frames.length > 1 ? Math.min(maxColors, 255) : maxColors, dither, ditherStrength
    });
    if (frames.length > 1 && q.palette[0][3] !== 0) {
      q.palette.unshift([0, 0, 0, 0]);
      for (let i = 0; i < q.indices.length; i++) q.indices[i]++;
    }
    const palLen = q.palette.length;
    let tableBits = 1;
    while ((1 << tableBits) < palLen && tableBits < 8) tableBits++;
    const tableSize = 1 << tableBits;
    const minCodeSize = Math.max(2, tableBits);

    const hasTransparent = q.palette[0][3] === 0;
    const frameDelayCs = Math.min(65535, Math.max(1, Math.round((frame.delayMs ?? delayMs) / 10)));

    // Graphic Control Extension (8 bytes)
    // Each frame covers the entire screen. Clear it before presenting the next one.
    const disposal = 2;
    const packedGce = (disposal << 2) | (hasTransparent ? 1 : 0);
    const gce = new Uint8Array([
      0x21, 0xf9, 0x04,
      packedGce,
      frameDelayCs & 0xff, (frameDelayCs >> 8) & 0xff,
      hasTransparent ? 0 : 0,
      0x00
    ]);
    push(gce);

    // Image Descriptor (10 bytes) with Local Color Table flag
    const desc = new Uint8Array(10);
    const dv = new DataView(desc.buffer);
    desc[0] = 0x2c;
    dv.setUint16(1, 0, true); // left
    dv.setUint16(3, 0, true); // top
    dv.setUint16(5, frame.width, true);
    dv.setUint16(7, frame.height, true);
    desc[9] = 0x80 | (tableBits - 1);
    push(desc);

    // Local Color Table
    const lct = new Uint8Array(tableSize * 3);
    for (let i = 0; i < palLen; i++) {
      lct[i * 3] = q.palette[i][0];
      lct[i * 3 + 1] = q.palette[i][1];
      lct[i * 3 + 2] = q.palette[i][2];
    }
    push(lct);

    // LZW Minimum Code Size + 255-byte sub-blocks + 0x00 block terminator
    const lzw = lzwEncode(q.indices, minCodeSize);
    push(new Uint8Array([minCodeSize]));
    let off = 0;
    while (off < lzw.length) {
      const len = Math.min(255, lzw.length - off);
      push(new Uint8Array([len]), lzw.subarray(off, off + len));
      off += len;
    }
    push(new Uint8Array([0x00]));
  }

  // Trailer ';'
  push(new Uint8Array([0x3b]));

  const total = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

/**
 * Decode a GIF87a/GIF89a buffer into composited RGBA frames and timing metadata.
 * @param {Uint8Array} bytes
 * @returns {{ width: number, height: number, loop: number, frames: Array<{ width: number, height: number, delayMs: number, disposal: number, data: Uint8ClampedArray }> }}
 */
export function decodeAnimatedGIF(bytes, { maxPixels = 48_000_000, maxFrames = 1000 } = {}) {
  if (bytes.length < 13 || textDecoder.decode(bytes.subarray(0, 3)) !== 'GIF') {
    throw new Error('decodeAnimatedGIF: invalid GIF signature');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint16(6, true);
  const height = view.getUint16(8, true);
  const packed = bytes[10];
  const hasGct = Boolean(packed & 0x80);
  const gctSize = 1 << ((packed & 0x07) + 1);

  let pos = 13;
  let gct = null;
  if (hasGct) {
    gct = bytes.subarray(pos, pos + gctSize * 3);
    pos += gctSize * 3;
  }

  const readSubBlocks = () => {
    const chunks = [];
    while (pos < bytes.length) {
      const len = bytes[pos++];
      if (len === 0) break;
      chunks.push(bytes.subarray(pos, pos + len));
      pos += len;
    }
    const total = chunks.reduce((s, c) => s + c.length, 0);
    const merged = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) {
      merged.set(c, off);
      off += c.length;
    }
    return merged;
  };

  let loop = null;
  let gceDelayMs = 100;
  let gceDisposal = 0;
  let gceTransIdx = -1;

  const framePixels = checkedPixelCount(width, height, maxPixels);
  const canvas = new Uint8ClampedArray(framePixels * 4);
  const frames = [];

  while (pos < bytes.length) {
    const introducer = bytes[pos++];
    if (introducer === 0x3b) break; // Trailer

    if (introducer === 0x21) {
      const label = bytes[pos++];
      if (label === 0xf9) {
        // Graphic Control Extension
        const blockSize = bytes[pos++];
        const gcePacked = bytes[pos];
        gceDisposal = (gcePacked >> 2) & 0x07;
        const hasTrans = Boolean(gcePacked & 0x01);
        const delayCs = view.getUint16(pos + 1, true);
        gceDelayMs = delayCs * 10 || 100;
        gceTransIdx = hasTrans ? bytes[pos + 3] : -1;
        pos += blockSize + 1; // skip terminator 0x00
      } else if (label === 0xff) {
        const appLen = bytes[pos++];
        const appId = textDecoder.decode(bytes.subarray(pos, pos + appLen));
        pos += appLen;
        const sub = readSubBlocks();
        if ((appId === 'NETSCAPE2.0' || appId === 'ANIMEXTS1.0') && sub.length >= 3 && sub[0] === 1) {
          loop = sub[1] | (sub[2] << 8);
        }
      } else {
        readSubBlocks();
      }
      continue;
    }

    if (introducer === 0x2c) {
      const left = view.getUint16(pos, true);
      const top = view.getUint16(pos + 2, true);
      const fw = view.getUint16(pos + 4, true);
      const fh = view.getUint16(pos + 6, true);
      const ipacked = bytes[pos + 8];
      pos += 9;

      const hasLct = Boolean(ipacked & 0x80);
      const interlaced = Boolean(ipacked & 0x40);
      let palette = gct;
      if (hasLct) {
        const lctSize = 1 << ((ipacked & 0x07) + 1);
        palette = bytes.subarray(pos, pos + lctSize * 3);
        pos += lctSize * 3;
      }

      if (!palette || left + fw > width || top + fh > height || frames.length >= maxFrames || (frames.length + 1) * framePixels > maxPixels) {
        throw new Error('GIF inválido ou acima do limite de quadros decodificados.');
      }
      checkedPixelCount(fw, fh, framePixels);
      const minCodeSize = bytes[pos++];
      const lzwBytes = readSubBlocks();
      const indices = lzwDecode(lzwBytes, minCodeSize, fw * fh);

      const prevCanvas = gceDisposal === 3 ? new Uint8ClampedArray(canvas) : null;

      // De-interlace row mapping if needed
      const rowMap = new Uint16Array(fh);
      if (!interlaced) {
        for (let y = 0; y < fh; y++) rowMap[y] = y;
      } else {
        const starts = [0, 4, 2, 1];
        const steps = [8, 8, 4, 2];
        let srcY = 0;
        for (let pass = 0; pass < 4; pass++) {
          for (let y = starts[pass]; y < fh; y += steps[pass]) {
            rowMap[srcY++] = y;
          }
        }
      }

      for (let sy = 0; sy < fh; sy++) {
        const dy = top + rowMap[sy];
        if (dy >= height) continue;
        for (let sx = 0; sx < fw; sx++) {
          const dx = left + sx;
          if (dx >= width) continue;
          const idx = indices[sy * fw + sx];
          if (idx === gceTransIdx) continue;
          const ci = (dy * width + dx) * 4;
          canvas[ci] = palette[idx * 3];
          canvas[ci + 1] = palette[idx * 3 + 1];
          canvas[ci + 2] = palette[idx * 3 + 2];
          canvas[ci + 3] = 255;
        }
      }

      frames.push({
        width,
        height,
        delayMs: gceDelayMs,
        disposal: gceDisposal,
        data: new Uint8ClampedArray(canvas)
      });

      if (gceDisposal === 2) {
        // Restore frame rect to transparent
        for (let y = top; y < Math.min(height, top + fh); y++) {
          for (let x = left; x < Math.min(width, left + fw); x++) {
            const ci = (y * width + x) * 4;
            canvas[ci] = 0;
            canvas[ci + 1] = 0;
            canvas[ci + 2] = 0;
            canvas[ci + 3] = 0;
          }
        }
      } else if (gceDisposal === 3 && prevCanvas) {
        canvas.set(prevCanvas);
      }

      // Reset GCE state
      gceDelayMs = 100;
      gceDisposal = 0;
      gceTransIdx = -1;
    }
  }

  return { width, height, loop, frames };
}

/* ============================================================================
 * 2. APNG (Animated PNG) Encoder & Decoder
 * ========================================================================== */

/**
 * Encode an array of RGBA frames into a lossless APNG binary.
 * @param {Array<{ width: number, height: number, data: Uint8Array | Uint8ClampedArray, delayMs?: number }>} frames
 * @param {{ width?: number, height?: number, plays?: number, delayMs?: number }} [options]
 * @returns {Promise<Uint8Array>}
 */
export async function encodeAPNG(
  frames,
  {
    width = frames[0]?.width,
    height = frames[0]?.height,
    plays = 0,
    delayMs = 100
  } = {}
) {
  if (!Array.isArray(frames) || frames.length === 0 || !width || !height) {
    throw new Error('encodeAPNG: valid frames are required');
  }

  const ihdr = new Uint8Array(13);
  const iv = new DataView(ihdr.buffer);
  iv.setUint32(0, width, false);
  iv.setUint32(4, height, false);
  ihdr[8] = 8; // bitDepth
  ihdr[9] = 6; // RGBA

  const actl = new Uint8Array(8);
  const av = new DataView(actl.buffer);
  av.setUint32(0, frames.length, false);
  av.setUint32(4, plays, false);

  const chunks = [makePngChunk('IHDR', ihdr), makePngChunk('acTL', actl)];
  let seq = 0;

  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const fDelay = Math.max(1, Math.round(f.delayMs ?? delayMs));

    // fcTL (26 bytes)
    const fctl = new Uint8Array(26);
    const fv = new DataView(fctl.buffer);
    fv.setUint32(0, seq++, false);
    fv.setUint32(4, f.width, false);
    fv.setUint32(8, f.height, false);
    fv.setUint32(12, 0, false); // x_offset
    fv.setUint32(16, 0, false); // y_offset
    const denominator = fDelay <= 65535 ? 1000 : fDelay <= 655350 ? 100 : 1;
    fv.setUint16(20, Math.min(65535, Math.round(fDelay * denominator / 1000)), false);
    fv.setUint16(22, denominator, false);
    fctl[24] = 1; // APNG_DISPOSE_OP_BACKGROUND
    fctl[25] = 0; // APNG_BLEND_OP_SOURCE
    chunks.push(makePngChunk('fcTL', fctl));

    const rowBytes = f.width * 4;
    const rawScanlines = new Uint8Array(f.height * (rowBytes + 1));
    for (let y = 0; y < f.height; y++) {
      const dstOff = y * (rowBytes + 1);
      rawScanlines[dstOff] = 0;
      rawScanlines.set(f.data.subarray(y * rowBytes, (y + 1) * rowBytes), dstOff + 1);
    }
    const deflated = await zlibCompress(rawScanlines);

    if (i === 0) {
      chunks.push(makePngChunk('IDAT', deflated));
    } else {
      const fdat = new Uint8Array(4 + deflated.length);
      new DataView(fdat.buffer).setUint32(0, seq++, false);
      fdat.set(deflated, 4);
      chunks.push(makePngChunk('fdAT', fdat));
    }
  }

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
 * Decode an APNG (or static PNG) into individual frame PNG buffers + decoded RGBA frames.
 * @param {Uint8Array} bytes
 * @returns {Promise<{ width: number, height: number, plays: number, isAnimated: boolean, frames: Array<{ width: number, height: number, xOffset: number, yOffset: number, delayMs: number, pngBytes: Uint8Array, data: Uint8ClampedArray }> }>}
 */
export async function decodeAPNG(bytes, { decodePixels = true } = {}) {
  const chunks = readPngChunks(bytes);
  const ihdr = chunks.find((c) => c.type === 'IHDR');
  if (!ihdr) throw new Error('decodeAPNG: missing IHDR');

  const iv = new DataView(ihdr.data.buffer, ihdr.data.byteOffset, ihdr.data.byteLength);
  const width = iv.getUint32(0, false);
  const height = iv.getUint32(4, false);

  const actl = chunks.find((c) => c.type === 'acTL');
  if (!actl) {
    const decoded = decodePixels ? await decodePNG(bytes) : null;
    return {
      width,
      height,
      plays: 1,
      isAnimated: false,
      frames: [
        {
          width,
          height,
          xOffset: 0,
          yOffset: 0,
          delayMs: 0,
          pngBytes: bytes,
          data: decoded?.data
        }
      ]
    };
  }

  const av = new DataView(actl.data.buffer, actl.data.byteOffset, actl.data.byteLength);
  const plays = av.getUint32(4, false);
  const sharedChunks = chunks.filter((c) => c.type === 'PLTE' || c.type === 'tRNS');

  const rawFrames = [];
  let current = null;

  for (const c of chunks) {
    if (c.type === 'fcTL') {
      if (current) rawFrames.push(current);
      const fv = new DataView(c.data.buffer, c.data.byteOffset, c.data.byteLength);
      const fw = fv.getUint32(4, false);
      const fh = fv.getUint32(8, false);
      const xOffset = fv.getUint32(12, false);
      const yOffset = fv.getUint32(16, false);
      const delayNum = fv.getUint16(20, false);
      const delayDen = fv.getUint16(22, false) || 100;
      const delayMs = Math.round((delayNum / delayDen) * 1000);
      current = {
        width: fw, height: fh, xOffset, yOffset, delayMs,
        dispose: c.data[24], blend: c.data[25] === 1, dataParts: []
      };
    } else if (c.type === 'IDAT' && current) {
      current.dataParts.push(c.data);
    } else if (c.type === 'fdAT' && current) {
      current.dataParts.push(c.data.subarray(4));
    }
  }
  if (current) rawFrames.push(current);

  const frames = [];
  for (const rf of rawFrames) {
    const frameIhdr = new Uint8Array(ihdr.data);
    const fiv = new DataView(frameIhdr.buffer);
    fiv.setUint32(0, rf.width, false);
    fiv.setUint32(4, rf.height, false);

    const frameChunks = [
      makePngChunk('IHDR', frameIhdr),
      ...sharedChunks.map((sc) => makePngChunk(sc.type, sc.data)),
      ...rf.dataParts.map((dp) => makePngChunk('IDAT', dp)),
      makePngChunk('IEND', new Uint8Array(0))
    ];
    const total = 8 + frameChunks.reduce((s, fc) => s + fc.length, 0);
    const pngBytes = new Uint8Array(total);
    pngBytes.set(PNG_SIGNATURE, 0);
    let off = 8;
    for (const fc of frameChunks) {
      pngBytes.set(fc, off);
      off += fc.length;
    }
    const decoded = decodePixels ? await decodePNG(pngBytes) : null;
    frames.push({
      width: rf.width,
      height: rf.height,
      xOffset: rf.xOffset,
      yOffset: rf.yOffset,
      delayMs: rf.delayMs,
      pngBytes,
      dispose: rf.dispose,
      blend: rf.blend,
      data: decoded?.data
    });
  }

  return { width, height, plays, isAnimated: true, frames };
}

/* ============================================================================
 * 3. Animated WebP RIFF Container Muxer & Demuxer
 * ========================================================================== */

function readUint24LE(bytes, offset) {
  return bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16);
}

function writeUint24LE(bytes, offset, value) {
  bytes[offset] = value & 0xff;
  bytes[offset + 1] = (value >> 8) & 0xff;
  bytes[offset + 2] = (value >> 16) & 0xff;
}

function makeRiffChunk(fourcc, payload) {
  const paddedLen = payload.length + (payload.length & 1);
  const out = new Uint8Array(8 + paddedLen);
  out.set(textEncoder.encode(fourcc), 0);
  new DataView(out.buffer).setUint32(4, payload.length, true);
  out.set(payload, 8);
  return out;
}

function wrapSingleFrameWebP(bitstreamChunks) {
  const bodyLen = 4 + bitstreamChunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(8 + bodyLen);
  out.set(textEncoder.encode('RIFF'), 0);
  new DataView(out.buffer).setUint32(4, bodyLen, true);
  out.set(textEncoder.encode('WEBP'), 8);
  let off = 12;
  for (const c of bitstreamChunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

/**
 * Parse a RIFF/WEBP container (static or animated), extracting dimensions, flags,
 * and standalone `.webp` binaries for every `ANMF` animation frame.
 * @param {Uint8Array} bytes
 */
export function parseWebPContainer(bytes) {
  if (
    bytes.length < 12 ||
    textDecoder.decode(bytes.subarray(0, 4)) !== 'RIFF' ||
    textDecoder.decode(bytes.subarray(8, 12)) !== 'WEBP'
  ) {
    throw new Error('parseWebPContainer: invalid RIFF/WEBP header');
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 12;
  let width = 0;
  let height = 0;
  let isAnimated = false;
  let hasAlpha = false;
  let loopCount = 0;
  let backgroundColor = 0;
  const chunks = [];
  const frames = [];

  while (pos + 8 <= bytes.length) {
    const fourcc = textDecoder.decode(bytes.subarray(pos, pos + 4));
    const size = view.getUint32(pos + 4, true);
    if (size > bytes.length - pos - 8) throw new Error('Bloco WebP incompleto.');
    const payload = bytes.subarray(pos + 8, pos + 8 + size);
    chunks.push({ fourcc, size, payload });

    if (fourcc === 'VP8X' && payload.length >= 10) {
      const flags = payload[0];
      isAnimated = Boolean(flags & 0x02);
      hasAlpha = Boolean(flags & 0x10);
      width = readUint24LE(payload, 4) + 1;
      height = readUint24LE(payload, 7) + 1;
    } else if (fourcc === 'ANIM' && payload.length >= 6) {
      const pv = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
      backgroundColor = pv.getUint32(0, true);
      loopCount = pv.getUint16(4, true);
    } else if (fourcc === 'ANMF' && payload.length >= 16) {
      const x = readUint24LE(payload, 0) * 2;
      const y = readUint24LE(payload, 3) * 2;
      const fw = readUint24LE(payload, 6) + 1;
      const fh = readUint24LE(payload, 9) + 1;
      const delayMs = readUint24LE(payload, 12);
      const frameFlags = payload[15];
      const dispose = frameFlags & 0x01;
      const blend = (frameFlags & 0x02) === 0;
      const subData = payload.subarray(16);
      const firstChunk = textDecoder.decode(subData.subarray(0, 4));
      let frameWebpBytes;
      if (firstChunk === 'ALPH') {
        const extended = new Uint8Array(10);
        extended[0] = 0x10;
        writeUint24LE(extended, 4, fw - 1);
        writeUint24LE(extended, 7, fh - 1);
        frameWebpBytes = wrapSingleFrameWebP([makeRiffChunk('VP8X', extended), subData]);
      } else {
        frameWebpBytes = wrapSingleFrameWebP([subData]);
      }
      frames.push({
        x,
        y,
        width: fw,
        height: fh,
        delayMs,
        dispose,
        blend,
        webpBytes: frameWebpBytes
      });
    } else if (fourcc === 'VP8L' && !width && payload.length >= 5 && payload[0] === 0x2f) {
      const b1 = payload[1];
      const b2 = payload[2];
      const b3 = payload[3];
      const b4 = payload[4];
      width = 1 + (((b2 & 0x3f) << 8) | b1);
      height = 1 + (((b4 & 0x0f) << 10) | (b3 << 2) | ((b2 & 0xc0) >> 6));
      hasAlpha = Boolean(b4 & 0x10);
    } else if (fourcc === 'VP8 ' && !width && payload.length >= 10) {
      if (payload[3] === 0x9d && payload[4] === 0x01 && payload[5] === 0x2a) {
        width = (payload[6] | (payload[7] << 8)) & 0x3fff;
        height = (payload[8] | (payload[9] << 8)) & 0x3fff;
      }
    }

    pos += 8 + size + (size & 1);
  }

  return {
    width,
    height,
    isAnimated,
    hasAlpha,
    loopCount,
    backgroundColor,
    chunks,
    frames
  };
}

/**
 * Mux multiple single-frame WebP files into a single Animated WebP (`VP8X` + `ANIM` + `ANMF`).
 * @param {Array<{ webpBytes: Uint8Array, width?: number, height?: number, x?: number, y?: number, delayMs?: number, dispose?: 0 | 1, blend?: boolean }>} frames
 * @param {{ width?: number, height?: number, loopCount?: number, backgroundColor?: number, defaultDelayMs?: number }} [options]
 * @returns {Uint8Array}
 */
export function encodeAnimatedWebPContainer(
  frames,
  {
    width,
    height,
    loopCount = 0,
    backgroundColor = 0x00000000,
    defaultDelayMs = 100
  } = {}
) {
  if (!Array.isArray(frames) || frames.length === 0) {
    throw new Error('encodeAnimatedWebPContainer: at least one WebP frame is required');
  }

  let canvasW = width || 0;
  let canvasH = height || 0;
  let anyAlpha = false;
  const anmfChunks = [];

  for (const frame of frames) {
    const parsed = parseWebPContainer(frame.webpBytes);
    const fw = frame.width || parsed.width;
    const fh = frame.height || parsed.height;
    if (!fw || !fh) {
      throw new Error('encodeAnimatedWebPContainer: unable to determine WebP frame dimensions');
    }
    if (parsed.hasAlpha) anyAlpha = true;

    const fx = frame.x || 0;
    const fy = frame.y || 0;
    canvasW = Math.max(canvasW, fx + fw);
    canvasH = Math.max(canvasH, fy + fh);

    // Collect ALPH + VP8 / VP8L bitstream subchunks for ANMF payload
    const subChunks = [];
    for (const c of parsed.chunks) {
      if (c.fourcc === 'ALPH' || c.fourcc === 'VP8 ' || c.fourcc === 'VP8L') {
        if (c.fourcc === 'ALPH') anyAlpha = true;
        subChunks.push(makeRiffChunk(c.fourcc, c.payload));
      }
    }

    const subLen = subChunks.reduce((s, c) => s + c.length, 0);
    const anmfPayload = new Uint8Array(16 + subLen);
    writeUint24LE(anmfPayload, 0, fx >> 1);
    writeUint24LE(anmfPayload, 3, fy >> 1);
    writeUint24LE(anmfPayload, 6, fw - 1);
    writeUint24LE(anmfPayload, 9, fh - 1);
    writeUint24LE(anmfPayload, 12, frame.delayMs ?? defaultDelayMs);
    const disposeBit = frame.dispose ? 1 : 0;
    const noBlendBit = frame.blend === false ? 2 : 0;
    anmfPayload[15] = noBlendBit | disposeBit;

    let off = 16;
    for (const sc of subChunks) {
      anmfPayload.set(sc, off);
      off += sc.length;
    }
    anmfChunks.push(makeRiffChunk('ANMF', anmfPayload));
  }

  // VP8X chunk (10 bytes): bit 1 = Animation (0x02), bit 4 = Alpha (0x10)
  const vp8xPayload = new Uint8Array(10);
  vp8xPayload[0] = 0x02 | (anyAlpha ? 0x10 : 0x00);
  writeUint24LE(vp8xPayload, 4, canvasW - 1);
  writeUint24LE(vp8xPayload, 7, canvasH - 1);
  const vp8xChunk = makeRiffChunk('VP8X', vp8xPayload);

  // ANIM chunk (6 bytes): background color (u32 LE) + loopCount (u16 LE)
  const animPayload = new Uint8Array(6);
  const av = new DataView(animPayload.buffer);
  av.setUint32(0, backgroundColor >>> 0, true);
  av.setUint16(4, loopCount & 0xffff, true);
  const animChunk = makeRiffChunk('ANIM', animPayload);

  return wrapSingleFrameWebP([vp8xChunk, animChunk, ...anmfChunks]);
}

/* ============================================================================
 * 4. Extract All Frames of GIF / APNG / Animated WebP into ZIP
 * ========================================================================== */

/**
 * Extract all frames from an animated GIF, APNG, or WebP into a ZIP Blob.
 * @param {Uint8Array} bytes
 * @param {{ prefix?: string }} [options]
 * @returns {Promise<{ format: 'gif' | 'apng' | 'webp', frameCount: number, zipBlob: Blob }>}
 */
export async function extractAnimationFramesToZip(bytes, { prefix = 'frame' } = {}) {
  const padNum = (i, total) => String(i + 1).padStart(Math.max(3, String(total).length), '0');

  // GIF
  if (bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    const decoded = decodeAnimatedGIF(bytes);
    const files = [];
    for (let i = 0; i < decoded.frames.length; i++) {
      const pngBytes = await encodePNG32(decoded.frames[i]);
      files.push({
        name: `${prefix}-${padNum(i, decoded.frames.length)}.png`,
        data: pngBytes
      });
    }
    return {
      format: 'gif',
      frameCount: files.length,
      zipBlob: await createZipBlob(files)
    };
  }

  // PNG / APNG
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    const decoded = await decodeAPNG(bytes);
    const files = decoded.frames.map((f, i) => ({
      name: `${prefix}-${padNum(i, decoded.frames.length)}.png`,
      data: f.pngBytes
    }));
    return {
      format: 'apng',
      frameCount: files.length,
      zipBlob: await createZipBlob(files)
    };
  }

  // Animated WebP
  if (
    bytes.length >= 12 &&
    textDecoder.decode(bytes.subarray(0, 4)) === 'RIFF' &&
    textDecoder.decode(bytes.subarray(8, 12)) === 'WEBP'
  ) {
    const parsed = parseWebPContainer(bytes);
    const frames = parsed.frames.length > 0 ? parsed.frames : [{ webpBytes: bytes }];
    const files = frames.map((f, i) => ({
      name: `${prefix}-${padNum(i, frames.length)}.webp`,
      data: f.webpBytes
    }));
    return {
      format: 'webp',
      frameCount: files.length,
      zipBlob: await createZipBlob(files)
    };
  }

  throw new Error('extractAnimationFramesToZip: unrecognized animation container');
}
