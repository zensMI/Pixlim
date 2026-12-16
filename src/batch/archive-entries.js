import { preserveFolderStructure } from './folder-structure.js';
import { buildOutputFilename } from '../utils/download.js';

export function batchEntries(items, { rename, keepSuffix, anonymous = false }) {
  const files = [];
  for (const item of items) {
    if (item.status !== 'done') continue;
    for (const output of item.outputs ?? []) {
      const format = buildOutputFilename('imagem', output.format, false).split('.').at(-1);
      files.push({
        camera: item.capture?.camera, captureDate: item.captureDate,
        name: anonymous ? 'imagem' : item.file.name,
        relativePath: anonymous ? 'imagem' : item.relativePath, format,
        variant: output.unmarked ? '-sem-marca' : item.outputs.some((o) => o.unmarked) ? '-com-marca' : '',
        width: output.width, height: output.height, item, output
      });
    }
  }
  const pattern = rename.pattern || (keepSuffix ? '{name}-otimizada' : '{name}');
  return preserveFolderStructure(files, { ...rename, pattern }).map(({ source, originalPath, outputPath }) => ({
    item: source.item, originalPath,
    name: outputPath,
    data: source.output.blob,
    format: source.output.format
  }));
}

export function batchSummaryRows(items, entries) {
  const rows = entries.map((entry) => ({
    originalName: entry.originalPath, outputName: entry.name, originalSize: entry.item.file.size,
    outputSize: entry.data.size, format: entry.format, status: entry.item.targetMissed ? 'oversize' : 'done'
  }));
  const finished = new Set(entries.map(({ item }) => item.id));
  for (const item of items) {
    if (!finished.has(item.id)) rows.push({
      originalName: item.relativePath || item.file.name, outputName: '', originalSize: item.file.size,
      outputSize: null, format: item.mimeType, status: item.status
    });
  }
  return rows;
}
