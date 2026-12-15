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
  let gzipBytes = null;

  if (typeof CompressionStream !== 'undefined') {
    const cs = new CompressionStream('gzip');
    const writer = cs.writable.getWriter();
    writer.write(bytes);
    writer.close();
    const compressedBuf = await new Response(cs.readable).arrayBuffer();
    gzipBytes = compressedBuf.byteLength;
  }

  return {
    rawBytes: bytes.length,
    base64Bytes: base64.length,
    gzipBytes
  };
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

const ALLOWED_CONFIG_FORMATS = new Set(['webp', 'avif', 'jpeg', 'png', 'original']);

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

  const quality =
    parsed.quality == null
      ? DEFAULT_PIXLIM_CONFIG.quality
      : Math.min(1, Math.max(0.05, Number(parsed.quality)));
  if (Number.isNaN(quality)) {
    throw new Error('Valor de quality inválido em .pixlimrc.json.');
  }

  const maxWidth = parsed.maxWidth == null ? null : Math.max(1, Math.round(Number(parsed.maxWidth)));
  const maxHeight = parsed.maxHeight == null ? null : Math.max(1, Math.round(Number(parsed.maxHeight)));
  const maxBytes = parsed.maxBytes == null ? null : Math.max(1024, Math.round(Number(parsed.maxBytes)));

  return {
    ...DEFAULT_PIXLIM_CONFIG,
    version: Number(parsed.version || 1),
    format,
    quality,
    maxWidth,
    maxHeight,
    maxBytes,
    preset: parsed.preset ? String(parsed.preset) : null,
    stripMetadata: parsed.stripMetadata !== undefined ? Boolean(parsed.stripMetadata) : true,
    renamePattern: String(parsed.renamePattern || DEFAULT_PIXLIM_CONFIG.renamePattern),
    performanceBudget: {
      maxPageBytes: Number(
        parsed.performanceBudget?.maxPageBytes ?? DEFAULT_PIXLIM_CONFIG.performanceBudget.maxPageBytes
      ),
      maxImageBytes: Number(
        parsed.performanceBudget?.maxImageBytes ?? DEFAULT_PIXLIM_CONFIG.performanceBudget.maxImageBytes
      )
    }
  };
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
  if (params.has('format')) partial.format = params.get('format');
  if (params.has('quality')) partial.quality = Number(params.get('quality'));
  if (params.has('maxWidth')) partial.maxWidth = Number(params.get('maxWidth'));
  if (params.has('maxHeight')) partial.maxHeight = Number(params.get('maxHeight'));
  if (params.has('maxBytes')) partial.maxBytes = Number(params.get('maxBytes'));
  return partial;
}
