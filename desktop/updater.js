const SEMVER_RE = /^v?(\d+)\.(\d+)\.(\d+)$/;
const SHA256_RE = /^[a-f0-9]{64}$/i;

function parseSemver(version) {
  if (typeof version !== 'string') {
    throw new Error(`Invalid semver version: ${String(version)}`);
  }
  const match = version.trim().match(SEMVER_RE);
  if (!match) {
    throw new Error(`Invalid semver version: ${version}`);
  }
  return {
    normalized: `${match[1]}.${match[2]}.${match[3]}`,
    parts: [Number(match[1]), Number(match[2]), Number(match[3])]
  };
}

function compareSemver(aParts, bParts) {
  for (let i = 0; i < 3; i++) {
    if (aParts[i] !== bParts[i]) {
      return aParts[i] > bParts[i] ? 1 : -1;
    }
  }
  return 0;
}

function validateHttpsUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || rawUrl.trim().length === 0) {
    throw new Error('Invalid update URL: must use HTTPS');
  }
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error(`Invalid update URL: must use HTTPS (${rawUrl})`);
  }
  if (parsed.protocol !== 'https:') {
    throw new Error(`Insecure update URL rejected: must use HTTPS (${parsed.protocol})`);
  }
  return parsed.toString();
}

function validateSha256(digest) {
  if (typeof digest !== 'string' || !SHA256_RE.test(digest.trim())) {
    throw new Error('Invalid SHA-256 hex digest: expected 64 hexadecimal characters');
  }
  return digest.trim().toLowerCase();
}

/**
 * Verifies a signed update manifest and compares its semver against currentVersion.
 * @param {string} currentVersion
 * @param {{ version: string, url: string, sha256: string, notes?: string }} manifest
 */
export function checkUpdateManifest(currentVersion, manifest) {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    throw new Error('Invalid update manifest: expected an object');
  }

  const current = parseSemver(currentVersion);
  const latest = parseSemver(manifest.version);
  const url = validateHttpsUrl(manifest.url);
  const sha256 = validateSha256(manifest.sha256);

  return {
    updateAvailable: compareSemver(latest.parts, current.parts) > 0,
    currentVersion: current.normalized,
    latestVersion: latest.normalized,
    url,
    sha256,
    notes: typeof manifest.notes === 'string' ? manifest.notes : ''
  };
}
