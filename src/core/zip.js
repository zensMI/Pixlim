// Standard IEEE 802.3 CRC-32 lookup table
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

/**
 * Compute CRC-32 of a Uint8Array.
 * @param {Uint8Array} bytes
 * @returns {number}
 */
export function crc32(bytes) {
  return (updateCrc(0xffffffff, bytes) ^ 0xffffffff) >>> 0;
}

function updateCrc(crc, bytes) {
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return crc;
}

async function crc32Blob(blob) {
  if (blob instanceof Uint8Array) return crc32(blob);
  const reader = blob.stream().getReader();
  let crc = 0xffffffff;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return (crc ^ 0xffffffff) >>> 0;
      crc = updateCrc(crc, value);
    }
  } finally {
    reader.releaseLock();
  }
}

export function uniqueZipEntries(files) {
  const seen = new Set();
  return files.map((file) => {
    const original = file.name;
    const dot = original.lastIndexOf('.');
    const separator = original.lastIndexOf('/');
    const stem = dot > separator + 1 ? original.slice(0, dot) : original;
    const ext = dot > separator + 1 ? original.slice(dot) : '';
    let name = original;
    let sequence = 2;
    while (seen.has(name)) name = `${stem}-${sequence++}${ext}`;
    seen.add(name);
    return { ...file, name };
  });
}

export function zipEntrySize({ name, data }) {
  return 76 + new TextEncoder().encode(name).length * 2 + (data.size ?? data.byteLength);
}

export function zipArchiveSize(files) {
  return 22 + uniqueZipEntries(files).reduce((size, file) => size + zipEntrySize(file), 0);
}

/**
 * Package an array of { name: string, data: Uint8Array | Blob } into a standard ZIP Blob (Store mode).
 * Store mode is ideal for already-compressed images (WebP, JPEG, PNG, AVIF) and works 100% offline.
 * @param {Array<{ name: string, data: Uint8Array | Blob }>} files
 * @returns {Promise<Blob>}
 */
export async function createZipBlob(files) {
  const encoder = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  const entries = uniqueZipEntries(files);
  if (entries.length > 65535 || zipArchiveSize(entries) > 0xffffffff) {
    throw new Error('O arquivo excede o limite do ZIP padrão. Divida o lote em partes.');
  }

  for (const { name, data } of entries) {
    const nameBytes = encoder.encode(name);
    if (nameBytes.length > 65535) throw new Error('Nome de arquivo longo demais para ZIP.');
    const size = data.size ?? data.byteLength;
    const crc = await crc32Blob(data);

    // Local File Header (30 bytes + filename)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true); // Signature
    lv.setUint16(4, 20, true);         // Version needed (2.0)
    lv.setUint16(6, 0x0800, true);     // UTF-8 filename flag
    lv.setUint16(8, 0, true);          // Compression method: 0 (Store)
    lv.setUint16(10, 0, true);         // Mod time
    lv.setUint16(12, 0x5421, true);    // Mod date
    lv.setUint32(14, crc, true);       // CRC-32
    lv.setUint32(18, size, true);      // Compressed size
    lv.setUint32(22, size, true);      // Uncompressed size
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);         // Extra field length
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, data);

    // Central Directory Header (46 bytes + filename)
    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true); // Signature
    cv.setUint16(4, 20, true);         // Version made by
    cv.setUint16(6, 20, true);         // Version needed
    cv.setUint16(8, 0x0800, true);     // UTF-8 flag
    cv.setUint16(10, 0, true);         // Compression: Store
    cv.setUint16(12, 0, true);         // Mod time
    cv.setUint16(14, 0x5421, true);    // Mod date
    cv.setUint32(16, crc, true);       // CRC-32
    cv.setUint32(20, size, true);      // Compressed size
    cv.setUint32(24, size, true);      // Uncompressed size
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);         // Extra field length
    cv.setUint16(32, 0, true);         // Comment length
    cv.setUint16(34, 0, true);         // Disk number
    cv.setUint16(36, 0, true);         // Internal attrs
    cv.setUint32(38, 0, true);         // External attrs
    cv.setUint32(42, offset, true);    // Relative offset of local header
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + size;
  }

  const centralDirSize = centralParts.reduce((sum, part) => sum + part.length, 0);

  // End of Central Directory Record (22 bytes)
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);   // Signature
  ev.setUint16(4, 0, true);            // Disk number
  ev.setUint16(6, 0, true);            // Start disk
  ev.setUint16(8, files.length, true); // Entries on disk
  ev.setUint16(10, files.length, true);// Total entries
  ev.setUint32(12, centralDirSize, true);
  ev.setUint32(16, offset, true);      // Offset of central directory
  ev.setUint16(20, 0, true);           // Comment length

  return new Blob([...localParts, ...centralParts, eocd], { type: 'application/zip' });
}
