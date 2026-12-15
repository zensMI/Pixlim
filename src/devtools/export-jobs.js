import { canvasToBlob, createCanvas, renderImage } from '../core/compressor.js';
import { decodeImage } from '../core/decoder.js';
import { processImage } from '../core/process-image.js';
import { createZipBlob } from '../core/zip.js';
import { extractDominantPalette, paletteToCSS } from '../analysis/color.js';
import {
  generateAstroSnippet, generateCssImageSet, generateImageMap, generateOpenGraphTags, generatePictureTag,
  generateReactNextSnippet, generateSvgPlaceholder
} from './markup-generators.js';
import { imageDataToAscii, imageDataToBraille, imageDataToCHeader, imageDataToPixelJson } from './pixel-converters.js';
import {
  generateSpritesheetCss, generateSpritesheetJson, packMaxRects, sliceSpritesheetGrid
} from './spritesheet.js';
import { estimateCompressionSizes } from './svg-base64-config.js';

const MAX_ATLAS = 4096;
const text = (code, type = 'text/plain') => new Blob([code], { type });
const json = (value) => text(JSON.stringify(value, null, 2), 'application/json');

export async function runExportJob({ kind, files, settings }) {
  if (kind === 'atlas') return packAtlas(files);
  if (kind === 'embedded') {
    const { optimizeInlineImages } = await import('./inline-images.js');
    const result = await optimizeInlineImages(files[0], settings);
    return { ...result, summary: `${result.optimized} de ${result.detected} imagens otimizadas · ${result.bytesSaved} bytes economizados.` };
  }
  if (kind === 'size-report') return measureFile(files[0]);
  const { bitmap } = await decodeImage(files[0]);
  try {
    switch (kind) {
      case 'responsive': return await responsiveExport(bitmap, settings);
      case 'slice': return await sliceAtlas(bitmap, settings);
      case 'map': {
        const areas = settings.areas.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => {
          const [shape, list, href, label] = line.split('|').map((part) => part.trim());
          const coords = (list ?? '').split(',').map((point) => point.trim() ? Number(point) : NaN);
          return { shape, coords, href, label };
        });
        const src = `./${encodeURIComponent(files[0].name)}`;
        return codeFile('mapa.html', generateImageMap({ src, dimensions: bitmap, areas, alt: settings.alt }), 'text/html');
      }
      case 'code': return await exportImageCode(bitmap, files[0], settings.format);
      default: throw new Error('Ferramenta desconhecida.');
    }
  } finally {
    bitmap.close();
  }
}

async function responsiveExport(bitmap, { widths, avif, alt }) {
  const actualWidths = [...new Set(widths.map((width) => Math.min(bitmap.width, width)))].sort((a, b) => a - b);
  const entries = [];
  const modern = avif ? ['avif', 'webp'] : ['webp'];
  let largest;
  for (const width of actualWidths) {
    for (const format of [...modern, 'jpeg']) {
      const output = await processImage(bitmap, 'dimension', {
        requestedFormat: format === 'avif' ? 'avif-wasm' : `image/${format}`,
        maxW: width, maxH: bitmap.height, quality: 0.82
      });
      if (output.format !== `image/${format}`) throw new Error(`O codificador ${format.toUpperCase()} está indisponível.`);
      const entry = { name: `images/imagem-${output.width}w.${format}`, data: output.blob };
      entries.push(entry);
      if (format === 'jpeg') largest = { width: output.width, height: output.height, path: entry.name };
    }
  }
  const basePath = './images/imagem';
  const sizes = `(max-width: ${largest.width}px) 100vw, ${largest.width}px`;
  const attributes = { alt, width: largest.width, height: largest.height, sizes };
  const picture = generatePictureTag({ ...attributes, basePath, widths: actualWidths, formats: modern });
  const react = generateReactNextSnippet({ ...attributes, src: `/${largest.path}`, component: true });
  const astro = generateAstroSnippet({
    ...attributes, src: `./${largest.path}`, localImport: true, widths: actualWidths, formats: modern
  });
  const css = generateCssImageSet({
    fallbackUrl: `./${largest.path}`,
    variants: actualWidths.flatMap((width) => [...modern, 'jpeg'].map((format) => ({
      url: `${basePath}-${width}w.${format}`, type: `image/${format}`,
      descriptor: `${Number((width / actualWidths[0]).toFixed(4))}x`
    })))
  });
  entries.push(
    { name: 'picture.html', data: text(picture, 'text/html') },
    { name: 'Imagem.tsx', data: text(react) },
    { name: 'Imagem.astro', data: text(astro) },
    { name: 'responsive.css', data: text(css, 'text/css') }
  );
  return {
    filename: 'pixlim-responsivo.zip', blob: await createZipBlob(entries),
    code: picture, snippets: { html: picture, next: react, astro, css }
  };
}

async function packAtlas(files) {
  const sprites = [];
  let pixelCount = 0;
  try {
    for (const [index, file] of files.entries()) {
      const { bitmap } = await decodeImage(file);
      pixelCount += bitmap.width * bitmap.height;
      if (bitmap.width >= MAX_ATLAS || bitmap.height >= MAX_ATLAS || pixelCount > MAX_ATLAS ** 2) {
        bitmap.close();
        throw new Error('Os sprites excedem a área de 4096 × 4096 do atlas.');
      }
      const name = file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '-');
      sprites.push({ bitmap, id: `${name || 'sprite'}-${index + 1}`, width: bitmap.width, height: bitmap.height });
    }
    const packed = packMaxRects(sprites, { maxWidth: MAX_ATLAS, maxHeight: MAX_ATLAS });
    if (packed.overflow.length) throw new Error('Os sprites excedem a área de 4096 × 4096 do atlas.');
    const canvas = createCanvas(packed.width, packed.height);
    const ctx = canvas.getContext('2d');
    const byId = new Map(sprites.map(({ id, bitmap }) => [id, bitmap]));
    for (const { id, x, y } of packed.placements) ctx.drawImage(byId.get(id), x, y);
    const preview = await canvasToBlob(canvas, 'image/png');
    const code = generateSpritesheetCss(packed);
    return {
      filename: 'pixlim-atlas.zip', preview, code,
      blob: await createZipBlob([
        { name: 'spritesheet.png', data: preview },
        { name: 'spritesheet.css', data: text(code, 'text/css') },
        { name: 'pixijs.json', data: json(generateSpritesheetJson(packed)) },
        { name: 'phaser.json', data: json(generateSpritesheetJson(packed, { format: 'phaser3' })) }
      ])
    };
  } finally {
    for (const { bitmap } of sprites) bitmap.close();
  }
}

async function sliceAtlas(bitmap, { cols, rows, margin, spacing }) {
  if (cols * rows > 256) throw new Error('Selecione uma grade de até 256 células.');
  const frames = sliceSpritesheetGrid({ sheetWidth: bitmap.width, sheetHeight: bitmap.height, cols, rows, margin, spacing });
  const { width, height } = frames[0];
  if (width < 1 || height < 1) throw new Error('A grade não cabe nas dimensões do atlas.');
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  const entries = [];
  for (const { x, y, index } of frames) {
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(bitmap, x, y, width, height, 0, 0, width, height);
    entries.push({
      name: `sprite-${String(index + 1).padStart(3, '0')}.png`,
      data: await canvasToBlob(canvas, 'image/png')
    });
  }
  return { filename: 'pixlim-sprites.zip', blob: await createZipBlob(entries) };
}

async function exportImageCode(bitmap, file, format) {
  if (format === 'opengraph') {
    const title = file.name.replace(/\.[^.]+$/, '');
    return codeFile('opengraph.html', generateOpenGraphTags({
      title, imageUrl: `https://example.com/images/${encodeURIComponent(file.name)}`,
      imageWidth: bitmap.width, imageHeight: bitmap.height
    }), 'text/html');
  }
  const max = format === 'ascii' || format === 'braille' ? 128
    : format === 'palette' || format === 'placeholder' ? 256 : 512;
  if (['pixels', 'rgb565', 'mono'].includes(format) && bitmap.width * bitmap.height > 512 * 512) {
    throw new Error('A exportação de pixels aceita até 262.144 pixels. Redimensione a imagem antes de usar a saída otimizada.');
  }
  const exact = ['pixels', 'rgb565', 'mono'].includes(format);
  const canvas = renderImage(bitmap, exact ? bitmap.width : max, exact ? bitmap.height : max);
  const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  switch (format) {
    case 'ascii':
      return codeFile('imagem-ascii.txt', imageDataToAscii(pixels, { cols: Math.min(80, canvas.width) }));
    case 'braille':
      return codeFile('imagem-braille.txt', imageDataToBraille(pixels, { cols: Math.min(48, Math.ceil(canvas.width / 2)) }));
    case 'pixels':
      return codeFile('pixels.json', JSON.stringify(imageDataToPixelJson(pixels)), 'application/json');
    case 'mono':
    case 'rgb565':
      return codeFile('imagem.h', imageDataToCHeader(pixels, { name: 'pixlim_image', format }).header);
    case 'palette':
      return codeFile('paleta.css', paletteToCSS(extractDominantPalette(pixels)), 'text/css');
    case 'placeholder':
      return codeFile('placeholder.svg', generateSvgPlaceholder({
        width: bitmap.width, height: bitmap.height, colors: extractDominantPalette(pixels, 2).map(({ hex }) => hex)
      }), 'image/svg+xml');
    default:
      throw new Error('Escolha um formato de código válido.');
  }
}

async function measureFile(file) {
  const result = await estimateCompressionSizes(new Uint8Array(await file.arrayBuffer()));
  return codeFile('pixlim-tamanho.json', JSON.stringify(result, null, 2), 'application/json');
}

function codeFile(filename, code, mime) {
  return { filename, code, blob: text(code, mime) };
}
