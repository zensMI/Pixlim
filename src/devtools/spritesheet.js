/**
 * MaxRects 2D Spritesheet Packer, CSS/JSON exporters, and Grid Slicer (Features 355–356).
 */

function nextPowerOfTwo(n) {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
}

function rectsIntersect(a, b) {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

function isContainedIn(a, b) {
  return (
    a.x >= b.x &&
    a.y >= b.y &&
    a.x + a.width <= b.x + b.width &&
    a.y + a.height <= b.y + b.height
  );
}

/**
 * Pack sprites into a 2D atlas using the MaxRects Best-Short-Side-Fit algorithm.
 * @param {Array<{ id: string, width: number, height: number }>} items
 * @param {Object} [options]
 * @param {number} [options.maxWidth=2048]
 * @param {number} [options.maxHeight=2048]
 * @param {number} [options.padding=2]
 * @param {boolean} [options.allowRotation=false]
 * @param {boolean} [options.powerOfTwo=false]
 */
export function packMaxRects(items, options = {}) {
  const {
    maxWidth = 2048,
    maxHeight = 2048,
    padding = 2,
    allowRotation = false,
    powerOfTwo = false
  } = options;

  const sorted = items
    .map((item) => ({ ...item }))
    .sort((a, b) => Math.max(b.width, b.height) - Math.max(a.width, a.height));

  let freeRects = [{ x: 0, y: 0, width: maxWidth, height: maxHeight }];
  const placements = [];
  const overflow = [];

  for (const item of sorted) {
    const reqW = item.width + padding;
    const reqH = item.height + padding;

    let bestNode = null;
    let bestShortSide = Infinity;
    let bestLongSide = Infinity;
    let rotated = false;

    for (const free of freeRects) {
      if (free.width >= reqW && free.height >= reqH) {
        const leftoverH = Math.abs(free.width - reqW);
        const leftoverV = Math.abs(free.height - reqH);
        const shortSide = Math.min(leftoverH, leftoverV);
        const longSide = Math.max(leftoverH, leftoverV);
        if (shortSide < bestShortSide || (shortSide === bestShortSide && longSide < bestLongSide)) {
          bestNode = { x: free.x, y: free.y, width: reqW, height: reqH };
          bestShortSide = shortSide;
          bestLongSide = longSide;
          rotated = false;
        }
      }
      if (allowRotation && free.width >= reqH && free.height >= reqW) {
        const leftoverH = Math.abs(free.width - reqH);
        const leftoverV = Math.abs(free.height - reqW);
        const shortSide = Math.min(leftoverH, leftoverV);
        const longSide = Math.max(leftoverH, leftoverV);
        if (shortSide < bestShortSide || (shortSide === bestShortSide && longSide < bestLongSide)) {
          bestNode = { x: free.x, y: free.y, width: reqH, height: reqW };
          bestShortSide = shortSide;
          bestLongSide = longSide;
          rotated = true;
        }
      }
    }

    if (!bestNode) {
      overflow.push(item);
      continue;
    }

    placements.push({
      id: item.id,
      x: bestNode.x,
      y: bestNode.y,
      width: rotated ? item.height : item.width,
      height: rotated ? item.width : item.height,
      sourceWidth: item.width,
      sourceHeight: item.height,
      rotated
    });

    // Split free rectangles around placed node
    const nextFree = [];
    for (const free of freeRects) {
      if (!rectsIntersect(free, bestNode)) {
        nextFree.push(free);
        continue;
      }
      if (bestNode.x > free.x && bestNode.x < free.x + free.width) {
        nextFree.push({
          x: free.x,
          y: free.y,
          width: bestNode.x - free.x,
          height: free.height
        });
      }
      if (bestNode.x + bestNode.width < free.x + free.width) {
        nextFree.push({
          x: bestNode.x + bestNode.width,
          y: free.y,
          width: free.x + free.width - (bestNode.x + bestNode.width),
          height: free.height
        });
      }
      if (bestNode.y > free.y && bestNode.y < free.y + free.height) {
        nextFree.push({
          x: free.x,
          y: free.y,
          width: free.width,
          height: bestNode.y - free.y
        });
      }
      if (bestNode.y + bestNode.height < free.y + free.height) {
        nextFree.push({
          x: free.x,
          y: bestNode.y + bestNode.height,
          width: free.width,
          height: free.y + free.height - (bestNode.y + bestNode.height)
        });
      }
    }

    // Prune redundant free rectangles contained within others
    freeRects = nextFree.filter((r, i) => {
      if (r.width <= 0 || r.height <= 0) return false;
      for (let j = 0; j < nextFree.length; j++) {
        if (i !== j && isContainedIn(r, nextFree[j])) return false;
      }
      return true;
    });
  }

  let usedWidth = 0;
  let usedHeight = 0;
  for (const p of placements) {
    usedWidth = Math.max(usedWidth, p.x + p.width);
    usedHeight = Math.max(usedHeight, p.y + p.height);
  }

  const width = powerOfTwo ? nextPowerOfTwo(Math.max(1, usedWidth)) : usedWidth;
  const height = powerOfTwo ? nextPowerOfTwo(Math.max(1, usedHeight)) : usedHeight;

  return { width, height, placements, overflow };
}

/**
 * Generate CSS sprite classes from a packed MaxRects result.
 * @param {ReturnType<typeof packMaxRects>} packed
 * @param {{ imageUrl?: string, prefix?: string }} [options]
 * @returns {string}
 */
export function generateSpritesheetCss(packed, { imageUrl = 'spritesheet.png', prefix = 'sprite' } = {}) {
  const safePrefix = String(prefix).replace(/[^a-zA-Z0-9_-]/g, '-') || 'sprite';
  const safeUrl = String(imageUrl).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const baseRule = `.${safePrefix} {\n  display: inline-block;\n  background-image: url("${safeUrl}");\n  background-repeat: no-repeat;\n}`;
  const itemRules = packed.placements.map((p) => {
    const safeId = String(p.id).replace(/[^a-zA-Z0-9_-]/g, '-');
    return `.${safePrefix}-${safeId} {\n  width: ${p.width}px;\n  height: ${p.height}px;\n  background-position: -${p.x}px -${p.y}px;\n}`;
  });
  return [baseRule, ...itemRules].join('\n\n');
}

/**
 * Generate Phaser / PixiJS compatible JSON atlas metadata.
 * @param {ReturnType<typeof packMaxRects>} packed
 * @param {{ imageName?: string, format?: 'hash'|'phaser3' }} [options]
 */
export function generateSpritesheetJson(packed, { imageName = 'spritesheet.png', format = 'hash' } = {}) {
  const meta = {
    app: 'pixlim',
    version: '1.0',
    image: imageName,
    size: { w: packed.width, h: packed.height },
    scale: '1'
  };

  if (format === 'phaser3') {
    return {
      textures: [
        {
          image: imageName,
          size: { w: packed.width, h: packed.height },
          frames: packed.placements.map((p) => ({
            filename: p.id,
            rotated: p.rotated,
            trimmed: false,
            sourceSize: { w: p.sourceWidth, h: p.sourceHeight },
            spriteSourceSize: { x: 0, y: 0, w: p.sourceWidth, h: p.sourceHeight },
            frame: { x: p.x, y: p.y, w: p.width, h: p.height }
          }))
        }
      ],
      meta
    };
  }

  const frames = {};
  for (const p of packed.placements) {
    frames[p.id] = {
      frame: { x: p.x, y: p.y, w: p.width, h: p.height },
      rotated: p.rotated,
      trimmed: false,
      spriteSourceSize: { x: 0, y: 0, w: p.sourceWidth, h: p.sourceHeight },
      sourceSize: { w: p.sourceWidth, h: p.sourceHeight }
    };
  }
  return { frames, meta };
}

/**
 * Compute grid frame rectangles for slicing a uniform spritesheet (Feature 356).
 * @param {{ sheetWidth: number, sheetHeight: number, cols: number, rows: number, margin?: number, spacing?: number }} opts
 */
export function sliceSpritesheetGrid({ sheetWidth, sheetHeight, cols, rows, margin = 0, spacing = 0 }) {
  if (cols <= 0 || rows <= 0) throw new Error('Colunas e linhas devem ser > 0.');
  const frameWidth = Math.floor((sheetWidth - margin * 2 - spacing * (cols - 1)) / cols);
  const frameHeight = Math.floor((sheetHeight - margin * 2 - spacing * (rows - 1)) / rows);
  const frames = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      frames.push({
        index: r * cols + c,
        row: r,
        col: c,
        x: margin + c * (frameWidth + spacing),
        y: margin + r * (frameHeight + spacing),
        width: frameWidth,
        height: frameHeight
      });
    }
  }
  return frames;
}

/**
 * Blit individual sprite RGBA buffers onto a single RGBA atlas buffer according to MaxRects placements.
 * Works in Node, Workers, and main thread without DOM dependencies.
 * @param {ReturnType<typeof packMaxRects>} packed
 * @param {Record<string, { width: number, height: number, data: Uint8Array | Uint8ClampedArray }>} spriteBuffers
 * @returns {{ width: number, height: number, data: Uint8ClampedArray }}
 */
export function composeSpritesheetRgba(packed, spriteBuffers) {
  const width = Math.max(1, packed.width);
  const height = Math.max(1, packed.height);
  const out = new Uint8ClampedArray(width * height * 4);

  for (const p of packed.placements) {
    const src = spriteBuffers[p.id];
    if (!src || !src.data) continue;

    for (let sy = 0; sy < src.height; sy++) {
      for (let sx = 0; sx < src.width; sx++) {
        const dx = p.x + (p.rotated ? sy : sx);
        const dy = p.y + (p.rotated ? src.width - 1 - sx : sy);
        if (dx < 0 || dx >= width || dy < 0 || dy >= height) continue;
        const sIdx = (sy * src.width + sx) * 4;
        const dIdx = (dy * width + dx) * 4;
        out[dIdx] = src.data[sIdx];
        out[dIdx + 1] = src.data[sIdx + 1];
        out[dIdx + 2] = src.data[sIdx + 2];
        out[dIdx + 3] = src.data[sIdx + 3];
      }
    }
  }

  return { width, height, data: out };
}

