import { processWithThumbnail } from '../core/process-image.js';

self.onmessage = async (event) => {
  const { id, bitmap, mode, options } = event.data;

  try {
    if (event.data.action === 'segment') {
      const { segment } = await import('../ai/segment.js');
      self.postMessage({ id, ok: true, ...await segment(event.data.request) });
      return;
    }
    if (event.data.action === 'photo-quality') {
      const { assessPhoto } = await import('../ai/photo-quality.js');
      self.postMessage({ id, ok: true, ...await assessPhoto(event.data.file) });
      return;
    }
    if (event.data.action === 'semantic') {
      const { semanticJob } = await import('../ai/semantic.js');
      self.postMessage({ id, ok: true, ...await semanticJob(event.data.request) });
      return;
    }
    if (event.data.action === 'orientation') {
      const { detectOrientation } = await import('../ai/orientation.js');
      self.postMessage({ id, ok: true, ...await detectOrientation(event.data.file) });
      return;
    }
    if (event.data.action === 'depth') {
      const { depthPng } = await import('../ai/depth.js');
      const blob = await depthPng(event.data.file, event.data.bits);
      self.postMessage({ id, ok: true, blob });
      return;
    }
    if (event.data.action === 'visual-audit') {
      const { visualAudit, benchmarkFormats } = await import('../analysis/visual-audit.js');
      const request = event.data.request;
      const audit = request.benchmark ? await benchmarkFormats(request.source, request.matchQuality) : await visualAudit(request);
      self.postMessage({ id, ok: true, ...audit });
      return;
    }
    if (event.data.action === 'fingerprint') {
      const { imageFingerprint } = await import('../batch/similarity.js');
      const fingerprint = await imageFingerprint(event.data.file);
      self.postMessage({ id, ok: true, fingerprint });
      return;
    }
    if (event.data.action === 'developer-export') {
      const { runExportJob } = await import('../devtools/export-jobs.js');
      const result = await runExportJob(event.data.request);
      self.postMessage({ id, ok: true, ...result });
      return;
    }
    if (event.data.action === 'compress-file') {
      const { decodeImage } = await import('../core/decoder.js');
      const decoded = await decodeImage(event.data.file);
      try {
        const result = await processWithThumbnail(decoded.bitmap, mode, options);
        self.postMessage({ id, ok: true, ...result, originalWidth: decoded.width, originalHeight: decoded.height });
      } finally {
        decoded.bitmap.close();
      }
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
    const result = await processWithThumbnail(bitmap, mode, options);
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
