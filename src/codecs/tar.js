/**
 * POSIX USTAR TAR & TAR.GZ packager and extractor.
 * Uses standard Web Streams `CompressionStream('gzip')` / `DecompressionStream('gzip')`
 * available natively in modern browsers, Web Workers, and Node.js 18+.
 * Pure ES Module, zero dependencies.
 */

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function writeString(buf, offset, maxLen, str) {
  const bytes = textEncoder.encode(str);
  buf.set(bytes.subarray(0, maxLen), offset);
}

function writeOctal(buf, offset, length, value) {
  const oct = Math.max(0, Math.floor(value)).toString(8).padStart(length - 1, '0');
  writeString(buf, offset, length - 1, oct);
  buf[offset + length - 1] = 0;
}

async function compressStream(bytes, format) {
  const cs = new CompressionStream(format);
  const writer = cs.writable.getWriter();
  writer.write(bytes);
  writer.close();
  const ab = await new Response(cs.readable).arrayBuffer();
  return new Uint8Array(ab);
}

async function decompressStream(bytes, format) {
  const ds = new DecompressionStream(format);
  const writer = ds.writable.getWriter();
  writer.write(bytes);
  writer.close();
  const ab = await new Response(ds.readable).arrayBuffer();
  return new Uint8Array(ab);
}

/**
 * Create an uncompressed POSIX USTAR `.tar` archive from an array of files.
 * @param {Array<{ name: string, data: Uint8Array, mtime?: number, mode?: number }>} files
 * @returns {Uint8Array}
 */
export function createTar(files) {
  const blocks = [];
  const seen = new Map();

  for (const file of files) {
    let entryName = file.name.replace(/^\/+/, '');
    if (seen.has(entryName)) {
      const n = seen.get(entryName) + 1;
      seen.set(entryName, n);
      const dot = entryName.lastIndexOf('.');
      entryName = dot > 0 ? `${entryName.slice(0, dot)}-${n}${entryName.slice(dot)}` : `${entryName}-${n}`;
    } else {
      seen.set(entryName, 1);
    }

    const data = file.data instanceof Uint8Array ? file.data : new Uint8Array(file.data);
    const header = new Uint8Array(512);

    // Split long paths into USTAR prefix (155) + name (100) if needed
    let nameField = entryName;
    let prefixField = '';
    if (textEncoder.encode(entryName).length > 100) {
      const slash = entryName.lastIndexOf('/');
      if (slash > 0) {
        prefixField = entryName.slice(0, slash);
        nameField = entryName.slice(slash + 1);
      }
    }

    writeString(header, 0, 100, nameField);
    writeOctal(header, 100, 8, file.mode ?? 0o644);
    writeOctal(header, 108, 8, 0); // uid
    writeOctal(header, 116, 8, 0); // gid
    writeOctal(header, 124, 12, data.length);
    writeOctal(header, 136, 12, file.mtime ?? Math.floor(Date.now() / 1000));

    // Fill checksum field (148..155) with spaces first
    header.fill(0x20, 148, 156);
    header[156] = 0x30; // '0' regular file
    writeString(header, 257, 6, 'ustar\0');
    writeString(header, 263, 2, '00');
    if (prefixField) {
      writeString(header, 345, 155, prefixField);
    }

    let sum = 0;
    for (let i = 0; i < 512; i++) sum += header[i];
    const chk = sum.toString(8).padStart(6, '0');
    writeString(header, 148, 6, chk);
    header[154] = 0;
    header[155] = 0x20;

    blocks.push(header);
    blocks.push(data);

    const rem = data.length % 512;
    if (rem !== 0) {
      blocks.push(new Uint8Array(512 - rem));
    }
  }

  // Two 512-byte zero blocks mark end of archive
  blocks.push(new Uint8Array(1024));

  const total = blocks.reduce((s, b) => s + b.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const b of blocks) {
    out.set(b, off);
    off += b.length;
  }
  return out;
}

function readNullTermString(buf, offset, maxLen) {
  let end = offset;
  const limit = offset + maxLen;
  while (end < limit && buf[end] !== 0) end++;
  return textDecoder.decode(buf.subarray(offset, end));
}

/**
 * Extract files from a `.tar` byte buffer.
 * @param {Uint8Array} bytes
 * @returns {Array<{ name: string, size: number, mode: number, mtime: number, data: Uint8Array }>}
 */
export function parseTar(bytes) {
  const entries = [];
  let offset = 0;

  while (offset + 512 <= bytes.length) {
    const header = bytes.subarray(offset, offset + 512);
    let allZero = true;
    for (let i = 0; i < 512; i++) {
      if (header[i] !== 0) {
        allZero = false;
        break;
      }
    }
    if (allZero) break;

    const namePart = readNullTermString(header, 0, 100);
    const prefixPart = readNullTermString(header, 345, 155);
    const name = prefixPart ? `${prefixPart}/${namePart}` : namePart;
    const mode = parseInt(readNullTermString(header, 100, 8).trim() || '0', 8);
    const size = parseInt(readNullTermString(header, 124, 12).trim() || '0', 8);
    const mtime = parseInt(readNullTermString(header, 136, 12).trim() || '0', 8);
    const typeFlag = header[156];

    offset += 512;
    if (typeFlag === 0 || typeFlag === 0x30) {
      const data = bytes.slice(offset, offset + size);
      entries.push({ name, size, mode, mtime, data });
    }

    offset += Math.ceil(size / 512) * 512;
  }

  return entries;
}

/**
 * Create a GZIP-compressed `.tar.gz` archive.
 * @param {Array<{ name: string, data: Uint8Array | Blob }>} files
 * @returns {Promise<Uint8Array>}
 */
export async function createTarGz(files) {
  const normalized = [];
  for (const f of files) {
    const data = f.data instanceof Uint8Array ? f.data : new Uint8Array(await f.data.arrayBuffer());
    normalized.push({ ...f, data });
  }
  const tar = createTar(normalized);
  return compressStream(tar, 'gzip');
}

/**
 * Decompress and extract files from a `.tar.gz` byte buffer.
 * @param {Uint8Array} gzBytes
 * @returns {Promise<Array<{ name: string, size: number, mode: number, mtime: number, data: Uint8Array }>>}
 */
export async function parseTarGz(gzBytes) {
  const tarBytes = await decompressStream(gzBytes, 'gzip');
  return parseTar(tarBytes);
}
