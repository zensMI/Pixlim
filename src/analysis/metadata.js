/**
 * Full EXIF, IPTC, XMP, ICC, and AI-prompt (Stable Diffusion / ComfyUI / Midjourney / C2PA)
 * metadata reader, privacy scrubber, and SHA-256 integrity verifier.
 * 100% local ES Module, zero external dependencies.
 */

const textDecoder = new TextDecoder('utf-8', { fatal: false });
const textEncoder = new TextEncoder();

// Standard TIFF/EXIF tag dictionary
const EXIF_TAGS = {
  0x010e: 'ImageDescription',
  0x010f: 'Make',
  0x0110: 'Model',
  0x0112: 'Orientation',
  0x011a: 'XResolution',
  0x011b: 'YResolution',
  0x0131: 'Software',
  0x0132: 'DateTime',
  0x013b: 'Artist',
  0x8298: 'Copyright',
  0x9c9e: 'XPKeywords',
  0x8769: 'ExifIFDPointer',
  0x8825: 'GPSInfoIFDPointer',
  // ExifIFD
  0x829a: 'ExposureTime',
  0x829d: 'FNumber',
  0x8827: 'ISO',
  0x9003: 'DateTimeOriginal',
  0x9004: 'DateTimeDigitized',
  0x920a: 'FocalLength',
  0x9286: 'UserComment',
  0xa430: 'CameraOwnerName',
  0xa431: 'BodySerialNumber',
  0xa432: 'LensSpecification',
  0xa433: 'LensMake',
  0xa434: 'LensModel',
  0xa435: 'LensSerialNumber'
};

// GPS IFD tags
const GPS_TAGS = {
  0x0001: 'GPSLatitudeRef',
  0x0002: 'GPSLatitude',
  0x0003: 'GPSLongitudeRef',
  0x0004: 'GPSLongitude',
  0x0005: 'GPSAltitudeRef',
  0x0006: 'GPSAltitude',
  0x001d: 'GPSDateStamp'
};

// IPTC 2:xx dataset names
const IPTC_TAGS = {
  5: 'ObjectName',
  25: 'Keywords',
  55: 'DateCreated',
  80: 'Byline',
  85: 'BylineTitle',
  90: 'City',
  101: 'Country',
  105: 'Headline',
  110: 'Credit',
  115: 'Source',
  116: 'CopyrightNotice',
  120: 'Caption'
};

const AI_CHUNK_KEYWORDS = new Set([
  'parameters',
  'prompt',
  'workflow',
  'sd-metadata',
  'dream',
  'generation_data',
  'comfyui'
]);

// IEEE 802.3 CRC-32 table for PNG chunk writing
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Compute SHA-256 hex digest of an ArrayBuffer or Uint8Array.
 * @param {ArrayBuffer | Uint8Array} input
 * @returns {Promise<string>}
 */
export async function computeSha256(input) {
  const buffer = input instanceof ArrayBuffer ? input : input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength);
  if (!globalThis.crypto?.subtle?.digest) {
    throw new Error('WebCrypto subtle.digest is not available in this environment');
  }
  const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', buffer);
  const bytes = new Uint8Array(hashBuffer);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Detect image container format from magic bytes.
 * @param {Uint8Array} bytes
 * @returns {'jpeg' | 'png' | 'webp' | 'unknown'}
 */
export function detectImageFormat(bytes) {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8) return 'jpeg';
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return 'png';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'webp';
  }
  return 'unknown';
}

function readAscii(bytes, start, length) {
  let end = start;
  const max = Math.min(bytes.length, start + length);
  while (end < max && bytes[end] !== 0) end++;
  return textDecoder.decode(bytes.subarray(start, end)).trim();
}

function readTiffValue(view, bytes, tiffStart, entryOffset, little) {
  const type = view.getUint16(entryOffset + 2, little);
  const count = view.getUint32(entryOffset + 4, little);
  const typeSizes = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };
  const unitSize = typeSizes[type];
  if (!unitSize || count === 0) return undefined;

  const totalSize = count * unitSize;
  const valueOffset =
    totalSize <= 4 ? entryOffset + 8 : tiffStart + view.getUint32(entryOffset + 8, little);

  if (valueOffset < tiffStart || valueOffset + totalSize > bytes.length) return undefined;

  if (type === 1 && view.getUint16(entryOffset, little) === 0x9c9e) {
    return new TextDecoder('utf-16le').decode(bytes.subarray(valueOffset, valueOffset + count)).replace(/\0+$/, '');
  }
  if (type === 2) {
    return readAscii(bytes, valueOffset, count);
  }
  if (type === 3) {
    if (count === 1) return view.getUint16(valueOffset, little);
    const arr = [];
    for (let i = 0; i < count; i++) arr.push(view.getUint16(valueOffset + i * 2, little));
    return arr;
  }
  if (type === 4) {
    if (count === 1) return view.getUint32(valueOffset, little);
    const arr = [];
    for (let i = 0; i < count; i++) arr.push(view.getUint32(valueOffset + i * 4, little));
    return arr;
  }
  if (type === 5) {
    const readRat = (off) => {
      const num = view.getUint32(off, little);
      const den = view.getUint32(off + 4, little);
      return den === 0 ? 0 : num / den;
    };
    if (count === 1) return readRat(valueOffset);
    const arr = [];
    for (let i = 0; i < count; i++) arr.push(readRat(valueOffset + i * 8));
    return arr;
  }
  if (type === 10) {
    const readSRat = (off) => {
      const num = view.getInt32(off, little);
      const den = view.getInt32(off + 4, little);
      return den === 0 ? 0 : num / den;
    };
    if (count === 1) return readSRat(valueOffset);
    const arr = [];
    for (let i = 0; i < count; i++) arr.push(readSRat(valueOffset + i * 8));
    return arr;
  }
  if (type === 7 && count <= 64) {
    return textDecoder.decode(bytes.subarray(valueOffset, valueOffset + count)).replace(/\0+$/, '');
  }
  return undefined;
}

function parseIfd(view, bytes, tiffStart, ifdOffset, little, tagDict) {
  const result = {};
  if (ifdOffset + 2 > bytes.length) return { tags: result, nextIfdOffset: 0 };
  const count = view.getUint16(ifdOffset, little);
  for (let i = 0; i < count; i++) {
    const entryOffset = ifdOffset + 2 + i * 12;
    if (entryOffset + 12 > bytes.length) break;
    const tag = view.getUint16(entryOffset, little);
    const name = tagDict[tag];
    if (!name) continue;
    const val = readTiffValue(view, bytes, tiffStart, entryOffset, little);
    if (val !== undefined) result[name] = val;
  }
  const nextOffPos = ifdOffset + 2 + count * 12;
  const nextIfdOffset = nextOffPos + 4 <= bytes.length ? view.getUint32(nextOffPos, little) : 0;
  return { tags: result, nextIfdOffset };
}

function dmsToDecimal(dms, ref) {
  if (!Array.isArray(dms) || dms.length < 3) return null;
  const deg = dms[0] + dms[1] / 60 + dms[2] / 3600;
  if (!Number.isFinite(deg)) return null;
  const sign = ref === 'S' || ref === 'W' ? -1 : 1;
  return Math.round(deg * sign * 1000000) / 1000000;
}

function parseTiffExif(bytes, tiffStart) {
  if (tiffStart + 8 > bytes.length) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const endian = view.getUint16(tiffStart, false);
  const little = endian === 0x4949;
  if (!little && endian !== 0x4d4d) return null;

  const firstIfdRel = view.getUint32(tiffStart + 4, little);
  const ifd0 = parseIfd(view, bytes, tiffStart, tiffStart + firstIfdRel, little, EXIF_TAGS);
  const exif = { ...ifd0.tags };

  if (typeof ifd0.tags.ExifIFDPointer === 'number') {
    const sub = parseIfd(
      view,
      bytes,
      tiffStart,
      tiffStart + ifd0.tags.ExifIFDPointer,
      little,
      EXIF_TAGS
    );
    Object.assign(exif, sub.tags);
  }

  let gps = null;
  if (typeof ifd0.tags.GPSInfoIFDPointer === 'number') {
    const gpsIfd = parseIfd(
      view,
      bytes,
      tiffStart,
      tiffStart + ifd0.tags.GPSInfoIFDPointer,
      little,
      GPS_TAGS
    );
    const lat = dmsToDecimal(gpsIfd.tags.GPSLatitude, gpsIfd.tags.GPSLatitudeRef);
    const lon = dmsToDecimal(gpsIfd.tags.GPSLongitude, gpsIfd.tags.GPSLongitudeRef);
    if (lat !== null && lon !== null) {
      gps = {
        latitude: lat,
        longitude: lon,
        ...(typeof gpsIfd.tags.GPSAltitude === 'number' ? { altitude: gpsIfd.tags.GPSAltitude } : {})
      };
    } else if (Object.keys(gpsIfd.tags).length > 0) {
      gps = { raw: gpsIfd.tags };
    }
  }

  delete exif.ExifIFDPointer;
  delete exif.GPSInfoIFDPointer;

  const hasThumbnail = ifd0.nextIfdOffset > 0;
  return { exif, gps, hasThumbnail };
}

function profileInfo(bytes) {
  const text = (start) => textDecoder.decode(bytes.subarray(start, start + 4)).trim();
  if (bytes.length < 128 || text(36) !== 'acsp') return {};
  return { colorSpace: text(16), connectionSpace: text(20) };
}

function parseXmpXml(xml) {
  const xmp = {};
  const extractTag = (regex, key) => {
    const m = xml.match(regex);
    if (m && m[1]) xmp[key] = m[1].trim();
  };
  extractTag(/<xmp:CreatorTool>([^<]+)<\/xmp:CreatorTool>/i, 'CreatorTool');
  extractTag(/<dc:creator>[\s\S]*?<rdf:li[^>]*>([^<]+)<\/rdf:li>/i, 'Creator');
  extractTag(/<dc:description>[\s\S]*?<rdf:li[^>]*>([^<]+)<\/rdf:li>/i, 'Description');
  extractTag(/<dc:rights>[\s\S]*?<rdf:li[^>]*>([^<]+)<\/rdf:li>/i, 'Rights');
  extractTag(/<xmp:Rating>([^<]+)<\/xmp:Rating>/i, 'Rating');
  for (const key of ['GPSLatitude', 'GPSLongitude', 'BodySerialNumber', 'LensSerialNumber', 'SerialNumber', 'DigitalSourceType']) {
    const match = xml.match(new RegExp(':' + key + '(?:="([^"]+)"|>([^<]+)<)', 'i'));
    if (match) xmp[key] = match[1] || match[2];
  }
  if (/GDepth:|DepthMap/i.test(xml)) {
    xmp.hasDepthMap = true;
  }
  if (/c2pa|C2PA/i.test(xml)) {
    xmp.hasC2PA = true;
  }
  xmp.rawLength = xml.length;
  return xmp;
}

function parseIptc8bim(bytes, start, end) {
  const iptc = {};
  let pos = start;
  while (pos + 12 <= end) {
    // '8BIM' = 0x3842494d
    if (
      bytes[pos] !== 0x38 ||
      bytes[pos + 1] !== 0x42 ||
      bytes[pos + 2] !== 0x49 ||
      bytes[pos + 3] !== 0x4d
    ) {
      break;
    }
    const resourceId = (bytes[pos + 4] << 8) | bytes[pos + 5];
    const nameLen = bytes[pos + 6];
    const paddedNameLen = nameLen + ((1 + nameLen) % 2 === 0 ? 0 : 1);
    const sizeOffset = pos + 7 + paddedNameLen;
    if (sizeOffset + 4 > end) break;
    const dataSize =
      ((bytes[sizeOffset] << 24) |
        (bytes[sizeOffset + 1] << 16) |
        (bytes[sizeOffset + 2] << 8) |
        bytes[sizeOffset + 3]) >>>
      0;
    const dataStart = sizeOffset + 4;
    const dataEnd = Math.min(end, dataStart + dataSize);

    if (resourceId === 0x0404) {
      // Parse IPTC-IIM records (0x1C 0x02 dataset lenHi lenLo)
      let p = dataStart;
      while (p + 5 <= dataEnd) {
        if (bytes[p] !== 0x1c) {
          p++;
          continue;
        }
        const record = bytes[p + 1];
        const dataset = bytes[p + 2];
        const len = (bytes[p + 3] << 8) | bytes[p + 4];
        p += 5;
        if (p + len > dataEnd) break;
        if (record === 2) {
          const val = textDecoder.decode(bytes.subarray(p, p + len)).trim();
          const key = IPTC_TAGS[dataset] ?? `Tag_${dataset}`;
          if (dataset === 25) {
            iptc.Keywords = iptc.Keywords ? [...iptc.Keywords, val] : [val];
          } else {
            iptc[key] = val;
          }
        }
        p += len;
      }
    }

    pos = dataEnd + (dataSize % 2);
  }
  return iptc;
}

function parseStableDiffusionPrompt(rawText) {
  const lines = rawText.split('\n');
  const negIdx = lines.findIndex((l) => l.startsWith('Negative prompt:'));
  const positive = (negIdx >= 0 ? lines.slice(0, negIdx) : lines.slice(0, 1)).join('\n').trim();
  const negative =
    negIdx >= 0 ? lines[negIdx].replace(/^Negative prompt:\s*/i, '').trim() : '';
  const paramsLine = lines.find((l) => /Steps:\s*\d+/i.test(l)) ?? '';
  return {
    generator: 'Stable Diffusion',
    positivePrompt: positive,
    negativePrompt: negative,
    parameters: paramsLine.trim(),
    raw: rawText
  };
}

function parsePngTextChunks(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const textChunks = {};
  let exifData = null;
  let iccProfile = null;
  let xmp = null;
  let aiPrompt = null;
  let offset = 8;

  while (offset + 12 <= bytes.length) {
    const length = view.getUint32(offset, false);
    const type = textDecoder.decode(bytes.subarray(offset + 4, offset + 8));
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > bytes.length) break;

    if (type === 'tEXt') {
      const chunk = bytes.subarray(dataStart, dataEnd);
      const nullIdx = chunk.indexOf(0);
      if (nullIdx > 0) {
        const key = textDecoder.decode(chunk.subarray(0, nullIdx));
        const val = textDecoder.decode(chunk.subarray(nullIdx + 1));
        textChunks[key] = val;
      }
    } else if (type === 'iTXt') {
      const chunk = bytes.subarray(dataStart, dataEnd);
      const nullIdx = chunk.indexOf(0);
      if (nullIdx > 0) {
        const key = textDecoder.decode(chunk.subarray(0, nullIdx));
        const compFlag = chunk[nullIdx + 1];
        if (compFlag === 0) {
          // skip compMethod(1), langTag(\0), transKey(\0)
          let p = nullIdx + 3;
          const langEnd = chunk.indexOf(0, p);
          if (langEnd >= 0) {
            const transEnd = chunk.indexOf(0, langEnd + 1);
            if (transEnd >= 0) {
              const val = textDecoder.decode(chunk.subarray(transEnd + 1));
              textChunks[key] = val;
            }
          }
        }
      }
    } else if (type === 'eXIf') {
      exifData = parseTiffExif(bytes, dataStart);
    } else if (type === 'iCCP') {
      const chunk = bytes.subarray(dataStart, dataEnd);
      const nullIdx = chunk.indexOf(0);
      iccProfile = { name: nullIdx > 0 ? textDecoder.decode(chunk.subarray(0, nullIdx)) : 'Embedded ICC', bytes: length };
    }

    offset = dataEnd + 4;
    if (type === 'IEND') break;
  }

  for (const [k, v] of Object.entries(textChunks)) {
    const kl = k.toLowerCase();
    if (kl === 'parameters') {
      aiPrompt = parseStableDiffusionPrompt(v);
    } else if (kl === 'prompt' || kl === 'workflow') {
      let parsed = null;
      try {
        parsed = JSON.parse(v);
      } catch {
        parsed = null;
      }
      aiPrompt = {
        generator: 'ComfyUI',
        ...(aiPrompt ?? {}),
        [kl]: parsed ?? v
      };
    } else if (kl === 'xml:com.adobe.xmp') {
      xmp = parseXmpXml(v);
    }
  }

  return { textChunks, exifData, iccProfile, xmp, aiPrompt };
}

/**
 * Read comprehensive metadata (EXIF, GPS, IPTC, XMP, ICC, AI prompts) from JPEG/PNG/WebP buffer.
 * @param {ArrayBuffer | Uint8Array} input
 * @returns {{
 *   format: 'jpeg' | 'png' | 'webp' | 'unknown',
 *   exif: Record<string, any>,
 *   gps: { latitude: number, longitude: number, altitude?: number } | null,
 *   iptc: Record<string, any>,
 *   xmp: Record<string, any> | null,
 *   icc: { name: string, bytes: number } | null,
 *   aiPrompt: Record<string, any> | null,
 *   textChunks: Record<string, string>,
 *   hasThumbnail: boolean,
 *   privacyRisk: { hasGPS: boolean, hasSerialNumber: boolean, hasThumbnail: boolean, hasAiPrompt: boolean, hasXmp: boolean, hasIptc: boolean, level: 'high' | 'medium' | 'low', warnings: string[] }
 * }}
 */
export function readMetadata(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const format = detectImageFormat(bytes);

  let exif = {};
  let gps = null;
  let iptc = {};
  let xmp = null;
  let icc = null;
  let aiPrompt = null;
  let textChunks = {};
  let hasThumbnail = false;
  let hasC2PA = false;

  if (format === 'jpeg') {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let offset = 2;
    while (offset + 4 <= bytes.length) {
      const marker = view.getUint16(offset, false);
      offset += 2;
      if (marker === 0xffda || marker === 0xffd9) break;
      if ((marker & 0xff00) !== 0xff00) break;
      const segLen = view.getUint16(offset, false);
      if (segLen < 2 || offset + segLen > bytes.length) break;
      const segStart = offset + 2;
      const segEnd = offset + segLen;

      if (marker === 0xffe1) {
        const header6 = textDecoder.decode(bytes.subarray(segStart, Math.min(segEnd, segStart + 6)));
        if (header6.startsWith('Exif\0\0')) {
          const parsed = parseTiffExif(bytes, segStart + 6);
          if (parsed) {
            exif = { ...exif, ...parsed.exif };
            if (parsed.gps) gps = parsed.gps;
            if (parsed.hasThumbnail) hasThumbnail = true;
          }
        } else {
          const xmpPrefix = 'http://ns.adobe.com/xap/1.0/\0';
          if (segEnd - segStart > xmpPrefix.length) {
            const candidate = textDecoder.decode(bytes.subarray(segStart, segStart + xmpPrefix.length));
            if (candidate === xmpPrefix) {
              xmp = parseXmpXml(textDecoder.decode(bytes.subarray(segStart + xmpPrefix.length, segEnd)));
            }
          }
        }
      } else if (marker === 0xffed) {
        const psHeader = 'Photoshop 3.0\0';
        if (segEnd - segStart > psHeader.length) {
          const candidate = textDecoder.decode(bytes.subarray(segStart, segStart + psHeader.length));
          if (candidate === psHeader) {
            iptc = { ...iptc, ...parseIptc8bim(bytes, segStart + psHeader.length, segEnd) };
          }
        }
      } else if (marker === 0xffe2) {
        const iccHeader = 'ICC_PROFILE\0';
        if (segEnd - segStart > iccHeader.length) {
          const candidate = textDecoder.decode(bytes.subarray(segStart, segStart + iccHeader.length));
          if (candidate === iccHeader) {
            const first = bytes[segStart + 12] === 1;
            icc = { ...icc, name: 'ICC Profile', bytes: (icc?.bytes ?? 0) + Math.max(0, segEnd - segStart - 14) };
            if (first) Object.assign(icc, profileInfo(bytes.subarray(segStart + 14, segEnd)));
          }
        }
      } else if (marker === 0xffeb) {
        const segText = textDecoder.decode(bytes.subarray(segStart, segEnd));
        if (segText.includes('c2pa') || segText.includes('jumb')) hasC2PA = true;
      } else if (marker === 0xfffe) {
        const comment = textDecoder.decode(bytes.subarray(segStart, segEnd)).trim();
        if (/Steps:\s*\d+/i.test(comment)) {
          aiPrompt = parseStableDiffusionPrompt(comment);
        } else if (comment) {
          textChunks.Comment = comment;
        }
      }

      offset += segLen;
    }
  } else if (format === 'png') {
    const png = parsePngTextChunks(bytes);
    textChunks = png.textChunks;
    if (png.exifData) {
      exif = png.exifData.exif;
      gps = png.exifData.gps;
      hasThumbnail = png.exifData.hasThumbnail;
    }
    icc = png.iccProfile;
    xmp = png.xmp;
    aiPrompt = png.aiPrompt;
  } else if (format === 'webp') {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let offset = 12;
    while (offset + 8 <= bytes.length) {
      const fourcc = textDecoder.decode(bytes.subarray(offset, offset + 4));
      const chunkSize = view.getUint32(offset + 4, true);
      const dataStart = offset + 8;
      const dataEnd = Math.min(bytes.length, dataStart + chunkSize);
      if (fourcc === 'EXIF') {
        const tiffStart =
          textDecoder.decode(bytes.subarray(dataStart, Math.min(dataEnd, dataStart + 6))) === 'Exif\0\0'
            ? dataStart + 6
            : dataStart;
        const parsed = parseTiffExif(bytes, tiffStart);
        if (parsed) {
          exif = parsed.exif;
          gps = parsed.gps;
          hasThumbnail = parsed.hasThumbnail;
        }
      } else if (fourcc === 'XMP ') {
        xmp = parseXmpXml(textDecoder.decode(bytes.subarray(dataStart, dataEnd)));
      } else if (fourcc === 'ICCP') {
        icc = { name: 'ICC Profile', bytes: chunkSize, ...profileInfo(bytes.subarray(dataStart, dataEnd)) };
      }
      offset = dataEnd + (chunkSize % 2);
    }
  }

  if (xmp?.hasC2PA) hasC2PA = true;

  const hasGPS = Boolean(gps || xmp?.GPSLatitude || xmp?.GPSLongitude);
  const hasSerialNumber = Boolean(exif.BodySerialNumber || exif.LensSerialNumber || xmp?.SerialNumber || xmp?.BodySerialNumber || xmp?.LensSerialNumber);
  const hasAiPrompt = aiPrompt !== null;
  const hasXmp = xmp !== null;
  const hasIptc = Object.keys(iptc).length > 0;

  const warnings = [];
  if (hasGPS) warnings.push('Contains GPS location coordinates');
  if (hasSerialNumber) warnings.push('Contains camera/lens serial number');
  if (hasThumbnail) warnings.push('Contains embedded EXIF thumbnail');
  if (hasAiPrompt) warnings.push('Contains AI generation prompt/metadata');

  const level = hasGPS || hasSerialNumber ? 'high' : hasThumbnail || hasAiPrompt || hasIptc ? 'medium' : 'low';

  return {
    format,
    exif,
    gps,
    iptc,
    xmp,
    icc,
    aiPrompt,
    textChunks,
    hasThumbnail,
    hasC2PA,
    privacyRisk: {
      hasGPS,
      hasSerialNumber,
      hasThumbnail,
      hasAiPrompt,
      hasXmp,
      hasIptc,
      level,
      warnings
    }
  };
}

export function buildMinimalExifApp1(tags) {
  const entries = [];
  const encodeStr = (tag, str) => {
    const encoded = textEncoder.encode(`${str}\0`);
    entries.push({ tag, type: 2, count: encoded.length, data: encoded });
  };
  for (const [tag, key] of [[0x010e, 'ImageDescription'], [0x010f, 'Make'], [0x0110, 'Model'], [0x0132, 'DateTime']]) {
    if (tags[key]) encodeStr(tag, tags[key]);
  }
  if (Number.isInteger(tags.Orientation) && tags.Orientation >= 1 && tags.Orientation <= 8) {
    entries.push({ tag: 0x0112, type: 3, count: 1, data: Uint8Array.of(0, tags.Orientation) });
  }
  if (tags.XPKeywords) {
    const data = new Uint8Array((tags.XPKeywords.length + 1) * 2);
    const words = new DataView(data.buffer);
    for (let i = 0; i < tags.XPKeywords.length; i++) words.setUint16(2 * i, tags.XPKeywords.charCodeAt(i), true);
    entries.push({ tag: 0x9c9e, type: 1, count: data.length, data });
  }
  if (tags.DateTimeOriginal) entries.push({ tag: 0x8769, type: 4, count: 1, data: new Uint8Array(4) });
  if (tags.Artist) encodeStr(0x013b, String(tags.Artist));
  if (tags.Copyright) encodeStr(0x8298, String(tags.Copyright));
  if (entries.length === 0) return null;

  entries.sort((a, b) => a.tag - b.tag);
  const ifdSize = 2 + entries.length * 12 + 4;
  let extraBytes = 0;
  for (const e of entries) {
    if (e.data.length > 4) extraBytes += e.data.length + e.data.length % 2;
  }

  const subOffset = 8 + ifdSize + extraBytes;
  const tiffLen = subOffset + (tags.DateTimeOriginal ? 38 : 0);
  const segLen = 2 + 6 + tiffLen;
  if (segLen > 65535) throw new Error('Os metadados excedem o limite EXIF.');
  const out = new Uint8Array(2 + segLen);
  const view = new DataView(out.buffer);

  out[0] = 0xff;
  out[1] = 0xe1;
  view.setUint16(2, segLen, false);
  out.set(textEncoder.encode('Exif\0\0'), 4);

  const tiff = 10;
  out[tiff] = 0x4d; // 'MM' big-endian
  out[tiff + 1] = 0x4d;
  view.setUint16(tiff + 2, 42, false);
  view.setUint32(tiff + 4, 8, false); // IFD0 offset

  const ifd0 = tiff + 8;
  view.setUint16(ifd0, entries.length, false);
  let dataCursor = 8 + ifdSize;

  entries.forEach((e, i) => {
    const pos = ifd0 + 2 + i * 12;
    view.setUint16(pos, e.tag, false);
    view.setUint16(pos + 2, e.type, false);
    view.setUint32(pos + 4, e.count, false);
    if (e.tag === 0x8769) {
      view.setUint32(pos + 8, subOffset);
      const start = tiff + subOffset;
      view.setUint16(start, 1);
      view.setUint16(start + 2, 0x9003);
      view.setUint16(start + 4, 2);
      view.setUint32(start + 6, 20);
      view.setUint32(start + 10, subOffset + 18);
      out.set(textEncoder.encode(tags.DateTimeOriginal), start + 18);
    } else if (e.data.length <= 4) {
      out.set(e.data, pos + 8);
    } else {
      view.setUint32(pos + 8, dataCursor, false);
      out.set(e.data, tiff + dataCursor);
      dataCursor += e.data.length + e.data.length % 2;
    }
  });
  view.setUint32(ifd0 + 2 + entries.length * 12, 0, false);

  return out;
}

function concatChunks(chunks) {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

function makePngChunk(type, data) {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length, false);
  out.set(textEncoder.encode(type), 4);
  out.set(data, 8);
  const crcVal = crc32(out.subarray(4, 8 + data.length));
  view.setUint32(8 + data.length, crcVal, false);
  return out;
}

/**
 * Scrub metadata from JPEG, PNG, or WebP buffers according to privacy mode.
 * @param {ArrayBuffer | Uint8Array} input
 * @param {{ mode?: 'all' | 'gps-only' | 'keep-copyright' | 'paranoia' | 'ai-prompts-only', keepICC?: boolean }} [options]
 * @returns {{ buffer: ArrayBuffer, removedTags: string[], before: ReturnType<typeof readMetadata>, after: ReturnType<typeof readMetadata> }}
 */
export function scrubMetadata(input, options = {}) {
  const mode = options.mode ?? 'all';
  const keepICC = options.keepICC ?? mode !== 'paranoia';
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const before = readMetadata(bytes);
  const removedTags = [];

  if (before.format === 'jpeg') {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const outChunks = [bytes.subarray(0, 2)]; // SOI
    let offset = 2;

    if (mode === 'keep-copyright' && (before.exif.Artist || before.exif.Copyright)) {
      const minApp1 = buildMinimalExifApp1({ Artist: before.exif.Artist, Copyright: before.exif.Copyright });
      if (minApp1) outChunks.push(minApp1);
    }

    while (offset + 4 <= bytes.length) {
      const marker = view.getUint16(offset, false);
      if (marker === 0xffda) {
        // Start of Scan: copy rest of file verbatim
        outChunks.push(bytes.subarray(offset));
        break;
      }
      if ((marker & 0xff00) !== 0xff00) {
        outChunks.push(bytes.subarray(offset));
        break;
      }
      const segLen = view.getUint16(offset + 2, false);
      if (segLen < 2 || offset + 2 + segLen > bytes.length) {
        outChunks.push(bytes.subarray(offset));
        break;
      }
      const totalSegLen = 2 + segLen;
      const seg = bytes.subarray(offset, offset + totalSegLen);

      let strip = false;
      if (marker === 0xffe1) {
        if (mode === 'gps-only') {
          // Erase referenced coordinates as well as the directory pointer.
          const header6 = textDecoder.decode(seg.subarray(4, 10));
          if (header6 === 'Exif\0\0') {
            const copy = new Uint8Array(seg);
            const cView = new DataView(copy.buffer, copy.byteOffset, copy.byteLength);
            const tiffStart = 10;
            const little = cView.getUint16(tiffStart, false) === 0x4949;
            const ifd0Rel = cView.getUint32(tiffStart + 4, little);
            const ifd0 = tiffStart + ifd0Rel;
            if (ifd0 + 2 <= copy.length) {
              const count = cView.getUint16(ifd0, little);
              for (let i = 0; i < count; i++) {
                const entry = ifd0 + 2 + i * 12;
                if (entry + 12 <= copy.length && cView.getUint16(entry, little) === 0x8825) {
                  const gps = tiffStart + cView.getUint32(entry + 8, little);
                  if (gps + 2 > copy.length) throw new Error('Diretório GPS inválido.');
                  const size = cView.getUint16(gps, little);
                  if (gps + 6 + size * 12 > copy.length) throw new Error('Diretório GPS truncado.');
                  for (let j = 0; j < size; j++) {
                    const pos = gps + 2 + 12 * j;
                    const unit = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8][cView.getUint16(pos + 2, little)];
                    const length = unit * cView.getUint32(pos + 4, little);
                    if (length > 4) {
                      const start = tiffStart + cView.getUint32(pos + 8, little);
                      if (start + length > copy.length) throw new Error('Coordenadas GPS truncadas.');
                      copy.fill(0, start, start + length);
                    }
                  }
                  copy.fill(0, gps, gps + 6 + size * 12);
                  cView.setUint16(entry, 0x0000, little);
                  cView.setUint32(entry + 8, 0, little);
                  removedTags.push('GPSInfoIFD');
                }
              }
            }
            outChunks.push(copy);
            offset += totalSegLen;
            continue;
          }
          if (/:(GPSLatitude|GPSLongitude)/i.test(textDecoder.decode(seg))) {
            strip = true;
            removedTags.push('XMP(GPS)');
          }
        } else if (mode !== 'ai-prompts-only') {
          strip = true;
          removedTags.push('APP1(EXIF/XMP)');
        }
      } else if (marker === 0xffed && mode !== 'gps-only' && mode !== 'ai-prompts-only') {
        strip = true;
        removedTags.push('APP13(IPTC)');
      } else if (marker === 0xfffe && mode !== 'gps-only') {
        strip = true;
        removedTags.push('COM');
      } else if (marker === 0xffe2 && !keepICC) {
        strip = true;
        removedTags.push('APP2(ICC)');
      }

      if (!strip) outChunks.push(seg);
      offset += totalSegLen;
    }

    const outBytes = concatChunks(outChunks);
    const buffer = outBytes.buffer;
    return { buffer, removedTags, before, after: readMetadata(outBytes) };
  }

  if (before.format === 'png') {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const outChunks = [bytes.subarray(0, 8)];
    let offset = 8;

    while (offset + 12 <= bytes.length) {
      const length = view.getUint32(offset, false);
      const type = textDecoder.decode(bytes.subarray(offset + 4, offset + 8));
      const totalLen = 12 + length;
      if (offset + totalLen > bytes.length) break;
      const chunk = bytes.subarray(offset, offset + totalLen);

      let strip = false;
      if (type === 'tEXt' || type === 'iTXt' || type === 'zTXt') {
        const data = bytes.subarray(offset + 8, offset + 8 + length);
        const nullIdx = data.indexOf(0);
        const key = nullIdx > 0 ? textDecoder.decode(data.subarray(0, nullIdx)) : '';
        const kl = key.toLowerCase();

        if (mode === 'all' || mode === 'paranoia') {
          strip = true;
        } else if (mode === 'ai-prompts-only') {
          strip = AI_CHUNK_KEYWORDS.has(kl);
        } else if (mode === 'keep-copyright') {
          strip = kl !== 'copyright' && kl !== 'author';
        }
        if (strip) removedTags.push(`${type}:${key}`);
      } else if ((type === 'eXIf' || type === 'tIME') && mode !== 'ai-prompts-only') {
        strip = true;
        removedTags.push(type);
      } else if (type === 'iCCP' && !keepICC) {
        strip = true;
        removedTags.push('iCCP');
      }

      if (!strip) outChunks.push(chunk);
      offset += totalLen;
      if (type === 'IEND') break;
    }

    // If keep-copyright had EXIF copyright/author but no tEXt, keep it minimal
    if (mode === 'keep-copyright' && before.exif.Copyright && !before.textChunks.Copyright) {
      const payload = textEncoder.encode(`Copyright\0${before.exif.Copyright}`);
      const ihdrEnd = outChunks[0].length + outChunks[1].length;
      const beforeInsert = concatChunks(outChunks.slice(0, 2));
      const afterInsert = concatChunks(outChunks.slice(2));
      const combined = concatChunks([beforeInsert, makePngChunk('tEXt', payload), afterInsert]);
      if (ihdrEnd > 0) {
        return { buffer: combined.buffer, removedTags, before, after: readMetadata(combined) };
      }
    }

    const outBytes = concatChunks(outChunks);
    return { buffer: outBytes.buffer, removedTags, before, after: readMetadata(outBytes) };
  }

  if (before.format === 'webp') {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const outChunks = [new Uint8Array(bytes.subarray(0, 12))];
    let offset = 12;

    while (offset + 8 <= bytes.length) {
      const fourcc = textDecoder.decode(bytes.subarray(offset, offset + 4));
      const chunkSize = view.getUint32(offset + 4, true);
      const totalSize = 8 + chunkSize + (chunkSize % 2);
      if (offset + totalSize > bytes.length) break;
      const chunk = new Uint8Array(bytes.subarray(offset, offset + totalSize));

      let strip = false;
      if ((fourcc === 'EXIF' || fourcc === 'XMP ') && mode !== 'ai-prompts-only') {
        strip = true;
        removedTags.push(fourcc.trim());
      } else if (fourcc === 'ICCP' && !keepICC) {
        strip = true;
        removedTags.push('ICCP');
      } else if (fourcc === 'VP8X' && chunk.length >= 9 && mode !== 'ai-prompts-only') {
        // Clear EXIF (0x08) and XMP (0x04) bits in VP8X flags
        chunk[8] &= ~(0x08 | 0x04);
        if (!keepICC) chunk[8] &= ~0x20;
      }

      if (!strip) outChunks.push(chunk);
      offset += totalSize;
    }

    const outBytes = concatChunks(outChunks);
    const outView = new DataView(outBytes.buffer);
    outView.setUint32(4, outBytes.length - 8, true);
    return { buffer: outBytes.buffer, removedTags, before, after: readMetadata(outBytes) };
  }

  // Unknown format: return shallow copy
  const copy = new Uint8Array(bytes);
  return { buffer: copy.buffer, removedTags, before, after: before };
}

/**
 * Format EXIF metadata into a concise photography caption string.
 * @param {ReturnType<typeof readMetadata>} meta
 * @returns {string}
 */
export function formatExifCaption(meta) {
  const e = meta?.exif ?? {};
  const parts = [];
  if (e.Make || e.Model) parts.push([e.Make, e.Model].filter(Boolean).join(' '));
  if (e.LensModel) parts.push(e.LensModel);
  if (e.FocalLength) parts.push(`${Math.round(e.FocalLength)}mm`);
  if (e.FNumber) parts.push(`f/${e.FNumber}`);
  if (e.ExposureTime) {
    const exp = e.ExposureTime < 1 ? `1/${Math.round(1 / e.ExposureTime)}s` : `${e.ExposureTime}s`;
    parts.push(exp);
  }
  if (e.ISO) parts.push(`ISO ${e.ISO}`);
  return parts.join(' • ');
}

/**
 * Export parsed metadata as formatted JSON.
 * @param {ReturnType<typeof readMetadata>} meta
 * @returns {string}
 */
export function exportMetadataJSON(meta) {
  return JSON.stringify(meta, null, 2);
}

/**
 * Export flattened metadata tags as CSV.
 * @param {ReturnType<typeof readMetadata>} meta
 * @returns {string}
 */
export function exportMetadataCSV(meta) {
  const rows = [['Section', 'Tag', 'Value']];
  const pushSection = (section, obj) => {
    if (!obj || typeof obj !== 'object') return;
    for (const [k, v] of Object.entries(obj)) {
      const val = typeof v === 'object' ? JSON.stringify(v) : String(v);
      rows.push([section, k, val]);
    }
  };
  pushSection('EXIF', meta?.exif);
  pushSection('GPS', meta?.gps);
  pushSection('IPTC', meta?.iptc);
  pushSection('XMP', meta?.xmp);
  pushSection('AI', meta?.aiPrompt);
  pushSection('Text', meta?.textChunks);

  const escapeCsv = (s) => `"${String(s).replace(/"/g, '""')}"`;
  return rows.map((r) => r.map(escapeCsv).join(',')).join('\n');
}
