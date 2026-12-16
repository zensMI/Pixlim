import { bindPixelInspector } from './pixel-inspector.js';
import { runVisualAudit } from '../core/worker-client.js';
import { paletteToCSS, paletteToJSON } from '../analysis/color.js';
import { buildOutputFilename, downloadBlob } from '../utils/download.js';

const names = { photo: 'Foto', document: 'Documento', logo: 'Logotipo', ui: 'Captura de tela' };
const strokes = { r: '#ff7676', g: '#70eb91', b: '#70baff', luma: '#eee' };
const field = (id) => document.getElementById('visual-' + id);

function plot(canvas, image, keys, max) {
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  for (const key of keys) {
    ctx.strokeStyle = strokes[key];
    ctx.lineWidth = 2;
    ctx.beginPath();
    image.histogram[key].forEach((value, i) => {
      const ratio = Math.log1p(value * 1e6 / (image.width * image.height)) / max;
      ctx.lineTo(i * 2 + 1, 219 - ratio * 216);
    });
    ctx.stroke();
  }
}

function describe(image) {
  return image.width + ' × ' + image.height + ' · ' + image.colors.toLocaleString('pt-BR') +
    ' cores RGB · entropia de ' + image.entropy.toFixed(2) + ' bits/pixel';
}

export function bindVisualAudit(getItem, palette) {
  const panel = field('audit');
  const pixels = bindPixelInspector();
  const details = panel.closest('details');
  const status = field('status');
  let controller;
  let audit;
  let current;
  let output;
  let source;
  let rows;

  function histogram() {
    const channel = field('channel').value;
    const keys = channel === 'rgb' ? ['r', 'g', 'b'] : [channel];
    const images = [audit.original, audit.output];
    const max = Math.max(...images.flatMap((img) => keys.map((key) =>
      Math.log1p(Math.max(...img.histogram[key]) * 1e6 / (img.width * img.height)))));
    for (const key of ['original', 'output']) {
      const canvas = field(key);
      plot(canvas, audit[key], keys, max);
      canvas.nextElementSibling.textContent = (key === 'original' ? 'Original · ' : 'Saída · ') + describe(audit[key]);
    }
  }

  const colors = () => audit.palettes[Number(field('count').value) - 5];
  function swatches() {
    field('copy-status').textContent = '';
    palette.replaceChildren();
    for (const { hex, rgb, hsl } of colors()) {
      const color = document.createElement('span');
      color.className = 'palette-color';
      const swatch = document.createElement('span');
      swatch.style.backgroundColor = hex;
      swatch.setAttribute('aria-hidden', 'true');
      color.append(swatch, hex + ' · RGB ' + [rgb.r, rgb.g, rgb.b].join(', ') +
        ` · HSL ${hsl.h}° ${hsl.s}% ${hsl.l}%`);
      palette.append(color);
    }
    field('css').disabled = field('json').disabled = !colors().length;
    if (!colors().length) palette.textContent = 'Sem cores visíveis na amostra.';
  }

  field('channel').onchange = histogram;
  const drafts = new WeakMap();
  field('alt').oninput = () => {
    if (output) drafts.set(output, field('alt').value);
    field('suggestion-status').textContent = '';
  };
  for (const key of ['alt', 'name']) {
    field('copy-' + key).onclick = async () => {
      const target = output;
      const value = key === 'alt' ? field('alt').value : field('name').textContent;
      try {
        await navigator.clipboard.writeText(value);
        if (target === output) field('suggestion-status').textContent = key === 'alt' ? 'Texto copiado.' : 'Nome copiado.';
      } catch {
        if (target === output) field('suggestion-status').textContent = 'Selecione o texto e copie manualmente.';
      }
    };
  }
  field('count').onchange = swatches;
  for (const [type, convert] of [['css', paletteToCSS], ['json', paletteToJSON]]) {
    field(type).onclick = async () => {
      const value = convert(colors());
      try {
        await navigator.clipboard.writeText(value);
        field('copy-status').textContent = 'Paleta copiada.';
      } catch {
        downloadBlob(new Blob([value], { type: 'text/plain' }), 'paleta.' + type);
        field('copy-status').textContent = 'Cópia indisponível. Paleta baixada.';
      }
    };
  }
  for (const type of ['md', 'csv']) {
    field(type).onclick = () => {
      const markdown = type === 'md';
      const text = markdown
        ? '# Auditoria de imagem\n\n' + rows.map(([key, value]) => '- **' + key + '** · ' + value).join('\n')
        : [['Métrica', 'Valor'], ...rows].map((row) => row.map((x) => '"' + String(x).replaceAll('"', '""') + '"').join(',')).join('\r\n');
      downloadBlob(new Blob([text], { type: markdown ? 'text/markdown' : 'text/csv' }), 'auditoria.' + type);
    };
  }

  function display() {
    const { similarity, health, scene, defects } = audit;
    const { slow3g, fast4g, fiber } = health.loadTimesMs;
    const similarityText = similarity
      ? `SSIM ${similarity.ssim.toFixed(4)} · PSNR ${Number.isFinite(similarity.psnr) ? similarity.psnr.toFixed(2) : '∞'} dB · ${similarity.width} × ${similarity.height} px`
      : 'SSIM e PSNR indisponíveis por diferença de proporções.';
    const sceneText = `Estimativa · ${names[scene.scene]} · formato sugerido ${scene.recommendedFormat.replace('image/', '').toUpperCase()}`;
    const alerts = [];
    if (defects.likelyUpscaled) alerts.push('Possível ampliação anterior.');
    if (defects.likelyDoubleJpeg) alerts.push('Blocos compatíveis com recompressão JPEG.');
    const time = `Transferência estimada · 3G ${slow3g} ms · 4G ${fast4g} ms · fibra ${fiber} ms`;
    status.textContent = similarityText;
    field('scene').textContent = sceneText;
    field('codes').textContent = audit.codes === null ? 'Leitor indisponível.' :
      audit.codes.map(({ format, text }) => format + ' · ' + text).join('\n') || 'Nenhum código lido na prévia.';
    field('alt').value = drafts.get(output) ?? audit.suggestion.altText;
    field('name').textContent = audit.suggestion.seoFilename;
    field('suggestion-status').textContent = '';
    field('alerts').textContent = alerts.join(' ');
    field('health').textContent = `Saúde web da saída · ${health.score}/100. ${time} (0,4 / 10 / 100 Mbps, sem latência).`;
    rows = [
      ['Prévia original', describe(audit.original)], ['Prévia de saída', describe(audit.output)],
      ['Bytes originais', current.file.size], ['Bytes da saída', output.size],
      ['Formato de saída', current.outputFormat], ['Qualidade comparada', similarityText],
      ['Conteúdo', sceneText], ['Indícios no original', alerts.join(' ') || 'Nenhum detectado'],
      ['Saúde web', health.score + '/100'], ['Rede', time]
    ];
    histogram();
    swatches();
    panel.hidden = false;
    pixels(current);
  }

  async function refresh() {
    const item = getItem();
    if (details.open && current === item && item?.outputBlob && output === item.outputBlob && source === item.originalPreview) return;
    controller?.abort();
    current = output = source = audit = rows = null;
    pixels(null);
    panel.hidden = true;
    status.textContent = '';
    palette.replaceChildren();
    if (!details.open || !item?.outputBlob || !item.originalPreview || !item.outputPreview) return;
    controller = new AbortController();
    const { signal } = controller;
    current = item;
    source = item.originalPreview;
    output = item.outputBlob;
    status.textContent = 'Calculando métricas das prévias…';
    try {
      const result = await runVisualAudit({
        source, result: item.outputPreview, file: item.file,
        info: {
          extension: buildOutputFilename('imagem', item.outputFormat, false).split('.').pop(),
          keywords: item.semantic?.tags, bytes: output.size, format: item.outputFormat,
          width: item.outputWidth, height: item.outputHeight
        }
      }, signal);
      if (signal.aborted) return;
      audit = result;
      display();
    } catch {
      if (!signal.aborted) status.textContent = 'Métricas visuais indisponíveis para estas prévias.';
    }
  }

  details.addEventListener('toggle', refresh);
  return refresh;
}
