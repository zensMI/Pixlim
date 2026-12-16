/**
 * Pixlim Codecs Engine — Unified ES Module Barrel & Format Router.
 * 100% local encoders, decoders, vectorizers, packagers, animation muxers, and lazy WASM registry.
 */

export { encodeBMP, decodeBMP } from './bmp.js';
export {
  encodeICO,
  encodeMultiResICO,
  decodeICO,
  encodeCUR,
  decodeCUR,
  resizeRgbaBilinear
} from './ico.js';
export { encodeTGA, decodeTGA } from './tga.js';
export { encodeQOI, decodeQOI } from './qoi.js';
export { encodePPM, encodePGM, encodePBM, decodePNM } from './pnm.js';
export {
  quantizeImageData,
  encodePNG8,
  encodePNG32,
  decodePNG,
  optimizePNGChunks,
  makePngChunk,
  readPngChunks
} from './png8.js';
export { traceBitmapToSVG, optimizeSVG } from './svg.js';
export { buildPDF } from './pdf.js';
export {
  bytesToBase64,
  base64ToBytes,
  toDataURI,
  blobToDataURI,
  parseDataURI
} from './base64.js';
export { createTar, parseTar, createTarGz, parseTarGz } from './tar.js';
export {
  encodeAnimatedGIF,
  decodeAnimatedGIF,
  encodeAPNG,
  decodeAPNG,
  parseWebPContainer,
  encodeAnimatedWebPContainer,
  extractAnimationFramesToZip
} from './animation.js';
export { encodeTIFF, decodeTIFF } from './tiff.js';
export {
  CodecRegistry,
  CodecUnavailableError,
  codecRegistry,
  detectRuntimeCapabilities,
  loadCachedWasmBinary,
  hasRealTransparency,
  cleanTransparentPixels,
  recommendSmartFormat,
  enforceNeverLarger,
  simulateBandwidthSavings
} from './registry.js';

import { encodeBMP, decodeBMP } from './bmp.js';
import { encodeMultiResICO, decodeICO, encodeCUR, decodeCUR } from './ico.js';
import { encodeTGA, decodeTGA } from './tga.js';
import { encodeQOI, decodeQOI } from './qoi.js';
import { encodePPM, encodePGM, encodePBM, decodePNM } from './pnm.js';
import { encodePNG8, encodePNG32, decodePNG } from './png8.js';
import { traceBitmapToSVG } from './svg.js';
import { buildPDF } from './pdf.js';
import { encodeAnimatedGIF, decodeAnimatedGIF, encodeAPNG } from './animation.js';
import { codecRegistry } from './registry.js';

export { EXTENDED_CODEC_FORMATS } from './formats.js';

/**
 * Unified high-level encoder routing any format ID to its local JS or lazy WASM encoder.
 * @param {string} formatId
 * @param {{ width: number, height: number, data: Uint8Array | Uint8ClampedArray }} image
 * @param {Record<string, any>} [options]
 * @returns {Promise<{ bytes: Uint8Array, mimeType: string }>}
 */
export async function encodeWithCodec(formatId, image, options = {}) {
  switch (formatId) {
    case 'dds':
      return { bytes: await (await import('./raster-wasm.js')).encodeDDS(image,options), mimeType: 'image/vnd-ms.dds' };
    case 'bmp':
      return { bytes: encodeBMP(image, options), mimeType: 'image/bmp' };
    case 'ico':
      return { bytes: encodeMultiResICO(image, options.sizes), mimeType: 'image/x-icon' };
    case 'cur':
      return {
        bytes: encodeCUR([{ width: image.width, height: image.height, data: image.data, hotspotX: Math.min(image.width-1,options.hotspotX ?? 0), hotspotY: Math.min(image.height-1,options.hotspotY ?? 0) }]),
        mimeType: 'image/x-win-bitmap'
      };
    case 'tga':
      return { bytes: encodeTGA(image, options), mimeType: 'image/x-tga' };
    case 'qoi':
      return { bytes: encodeQOI(image, options), mimeType: 'image/qoi' };
    case 'ppm':
      return { bytes: encodePPM(image, options), mimeType: 'image/x-portable-pixmap' };
    case 'pgm':
      return { bytes: encodePGM(image, options), mimeType: 'image/x-portable-graymap' };
    case 'pbm':
      return { bytes: encodePBM(image, options), mimeType: 'image/x-portable-bitmap' };
    case 'png8':
      return { bytes: await encodePNG8(image, options), mimeType: 'image/png' };
    case 'png32':
      return { bytes: await encodePNG32(image), mimeType: 'image/png' };
    case 'svg': {
      const svg = traceBitmapToSVG(image, options);
      return { bytes: new TextEncoder().encode(svg), mimeType: 'image/svg+xml' };
    }
    case 'pdf':
      return { bytes: await buildPDF([image], options), mimeType: 'application/pdf' };
    case 'gif':
      return { bytes: encodeAnimatedGIF([image], options), mimeType: 'image/gif' };
    case 'apng':
      return { bytes: await encodeAPNG([image], options), mimeType: 'image/apng' };
    case 'avif-lossless':
      return codecRegistry.encode('avif-wasm', image, { ...options, lossless: true });
    case 'avif-wasm':
    case 'webp-lossless':
    case 'mozjpeg':
    case 'jxl':
    case 'tiff':
      return codecRegistry.encode(formatId, image, options);
    default:
      throw new Error(`encodeWithCodec: unsupported format "${formatId}"`);
  }
}

/**
 * Sniff magic bytes and decode local raster formats into `{ width, height, data }`.
 * @param {Uint8Array} bytes
 * @param {string} [hintFormat]
 */
export async function decodeWithCodec(bytes, hintFormat) {
  if (hintFormat === 'dds') return (await import('./raster-wasm.js')).decodeDDS(bytes);
  if (hintFormat === 'tga') return decodeTGA(bytes);

  if (bytes.length >= 4) {
    // QOI "qoif"
    if (bytes[0] === 0x71 && bytes[1] === 0x6f && bytes[2] === 0x69 && bytes[3] === 0x66) {
      return decodeQOI(bytes);
    }
    // BMP "BM"
    if (bytes[0] === 0x42 && bytes[1] === 0x4d) {
      return decodeBMP(bytes);
    }
    // PNG
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
      return decodePNG(bytes);
    }
    // GIF
    if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
      const g = decodeAnimatedGIF(bytes);
      return { width: g.width, height: g.height, data: g.frames[0].data, frames: g.frames };
    }
    // TIFF ("II*\0" or "MM\0*")
    if (
      (bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 42 && bytes[3] === 0) ||
      (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0 && bytes[3] === 42)
    ) {
      return codecRegistry.decode('tiff', bytes);
    }
    // ICO / CUR
    if (bytes[0] === 0 && bytes[1] === 0 && (bytes[2] === 1 || bytes[2] === 2) && bytes[3] === 0) {
      const entries = bytes[2] === 1 ? decodeICO(bytes) : decodeCUR(bytes);
      // Pick largest decoded entry
      const best = entries.reduce((a, b) => (b.width * b.height > a.width * a.height ? b : a), entries[0]);
      if (!best) throw new Error('ICO/CUR sem imagens válidas.');
      if (best.isPng && best.pngBytes) {
        return decodePNG(best.pngBytes);
      }
      return best;
    }
    // PNM (P1..P6)
    if (bytes[0] === 0x50 && bytes[1] >= 0x31 && bytes[1] <= 0x36) {
      return decodePNM(bytes);
    }
  }

  if (hintFormat === 'jxl' || hintFormat === 'libheif' || hintFormat === 'mozjpeg' || hintFormat === 'tiff') {
    return codecRegistry.decode(hintFormat, bytes);
  }

  throw new Error('decodeWithCodec: unrecognized format or hintFormat required');
}
