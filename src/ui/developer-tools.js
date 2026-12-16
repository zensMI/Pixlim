import { createSessionUrl, releaseSessionUrl } from '../utils/session-urls.js';
import { runDeveloperJob } from '../core/worker-client.js';
import { canvasToBlob, renderImage } from '../core/compressor.js';
import { MAX_FILE_SIZE_BYTES, VIDEO_INPUT_TYPES } from '../core/decoder.js';
import { downloadBlob, buildOutputFilename } from '../utils/download.js';
import { formatBytes } from '../utils/format-bytes.js';

export function bindDeveloperTools(panel, { getSelectedItem, getItems }) {
  const field = (name) => panel.querySelector(`#dev-${name}`);
  const form = field('form');
  const tool = field('tool');
  const input = field('files');
  const code = field('result');
  const preview = field('preview');
  const snippet = field('snippet');
  const summary = field('status');
  let result;
  let previewUrl;
  let revision = 0;

  function clearResult() {
    result = null;
    code.value = '';
    code.hidden = true;
    field('snippet-group').hidden = true;
    summary.textContent = '';
    field('download').disabled = true;
    field('copy').disabled = true;
    if (previewUrl) releaseSessionUrl(previewUrl);
    previewUrl = null;
    preview.removeAttribute('src');
    preview.hidden = true;
  }

  function outputCode() {
    return result?.snippets?.[snippet.value] ?? result?.code ?? '';
  }

  function renderCode() {
    const value = outputCode();
    code.value = value.length > 200_000 ? `${value.slice(0, 200_000)}\n…` : value;
    code.hidden = !value;
    field('copy').disabled = !value;
  }

  snippet.addEventListener('change', renderCode);

  function showFields() {
    revision++;
    clearResult();
    for (const group of form.querySelectorAll('[data-dev-tools]')) {
      const enabled = group.dataset.devTools.split(' ').includes(tool.value);
      group.hidden = !enabled;
      if (group instanceof HTMLFieldSetElement) group.disabled = !enabled;
    }
    input.multiple = tool.value === 'atlas' || tool.value === 'budget';
    field('files-group').hidden = tool.value === 'base64-decode';
  }

  form.addEventListener('change', (event) => {
    if (event.target === tool) {
      input.value = '';
      showFields();
    } else if (event.target === input || event.target === field('source')) {
      revision++;
      clearResult();
    }
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearResult();
    const job = ++revision;
    const kind = tool.value;
    field('run').disabled = true;
    summary.textContent = 'Processando localmente…';
    try {
      const fileList = chooseFiles(kind, [...input.files]);
      const next = kind === 'base64-encode' || kind === 'base64-decode'
        ? await convertBase64(kind, fileList[0], field('encoded').value)
        : kind === 'svg'
          ? await (await import('./svg-export.js')).exportSvg(fileList[0], field('svg-format').value, Number(field('svg-precision').value))
          : kind === 'budget'
          ? await budgetReport(fileList, Number(field('budget-page').value), Number(field('budget-image').value), field('network').value)
          : await runDeveloperJob({ kind, files: fileList, settings: readSettings() });

      if (job !== revision) return;
      result = next;
      field('snippet-group').hidden = !next.snippets;
      snippet.value = 'html';
      renderCode();
      if (next.preview) {
        previewUrl = createSessionUrl(next.preview);
        preview.src = previewUrl;
        preview.hidden = false;
      }
      summary.textContent = next.summary ?? (next.blob ? `${next.filename} · ${formatBytes(next.blob.size)}` : 'Resultado pronto.');
      field('download').disabled = !next.blob;
    } catch (error) {
      if (job === revision) summary.textContent = error.message;
    } finally {
      field('run').disabled = false;
    }
  });

  field('copy').addEventListener('click', async () => {
    const value = outputCode();
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      if (outputCode() === value) summary.textContent = 'Código copiado.';
    } catch {
      if (outputCode() === value) summary.textContent = 'A área de transferência não está disponível. Use o botão Baixar.';
    }
  });
  field('download').addEventListener('click', () => {
    if (result?.blob) downloadBlob(result.blob, result.filename);
  });
  showFields();

  function chooseFiles(kind, explicit) {
    if (kind === 'base64-decode') return [];
    const multiple = kind === 'atlas' || kind === 'budget';
    const items = multiple ? getItems() : [getSelectedItem()].filter(Boolean);
    const files = explicit.length ? explicit : items.map((item) => {
      if (field('source').value === 'optimized' && item.outputBlob) {
        return new File([item.outputBlob], buildOutputFilename(item.file.name, item.outputFormat), { type: item.outputBlob.type });
      }
      return VIDEO_INPUT_TYPES.has(item.mimeType)
        ? new File([item.originalPreview], 'poster.png', { type: 'image/png' })
        : item.file;
    });
    if (!files.length) throw new Error('Selecione um arquivo para usar a ferramenta.');
    if (files.length > 20 || files.some((file) => file.size > MAX_FILE_SIZE_BYTES)) {
      throw new Error('Selecione até 20 arquivos de no máximo 50 MB cada.');
    }
    return multiple ? files : files.slice(0, 1);
  }

  function readSettings() {
    if (tool.value === 'responsive') {
      const widths = field('widths').value.trim().split(/[\s,]+/).map(Number);
      if (!widths.length || widths.length > 8 || widths.some((w) => !Number.isInteger(w) || w < 1 || w > 4096)) {
        throw new Error('Informe até 8 larguras de 1 a 4096 px separadas por vírgulas.');
      }
      return { widths, avif: field('avif').checked, alt: field('alt').value };
    }
    if (tool.value === 'map') return { areas: field('map-areas').value, alt: field('map-alt').value };
    if (tool.value === 'embedded') return { webp: field('embedded-webp').checked };
    if (tool.value === 'slice') {
      return Object.fromEntries(['cols', 'rows', 'margin', 'spacing'].map((key) => [key, Number(field(key).value)]));
    }
    return { format: field('code-format').value };
  }
}

async function convertBase64(kind, file, value) {
  const { encodeBase64, decodeBase64 } = await import('../devtools/svg-base64-config.js');
  if (kind === 'base64-encode') {
    const encoded = encodeBase64(await file.arrayBuffer(), file.type || 'application/octet-stream');
    return { code: encoded.dataUri, blob: new Blob([encoded.dataUri]), filename: `${file.name}.base64.txt` };
  }

  if (!value.trim() || value.length > 70_000_000) throw new Error('Cole um Base64 ou Data URI de até 70 MB.');
  let result;
  try {
    result = decodeBase64(value);
  } catch {
    throw new Error('O texto não contém um Base64 válido.');
  }
  if (!result.bytes.length) throw new Error('O texto não contém bytes.');
  const { detectImageFormat } = await import('../analysis/metadata.js');
  let format = detectImageFormat(result.bytes);
  if (format === 'unknown') {
    const header = String.fromCharCode(...result.bytes.subarray(0, 12));
    if (/^GIF8[79]a/.test(header)) format = 'gif';
    if (header.slice(4, 8) === 'ftyp' && ['avif', 'avis'].includes(header.slice(8, 12))) format = 'avif';
  }
  const types = { jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif' };
  const type = types[format] || 'application/octet-stream';
  const blob = new Blob([result.bytes], { type });
  const filename = `pixlim-decodificado.${types[format] ? (format === 'jpeg' ? 'jpg' : format) : 'bin'}`;
  let preview;
  if (types[format]) {
    try {
      const bitmap = await createImageBitmap(blob);
      try {
        preview = await canvasToBlob(renderImage(bitmap, 640, 640), 'image/png');
      } finally {
        bitmap.close();
      }
    } catch {
      // The payload is still available for download when the browser cannot decode its raster format.
    }
  }
  return { preview, blob, filename };
}

async function budgetReport(files, pageKb, imageKb, connection) {
  const { validatePerformanceBudget, simulateLcpImpact } = await import('../devtools/perf-budget.js');
  const assets = files.map(({ name, size }) => ({ name, bytes: size }));
  const budget = validatePerformanceBudget(assets, { maxPageBytes: pageKb * 1024, maxImageBytes: imageKb * 1024 });
  const simulation = simulateLcpImpact(assets, { connection });
  const data = JSON.stringify({ budget, simulation }, null, 2);
  const summary = `${budget.passed ? 'Dentro do orçamento' : 'Orçamento excedido'} · ${formatBytes(budget.totalBytes)} · LCP estimado: ${simulation.estimatedLcpMs} ms.`;
  return { filename: 'pixlim-orcamento.json', code: data, blob: new Blob([data], { type: 'application/json' }), summary };
}
