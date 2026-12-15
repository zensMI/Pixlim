import { SUPPORTED_INPUT_TYPES } from './converter.js';
import { readExifOrientation } from '../utils/exif.js';

export const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB

/**
 * Validate an input File before decoding.
 * @param {File} file
 * @returns {{ valid: boolean, error?: string, warning?: string, mimeType: string }}
 */
export function validateImageFile(file) {
  if (!file) {
    return { valid: false, error: 'Nenhum arquivo selecionado.', mimeType: '' };
  }

  const name = (file.name || '').toLowerCase();
  if (name.endsWith('.heic') || name.endsWith('.heif') || file.type === 'image/heic' || file.type === 'image/heif') {
    return {
      valid: false,
      error: `${file.name}: formato HEIC/HEIF não é decodificado nativamente pelo navegador. Converta para JPEG/PNG no iPhone antes de enviar.`,
      mimeType: file.type
    };
  }

  let mimeType = file.type;
  if (!mimeType) {
    if (name.endsWith('.jpg') || name.endsWith('.jpeg')) mimeType = 'image/jpeg';
    else if (name.endsWith('.png')) mimeType = 'image/png';
    else if (name.endsWith('.webp')) mimeType = 'image/webp';
    else if (name.endsWith('.avif')) mimeType = 'image/avif';
    else if (name.endsWith('.gif')) mimeType = 'image/gif';
    else if (name.endsWith('.bmp')) mimeType = 'image/bmp';
  }

  if (!SUPPORTED_INPUT_TYPES.has(mimeType)) {
    return {
      valid: false,
      error: `${file.name}: formato não suportado (${mimeType || 'desconhecido'}). Use JPG, PNG, WebP, AVIF, GIF ou BMP.`,
      mimeType
    };
  }

  if (file.size > MAX_FILE_SIZE_BYTES) {
    return {
      valid: false,
      error: `${file.name}: arquivo excede o limite de 50 MB.`,
      mimeType
    };
  }

  const warning =
    mimeType === 'image/gif'
      ? `${file.name}: GIFs animados terão apenas o 1º frame preservado na v1.`
      : undefined;

  return { valid: true, warning, mimeType };
}

/**
 * Decode an image File into an ImageBitmap with EXIF orientation respected.
 * @param {File} file
 * @returns {Promise<{ bitmap: ImageBitmap, width: number, height: number, orientation: number }>}
 */
export async function decodeImage(file) {
  let orientation = 1;
  if (file.type === 'image/jpeg' || /\.jpe?g$/i.test(file.name || '')) {
    try {
      const slice = file.slice(0, 128 * 1024);
      const buffer = await slice.arrayBuffer();
      orientation = readExifOrientation(buffer);
    } catch {
      orientation = 1;
    }
  }

  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    bitmap = await createImageBitmap(file);
  }

  return {
    bitmap,
    width: bitmap.width,
    height: bitmap.height,
    orientation
  };
}
