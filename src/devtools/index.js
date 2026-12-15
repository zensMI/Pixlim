export {
  generateSrcset,
  generatePictureTag,
  generateReactNextSnippet,
  generateAstroSnippet,
  generateCssImageSet,
  generateOpenGraphTags,
  generateFaviconManifestAndLinks,
  generateSvgPlaceholder
} from './markup-generators.js';

export {
  packMaxRects,
  generateSpritesheetCss,
  generateSpritesheetJson,
  sliceSpritesheetGrid,
  composeSpritesheetRgba
} from './spritesheet.js';

export {
  imageDataToAscii,
  imageDataToBraille,
  imageDataToCHeader,
  imageDataToPixelJson
} from './pixel-converters.js';

export {
  NETWORK_PROFILES,
  validatePerformanceBudget,
  simulateLcpImpact
} from './perf-budget.js';

export {
  DEFAULT_PIXLIM_CONFIG,
  convertSvgToJsx,
  convertSvgToVue,
  encodeBase64,
  decodeBase64,
  estimateCompressionSizes,
  loadPixlimConfig,
  serializePixlimConfig,
  parseHeadlessQueryParams
} from './svg-base64-config.js';
