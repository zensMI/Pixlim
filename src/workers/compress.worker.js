import { processImage } from '../core/process-image.js';

self.onmessage = async (event) => {
  const { id, bitmap, mode, options } = event.data;

  try {
    const result = await processImage(bitmap, mode, options);
    self.postMessage({ id, ok: true, ...result });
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
