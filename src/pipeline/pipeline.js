import { frameImage } from './framing.js';
import { windowFrame, reflection, glitch, heatmap } from './styles.js';
import { calcSize } from '../core/resizer.js';
/**
 * Declarative, composable ImageData / Canvas processing pipeline with Undo/Redo & JSON serialization.
 */

import {
  canvasToImageData,
  cloneImageData,
  imageDataToCanvas
} from './image-data.js';

import {
  addPadding,
  autoTrim,
  borderRadius,
  crop,
  cropToAspectRatio,
  dropShadow,
  flip,
  lensDistortion,
  perspectiveTransform,
  polaroidFrame,
  resize,
  rotate,
  rotate90,
  skew,
  splitImage,
  stitchImages
} from './geometry.js';

import {
  applyCubeLut,
  autoLevels,
  autoWhiteBalance,
  brightness,
  channelMixer,
  clahe,
  contrast,
  curves,
  dehaze,
  duotone,
  exposure,
  gamma,
  grayscale,
  highlightsShadows,
  hsl,
  invert,
  levels,
  posterize,
  saturation,
  sepia,
  temperature,
  threshold,
  tint,
  vibrance
} from './color.js';

import {
  bloom,
  censorRegion,
  chromaticAberration,
  colorBlindness,
  crtScanlines,
  deband,
  deblock,
  denoise,
  dither,
  emboss,
  filmGrain,
  filterPreset,
  gaussianBlur,
  halftone,
  highPass,
  motionBlur,
  pixelate,
  radialBlur,
  restoreScannedDoc,
  sobel,
  unsharpMask,
  vignette
} from './filters.js';

import {
  applyAlphaMask,
  blendImages,
  chromaKey,
  cleanTransparentPixels,
  dilateAlpha,
  erodeAlpha,
  exportAlphaMask,
  featherAlpha,
  invertAlpha,
  magicWand,
  premultiplyAlpha,
  removeWhiteBackground,
  replaceTransparency,
  strokeOutline
} from './transparency.js';

import {
  embedLsbWatermark,
  protectionBanner,
  watermarkExifStamp,
  watermarkLogo,
  watermarkQr,
  watermarkText,
  watermarkTiled
} from './watermark.js';

function pickNum(params, ...keys) {
  for (const k of keys) {
    if (params[k] !== undefined) return params[k];
  }
  return undefined;
}

const OPERATIONS = new Map([
  // Geometry
  ['frameImage', frameImage],
  ['resize', (img, p) => resize(img, p)],
  ['resizeWithin', (img, p) => {
    const { w, h } = calcSize(img.width, img.height, p.width, p.height);
    return resize(img, { width: w, height: h, mode: 'stretch' });
  }],
  ['crop', (img, p) => crop(img, p)],
  ['aspectRatio', (img, p) => cropToAspectRatio(img, p.ratio ?? p.aspect ?? '1:1', p)],
  ['cropToAspectRatio', (img, p) => cropToAspectRatio(img, p.ratio ?? p.aspect ?? '1:1', p)],
  ['rotate90', (img, p) => rotate90(img, pickNum(p, 'steps', 'value') ?? 1)],
  ['rotate', (img, p) => rotate(img, pickNum(p, 'angle', 'degrees', 'value') ?? 0, p)],
  ['flip', (img, p) => flip(img, p)],
  ['skew', (img, p) => skew(img, p)],
  ['perspective', (img, p) => perspectiveTransform(img, p.srcPoints ?? p.points, p)],
  ['perspectiveTransform', (img, p) => perspectiveTransform(img, p.srcPoints ?? p.points, p)],
  ['lensDistortion', (img, p) => lensDistortion(img, p)],
  ['autoTrim', (img, p) => autoTrim(img, p)],
  ['splitImage', (img, p) => splitImage(img, p)],
  ['stitchImages', (img, p) => stitchImages([img, ...(p.images || [])], p)],
  ['padding', (img, p) => addPadding(img, p)],
  ['addPadding', (img, p) => addPadding(img, p)],
  ['borderRadius', (img, p) => borderRadius(img, p)],
  ['polaroid', (img, p) => polaroidFrame(img, p)],
  ['polaroidFrame', (img, p) => polaroidFrame(img, p)],
  ['dropShadow', (img, p) => dropShadow(img, p)],

  // Color & Light
  ['clahe', clahe],
  ['brightness', (img, p) => brightness(img, pickNum(p, 'amount', 'value') ?? 0)],
  ['contrast', (img, p) => contrast(img, pickNum(p, 'amount', 'value') ?? 0)],
  ['saturation', (img, p) => saturation(img, pickNum(p, 'amount', 'value') ?? 0)],
  ['vibrance', (img, p) => vibrance(img, pickNum(p, 'amount', 'value') ?? 0)],
  ['temperature', (img, p) => temperature(img, pickNum(p, 'kelvin', 'amount', 'value') ?? 0)],
  ['tint', (img, p) => tint(img, pickNum(p, 'amount', 'value') ?? 0)],
  ['exposure', (img, p) => exposure(img, pickNum(p, 'ev', 'amount', 'value') ?? 0)],
  ['highlightsShadows', (img, p) => highlightsShadows(img, p)],
  ['gamma', (img, p) => gamma(img, pickNum(p, 'gamma', 'value') ?? 1)],
  ['curves', (img, p) => curves(img, p)],
  ['levels', (img, p) => levels(img, p)],
  ['autoLevels', (img, p) => autoLevels(img, p)],
  ['autoWhiteBalance', (img) => autoWhiteBalance(img)],
  ['hsl', (img, p) => hsl(img, p)],
  ['channelMixer', (img, p) => channelMixer(img, p.matrix)],
  ['grayscale', (img, p) => grayscale(img, p)],
  ['invert', (img) => invert(img)],
  ['posterize', (img, p) => posterize(img, pickNum(p, 'levels', 'value') ?? 4)],
  ['threshold', (img, p) => threshold(img, pickNum(p, 'cutoff', 'threshold', 'value') ?? 128)],
  ['sepia', (img, p) => sepia(img, pickNum(p, 'intensity', 'value') ?? 1)],
  ['duotone', (img, p) => duotone(img, p)],
  ['dehaze', (img, p) => dehaze(img, pickNum(p, 'amount', 'value') ?? 30)],
  ['lut', (img, p) => applyCubeLut(img, p.lut ?? p.cube, p)],
  ['applyCubeLut', (img, p) => applyCubeLut(img, p.lut ?? p.cube, p)],

  // Filters & Restoration
  ['windowFrame', windowFrame], ['reflection', reflection], ['glitch', glitch], ['heatmap', heatmap],
  ['blur', (img, p) => gaussianBlur(img, p)],
  ['gaussianBlur', (img, p) => gaussianBlur(img, p)],
  ['motionBlur', (img, p) => motionBlur(img, p)],
  ['radialBlur', (img, p) => radialBlur(img, p)],
  ['pixelate', (img, p) => pixelate(img, p)],
  ['censor', (img, p) => censorRegion(img, p)],
  ['censorRegion', (img, p) => censorRegion(img, p)],
  ['vignette', (img, p) => vignette(img, p)],
  ['privacyNoise', (img) => {
    const random = new Uint8Array(Math.min(65536, img.data.length));
    for (let start = 0; start < img.data.length; start += random.length) {
      crypto.getRandomValues(random);
      const end = Math.min(img.data.length, start + random.length);
      for (let i = start; i < end; i += 4) {
        if (!img.data[i + 3]) continue;
        for (let channel = 0; channel < 3; channel++) {
          img.data[i + channel] += (random[i - start + channel] & 1) ? 1 : -1;
        }
      }
    }
    return img;
  }],
  ['grain', (img, p) => filmGrain(img, p)],
  ['filmGrain', (img, p) => filmGrain(img, p)],
  ['chromaticAberration', (img, p) => chromaticAberration(img, p)],
  ['halftone', (img, p) => halftone(img, p)],
  ['dither', (img, p) => dither(img, p)],
  ['sobel', (img, p) => sobel(img, p)],
  ['emboss', (img, p) => emboss(img, p)],
  ['bloom', (img, p) => bloom(img, p)],
  ['crtScanlines', (img, p) => crtScanlines(img, p)],
  ['colorBlindness', (img, p) => colorBlindness(img, p.mode ?? p.kind ?? 'protanopia')],
  ['filterPreset', (img, p) => filterPreset(img, p.preset ?? p.name ?? 'cinematic')],
  ['sharpen', (img, p) => unsharpMask(img, p)],
  ['unsharpMask', (img, p) => unsharpMask(img, p)],
  ['highPass', (img, p) => highPass(img, p)],
  ['denoise', (img, p) => denoise(img, p)],
  ['deblock', (img, p) => deblock(img, p)],
  ['scanRestore', (img, p) => restoreScannedDoc(img, p)],
  ['restoreScannedDoc', (img, p) => restoreScannedDoc(img, p)],
  ['deband', (img, p) => deband(img, p)],

  // Transparency & Watermark
  ['chromaKey', (img, p) => chromaKey(img, p)],
  ['magicWand', (img, p) => magicWand(img, p)],
  ['removeWhiteBackground', (img, p) => removeWhiteBackground(img, p)],
  ['replaceTransparency', (img, p) => replaceTransparency(img, p)],
  ['invertAlpha', (img) => invertAlpha(img)],
  ['erode', (img, p) => erodeAlpha(img, p)],
  ['erodeAlpha', (img, p) => erodeAlpha(img, p)],
  ['dilate', (img, p) => dilateAlpha(img, p)],
  ['dilateAlpha', (img, p) => dilateAlpha(img, p)],
  ['feather', (img, p) => featherAlpha(img, p)],
  ['featherAlpha', (img, p) => featherAlpha(img, p)],
  ['strokeOutline', (img, p) => strokeOutline(img, p)],
  ['cleanTransparentPixels', (img) => cleanTransparentPixels(img)],
  ['exportAlphaMask', (img) => exportAlphaMask(img)],
  ['applyAlphaMask', (img, p) => applyAlphaMask(img, p.mask)],
  ['premultiplyAlpha', (img, p) => premultiplyAlpha(img, Boolean(p.unpremultiply))],
  ['blend', (img, p) => blendImages(img, p.overlay, p)],
  ['blendImages', (img, p) => blendImages(img, p.overlay, p)],
  ['watermarkText', (img, p) => watermarkText(img, p)],
  ['watermarkLogo', (img, p) => watermarkLogo(img, p.logo, p)],
  ['watermarkTiled', (img, p) => watermarkTiled(img, p)],
  ['watermarkQr', (img, p) => watermarkQr(img, p)],
  ['watermarkExifStamp', (img, p) => watermarkExifStamp(img, p)],
  ['protectionBanner', (img, p) => protectionBanner(img, p)],
  ['embedLsbWatermark', (img, p) => embedLsbWatermark(img, p.message ?? p.text ?? '')]
]);

/**
 * Register a custom pipeline operation globally.
 * @param {string} name
 * @param {(img: any, params: object) => any} handler
 */
export function registerOperation(name, handler) {
  if (!name || typeof handler !== 'function') {
    throw new Error('registerOperation requires a name and handler function');
  }
  OPERATIONS.set(name, handler);
}

/**
 * List all registered operation names.
 * @returns {string[]}
 */
export function getOperationNames() {
  return [...OPERATIONS.keys()];
}

function normalizeStepParams(step) {
  if (typeof step.params === 'object' && step.params !== null) {
    return step.params;
  }
  const copy = { ...step };
  delete copy.op;
  delete copy.type;
  delete copy.enabled;
  return copy;
}

/**
 * Execute a single declarative step on an ImageData object.
 */
export function executeStep(img, step) {
  if (!step) return img;
  if (typeof step === 'function') {
    return step(img);
  }
  if (step instanceof ImagePipeline) {
    return step.run(img);
  }
  if (step.enabled === false) {
    return img;
  }
  const opName = step.op || step.type;
  if (!opName) {
    throw new Error('Pipeline step must specify an "op" or "type" string, or be a function');
  }
  const handler = OPERATIONS.get(opName);
  if (!handler) {
    throw new Error(`Unknown pipeline operation: "${opName}"`);
  }
  const params = normalizeStepParams(step);
  return handler(img, params);
}

/**
 * Execute an array of declarative steps on an ImageData (or Canvas) input.
 */
export function runPipeline(input, steps = []) {
  const isCanvasInput = input && typeof input.getContext === 'function' && !input.data;
  let current = isCanvasInput ? canvasToImageData(input) : cloneImageData(input);

  for (const step of steps) {
    if (Array.isArray(current)) {
      current = current.map((tile) => executeStep(tile, step));
    } else {
      current = executeStep(current, step);
    }
  }
  return current;
}

/**
 * Functional left-to-right composition of ImageData transformation functions or declarative steps.
 */
export function compose(...steps) {
  return (img) => runPipeline(img, steps);
}

/**
 * Composable, stateful/declarative ImagePipeline with Undo/Redo step history and JSON serialization.
 */
export class ImagePipeline {
  constructor(initialSteps = []) {
    this._steps = [...initialSteps];
    this._undoStack = [];
    this._redoStack = [];
  }

  get steps() {
    return [...this._steps];
  }

  _recordMutation() {
    this._undoStack.push([...this._steps]);
    this._redoStack.length = 0;
  }

  /**
   * Append a declarative step object, function, or nested ImagePipeline.
   */
  add(step) {
    this._recordMutation();
    this._steps.push(step);
    return this;
  }

  /**
   * Append a named operation with parameters: pipeline.step('brightness', { amount: 25 }).
   */
  step(op, params = {}) {
    if (typeof params !== 'object' || params === null || Array.isArray(params)) {
      return this.add({ op, value: params });
    }
    return this.add({ op, ...params });
  }

  /**
   * Compose another pipeline or array of steps onto a new cloned ImagePipeline (immutable composition).
   */
  pipe(other) {
    const extra = other instanceof ImagePipeline
      ? other.steps
      : Array.isArray(other)
        ? other
        : [other];
    return new ImagePipeline([...this._steps, ...extra]);
  }

  /**
   * Undo last step mutation.
   */
  undo() {
    if (this._undoStack.length === 0) return false;
    this._redoStack.push([...this._steps]);
    this._steps = this._undoStack.pop();
    return true;
  }

  /**
   * Redo previously undone step mutation.
   */
  redo() {
    if (this._redoStack.length === 0) return false;
    this._undoStack.push([...this._steps]);
    this._steps = this._redoStack.pop();
    return true;
  }

  /**
   * Clear all steps (undoable).
   */
  clear() {
    this._recordMutation();
    this._steps = [];
    return this;
  }

  /**
   * Execute pipeline on an ImageData (or Canvas) and return processed ImageData (or ImageData[]).
   */
  run(input) {
    return runPipeline(input, this._steps);
  }

  /**
   * Execute pipeline and render output onto a Canvas (when running in a Canvas-capable environment).
   */
  runToCanvas(input) {
    const out = this.run(input);
    if (Array.isArray(out)) {
      return out.map((tile) => imageDataToCanvas(tile));
    }
    return imageDataToCanvas(out);
  }

  /**
   * Serialize declarative steps to a plain JSON-compatible recipe object.
   */
  toJSON() {
    const serializeStep = (s) => {
      if (s instanceof ImagePipeline) return s.toJSON().steps;
      if (typeof s === 'function') {
        throw new Error('Cannot JSON-serialize a raw function step; use registered named operations');
      }
      return { ...s };
    };
    return {
      version: 1,
      steps: this._steps.flatMap((s) => serializeStep(s))
    };
  }

  /**
   * Reconstruct an ImagePipeline from a serialized JSON object or string.
   */
  static fromJSON(json) {
    const parsed = typeof json === 'string' ? JSON.parse(json) : json;
    const steps = Array.isArray(parsed) ? parsed : (parsed?.steps || []);
    return new ImagePipeline(steps);
  }
}

/**
 * Convenience factory for creating an ImagePipeline.
 */
export function createPipeline(steps = []) {
  return new ImagePipeline(steps);
}
