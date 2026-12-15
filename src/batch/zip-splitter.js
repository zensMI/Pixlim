import { createZipBlob } from '../core/zip.js';

/**
 * Multi-part ZIP Splitter & Total ZIP Budget Calculator (Features 314–315).
 */

const EOCD_BYTES = 22;
const PER_ENTRY_HEADER_OVERHEAD = 76; // 30-byte Local Header + 46-byte Central Directory Header

function estimateEntryZipBytes(name, byteLength, encoder) {
  const nameLen = encoder.encode(name).length;
  return PER_ENTRY_HEADER_OVERHEAD + nameLen * 2 + byteLength;
}

async function toUint8Array(data) {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  if (data && typeof data.arrayBuffer === 'function') {
    return new Uint8Array(await data.arrayBuffer());
  }
  throw new Error('Dados de arquivo inválidos para empacotamento ZIP.');
}

/**
 * Calculate per-image target byte budget so an entire batch fits inside a total ZIP size limit (Feature 314).
 * @param {number} fileCount
 * @param {number} totalZipBudgetBytes - e.g. 10 * 1024 * 1024 for a 10 MB email attachment
 * @param {number} [avgFilenameBytes=40]
 * @returns {{ perImageTargetBytes: number, reservedZipOverheadBytes: number }}
 */
export function computeBatchTotalTarget(fileCount, totalZipBudgetBytes, avgFilenameBytes = 40) {
  const count = Math.max(1, Math.floor(fileCount));
  const reservedZipOverheadBytes =
    EOCD_BYTES + count * (PER_ENTRY_HEADER_OVERHEAD + avgFilenameBytes * 2);
  const available = Math.max(count * 1024, totalZipBudgetBytes - reservedZipOverheadBytes);
  return {
    perImageTargetBytes: Math.floor(available / count),
    reservedZipOverheadBytes
  };
}

/**
 * Split a list of files into one or more standard PKZIP parts, each <= maxPartBytes (Feature 315).
 * Ideal for Gmail (25 MB) or WhatsApp/Discord attachment limits.
 * @param {Array<{ name: string, data: Uint8Array | Blob }>} files
 * @param {Object} [options]
 * @param {number} [options.maxPartBytes=26214400] - Default 25 MiB
 * @param {string} [options.baseName='pixlim-lote']
 * @param {boolean} [options.alwaysNumberParts=true]
 * @returns {Promise<Array<{ partNumber: number, fileName: string, blob: Blob, size: number, entryCount: number, entries: string[], oversizedSingleFile: boolean }>>}
 */
export async function splitIntoMultipartZips(files, options = {}) {
  const {
    maxPartBytes = 25 * 1024 * 1024,
    baseName = 'pixlim-lote',
    alwaysNumberParts = true
  } = options;

  if (!files || files.length === 0) return [];
  if (maxPartBytes <= EOCD_BYTES + PER_ENTRY_HEADER_OVERHEAD) {
    throw new Error('maxPartBytes é pequeno demais para um cabeçalho ZIP válido.');
  }

  const encoder = new TextEncoder();
  const normalized = [];
  for (const f of files) {
    const bytes = await toUint8Array(f.data);
    normalized.push({
      name: f.name,
      data: bytes,
      zipCost: estimateEntryZipBytes(f.name, bytes.length, encoder)
    });
  }

  /** @type {Array<{ items: Array<{ name: string, data: Uint8Array }>, oversizedSingleFile: boolean }>} */
  const buckets = [];
  let currentItems = [];
  let currentBytes = EOCD_BYTES;
  let bucketSeenNames = new Map();

  function resolveEntryName(rawName, seenMap) {
    if (!seenMap.has(rawName)) {
      return { dedupName: rawName, nextCount: 1 };
    }
    const count = seenMap.get(rawName) + 1;
    const dot = rawName.lastIndexOf('.');
    const dedupName =
      dot > 0 ? `${rawName.slice(0, dot)}-${count}${rawName.slice(dot)}` : `${rawName}-${count}`;
    return { dedupName, nextCount: count };
  }

  for (const entry of normalized) {
    const singlePartSize = EOCD_BYTES + entry.zipCost;
    if (singlePartSize > maxPartBytes) {
      if (currentItems.length > 0) {
        buckets.push({ items: currentItems, oversizedSingleFile: false });
        currentItems = [];
        currentBytes = EOCD_BYTES;
        bucketSeenNames = new Map();
      }
      buckets.push({ items: [{ name: entry.name, data: entry.data }], oversizedSingleFile: true });
      continue;
    }

    const { dedupName, nextCount } = resolveEntryName(entry.name, bucketSeenNames);
    const exactCost = estimateEntryZipBytes(dedupName, entry.data.length, encoder);

    if (currentItems.length > 0 && currentBytes + exactCost > maxPartBytes) {
      buckets.push({ items: currentItems, oversizedSingleFile: false });
      currentItems = [{ name: entry.name, data: entry.data }];
      bucketSeenNames = new Map([[entry.name, 1]]);
      currentBytes = EOCD_BYTES + entry.zipCost;
    } else {
      currentItems.push({ name: entry.name, data: entry.data });
      bucketSeenNames.set(entry.name, nextCount);
      currentBytes += exactCost;
    }
  }

  if (currentItems.length > 0) {
    buckets.push({ items: currentItems, oversizedSingleFile: false });
  }

  const totalParts = buckets.length;
  const results = [];

  for (let i = 0; i < totalParts; i++) {
    const bucket = buckets[i];
    const partNumber = i + 1;
    const blob = await createZipBlob(
      bucket.items.map((it) => ({ name: it.name, data: it.data }))
    );
    const fileName =
      totalParts === 1 && !alwaysNumberParts
        ? `${baseName}.zip`
        : `${baseName}-parte-${partNumber}.zip`;

    results.push({
      partNumber,
      fileName,
      blob,
      size: blob.size,
      entryCount: bucket.items.length,
      entries: bucket.items.map((it) => it.name),
      oversizedSingleFile: bucket.oversizedSingleFile
    });
  }

  return results;
}
