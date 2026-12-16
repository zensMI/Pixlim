import { createSessionUrl, releaseSessionUrl } from '../utils/session-urls.js';
import { EXTENDED_CODEC_FORMATS } from '../codecs/formats.js';

/**
 * Trigger a browser file download for a Blob and clean up the object URL.
 * @param {Blob} blob
 * @param {string} filename
 */
export function downloadBlob(blob, filename) {
  const url = createSessionUrl(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => releaseSessionUrl(url), 1000);
}

/**
 * Build output filename preserving base name and applying extension + optional suffix.
 * @param {string} originalName
 * @param {string} mimeType
 * @param {boolean} addSuffix
 * @returns {string}
 */
export function buildOutputFilename(originalName, mimeType, addSuffix = true) {
  const extMap = {
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
    'image/png': 'png',
    'image/avif': 'avif'
  };
  const ext = extMap[mimeType] || EXTENDED_CODEC_FORMATS.find((format) => format.mimeType === mimeType)?.ext || 'webp';
  const dotIdx = originalName.lastIndexOf('.');
  const base = dotIdx > 0 ? originalName.slice(0, dotIdx) : originalName;
  const cleanBase = base.replace(/-otimizada$/i, '');
  const suffix = addSuffix ? '-otimizada' : '';
  return `${cleanBase}${suffix}.${ext}`;
}
