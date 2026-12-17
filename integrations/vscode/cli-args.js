const SUPPORTED_FORMATS = Object.freeze(['webp', 'avif', 'jpeg', 'png', 'original']);

const FORMAT_ALIASES = Object.freeze({
  jpg: 'jpeg',
  jpeg: 'jpeg',
  png: 'png',
  webp: 'webp',
  avif: 'avif',
  original: 'original'
});

const DEFAULT_FORMAT = 'webp';
const DEFAULT_QUALITY = 82;
const DEFAULT_SUFFIX = '-otimizada';

/**
 * Normalize and validate an image format against formats supported by cli/pixlim-cli.js.
 */
function normalizeCliFormat(format) {
  if (format === undefined || format === null) {
    return DEFAULT_FORMAT;
  }
  const key = String(format).trim().toLowerCase();
  if (!key || !FORMAT_ALIASES[key]) {
    throw new Error(`Unsupported format: "${format}". Supported: ${SUPPORTED_FORMATS.join(', ')}`);
  }
  return FORMAT_ALIASES[key];
}

/**
 * Build the exact CLI argument array for cli/pixlim-cli.js from a file/folder path and extension config.
 */
function buildCliArgs(filePath, config = {}) {
  if (typeof filePath !== 'string' || !filePath.trim()) {
    throw new Error('filePath must be a non-empty string');
  }

  const format = normalizeCliFormat(config.format);

  const rawQuality = config.quality === undefined || config.quality === null ? DEFAULT_QUALITY : Number(config.quality);
  if (!Number.isFinite(rawQuality) || rawQuality < 1 || rawQuality > 100) {
    throw new Error(`Invalid quality: "${config.quality}". Expected a number between 1 and 100.`);
  }

  const args = [
    filePath,
    '--format',
    format,
    '--quality',
    String(Math.round(rawQuality))
  ];

  if (config.target !== undefined && config.target !== null && String(config.target).trim() !== '') {
    args.push('--target', String(config.target).trim());
  }

  if (config.preset !== undefined && config.preset !== null && String(config.preset).trim() !== '') {
    args.push('--preset', String(config.preset).trim());
  }

  if (config.maxWidth !== undefined && config.maxWidth !== null && Number(config.maxWidth) > 0) {
    args.push('--max-width', String(Math.round(Number(config.maxWidth))));
  }

  if (config.maxHeight !== undefined && config.maxHeight !== null && Number(config.maxHeight) > 0) {
    args.push('--max-height', String(Math.round(Number(config.maxHeight))));
  }

  const outDir = config.outDir ?? config.output;
  if (typeof outDir === 'string' && outDir.trim() !== '') {
    args.push('--output', outDir.trim());
  }

  if (typeof config.suffix === 'string' && config.suffix !== '' && config.suffix !== DEFAULT_SUFFIX) {
    args.push('--suffix', config.suffix);
  }

  if (config.overwrite === true) {
    args.push('--overwrite');
  }

  if (config.recursive === true) {
    args.push('--recursive');
  }

  if (config.dryRun === true) {
    args.push('--dry-run');
  }

  if (config.json === true) {
    args.push('--json');
  }

  return args;
}

module.exports = {
  SUPPORTED_FORMATS,
  FORMAT_ALIASES,
  DEFAULT_FORMAT,
  DEFAULT_QUALITY,
  DEFAULT_SUFFIX,
  normalizeCliFormat,
  buildCliArgs
};
