import { PRESET_CATEGORIES } from './platforms.js';

const STORAGE_KEY = 'pixlim:custom-presets:v1';
const VALID_FITS = new Set(['cover', 'contain', 'max', 'stretch']);
const VALID_FORMATS = new Set(['webp', 'jpeg', 'png', 'avif', 'pdf']);

/**
 * Validate and normalize a custom preset definition (Feature 350).
 * @param {Record<string, any>} input
 * @returns {import('./platforms.js').PlatformPreset}
 */
export function validateCustomPreset(input) {
  if (!input || typeof input !== 'object') {
    throw new Error('Preset deve ser um objeto válido.');
  }

  const name = String(input.name || '').trim();
  if (!name) {
    throw new Error('Nome do preset é obrigatório.');
  }

  const slug = name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  const id = String(input.id || `custom-${slug || Date.now()}`).trim();
  const format = String(input.format || 'webp').toLowerCase();
  if (!VALID_FORMATS.has(format)) {
    throw new Error(`Formato inválido: ${format}`);
  }

  const fit = String(input.fit || 'max').toLowerCase();
  if (!VALID_FITS.has(fit)) {
    throw new Error(`Modo de ajuste inválido: ${fit}`);
  }

  const width = input.width == null ? null : Math.max(1, Math.round(Number(input.width)));
  const height = input.height == null ? null : Math.max(1, Math.round(Number(input.height)));
  if (width !== null && (!Number.isFinite(width) || width > 8192)) throw new Error('Largura inválida.');
  if (height !== null && (!Number.isFinite(height) || height > 8192)) throw new Error('Altura inválida.');

  if (width && height && width * height > 16_777_216) {
    throw new Error('O preset deve ter até 16,8 megapixels.');
  }

  const maxBytes =
    input.maxBytes == null || input.maxBytes === ''
      ? null
      : Math.max(1024, Math.round(Number(input.maxBytes)));
  const quality =
    input.quality == null ? 0.85 : Math.min(1, Math.max(0.05, Number(input.quality)));

  if (maxBytes !== null && !Number.isFinite(maxBytes)) throw new Error('Tamanho máximo inválido.');
  if (!Number.isFinite(quality)) throw new Error('Qualidade inválida.');

  return {
    id,
    featureNumber: 350,
    name,
    category: PRESET_CATEGORIES.CUSTOM,
    icon: String(input.icon || '⚙️'),
    description: String(input.description || `Preset personalizado: ${name}`),
    width,
    height,
    fit,
    format,
    maxBytes,
    quality,
    background: input.background ? String(input.background) : null,
    dpi: input.dpi ? Number(input.dpi) : undefined,
    aspectRatio: input.aspectRatio ? String(input.aspectRatio) : undefined,
    progressive: Boolean(input.progressive),
    tags: Array.isArray(input.tags) ? input.tags.map(String) : ['custom']
  };
}

/**
 * Create a CustomPresetManager backed by localStorage (or an injected/in-memory store for Node/tests).
 * @param {{ storage?: { getItem(k: string): string|null, setItem(k: string, v: string): void } }} [options]
 */
export function createCustomPresetManager(options = {}) {
  const memoryFallback = new Map();
  let defaultBrowserStorage = null;
  if (typeof window !== 'undefined') {
    try {
      defaultBrowserStorage = window.localStorage || null;
    } catch {
      defaultBrowserStorage = null;
    }
  }
  const storage =
    options.storage ||
    defaultBrowserStorage || {
      getItem: (k) => memoryFallback.get(k) ?? null,
      setItem: (k, v) => memoryFallback.set(k, v)
    };

  function readAll() {
    try {
      const raw = storage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function writeAll(presets) {
    storage.setItem(STORAGE_KEY, JSON.stringify(presets));
  }

  return {
    list() {
      return readAll();
    },

    get(id) {
      return readAll().find((p) => p.id === id) || null;
    },

    save(input) {
      const normalized = validateCustomPreset(input);
      const all = readAll();
      const idx = all.findIndex((p) => p.id === normalized.id);
      if (idx >= 0) {
        all[idx] = normalized;
      } else {
        all.push(normalized);
      }
      writeAll(all);
      return normalized;
    },

    remove(id) {
      const all = readAll();
      const filtered = all.filter((p) => p.id !== id);
      if (filtered.length === all.length) return false;
      writeAll(filtered);
      return true;
    },

    clear() {
      writeAll([]);
    },

    exportJson() {
      return JSON.stringify({ version: 1, presets: readAll() }, null, 2);
    },

    importJson(jsonString, { merge = true } = {}) {
      const parsed = JSON.parse(jsonString);
      const list = Array.isArray(parsed) ? parsed : parsed?.presets;
      if (!Array.isArray(list)) {
        throw new Error('JSON de presets inválido.');
      }
      const validated = list.map(validateCustomPreset);
      if (!merge) {
        writeAll(validated);
        return validated;
      }
      const existing = readAll();
      const byId = new Map(existing.map((p) => [p.id, p]));
      for (const item of validated) {
        byId.set(item.id, item);
      }
      const merged = [...byId.values()];
      writeAll(merged);
      return merged;
    }
  };
}
