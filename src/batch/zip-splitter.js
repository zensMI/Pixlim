import { createZipBlob, uniqueZipEntries, zipEntrySize } from '../core/zip.js';

/**
 * Multi-part ZIP Splitter & Total ZIP Budget Calculator (Features 314–315).
 */

const EOCD_BYTES = 22;
const PER_ENTRY_HEADER_OVERHEAD = 76; // 30-byte Local Header + 46-byte Central Directory Header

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
  const available = Math.max(0, totalZipBudgetBytes - reservedZipOverheadBytes);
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

  const entries = uniqueZipEntries(files.map((file) => {
    const data = file.data;
    if (data instanceof Blob || data instanceof Uint8Array) return file;
    if (data instanceof ArrayBuffer) return { ...file, data: new Uint8Array(data) };
    if (ArrayBuffer.isView(data)) return { ...file, data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) };
    throw new Error('Dados de arquivo inválidos para empacotamento ZIP.');
  }));
  const buckets = [];
  let currentItems = [];
  let currentBytes = EOCD_BYTES;

  function flush() {
    if (currentItems.length) buckets.push({ items: currentItems, oversizedSingleFile: false });
    currentItems = [];
    currentBytes = EOCD_BYTES;
  }

  for (const entry of entries) {
    const cost = zipEntrySize(entry);
    if (currentBytes + cost > maxPartBytes) flush();
    if (EOCD_BYTES + cost > maxPartBytes) {
      buckets.push({ items: [entry], oversizedSingleFile: true });
    } else {
      currentItems.push(entry);
      currentBytes += cost;
    }
  }
  flush();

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
