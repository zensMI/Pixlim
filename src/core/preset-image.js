import { sharpenCanvas } from '../pipeline/restoration.js';
import { drawStamps } from '../pipeline/stamps.js';
import { canvasToBlob, createCanvas, renderImage } from './compressor.js';
import { crc32, createZipBlob } from './zip.js';
import { DEFAULT_MAX_DIMENSION } from './resizer.js';

export function fitPresetImage(bitmap, { width, height, fit, background }) {
  if (fit === 'max' || !width || !height) {
    return renderImage(bitmap, width || DEFAULT_MAX_DIMENSION, height || DEFAULT_MAX_DIMENSION, solidColor(background));
  }

  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  const backdrop = solidColor(background);
  if (backdrop) {
    ctx.fillStyle = backdrop;
    ctx.fillRect(0, 0, width, height);
  }

  if (fit === 'stretch') {
    ctx.drawImage(bitmap, 0, 0, width, height);
  } else {
    const scale = Math[fit === 'cover' ? 'max' : 'min'](width / bitmap.width, height / bitmap.height);
    const w = bitmap.width * scale;
    const h = bitmap.height * scale;
    ctx.drawImage(bitmap, (width - w) / 2, (height - h) / 2, w, h);
  }
  return canvas;
}

function solidColor(color) {
  return color && color !== 'transparent' ? color : null;
}

export async function exportPresetPack(bitmap, preset, stamps, sharpen) {
  const files = [];
  const favicon = preset.id === 'favicon-pack';
  for (const variant of preset.variants) {
    const canvas = fitPresetImage(bitmap, { ...preset, ...variant });
    sharpenCanvas(canvas, sharpen, 'png');
    await drawStamps(canvas, stamps);
    files.push({ name: `${variant.id}.png`, data: await canvasToBlob(canvas, 'image/png') });
  }

  if (favicon) {
    const { encodeICO } = await import('../codecs/ico.js');
    const { generateFaviconManifestAndLinks } = await import('../devtools/markup-generators.js');
    const icons = files.filter(({ name }) => name.startsWith('favicon-'));
    const images = await Promise.all(icons.map(async ({ name, data }) => {
      const size = Number(name.match(/(\d+)/)[1]);
      return { width: size, height: size, pngBytes: new Uint8Array(await data.arrayBuffer()) };
    }));
    files.push({ name: 'favicon.ico', data: encodeICO(images) });
    const { manifestJson, htmlLinks } = generateFaviconManifestAndLinks({
      basePath: '.', manifestPath: './manifest.json', iconPurpose: 'any'
    });
    files.push({ name: 'manifest.json', data: new Blob([manifestJson]) });
    files.push({ name: 'links.html', data: new Blob([htmlLinks]) });
  }
  const blob = await createZipBlob(files);
  const previewBlob = await canvasToBlob(fitPresetImage(bitmap, preset), 'image/png');
  return {
    blob, previewBlob, format: 'application/zip', size: blob.size,
    width: preset.width, height: preset.height, entryCount: files.length
  };
}

export async function setPrintDensity(blob, dpi) {
  if (!dpi) return blob;
  if (blob.type === 'image/png') {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (bytes.length < 33 || bytes[0] !== 137) return blob;
    const chunk = new Uint8Array(21);
    const view = new DataView(chunk.buffer);
    view.setUint32(0, 9);
    chunk.set([112, 72, 89, 115], 4);
    view.setUint32(8, Math.round(dpi / .0254));
    view.setUint32(12, Math.round(dpi / .0254));
    chunk[16] = 1;
    view.setUint32(17, crc32(chunk.subarray(4, 17)));
    const header = new DataView(bytes.buffer);
    for (let start = 33; start + 12 <= bytes.length;) {
      const length = header.getUint32(start);
      const type = header.getUint32(start + 4);
      if (type === 0x70485973) return new Blob([bytes.subarray(0,start),chunk,bytes.subarray(start + 12 + length)], { type: blob.type });
      if (type === 0x49444154) break;
      start += 12 + length;
    }
    return new Blob([bytes.subarray(0,33),chunk,bytes.subarray(33)], { type: blob.type });
  }
  if (blob.type !== 'image/jpeg') return blob;
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return blob;

  const jfif = Uint8Array.of(0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 1, 0, 0, 0, 0, 0, 0);
  const density = Math.min(65535, Math.max(1, Math.round(dpi)));
  const view = new DataView(jfif.buffer);
  view.setUint16(12, density);
  view.setUint16(14, density);

  if (bytes[2] === 0xff && bytes[3] === 0xe0 && bytes[6] === 0x4a && bytes[7] === 0x46 &&
      bytes[8] === 0x49 && bytes[9] === 0x46 && bytes[10] === 0 && bytes.length >= 20) {
    bytes.set(jfif.subarray(11, 16), 13);
    return new Blob([bytes], { type: blob.type });
  }

  return new Blob([bytes.subarray(0, 2), jfif, bytes.subarray(2)], { type: blob.type });
}
