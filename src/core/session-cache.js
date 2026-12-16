// Only cache deterministic jobs with plain, serializable settings. Keep the
// encoder result separate from metadata and file-name changes made by the UI.
export function createSessionCache(maxBytes = 48 * 1024 * 1024, maxEntries = 32) {
  const entries = new Map();
  let total = 0;
  function clear() { entries.clear(); total = 0; }
  function remove(key) {
    const entry = entries.get(key);
    if (entry) total -= entry.size;
    entries.delete(key);
  }
  function keyFor(id, mode, options) {
    if (options.journalism || options.animationFile || options.capturedFrames) return null;
    let valid = true;
    const key = JSON.stringify([id, mode, options], (_, value) => {
      if (value && typeof value === 'object' && !Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype) {
        valid = false;
        return null;
      }
      return value;
    });
    return valid && key.length < 65536 ? key : null;
  }
  return {
    clear,
    async run(id,mode,options,encode) {
      const key = keyFor(id,mode,options);
      if (!key) return encode();
      const entry = entries.get(key);
      if (entry) {
        entries.delete(key);
        entries.set(key,entry);
        return { ...entry.result, cached: true };
      }
      const result = await encode();
      const size = [...new Set([result.blob,result.previewBlob,result.thumbnail])].reduce((n,blob) => n + (blob?.size || 0),0);
      if (size && size <= maxBytes) {
        remove(key);
        entries.set(key,{ result: { ...result }, size });
        total += size;
        while (total > maxBytes || entries.size > maxEntries) remove(entries.keys().next().value);
      }
      return result;
    }
  };
}
