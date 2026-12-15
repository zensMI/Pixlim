/**
 * Base64 & Data URI conversion helpers.
 * Safe for arbitrarily large Uint8Arrays (no stack overflow from spread args).
 * Pure ES Module, zero dependencies.
 */

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BASE64_LOOKUP = new Uint8Array(256).fill(255);
for (let i = 0; i < BASE64_CHARS.length; i++) {
  BASE64_LOOKUP[BASE64_CHARS.charCodeAt(i)] = i;
}

/**
 * Encode a Uint8Array to a Base64 string.
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export function bytesToBase64(bytes) {
  if (typeof Buffer !== 'undefined' && Buffer.from) {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  }

  let result = '';
  const len = bytes.length;
  let i = 0;
  for (; i + 2 < len; i += 3) {
    const triplet = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    result +=
      BASE64_CHARS[(triplet >> 18) & 63] +
      BASE64_CHARS[(triplet >> 12) & 63] +
      BASE64_CHARS[(triplet >> 6) & 63] +
      BASE64_CHARS[triplet & 63];
  }
  const rem = len - i;
  if (rem === 1) {
    const v = bytes[i];
    result += BASE64_CHARS[(v >> 2) & 63] + BASE64_CHARS[(v << 4) & 63] + '==';
  } else if (rem === 2) {
    const v = (bytes[i] << 8) | bytes[i + 1];
    result +=
      BASE64_CHARS[(v >> 10) & 63] +
      BASE64_CHARS[(v >> 4) & 63] +
      BASE64_CHARS[(v << 2) & 63] +
      '=';
  }
  return result;
}

/**
 * Decode a Base64 string into a Uint8Array.
 * @param {string} base64
 * @returns {Uint8Array}
 */
export function base64ToBytes(base64) {
  const cleaned = base64.replace(/[\r\n\s]/g, '');
  if (typeof Buffer !== 'undefined' && Buffer.from) {
    return new Uint8Array(Buffer.from(cleaned, 'base64'));
  }

  let pad = 0;
  if (cleaned.endsWith('==')) pad = 2;
  else if (cleaned.endsWith('=')) pad = 1;

  const outLen = ((cleaned.length * 3) >> 2) - pad;
  const out = new Uint8Array(outLen);
  let p = 0;

  for (let i = 0; i < cleaned.length; i += 4) {
    const c0 = BASE64_LOOKUP[cleaned.charCodeAt(i)];
    const c1 = BASE64_LOOKUP[cleaned.charCodeAt(i + 1)];
    const c2 = BASE64_LOOKUP[cleaned.charCodeAt(i + 2)] & 63;
    const c3 = BASE64_LOOKUP[cleaned.charCodeAt(i + 3)] & 63;
    const triplet = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    if (p < outLen) out[p++] = (triplet >> 16) & 0xff;
    if (p < outLen) out[p++] = (triplet >> 8) & 0xff;
    if (p < outLen) out[p++] = triplet & 0xff;
  }

  return out;
}

/**
 * Convert binary data or Blob into a Data URI (`data:<mime>;base64,...`).
 * @param {Uint8Array | ArrayBuffer} input
 * @param {string} [mimeType]
 * @returns {string}
 */
export function toDataURI(input, mimeType = 'application/octet-stream') {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  return `data:${mimeType};base64,${bytesToBase64(bytes)}`;
}

/**
 * Async helper accepting Blob or Uint8Array and returning a Data URI.
 * @param {Blob | Uint8Array} input
 * @param {string} [mimeType]
 * @returns {Promise<string>}
 */
export async function blobToDataURI(input, mimeType) {
  if (input instanceof Uint8Array) {
    return toDataURI(input, mimeType || 'application/octet-stream');
  }
  const buf = await input.arrayBuffer();
  return toDataURI(new Uint8Array(buf), mimeType || input.type || 'application/octet-stream');
}

/**
 * Parse a Data URI string into `{ mimeType, base64, bytes }`.
 * @param {string} dataUri
 * @returns {{ mimeType: string, isBase64: boolean, bytes: Uint8Array }}
 */
export function parseDataURI(dataUri) {
  if (typeof dataUri !== 'string' || !dataUri.startsWith('data:')) {
    throw new Error('parseDataURI: invalid Data URI');
  }
  const commaIdx = dataUri.indexOf(',');
  if (commaIdx === -1) {
    throw new Error('parseDataURI: missing payload separator');
  }
  const meta = dataUri.slice(5, commaIdx);
  const payload = dataUri.slice(commaIdx + 1);
  const isBase64 = meta.endsWith(';base64');
  const mimeType = (isBase64 ? meta.slice(0, -7) : meta) || 'text/plain;charset=US-ASCII';
  const bytes = isBase64
    ? base64ToBytes(payload)
    : new TextEncoder().encode(decodeURIComponent(payload));

  return { mimeType, isBase64, bytes };
}
