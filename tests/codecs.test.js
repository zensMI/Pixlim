import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  encodeBMP,
  decodeBMP,
  encodeICO,
  encodeMultiResICO,
  decodeICO,
  encodeCUR,
  decodeCUR,
  encodeTGA,
  decodeTGA,
  encodeQOI,
  decodeQOI,
  encodePPM,
  encodePGM,
  encodePBM,
  decodePNM,
  quantizeImageData,
  encodePNG8,
  encodePNG32,
  decodePNG,
  optimizePNGChunks,
  makePngChunk,
  readPngChunks,
  traceBitmapToSVG,
  optimizeSVG,
  buildPDF,
  bytesToBase64,
  base64ToBytes,
  toDataURI,
  blobToDataURI,
  parseDataURI,
  createTar,
  parseTar,
  createTarGz,
  parseTarGz,
  encodeAnimatedGIF,
  decodeAnimatedGIF,
  encodeAPNG,
  decodeAPNG,
  parseWebPContainer,
  encodeAnimatedWebPContainer,
  extractAnimationFramesToZip,
  encodeTIFF,
  decodeTIFF,
  CodecRegistry,
  CodecUnavailableError,
  detectRuntimeCapabilities,
  hasRealTransparency,
  cleanTransparentPixels,
  recommendSmartFormat,
  enforceNeverLarger,
  simulateBandwidthSavings,
  encodeWithCodec,
  decodeWithCodec
} from '../src/codecs/index.js';

function createSampleImage(width = 5, height = 4, withAlpha = true) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      data[i] = (x * 50) & 0xff;
      data[i + 1] = (y * 70) & 0xff;
      data[i + 2] = ((x + y) * 35) & 0xff;
      data[i + 3] = withAlpha && x === 0 && y === 0 ? 0 : withAlpha && x === 1 ? 128 : 255;
    }
  }
  return { width, height, data };
}

describe('BMP codec (24-bit & 32-bit)', () => {
  it('round-trips 32-bit RGBA BMP with odd width row alignment', () => {
    const img = createSampleImage(5, 3, true);
    const bmp = encodeBMP(img, { bpp: 32 });
    assert.equal(bmp[0], 0x42);
    assert.equal(bmp[1], 0x4d);
    const dec = decodeBMP(bmp);
    assert.equal(dec.width, 5);
    assert.equal(dec.height, 3);
    assert.equal(dec.bpp, 32);
    assert.deepEqual(dec.data, img.data);
  });

  it('round-trips 24-bit RGB BMP with 4-byte row padding', () => {
    const img = createSampleImage(5, 3, false);
    const bmp = encodeBMP(img, { bpp: 24 });
    const dec = decodeBMP(bmp);
    assert.equal(dec.width, 5);
    assert.equal(dec.height, 3);
    assert.equal(dec.bpp, 24);
    assert.deepEqual(dec.data, img.data);
  });
});

describe('ICO (multi-res 16-256px) & CUR (hotspot)', () => {
  it('encodes and decodes multi-resolution ICO from 16px to 256px', () => {
    const src = createSampleImage(32, 32, true);
    const sizes = [16, 32, 48, 64, 128, 256];
    const ico = encodeMultiResICO(src, sizes);
    const entries = decodeICO(ico);
    assert.equal(entries.length, sizes.length);
    assert.deepEqual(
      entries.map((e) => e.width),
      sizes
    );
    assert.equal(entries[1].height, 32);
    assert.deepEqual(entries[1].data, src.data);
  });

  it('supports PNG payloads embedded inside ICO', async () => {
    const src = createSampleImage(16, 16, true);
    const pngBytes = await encodePNG32(src);
    const ico = encodeICO([{ width: 16, height: 16, pngBytes }]);
    const entries = decodeICO(ico);
    assert.equal(entries[0].isPng, true);
    const decodedFromRouter = await decodeWithCodec(ico);
    assert.deepEqual(decodedFromRouter.data, src.data);
  });

  it('encodes and decodes CUR preserving hotspotX and hotspotY', () => {
    const src = createSampleImage(32, 32, true);
    const cur = encodeCUR([{ ...src, hotspotX: 7, hotspotY: 19 }]);
    const entries = decodeCUR(cur);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].hotspotX, 7);
    assert.equal(entries[0].hotspotY, 19);
    assert.deepEqual(entries[0].data, src.data);
  });
});

describe('TGA codec (24/32-bit, raw & RLE)', () => {
  it('round-trips 32-bit uncompressed and RLE TGA', () => {
    const img = createSampleImage(8, 4, true);
    // Add a repeated run to exercise RLE run packets
    for (let k = 0; k < 5; k++) {
      img.data.set([200, 100, 50, 255], k * 4);
    }

    const rawTga = encodeTGA(img, { bpp: 32, rle: false });
    const rleTga = encodeTGA(img, { bpp: 32, rle: true });
    assert.ok(rleTga.length < rawTga.length);

    assert.deepEqual(decodeTGA(rawTga).data, img.data);
    assert.deepEqual(decodeTGA(rleTga).data, img.data);
  });

  it('round-trips 24-bit RLE TGA', () => {
    const img = createSampleImage(6, 4, false);
    const tga = encodeTGA(img, { bpp: 24, rle: true });
    const dec = decodeTGA(tga);
    assert.equal(dec.bpp, 24);
    assert.deepEqual(dec.data, img.data);
  });
});

describe('QOI codec', () => {
  it('losslessly encodes and decodes diverse RGBA patterns (runs, diffs, luma, index, rgba)', () => {
    const width = 16;
    const height = 8;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i++) {
      const si = i * 4;
      if (i < 20) {
        // Run
        data.set([40, 80, 120, 255], si);
      } else if (i < 40) {
        // Small diffs (-1, +1, 0)
        data.set([40 + (i % 2), 80 - (i % 2), 120, 255], si);
      } else if (i < 60) {
        // Luma range
        data.set([60, 100, 142, 255], si);
      } else {
        // Full RGBA & hash hits
        data.set([(i * 73) & 255, (i * 151) & 255, (i * 199) & 255, i % 3 === 0 ? 90 : 255], si);
      }
    }

    const qoi = encodeQOI({ width, height, data });
    assert.equal(String.fromCharCode(qoi[0], qoi[1], qoi[2], qoi[3]), 'qoif');
    const dec = decodeQOI(qoi);
    assert.equal(dec.width, width);
    assert.equal(dec.height, height);
    assert.deepEqual(dec.data, data);
  });
});

describe('Netpbm PPM / PGM / PBM codecs', () => {
  it('round-trips binary P6 and ASCII P3 PPM', () => {
    const img = createSampleImage(4, 3, false);
    const p6 = encodePPM(img, { binary: true });
    const p3 = encodePPM(img, { binary: false });
    assert.deepEqual(decodePNM(p6).data, img.data);
    assert.deepEqual(decodePNM(p3).data, img.data);
  });

  it('round-trips binary P5 and ASCII P2 PGM grayscale', () => {
    const img = createSampleImage(4, 3, false);
    const p5 = encodePGM(img, { binary: true });
    const p2 = encodePGM(img, { binary: false });
    const d5 = decodePNM(p5);
    const d2 = decodePNM(p2);
    assert.equal(d5.format, 'P5');
    assert.equal(d2.format, 'P2');
    assert.deepEqual(d5.data, d2.data);
  });

  it('round-trips binary P4 and ASCII P1 PBM 1-bit monochrome', () => {
    const width = 10; // non-multiple of 8 to verify bit padding
    const height = 2;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i++) {
      const v = i % 2 === 0 ? 0 : 255;
      data.set([v, v, v, 255], i * 4);
    }
    const p4 = encodePBM({ width, height, data }, { binary: true });
    const p1 = encodePBM({ width, height, data }, { binary: false });
    assert.deepEqual(decodePNM(p4).data, data);
    assert.deepEqual(decodePNM(p1).data, data);
  });
});

describe('PNG-8 Quantizer, Floyd-Steinberg Dithering & Chunk Optimizer', () => {
  it('quantizes gradient to <= 16 colors with Floyd-Steinberg dithering and preserves alpha=0', async () => {
    const width = 16;
    const height = 16;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        data[i] = x * 16;
        data[i + 1] = y * 16;
        data[i + 2] = 128;
        data[i + 3] = x === 0 && y === 0 ? 0 : 255;
      }
    }

    const qNoDither = quantizeImageData({ width, height, data }, { maxColors: 16, dither: false });
    const qDither = quantizeImageData({ width, height, data }, { maxColors: 16, dither: true });
    assert.ok(qDither.palette.length <= 16);
    assert.equal(qDither.data[3], 0); // transparent pixel preserved
    assert.notDeepEqual(qDither.indices, qNoDither.indices);

    const png8 = await encodePNG8({ width, height, data }, { maxColors: 16, dither: true });
    const decoded = await decodePNG(png8);
    assert.equal(decoded.colorType, 3);
    assert.equal(decoded.width, width);
    assert.equal(decoded.height, height);
    assert.equal(decoded.data[3], 0);
  });

  it('strips non-essential tEXt/pHYs chunks via optimizePNGChunks', async () => {
    const img = createSampleImage(4, 4, true);
    const rawPng = await encodePNG32(img);
    const chunks = readPngChunks(rawPng);
    // Inject a tEXt chunk before IEND
    const textChunk = makePngChunk('tEXt', new TextEncoder().encode('Comment\0Pixlim Metadata'));
    const bloated = new Uint8Array(rawPng.length + textChunk.length);
    const iendLen = 12;
    bloated.set(rawPng.subarray(0, rawPng.length - iendLen), 0);
    bloated.set(textChunk, rawPng.length - iendLen);
    bloated.set(rawPng.subarray(rawPng.length - iendLen), rawPng.length - iendLen + textChunk.length);

    assert.equal(readPngChunks(bloated).length, chunks.length + 1);
    const stripped = optimizePNGChunks(bloated);
    assert.equal(stripped.length, rawPng.length);
    assert.deepEqual((await decodePNG(stripped)).data, img.data);
  });
});

describe('SVG Bitmap Tracer & Optimizer', () => {
  it('traces color and B&W bitmaps into merged SVG paths', () => {
    const img = createSampleImage(6, 6, true);
    const svgColor = traceBitmapToSVG(img, { mode: 'color', maxColors: 4 });
    assert.match(svgColor, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    assert.match(svgColor, /<path fill="#[0-9a-f]{6}"/);

    const svgBw = traceBitmapToSVG(img, { mode: 'bw', threshold: 128 });
    assert.match(svgBw, /viewBox="0 0 6 6"/);
  });

  it('optimizes SVG by stripping comments/metadata/unused IDs and rounding decimals', () => {
    const messy = `<?xml version="1.0"?>
      <!-- editor comment -->
      <svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://inkscape.org">
        <metadata><rdf>secret</rdf></metadata>
        <defs><linearGradient id="usedGrad"/></defs>
        <path id="unused1" fill="url(#usedGrad)" d="M 10.12345 20.98765 L 30.5555 40.0001" />
      </svg>`;
    const clean = optimizeSVG(messy, { precision: 2 });
    assert.ok(!clean.includes('comment'));
    assert.ok(!clean.includes('<metadata>'));
    assert.ok(!clean.includes('unused1'));
    assert.ok(clean.includes('id="usedGrad"'));
    assert.ok(clean.includes('10.12 20.99'));
  });
});

describe('PDF Single & Multi-image Builder', () => {
  it('builds a valid multi-page PDF 1.4 from RGBA ImageData and direct JPEG bytes', async () => {
    const img1 = createSampleImage(10, 8, true); // includes alpha -> /SMask
    // Minimal synthetic JPEG header with SOF0 (width=32, height=24, 3 components) + EOI
    const fakeJpeg = new Uint8Array([
      0xff, 0xd8,
      0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x18, 0x00, 0x20, 0x03,
      0x01, 0x11, 0x00, 0x02, 0x11, 0x00, 0x03, 0x11, 0x00,
      0xff, 0xd9
    ]);

    const pdfBytes = await buildPDF(
      [img1, { jpegBytes: fakeJpeg }],
      { pageSize: 'A4', margin: 24, title: 'Album Teste' }
    );

    const text = new TextDecoder('latin1').decode(pdfBytes);
    assert.ok(text.startsWith('%PDF-1.4\n'));
    assert.match(text, /\/Count 2/);
    assert.match(text, /\/Filter \/FlateDecode/);
    assert.match(text, /\/SMask \d+ 0 R/);
    assert.match(text, /\/Filter \/DCTDecode/);
    assert.ok(text.trimEnd().endsWith('%%EOF'));
  });
});

describe('Base64 & Data URI', () => {
  it('encodes and decodes large binary buffers and Data URIs accurately', async () => {
    const payload = new Uint8Array(10000);
    for (let i = 0; i < payload.length; i++) payload[i] = (i * 31) & 0xff;

    const b64 = bytesToBase64(payload);
    assert.deepEqual(base64ToBytes(b64), payload);

    const uri = await blobToDataURI(new Blob([payload], { type: 'image/webp' }));
    assert.ok(uri.startsWith('data:image/webp;base64,'));
    const parsed = parseDataURI(uri);
    assert.equal(parsed.mimeType, 'image/webp');
    assert.equal(parsed.isBase64, true);
    assert.deepEqual(parsed.bytes, payload);

    const directUri = toDataURI(new Uint8Array([1, 2, 3]), 'image/qoi');
    assert.deepEqual(parseDataURI(directUri).bytes, new Uint8Array([1, 2, 3]));
  });
});

describe('TAR & TAR.GZ packager', () => {
  it('creates and extracts TAR and GZIP-compressed TAR.GZ with deduplicated names', async () => {
    const f1 = new TextEncoder().encode('hello pixlim tar');
    const f2 = new Uint8Array([10, 20, 30, 40, 50]);

    const tar = createTar([
      { name: 'img.webp', data: f1 },
      { name: 'img.webp', data: f2 }
    ]);
    assert.equal(tar.length % 512, 0);
    const parsedTar = parseTar(tar);
    assert.equal(parsedTar.length, 2);
    assert.equal(parsedTar[0].name, 'img.webp');
    assert.equal(parsedTar[1].name, 'img-2.webp');
    assert.deepEqual(parsedTar[0].data, f1);
    assert.deepEqual(parsedTar[1].data, f2);

    const tgz = await createTarGz([
      { name: 'nested/folder/a.txt', data: f1 },
      { name: 'b.bin', data: new Blob([f2]) }
    ]);
    // GZIP magic bytes 0x1f 0x8b
    assert.equal(tgz[0], 0x1f);
    assert.equal(tgz[1], 0x8b);

    const extracted = await parseTarGz(tgz);
    assert.equal(extracted.length, 2);
    assert.equal(extracted[0].name, 'nested/folder/a.txt');
    assert.deepEqual(extracted[0].data, f1);
    assert.deepEqual(extracted[1].data, f2);
  });
});

describe('Animation codecs (GIF89a, APNG, Animated WebP & Frame ZIP extractor)', () => {
  it('encodes and decodes multi-frame animated GIF89a with LZW and timing', async () => {
    const f1 = createSampleImage(8, 8, false);
    const f2 = createSampleImage(8, 8, false);
    f2.data.fill(200);
    for (let i = 3; i < f2.data.length; i += 4) f2.data[i] = 255;

    const gif = encodeAnimatedGIF(
      [
        { ...f1, delayMs: 80 },
        { ...f2, delayMs: 150 }
      ],
      { loop: 3 }
    );
    const dec = decodeAnimatedGIF(gif);
    assert.equal(dec.width, 8);
    assert.equal(dec.height, 8);
    assert.equal(dec.loop, 3);
    assert.equal(dec.frames.length, 2);
    assert.equal(dec.frames[0].delayMs, 80);
    assert.equal(dec.frames[1].delayMs, 150);
    assert.equal(dec.frames[1].data[0], 200);

    const zipRes = await extractAnimationFramesToZip(gif);
    assert.equal(zipRes.format, 'gif');
    assert.equal(zipRes.frameCount, 2);
    assert.ok(zipRes.zipBlob.size > 50);
  });

  it('encodes and decodes multi-frame lossless APNG', async () => {
    const f1 = createSampleImage(6, 6, true);
    const f2 = createSampleImage(6, 6, false);
    const apng = await encodeAPNG(
      [
        { ...f1, delayMs: 120 },
        { ...f2, delayMs: 240 }
      ],
      { plays: 2 }
    );

    const dec = await decodeAPNG(apng);
    assert.equal(dec.isAnimated, true);
    assert.equal(dec.plays, 2);
    assert.equal(dec.frames.length, 2);
    assert.equal(dec.frames[0].delayMs, 120);
    assert.equal(dec.frames[1].delayMs, 240);
    assert.deepEqual(dec.frames[0].data, f1.data);
    assert.deepEqual(dec.frames[1].data, f2.data);

    const zipRes = await extractAnimationFramesToZip(apng);
    assert.equal(zipRes.format, 'apng');
    assert.equal(zipRes.frameCount, 2);
  });

  it('muxes and demuxes Animated WebP RIFF container (VP8X + ANIM + ANMF)', async () => {
    // Construct two minimal valid VP8L RIFF/WEBP frames (4x4 with alpha bit set)
    const makeFakeVp8lWebp = (seedByte) => {
      // VP8L signature 0x2f, width=4 (w-1=3), height=4 (h-1=3), alpha=1 -> b1=3, b2=0xc0, b3=0, b4=0x10
      const vp8lPayload = new Uint8Array([0x2f, 0x03, 0xc0, 0x00, 0x10, seedByte]);
      const riff = new Uint8Array(12 + 8 + vp8lPayload.length);
      const te = new TextEncoder();
      riff.set(te.encode('RIFF'), 0);
      new DataView(riff.buffer).setUint32(4, 4 + 8 + vp8lPayload.length, true);
      riff.set(te.encode('WEBP'), 8);
      riff.set(te.encode('VP8L'), 12);
      new DataView(riff.buffer).setUint32(16, vp8lPayload.length, true);
      riff.set(vp8lPayload, 20);
      return riff;
    };

    const animWebp = encodeAnimatedWebPContainer(
      [
        { webpBytes: makeFakeVp8lWebp(0xaa), delayMs: 90 },
        { webpBytes: makeFakeVp8lWebp(0xbb), delayMs: 180 }
      ],
      { loopCount: 5 }
    );

    const parsed = parseWebPContainer(animWebp);
    assert.equal(parsed.isAnimated, true);
    assert.equal(parsed.hasAlpha, true);
    assert.equal(parsed.width, 4);
    assert.equal(parsed.height, 4);
    assert.equal(parsed.loopCount, 5);
    assert.equal(parsed.frames.length, 2);
    assert.equal(parsed.frames[0].delayMs, 90);
    assert.equal(parsed.frames[1].delayMs, 180);

    const zipRes = await extractAnimationFramesToZip(animWebp);
    assert.equal(zipRes.format, 'webp');
    assert.equal(zipRes.frameCount, 2);
  });
});

describe('TIFF codec & Lazy WASM Adapter Registry', () => {
  it('round-trips TIFF via pure-JS fallback (both deflate and uncompressed)', async () => {
    const img = createSampleImage(7, 5, true);
    const tiffDeflate = await encodeTIFF(img, { compression: 'deflate' });
    const tiffRaw = await encodeTIFF(img, { compression: 'none' });
    assert.deepEqual((await decodeTIFF(tiffDeflate)).data, img.data);
    assert.deepEqual((await decodeTIFF(tiffRaw)).data, img.data);

    // Via CodecRegistry default fallback
    const reg = new CodecRegistry();
    const res = await reg.encode('tiff', img);
    assert.equal(res.fallbackUsed, true);
    assert.equal(res.mimeType, 'image/tiff');
    assert.ok(res.telemetry.encodeMs > 0);
    const dec = await reg.decode('tiff', res.bytes);
    assert.equal(dec.fallbackUsed, true);
    assert.deepEqual(dec.data, img.data);
  });

  it('lazily loads custom WASM adapters (MozJPEG, JXL, libheif) and handles fallbacks & AbortSignal', async () => {
    const reg = new CodecRegistry();
    const img = createSampleImage(4, 4, false);

    // Without WASM loaded in Node (no OffscreenCanvas), JXL and libheif throw CodecUnavailableError cleanly
    await assert.rejects(() => reg.encode('jxl', img), CodecUnavailableError);
    await assert.rejects(() => reg.decode('libheif', new Uint8Array([0, 1, 2])), CodecUnavailableError);

    // Register a mock lazy JXL WASM loader and verify it only loads once on demand
    let loadCalls = 0;
    reg.configure('jxl', {
      loader: async ({ multiThread, threads }) => {
        loadCalls++;
        assert.equal(typeof multiThread, 'boolean');
        assert.ok(threads >= 1);
        return {
          encode: async (input, opts) =>
            new Uint8Array([0xff, 0x0a, input.width, input.height, opts.quality ?? 80]),
          decode: async (bytes) => ({
            width: bytes[2],
            height: bytes[3],
            data: new Uint8ClampedArray(bytes[2] * bytes[3] * 4).fill(255)
          })
        };
      }
    });

    assert.equal(loadCalls, 0);
    const enc1 = await reg.encode('jxl', img, { quality: 90 });
    const enc2 = await reg.encode('jxl', img, { quality: 75 });
    assert.equal(loadCalls, 1); // cached instance reused
    assert.equal(enc1.fallbackUsed, false);
    assert.equal(enc1.mimeType, 'image/jxl');
    assert.equal(enc2.bytes[4], 75);

    const decJxl = await reg.decode('jxl', enc1.bytes);
    assert.equal(decJxl.width, 4);
    assert.equal(decJxl.fallbackUsed, false);

    // Verify AbortController support
    const ac = new AbortController();
    ac.abort();
    await assert.rejects(() => reg.encode('jxl', img, { signal: ac.signal }), /Abort/);

    // Verify MozJPEG fallback when OffscreenCanvas is available
    const prevOffscreen = globalThis.OffscreenCanvas;
    const prevImageData = globalThis.ImageData;
    try {
      globalThis.ImageData = class {
        constructor(d, w, h) {
          this.data = d;
          this.width = w;
          this.height = h;
        }
      };
      globalThis.OffscreenCanvas = class {
        getContext() {
          return { putImageData() {} };
        }
        async convertToBlob({ type }) {
          return new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type });
        }
      };
      const mozFallback = await reg.encode('mozjpeg', img, { quality: 85 });
      assert.equal(mozFallback.fallbackUsed, true);
      assert.equal(mozFallback.mimeType, 'image/jpeg');
    } finally {
      globalThis.OffscreenCanvas = prevOffscreen;
      globalThis.ImageData = prevImageData;
    }
  });

  it('supports Smart Compression helpers and unified encodeWithCodec/decodeWithCodec router', async () => {
    const caps = detectRuntimeCapabilities();
    assert.equal(caps.compressionStream, true);

    const opaque = createSampleImage(8, 8, false);
    const trans = createSampleImage(8, 8, true);
    trans.data[0] = 123; // garbage RGB on alpha=0 pixel
    trans.data[3] = 0;

    assert.equal(hasRealTransparency(opaque), false);
    assert.equal(hasRealTransparency(trans), true);

    const cleaned = cleanTransparentPixels(trans);
    assert.equal(cleaned.data[0], 0);
    assert.equal(cleaned.data[3], 0);

    const rec = recommendSmartFormat(opaque, { avif: true, webp: true });
    assert.equal(rec.mimeType, 'image/avif');

    const guard = enforceNeverLarger(
      { bytes: new Uint8Array(100), mimeType: 'image/webp' },
      { bytes: new Uint8Array(140), mimeType: 'image/webp' }
    );
    assert.equal(guard.keptOriginal, true);
    assert.equal(guard.bytes.length, 100);

    const sim = simulateBandwidthSavings(250 * 1024, 10000);
    assert.ok(sim.savedGB > 2.3);

    // Format router round-trip
    const qoiOut = await encodeWithCodec('qoi', opaque);
    const qoiBack = await decodeWithCodec(qoiOut.bytes);
    assert.deepEqual(qoiBack.data, opaque.data);
  });
});

describe('animation playback regressions', () => {
  it('clears opaque GIF frames before rendering transparent frames and plays once without a loop extension', () => {
    const opaque = createSampleImage(3, 2, false);
    const transparent = createSampleImage(3, 2);
    const animation = encodeAnimatedGIF([opaque, transparent], { loop: null });
    const decoded = decodeAnimatedGIF(animation);

    assert.equal(decoded.loop, null);
    assert.equal(decoded.frames.length, 2);
    assert.equal(decoded.frames[0].data[3], 255);
    assert.equal(decoded.frames[1].data[3], 0);
    assert.throws(() => decodeAnimatedGIF(animation, { maxFrames: 1 }), /limite/);
  });
});

describe('browser codec routing', () => {
  it('encodes CUR when pixel fields are inherited getters, as on ImageData', async () => {
    class ImageDataLike {
      get width() { return 2; }
      get height() { return 1; }
      get data() { return Uint8ClampedArray.of(255, 0, 0, 255, 0, 0, 255, 255); }
    }

    const { bytes } = await encodeWithCodec('cur', new ImageDataLike());
    const decoded = await decodeWithCodec(bytes, 'cur');
    assert.equal(decoded.width, 2);
    assert.deepEqual(decoded.data, new ImageDataLike().data);
  });

  it('uses the TGA hint when the header also matches ICO/CUR magic', async () => {
    const source = createSampleImage(3, 2);
    const encoded = await encodeWithCodec('tga', source);
    const decoded = await decodeWithCodec(encoded.bytes, 'tga');
    assert.deepEqual(decoded.data, source.data);
  });

  it('rejects out-of-range raster dimensions before allocating a pixel buffer', () => {
    const source = createSampleImage(3, 2);
    const bytes = encodeQOI(source);
    new DataView(bytes.buffer).setUint32(4, 0x10000000);
    assert.throws(() => decodeQOI(bytes), /Dimensões da imagem inválidas/);
  });
});
