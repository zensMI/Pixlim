import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { detectLicensePlates, blurLicensePlates } from '../src/ai/plate-detect.js';

/**
 * Create a synthetic RGBA ImageData-like object { data, width, height }.
 */
function createSyntheticImage(width, height, fill = [40, 44, 52, 255]) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = fill[0];
    data[i + 1] = fill[1];
    data[i + 2] = fill[2];
    data[i + 3] = fill[3];
  }
  return { data, width, height };
}

/**
 * Fill an axis-aligned rectangle in an RGBA ImageData-like object.
 */
function fillRect(img, rx, ry, rw, rh, rgba) {
  const x0 = Math.max(0, Math.round(rx));
  const y0 = Math.max(0, Math.round(ry));
  const x1 = Math.min(img.width, Math.round(rx + rw));
  const y1 = Math.min(img.height, Math.round(ry + rh));
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const idx = (y * img.width + x) * 4;
      img.data[idx] = rgba[0];
      img.data[idx + 1] = rgba[1];
      img.data[idx + 2] = rgba[2];
      img.data[idx + 3] = rgba[3] ?? 255;
    }
  }
}

/**
 * Draw a synthetic high-contrast license-plate-like region with dark glyph strokes
 * on a bright rectangular plate body.
 */
function drawSyntheticPlate(img, x, y, width, height, {
  plateColor = [240, 242, 245, 255],
  textColor = [18, 20, 24, 255],
  chars = 7
} = {}) {
  fillRect(img, x, y, width, height, plateColor);

  const padX = Math.max(3, Math.round(width * 0.08));
  const padY = Math.max(2, Math.round(height * 0.18));
  const innerW = Math.max(chars * 3, width - padX * 2);
  const innerH = Math.max(4, height - padY * 2);
  const slotW = innerW / chars;
  const strokeW = Math.max(2, Math.round(slotW * 0.45));

  for (let i = 0; i < chars; i++) {
    const cx = Math.round(x + padX + i * slotW + (slotW - strokeW) * 0.35);
    const cy = Math.round(y + padY);
    // Draw two vertical strokes or a split block per glyph for strong horizontal edge density
    const leftW = Math.max(1, Math.floor(strokeW * 0.45));
    fillRect(img, cx, cy, leftW, innerH, textColor);
    fillRect(img, cx + leftW + Math.max(1, Math.floor(strokeW * 0.25)), cy, leftW, innerH, textColor);
  }
}

/**
 * Compute intersection-over-union between two { x, y, width, height } boxes.
 */
function boxIoU(a, b) {
  const ix0 = Math.max(a.x, b.x);
  const iy0 = Math.max(a.y, b.y);
  const ix1 = Math.min(a.x + a.width, b.x + b.width);
  const iy1 = Math.min(a.y + a.height, b.y + b.height);
  const iw = Math.max(0, ix1 - ix0);
  const ih = Math.max(0, iy1 - iy0);
  const inter = iw * ih;
  const union = a.width * a.height + b.width * b.height - inter;
  return union > 0 ? inter / union : 0;
}

describe('ai: License Plate Detection & Blur/Pixelation (Module 16 #380)', () => {
  it('returns an empty array on uniform / flat images and smooth gradients', () => {
    const flatBlack = createSyntheticImage(240, 160, [0, 0, 0, 255]);
    const flatWhite = createSyntheticImage(240, 160, [255, 255, 255, 255]);
    const flatBlue = createSyntheticImage(200, 120, [30, 90, 180, 255]);

    assert.deepEqual(detectLicensePlates(flatBlack), []);
    assert.deepEqual(detectLicensePlates(flatWhite), []);
    assert.deepEqual(detectLicensePlates(flatBlue), []);

    // Smooth horizontal gradient should also yield zero false positives
    const gradient = createSyntheticImage(240, 160);
    for (let y = 0; y < gradient.height; y++) {
      for (let x = 0; x < gradient.width; x++) {
        const v = Math.round((x / (gradient.width - 1)) * 255);
        const idx = (y * gradient.width + x) * 4;
        gradient.data[idx] = v;
        gradient.data[idx + 1] = v;
        gradient.data[idx + 2] = v;
        gradient.data[idx + 3] = 255;
      }
    }
    assert.deepEqual(detectLicensePlates(gradient), []);
  });

  it('detects a synthetic high-contrast rectangular license-plate-like region', () => {
    const img = createSyntheticImage(320, 220, [48, 54, 62, 255]);
    const target = { x: 96, y: 120, width: 126, height: 36 }; // 3.5:1 aspect ratio
    drawSyntheticPlate(img, target.x, target.y, target.width, target.height);

    const regions = detectLicensePlates(img);
    assert.ok(regions.length >= 1, `Expected at least 1 detected region, got ${regions.length}`);

    const best = regions[0];
    assert.ok(best.width > 0 && best.height > 0);
    assert.ok(best.aspectRatio >= 1.8 && best.aspectRatio <= 5.5, `Unexpected aspectRatio ${best.aspectRatio}`);
    assert.ok(best.confidence > 0.4 && best.confidence <= 1, `Unexpected confidence ${best.confidence}`);

    const iou = boxIoU(best, target);
    assert.ok(iou >= 0.45, `Expected IoU >= 0.45 with target plate, got ${iou.toFixed(3)} (${JSON.stringify(best)})`);
  });

  it('detects plates across 2:1 to 5:1 aspect ratios and ignores blank rectangles or square blocks', () => {
    const img = createSyntheticImage(360, 260, [35, 38, 44, 255]);
    const plateA = { x: 30, y: 40, width: 88, height: 40 };   // 2.2:1
    const plateB = { x: 160, y: 150, width: 150, height: 32 }; // ~4.69:1

    drawSyntheticPlate(img, plateA.x, plateA.y, plateA.width, plateA.height, { chars: 5 });
    drawSyntheticPlate(img, plateB.x, plateB.y, plateB.width, plateB.height, { chars: 8 });

    // Decoy 1: blank high-contrast rectangle without character edges
    fillRect(img, 200, 30, 110, 34, [245, 245, 245, 255]);

    // Decoy 2: 1:1 square high-contrast textured block (wrong aspect ratio)
    drawSyntheticPlate(img, 30, 140, 60, 60, { chars: 4 });

    const regions = detectLicensePlates(img);
    assert.ok(regions.length >= 2, `Expected >= 2 plates detected, got ${regions.length}: ${JSON.stringify(regions)}`);

    const matchesA = regions.some((r) => boxIoU(r, plateA) >= 0.4);
    const matchesB = regions.some((r) => boxIoU(r, plateB) >= 0.4);
    assert.ok(matchesA, `Expected plateA to be detected in ${JSON.stringify(regions)}`);
    assert.ok(matchesB, `Expected plateB to be detected in ${JSON.stringify(regions)}`);

    const blankDecoy = { x: 200, y: 30, width: 110, height: 34 };
    const squareDecoy = { x: 30, y: 140, width: 60, height: 60 };
    assert.equal(regions.some((r) => boxIoU(r, blankDecoy) >= 0.35), false, 'Blank rectangle should not be detected');
    assert.equal(regions.some((r) => boxIoU(r, squareDecoy) >= 0.35), false, 'Square block should not be detected');
  });

  it('blurLicensePlates modifies pixels inside detected regions and preserves outside pixels in pixelate and blur modes', () => {
    const img = createSyntheticImage(300, 200, [52, 60, 72, 255]);
    const target = { x: 90, y: 80, width: 120, height: 36 };
    drawSyntheticPlate(img, target.x, target.y, target.width, target.height);

    // Add a distinct landmark pixel outside the plate region to ensure outside pixels stay exact
    fillRect(img, 12, 14, 1, 1, [200, 110, 45, 255]);
    const snapshot = new Uint8ClampedArray(img.data);

    for (const mode of ['pixelate', 'blur']) {
      const { imageData: out, regions } = blurLicensePlates(img, { mode, strength: 8 });

      assert.equal(out.width, img.width);
      assert.equal(out.height, img.height);
      assert.ok(out.data instanceof Uint8ClampedArray);
      assert.ok(regions.length >= 1, `Expected >= 1 region in ${mode} mode`);

      // Original input must remain unmutated
      assert.deepEqual(img.data, snapshot, `Input imageData should not be mutated in ${mode} mode`);

      const r = regions[0];
      let insideDiffCount = 0;
      let outsideDiffCount = 0;

      for (let y = 0; y < out.height; y++) {
        for (let x = 0; x < out.width; x++) {
          const idx = (y * out.width + x) * 4;
          const changed =
            out.data[idx] !== img.data[idx] ||
            out.data[idx + 1] !== img.data[idx + 1] ||
            out.data[idx + 2] !== img.data[idx + 2] ||
            out.data[idx + 3] !== img.data[idx + 3];

          const insideAnyRegion = regions.some(
            (reg) => x >= reg.x && x < reg.x + reg.width && y >= reg.y && y < reg.y + reg.height
          );
          if (insideAnyRegion) {
            if (changed) insideDiffCount++;
          } else if (changed) {
            outsideDiffCount++;
          }
        }
      }

      assert.ok(insideDiffCount > 20, `Expected significant pixel changes inside plate in ${mode} mode (got ${insideDiffCount})`);
      assert.equal(outsideDiffCount, 0, `Expected 0 pixel changes outside detected regions in ${mode} mode (got ${outsideDiffCount})`);
      assert.ok(boxIoU(r, target) >= 0.45, `Expected detected region to overlap synthetic plate in ${mode} mode`);
    }
  });

  it('detects inverted-polarity plates and scales coordinates accurately when downsampling', () => {
    // Inverted polarity: light characters on dark plate body over light background
    const inverted = createSyntheticImage(280, 180, [195, 200, 205, 255]);
    const invTarget = { x: 80, y: 70, width: 112, height: 32 };
    drawSyntheticPlate(inverted, invTarget.x, invTarget.y, invTarget.width, invTarget.height, {
      plateColor: [22, 24, 28, 255],
      textColor: [242, 244, 246, 255],
      chars: 6
    });
    const invRegions = detectLicensePlates(inverted);
    assert.ok(invRegions.length >= 1, 'Expected inverted-polarity plate to be detected');
    assert.ok(boxIoU(invRegions[0], invTarget) >= 0.45);

    // Downsampling path: 640x400 image processed with maxDimension: 320
    const large = createSyntheticImage(640, 400, [42, 46, 54, 255]);
    const largeTarget = { x: 200, y: 220, width: 200, height: 56 };
    drawSyntheticPlate(large, largeTarget.x, largeTarget.y, largeTarget.width, largeTarget.height, { chars: 7 });

    const scaledRegions = detectLicensePlates(large, { maxDimension: 320 });
    assert.ok(scaledRegions.length >= 1, 'Expected plate to be detected through downsampling');
    assert.ok(
      boxIoU(scaledRegions[0], largeTarget) >= 0.45,
      `Expected scaled box to match original coordinates, got ${JSON.stringify(scaledRegions[0])}`
    );
  });

  it('blurLicensePlates handles flat images gracefully and validates inputs', () => {
    const flat = createSyntheticImage(160, 120, [120, 120, 120, 255]);
    const res = blurLicensePlates(flat, { mode: 'blur' });
    assert.deepEqual(res.regions, []);
    assert.deepEqual(res.imageData.data, flat.data);
    assert.notEqual(res.imageData.data, flat.data);

    // Explicit regions override
    const patterned = createSyntheticImage(120, 80, [10, 10, 10, 255]);
    fillRect(patterned, 20, 20, 40, 16, [230, 230, 230, 255]);
    fillRect(patterned, 28, 22, 6, 12, [15, 15, 15, 255]);
    const custom = blurLicensePlates(patterned, {
      mode: 'pixelate',
      blockSize: 8,
      regions: [{ x: 20, y: 20, width: 40, height: 16 }]
    });
    assert.equal(custom.regions.length, 1);
    assert.equal(custom.regions[0].x, 20);
    assert.notDeepEqual(custom.imageData.data, patterned.data);

    assert.throws(() => detectLicensePlates(null), TypeError);
    assert.throws(() => blurLicensePlates(flat, { mode: 'unknown-mode' }), RangeError);
  });
});
