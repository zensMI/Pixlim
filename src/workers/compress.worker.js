import { compressImage, compressToTarget } from '../core/compressor.js';
import { detectAvifSupport, resolveOutputFormat } from '../core/converter.js';

self.onmessage = async (event) => {
  const { id, bitmap, mode, options } = event.data;

  try {
    const avifSupported = await detectAvifSupport();
    const { format, fallbackUsed } = resolveOutputFormat(
      options.requestedFormat,
      options.originalType,
      avifSupported
    );

    let result;
    if (mode === 'target') {
      result = await compressToTarget(bitmap, {
        targetBytes: options.targetBytes,
        format,
        maxW: options.maxW,
        maxH: options.maxH,
        backgroundColor: options.backgroundColor
      });
    } else {
      result = await compressImage(bitmap, {
        maxW: options.maxW,
        maxH: options.maxH,
        format,
        quality: options.quality,
        backgroundColor: options.backgroundColor
      });
    }

    self.postMessage({
      id,
      ok: true,
      blob: result.blob,
      size: result.blob.size,
      width: result.width,
      height: result.height,
      quality: result.quality,
      format,
      fallbackUsed,
      attempts: result.attempts || 1,
      resizedDown: Boolean(result.resizedDown)
    });
  } catch (err) {
    self.postMessage({
      id,
      ok: false,
      error: err?.message || 'Erro ao comprimir imagem no Worker.'
    });
  } finally {
    if (bitmap && typeof bitmap.close === 'function') {
      bitmap.close();
    }
  }
};
