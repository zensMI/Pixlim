#!/usr/bin/env node

import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { collectImageFiles, compressFile, resolveAdapter, resolveOptions } from '../../cli/pixlim-cli.js';

/**
 * Rewrite Markdown image links (e.g. `![[image.png]]` or `![](image.png)`)
 * to point to newly optimized filenames.
 */
export function rewriteMarkdownLinks(markdown, replacements) {
  let updated = markdown;
  for (const [oldName, newName] of Object.entries(replacements)) {
    updated = updated.split(oldName).join(newName);
  }
  return updated;
}

/**
 * Optimize all images inside an Obsidian vault's attachment directory
 * and optionally update Markdown notes referencing them.
 */
export async function optimizeObsidianVault({
  vaultDir,
  attachmentsSubdir = 'Attachments',
  target = '300kb',
  format = 'webp',
  updateNotes = true,
  adapter = null
}) {
  const attachmentsDir = path.join(vaultDir, attachmentsSubdir);
  const options = resolveOptions({ target, format, recursive: true, overwrite: false, suffix: '-otimizada' });
  const activeAdapter = adapter || (await resolveAdapter());

  const images = await collectImageFiles([attachmentsDir], { recursive: true, suffix: options.suffix });
  const replacements = {};
  const results = [];

  for (const imgPath of images) {
    const res = await compressFile(imgPath, options, activeAdapter);
    results.push(res);
    replacements[path.basename(res.inputPath)] = path.basename(res.outputPath);
  }

  let updatedNotes = 0;
  if (updateNotes && Object.keys(replacements).length > 0) {
    const entries = await fs.readdir(vaultDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isFile() && entry.name.endsWith('.md')) {
        const notePath = path.join(vaultDir, entry.name);
        const content = await fs.readFile(notePath, 'utf8');
        const next = rewriteMarkdownLinks(content, replacements);
        if (next !== content) {
          await fs.writeFile(notePath, next, 'utf8');
          updatedNotes++;
        }
      }
    }
  }

  return { results, replacements, updatedNotes };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(fsSync.realpathSync(process.argv[1])).href;
if (isMain) {
  const vaultDir = process.argv[2] || '.';
  const attachmentsSubdir = process.argv[3] || 'Attachments';
  optimizeObsidianVault({ vaultDir, attachmentsSubdir })
    .then((summary) => {
      process.stdout.write(`Obsidian: ${summary.results.length} imagens otimizadas, ${summary.updatedNotes} notas atualizadas.\n`);
    })
    .catch((err) => {
      process.stderr.write(`Erro: ${err.message}\n`);
      process.exit(1);
    });
}
