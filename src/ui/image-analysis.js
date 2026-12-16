import { bindMetadataReport, inspectBlob } from './metadata-report.js';
import { renderImage } from '../core/compressor.js';
import { downloadBlob } from '../utils/download.js';

export function bindImageAnalysis({ inspect, exportButton, summary, palette, getItem }) {
  const report = bindMetadataReport();
  let metadataReport;
  let reportItem;
  let reportOutput;

  function reset() {
    report.reset();
    reportItem = null;
    reportOutput = null;
    metadataReport = null;
    exportButton.disabled = true;
    inspect.disabled = !getItem()?.outputBlob;
    summary.textContent = '';
    palette.replaceChildren();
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
    palette.replaceChildren();
    const current = () => reportItem === item && getItem() === item && reportOutput === item.outputBlob;
    try {
      const metadata = await inspectBlob(item.file);
      if (!current()) return;
      const outputMetadata = await inspectBlob(reportOutput);
      if (!current()) return;
      metadataReport = { filename: item.file.name, ...metadata, output: outputMetadata };
      report.display(metadataReport, item.file);
      exportButton.disabled = false;
      const [{ computeSSIM, computePSNR }, { extractDominantPalette }] = await Promise.all([
        import('../analysis/metrics.js'), import('../analysis/color.js')
      ]);
      const original = await samplePixels(item.originalPreview);
      const colors = extractDominantPalette(original);
      const metrics = [];
      const sourceRatio = item.width / item.height;
      const resultRatio = item.outputWidth / item.outputHeight;
      if (Math.abs(resultRatio / sourceRatio - 1) < 0.02) {
        const output = await samplePixels(item.outputPreview, original.width, original.height);
        metrics.push(`SSIM ${computeSSIM(original, output).ssim.toFixed(3)}`);
        const { psnr } = computePSNR(original, output);
        metrics.push(`PSNR ${Number.isFinite(psnr) ? psnr.toFixed(1) : '∞'} dB`);
      }

      if (!current()) return;
      const details = [metadata.privacyRisk?.hasGPS ? 'GPS presente' : 'GPS não detectado nos campos lidos'];
      if (metadata.aiPrompt) details.push('Prompt de IA presente');
      summary.textContent = [...metrics, ...details].join(' · ');
      exportButton.disabled = false;
      for (const { hex } of colors) {
        const color = document.createElement('span');
        color.className = 'palette-color';
        const swatch = document.createElement('span');
        swatch.style.backgroundColor = hex;
        swatch.setAttribute('aria-hidden', 'true');
        color.append(swatch, hex);
        palette.append(color);
      }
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

async function samplePixels(blob, width, height) {
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = width ? renderImage(bitmap, width, height) : renderImage(bitmap, 256, 256);
    if (width && (canvas.width !== width || canvas.height !== height)) {
      canvas.width = width;
      canvas.height = height;
      canvas.getContext('2d').drawImage(bitmap, 0, 0, width, height);
    }
    return canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  } finally {
    bitmap.close();
  }
}
