import { formatRenameToken } from './rename-engine.js';

/**
 * Folder Structure Preservator for webkitdirectory / drag-and-drop directories (Feature 303).
 */

/**
 * Sanitize and normalize a relative file path into safe POSIX segments (`a/b/file.jpg`).
 * Strips `.` and `..` traversal segments, leading slashes, and control chars.
 * @param {string} rawPath
 * @returns {string}
 */
export function normalizeRelativePath(rawPath) {
  const str = String(rawPath || '').replace(/\\/g, '/');
  const segments = str
    .split('/')
    .map((seg) => seg.replace(/[<>:"|?*\x00-\x1f]/g, '_').trim())
    .filter((seg) => seg.length > 0 && seg !== '.' && seg !== '..');
  return segments.join('/');
}

/**
 * Map a batch of uploaded files (with `webkitRelativePath` or `relativePath`) to preserved
 * subfolder output paths, applying optional rename rules and deduplicating collisions.
 * @param {Array<{ name: string, webkitRelativePath?: string, relativePath?: string, format?: string, width?: number, height?: number, preset?: string }>} files
 * @param {Object} [options]
 * @param {boolean} [options.stripRootFolder=false]
 * @param {string} [options.pattern='{name}']
 * @param {number} [options.seqStart=1]
 * @param {number} [options.seqPadding=3]
 * @param {Date|string|number} [options.date]
 * @param {string} [options.prefix]
 * @param {string} [options.suffix]
 * @param {boolean} [options.lowercase]
 * @param {boolean} [options.slugify]
 */
export function preserveFolderStructure(files, options = {}) {
  const { stripRootFolder = false, pattern = '{name}', seqStart = 1, date, ...renameOpts } = options;
  const seenPaths = new Map();

  return files.map((file, idx) => {
    const rawRel = file.webkitRelativePath || file.relativePath || file.name;
    const normalized = normalizeRelativePath(rawRel || file.name);
    const parts = normalized.split('/');
    const originalFileName = parts.pop() || file.name || `image-${idx + 1}`;
    const dirSegments = stripRootFolder && parts.length > 0 ? parts.slice(1) : parts;

    const renamedFile = formatRenameToken(
      pattern,
      {
        originalName: originalFileName,
        seq: seqStart + idx,
        date,
        format: file.format,
        width: file.width,
        height: file.height,
        preset: file.preset
      },
      renameOpts
    );

    const directory = dirSegments.join('/');
    let outputPath = directory ? `${directory}/${renamedFile}` : renamedFile;

    const lowerKey = outputPath.toLowerCase();
    if (seenPaths.has(lowerKey)) {
      const count = seenPaths.get(lowerKey) + 1;
      seenPaths.set(lowerKey, count);
      const dot = outputPath.lastIndexOf('.');
      const slash = outputPath.lastIndexOf('/');
      outputPath =
        dot > slash + 1
          ? `${outputPath.slice(0, dot)}-${count}${outputPath.slice(dot)}`
          : `${outputPath}-${count}`;
    } else {
      seenPaths.set(lowerKey, 1);
    }

    return {
      source: file,
      originalPath: normalized,
      directory,
      dirSegments,
      fileName: outputPath.split('/').pop(),
      outputPath
    };
  });
}
