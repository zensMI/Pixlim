import { bindOcr } from './ocr.js';
import { bindMetadataReport, inspectBlob } from './metadata-report.js';
import { bindVisualAudit } from './visual-audit.js';
import { downloadBlob } from '../utils/download.js';

export function bindImageAnalysis({ inspect, exportButton, summary, palette, getItem }) {
  const refreshOcr = bindOcr(getItem);
  const report = bindMetadataReport();
  const refreshAudit = bindVisualAudit(getItem, palette);
  let metadataReport;
  let reportItem;
  let reportOutput;

  function reset() {
    refreshOcr();
    report.reset();
    reportItem = null;
    reportOutput = null;
    metadataReport = null;
    exportButton.disabled = true;
    inspect.disabled = !getItem()?.outputBlob;
    summary.textContent = '';
    void refreshAudit();
  }

  inspect.addEventListener('click', async () => {
    const item = getItem();
    if (!item?.outputBlob) return;
    report.reset();
    metadataReport = null;
    reportItem = item;
    reportOutput = item.outputBlob;
    inspect.disabled = true;
    exportButton.disabled = true;
    summary.textContent = 'Analisando…';

    const current = () => reportItem === item && getItem() === item && reportOutput === item.outputBlob;
    try {
      const metadata = await inspectBlob(item.file);
      if (!current()) return;
      const outputMetadata = await inspectBlob(reportOutput);
      if (!current()) return;
      metadataReport = { filename: item.file.name, ...metadata, output: outputMetadata };
      report.display(metadataReport, item.file);
      exportButton.disabled = false;
      const details = [metadata.privacyRisk?.hasGPS ? 'GPS presente' : 'GPS não detectado nos campos lidos'];
      if (metadata.aiPrompt) details.push('Prompt de IA presente');
      summary.textContent = details.join(' · ');
    } catch {
      if (current()) summary.textContent = metadataReport ? 'Métricas visuais indisponíveis.' : 'Falha ao analisar a imagem.';
    } finally {
      if (current()) inspect.disabled = false;
    }
  });

  exportButton.addEventListener('click', () => {
    if (!metadataReport || reportItem !== getItem()) return;
    const baseName = metadataReport.filename.replace(/\.[^.]+$/, '');
    const blob = new Blob([JSON.stringify(metadataReport, null, 2)], { type: 'application/json' });
    downloadBlob(blob, `${baseName}-metadados.json`);
  });

  return { reset };
}
