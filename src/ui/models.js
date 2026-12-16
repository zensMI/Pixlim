import { assets, modelStore, modelUrl, runtimeFiles } from '../ai/onnx.js';
import { installVerified } from '../ai/install.js';

const panels = [];
let busy = false;
const size = files => (files.reduce((total, file) => total + assets[file].bytes, 0) / 1e6)
  .toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + ' MB';

async function update(panel, action) {
  if (busy) return;
  busy = true;
  for (const p of panels) p.install.disabled = p.remove.disabled = true;
  try {
    const store = await modelStore();
    const keys = async () => new Set((await store.keys()).map(key => key.url));
    let cached = await keys();
    if (action === 'install') {
      panel.status.textContent = 'Baixando e verificando o pacote…';
      const missing = [...runtimeFiles, ...panel.files].filter(file => !cached.has(modelUrl(file)));
      await installVerified(store, missing, assets, modelUrl);
    } else if (action === 'delete') {
      if (panel.options.some(option => option.selected)) {
        panel.select.selectedIndex = 0;
        panel.change();
      }
      await Promise.all(panel.files.map(file => store.delete(modelUrl(file))));
      const remaining = await keys();
      if (![...remaining].some(url => url.endsWith('.onnx'))) {
        await Promise.all(runtimeFiles.map(file => store.delete(modelUrl(file))));
      }
    }
    cached = await keys();
    const total = size(Object.keys(assets).filter(file => cached.has(modelUrl(file))));
    for (const p of panels) {
      const missing = [...runtimeFiles, ...p.files].filter(file => !cached.has(modelUrl(file)));
      for (const option of p.options) option.disabled = !!missing.length;
      if (p.extra) p.extra.disabled = !!missing.length;
      p.install.disabled = !missing.length;
      p.remove.disabled = !p.files.some(file => cached.has(modelUrl(file)));
      const state = missing.length ? 'baixar ' + size(missing) : 'disponível offline';
      p.status.textContent = p.label + ' · ' + state + ' · ' + total + ' em cache ONNX';
    }
  } catch {
    panel.status.textContent = 'Pacote indisponível. Confira a conexão e o armazenamento local.';
    for (const p of panels) p.install.disabled = p.remove.disabled = false;
  } finally {
    busy = false;
  }
}

export function bindModel(field, change, container, key, file, label, extra) {
  const select = field(key);
  const panel = {
    files: [file].flat(), label, select, change, extra, options: [...select.querySelectorAll('option:disabled')],
    install: field('install'), remove: field('delete'), status: field('model')
  };
  panels.push(panel);
  panel.install.onclick = () => update(panel, 'install');
  panel.remove.onclick = () => update(panel, 'delete');
  field(container).addEventListener('toggle', () => {
    if (field(container).open) void update(panel);
  });
}
