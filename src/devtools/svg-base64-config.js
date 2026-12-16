import { EXTENDED_CODEC_FORMATS } from '../codecs/formats.js';

/**
 * SVG-to-JSX/Vue Converter, Standalone Base64 Helper, Compression Size Estimator,
 * and .pixlimrc.json Config Loader (Features 365, 368, 369, 370, 371).
 */

const SVG_ATTR_MAP = {
  class: 'className',
  for: 'htmlFor',
  tabindex: 'tabIndex',
  'stroke-width': 'strokeWidth',
  'stroke-linecap': 'strokeLinecap',
  'stroke-linejoin': 'strokeLinejoin',
  'stroke-dasharray': 'strokeDasharray',
  'stroke-dashoffset': 'strokeDashoffset',
  'stroke-miterlimit': 'strokeMiterlimit',
  'stroke-opacity': 'strokeOpacity',
  'fill-rule': 'fillRule',
  'fill-opacity': 'fillOpacity',
  'clip-path': 'clipPath',
  'clip-rule': 'clipRule',
  'font-family': 'fontFamily',
  'font-size': 'fontSize',
  'font-weight': 'fontWeight',
  'text-anchor': 'textAnchor',
  'stop-color': 'stopColor',
  'stop-opacity': 'stopOpacity',
  'xlink:href': 'xlinkHref',
  'xml:space': 'xmlSpace',
  'xmlns:xlink': 'xmlnsXlink'
};

function sanitizeSvg(svgString) {
  return String(svgString || '')
    .trim()
    .replace(/<\?xml[^>]*\?>\s*/gi, '')
    .replace(/<!DOCTYPE[^>]*>\s*/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');
}

function toCamelAttr(attrName) {
  if (SVG_ATTR_MAP[attrName]) return SVG_ATTR_MAP[attrName];
  if (attrName.startsWith('data-') || attrName.startsWith('aria-')) return attrName;
  return attrName.replace(/[:-]([a-z])/g, (_, ch) => ch.toUpperCase());
}

function inlineStyleToJsx(styleText) {
  const props = styleText
    .split(';')
    .map((decl) => decl.trim())
    .filter(Boolean)
    .map((decl) => {
      const colon = decl.indexOf(':');
      if (colon <= 0) return null;
      const rawProp = decl.slice(0, colon).trim();
      const rawVal = decl.slice(colon + 1).trim();
      const prop = rawProp.startsWith('--')
        ? `'${rawProp}'`
        : rawProp.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      return `${prop}: ${JSON.stringify(rawVal)}`;
    })
    .filter(Boolean);
  return `{{ ${props.join(', ')} }}`;
}

/**
 * Convert raw SVG markup into a React JSX or TypeScript TSX component (Feature 365).
 * @param {string} svgString
 * @param {{ componentName?: string, typescript?: boolean, memo?: boolean }} [options]
 * @returns {string}
 */
export function convertSvgToJsx(svgString, options = {}) {
  const { componentName = 'SvgIcon', typescript = false, memo = false } = options;
  let cleaned = sanitizeSvg(svgString);
  if (!cleaned.includes('<svg')) {
    throw new Error('SVG inválido: elemento <svg> não encontrado.');
  }

  // Convert hyphenated/colon attributes and inline style strings inside tags to JSX attributes
  cleaned = cleaned.replace(/<([a-zA-Z][\w:-]*)(\s[^>]*?)?(\/?)>/g, (_, tag, attrs = '', selfClose) => {
    const transformedAttrs = attrs.replace(
      /\s([a-zA-Z_:][\w:.-]*)=("[^"]*"|'[^']*')/g,
      (__, name, val) => {
        if (name === 'style') {
          return ` style=${inlineStyleToJsx(val.slice(1, -1))}`;
        }
        return ` ${toCamelAttr(name)}=${val}`;
      }
    );
    return `<${tag}${transformedAttrs}${selfClose}>`;
  });

  // Spread props on the root <svg>
  cleaned = cleaned.replace(/<svg(\s|>)/, '<svg {...props}$1');

  const safeName =
    String(componentName)
      .replace(/[^a-zA-Z0-9_$]/g, '')
      .replace(/^(\d)/, 'Icon$1') || 'SvgIcon';

  const propsSig = typescript ? '(props: React.SVGProps<SVGSVGElement>)' : '(props)';
  const importLine = typescript
    ? memo
      ? `import * as React from 'react';\n\n`
      : `import type * as React from 'react';\n\n`
    : memo
    ? `import * as React from 'react';\n\n`
    : '';

  if (memo) {
    return (
      `${importLine}const ${safeName} = React.memo(function ${safeName}${propsSig} {\n` +
      `  return (\n    ${cleaned}\n  );\n});\n\nexport default ${safeName};`
    );
  }

  return (
    `${importLine}export function ${safeName}${propsSig} {\n` +
    `  return (\n    ${cleaned}\n  );\n}`
  );
}

/**
 * Convert raw SVG markup into a Vue 3 Single File Component (Feature 365).
 * @param {string} svgString
 * @param {{ typescript?: boolean }} [options]
 * @returns {string}
 */
export function convertSvgToVue(svgString, options = {}) {
  const { typescript = false } = options;
  let cleaned = sanitizeSvg(svgString);
  if (!cleaned.includes('<svg')) {
    throw new Error('SVG inválido: elemento <svg> não encontrado.');
  }
  cleaned = cleaned.replace(/<svg(\s|>)/, '<svg v-bind="$attrs"$1');
  const langAttr = typescript ? ' lang="ts"' : '';

  return `<template>\n  ${cleaned}\n</template>\n\n<script setup${langAttr}>\ndefineOptions({ inheritAttrs: false });\n</script>`;
}

/**
 * Encode Uint8Array or UTF-8 string into Base64 and optional Data URI (Feature 368).
 * Works uniformly in Browser, Workers, and Node.js without external libraries.
 * @param {Uint8Array | ArrayBuffer | string} input
 * @param {string} [mimeType]
 * @returns {{ base64: string, dataUri: string | null, byteLength: number }}
 */
export function encodeBase64(input, mimeType) {
  let bytes;
  if (typeof input === 'string') {
    bytes = new TextEncoder().encode(input);
  } else if (input instanceof ArrayBuffer) {
    bytes = new Uint8Array(input);
  } else if (ArrayBuffer.isView(input)) {
    bytes = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  } else {
    throw new Error('Entrada inválida para encodeBase64.');
  }

  let base64;
  if (typeof Buffer !== 'undefined') {
    base64 = Buffer.from(bytes).toString('base64');
  } else {
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    base64 = btoa(binary);
  }

  return {
    base64,
    dataUri: mimeType ? `data:${mimeType};base64,${base64}` : null,
    byteLength: bytes.length
  };
}

/**
 * Parse a Data URI or raw Base64 string back into bytes and MIME metadata (Feature 368).
 * @param {string} input
 * @returns {{ bytes: Uint8Array, mimeType: string | null, base64: string }}
 */
export function decodeBase64(input) {
  const trimmed = String(input || '').trim();
  let mimeType = null;
  let b64 = trimmed;

  const match = /^data:([^;,]+)?(?:;charset=[^;,]+)?;base64,([\s\S]+)$/i.exec(trimmed);
  if (match) {
    mimeType = match[1] || 'application/octet-stream';
    b64 = match[2];
  }
  const cleanB64 = b64.replace(/\s+/g, '');

  let bytes;
  if (typeof Buffer !== 'undefined') {
    bytes = new Uint8Array(Buffer.from(cleanB64, 'base64'));
  } else {
    const bin = atob(cleanB64);
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
  }

  return { bytes, mimeType, base64: cleanB64 };
}

/**
 * Measure raw, Base64, and Gzip sizes using Web CompressionStream (available in modern browsers & Node 18+) (Feature 369).
 * @param {Uint8Array | string} input
 * @returns {Promise<{ rawBytes: number, base64Bytes: number, gzipBytes: number | null }>}
 */
export async function estimateCompressionSizes(input) {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  const { base64 } = encodeBase64(bytes);
  const base64Data = new TextEncoder().encode(base64);
  const [gzipBytes, brotliBytes, base64GzipBytes, base64BrotliBytes] = await Promise.all([
    compressedSize(bytes, 'gzip'), measureBrotli(bytes),
    compressedSize(base64Data, 'gzip'), measureBrotli(base64Data)
  ]);
  return { rawBytes: bytes.length, base64Bytes: base64.length, gzipBytes, brotliBytes, base64GzipBytes, base64BrotliBytes };
}

let brotliModule;

async function measureBrotli(bytes) {
  const native = await compressedSize(bytes, 'brotli');
  if (native !== null || typeof location === 'undefined') return native;
  try {
    brotliModule ??= (async () => {
      const module = await import('../../public/codecs/brotli/pkg.web/brotli_wasm.js');
      await module.default();
      return module;
    })();
    const codec = await brotliModule;
    return codec.compress(bytes, { quality: 6 }).length;
  } catch {
    brotliModule = undefined;
    return null;
  }
}

async function compressedSize(bytes, format) {
  if (typeof CompressionStream === 'undefined') return null;
  let compression;
  try {
    compression = new CompressionStream(format);
  } catch {
    return null;
  }
  const compressed = new Blob([bytes]).stream().pipeThrough(compression);
  return (await new Response(compressed).arrayBuffer()).byteLength;
}

export const DEFAULT_PIXLIM_CONFIG = Object.freeze({
  $schema: 'https://pixlim.local/schema/v1.json',
  version: 1,
  format: 'webp',
  quality: 0.85,
  maxWidth: null,
  maxHeight: null,
  maxBytes: null,
  preset: null,
  stripMetadata: true,
  renamePattern: '{name}-otimizada',
  performanceBudget: {
    maxPageBytes: 512000,
    maxImageBytes: 153600
  }
});

const ALLOWED_CONFIG_FORMATS = new Set([
  'webp', 'avif', 'jpeg', 'png', 'original', 'smart',
  ...EXTENDED_CODEC_FORMATS.filter(({ decodeOnly, id }) => !decodeOnly && id !== 'png32').map(({ id }) => id)
]);

/**
 * Load, validate, and normalize a `.pixlimrc.json` configuration object or JSON string (Feature 370).
 * @param {string | Record<string, any>} raw
 */
export function loadPixlimConfig(raw) {
  const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Configuração .pixlimrc.json inválida.');
  }

  const format = String(parsed.format ?? DEFAULT_PIXLIM_CONFIG.format).toLowerCase();
  if (!ALLOWED_CONFIG_FORMATS.has(format)) {
    throw new Error(`Formato inválido em .pixlimrc.json: ${format}`);
  }

  const quality = parsed.quality == null ? DEFAULT_PIXLIM_CONFIG.quality : validateNumber(parsed.quality, 'quality', 0, 1);
  const maxWidth = parsed.maxWidth == null ? null : Math.round(validateNumber(parsed.maxWidth, 'maxWidth', 1, 8192));
  const maxHeight = parsed.maxHeight == null ? null : Math.round(validateNumber(parsed.maxHeight, 'maxHeight', 1, 8192));
  const maxBytes = parsed.maxBytes == null ? null : Math.round(validateNumber(parsed.maxBytes, 'maxBytes', 1, 50 * 1024 * 1024));
  const mode = parsed.mode ?? (parsed.preset ? 'preset' : maxBytes ? 'target' : maxWidth || maxHeight ? 'dimension' : 'quality');
  if (!['target', 'dimension', 'quality', 'preset'].includes(mode)) throw new Error('Modo de compressão inválido.');
  if (parsed.version !== undefined && Number(parsed.version) !== 1) throw new Error('Versão de configuração incompatível.');
  const rotation = Number(parsed.rotation ?? 0);
  if (![0, 90, 180, 270].includes(rotation)) throw new Error('Rotação inválida na configuração.');

  return {
    ...DEFAULT_PIXLIM_CONFIG,
    mode, format,
    ...(mode === 'dimension' && parsed.layout ? { layout: validateLayout(parsed.layout) } : {}),
    quality,
    maxWidth,
    maxHeight,
    maxBytes,
    preset: parsed.preset ? String(parsed.preset).slice(0, 120) : null,
    presetVariant: parsed.presetVariant ? String(parsed.presetVariant).slice(0, 120) : null,
    overridePresetFormat: parsed.overridePresetFormat === true,
    rotation,
    cropRatio: ['1:1', '4:5', '16:9', '9:16'].includes(parsed.cropRatio) ? parsed.cropRatio : '',
    imageEffect: ['autoLevels', 'autoWhiteBalance', 'grayscale', 'unsharpMask', 'denoise', 'removeWhiteBackground']
      .includes(parsed.imageEffect) ? parsed.imageEffect : '',
    watermark: typeof parsed.watermark === 'string' ? parsed.watermark.slice(0, 120) : '',
    effort: Math.round(validateNumber(parsed.effort ?? 3, 'effort', 0, 9)),
    priority: validateNumber(parsed.priority ?? 0.25, 'priority', 0, 0.95),
    backgroundColor: /^#[a-f\d]{6}$/i.test(parsed.backgroundColor ?? '') ? parsed.backgroundColor : '#ffffff',
    stripMetadata: parsed.stripMetadata !== undefined ? Boolean(parsed.stripMetadata) : true,
    renamePattern: parsed.renamePattern === '{name}' ? '{name}' : DEFAULT_PIXLIM_CONFIG.renamePattern,
    performanceBudget: {
      maxPageBytes: validateNumber(parsed.performanceBudget?.maxPageBytes ??
        DEFAULT_PIXLIM_CONFIG.performanceBudget.maxPageBytes, 'maxPageBytes', 1, Number.MAX_SAFE_INTEGER),
      maxImageBytes: validateNumber(parsed.performanceBudget?.maxImageBytes ??
        DEFAULT_PIXLIM_CONFIG.performanceBudget.maxImageBytes, 'maxImageBytes', 1, Number.MAX_SAFE_INTEGER)
    }
  };
}

function validateNumber(value, field, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < min || number > max) {
    throw new Error(`Valor inválido em ${field}.`);
  }
  return number;
}

/**
 * Serialize a Pixlim config object into formatted `.pixlimrc.json` text.
 * @param {Record<string, any>} config
 * @returns {string}
 */
export function serializePixlimConfig(config) {
  const normalized = loadPixlimConfig(config);
  return JSON.stringify(normalized, null, 2);
}

/**
 * Parse URL query parameters for team/headless presets (Feature 371, e.g. `?preset=shopify-product&format=webp&quality=0.8`).
 * @param {string} searchOrUrl
 */
export function parseHeadlessQueryParams(searchOrUrl) {
  const query = searchOrUrl.includes('?') ? searchOrUrl.slice(searchOrUrl.indexOf('?')) : searchOrUrl;
  const params = new URLSearchParams(query);
  const partial = {};
  if (params.has('preset')) partial.preset = params.get('preset');
  if (params.has('variant')) partial.presetVariant = params.get('variant');
  if (params.has('format')) partial.format = params.get('format');
  if (params.has('quality')) partial.quality = Number(params.get('quality'));
  if (params.has('maxWidth')) partial.maxWidth = Number(params.get('maxWidth'));
  if (params.has('maxHeight')) partial.maxHeight = Number(params.get('maxHeight'));
  if (params.has('maxBytes')) partial.maxBytes = Number(params.get('maxBytes'));
  return partial;
}

function validateLayout(input) {
  const layout = {};
  const choices = {
    kind: ['box','longEdge','shortEdge','percent','megapixels','power','original'],
    mode: ['contain','cover','stretch','pad'],
    unit: ['px','cm','mm','in','percent'],
    axis: ['width','height'],
    interpolation: ['bilinear','bicubic','nearest','lanczos3'],
    dpi: [150,300,600],
    frame: ['', 'photo', 'gallery'],
    background: ['', 'blur','solid','linear','radial','checker','grid','texture']
  };
  for (const [field, values] of Object.entries(choices)) {
    if (!values.includes(input[field])) throw new Error('Opção de dimensões inválida em ' + field);
    layout[field] = input[field];
  }
  for (const field of ['width','height','value','onlyIfLargerThan','padding','border','blur','radius','offsetX','offsetY']) {
    const min = field.startsWith('offset') ? -8192 : 0;
    const n = validateNumber(input[field],field,min,1e7);
    layout[field] = ['width','height','value'].includes(field) ? n : Math.round(n);
  }
  if (layout.kind === 'percent') validateNumber(layout.value,'percent',1,400);
  if (layout.kind === 'megapixels') validateNumber(layout.value,'megapixels',.001,64);
  if (['longEdge','shortEdge'].includes(layout.kind)) validateNumber(layout.value,'edge',1,16384);
  for (const field of ['lock','percentPadding','shadow']) layout[field] = input[field] === true;
  for (const field of ['color','endColor','frameColor','shadowColor']) {
    if (!/^#[0-9a-f]{6}$/i.test(input[field])) throw new Error('Cor inválida em ' + field);
    layout[field] = input[field];
  }
  layout.caption = String(input.caption || '').slice(0,160);
  return layout;
}
