import {
  PLATFORM_PRESETS,
  PRESET_CATEGORIES,
  getBuiltInPreset,
  listBuiltInPresets
} from './platforms.js';
import { createCustomPresetManager, validateCustomPreset } from './custom-presets.js';

export {
  PLATFORM_PRESETS,
  PRESET_CATEGORIES,
  getBuiltInPreset,
  listBuiltInPresets,
  createCustomPresetManager,
  validateCustomPreset
};

/**
 * Resolve any preset by ID across built-in and custom presets.
 * @param {string} id
 * @param {ReturnType<typeof createCustomPresetManager>} [customManager]
 */
export function resolvePreset(id, customManager) {
  return getBuiltInPreset(id) || (customManager ? customManager.get(id) : null);
}

/**
 * List all presets (built-in + custom).
 * @param {ReturnType<typeof createCustomPresetManager>} [customManager]
 * @param {{ category?: string, query?: string }} [filter]
 */
export function listAllPresets(customManager, filter = {}) {
  const builtIn = listBuiltInPresets(filter);
  const custom = customManager ? customManager.list() : [];
  if (!custom.length) return builtIn;

  const q = filter.query ? filter.query.trim().toLowerCase() : '';
  const filteredCustom = custom.filter((p) => {
    if (filter.category && p.category !== filter.category) return false;
    if (!q) return true;
    return p.name.toLowerCase().includes(q) || p.id.toLowerCase().includes(q);
  });
  return [...builtIn, ...filteredCustom];
}
