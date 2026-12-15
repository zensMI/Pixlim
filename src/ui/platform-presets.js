import { createCustomPresetManager, listAllPresets, resolvePreset } from '../presets/index.js';
import { downloadBlob } from '../utils/download.js';
import { showToast } from './toast.js';

const PACK_PRESETS = new Set(['favicon-pack', 'twitch-emotes']);

export function bindPlatformPresets(panel, onChange) {
  const manager = createCustomPresetManager();
  const select = panel.querySelector('#platform-preset');
  const variant = panel.querySelector('#preset-variant');
  const variantField = panel.querySelector('#preset-variant-field');
  const description = panel.querySelector('#preset-description');
  const form = panel.querySelector('#custom-preset-form');
  const remove = panel.querySelector('#delete-custom-preset');

  function fillChoices(value = select.value) {
    select.replaceChildren();
    for (const preset of listAllPresets(manager)) {
      select.add(new Option(`${preset.icon} ${preset.name}`, preset.id));
    }
    if ([...select.options].some((option) => option.value === value)) select.value = value;
    fillVariants();
  }

  function fillVariants() {
    const preset = resolvePreset(select.value, manager);
    const variants = preset?.variants ?? [];
    variant.replaceChildren(new Option(PACK_PRESETS.has(preset?.id) ? 'Pacote completo' : 'Padrão', ''));
    for (const option of variants) variant.add(new Option(option.label, option.id));
    variantField.hidden = variants.length === 0;
    description.textContent = preset?.description ?? '';
    remove.hidden = preset?.category !== 'custom';
    onChange();
  }

  select.addEventListener('change', fillVariants);
  variant.addEventListener('change', onChange);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const fields = new FormData(form);
    const preset = {
      name: fields.get('name'), icon: fields.get('icon'),
      width: Number(fields.get('width')) || null, height: Number(fields.get('height')) || null,
      maxBytes: Number(fields.get('max-kb')) * 1024 || null,
      fit: fields.get('fit'), format: fields.get('format'),
      quality: Number(fields.get('quality')) / 100
    };
    try {
      const saved = manager.save(preset);
      fillChoices(saved.id);
      form.reset();
      showToast('Preset salvo neste navegador.', 'success');
    } catch (error) {
      showToast(error.message, 'error');
    }
  });

  remove.addEventListener('click', () => {
    try {
      manager.remove(select.value);
      fillChoices();
    } catch (error) {
      showToast(error.message, 'error');
    }
  });

  panel.querySelector('#export-custom-presets').addEventListener('click', () => {
    downloadBlob(new Blob([manager.exportJson()], { type: 'application/json' }), 'pixlim-presets.json');
  });
  const importInput = panel.querySelector('#import-custom-presets');
  importInput.addEventListener('change', async () => {
    const file = importInput.files[0];
    importInput.value = '';
    if (!file) return;
    try {
      if (file.size > 256 * 1024) throw new Error('O JSON deve ter até 256 KB.');
      manager.importJson(await file.text());
      fillChoices();
      showToast('Presets personalizados importados.', 'success');
    } catch (error) {
      showToast(error.message, 'error');
    }
  });

  fillChoices();
  return {
    value() {
      const preset = resolvePreset(select.value, manager);
      const selected = preset?.variants?.find(({ id }) => id === variant.value);
      return { ...preset, ...selected, pack: !selected && PACK_PRESETS.has(preset?.id) };
    },
    selection() {
      return { preset: select.value, presetVariant: variant.value || null };
    },
    select(id, variantId) {
      if (!resolvePreset(id, manager)) return false;
      select.value = id;
      fillVariants();
      if (variantId && [...variant.options].some((option) => option.value === variantId)) variant.value = variantId;
      return true;
    }
  };
}
