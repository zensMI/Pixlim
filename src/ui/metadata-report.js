import { bindOrientationPreview } from './orientation-preview.js';
import { formatExifCaption, computeSha256, readMetadata, scrubMetadata } from '../analysis/metadata.js';
import { downloadBlob } from '../utils/download.js';

export async function inspectBlob(blob) {
  const bytes = await blob.arrayBuffer();
  const sha256 = await computeSha256(bytes);
  try {
    return { sha256, ...readMetadata(bytes) };
  } catch {
    return { sha256, format: 'unknown' };
  }
}

function fields(meta) {
  const values = new Map([['SHA-256', meta.sha256], ['Formato', meta.format === 'unknown' ? 'Leitura indisponível' : meta.format]]);
  for (const key of ['exif', 'gps', 'iptc', 'xmp', 'icc', 'aiPrompt', 'textChunks']) {
    for (const [tag, value] of Object.entries(meta[key] ?? {})) {
      values.set(key + '.' + tag, typeof value === 'object' ? JSON.stringify(value, null, 2) : String(value));
    }
  }
  if (meta.hasThumbnail) values.set('EXIF Thumbnail', 'Indicador presente');
  if (meta.hasC2PA) values.set('C2PA', 'Indício de credencial de procedência');
  return values;
}

export function comparisonRows(source, output) {
  const a = fields(source);
  const b = fields(output);
  const rows = [['Campo', 'Original', 'Saída', 'Comparação']];
  for (const key of new Set([...a.keys(), ...b.keys()])) {
    const status = a.get(key) === b.get(key) ? 'Igual' :
      !b.has(key) ? 'Não lido na saída' : !a.has(key) ? 'Só na saída' : 'Alterado';
    rows.push([key, a.get(key) ?? '—', b.get(key) ?? '—', status]);
  }
  return rows;
}

export function comparisonCsv(rows) {
  const quote = (value) => {
    const safe = /^[\s]*[=+@-]/.test(value) && !/^-\d+(\.\d+)?$/.test(value) ? "'" + value : value;
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  return rows.map((row) => row.map(quote).join(',')).join('\r\n');
}

export function bindMetadataReport() {
  const orientation = bindOrientationPreview();
  const field = (id) => document.getElementById('metadata-' + id);
  const panel = field('report');
  const copy = field('copy');
  const csv = field('csv');
  const clean = field('clean');
  const notice = field('clean-status');
  let version = 0;
  const container = field('table');

  function reset() {
    orientation(null);
    panel.hidden = true;
    container.replaceChildren();
    field('warning').textContent = field('caption').textContent = '';
    copy.onclick = csv.onclick = clean.onclick = null;
    version++;
    notice.textContent = '';
  }

  function display(report, file) {
    orientation(file, report.exif?.Orientation);
    const token = version;
    clean.hidden = report.format !== 'png' || document.getElementById('journalism-mode').checked;
    clean.disabled = false;
    if (!clean.hidden) notice.textContent = 'A limpeza de prompts mantém os outros metadados do PNG original, inclusive dados pessoais.';
    clean.onclick = async () => {
      clean.disabled = true;
      try {
        const bytes = await file.arrayBuffer();
        if (token !== version) return;
        const { buffer, removedTags, after } = scrubMetadata(bytes, { mode: 'ai-prompts-only' });
        if (!removedTags.length) {
          notice.textContent = 'Nenhum campo de prompt reconhecido no PNG.';
          return;
        }
        if (after.aiPrompt) throw new Error('Prompt restante');
        const blob = new Blob([buffer], { type: 'image/png' });
        const bitmap = await createImageBitmap(blob);
        bitmap.close();
        if (token !== version) return;
        downloadBlob(blob, report.filename.replace(/\.[^.]+$/, '') + '-sem-prompt.png');
        notice.textContent = 'Campos removidos do original · ' + removedTags.join(', ') + '. Outros metadados foram mantidos.';
      } catch {
        if (token === version) notice.textContent = 'Não foi possível verificar o PNG após a limpeza.';
      } finally {
        if (token === version) clean.disabled = false;
      }
    };
    const warnings = [];
    for (const [label, meta] of [['Original', report], ['Saída', report.output]]) {
      const risks = [];
      if (meta.privacyRisk?.hasGPS) risks.push('localização GPS');
      if (meta.privacyRisk?.hasSerialNumber) risks.push('número de série');
      if (meta.hasThumbnail) risks.push('possível miniatura embutida');
      if (meta.aiPrompt) risks.push('prompt ou parâmetros de geração');
      if (risks.length) warnings.push(label + ' contém ' + risks.join(', ') + '.');
    }
    field('warning').textContent = warnings.join(' ');
    const caption = formatExifCaption(report);
    field('caption').textContent = caption;
    copy.hidden = !caption;
    copy.textContent = 'Copiar legenda EXIF';
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(caption);
        copy.textContent = 'Legenda copiada';
      } catch {
        copy.textContent = 'Selecione e copie a legenda acima';
      }
    };
    const rows = comparisonRows(report, report.output);
    const table = document.createElement('table');
    rows.forEach((row, index) => {
      const tr = table.insertRow();
      row.forEach((value, col) => {
        const cell = document.createElement(!index || !col ? 'th' : 'td');
        cell.textContent = value;
        tr.append(cell);
      });
    });
    container.replaceChildren(table);
    panel.hidden = false;
    csv.onclick = () => {
      const blob = new Blob(['\uFEFF', comparisonCsv(rows)], { type: 'text/csv;charset=utf-8' });
      downloadBlob(blob, report.filename.replace(/\.[^.]+$/, '') + '-metadados.csv');
    };
  }

  return { display, reset };
}
