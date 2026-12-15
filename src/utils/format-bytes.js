/**
 * Format byte count into human-readable string (B, KB, MB, GB).
 * @param {number} bytes
 * @param {number} decimals
 * @returns {string}
 */
export function formatBytes(bytes, decimals = 1) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), sizes.length - 1);
  const value = bytes / Math.pow(k, i);
  return `${i === 0 ? Math.round(value) : value.toFixed(dm)} ${sizes[i]}`;
}

/**
 * Calculate percentage savings between original and compressed sizes.
 * Negative return means file grew.
 * @param {number} originalBytes
 * @param {number} compressedBytes
 * @returns {number}
 */
export function calcSavingsPercent(originalBytes, compressedBytes) {
  if (!originalBytes || originalBytes <= 0) return 0;
  return ((originalBytes - compressedBytes) / originalBytes) * 100;
}

/**
 * Parse user target input (number + unit) into bytes.
 * @param {number} value
 * @param {'KB'|'MB'} unit
 * @returns {number}
 */
export function toBytes(value, unit = 'KB') {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return unit === 'MB' ? Math.round(num * 1024 * 1024) : Math.round(num * 1024);
}
