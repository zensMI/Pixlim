export {
  DEFAULT_AI_MODELS,
  ModelCacheManager,
  defaultModelCache
} from './model-cache.js';

export {
  detectAICapabilities,
  AIRuntimeRegistry,
  createOnnxSessionAdapter,
  defaultAIRuntime
} from './runtime.js';

export {
  computeBlurScore,
  classifyScene,
  classifySceneHeuristic,
  detectSmartCrop,
  detectSmartCropHeuristic,
  removeBackground,
  removeBackgroundHeuristic,
  detectQRAndBarcode,
  detectQRAndBarcodeHeuristic,
  suggestAltTextAndFilename,
  suggestAltTextAndFilenameHeuristic
} from './vision.js';
