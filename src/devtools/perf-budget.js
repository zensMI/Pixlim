/**
 * Performance Budget Validator & Core Web Vitals LCP Simulator (Features 361–362).
 */

export const NETWORK_PROFILES = Object.freeze({
  'slow-3g': { label: 'Slow 3G', kbps: 400, rttMs: 400 },
  'fast-3g': { label: 'Fast 3G', kbps: 1600, rttMs: 150 },
  '4g': { label: '4G LTE', kbps: 9000, rttMs: 70 },
  'wifi': { label: 'Broadband / Wi-Fi', kbps: 30000, rttMs: 25 }
});

/**
 * Validate a list of page images against a performance budget (Feature 361).
 * @param {Array<{ name: string, bytes: number, width?: number, height?: number, format?: string }>} images
 * @param {{ maxPageBytes?: number, maxImageBytes?: number, warnRatio?: number }} [budget]
 */
export function validatePerformanceBudget(images, budget = {}) {
  const {
    maxPageBytes = 500 * 1024,
    maxImageBytes = 150 * 1024,
    warnRatio = 0.85
  } = budget;

  let totalBytes = 0;
  const items = images.map((img) => {
    const bytes = Math.max(0, Number(img.bytes) || 0);
    totalBytes += bytes;
    const overBy = Math.max(0, bytes - maxImageBytes);
    const status =
      bytes > maxImageBytes
        ? 'exceeded'
        : bytes >= maxImageBytes * warnRatio
        ? 'warning'
        : 'ok';
    return {
      name: img.name,
      bytes,
      maxImageBytes,
      overBy,
      status
    };
  });

  const pageOverBy = Math.max(0, totalBytes - maxPageBytes);
  const offenders = items.filter((i) => i.status === 'exceeded');
  const warnings = items.filter((i) => i.status === 'warning');
  const passed = totalBytes <= maxPageBytes && offenders.length === 0;

  return {
    passed,
    totalBytes,
    maxPageBytes,
    maxImageBytes,
    pageOverBy,
    usageRatio: maxPageBytes > 0 ? Number((totalBytes / maxPageBytes).toFixed(4)) : 0,
    offenders,
    warnings,
    items
  };
}

/**
 * Estimate Core Web Vitals LCP impact for hero / above-the-fold images (Feature 362).
 * Google CWV thresholds: Good <= 2500ms, Needs Improvement <= 4000ms, Poor > 4000ms.
 * @param {Array<{ name: string, bytes: number, width?: number, height?: number }>} images
 * @param {{ connection?: keyof typeof NETWORK_PROFILES, heroIndex?: number, serverTtfbMs?: number, renderDelayMs?: number }} [options]
 */
export function simulateLcpImpact(images, options = {}) {
  const {
    connection = '4g',
    heroIndex,
    serverTtfbMs = 200,
    renderDelayMs = 80
  } = options;

  const profile = NETWORK_PROFILES[connection] || NETWORK_PROFILES['4g'];
  const bytesPerMs = (profile.kbps * 1000) / 8 / 1000;

  if (!images || images.length === 0) {
    const baseLcp = serverTtfbMs + profile.rttMs + renderDelayMs;
    return {
      connection,
      profile,
      heroImage: null,
      estimatedLcpMs: Math.round(baseLcp),
      rating: baseLcp <= 2500 ? 'good' : baseLcp <= 4000 ? 'needs-improvement' : 'poor',
      transfers: []
    };
  }

  // Pick explicit heroIndex or the largest image as the likely LCP candidate
  let idx = typeof heroIndex === 'number' ? heroIndex : 0;
  if (typeof heroIndex !== 'number') {
    let maxAreaOrSize = -1;
    images.forEach((img, i) => {
      const score = img.width && img.height ? img.width * img.height : img.bytes;
      if (score > maxAreaOrSize) {
        maxAreaOrSize = score;
        idx = i;
      }
    });
  }

  const transfers = images.map((img, i) => {
    const downloadMs = Math.round(img.bytes / bytesPerMs);
    const decodeMs = Math.round(
      img.width && img.height ? (img.width * img.height) / 250000 : Math.max(5, img.bytes / 30000)
    );
    return {
      name: img.name,
      bytes: img.bytes,
      isHero: i === idx,
      downloadMs,
      decodeMs
    };
  });

  const hero = transfers[idx] || transfers[0];
  // Resource load delay + handshake RTT + TTFB + hero transfer + decode + render
  const contentionMs = Math.round(
    transfers
      .filter((_, i) => i !== idx)
      .reduce((acc, t) => acc + t.downloadMs * 0.25, 0)
  );
  const estimatedLcpMs = Math.round(
    serverTtfbMs + profile.rttMs * 2 + hero.downloadMs + contentionMs + hero.decodeMs + renderDelayMs
  );

  const rating =
    estimatedLcpMs <= 2500
      ? 'good'
      : estimatedLcpMs <= 4000
      ? 'needs-improvement'
      : 'poor';

  return {
    connection,
    profile,
    heroImage: hero.name,
    estimatedLcpMs,
    rating,
    transfers
  };
}
