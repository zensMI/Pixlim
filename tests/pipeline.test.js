import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  // Core helpers
  createImageData,
  cloneImageData,
  parseColor,
  luminance,

  // Pipeline engine
  ImagePipeline,
  createPipeline,
  runPipeline,
  compose,
  registerOperation,
  getOperationNames,

  // Geometry
  resize,
  crop,
  cropToAspectRatio,
  rotate90,
  rotate,
  flip,
  skew,
  perspectiveTransform,
  lensDistortion,
  autoTrim,
  splitImage,
  stitchImages,
  addPadding,
  borderRadius,
  polaroidFrame,
  dropShadow,

  // Color & Light
  brightness,
  contrast,
  saturation,
  vibrance,
  temperature,
  tint,
  exposure,
  highlightsShadows,
  gamma,
  curves,
  levels,
  autoLevels,
  autoWhiteBalance,
  hsl,
  channelMixer,
  grayscale,
  invert,
  posterize,
  threshold,
  sepia,
  duotone,
  dehaze,
  parseCubeLut,
  applyCubeLut,

  // Filters & Restoration
  gaussianBlur,
  motionBlur,
  radialBlur,
  pixelate,
  censorRegion,
  vignette,
  filmGrain,
  chromaticAberration,
  halftone,
  dither,
  sobel,
  emboss,
  bloom,
  crtScanlines,
  colorBlindness,
  filterPreset,
  unsharpMask,
  highPass,
  denoise,
  deblock,
  restoreScannedDoc,
  deband,

  // Transparency
  chromaKey,
  magicWand,
  removeWhiteBackground,
  replaceTransparency,
  invertAlpha,
  erodeAlpha,
  dilateAlpha,
  featherAlpha,
  strokeOutline,
  cleanTransparentPixels,
  exportAlphaMask,
  applyAlphaMask,
  premultiplyAlpha,
  blendImages,

  // Watermarks
  watermarkText,
  watermarkLogo,
  watermarkTiled,
  generateQrMatrix,
  watermarkQr,
  watermarkExifStamp,
  protectionBanner,
  embedLsbWatermark,
  extractLsbWatermark
} from '../src/pipeline/index.js';

function makeSolidImage(w, h, rgba = [100, 150, 200, 255]) {
  const img = createImageData(w, h);
  for (let i = 0; i < img.data.length; i += 4) {
    img.data[i] = rgba[0];
    img.data[i + 1] = rgba[1];
    img.data[i + 2] = rgba[2];
    img.data[i + 3] = rgba[3];
  }
  return img;
}

function makeGradientImage(w, h) {
  const img = createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      img.data[idx] = Math.round((x / Math.max(1, w - 1)) * 255);
      img.data[idx + 1] = Math.round((y / Math.max(1, h - 1)) * 255);
      img.data[idx + 2] = 128;
      img.data[idx + 3] = 255;
    }
  }
  return img;
}

function getPixel(img, x, y) {
  const idx = (y * img.width + x) * 4;
  return [img.data[idx], img.data[idx + 1], img.data[idx + 2], img.data[idx + 3]];
}

function setPixel(img, x, y, rgba) {
  const idx = (y * img.width + x) * 4;
  img.data[idx] = rgba[0];
  img.data[idx + 1] = rgba[1];
  img.data[idx + 2] = rgba[2];
  img.data[idx + 3] = rgba[3];
}

describe('pipeline engine (declarative, composable, undo/redo, JSON)', () => {
  it('composes declarative steps, supports disabled steps, and serializes to/from JSON', () => {
    const src = makeSolidImage(20, 10, [100, 100, 100, 255]);
    const pipe = createPipeline()
      .step('brightness', { amount: 20 })
      .step('invert', { enabled: false })
      .step('crop', { x: 2, y: 1, width: 10, height: 6 });

    const out = pipe.run(src);
    assert.equal(out.width, 10);
    assert.equal(out.height, 6);
    assert.ok(getPixel(out, 0, 0)[0] > 100);

    const json = JSON.stringify(pipe.toJSON());
    const restored = ImagePipeline.fromJSON(json);
    const out2 = restored.run(src);
    assert.deepEqual(out2.data, out.data);
  });

  it('supports undo/redo, pipe composition, functional compose, and custom operation registration', () => {
    registerOperation('redZero', (img) => {
      const c = cloneImageData(img);
      for (let i = 0; i < c.data.length; i += 4) c.data[i] = 0;
      return c;
    });
    assert.ok(getOperationNames().includes('redZero'));

    const p1 = createPipeline().step('redZero');
    p1.step('invert');
    assert.equal(p1.steps.length, 2);
    assert.equal(p1.undo(), true);
    assert.equal(p1.steps.length, 1);
    assert.equal(p1.redo(), true);
    assert.equal(p1.steps.length, 2);
    p1.undo();

    const p2 = p1.pipe([{ op: 'brightness', amount: 10 }]);
    const src = makeSolidImage(4, 4, [120, 80, 60, 255]);
    const res = p2.run(src);
    assert.equal(getPixel(res, 0, 0)[0], 26); // 0 + 0.1*255 = 25.5 -> 26

    const fn = compose({ op: 'grayscale' }, (im) => rotate90(im, 1));
    const composedOut = fn(makeSolidImage(6, 4, [200, 50, 50, 255]));
    assert.equal(composedOut.width, 4);
    assert.equal(composedOut.height, 6);
  });

  it('accepts Canvas-like objects with getContext("2d")', () => {
    const backing = makeSolidImage(8, 8, [50, 100, 150, 255]);
    const mockCanvas = {
      width: 8,
      height: 8,
      getContext: (type) => (type === '2d' ? { getImageData: () => backing } : null)
    };
    const out = runPipeline(mockCanvas, [{ op: 'invert' }]);
    assert.deepEqual(getPixel(out, 0, 0), [205, 155, 105, 255]);
  });
});

describe('geometry operations (Módulos 3 & 4)', () => {
  it('resizes with contain, cover, stretch, pad, longEdge, megapixels, powerOf2, and interpolations', () => {
    const src = makeGradientImage(40, 20);

    const contained = resize(src, { width: 20, height: 20, mode: 'contain' });
    assert.equal(contained.width, 20);
    assert.equal(contained.height, 10);

    const covered = resize(src, { width: 20, height: 20, mode: 'cover', interpolation: 'bicubic' });
    assert.equal(covered.width, 20);
    assert.equal(covered.height, 20);

    const padded = resize(src, { width: 20, height: 20, mode: 'pad', padColor: '#ff0000' });
    assert.equal(padded.width, 20);
    assert.equal(padded.height, 20);
    assert.deepEqual(getPixel(padded, 0, 0), [255, 0, 0, 255]);

    const lanczos = resize(src, { longEdge: 16, interpolation: 'lanczos3' });
    assert.equal(lanczos.width, 16);
    assert.equal(lanczos.height, 8);

    const pow2 = resize(src, { width: 30, height: 15, powerOf2: true, interpolation: 'nearest' });
    assert.equal(pow2.width, 32);
    assert.equal(pow2.height, 16);
  });

  it('crops rectangular, circular, inverted, and standard aspect ratios', () => {
    const src = makeSolidImage(40, 20, [10, 200, 30, 255]);
    const circ = crop(src, { x: 0, y: 0, width: 20, height: 20, shape: 'circle' });
    assert.equal(getPixel(circ, 0, 0)[3], 0); // Outside circle corner is transparent
    assert.equal(getPixel(circ, 10, 10)[3], 255); // Center is opaque

    const inv = crop(src, { x: 5, y: 5, width: 10, height: 10, invert: true });
    assert.equal(getPixel(inv, 7, 7)[3], 0);
    assert.equal(getPixel(inv, 0, 0)[3], 255);

    const sq = cropToAspectRatio(src, '1:1');
    assert.equal(sq.width, 20);
    assert.equal(sq.height, 20);

    const widescreenPad = cropToAspectRatio(makeSolidImage(20, 20, [255, 255, 255, 255]), '16:9', {
      mode: 'pad',
      padColor: '#000000'
    });
    assert.equal(widescreenPad.width, 36);
    assert.equal(widescreenPad.height, 20);
  });

  it('rotates (90° & free angle with autoCrop), flips, skews, and applies 4-point perspective & lens distortion', () => {
    const src = createImageData(10, 6);
    setPixel(src, 0, 0, [255, 0, 0, 255]);

    const r90 = rotate90(src, 1);
    assert.equal(r90.width, 6);
    assert.equal(r90.height, 10);
    assert.deepEqual(getPixel(r90, 5, 0), [255, 0, 0, 255]);

    const flipped = flip(src, { horizontal: true, vertical: true });
    assert.deepEqual(getPixel(flipped, 9, 5), [255, 0, 0, 255]);

    const freeRot = rotate(makeSolidImage(30, 20, [200, 100, 50, 255]), 15, { autoCrop: true });
    assert.ok(freeRot.width > 0 && freeRot.width < 30);
    assert.equal(getPixel(freeRot, 0, 0)[3], 255); // No empty corners when autoCropped

    const skewed = skew(makeSolidImage(12, 12, [80, 90, 100, 255]), { skewX: 15 });
    assert.ok(skewed.width > 12);

    // Identity 4-point perspective preserves pixel layout
    const grad = makeGradientImage(16, 16);
    const warped = perspectiveTransform(
      grad,
      [[0, 0], [15, 0], [15, 15], [0, 15]],
      { width: 16, height: 16 }
    );
    assert.deepEqual(getPixel(warped, 0, 0), getPixel(grad, 0, 0));
    assert.deepEqual(getPixel(warped, 15, 15), getPixel(grad, 15, 15));

    const lens = lensDistortion(grad, { k1: -0.1 });
    assert.equal(lens.width, 16);
  });

  it('auto-trims borders, splits & stitches grids, and adds padding, border-radius, polaroid, & drop shadow', () => {
    const inner = makeSolidImage(6, 4, [255, 0, 0, 255]);
    const padded = addPadding(inner, { padding: 3, color: '#ffffff' });
    assert.equal(padded.width, 12);
    assert.equal(padded.height, 10);

    const trimmed = autoTrim(padded, { mode: 'color', tolerance: 5 });
    assert.equal(trimmed.width, 6);
    assert.equal(trimmed.height, 4);

    const tiles = splitImage(makeGradientImage(12, 8), { cols: 3, rows: 2 });
    assert.equal(tiles.length, 6);
    assert.equal(tiles[0].width, 4);
    assert.equal(tiles[0].height, 4);

    const stitched = stitchImages([tiles[0], tiles[1], tiles[2]], { direction: 'horizontal', gap: 2 });
    assert.equal(stitched.width, 4 * 3 + 2 * 2);
    assert.equal(stitched.height, 4);

    const rounded = borderRadius(makeSolidImage(20, 20, [0, 128, 255, 255]), { radius: 6 });
    assert.equal(getPixel(rounded, 0, 0)[3], 0);
    assert.equal(getPixel(rounded, 10, 10)[3], 255);

    const polaroid = polaroidFrame(inner, { border: 4, bottomBorder: 12, caption: 'Summer' });
    assert.equal(polaroid.width, 14);
    assert.equal(polaroid.height, 20);

    const shadowed = dropShadow(inner, { offsetX: 2, offsetY: 2, blur: 2 });
    assert.ok(shadowed.width > inner.width && shadowed.height > inner.height);
  });
});

describe('color & light adjustments + .cube 3D LUT (Módulo 5)', () => {
  it('applies brightness, contrast, saturation, vibrance, temperature, tint, exposure, highlights/shadows, gamma', () => {
    const base = makeSolidImage(4, 4, [100, 120, 140, 255]);

    assert.ok(getPixel(brightness(base, 25), 0, 0)[0] > 100);
    assert.ok(getPixel(contrast(base, 40), 0, 0)[2] > 140);
    assert.equal(getPixel(saturation(base, -100), 0, 0)[0], getPixel(saturation(base, -100), 0, 0)[1]);
    assert.ok(getPixel(vibrance(base, 50), 0, 0)[2] > 140);
    assert.ok(getPixel(temperature(base, 30), 0, 0)[0] > 100);
    assert.ok(getPixel(temperature(base, 3200), 0, 0)[0] !== 100);
    assert.ok(getPixel(tint(base, 25), 0, 0)[1] < 120);
    assert.equal(getPixel(exposure(base, 1), 0, 0)[0], 200);

    const hs = highlightsShadows(makeGradientImage(10, 10), { shadows: 40, highlights: -30 });
    assert.ok(getPixel(hs, 1, 1)[0] > getPixel(makeGradientImage(10, 10), 1, 1)[0]);
    assert.ok(getPixel(gamma(base, 2.0), 0, 0)[0] > 100);
  });

  it('applies curves, levels, autoLevels, autoWhiteBalance, HSL selective bands, grayscale, duotone', () => {
    const grad = makeGradientImage(16, 16);

    const curved = curves(grad, {
      master: [[0, 20], [128, 180], [255, 250]],
      r: [[0, 0], [255, 200]]
    });
    assert.equal(getPixel(curved, 0, 0)[1], 20);
    assert.equal(getPixel(curved, 15, 0)[0], 196);

    const lv = levels(makeSolidImage(2, 2, [50, 128, 200, 255]), { inBlack: 50, inWhite: 200 });
    assert.equal(getPixel(lv, 0, 0)[0], 0);
    assert.equal(getPixel(lv, 0, 0)[2], 255);

    const lowContrast = makeSolidImage(4, 4, [90, 90, 90, 255]);
    setPixel(lowContrast, 0, 0, [60, 60, 60, 255]);
    setPixel(lowContrast, 3, 3, [180, 180, 180, 255]);
    const stretched = autoLevels(lowContrast, { clipPercent: 0 });
    assert.equal(getPixel(stretched, 0, 0)[0], 0);
    assert.equal(getPixel(stretched, 3, 3)[0], 255);

    const cast = makeSolidImage(4, 4, [200, 100, 100, 255]);
    const awb = autoWhiteBalance(cast);
    assert.equal(getPixel(awb, 0, 0)[0], getPixel(awb, 0, 0)[1]);

    const redImg = makeSolidImage(2, 2, [240, 20, 20, 255]);
    const shifted = hsl(redImg, { bands: { red: { hue: 120 } } });
    assert.ok(getPixel(shifted, 0, 0)[1] > getPixel(shifted, 0, 0)[0]); // Shifted red toward green

    const gray = grayscale(redImg);
    assert.equal(getPixel(gray, 0, 0)[0], getPixel(gray, 0, 0)[2]);

    const duo = duotone(makeGradientImage(4, 1), { shadowColor: '#000000', highlightColor: '#00ff00' });
    assert.ok(getPixel(duo, 3, 0)[1] > getPixel(duo, 0, 0)[1]);

    assert.equal(getPixel(invert(makeSolidImage(1, 1, [10, 20, 30, 255])), 0, 0)[0], 245);
    assert.equal(getPixel(threshold(makeSolidImage(1, 1, [200, 200, 200, 255]), 128), 0, 0)[0], 255);
    assert.ok(posterize(grad, 3));
    assert.ok(sepia(grad, 0.8));
    assert.ok(dehaze(grad, 30));
    assert.ok(channelMixer(grad));
  });

  it('parses and applies a 3D .cube LUT with trilinear interpolation', () => {
    // 2x2x2 .cube LUT that swaps Red and Blue channels
    const cubeText = `
      # Sample 3D LUT
      TITLE "Swap RB"
      LUT_3D_SIZE 2
      DOMAIN_MIN 0.0 0.0 0.0
      DOMAIN_MAX 1.0 1.0 1.0
      0.0 0.0 0.0
      0.0 0.0 1.0
      0.0 1.0 0.0
      0.0 1.0 1.0
      1.0 0.0 0.0
      1.0 0.0 1.0
      1.0 1.0 0.0
      1.0 1.0 1.0
    `;
    const lut = parseCubeLut(cubeText);
    assert.equal(lut.title, 'Swap RB');
    assert.equal(lut.size, 2);

    const src = makeSolidImage(2, 2, [220, 128, 40, 255]);
    const graded = applyCubeLut(src, lut, { intensity: 1.0 });
    assert.deepEqual(getPixel(graded, 0, 0), [40, 128, 220, 255]);
  });
});

describe('filters & restoration (Módulos 6 & 7)', () => {
  it('applies gaussian, motion, radial/tilt-shift blur, pixelate, censor, vignette, grain, halftone, dither, sobel', () => {
    const img = makeGradientImage(20, 20);
    setPixel(img, 10, 10, [255, 255, 255, 255]);

    const gb = gaussianBlur(img, { radius: 2 });
    assert.ok(getPixel(gb, 10, 10)[0] < 255); // Impulse smoothed

    const mb = motionBlur(img, { distance: 5, angle: 0 });
    assert.equal(mb.width, 20);

    const rb = radialBlur(img, { amount: 10, mode: 'zoom' });
    const ts = radialBlur(img, { amount: 6, mode: 'tilt-shift' });
    assert.equal(rb.width, 20);
    assert.equal(ts.width, 20);

    const px = pixelate(img, { blockSize: 4 });
    assert.deepEqual(getPixel(px, 0, 0), getPixel(px, 3, 3));

    const censored = censorRegion(img, { x: 4, y: 4, width: 8, height: 8, mode: 'blur', strength: 4 });
    assert.deepEqual(getPixel(censored, 0, 0), getPixel(img, 0, 0));

    const vig = vignette(makeSolidImage(20, 20, [200, 200, 200, 255]), { intensity: 0.8 });
    assert.ok(getPixel(vig, 0, 0)[0] < getPixel(vig, 10, 10)[0]);

    const g1 = filmGrain(img, { amount: 20, seed: 99 });
    const g2 = filmGrain(img, { amount: 20, seed: 99 });
    assert.deepEqual(g1.data, g2.data); // Deterministic seed

    const ht = halftone(img, { dotSize: 5 });
    assert.equal(ht.width, 20);

    for (const alg of ['floyd-steinberg', 'atkinson', 'bayer4x4', 'sierra']) {
      const dt = dither(img, { algorithm: alg, levels: 2, monochrome: true });
      const p = getPixel(dt, 5, 5)[0];
      assert.ok(p === 0 || p === 255, `Expected binary dither output for ${alg}, got ${p}`);
    }

    // Sobel detects sharp vertical edge
    const stepImg = makeSolidImage(10, 10, [0, 0, 0, 255]);
    for (let y = 0; y < 10; y++) {
      for (let x = 5; x < 10; x++) setPixel(stepImg, x, y, [255, 255, 255, 255]);
    }
    const edges = sobel(stepImg);
    assert.ok(getPixel(edges, 5, 5)[0] > 200);
    assert.equal(getPixel(edges, 1, 5)[0], 0);

    assert.ok(emboss(img));
    assert.ok(bloom(img));
    assert.ok(crtScanlines(img));
    assert.ok(chromaticAberration(img));
    assert.ok(colorBlindness(img, 'deuteranopia'));
    assert.ok(filterPreset(img, 'noir'));
  });

  it('applies unsharp mask, highPass, bilateral/median denoise, JPEG deblock, scan-doc restore, and deband', () => {
    const stepImg = makeSolidImage(16, 16, [100, 100, 100, 255]);
    for (let y = 0; y < 16; y++) {
      for (let x = 8; x < 16; x++) setPixel(stepImg, x, y, [150, 150, 150, 255]);
    }

    const sharp = unsharpMask(stepImg, { amount: 1.5, radius: 2, threshold: 0 });
    assert.ok(getPixel(sharp, 8, 8)[0] > 150); // Edge overshoot confirms sharpening
    assert.ok(highPass(stepImg, { radius: 2, strength: 0.5 }));

    // Salt-and-pepper single pixel spike removed by median & bilateral denoise
    const noisy = makeSolidImage(9, 9, [120, 120, 120, 255]);
    setPixel(noisy, 4, 4, [255, 255, 255, 255]);
    const med = denoise(noisy, { mode: 'median', radius: 1 });
    assert.equal(getPixel(med, 4, 4)[0], 120);
    const bilat = denoise(noisy, { mode: 'bilateral', radius: 2, colorSigma: 80 });
    assert.ok(getPixel(bilat, 4, 4)[0] < 255);

    // JPEG 8x8 block discontinuity smoothed by deblock
    const blocky = makeSolidImage(16, 16, [100, 100, 100, 255]);
    for (let y = 0; y < 16; y++) {
      for (let x = 8; x < 16; x++) setPixel(blocky, x, y, [120, 120, 120, 255]);
    }
    const deblocked = deblock(blocky, { blockSize: 8, strength: 0.8 });
    const jumpBefore = getPixel(blocky, 8, 4)[0] - getPixel(blocky, 7, 4)[0];
    const jumpAfter = getPixel(deblocked, 8, 4)[0] - getPixel(deblocked, 7, 4)[0];
    assert.ok(jumpAfter < jumpBefore);

    // Scanned document: grayish uneven paper (190) -> clean white (255), dark ink (35) -> crisp black (0)
    const doc = makeSolidImage(20, 20, [190, 188, 180, 255]);
    setPixel(doc, 10, 10, [30, 30, 30, 255]);
    const restored = restoreScannedDoc(doc, { bgRadius: 4 });
    assert.equal(getPixel(restored, 0, 0)[0], 255);
    assert.equal(getPixel(restored, 10, 10)[0], 0);

    assert.ok(deband(stepImg));
  });
});

describe('transparency, masks & watermarks (Módulos 8 & 9)', () => {
  it('handles chroma key, magic wand flood-fill, erode/dilate/feather, stroke outline, and alpha masks', () => {
    // Green screen image with red subject in center
    const gs = makeSolidImage(16, 16, [0, 250, 10, 255]);
    for (let y = 5; y <= 10; y++) {
      for (let x = 5; x <= 10; x++) setPixel(gs, x, y, [220, 30, 30, 255]);
    }
    const keyed = chromaKey(gs, { keyColor: '#00ff00', tolerance: 30, feather: 10 });
    assert.equal(getPixel(keyed, 0, 0)[3], 0);
    assert.equal(getPixel(keyed, 7, 7)[3], 255);

    // Contiguous magic wand removes outer white background without touching inner enclosed white island
    const wandSrc = makeSolidImage(15, 15, [255, 255, 255, 255]);
    for (let y = 3; y <= 11; y++) {
      for (let x = 3; x <= 11; x++) setPixel(wandSrc, x, y, [20, 20, 200, 255]);
    }
    setPixel(wandSrc, 7, 7, [255, 255, 255, 255]); // Enclosed white center
    const wanded = magicWand(wandSrc, { x: 0, y: 0, tolerance: 15, contiguous: true });
    assert.equal(getPixel(wanded, 0, 0)[3], 0);
    assert.equal(getPixel(wanded, 7, 7)[3], 255); // Enclosed island preserved!

    const eroded = erodeAlpha(keyed, { radius: 1 });
    assert.equal(getPixel(eroded, 5, 5)[3], 0); // Edge pixel eroded

    const dilated = dilateAlpha(keyed, { radius: 1 });
    assert.equal(getPixel(dilated, 4, 7)[3], 255); // Expanded by 1px

    const feathered = featherAlpha(keyed, { radius: 2 });
    const edgeAlpha = getPixel(feathered, 5, 7)[3];
    assert.ok(edgeAlpha > 0 && edgeAlpha < 255);

    const outlined = strokeOutline(keyed, { width: 2, color: '#ffff00' });
    assert.deepEqual(getPixel(outlined, 4, 7), [255, 255, 0, 255]); // Yellow outline outside red box
    assert.deepEqual(getPixel(outlined, 7, 7), [220, 30, 30, 255]); // Subject intact

    const whiteRemoved = removeWhiteBackground(wandSrc);
    assert.equal(getPixel(whiteRemoved, 0, 0)[3], 0);

    const replaced = replaceTransparency(keyed, { color: '#112233' });
    assert.deepEqual(getPixel(replaced, 0, 0), [0x11, 0x22, 0x33, 255]);

    const mask = exportAlphaMask(keyed);
    const reapplied = applyAlphaMask(makeSolidImage(16, 16, [50, 60, 70, 255]), mask);
    assert.equal(getPixel(reapplied, 0, 0)[3], 0);
    assert.equal(getPixel(reapplied, 7, 7)[3], 255);

    assert.equal(getPixel(invertAlpha(keyed), 0, 0)[3], 255);
    assert.ok(cleanTransparentPixels(keyed));
    assert.ok(premultiplyAlpha(feathered));
    assert.ok(blendImages(gs, keyed, { mode: 'multiply', opacity: 0.5 }));
  });

  it('applies text, logo, tiled, local QR code, EXIF stamp, protection banner, and LSB steganography watermarks', () => {
    const base = makeSolidImage(120, 80, [240, 240, 240, 255]);

    // Adaptive text watermark picks dark text on bright background
    const withText = watermarkText(base, {
      text: 'PIXLIM 2026',
      position: 'bottom-right',
      adaptive: true,
      opacity: 1.0
    });
    let changedPixels = 0;
    for (let i = 0; i < base.data.length; i += 4) {
      if (withText.data[i] !== base.data[i]) changedPixels++;
    }
    assert.ok(changedPixels > 20);

    // Logo watermark
    const logo = makeSolidImage(20, 20, [255, 0, 128, 255]);
    const withLogo = watermarkLogo(base, logo, { scale: 0.25, position: 'top-left', offsetX: 4, offsetY: 4, opacity: 1 });
    assert.deepEqual(getPixel(withLogo, 6, 6), [255, 0, 128, 255]);

    // Tiled diagonal watermark
    const withTiled = watermarkTiled(base, { text: 'DEMO', angle: -30, opacity: 0.5 });
    assert.notDeepEqual(withTiled.data, base.data);

    // Local QR Code generator (verify 21x21 V1 structure & finder corners)
    const qrMatrix = generateQrMatrix('https://pixlim.local');
    assert.equal(qrMatrix.length, 25); // 20 bytes -> Version 2 (25x25)
    assert.equal(qrMatrix[0][0], true);
    assert.equal(qrMatrix[0][6], true);
    assert.equal(qrMatrix[1][1], false);
    assert.equal(qrMatrix[3][3], true);

    const withQr = watermarkQr(base, { text: 'https://pixlim.local', size: 50, position: 'bottom-left' });
    assert.notDeepEqual(withQr.data, base.data);

    // EXIF date stamp & protection banner
    const withExif = watermarkExifStamp(base, { date: '2026-12-15 14:30', filename: 'DSC_01.JPG' });
    assert.notDeepEqual(withExif.data, base.data);

    const withBanner = protectionBanner(base, { label: 'CONFIDENCIAL' });
    assert.notDeepEqual(withBanner.data, base.data);

    // Invisible LSB steganography round-trip + visual imperceptibility + tamper detection
    const secret = '© 2026 Pixlim Author — UUID: 9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d';
    const stego = embedLsbWatermark(base, secret);
    for (let i = 0; i < base.data.length; i++) {
      assert.ok(Math.abs(stego.data[i] - base.data[i]) <= 1, 'LSB change must be <= 1 per channel');
    }
    assert.equal(extractLsbWatermark(stego), secret);
    assert.equal(extractLsbWatermark(base), null);

    // Corrupting a payload bit invalidates CRC-16 and returns null
    const tampered = cloneImageData(stego);
    tampered.data[28] ^= 1;
    assert.equal(extractLsbWatermark(tampered), null);
  });
});

it('applies fresh one-level RGB noise while preserving alpha and invisible pixels', () => {
  const input = createImageData(256, 128);
  input.data.fill(128);
  input.data[3] = 0;
  const noisy = () => runPipeline(input, [{ op: 'privacyNoise' }]).data;
  const first = noisy();
  assert.notDeepEqual(first, noisy());
  for (const [i, value] of first.entries()) {
    assert.equal(Math.abs(value - input.data[i]), i < 4 || i % 4 === 3 ? 0 : 1);
  }
});

it('fits rotated marks inside the safe area at all nine anchors', async () => {
  const { stampBounds, stampText } = await import('../src/pipeline/stamps.js');
  for (let position = 0; position < 9; position++) {
    for (const angle of [-45, 0, 28, 90, 180]) {
      const { x, y, scale, radians } = stampBounds(800, 400, 950, 80, {
        position, angle, dx: -90, dy: 50, safe: true
      });
      const halfW = (950 * Math.abs(Math.cos(radians)) + 80 * Math.abs(Math.sin(radians))) * scale / 2;
      const halfH = (950 * Math.abs(Math.sin(radians)) + 80 * Math.abs(Math.cos(radians))) * scale / 2;
      assert.ok(x - halfW >= 80 - 1e-6 && x + halfW <= 720 + 1e-6);
      assert.ok(y - halfH >= 60 - 1e-6 && y + halfH <= 340 + 1e-6);
    }
  }
  assert.equal(stampText('{nome} · {data} · {seq}', {
    name: 'área.1.jpg', date: '2026:12:15 08:23:00', sequence: 12
  }), 'área.1 · 2026:12:15 08:23:00 · 012');
});

it('matches circular mask extrema and Gaussian alpha against direct references', () => {
  const width = 17, height = 12;
  const img = createImageData(width, height);
  for (let i = 0; i < img.data.length; i++) img.data[i] = (i * 73 + Math.floor(i / 9)) % 256;
  for (const radius of [1, 2, 4, 8, 20]) {
    const eroded = erodeAlpha(img, radius);
    const dilated = dilateAlpha(img, radius);
    const soft = featherAlpha(img, radius);
    const blurred = gaussianBlur(img, radius);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let min = 255, max = 0;
        for (let dy = -radius; dy <= radius; dy++) {
          for (let dx = -radius; dx <= radius; dx++) {
            if (dx * dx + dy * dy > radius * radius) continue;
            const ix = x + dx, iy = y + dy;
            const a = ix < 0 || iy < 0 || ix >= width || iy >= height ? 0 : img.data[4 * (iy * width + ix) + 3];
            min = Math.min(min, a);
            max = Math.max(max, a);
          }
        }
        const offset = 4 * (y * width + x) + 3;
        assert.equal(eroded.data[offset], min);
        assert.equal(dilated.data[offset], max);
        assert.equal(soft.data[offset], blurred.data[offset]);
      }
    }
  }
});

import { fillHoles, reduceNoise, refineEdges, retouch, sharpenCanvas } from '../src/pipeline/restoration.js';

describe('restoration', () => {
  function sample() {
    const img = createImageData(7, 7);
    for (let i = 0; i < img.data.length; i += 4) img.data.set([80, 60, 40, 255], i);
    return img;
  }

  it('fills enclosed holes within the area limit only', () => {
    const img = sample();
    for (const p of [0, 1, 24, 25]) img.data[p * 4 + 3] = 0;
    assert.deepEqual(fillHoles(img, 1), img);
    const result = fillHoles(img, 2);
    assert.equal(result.data[3], 0);
    assert.equal(result.data[99], 255);
    assert.equal(img.data[99], 0);
  });

  it('removes a white matte and retains partial alpha', () => {
    const img = sample();
    img.data.set([127, 127, 255, 128]);
    assert.deepEqual([...refineEdges(img, { fringe: 'white' }).data.slice(0, 4)], [0, 0, 255, 128]);
  });

  it('respects median intensity and heals from surrounding pixels', () => {
    const img = sample();
    img.data.set([255, 255, 255, 255], 96);
    assert.deepEqual(reduceNoise(img, 'median', 0), img);
    assert.deepEqual(reduceNoise(img, 'median', 1), sample());
    assert.deepEqual(retouch(img, [{ kind: 'spot', x: .5, y: .5, radius: 15 }]), sample());
  });

  it('skips automatic sharpening at full size and safe sharpening on PNG', () => {
    const canvas = { width: 7, height: 7, getContext: () => assert.fail('unexpected filter') };
    sharpenCanvas(canvas, { method: 'auto', sourceWidth: 7, sourceHeight: 7 }, 'image/webp');
    sharpenCanvas(canvas, { method: 'safe' }, 'image/png');
  });
});

import { brushEffects } from '../src/pipeline/styles.js';

describe('visual recipes', () => {
  const image = createImageData(32, 16);
  for (let i = 0; i < image.data.length; i += 4) {
    image.data.set([i % 8 ? 120 : 0, 40, 80, 255], i);
  }

  it('maps local contrast and offsets RGB without modifying alpha', () => {
    for (const op of ['heatmap', 'glitch']) {
      const result = runPipeline(image, [{ op }]);
      assert.notDeepEqual(result.data, image.data);
      assert.ok(result.data.every((v, i) => i % 4 !== 3 || v === 255));
    }
  });

  it('keeps frosted glass and blur local to a continuous stroke', () => {
    const stroke = { radius: 20, path: [{ x: .1, y: .5 }, { x: .9, y: .5 }] };
    const blur = brushEffects(image, [{ ...stroke, kind: 'blur' }]);
    const glass = brushEffects(image, [{ ...stroke, kind: 'glass' }]);
    const middle = 4 * (8 * image.width + 16);
    assert.ok(glass.data[middle] > blur.data[middle]);
    assert.notEqual(blur.data[middle], image.data[middle]);
    assert.deepEqual(glass.data.slice(0, 128), image.data.slice(0, 128));
  });

  it('respects the order of decorative effects', () => {
    const frame = { op: 'windowFrame', theme: 'browser' };
    const floor = { op: 'reflection', fraction: .5 };
    assert.equal(runPipeline(image, [frame, floor]).height, 36);
    assert.equal(runPipeline(image, [floor, frame]).height, 32);
  });
});

describe('local tone mapping and imported color tables', () => {
  it('increases contrast on a dark ramp while keeping transparent pixels intact', () => {
    const img = makeSolidImage(64, 32, [0, 0, 0, 255]);
    for (let p = 0; p < 64 * 32; p++) img.data.fill(10 + p % 16, p * 4, p * 4 + 3);
    img.data.set([90, 120, 150, 0]);
    const result = runPipeline(img, [{ op: 'clahe', clip: 4, grid: 2 }]);
    assert.deepEqual(getPixel(result, 0, 0), [90, 120, 150, 0]);
    assert.ok(result.data[60] - result.data[4] > 14);
    assert.deepEqual(getPixel(img, 15, 0), [25, 25, 25, 255]);
  });

  it('rejects invalid LUT domains and accepts inline comments', () => {
    const cube = 'LUT_1D_SIZE 2\n0 0 0 # black\n1 1 1';
    assert.equal(parseCubeLut(cube).table.length, 6);
    assert.throws(() => parseCubeLut('DOMAIN_MAX 1 0 1\n' + cube), /domain/);
    assert.throws(() => parseCubeLut('DOMAIN_MIN NaN 0 0\n' + cube), /domain/);
  });

  it('uses local luminance to distinguish edges from flat haze', () => {
    const img = makeSolidImage(5, 5, [150, 150, 150, 255]);
    img.data.set([230, 230, 230, 255], 4 * 12);
    const result = dehaze(img, 50);
    assert.ok(getPixel(result, 1, 2)[0] < getPixel(result, 0, 2)[0]);
    assert.deepEqual(dehaze(img, 0), img);
  });
});

import { frameImage, detectDocument, cubeFace } from '../src/pipeline/framing.js';

describe('original-coordinate framing', () => {
  it('uses complementary alpha for normal and inverted masks', () => {
    const img = makeSolidImage(35, 31);
    for (const shape of ['star', 'hexagon', 'oval', 'squircle']) {
      const normal = crop(img, { shape });
      const inverse = crop(img, { shape, invert: true });
      assert.equal(normal.data[3], 0);
      assert.equal(getPixel(normal, 17, 15)[3], 255);
      for (let i = 3; i < normal.data.length; i += 4) assert.equal(normal.data[i] + inverse.data[i], 255);
    }
  });

  it('centers the visible bounding box and strips black bars', () => {
    const img = makeSolidImage(20, 12, [0,0,0,0]);
    for (let y = 1; y < 5; y++) for (let x = 2; x < 8; x++) img.data.set([255,255,255,255], 4*(y*20+x));
    const centered = frameImage(img, { trim: 'center' });
    assert.equal(getPixel(centered, 7, 4)[3], 255);
    assert.equal(getPixel(centered, 6, 4)[3], 0);
    for (let i = 3; i < img.data.length; i += 4) img.data[i] = 255;
    const trimmed = frameImage(img, { trim: 'black', tolerance: 10 });
    assert.deepEqual([trimmed.width, trimmed.height], [6,4]);
  });

  it('finds a slanted page and rejects crossed corners', () => {
    const img = makeSolidImage(100, 100, [15,15,15,255]);
    for (let y = 10; y <= 80; y++) for (let x = 15; x <= 70; x++) {
      img.data.set([235,235,235,255], 4*(y*100+x+Math.floor(y/5)));
    }
    const points = detectDocument(img);
    assert.deepEqual(points.map(pair => pair.map(v => Math.round(v*99))), [[17,10],[72,10],[86,80],[31,80]]);
    assert.equal(frameImage(img, { points }).width, 56);
    assert.throws(() => frameImage(img, { points: [points[0], points[2], points[1], points[3]] }));
  });

  it('orients cube centers using longitude, latitude and a wrapped back seam', () => {
    const img = makeSolidImage(12,6);
    for (let y=0; y<6; y++) for (let x=0; x<12; x++) img.data.set([x*20,y*20,0,255],4*(12*y+x));
    const center = face => getPixel(cubeFace(img,face,3),1,1).slice(0,2);
    assert.deepEqual(center('px'), [170,50]);
    assert.deepEqual(center('nx'), [50,50]);
    assert.deepEqual(center('pz'), [110,50]);
    assert.deepEqual(center('nz'), [110,50]);
    assert.equal(center('py')[1], 0);
    assert.equal(center('ny')[1], 100);
  });
});

import { layoutPlan, toPixels } from '../src/pipeline/layout.js';

describe('dimension editor and print units', () => {
  const img = { width: 4000, height: 2000 };
  const plan = spec => layoutPlan(img, { padding: 0, unit: 'px', dpi: 300, ...spec });
  it('converts physical measurements and relative dimensions to pixels', () => {
    for (const [value,unit] of [[25.4,'mm'],[2.54,'cm'],[1,'in']]) {
      assert.equal(toPixels(value,unit,600,100),600);
    }
    assert.equal(toPixels(25,'percent',300,800),200);
    assert.deepEqual(plan({ kind: 'box', width: 200, height: 500, lock: true, axis: 'height' }).size,
      { width: 1000, height: 500 });
  });
  it('calculates long edge, short edge, megapixels, power of two and conditional limits', () => {
    for (const [kind,value] of [['longEdge',2000],['shortEdge',1000],['megapixels',2],['percent',50]]) {
      assert.deepEqual(plan({ kind,value }).size,{ width: 2000, height: 1000 });
    }
    assert.deepEqual(plan({ kind: 'power' }).size,{ width: 4096, height: 2048 });
    assert.equal(plan({ kind: 'percent', value: 40, onlyIfLargerThan: 4000 }).size.skip,true);
    assert.throws(() => plan({ kind: 'shortEdge', value: 16000 }), /64 MP/);
  });
  it('includes percentage margins, asymmetric photo frame and shadow in the final bounds', () => {
    const result = plan({ kind: 'percent', value: 10, padding: 5, percentPadding: true,
      frame: 'photo', border: 10, shadow: true, offsetX: -4, offsetY: 2, blur: 3 });
    assert.deepEqual([result.width,result.height],[460,280]);
  });
  it('does not bleed the second pixel into the left edge during bilinear enlargement', () => {
    const src = makeSolidImage(2,1,[0,0,0,255]);
    src.data.set([255,255,255,255],4);
    const enlarged = resize(src,{ percent: 400, interpolation: 'bilinear' });
    assert.deepEqual(getPixel(enlarged,0,0),[0,0,0,255]);
  });
});
