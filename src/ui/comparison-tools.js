import { createSessionUrl, releaseSessionUrl } from '../utils/session-urls.js';
import { computeDiffHeatmap } from '../analysis/metrics.js';
import { runVisualAudit } from '../core/worker-client.js';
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
  const stats = field('stats');
  const match = field('match');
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
    stats.hidden = true;
    stats.tBodies[0].replaceChildren();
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

  match.onchange = resetResults;
  four.onclick = async () => {
    resetResults();
    const { signal } = task;
    four.disabled = true;
    quadrant(currentInput, 'Original · ' + formatBytes(item.file.size));
    const matchQuality = match.checked;
    status.textContent = 'Testando WebP, AVIF e JPEG…';
    try {
      const { results: formats, target, width, height } = await runVisualAudit({
        benchmark: true, source: item.originalPreview, matchQuality
      }, signal);
      if (signal.aborted) return;
      for (const { label, blob, quality, ssim } of formats) {
        const row = stats.tBodies[0].insertRow();
        for (const value of [label, blob?.size ?? '—', blob ? quality + '%' : '—', ssim?.toFixed(4) ?? '—']) {
          row.insertCell().textContent = value;
        }
        if (blob) {
          const url = createSessionUrl(blob);
          urls.push(url);
          quadrant(url, label + ' · ' + formatBytes(blob.size));
        } else {
          const notice = document.createElement('figure');
          notice.textContent = label + ' indisponível';
          results.append(notice);
        }
      }
      stats.hidden = false;
      const valid = formats.filter((entry) => entry.blob).sort((a, b) => a.blob.size - b.blob.size);
      const comparable = !matchQuality || (target != null && valid.every((entry) => entry.error <= .005));
      const verdict = valid.length < 3 ? 'Comparação incompleta. Verifique os codecs disponíveis.' :
        !comparable ? 'Não foi possível atingir o mesmo SSIM com tolerância de 0,005.' :
        'Menor tamanho · ' + valid.filter((entry) => entry.blob.size === valid[0].blob.size).map((entry) => entry.label).join(' e ');
      status.textContent = verdict + ' · SSIM em ' + width + ' × ' + height + ' px · conversões de até 2048 px.';
    } catch {
      if (!signal.aborted) status.textContent = 'Não foi possível testar esta prévia.';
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
