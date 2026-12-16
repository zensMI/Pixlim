import { createSessionUrl, releaseSessionUrl } from '../utils/session-urls.js';
import { renderImage, canvasToBlob } from '../core/compressor.js';
import { stampText } from '../pipeline/stamps.js';
import { readMetadata } from '../analysis/metadata.js';

async function readLogo(file) {
  if (!['image/png', 'image/svg+xml'].includes(file.type)) throw new Error('Use um logo PNG ou SVG.');
  const url = createSessionUrl(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight) throw new Error('Logo sem dimensões.');
    const canvas = renderImage(image, 2048, 2048);
    return canvasToBlob(canvas, 'image/png');
  } finally {
    releaseSessionUrl(url);
  }
}

export function bindStampEditor(onChange) {
  const field = (name) => document.getElementById('stamp-' + name);
  const layers = field('layers');
  const base = layers.firstElementChild;
  const template = base.cloneNode(true);
  const control = (layer, key) => layer.querySelector('[data-stamp="' + key + '"]');
  const status = field('status');
  const storageKey = 'pixlim.stamp.templates.v1';
  const list = field('list');
  const logos = new WeakMap();
  let templates = [];
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) || '[]');
    if (Array.isArray(stored)) templates = stored.filter((entry) => entry?.name && Array.isArray(entry.layers));
  } catch { /* Storage may be disabled. */ }

  function update() {
    Array.from(layers.children).forEach((layer, i) => {
      layer.querySelector('legend').textContent = 'Camada ' + (i + 1);
      const kind = control(layer, 'kind').value;
      for (const label of layer.querySelectorAll('[data-for]')) label.hidden = !label.dataset.for.split(' ').includes(kind);
    });
  }

  function add(values = {}) {
    const layer = template.cloneNode(true);
    layer.querySelector('[id]').removeAttribute('id');
    layer.querySelector('[data-remove]').textContent = 'Remover camada';
    layers.append(layer);
    apply(layer, values);
    update();
    return layer;
  }

  function apply(layer, values) {
    for (const input of layer.querySelectorAll('[data-stamp]')) {
      const key = input.dataset.stamp;
      if (input.type === 'file') input.value = '';
      else if (input.type === 'checkbox') input.checked = Boolean(values[key]);
      else input.value = values[key] ?? control(template, key).value;
    }
  }

  function read(layer, assets) {
    const result = {};
    for (const input of layer.querySelectorAll('[data-stamp]')) {
      const key = input.dataset.stamp;
      if (input.type === 'file') {
        if (assets && !input.parentElement.hidden) result[key] = input.files[0];
      } else if (input.type === 'number') {
        result[key] = Math.min(+input.max, Math.max(+input.min, Number(input.value)));
      } else if (input.type === 'checkbox') result[key] = input.checked;
      else result[key] = key === 'position' ? Number(input.value) : input.value;
    }
    return result;
  }

  layers.oninput = (event) => {
    const input = event.target;
    const layer = input.closest('fieldset');
    const key = input.dataset.stamp;
    if (key === 'kind') {
      const qr = input.value === 'qr';
      control(layer, 'size').value = qr || input.value === 'logo' ? 25 : 5;
      control(layer, 'opacity').value = qr ? 100 : 85;
      update();
    }
    if (key === 'tile' && input.checked && !Number(control(layer, 'angle').value)) control(layer, 'angle').value = -30;
    status.textContent = '';
    onChange();
  };
  layers.onclick = (event) => {
    if (!event.target.matches('[data-remove]')) return;
    const layer = event.target.closest('fieldset');
    if (layer === base) apply(base, {});
    else layer.remove();
    update();
    onChange();
  };
  field('add').onclick = () => control(add(), 'text').focus();
  for (const key of ['sample', 'secret']) {
    field(key).onclick = () => {
      const values = { text: field(key).textContent, position: 4, angle: -28, size: 11, opacity: 55, outline: true };
      if (control(base, 'text').value || control(base, 'kind').value !== 'text') add(values);
      else apply(base, values);
      update();
      onChange();
    };
  }
  field('dual').onchange = onChange;

  function populate() {
    list.replaceChildren(...templates.map(({ name }, i) => new Option(name, i)));
    field('load').disabled = field('delete').disabled = !templates.length;
  }
  function persist(next) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
      templates = next;
      populate();
      return true;
    } catch {
      status.textContent = 'Armazenamento local indisponível.';
      return false;
    }
  }
  field('save').onclick = () => {
    const name = field('name').value.trim();
    if (!name) { status.textContent = 'Informe um nome para o modelo.'; return; }
    const entry = { name, layers: Array.from(layers.children, (layer) => read(layer, false)) };
    if (persist([entry, ...templates.filter((item) => item.name !== name)])) status.textContent = 'Modelo salvo.';
  };
  field('delete').onclick = () => {
    if (persist(templates.filter((_, i) => i !== list.selectedIndex))) status.textContent = 'Modelo excluído.';
  };
  field('load').onclick = () => {
    const entry = templates[list.selectedIndex];
    field('name').value = entry.name;
    layers.replaceChildren(base);
    apply(base, entry.layers[0] || {});
    entry.layers.slice(1).forEach(add);
    update();
    status.textContent = 'Modelo carregado. Se necessário, selecione novamente o logo e a fonte.';
    onChange();
  };
  populate();
  update();

  return () => {
    const entries = Array.from(layers.children, (layer) => read(layer, true))
      .filter((layer) => layer.kind === 'logo' ? layer.logo : layer.text.trim() || layer.logo);
    return {
      dual: field('dual').checked && entries.length > 0,
      async resolve(item, sequence, privateMode) {
        const needsDate = entries.some((layer) => layer.text.includes('{data}'));
        const exif = needsDate && !privateMode ? readMetadata(await item.file.arrayBuffer()).exif : {};
        const result = [];
        for (const layer of entries) {
          const text = stampText(layer.text, {
            name: privateMode ? 'imagem' : item.file.name, sequence,
            date: exif.DateTimeOriginal || exif.DateTime
          });
          if (!text.trim() && !layer.logo) {
            if (layer.text.includes('{data}')) status.textContent = 'Carimbo omitido por falta de data EXIF ou pelo modo Jornalismo.';
            continue;
          }
          if (layer.logo && !logos.has(layer.logo)) logos.set(layer.logo, readLogo(layer.logo));
          result.push({ ...layer, text, logo: layer.logo && await logos.get(layer.logo) });
        }
        return result;
      }
    };
  };
}
