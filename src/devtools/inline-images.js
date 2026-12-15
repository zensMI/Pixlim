import { canvasToBlob, renderImage } from '../core/compressor.js';
import { decodeBase64, encodeBase64 } from './svg-base64-config.js';

const EMBEDDED_RASTER = /data:image\/(jpeg|png|webp);base64,([a-z\d+/]+={0,2})(?![a-z\d+/=%])/gi;

export async function optimizeInlineImages(file, { webp = false } = {}) {
  if (!/\.(?:html?|md|markdown|css)$/i.test(file.name)) {
    throw new Error('Selecione um documento HTML, Markdown ou CSS.');
  }
  if (file.size > 10 * 1024 * 1024) throw new Error('O documento deve ter até 10 MB.');
  let source;
  try {
    source = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer());
  } catch {
    throw new Error('Abra um documento salvo em UTF-8.');
  }

  const parts = [];
  let position = 0;
  let optimized = 0;
  let detected = 0;
  const cache = new Map();
  for (const match of source.matchAll(EMBEDDED_RASTER)) {
    const [uri, originalFormat] = match;
    detected++;
    let replacement = cache.get(uri);
    if (replacement === undefined) {
      replacement = await optimizeUri(uri, `image/${originalFormat.toLowerCase()}`, webp);
      cache.set(uri, replacement);
    }
    if (replacement.length >= uri.length) continue;
    optimized++;
    parts.push(source.slice(position, match.index), replacement);
    position = match.index + uri.length;
  }

  parts.push(source.slice(position));
  const filename = file.name.replace(/(\.[^.]+)$/, '-otimizado$1');
  const blob = new Blob(parts, { type: 'application/octet-stream' });
  return { filename, blob, detected, optimized, bytesSaved: file.size - blob.size };
}

async function optimizeUri(uri, originalType, webp) {
  let bitmap;
  try {
    const { bytes } = decodeBase64(uri);
    bitmap = await createImageBitmap(new Blob([bytes], { type: originalType }));
    const canvas = renderImage(bitmap, 4096, 4096, originalType === 'image/jpeg' ? '#fff' : null);
    const outputType = webp ? 'image/webp' : originalType;
    const optimized = await canvasToBlob(canvas, outputType, 0.82);
    if (optimized.type !== outputType || optimized.size >= bytes.length) return uri;
    const { dataUri } = encodeBase64(await optimized.arrayBuffer(), outputType);
    return dataUri;
  } catch {
    return uri;
  } finally {
    bitmap?.close();
  }
}
