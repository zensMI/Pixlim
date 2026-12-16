import { loadPixlimConfig, parseHeadlessQueryParams } from '../devtools/svg-base64-config.js';
import { getBuiltInPreset } from '../presets/platforms.js';

const NATIVE_FORMATS = new Set(['webp', 'avif', 'jpeg', 'png']);

export function toRequestedFormat(format) {
  return NATIVE_FORMATS.has(format) ? `image/${format}` : format;
}

export function readProjectConfig(input) {
  const config = loadPixlimConfig(input);
  if (!config.stripMetadata) throw new Error('O Pixlim sempre remove os metadados da imagem ao converter.');
  if (config.preset === 'ecommerce') config.preset = 'shopify-product';
  return config;
}

export function readQueryConfig(query) {
  const params = parseHeadlessQueryParams(query);
  if (!Object.keys(params).length) return null;
  return readProjectConfig({ ...params, overridePresetFormat: Boolean(params.preset && params.format) });
}

export function projectJob(config, originalType) {
  let requestedFormat = toRequestedFormat(config.format);
  if (requestedFormat === 'original' && originalType === 'image/gif') requestedFormat = 'gif';
  const steps = [];
  if (config.cropRatio) steps.push({ op: 'cropToAspectRatio', ratio: config.cropRatio });
  if (config.imageEffect) steps.push({ op: config.imageEffect });
  if (config.watermark.trim()) steps.push({ op: 'watermarkText', text: config.watermark.trim() });
  const options = {
    ...(config.layout ? { layout: config.layout } : {}),
    requestedFormat, originalType, quality: config.quality, maxQuality: config.quality,
    maxW: config.maxWidth ?? undefined,
    maxH: config.maxHeight ?? undefined,
    targetBytes: config.maxBytes ?? 300 * 1024,
    effort: config.effort, minQuality: config.priority, rotation: config.rotation, steps,
    backgroundColor: config.backgroundColor
  };
  if (config.mode === 'preset') {
    const preset = getBuiltInPreset(config.preset);
    if (!preset) throw new Error('Preset integrado desconhecido.');
    const variant = preset.variants?.find(({ id }) => id === config.presetVariant);
    if (config.presetVariant && !variant) throw new Error('Variação de preset desconhecida.');
    options.preset = {
      ...preset, ...variant, outputOverride: config.overridePresetFormat ? requestedFormat : undefined,
      pack: !variant && ['favicon-pack', 'twitch-emotes'].includes(preset.id)
    };
  }
  return { mode: config.mode, options };
}
