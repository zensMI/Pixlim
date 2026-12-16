export const SUPPORTED_INPUT_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/apng',
  'image/webp',
  'image/avif',
  'image/gif',
  'image/bmp'
]);

export const OUTPUT_FORMATS = [
  { value: 'image/webp', label: 'WebP (Recomendado)', ext: 'webp' },
  { value: 'image/jpeg', label: 'JPEG', ext: 'jpg' },
  { value: 'image/png', label: 'PNG (Lossless)', ext: 'png' },
  { value: 'image/avif', label: 'AVIF (Máxima compressão)', ext: 'avif' }
];

let cachedAvifSupport = null;

/**
 * Detect whether the current browser/worker can encode AVIF via Canvas.
 * @returns {Promise<boolean>}
 */
export async function detectAvifSupport() {
  if (cachedAvifSupport !== null) return cachedAvifSupport;

  try {
    if (typeof OffscreenCanvas !== 'undefined') {
      const canvas = new OffscreenCanvas(2, 2);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, 2, 2);
      const blob = await canvas.convertToBlob({ type: 'image/avif', quality: 0.7 });
      cachedAvifSupport = blob.type === 'image/avif';
      return cachedAvifSupport;
    }

    if (typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      canvas.width = 2;
      canvas.height = 2;
      const blob = await new Promise((resolve) =>
        canvas.toBlob(resolve, 'image/avif', 0.7)
      );
      cachedAvifSupport = Boolean(blob && blob.type === 'image/avif');
      return cachedAvifSupport;
    }
  } catch {
    cachedAvifSupport = false;
    return false;
  }

  cachedAvifSupport = false;
  return false;
}

/**
 * Resolve final output MIME type, handling 'original' and AVIF fallback to WebP.
 * @param {string} requestedFormat - 'original' or MIME type
 * @param {string} originalType
 * @param {boolean} avifSupported
 * @returns {{ format: string, fallbackUsed: boolean }}
 */
export function resolveOutputFormat(requestedFormat, originalType, avifSupported = true) {
  let target = requestedFormat === 'original' ? originalType : requestedFormat;

  // GIF/BMP cannot be encoded by Canvas; convert to WebP when 'original' is selected
  if (target === 'image/gif' || target === 'image/bmp' || target === 'image/heic' || !target) {
    target = 'image/webp';
  }

  if (target === 'image/apng') target = 'image/png';

  if (target === 'image/avif' && !avifSupported) {
    return { format: 'image/webp', fallbackUsed: true };
  }

  return { format: target, fallbackUsed: false };
}

/**
 * Short human-readable label for a MIME type.
 * @param {string} mimeType
 * @returns {string}
 */
export function formatLabel(mimeType) {
  const map = {
    'image/jpeg': 'JPEG',
    'image/png': 'PNG',
    'image/apng': 'APNG',
    'application/zip': 'ZIP',
    'image/webp': 'WebP',
    'image/avif': 'AVIF',
    'image/gif': 'GIF',
    'image/heic': 'HEIC / HEIF',
    'image/vnd.adobe.photoshop': 'PSD',
    'image/vnd-ms.dds': 'DDS',
    'image/svg+xml': 'SVG',
    'image/bmp': 'BMP',
    'video/mp4': 'MP4',
    'video/webm': 'WebM (vídeo)'
  };
  return map[mimeType] || mimeType?.replace('image/', '').toUpperCase() || 'IMG';
}
