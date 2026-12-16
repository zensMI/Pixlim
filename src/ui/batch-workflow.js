import { compileWorkflow } from '../batch/workflow-settings.js';
import { createBatchWorkflowRunner, exportWorkflowJson, importWorkflowJson } from '../batch/workflow-runner.js';
import { downloadBlob } from '../utils/download.js';
import { formatBytes } from '../utils/format-bytes.js';

const STORAGE_KEY = 'pixlim:batch-workflow:v1';
const example = {
  name: 'Produto quadrado',
  steps: [
    { type: 'auto-orient' },
    { type: 'crop', ratio: '1:1' },
    { type: 'resize', width: 1080, height: 1080 },
    { type: 'sharpen' },
    { type: 'encode', format: 'webp', quality: 0.82, maxBytes: 307200 }
  ]
};

export function bindBatchWorkflow(panel, getItems) {
  const editor = panel.querySelector('#batch-workflow-json');
  const enabled = panel.querySelector('#batch-workflow-enabled');
  const status = panel.querySelector('#batch-workflow-status');
  const importFile = panel.querySelector('#batch-workflow-import');
  let compiled;
  let initial;
  try { initial = localStorage.getItem(STORAGE_KEY); } catch { /* Use the example in private browsing. */ }
  editor.value = initial || JSON.stringify(example, null, 2);

  function read() {
    if (editor.value.length > 64 * 1024) throw new Error('O workflow deve ter até 64 KB.');
    return compileWorkflow(importWorkflowJson(editor.value));
  }

  editor.addEventListener('input', () => {
    enabled.checked = false;
    compiled = null;
    status.textContent = '';
  });
  enabled.addEventListener('change', () => {
    if (!enabled.checked) {
      compiled = null;
      status.textContent = 'Ajustes do compressor ativos.';
      return;
    }
    try {
      compiled = read();
      try { localStorage.setItem(STORAGE_KEY, exportWorkflowJson(compiled.workflow)); } catch { /* Keep the current session usable. */ }
      status.textContent = `Workflow ativo: ${compiled.workflow.name}`;
    } catch (error) {
      enabled.checked = false;
      status.textContent = error.message;
    }
  });

  importFile.addEventListener('change', async () => {
    const file = importFile.files[0];
    importFile.value = '';
    if (!file) return;
    try {
      if (file.size > 64 * 1024) throw new Error('O workflow deve ter até 64 KB.');
      const data = compileWorkflow(importWorkflowJson(await file.text()));
      editor.value = exportWorkflowJson(data.workflow);
      enabled.checked = true;
      enabled.dispatchEvent(new Event('change'));
    } catch (error) {
      status.textContent = error.message;
    }
  });

  panel.querySelector('#batch-workflow-export').addEventListener('click', () => {
    try {
      const source = exportWorkflowJson(read().workflow);
      downloadBlob(new Blob([source], { type: 'application/json' }), 'pixlim-workflow.json');
    } catch (error) {
      status.textContent = error.message;
    }
  });

  panel.querySelector('#batch-workflow-dry').addEventListener('click', async () => {
    try {
      const items = getItems();
      if (!items.length) throw new Error('Adicione imagens ao lote para estimar a saída.');
      const runner = createBatchWorkflowRunner({ workflow: read().workflow });
      runner.enqueue(items.map((item) => ({
        id: item.id, name: item.file.name, width: item.width, height: item.height, originalSize: item.file.size
      })));
      const report = await runner.run({ dryRun: true });
      const total = report.results.reduce((sum, { outputSize }) => sum + outputSize, 0);
      status.textContent = `Estimativa do workflow: ${formatBytes(total)} para ${items.length} imagens.`;
    } catch (error) {
      status.textContent = error.message;
    }
  });

  return (item) => compiled && ({
    mode: compiled.mode,
    options: {
      originalType: item.mimeType, steps: compiled.steps, requestedFormat: compiled.requestedFormat,
      quality: compiled.quality, maxQuality: compiled.quality, targetBytes: compiled.targetBytes
    }
  });
}
