/**
 * Pure ES Module PDF 1.4 single & multi-image document builder.
 * Supports direct JPEG embedding (/DCTDecode) and raw RGBA/RGB ImageData (/FlateDecode + /SMask),
 * configurable page size ('auto', 'A4', 'Letter') and margins.
 */

import { zlibCompress } from './png8.js';

const textEncoder = new TextEncoder();

const PAGE_PRESETS = {
  A4: { width: 595.28, height: 841.89 },
  Letter: { width: 612, height: 792 }
};

function parseJpegDimensions(bytes) {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    throw new Error('buildPDF: invalid JPEG header');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 2;
  while (offset + 4 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset++;
      continue;
    }
    const marker = bytes[offset + 1];
    if (marker === 0xff) {
      offset++;
      continue;
    }
    // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
    if (
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    ) {
      const height = view.getUint16(offset + 5, false);
      const width = view.getUint16(offset + 7, false);
      const components = bytes[offset + 9];
      return { width, height, components };
    }
    if (marker === 0xd9 || marker === 0xda) break;
    const segLen = view.getUint16(offset + 2, false);
    offset += 2 + segLen;
  }
  throw new Error('buildPDF: could not locate JPEG SOF dimensions');
}

function escapePdfString(str) {
  return String(str).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

/**
 * Build a single-page or multi-page PDF containing one image per page.
 *
 * Each entry in `images` can be:
 * - `{ jpegBytes: Uint8Array, width?: number, height?: number }` (zero-recompression `/DCTDecode`)
 * - `{ width: number, height: number, data: Uint8Array | Uint8ClampedArray }` (RGBA ImageData via `/FlateDecode`)
 *
 * @param {Array<{ width?: number, height?: number, data?: Uint8Array | Uint8ClampedArray, jpegBytes?: Uint8Array }>} images
 * @param {{ pageSize?: 'auto' | 'A4' | 'Letter' | { width: number, height: number }, margin?: number, orientation?: 'auto' | 'portrait' | 'landscape', title?: string }} [options]
 * @returns {Promise<Uint8Array>}
 */
export async function buildPDF(
  images,
  {
    pageSize = 'auto',
    margin = 20,
    orientation = 'auto',
    title = 'Pixlim Export'
  } = {}
) {
  if (!Array.isArray(images) || images.length === 0) {
    throw new Error('buildPDF: at least one image is required');
  }

  // Object ID allocation:
  // 1: Catalog
  // 2: Pages
  // 3: Info
  // Next objects allocated dynamically per page
  const objects = new Map();
  let nextId = 4;
  const allocId = () => nextId++;

  const pageIds = [];

  for (const page of images) {
    const img = typeof page === 'function' ? await page() : page;
    let imgWidth;
    let imgHeight;
    let imgStreamBytes;
    let filterName;
    let colorSpace = '/DeviceRGB';
    let smaskId = null;

    if (img.jpegBytes) {
      const jpeg = img.jpegBytes instanceof Uint8Array ? img.jpegBytes : new Uint8Array(img.jpegBytes);
      const parsed = parseJpegDimensions(jpeg);
      imgWidth = img.width || parsed.width;
      imgHeight = img.height || parsed.height;
      imgStreamBytes = jpeg;
      filterName = '/DCTDecode';
      colorSpace = parsed.components === 1 ? '/DeviceGray' : '/DeviceRGB';
    } else if (img.data && img.width && img.height) {
      imgWidth = img.width;
      imgHeight = img.height;
      const total = imgWidth * imgHeight;
      const rgb = new Uint8Array(total * 3);
      const alpha = new Uint8Array(total);
      let hasTransparency = false;

      for (let i = 0; i < total; i++) {
        const si = i * 4;
        rgb[i * 3] = img.data[si];
        rgb[i * 3 + 1] = img.data[si + 1];
        rgb[i * 3 + 2] = img.data[si + 2];
        const a = img.data[si + 3];
        alpha[i] = a;
        if (a < 255) hasTransparency = true;
      }

      imgStreamBytes = await zlibCompress(rgb);
      filterName = '/FlateDecode';

      if (hasTransparency) {
        const compressedAlpha = await zlibCompress(alpha);
        smaskId = allocId();
        objects.set(smaskId, {
          dict: `<< /Type /XObject /Subtype /Image /Width ${imgWidth} /Height ${imgHeight} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ${compressedAlpha.length} >>`,
          stream: compressedAlpha
        });
      }
    } else {
      throw new Error('buildPDF: each image must provide either jpegBytes or { width, height, data }');
    }

    // Compute page geometry and image placement
    let pageW;
    let pageH;
    let drawX;
    let drawY;
    let drawW;
    let drawH;

    if (pageSize === 'auto') {
      pageW = imgWidth + margin * 2;
      pageH = imgHeight + margin * 2;
      drawX = margin;
      drawY = margin;
      drawW = imgWidth;
      drawH = imgHeight;
    } else {
      const preset = typeof pageSize === 'object' ? pageSize : PAGE_PRESETS[pageSize] || PAGE_PRESETS.A4;
      const useLandscape =
        orientation === 'landscape' ||
        (orientation === 'auto' && imgWidth > imgHeight && preset.width < preset.height);
      pageW = useLandscape ? Math.max(preset.width, preset.height) : Math.min(preset.width, preset.height);
      pageH = useLandscape ? Math.min(preset.width, preset.height) : Math.max(preset.width, preset.height);

      const availW = Math.max(1, pageW - margin * 2);
      const availH = Math.max(1, pageH - margin * 2);
      const scale = Math.min(availW / imgWidth, availH / imgHeight);
      drawW = Number((imgWidth * scale).toFixed(3));
      drawH = Number((imgHeight * scale).toFixed(3));
      drawX = Number(((pageW - drawW) / 2).toFixed(3));
      drawY = Number(((pageH - drawH) / 2).toFixed(3));
    }

    const imgObjId = allocId();
    const contentObjId = allocId();
    const pageObjId = allocId();
    pageIds.push(pageObjId);

    const smaskEntry = smaskId ? ` /SMask ${smaskId} 0 R` : '';
    objects.set(imgObjId, {
      dict: `<< /Type /XObject /Subtype /Image /Width ${imgWidth} /Height ${imgHeight} /ColorSpace ${colorSpace} /BitsPerComponent 8 /Filter ${filterName}${smaskEntry} /Length ${imgStreamBytes.length} >>`,
      stream: imgStreamBytes
    });

    const contentStream = textEncoder.encode(
      `q\n${drawW} 0 0 ${drawH} ${drawX} ${drawY} cm\n/Im0 Do\nQ\n`
    );
    objects.set(contentObjId, {
      dict: `<< /Length ${contentStream.length} >>`,
      stream: contentStream
    });

    objects.set(pageObjId, {
      dict: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${Number(pageW.toFixed(2))} ${Number(pageH.toFixed(2))}] /Resources << /XObject << /Im0 ${imgObjId} 0 R >> >> /Contents ${contentObjId} 0 R >>`,
      stream: null
    });
  }

  objects.set(1, { dict: `<< /Type /Catalog /Pages 2 0 R >>`, stream: null });
  objects.set(2, {
    dict: `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`,
    stream: null
  });
  objects.set(3, {
    dict: `<< /Title (${escapePdfString(title)}) /Producer (Pixlim Local PDF Builder) >>`,
    stream: null
  });

  // Serialize PDF parts while recording exact byte offsets for xref
  const chunks = [];
  let byteLength = 0;
  const pushBytes = (b) => {
    chunks.push(b);
    byteLength += b.length;
  };
  const pushStr = (s) => pushBytes(textEncoder.encode(s));

  // Header + binary comment (4 high-bit bytes per PDF spec)
  pushBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  const maxObjId = nextId - 1;
  const offsets = new Array(maxObjId + 1).fill(0);

  for (let id = 1; id <= maxObjId; id++) {
    const obj = objects.get(id);
    offsets[id] = byteLength;
    pushStr(`${id} 0 obj\n${obj.dict}\n`);
    if (obj.stream) {
      pushStr('stream\n');
      pushBytes(obj.stream);
      pushStr('\nendstream\n');
    }
    pushStr('endobj\n');
  }

  const xrefOffset = byteLength;
  pushStr(`xref\n0 ${maxObjId + 1}\n0000000000 65535 f \n`);
  for (let id = 1; id <= maxObjId; id++) {
    pushStr(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
  }

  pushStr(
    `trailer\n<< /Size ${maxObjId + 1} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );

  const out = new Uint8Array(byteLength);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}
