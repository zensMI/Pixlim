import { validateImageFile, VIDEO_INPUT_TYPES } from './core/decoder.js';
import { runCompressionJob, runDecodeJob } from './core/worker-client.js';
import { projectJob, readProjectConfig, readQueryConfig } from './core/project-settings.js';
import { ANIMATION_OUTPUTS } from './codecs/formats.js';
import { buildOutputFilename } from './utils/download.js';

const status = document.getElementById('embed-status');
const origin = new URLSearchParams(location.search).get('parentOrigin');

try {
  const parent = new URL(origin);
  if (window.parent === window || parent.origin !== origin || !['http:', 'https:'].includes(parent.protocol)) {
    throw new Error('Origem inválida.');
  }
  const initial = readQueryConfig(location.search);
  listen(initial);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
  status.textContent = 'Pixlim pronto para converter imagens localmente.';
} catch {
  status.textContent = 'A incorporação requer um iframe e uma origem pai HTTP(S) explícita.';
}

function listen(initial) {
  let busy = false;
  window.addEventListener('message', async (event) => {
    if (event.source !== window.parent || event.origin !== origin) return;

    const { type, id, file, config } = event.data ?? {};
    if (type !== 'pixlim:convert' || typeof id !== 'string' || !id || id.length > 128) return;

    function reply(payload) {
      event.source.postMessage({ id, ...payload }, origin);
    }

    if (busy) {
      reply({ type: 'pixlim:error', error: 'Outra conversão está em andamento.' });
      return;
    }
    busy = true;
    try {
      if (!(file instanceof File)) throw new Error('Envie um File de imagem.');
      const validation = validateImageFile(file);
      if (!validation.valid) throw new Error(validation.error);
      if (VIDEO_INPUT_TYPES.has(validation.mimeType)) throw new Error('A incorporação recebe arquivos de imagem.');
      const settings = config === undefined ? (initial ?? readProjectConfig({})) : readProjectConfig(config);
      const { mode, options } = projectJob(settings, validation.mimeType);
      const animation = ANIMATION_OUTPUTS.has(options.requestedFormat) &&
        ['image/gif', 'image/png', 'image/apng', 'image/webp'].includes(validation.mimeType);
      const bitmap = animation ? null : (await runDecodeJob(file)).bitmap;
      const result = await runCompressionJob(bitmap, mode, {
        ...options,
        animationFile: animation ? file : undefined
      });
      reply({
        type: 'pixlim:result', blob: result.blob, width: result.width, height: result.height,
        format: result.format, frameCount: result.frameCount,
        filename: buildOutputFilename(file.name, result.format, settings.renamePattern !== '{name}')
      });
    } catch (error) {
      reply({ type: 'pixlim:error', error: error.message });
    } finally {
      busy = false;
    }
  });
}
