import { DEFAULT_SETTINGS } from './background.js';

const appUrlEl = document.getElementById('app-url');
const presetEl = document.getElementById('preset');
const formatEl = document.getElementById('format');
const targetEl = document.getElementById('target');
const saveBtn = document.getElementById('save-btn');
const openBtn = document.getElementById('open-btn');
const statusEl = document.getElementById('status');

function loadSettings() {
  if (!globalThis.chrome?.storage?.sync) return;
  globalThis.chrome.storage.sync.get(DEFAULT_SETTINGS, (items) => {
    appUrlEl.value = items.appUrl;
    presetEl.value = items.preset;
    formatEl.value = items.format;
    targetEl.value = items.target;
  });
}

saveBtn?.addEventListener('click', () => {
  const next = {
    appUrl: appUrlEl.value.trim() || DEFAULT_SETTINGS.appUrl,
    preset: presetEl.value,
    format: formatEl.value,
    target: targetEl.value.trim() || DEFAULT_SETTINGS.target
  };
  globalThis.chrome?.storage?.sync?.set(next, () => {
    statusEl.textContent = 'Configurações salvas.';
    setTimeout(() => { statusEl.textContent = ''; }, 2000);
  });
});

openBtn?.addEventListener('click', () => {
  const url = appUrlEl.value.trim() || DEFAULT_SETTINGS.appUrl;
  globalThis.chrome?.tabs?.create({ url });
});

loadSettings();
