import { processImage } from '../core/process-image.js';

self.onmessage = async (event) => {
  const { id, bitmap, mode, options } = event.data;

  try {
    if (event.data.action === 'developer-export') {
      const { runExportJob } = await import('../devtools/export-jobs.js');
      const result = await runExportJob(event.data.request);
      self.postMessage({ id, ok: true, ...result });
      return;
    }
    if (event.data.action === 'decode') {
      const { decodeImage } = await import('../core/decoder.js');
      const result = await decodeImage(event.data.file);
      try {
        self.postMessage({ id, ok: true, ...result }, [result.bitmap]);
      } catch (error) {
        result.bitmap.close();
        throw error;
      }
      return;
    }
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
