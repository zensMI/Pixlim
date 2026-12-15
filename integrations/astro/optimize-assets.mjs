#!/usr/bin/env node

import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { collectImageFiles, compressFile, resolveAdapter, resolveOptions } from '../../cli/pixlim-cli.js';

export const DEFAULT_WIDTHS = [400, 800, 1200];

/**
 * Build a responsive <picture> HTML snippet from generated variants.
 */
export function buildPictureMarkup(altText, variants, fallbackSrc) {
  const byFormat = new Map();
  for (const v of variants) {
    const list = byFormat.get(v.format) || [];
    list.push(`${v.publicPath} ${v.width}w`);
    byFormat.set(v.format, list);
  }

  const sources = [];
  for (const [fmt, srcset] of byFormat.entries()) {
    sources.push(`  <source type="image/${fmt}" srcset="${srcset.join(', ')}" sizes="(max-width: 800px) 100vw, 800px" />`);
  }

  return `<picture>\n${sources.join('\n')}\n  <img src="${fallbackSrc}" alt="${altText}" loading="lazy" decoding="async" />\n</picture>`;
}

/**
 * Generate responsive image variants for Astro / Hugo / Next.js static assets.
 */
export async function generateResponsiveAssets({
  inputDir,
  outputDir,
  widths = DEFAULT_WIDTHS,
  formats = ['avif', 'webp'],
  target = '300kb',
  adapter = null
}) {
  const activeAdapter = adapter || (await resolveAdapter());
  const images = await collectImageFiles([inputDir], { recursive: true, suffix: '' });
  await fs.mkdir(outputDir, { recursive: true });

  const manifest = [];

  for (const imgPath of images) {
    const base = path.basename(imgPath, path.extname(imgPath));
    const variants = [];

    for (const fmt of formats) {
      for (const width of widths) {
        const options = resolveOptions({
          format: fmt,
          maxWidth: width,
          target,
          outDir: outputDir,
          suffix: `-${width}w`
        });
        const res = await compressFile(imgPath, options, activeAdapter);
        variants.push({
          format: fmt,
          width,
          outputPath: res.outputPath,
          publicPath: `/${path.basename(res.outputPath)}`,
          bytes: res.outputBytes
        });
      }
    }

    manifest.push({
      source: imgPath,
      variants,
      picture: buildPictureMarkup(base, variants, variants[variants.length - 1]?.publicPath || '')
    });
  }

  const manifestPath = path.join(outputDir, 'pixlim-assets.json');
  await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
  return { manifest, manifestPath };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(fsSync.realpathSync(process.argv[1])).href;
if (isMain) {
  const inputDir = process.argv[2] || 'src/assets';
  const outputDir = process.argv[3] || 'public/optimized';
  generateResponsiveAssets({ inputDir, outputDir })
    .then(({ manifest, manifestPath }) => {
      process.stdout.write(`Astro/SSG: ${manifest.length} assets processados -> ${manifestPath}\n`);
    })
    .catch((err) => {
      process.stderr.write(`Erro: ${err.message}\n`);
      process.exit(1);
    });
}
