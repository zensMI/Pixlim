/**
 * HTML, React/Next.js, Astro, CSS, Open Graph, Favicon, and SVG placeholder generators (Module 15).
 */

function escapeAttr(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeCssString(value) {
  return String(value ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '');
}

/**
 * Generate a responsive srcset string for a base path and width breakpoints.
 * @param {string} basePath - Base path without extension or width suffix (e.g. '/images/hero')
 * @param {number[]} [widths]
 * @param {string} [ext]
 * @returns {string}
 */
export function generateSrcset(basePath, widths = [400, 800, 1200, 1600], ext = 'webp') {
  const cleanBase = String(basePath).replace(/\.[^./]+$/, '');
  const cleanExt = String(ext).replace(/^\./, '');
  return widths
    .slice()
    .sort((a, b) => a - b)
    .map((w) => `${cleanBase}-${w}w.${cleanExt} ${w}w`)
    .join(', ');
}

/**
 * Generate an HTML <picture> element with <source> tags for modern formats and fallback <img>.
 * @param {Object} opts
 * @param {string} opts.basePath
 * @param {number[]} [opts.widths]
 * @param {string[]} [opts.formats]
 * @param {string} [opts.fallbackFormat]
 * @param {string} [opts.alt]
 * @param {number} [opts.width]
 * @param {number} [opts.height]
 * @param {string} [opts.sizes]
 * @param {string} [opts.className]
 * @param {'lazy'|'eager'} [opts.loading]
 * @param {'async'|'sync'|'auto'} [opts.decoding]
 * @returns {string}
 */
export function generatePictureTag(opts) {
  const {
    basePath,
    widths = [400, 800, 1200, 1600],
    formats = ['avif', 'webp'],
    fallbackFormat = 'jpeg',
    alt = '',
    width,
    height,
    sizes = '(max-width: 768px) 100vw, 1200px',
    className,
    loading = 'lazy',
    decoding = 'async'
  } = opts;

  const cleanBase = String(basePath).replace(/\.[^./]+$/, '');
  const maxWidth = Math.max(...widths);
  const sources = formats.map((fmt) => {
    const mime = fmt === 'jpg' ? 'jpeg' : fmt;
    const srcset = generateSrcset(cleanBase, widths, fmt);
    return `  <source type="image/${escapeAttr(mime)}" srcset="${escapeAttr(srcset)}" sizes="${escapeAttr(sizes)}">`;
  });

  const imgAttrs = [
    `src="${escapeAttr(`${cleanBase}-${maxWidth}w.${fallbackFormat}`)}"`,
    `srcset="${escapeAttr(generateSrcset(cleanBase, widths, fallbackFormat))}"`,
    `sizes="${escapeAttr(sizes)}"`,
    `alt="${escapeAttr(alt)}"`
  ];
  if (width) imgAttrs.push(`width="${Number(width)}"`);
  if (height) imgAttrs.push(`height="${Number(height)}"`);
  if (className) imgAttrs.push(`class="${escapeAttr(className)}"`);
  if (loading) imgAttrs.push(`loading="${escapeAttr(loading)}"`);
  if (decoding) imgAttrs.push(`decoding="${escapeAttr(decoding)}"`);

  return `<picture>\n${sources.join('\n')}\n  <img ${imgAttrs.join(' ')}>\n</picture>`;
}

/**
 * Generate a Next.js / React <Image> snippet with explicit width and height to prevent CLS.
 * @param {Object} opts
 * @param {string} opts.src
 * @param {string} [opts.alt]
 * @param {number} opts.width
 * @param {number} opts.height
 * @param {boolean} [opts.priority]
 * @param {string} [opts.sizes]
 * @param {number} [opts.quality]
 * @param {string} [opts.className]
 * @returns {string}
 */
export function generateReactNextSnippet(opts) {
  const {
    src,
    alt = '',
    width,
    height,
    priority = false,
    sizes = '(max-width: 768px) 100vw, 1200px',
    quality = 85,
    className,
    component = false
  } = opts;

  const props = [
    `  src="${escapeAttr(src)}"`,
    `  alt="${escapeAttr(alt)}"`,
    `  width={${Number(width)}}`,
    `  height={${Number(height)}}`,
    `  sizes="${escapeAttr(sizes)}"`,
    `  quality={${Number(quality)}}`
  ];
  if (priority) props.push('  priority');
  if (className) props.push(`  className="${escapeAttr(className)}"`);

  const image = `<Image\n${props.join('\n')}\n/>`;
  return `import Image from 'next/image';\n\n${component ? `export default function Imagem() {\n  return (\n${image.split('\n').map((line) => `    ${line}`).join('\n')}\n  );\n}` : image}`;
}

/**
 * Generate an Astro <Picture> component snippet.
 * @param {Object} opts
 * @param {string} opts.src
 * @param {string} [opts.alt]
 * @param {number[]} [opts.widths]
 * @param {string[]} [opts.formats]
 * @param {number} opts.width
 * @param {number} opts.height
 * @param {string} [opts.sizes]
 * @param {string} [opts.className]
 * @returns {string}
 */
export function generateAstroSnippet(opts) {
  const {
    src,
    alt = '',
    widths = [400, 800, 1200],
    formats = ['avif', 'webp'],
    width,
    height,
    sizes = '(max-width: 768px) 100vw, 1200px',
    className,
    localImport = false
  } = opts;

  const attrs = [
    localImport ? '  src={source}' : `  src="${escapeAttr(src)}"`,
    `  widths={[${widths.join(', ')}]}`,
    `  formats={[${formats.map((f) => `'${f}'`).join(', ')}]}`,
    `  sizes="${escapeAttr(sizes)}"`,
    `  width={${Number(width)}}`,
    `  height={${Number(height)}}`,
    `  alt="${escapeAttr(alt)}"`
  ];
  if (className) attrs.push(`  class="${escapeAttr(className)}"`);

  return `---\nimport { Picture } from 'astro:assets';${localImport ? `\nimport source from ${JSON.stringify(src)};` : ''}\n---\n\n<Picture\n${attrs.join('\n')}\n/>`;
}

/**
 * Generate CSS image-set() rule for responsive backgrounds.
 * @param {Object} opts
 * @param {string} [opts.selector]
 * @param {Array<{ url: string, descriptor?: string, type?: string }>} opts.variants
 * @param {string} [opts.fallbackUrl]
 * @returns {string}
 */
export function generateCssImageSet({ selector = '.hero-bg', variants = [], fallbackUrl }) {
  const entries = variants.map((v) => {
    const parts = [`url("${escapeCssString(v.url)}")`];
    if (v.descriptor) parts.push(v.descriptor);
    if (v.type) parts.push(`type("${escapeCssString(v.type)}")`);
    return `    ${parts.join(' ')}`;
  });

  const fallback = fallbackUrl || variants[variants.length - 1]?.url || '';
  const lines = [`${selector} {`];
  if (fallback) {
    lines.push(`  background-image: url("${escapeCssString(fallback)}");`);
  }
  lines.push('  background-image: image-set(');
  lines.push(entries.join(',\n'));
  lines.push('  );');
  lines.push('}');
  return lines.join('\n');
}

/**
 * Generate complete Open Graph + Twitter Card meta tags (Feature 367).
 * @param {Object} opts
 */
export function generateOpenGraphTags(opts) {
  const {
    title,
    description = '',
    url = '',
    imageUrl,
    imageWidth = 1200,
    imageHeight = 630,
    siteName = '',
    twitterCard = 'summary_large_image'
  } = opts;

  const tags = [
    `<meta property="og:type" content="website">`,
    `<meta property="og:title" content="${escapeAttr(title)}">`,
    `<meta property="og:description" content="${escapeAttr(description)}">`,
    `<meta property="og:image" content="${escapeAttr(imageUrl)}">`,
    `<meta property="og:image:width" content="${Number(imageWidth)}">`,
    `<meta property="og:image:height" content="${Number(imageHeight)}">`
  ];
  if (url) tags.push(`<meta property="og:url" content="${escapeAttr(url)}">`);
  if (siteName) tags.push(`<meta property="og:site_name" content="${escapeAttr(siteName)}">`);

  tags.push(
    `<meta name="twitter:card" content="${escapeAttr(twitterCard)}">`,
    `<meta name="twitter:title" content="${escapeAttr(title)}">`,
    `<meta name="twitter:description" content="${escapeAttr(description)}">`,
    `<meta name="twitter:image" content="${escapeAttr(imageUrl)}">`
  );
  return tags.join('\n');
}

/**
 * Generate manifest.json and HTML <link rel="icon"> tags for Favicon Pack (Feature 360).
 * @param {Object} [opts]
 */
export function generateFaviconManifestAndLinks(opts = {}) {
  const {
    appName = 'My App',
    shortName = 'App',
    themeColor = '#0f172a',
    backgroundColor = '#0f172a',
    basePath = '/icons',
    manifestPath = '/manifest.json',
    iconPurpose = 'any maskable'
  } = opts;

  const cleanBase = basePath.replace(/\/+$/, '');
  const manifest = {
    name: appName,
    short_name: shortName,
    theme_color: themeColor,
    background_color: backgroundColor,
    display: 'standalone',
    icons: [
      { src: `${cleanBase}/pwa-192.png`, sizes: '192x192', type: 'image/png' },
      { src: `${cleanBase}/pwa-512.png`, sizes: '512x512', type: 'image/png', purpose: iconPurpose }
    ]
  };

  const safeBase = escapeAttr(cleanBase);
  const htmlLinks = [
    `<link rel="icon" type="image/png" sizes="16x16" href="${safeBase}/favicon-16.png">`,
    `<link rel="icon" type="image/png" sizes="32x32" href="${safeBase}/favicon-32.png">`,
    `<link rel="icon" type="image/png" sizes="48x48" href="${safeBase}/favicon-48.png">`,
    `<link rel="apple-touch-icon" sizes="180x180" href="${safeBase}/apple-touch-icon.png">`,
    `<link rel="manifest" href="${escapeAttr(manifestPath)}">`,
    `<meta name="theme-color" content="${escapeAttr(themeColor)}">`
  ].join('\n');

  return {
    manifest,
    manifestJson: JSON.stringify(manifest, null, 2),
    htmlLinks
  };
}

/**
 * Generate minimalist SVG placeholder (gradient or geometric) (Feature 363).
 * @param {Object} [opts]
 */
export function generateSvgPlaceholder(opts = {}) {
  const {
    colors = ['#1e293b', '#334155'],
    shape = 'gradient'
  } = opts;
  const width = Math.max(1, Math.round(Number(opts.width) || 800));
  const height = Math.max(1, Math.round(Number(opts.height) || 600));
  const c1 = colors[0] || '#1e293b';
  const c2 = colors[1] || c1;

  if (shape === 'geometric') {
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">` +
      `<rect width="${width}" height="${height}" fill="${escapeAttr(c1)}"/>` +
      `<circle cx="${Math.round(width * 0.35)}" cy="${Math.round(height * 0.4)}" r="${Math.round(Math.min(width, height) * 0.25)}" fill="${escapeAttr(c2)}" opacity="0.6"/>` +
      `<polygon points="0,${height} ${Math.round(width * 0.6)},${Math.round(height * 0.5)} ${width},${height}" fill="${escapeAttr(c2)}" opacity="0.35"/>` +
      `</svg>`
    );
  }

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0%" stop-color="${escapeAttr(c1)}"/>` +
    `<stop offset="100%" stop-color="${escapeAttr(c2)}"/>` +
    `</linearGradient></defs>` +
    `<rect width="${width}" height="${height}" fill="url(#g)"/>` +
    `</svg>`
  );
}

export function generateImageMap({ src, dimensions, areas, alt = '' }) {
  const { width, height } = dimensions;
  const shapes = { rect: 4, circle: 3, poly: 6 };
  const markup = [];
  if (!areas.length || areas.length > 50) throw new Error('Informe de 1 a 50 áreas.');

  for (const [index, { shape, coords, href, label }] of areas.entries()) {
    const expected = shapes[shape];
    const region = index + 1;
    if (!Object.hasOwn(shapes, shape) || !label || coords.some((point) => !Number.isInteger(point) || point < 0) ||
        (shape === 'poly' ? coords.length < expected || coords.length % 2 !== 0 : coords.length !== expected)) {
      throw new Error(`Área ${region}: forma, coordenadas ou texto alternativo inválido.`);
    }

    const outside = shape === 'circle'
      ? coords[2] === 0 || coords[0] - coords[2] < 0 || coords[1] - coords[2] < 0 ||
        coords[0] + coords[2] > width || coords[1] + coords[2] > height
      : coords.some((point, i) => point > (i % 2 === 0 ? width : height));
    if (outside || (shape === 'rect' && (coords[0] >= coords[2] || coords[1] >= coords[3]))) {
      throw new Error(`Área ${region}: as coordenadas precisam caber na imagem de ${width} × ${height} px.`);
    }

    let url;
    try {
      url = new URL(href, 'https://example.com/');
    } catch {
      throw new Error(`Área ${region}: endereço de destino inválido.`);
    }
    if (!href || !['https:', 'http:'].includes(url.protocol)) {
      throw new Error(`Área ${region}: use um link HTTP, HTTPS ou um caminho relativo.`);
    }
    markup.push(`  <area shape="${shape}" coords="${coords.join(',')}" href="${escapeAttr(href)}" alt="${escapeAttr(label)}">`);
  }

  return [
    `<img src="${escapeAttr(src)}" width="${width}" height="${height}" alt="${escapeAttr(alt)}" usemap="#pixlim-mapa">`,
    '<map name="pixlim-mapa">',
    ...markup,
    '</map>'
  ].join('\n');
}
