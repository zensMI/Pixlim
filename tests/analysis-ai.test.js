import { selectTags, shiftExifDate, tagOutput } from '../src/analysis/tag-editor.js';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  rgbToHex,
  hexToRgb,
  rgbToHsl,
  checkWCAGContrast,
  extractDominantPalette,
  paletteToCSS,
  paletteToJSON,
  computeSSIM,
  computePSNR,
  computeDiffHeatmap,
  computeHistogram,
  detectClipping,
  countUniqueColors,
  computeEntropy,
  detectUpscaleAndDoubleJpeg,
  computeWebHealthScore,
  computeSha256,
  readMetadata,
  scrubMetadata,
  formatExifCaption,
  exportMetadataJSON,
  exportMetadataCSV,
  encodeBlurHash,
  decodeBlurHash,
  encodeThumbHash,
  decodeThumbHash,
  generateLQIP
} from '../src/analysis/index.js';

import {
  ModelCacheManager,
  detectAICapabilities,
  defaultAIRuntime,
  computeBlurScore,
  classifyScene,
  detectSmartCrop,
  removeBackground,
  detectQRAndBarcode,
  suggestAltTextAndFilename
} from '../src/ai/index.js';

/** Helper to create synthetic RGBA image */
function createImage(width, height, fillFn) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b, a = 255] = fillFn(x, y);
      const idx = (y * width + x) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = a;
    }
  }
  return { width, height, data };
}

/** Build a synthetic JPEG buffer with EXIF (Make, Model, Artist, Copyright, ISO, GPS), XMP, and IPTC */
function buildSyntheticRichJpeg() {
  const enc = new TextEncoder();

  // Build little-endian ('II') TIFF payload inside APP1 Exif
  const tiff = new Uint8Array(240);
  const tv = new DataView(tiff.buffer);
  tiff[0] = 0x49; // 'I'
  tiff[1] = 0x49; // 'I'
  tv.setUint16(2, 42, true);
  tv.setUint32(4, 8, true); // IFD0 at offset 8

  // IFD0: 5 entries (Make, Model, Artist, Copyright, GPSInfoIFDPointer)
  const ifd0 = 8;
  tv.setUint16(ifd0, 5, true);
  let strCursor = 140;
  const writeAsciiEntry = (entryIdx, tag, str) => {
    const bytes = enc.encode(`${str}\0`);
    const pos = ifd0 + 2 + entryIdx * 12;
    tv.setUint16(pos, tag, true);
    tv.setUint16(pos + 2, 2, true); // ASCII
    tv.setUint32(pos + 4, bytes.length, true);
    if (bytes.length <= 4) {
      tiff.set(bytes, pos + 8);
    } else {
      tv.setUint32(pos + 8, strCursor, true);
      tiff.set(bytes, strCursor);
      strCursor += bytes.length;
    }
  };

  writeAsciiEntry(0, 0x010f, 'Canon');
  writeAsciiEntry(1, 0x0110, 'EOS R5');
  writeAsciiEntry(2, 0x013b, 'Jane Doe');
  writeAsciiEntry(3, 0x8298, '2026 Jane Doe');

  // Entry 4: GPSInfoIFD pointer -> offset 80
  const gpsPtrPos = ifd0 + 2 + 4 * 12;
  tv.setUint16(gpsPtrPos, 0x8825, true);
  tv.setUint16(gpsPtrPos + 2, 4, true); // LONG
  tv.setUint32(gpsPtrPos + 4, 1, true);
  tv.setUint32(gpsPtrPos + 8, 80, true);
  tv.setUint32(ifd0 + 2 + 5 * 12, 0, true); // next IFD = 0

  // GPS IFD at offset 80: 4 entries (LatRef='S', Lat=[23,33,0], LonRef='W', Lon=[46,38,0])
  const gpsIfd = 80;
  tv.setUint16(gpsIfd, 4, true);
  // LatRef
  tv.setUint16(gpsIfd + 2, 0x0001, true);
  tv.setUint16(gpsIfd + 4, 2, true);
  tv.setUint32(gpsIfd + 6, 2, true);
  tiff.set(enc.encode('S\0'), gpsIfd + 10);
  // Lat rational[3] at strCursor
  const latOff = strCursor;
  for (const deg of [23, 33, 0]) {
    tv.setUint32(strCursor, deg, true);
    tv.setUint32(strCursor + 4, 1, true);
    strCursor += 8;
  }
  tv.setUint16(gpsIfd + 14, 0x0002, true);
  tv.setUint16(gpsIfd + 16, 5, true); // RATIONAL
  tv.setUint32(gpsIfd + 18, 3, true);
  tv.setUint32(gpsIfd + 22, latOff, true);

  // LonRef
  tv.setUint16(gpsIfd + 26, 0x0003, true);
  tv.setUint16(gpsIfd + 28, 2, true);
  tv.setUint32(gpsIfd + 30, 2, true);
  tiff.set(enc.encode('W\0'), gpsIfd + 34);
  // Lon rational[3]
  const lonOff = strCursor;
  for (const deg of [46, 38, 0]) {
    tv.setUint32(strCursor, deg, true);
    tv.setUint32(strCursor + 4, 1, true);
    strCursor += 8;
  }
  tv.setUint16(gpsIfd + 38, 0x0004, true);
  tv.setUint16(gpsIfd + 40, 5, true);
  tv.setUint32(gpsIfd + 42, 3, true);
  tv.setUint32(gpsIfd + 46, lonOff, true);

  const exifHeader = enc.encode('Exif\0\0');
  const app1ExifLen = 2 + exifHeader.length + tiff.length;
  const app1Exif = new Uint8Array(2 + app1ExifLen);
  app1Exif[0] = 0xff;
  app1Exif[1] = 0xe1;
  new DataView(app1Exif.buffer).setUint16(2, app1ExifLen, false);
  app1Exif.set(exifHeader, 4);
  app1Exif.set(tiff, 10);

  // APP1 XMP segment
  const xmpPayload = enc.encode(
    'http://ns.adobe.com/xap/1.0/\0<x:xmpmeta><xmp:CreatorTool>Lightroom</xmp:CreatorTool><GDepth:Data>1</GDepth:Data></x:xmpmeta>'
  );
  const app1Xmp = new Uint8Array(4 + xmpPayload.length);
  app1Xmp[0] = 0xff;
  app1Xmp[1] = 0xe1;
  new DataView(app1Xmp.buffer).setUint16(2, 2 + xmpPayload.length, false);
  app1Xmp.set(xmpPayload, 4);

  // APP13 IPTC segment (Photoshop 3.0\0 + 8BIM 0x0404 + dataset 2:25 Keyword 'brasil')
  const kw = enc.encode('brasil');
  const iptcRec = new Uint8Array(5 + kw.length);
  iptcRec[0] = 0x1c;
  iptcRec[1] = 0x02;
  iptcRec[2] = 25;
  iptcRec[3] = 0;
  iptcRec[4] = kw.length;
  iptcRec.set(kw, 5);

  const psPrefix = enc.encode('Photoshop 3.0\0');
  const bim = new Uint8Array(12 + iptcRec.length + (iptcRec.length % 2));
  bim.set(enc.encode('8BIM'), 0);
  bim[4] = 0x04;
  bim[5] = 0x04;
  bim[6] = 0; // empty Pascal string + 1 pad byte -> 2 bytes
  bim[7] = 0;
  new DataView(bim.buffer).setUint32(8, iptcRec.length, false);
  bim.set(iptcRec, 12);

  const app13Len = 2 + psPrefix.length + bim.length;
  const app13 = new Uint8Array(2 + app13Len);
  app13[0] = 0xff;
  app13[1] = 0xed;
  new DataView(app13.buffer).setUint16(2, app13Len, false);
  app13.set(psPrefix, 4);
  app13.set(bim, 4 + psPrefix.length);

  // Minimal SOS + image bytes + EOI
  const body = new Uint8Array([0xff, 0xda, 0x00, 0x04, 0x00, 0x00, 0x11, 0x22, 0xff, 0xd9]);
  const soi = new Uint8Array([0xff, 0xd8]);

  const total = soi.length + app1Exif.length + app1Xmp.length + app13.length + body.length;
  const jpeg = new Uint8Array(total);
  let pos = 0;
  for (const part of [soi, app1Exif, app1Xmp, app13, body]) {
    jpeg.set(part, pos);
    pos += part.length;
  }
  return jpeg;
}

/** Build a synthetic PNG with Stable Diffusion `parameters` and `Author` tEXt chunks */
function buildSyntheticAiPng() {
  const enc = new TextEncoder();
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const makeChunk = (type, data) => {
    const buf = new Uint8Array(12 + data.length);
    const dv = new DataView(buf.buffer);
    dv.setUint32(0, data.length, false);
    buf.set(enc.encode(type), 4);
    buf.set(data, 8);
    // CRC placeholder (metadata parser inspects type/length/payload)
    dv.setUint32(8 + data.length, 0, false);
    return buf;
  };
  const ihdr = makeChunk('IHDR', new Uint8Array(13));
  const sdParam = makeChunk(
    'tEXt',
    enc.encode(
      'parameters\0masterpiece landscape sunset\nNegative prompt: blurry, lowres\nSteps: 30, Sampler: Euler a, Seed: 42'
    )
  );
  const authorChunk = makeChunk('tEXt', enc.encode('Author\0Studio Pixlim'));
  const idat = makeChunk('IDAT', new Uint8Array([1, 2, 3, 4]));
  const iend = makeChunk('IEND', new Uint8Array(0));

  const total = sig.length + ihdr.length + sdParam.length + authorChunk.length + idat.length + iend.length;
  const out = new Uint8Array(total);
  let p = 0;
  for (const c of [sig, ihdr, sdParam, authorChunk, idat, iend]) {
    out.set(c, p);
    p += c.length;
  }
  return out;
}

describe('analysis: SSIM, PSNR & Diff Heatmap', () => {
  it('computes SSIM=1 and PSNR=Infinity for identical images and degrades on noise', () => {
    const imgA = createImage(32, 32, (x, y) => [x * 8, y * 8, 120, 255]);
    const imgSame = createImage(32, 32, (x, y) => [x * 8, y * 8, 120, 255]);
    const imgNoisy = createImage(32, 32, (x, y) => [
      Math.min(255, x * 8 + 15),
      Math.max(0, y * 8 - 15),
      120,
      255
    ]);
    const imgInverted = createImage(32, 32, (x, y) => [255 - x * 8, 255 - y * 8, 135, 255]);

    assert.equal(computeSSIM(imgA, imgSame).ssim, 1);
    assert.equal(computePSNR(imgA, imgSame).psnr, Infinity);

    const noisySsim = computeSSIM(imgA, imgNoisy).ssim;
    const noisyPsnr = computePSNR(imgA, imgNoisy);
    assert.ok(noisySsim > 0.7 && noisySsim < 1, `Expected 0.7 < SSIM < 1, got ${noisySsim}`);
    assert.ok(noisyPsnr.psnr > 20 && noisyPsnr.psnr < 40);

    const invSsim = computeSSIM(imgA, imgInverted).ssim;
    assert.ok(invSsim < 0.2, `Expected low SSIM for inverted image, got ${invSsim}`);
  });

  it('builds pixel diff heatmap and amplified difference blend', () => {
    const imgA = createImage(10, 10, () => [100, 100, 100, 255]);
    const imgB = createImage(10, 10, (x, y) => (x === 5 && y === 5 ? [112, 100, 100, 255] : [100, 100, 100, 255]));

    const heat = computeDiffHeatmap(imgA, imgB, { amplify: 10, colormap: 'difference' });
    assert.equal(heat.changedPixels, 1);
    assert.equal(heat.changedPercent, 1);
    assert.equal(heat.maxDiff, 4);
    const centerIdx = (5 * 10 + 5) * 4;
    assert.equal(heat.data[centerIdx], 120); // (112-100)*10
  });
});

describe('analysis: Histogram, Palette, WCAG, Clipping, Colors, Entropy & Artifacts', () => {
  it('computes RGB/Luminance histogram, clipping, unique colors, and entropy', () => {
    const bw = createImage(16, 16, (x) => (x < 8 ? [0, 0, 0, 255] : [255, 255, 255, 255]));
    const hist = computeHistogram(bw);
    assert.equal(hist.totalPixels, 256);
    assert.equal(hist.r[0], 128);
    assert.equal(hist.r[255], 128);

    const clip = detectClipping(bw, { includeMask: true });
    assert.equal(clip.highlightCount, 128);
    assert.equal(clip.shadowCount, 128);
    assert.equal(clip.highlightPercent, 50);
    assert.ok(clip.mask instanceof Uint8ClampedArray);

    const uniq = countUniqueColors(bw);
    assert.equal(uniq.uniqueColors, 2);
    assert.equal(uniq.isPaletteCandidate, true);

    const ent = computeEntropy(bw);
    assert.equal(ent.entropy, 1); // exactly 1 bit of entropy for 50/50 split!
  });

  it('extracts dominant palette and checks WCAG 2.1 contrast', () => {
    const img = createImage(20, 20, (x) => (x < 14 ? [220, 30, 40, 255] : [20, 90, 210, 255]));
    const palette = extractDominantPalette(img, 2);
    assert.equal(palette.length, 2);
    assert.equal(palette[0].hex, rgbToHex(220, 30, 40));
    assert.ok(palette[0].percentage > palette[1].percentage);
    assert.match(paletteToCSS(palette), /--color-1:/);
    assert.ok(JSON.parse(paletteToJSON(palette)).length === 2);

    assert.deepEqual(hexToRgb('#f0a'), { r: 255, g: 0, b: 170 });
    assert.equal(rgbToHsl(255, 0, 0).h, 0);

    const high = checkWCAGContrast('#000000', '#ffffff');
    assert.equal(high.ratio, 21);
    assert.equal(high.level, 'AAA');
    assert.equal(high.aaaNormal, true);

    const low = checkWCAGContrast('#777777', '#888888');
    assert.equal(low.aaNormal, false);
    assert.equal(low.level, 'Fail');
  });

  it('detects 8x8 double-JPEG blockiness and web health score', () => {
    // Image where every 8x8 block is flat internally with sharp jumps at 8px boundaries
    const blocky = createImage(32, 32, (x, y) => {
      const bx = Math.floor(x / 8);
      const by = Math.floor(y / 8);
      const v = ((bx + by) % 2) * 80 + 60;
      return [v, v, v, 255];
    });
    const res = detectUpscaleAndDoubleJpeg(blocky);
    assert.equal(res.likelyDoubleJpeg, true);
    assert.ok(res.blockinessScore > 20);

    const health = computeWebHealthScore({ bytes: 120 * 1024, width: 1200, height: 800, format: 'image/webp' });
    assert.equal(health.score, 100);
    assert.ok(health.loadTimesMs.slow3g > health.loadTimesMs.fast4g);
  });
});

describe('analysis: Metadata EXIF/IPTC/XMP/AI-prompts, Privacy Scrubber & SHA-256', () => {
  it('computes accurate SHA-256 digest', async () => {
    const abc = new TextEncoder().encode('abc');
    const hash = await computeSha256(abc);
    assert.equal(hash, 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('reads and scrubs JPEG EXIF, GPS, XMP, and IPTC in granular modes', () => {
    const jpeg = buildSyntheticRichJpeg();
    const meta = readMetadata(jpeg);

    assert.equal(meta.format, 'jpeg');
    assert.equal(meta.exif.Make, 'Canon');
    assert.equal(meta.exif.Model, 'EOS R5');
    assert.equal(meta.exif.Artist, 'Jane Doe');
    assert.ok(meta.gps && Math.abs(meta.gps.latitude - -23.55) < 0.01);
    assert.ok(meta.gps && Math.abs(meta.gps.longitude - -46.6333) < 0.01);
    assert.equal(meta.xmp?.CreatorTool, 'Lightroom');
    assert.equal(meta.xmp?.hasDepthMap, true);
    assert.deepEqual(meta.iptc.Keywords, ['brasil']);
    assert.equal(meta.privacyRisk.level, 'high');
    assert.equal(meta.privacyRisk.hasGPS, true);
    assert.match(formatExifCaption(meta), /Canon EOS R5/);
    assert.match(exportMetadataCSV(meta), /"GPS","latitude"/);
    assert.ok(exportMetadataJSON(meta).includes('EOS R5'));

    // 1. Scrub GPS-only: keeps Canon EOS R5, removes GPS
    const gpsScrubbed = scrubMetadata(jpeg, { mode: 'gps-only' });
    assert.equal(gpsScrubbed.after.gps, null);
    const rawLocation = Buffer.from([23, 0, 0, 0, 1, 0, 0, 0, 33, 0, 0, 0, 1, 0, 0, 0]);
    assert.equal(Buffer.from(jpeg).includes(rawLocation), true);
    assert.equal(Buffer.from(gpsScrubbed.buffer).includes(rawLocation), false);
    assert.equal(gpsScrubbed.after.exif.Model, 'EOS R5');

    // 2. Scrub keep-copyright: preserves Artist/Copyright, removes GPS/XMP/IPTC
    const copyScrubbed = scrubMetadata(jpeg, { mode: 'keep-copyright' });
    assert.equal(copyScrubbed.after.gps, null);
    assert.equal(copyScrubbed.after.xmp, null);
    assert.equal(copyScrubbed.after.exif.Artist, 'Jane Doe');
    assert.equal(copyScrubbed.after.exif.Copyright, '2026 Jane Doe');

    // 3. Scrub all: strips everything
    const allScrubbed = scrubMetadata(jpeg, { mode: 'all' });
    assert.equal(allScrubbed.after.gps, null);
    assert.equal(allScrubbed.after.xmp, null);
    assert.deepEqual(allScrubbed.after.iptc, {});
    assert.deepEqual(allScrubbed.after.exif, {});
  });

  it('reads and selectively scrubs Stable Diffusion AI prompts from PNG', () => {
    const png = buildSyntheticAiPng();
    const meta = readMetadata(png);
    assert.equal(meta.format, 'png');
    assert.equal(meta.aiPrompt?.generator, 'Stable Diffusion');
    assert.equal(meta.aiPrompt?.positivePrompt, 'masterpiece landscape sunset');
    assert.equal(meta.aiPrompt?.negativePrompt, 'blurry, lowres');
    assert.equal(meta.privacyRisk.hasAiPrompt, true);

    const cleanAi = scrubMetadata(png, { mode: 'ai-prompts-only' });
    assert.equal(cleanAi.after.aiPrompt, null);
    assert.equal(cleanAi.after.textChunks.Author, 'Studio Pixlim');
  });
});

describe('analysis: BlurHash, ThumbHash & LQIP Placeholders', () => {
  it('encodes and decodes BlurHash, ThumbHash, and LQIP SVG', () => {
    const img = createImage(24, 16, (x, y) => [
      Math.round((x / 23) * 255),
      Math.round((y / 15) * 200),
      140,
      255
    ]);

    const bh = encodeBlurHash(img, 4, 3);
    assert.equal(typeof bh, 'string');
    assert.equal(bh.length, 4 + 2 * 4 * 3);
    const decodedBh = decodeBlurHash(bh, 12, 8);
    assert.equal(decodedBh.width, 12);
    assert.equal(decodedBh.height, 8);
    assert.equal(decodedBh.data.length, 12 * 8 * 4);

    const th = encodeThumbHash(img);
    assert.ok(th.hash instanceof Uint8Array && th.hash.length >= 15);
    const decodedTh = decodeThumbHash(th.base64);
    assert.ok(decodedTh.width > 0 && decodedTh.height > 0);

    const lqip = generateLQIP(img, { targetSize: 10 });
    assert.equal(lqip.width, 10);
    assert.ok(lqip.svgDataUri.startsWith('data:image/svg+xml;base64,'));
  });
});

describe('ai: Scene Classifier, Blur Score, Smart-Crop, Bg Removal, QR/Barcode, Alt-Text & Model Cache', () => {
  it('classifies photo, document, logo, and UI scenes accurately', async () => {
    // 1. Logo with transparent background
    const logo = createImage(64, 64, (x, y) =>
      Math.hypot(x - 32, y - 32) < 16 ? [240, 60, 40, 255] : [0, 0, 0, 0]
    );
    assert.equal((await classifyScene(logo)).scene, 'logo');

    // 2. Document: white paper with horizontal dark text lines
    const doc = createImage(80, 100, (x, y) =>
      x > 10 && x < 70 && y % 8 === 3 ? [25, 25, 25, 255] : [250, 250, 248, 255]
    );
    assert.equal((await classifyScene(doc)).scene, 'document');

    // 3. UI screenshot: flat colored panels with crisp rectilinear edges
    const ui = createImage(80, 60, (x, y) => {
      if (y < 12) return [30, 90, 220, 255]; // top navbar
      if (x < 20) return [40, 44, 52, 255]; // sidebar
      if (x > 30 && x < 65 && y > 24 && y < 40) return [16, 185, 129, 255]; // CTA button
      return [242, 244, 248, 255];
    });
    assert.equal((await classifyScene(ui)).scene, 'ui');

    // 4. Natural continuous-tone photo
    const photo = createImage(80, 60, (x, y) => [
      Math.round(127 + 120 * Math.sin(x * 0.13 + y * 0.07)),
      Math.round(127 + 110 * Math.cos(y * 0.11 - x * 0.05)),
      Math.round(127 + 100 * Math.sin((x + y) * 0.09)),
      255
    ]);
    assert.equal((await classifyScene(photo)).scene, 'photo');
  });

  it('scores sharp vs blurry images accurately', () => {
    const sharp = createImage(48, 48, (x, y) => (((x >> 2) + (y >> 2)) % 2 === 0 ? [240, 240, 240, 255] : [20, 20, 20, 255]));
    const flatBlur = createImage(48, 48, (x) => [120 + Math.round(x * 0.2), 120, 120, 255]);

    const sharpRes = computeBlurScore(sharp);
    const blurRes = computeBlurScore(flatBlur);
    assert.ok(sharpRes.score > 70);
    assert.equal(sharpRes.isBlurry, false);
    assert.ok(blurRes.score < 10);
    assert.equal(blurRes.isBlurry, true);
  });

  it('detects face/saliency smart-crop centered on off-center subject', async () => {
    // 120x60 landscape with a skin-toned face region on the right side (x in 85..105)
    const portraitOnRight = createImage(120, 60, (x, y) => {
      if (Math.hypot(x - 95, y - 30) <= 12) {
        return [215, 160, 130, 255]; // natural skin tone in YCbCr range
      }
      return [30, 40, 50, 255];
    });

    const crop = await detectSmartCrop(portraitOnRight, 1); // 1:1 square crop (60x60)
    assert.equal(crop.width, 60);
    assert.equal(crop.height, 60);
    assert.equal(crop.faceDetected, true);
    // Subject at x=95 must be inside [crop.x, crop.x + 60]
    assert.ok(crop.x >= 50 && crop.x + crop.width >= 95, `Expected crop.x >= 50, got ${crop.x}`);
  });

  it('removes uniform border background while keeping foreground subject opaque', async () => {
    const product = createImage(40, 40, (x, y) =>
      x >= 12 && x <= 28 && y >= 12 && y <= 28 ? [220, 40, 50, 255] : [245, 245, 245, 255]
    );
    const res = await removeBackground(product);
    assert.equal(res.data[0 * 4 + 3], 0); // top-left background transparent
    const centerAlpha = res.data[(20 * 40 + 20) * 4 + 3];
    assert.equal(centerAlpha, 255); // center product opaque
  });

  it('detects synthetic QR codes (3 finder patterns) and 1D barcodes', async () => {
    // Build 60x60 image with 3 standard 7x7 QR finder patterns (module size = 2px -> 14x14px)
    const drawFinder = (x, y, ox, oy) => {
      const mx = Math.floor((x - ox) / 2);
      const my = Math.floor((y - oy) / 2);
      if (mx < 0 || mx >= 7 || my < 0 || my >= 7) return null;
      const dist = Math.max(Math.abs(mx - 3), Math.abs(my - 3));
      return dist === 2 ? 255 : 0; // ring=white(dist 2), outer(dist 3) & inner 3x3(dist<=1)=black
    };

    const qrImg = createImage(60, 60, (x, y) => {
      for (const [ox, oy] of [
        [6, 6],
        [40, 6],
        [6, 40]
      ]) {
        const v = drawFinder(x, y, ox, oy);
        if (v !== null) return [v, v, v, 255];
      }
      return [255, 255, 255, 255];
    });

    const qrRes = await detectQRAndBarcode(qrImg, { forceHeuristic: true });
    assert.equal(qrRes.detected, true);
    assert.equal(qrRes.codes[0].format, 'qr_code');

    // Build 80x40 image with a 1D barcode in rows 10..30
    const barcodeImg = createImage(80, 40, (x, y) => {
      if (y >= 10 && y <= 30 && x >= 10 && x <= 70) {
        const bar = ((x * 7 + 3) % 5) < 2 ? 0 : 255;
        return [bar, bar, bar, 255];
      }
      return [255, 255, 255, 255];
    });

    const barRes = await detectQRAndBarcode(barcodeImg, { forceHeuristic: true });
    assert.equal(barRes.detected, true);
    assert.equal(barRes.codes[0].format, 'barcode_1d');
  });

  it('suggests accessible alt-text and SEO-friendly filenames', async () => {
    const bluePhoto = createImage(100, 60, (x, y) => [
      20,
      80 + Math.round(y),
      200 + Math.round(x * 0.4),
      255
    ]);
    const suggestion = await suggestAltTextAndFilename(bluePhoto, {
      originalName: 'IMG_4920.JPG',
      keywords: ['Praia de Copacabana'],
      extension: 'webp'
    });
    assert.match(suggestion.altText, /Praia de Copacabana/);
    assert.match(suggestion.seoFilename, /^praia-de-copacabana-.*-100x60\.webp$/);
  });

  it('manages local AI model cache and pluggable WebGPU/ONNX runtime adapters', async () => {
    const caps = detectAICapabilities();
    assert.equal(typeof caps.wasm, 'boolean');
    assert.equal(typeof caps.webgpu, 'boolean');

    const cache = new ModelCacheManager({ useBrowserCache: false });
    const initialStats = await cache.getStats();
    assert.ok(initialStats.totalRegistered >= 6);
    assert.equal(initialStats.cachedCount, 0);

    const fakeWeights = new Uint8Array([0x4f, 0x4e, 0x4e, 0x58, 1, 2, 3, 4]);
    await cache.downloadAndCacheModel('blazeface-ultra', {
      url: 'https://local.test/blazeface.onnx',
      fetcher: async () => fakeWeights
    });

    assert.equal(await cache.hasModel('blazeface-ultra'), true);
    const loaded = await cache.getModel('blazeface-ultra');
    assert.equal(loaded?.byteLength, 8);

    const afterStats = await cache.getStats();
    assert.equal(afterStats.cachedCount, 1);
    assert.equal(afterStats.totalCachedBytes, 8);

    await cache.deleteModel('blazeface-ultra');
    assert.equal(await cache.hasModel('blazeface-ultra'), false);

    // Test custom ONNX/WebGPU adapter registration & automatic fallback cleanup
    defaultAIRuntime.registerAdapter(
      'scene-classify',
      async () => ({ scene: 'logo', confidence: 0.99, scores: { logo: 0.99 }, recommendedFormat: 'image/png' }),
      'onnx-webgpu'
    );
    const dummyImg = createImage(8, 8, () => [128, 128, 128, 255]);
    const customRes = await classifyScene(dummyImg);
    assert.equal(customRes.provider, 'onnx-webgpu');
    assert.equal(customRes.confidence, 0.99);

    defaultAIRuntime.unregisterAdapter('scene-classify');
    assert.equal(defaultAIRuntime.getProvider('scene-classify'), 'heuristic');
  });
});

it('locates the region with greatest mean color error and ignores identical images', () => {
  const image = { width: 48, height: 48, data: new Uint8ClampedArray(48 * 48 * 4) };
  const changed = { ...image, data: image.data.slice() };
  assert.equal(computeDiffHeatmap(image, image).peakRegion, null);
  changed.data.fill(255, 0, 4);
  for (let y = 6; y < 9; y++) {
    const start = (48 * y + 36) * 4;
    changed.data.fill(120, start, start + 12);
  }
  assert.deepEqual(computeDiffHeatmap(image, changed).peakRegion, {
    x: 12.5 / 16, y: 2.5 / 16, mean: 120
  });
});

it('reports provenance separately from generation prompts and reads ICC header spaces', () => {
  const enc = new TextEncoder();
  const icc = new Uint8Array(128);
  icc.set(enc.encode('RGB XYZ '), 16);
  icc.set(enc.encode('acsp'), 36);
  const jpeg = Uint8Array.from([
    255, 216, 255, 235, 0, 6, ...enc.encode('c2pa'),
    255, 226, 0, 144, ...enc.encode('ICC_PROFILE\0'), 1, 1, ...icc, 255, 217
  ]);
  const meta = readMetadata(jpeg);
  assert.equal(meta.hasC2PA, true);
  assert.equal(meta.privacyRisk.hasAiPrompt, false);
  assert.equal(meta.icc.colorSpace, 'RGB');
  assert.equal(meta.icc.connectionSpace, 'XYZ');
});

it('writes minimal capture tags without copying GPS, serial or stale orientation', async () => {
  const source = {
    DateTimeOriginal: '2024:03:01 00:00:00', Artist: 'Ana', Copyright: '2024',
    Model: 'R5', BodySerialNumber: 'sensitive', Orientation: 6
  };
  const tags = selectTags(source, { camera: true, credit: true, hours: -1.5, fields: { Artist: 'Bia' } });
  const output = { blob: new Blob([Uint8Array.of(255, 216, 255, 217)], { type: 'image/jpeg' }) };
  await tagOutput(output, tags);
  assert.deepEqual(readMetadata(await output.blob.arrayBuffer()).exif, {
    DateTimeOriginal: '2024:02:29 22:30:00', Artist: 'Bia', Copyright: '2024', Model: 'R5'
  });
  assert.equal(shiftExifDate('2025:02:29 00:00:00', 2), undefined);
});

it('compares WCAG thresholds before rounding the displayed contrast', () => {
  const contrast = checkWCAGContrast('#777773', '#ffffff');
  assert.equal(contrast.ratio, 4.5);
  assert.equal(contrast.aaNormal, false);
  assert.equal(contrast.aaLarge, true);
});
