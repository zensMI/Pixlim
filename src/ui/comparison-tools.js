import { createSessionUrl, releaseSessionUrl } from '../utils/session-urls.js';
import { computeDiffHeatmap } from '../analysis/metrics.js';
import { runCompressionFile } from '../core/worker-client.js';
import { formatBytes } from '../utils/format-bytes.js';

function pixels(image, width, height) {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(image, 0, 0, width, height);
  return ctx.getImageData(0, 0, width, height);
}

export function bindComparisonTools(comparator) {
  const field = (id) => document.getElementById('comparison-' + id);
  const file = field('file');
  const clear = field('clear');
  const diff = field('diff');
  const four = field('four');
  const heat = field('heat');
  const status = field('status');
  const results = field('results');
  const badge = document.getElementById('badge-after');
  const before = document.querySelector('[data-comp-before]');
  const after = document.querySelector('[data-comp-after]');
  let item, reference, currentInput, currentOutput;
  let task = new AbortController();
  const urls = [];

  function resetResults() {
    task.abort();
    task = new AbortController();
    heat.hidden = true;
    results.replaceChildren();
    for (const url of urls) releaseSessionUrl(url);
    urls.length = 0;
    status.textContent = '';
    four.disabled = !currentInput;
    diff.disabled = !currentInput || !(reference || currentOutput);
  }

  function show() {
    comparator.setImages(currentInput, reference || currentOutput || currentInput);
    clear.disabled = !reference;
    after.alt = reference ? 'Imagem B' : 'Imagem otimizada';
    badge.textContent = reference ? 'Imagem B' : item?.outputBlob ? `Depois (${formatBytes(item.outputBlob.size)})` : 'Depois';
  }

  function discardReference() {
    if (reference) releaseSessionUrl(reference);
    reference = null;
    file.value = '';
  }

  clear.onclick = () => {
    discardReference();
    resetResults();
    comparator.resetZoom();
    show();
  };

  file.onchange = async () => {
    const selected = file.files[0];
    if (!selected) return;
    resetResults();
    const { signal } = task;
    const url = createSessionUrl(selected);
    const image = new Image();
    image.src = url;
    four.disabled = diff.disabled = true;
    try {
      await image.decode();
      if (signal.aborted) return;
      if (reference) releaseSessionUrl(reference);
      reference = url;
      comparator.resetZoom();
      show();
    } catch {
      if (!signal.aborted) {
        clear.click();
        file.value = '';
        status.textContent = 'Escolha uma imagem que o navegador consiga exibir.';
      }
    } finally {
      if (reference !== url) releaseSessionUrl(url);
      if (!signal.aborted) {
        four.disabled = !currentInput;
        diff.disabled = !currentInput || !(reference || currentOutput);
      }
    }
  };

  diff.onclick = async () => {
    resetResults();
    const { signal } = task;
    try {
      await Promise.all([before.decode(), after.decode()]);
      if (signal.aborted) return;
      const factor = Math.min(1, 1536 / Math.max(before.naturalWidth, before.naturalHeight));
      const w = Math.max(1, Math.round(before.naturalWidth * factor));
      const h = Math.max(1, Math.round(before.naturalHeight * factor));
      const map = computeDiffHeatmap(pixels(before, w, h), pixels(after, w, h), { amplify: 6 });
      heat.width = w;
      heat.height = h;
      heat.hidden = false;
      const ctx = heat.getContext('2d');
      ctx.putImageData(new ImageData(map.data, w, h), 0, 0);
      const point = map.peakRegion;
      if (point) {
        ctx.strokeStyle = 'white';
        ctx.lineWidth = Math.max(1, w / 250);
        ctx.strokeRect(point.x * w - w / 32, point.y * h - h / 32, w / 16, h / 16);
        comparator.focusRegion(point);
      } else comparator.resetZoom();
      status.textContent = `Comparação em ${w} × ${h} px sobre branco, com dimensões alinhadas. ` +
        (point ? `Maior erro médio regional RGB de ${point.mean.toFixed(2)} em 255.` : 'Sem diferenças detectadas.');
    } catch {
      if (!signal.aborted) status.textContent = 'Não foi possível comparar as prévias.';
    }
  };

  function quadrant(url, caption) {
    const figure = document.createElement('figure');
    const image = new Image();
    image.alt = caption;
    image.src = url;
    const label = document.createElement('figcaption');
    label.textContent = caption;
    figure.append(image, label);
    results.append(figure);
  }

  four.onclick = async () => {
    resetResults();
    const { signal } = task;
    four.disabled = true;
    quadrant(currentInput, 'Original · ' + formatBytes(item.file.size));
    const unavailable = [];
    try {
      for (const type of ['webp', 'avif', 'jpeg']) {
        const label = type.toUpperCase();
        status.textContent = 'Gerando ' + label + '…';
        try {
          const requestedFormat = 'image/' + type;
          const result = await runCompressionFile(item.file, 'quality', {
            requestedFormat, originalType: item.mimeType, quality: .82,
            maxW: 2048, maxH: 2048, backgroundColor: '#ffffff'
          }, signal);
          if (signal.aborted) return;
          if (result.blob.type !== requestedFormat) throw new Error('Formato indisponível');
          const url = createSessionUrl(result.blob);
          urls.push(url);
          const image = new Image();
          image.src = url;
          await image.decode();
          if (signal.aborted) return;
          quadrant(url, label + ' · ' + formatBytes(result.blob.size));
        } catch {
          if (signal.aborted) return;
          unavailable.push(label);
          const notice = document.createElement('figure');
          notice.textContent = label + ' indisponível';
          results.append(notice);
        }
      }
      status.textContent = unavailable.length ? 'Conversão indisponível para ' + unavailable.join(', ') :
        'Conversões limitadas a 2048 px no lado maior. A saída para download permanece igual.';
    } finally {
      if (!signal.aborted) four.disabled = false;
    }
  };

  return {
    update(next) {
      const changed = item !== next;
      if (changed) discardReference();
      item = next;
      if (changed || currentInput !== next?.originalUrl || currentOutput !== next?.outputUrl) {
        currentInput = next?.originalUrl;
        currentOutput = next?.outputUrl;
        resetResults();
      }
      show();
    }
  };
}
