import { LOCAL_RASTER_FORMATS } from '../codecs/formats.js';
import { SUPPORTED_INPUT_TYPES } from './converter.js';
import { readExifOrientation } from '../utils/exif.js';

function localRasterFormat(file) {
  const extension = (file.name || '').split('.').at(-1).toLowerCase();
  return LOCAL_RASTER_FORMATS.find(({ ext, mimeType, id }) =>
    ext === extension || mimeType === file.type || (id === 'tiff' && extension === 'tif'));
}

export const VIDEO_INPUT_TYPES = new Set(['video/mp4', 'video/webm']);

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

  const local = localRasterFormat(file);
  let mimeType = local?.mimeType ?? file.type;
  if (!mimeType) {
    if (name.endsWith('.jpg') || name.endsWith('.jpeg')) mimeType = 'image/jpeg';
    else if (name.endsWith('.apng')) mimeType = 'image/apng';
    else if (name.endsWith('.png')) mimeType = 'image/png';
    else if (name.endsWith('.webp')) mimeType = 'image/webp';
    else if (name.endsWith('.avif')) mimeType = 'image/avif';
    else if (name.endsWith('.gif')) mimeType = 'image/gif';
    else if (name.endsWith('.bmp')) mimeType = 'image/bmp';
    else if (name.endsWith('.mp4')) mimeType = 'video/mp4';
    else if (name.endsWith('.webm')) mimeType = 'video/webm';
  }

  if (!local && !SUPPORTED_INPUT_TYPES.has(mimeType) && !VIDEO_INPUT_TYPES.has(mimeType)) {
    return {
      valid: false,
      error: `${file.name}: formato não suportado (${mimeType || 'desconhecido'}).`,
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
      ? `${file.name}: Saídas estáticas preservam apenas o 1º frame. Escolha uma saída animada para manter todos.`
      : undefined;

  return { valid: true, warning, mimeType };
}

/**
 * Decode an image File into an ImageBitmap with EXIF orientation respected.
 * @param {File} file
 * @returns {Promise<{ bitmap: ImageBitmap, width: number, height: number, orientation: number }>}
 */
export async function decodeImage(file) {
  const local = localRasterFormat(file);
  if (local) {
    const codecs = await import('../codecs/index.js');
    const bytes = new Uint8Array(await file.arrayBuffer());
    let pixels;
    switch (local.id) {
      case 'jxl': pixels = await codecs.codecRegistry.decode('jxl', bytes); break;
      case 'qoi': pixels = codecs.decodeQOI(bytes); break;
      case 'tga': pixels = codecs.decodeTGA(bytes); break;
      case 'tiff': pixels = await codecs.decodeTIFF(bytes); break;
      case 'ico':
      case 'cur': {
        const entries = local.id === 'ico' ? codecs.decodeICO(bytes) : codecs.decodeCUR(bytes);
        const best = entries.reduce((a, b) => b.width * b.height > a.width * a.height ? b : a);
        if (best.pngBytes) {
          const bitmap = await createImageBitmap(new Blob([best.pngBytes], { type: 'image/png' }));
          return { bitmap, width: bitmap.width, height: bitmap.height, orientation: 1, needsPreview: true };
        }
        pixels = best;
        break;
      }
      default: pixels = codecs.decodePNM(bytes);
    }
    const { width, height, data } = pixels;
    const bitmap = await createImageBitmap(new ImageData(data, width, height));
    return { bitmap, width, height, orientation: 1, needsPreview: true };
  }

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
