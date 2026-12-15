export const DEFAULT_MAX_DIMENSION = 4096;

/**
 * Calculate target dimensions maintaining aspect ratio without ever upscaling.
 * @param {number} origW
 * @param {number} origH
 * @param {number} [maxW=DEFAULT_MAX_DIMENSION]
 * @param {number} [maxH=DEFAULT_MAX_DIMENSION]
 * @returns {{ w: number, h: number }}
 */
export function calcSize(origW, origH, maxW = DEFAULT_MAX_DIMENSION, maxH = DEFAULT_MAX_DIMENSION) {
  const safeMaxW = maxW && maxW > 0 ? maxW : DEFAULT_MAX_DIMENSION;
  const safeMaxH = maxH && maxH > 0 ? maxH : DEFAULT_MAX_DIMENSION;

  if (origW <= safeMaxW && origH <= safeMaxH) {
    return { w: origW, h: origH };
  }

  const ratio = Math.min(safeMaxW / origW, safeMaxH / origH);
  return {
    w: Math.max(1, Math.round(origW * ratio)),
    h: Math.max(1, Math.round(origH * ratio))
  };
}

/**
 * Calculate scaled dimensions by percentage (1 - 100), never upscaling.
 * @param {number} origW
 * @param {number} origH
 * @param {number} percent
 * @returns {{ w: number, h: number }}
 */
export function calcPercentSize(origW, origH, percent) {
  const clamped = Math.min(100, Math.max(1, Number(percent) || 100));
  const ratio = clamped / 100;
  return {
    w: Math.max(1, Math.round(origW * ratio)),
    h: Math.max(1, Math.round(origH * ratio))
  };
}
