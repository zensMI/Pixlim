/**
 * White-label JSON Configuration & CSS Token Applier (Module 20, Feature #487).
 * Zero-dependency ES module safe for Node and Browser environments.
 */

export const DEFAULT_WHITELABEL_TOKENS = Object.freeze({
  '--bg': '#0a0a0b',
  '--fg': '#f4f4f5',
  '--surface': '#131316',
  '--surface-elevated': '#1b1b20',
  '--border': '#26262b',
  '--text': '#f4f4f5',
  '--muted': '#a1a1aa',
  '--accent': '#a3e635',
  '--accent-hover': '#bef264',
  '--accent-text': '#0a0a0b',
  '--danger': '#f87171',
  '--warning': '#fbbf24',
  '--radius': '16px',
  '--radius-sm': '10px'
});

export const DEFAULT_WHITELABEL_FEATURES = Object.freeze({
  batchProcessing: true,
  aiTools: true,
  presets: true,
  exportZip: true,
  showBranding: true,
  showPrivacyBadge: true,
  plugins: false
});

const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/;
const CUSTOM_PROP_NAME_RE = /^--[a-z][a-z0-9-]{0,63}$/i;
const FEATURE_KEY_RE = /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/;
const UNSAFE_CSS_VALUE_RE = /[;{}<>]|url\s*\(|expression\s*\(|@import|javascript:/i;
const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|jpe?g|webp|gif|avif);base64,[A-Za-z0-9+/=]+$/i;

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function validateBrandName(rawBrandName) {
  if (rawBrandName === undefined) {
    return 'Pixlim';
  }
  if (typeof rawBrandName !== 'string') {
    throw new TypeError('Invalid brandName: must be a string.');
  }
  if (CONTROL_CHARS_RE.test(rawBrandName) || /[<>]/.test(rawBrandName)) {
    throw new Error('Invalid brandName: contains disallowed characters.');
  }
  const trimmed = rawBrandName.trim();
  if (!trimmed || trimmed.length > 80) {
    throw new Error('Invalid brandName: must be between 1 and 80 characters.');
  }
  return trimmed;
}

function validateLogoUrl(rawLogoUrl) {
  if (rawLogoUrl === undefined || rawLogoUrl === null) {
    return null;
  }
  if (typeof rawLogoUrl !== 'string') {
    throw new TypeError('Invalid logoUrl: must be a string or null.');
  }
  if (CONTROL_CHARS_RE.test(rawLogoUrl)) {
    throw new Error('Invalid logoUrl: contains disallowed control characters.');
  }

  const trimmed = rawLogoUrl.trim();
  if (!trimmed) {
    return null;
  }

  // Allow safe relative paths (/assets/logo.png, ./logo.png, ../logo.png) but reject protocol-relative //host
  if (
    (trimmed.startsWith('/') && !trimmed.startsWith('//')) ||
    trimmed.startsWith('./') ||
    trimmed.startsWith('../')
  ) {
    return trimmed;
  }

  if (trimmed.startsWith('//')) {
    throw new Error('Invalid logoUrl: protocol-relative URLs are not allowed.');
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Invalid logoUrl: malformed URL.');
  }

  if (parsed.protocol === 'https:') {
    return trimmed;
  }

  if (parsed.protocol === 'data:' && SAFE_DATA_IMAGE_RE.test(trimmed)) {
    return trimmed;
  }

  throw new Error(`Invalid logoUrl: unsafe or unsupported scheme "${parsed.protocol}".`);
}

function validateTokens(rawTokens) {
  if (rawTokens === undefined) {
    return { ...DEFAULT_WHITELABEL_TOKENS };
  }
  if (!isPlainObject(rawTokens)) {
    throw new TypeError('Invalid tokens: must be a plain object.');
  }

  const merged = { ...DEFAULT_WHITELABEL_TOKENS };
  for (const [key, value] of Object.entries(rawTokens)) {
    if (!CUSTOM_PROP_NAME_RE.test(key)) {
      throw new Error(`Invalid CSS custom property name "${key}".`);
    }
    if (typeof value !== 'string') {
      throw new TypeError(`Invalid token value for "${key}": must be a string.`);
    }
    const trimmed = value.trim();
    if (
      !trimmed ||
      trimmed.length > 128 ||
      CONTROL_CHARS_RE.test(value) ||
      UNSAFE_CSS_VALUE_RE.test(trimmed)
    ) {
      throw new Error(`Invalid token value for "${key}".`);
    }
    merged[key] = trimmed;
  }

  return merged;
}

function validateFeatures(rawFeatures) {
  if (rawFeatures === undefined) {
    return { ...DEFAULT_WHITELABEL_FEATURES };
  }
  if (!isPlainObject(rawFeatures)) {
    throw new TypeError('Invalid features: must be a plain object.');
  }

  const merged = { ...DEFAULT_WHITELABEL_FEATURES };
  for (const [key, value] of Object.entries(rawFeatures)) {
    if (!FEATURE_KEY_RE.test(key)) {
      throw new Error(`Invalid feature flag name "${key}".`);
    }
    if (typeof value !== 'boolean') {
      throw new TypeError(`Feature flag "${key}" must be a boolean.`);
    }
    merged[key] = value;
  }

  return merged;
}

/**
 * Parse and validate a white-label JSON string or configuration object.
 * @param {string | Record<string, unknown>} jsonInput
 */
export function parseWhitelabelConfig(jsonInput) {
  let raw = jsonInput;
  if (typeof jsonInput === 'string') {
    try {
      raw = JSON.parse(jsonInput);
    } catch (err) {
      throw new Error('Invalid white-label JSON configuration.', { cause: err });
    }
  }

  if (raw === undefined) {
    raw = {};
  }
  if (!isPlainObject(raw)) {
    throw new TypeError('White-label configuration must be a JSON object.');
  }

  const brandName = validateBrandName(raw.brandName);
  const logoUrl = validateLogoUrl(raw.logoUrl);
  const tokens = validateTokens(raw.tokens ?? raw.theme ?? raw.cssVars);
  const features = validateFeatures(raw.features ?? raw.featureFlags);

  return {
    brandName,
    logoUrl,
    tokens,
    features
  };
}

/**
 * Apply validated white-label CSS custom property tokens to a DOM target (or return CSS variables/text).
 * @param {string | Record<string, unknown>} config
 * @param {{ style?: { setProperty: (name: string, value: string) => void }, setProperty?: (name: string, value: string) => void } | null} [target]
 */
export function applyWhitelabelVars(config, target) {
  const parsed = parseWhitelabelConfig(config);
  const resolvedTarget =
    target !== undefined
      ? target
      : typeof document !== 'undefined'
        ? document.documentElement
        : null;

  const setter =
    resolvedTarget && typeof resolvedTarget.style?.setProperty === 'function'
      ? resolvedTarget.style
      : resolvedTarget && typeof resolvedTarget.setProperty === 'function'
        ? resolvedTarget
        : null;

  const declarations = [];
  for (const [prop, value] of Object.entries(parsed.tokens)) {
    if (setter) {
      setter.setProperty(prop, value);
    }
    declarations.push(`  ${prop}: ${value};`);
  }

  return {
    vars: { ...parsed.tokens },
    cssText: `:root {\n${declarations.join('\n')}\n}`
  };
}
