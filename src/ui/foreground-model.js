import { assets, modelStore, modelUrl, runtimeFiles } from '../ai/onnx.js';
import { installVerified } from '../ai/install.js';

export function bindForegroundModel(field, change) {
  const files = [...runtimeFiles, 'u2netp.onnx'];
  const option = field('removal').querySelector('[value="u2netp"]');
  const install = field('install'), remove = field('delete'), status = field('model');
  let busy = false;
  const size = list => (list.reduce((total, file) => total + assets[file].bytes, 0) / 1e6)
    .toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + ' MB';

  async function update(action) {
    if (busy) return;
    busy = install.disabled = remove.disabled = true;
    try {
      const store = await modelStore();
      const keys = new Set((await store.keys()).map(key => key.url));
      const missing = files.filter(file => !keys.has(modelUrl(file)));
      if (action === 'install') {
        status.textContent = 'Baixando e verificando o pacote…';
        await installVerified(store, missing, assets, modelUrl);
      } else if (action === 'delete') {
        if (option.selected) {
          field('removal').value = '';
          change();
        }
        await Promise.all(files.map(file => store.delete(modelUrl(file))));
      }
      const cached = new Set((await store.keys()).map(key => key.url));
      const present = files.filter(file => cached.has(modelUrl(file)));
      option.disabled = present.length !== files.length;
      install.disabled = !option.disabled;
      remove.disabled = !present.length;
      status.textContent = option.disabled
        ? 'U²-NetP · baixar ' + size(files.filter(file => !cached.has(modelUrl(file))))
        : 'U²-NetP disponível offline · ' + size(present) + ' em cache';
    } catch {
      status.textContent = 'Pacote indisponível. Confira a conexão e o armazenamento local.';
      install.disabled = remove.disabled = false;
    } finally {
      busy = false;
    }
  }
  install.onclick = () => update('install');
  remove.onclick = () => update('delete');
  field('panel').addEventListener('toggle', () => { if (field('panel').open) void update(); });
}
