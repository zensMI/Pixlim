import { buildMinimalExifApp1, scrubMetadata } from './metadata.js';

export function shiftExifDate(value, hours = 0) {
  const match = /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)$/.exec(value);
  if (!match || !Number.isFinite(hours)) return undefined;
  const [, year, month, day, h, m, s] = match;
  const date = new Date(year + '-' + month + '-' + day + 'T' + h + ':' + m + ':' + s + 'Z');
  const format = () => date.toISOString().slice(0, 19).replaceAll('-', ':').replace('T', ' ');
  if (!Number.isFinite(date.getTime()) || format() !== value) return undefined;
  date.setTime(date.getTime() + Math.round(hours * 3600) * 1000);
  return format();
}

export function selectTags(source, policy) {
  const tags = {};
  if (policy.camera) {
    tags.Make = source.Make;
    tags.Model = source.Model;
    tags.DateTime = shiftExifDate(source.DateTime, policy.hours);
    tags.DateTimeOriginal = shiftExifDate(source.DateTimeOriginal, policy.hours);
  }
  if (policy.credit) {
    tags.Artist = source.Artist;
    tags.Copyright = source.Copyright;
  }
  for (const [key, value] of Object.entries(policy.fields)) {
    if (value) tags[key] = value;
  }
  return tags;
}

function webpWithExif(bytes, tiff, width, height) {
  const chunks = [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let flags = 8;
  for (let i = 12; i + 8 <= bytes.length;) {
    const type = String.fromCharCode(...bytes.subarray(i, i + 4));
    const length = view.getUint32(i + 4, true);
    const end = i + 8 + length + length % 2;
    if (end > bytes.length) throw new Error('Bloco WebP incompleto.');
    if (type === 'VP8X') flags |= bytes[i + 8];
    else if (type !== 'EXIF') {
      if (type === 'ALPH' || (type === 'VP8L' && (bytes[i + 12] & 16))) flags |= 16;
      chunks.push(bytes.subarray(i, end));
    }
    i = end;
  }
  const header = new Uint8Array(30);
  const data = new DataView(header.buffer);
  header.set(bytes.subarray(0, 12));
  header.set([86, 80, 56, 88, 10, 0, 0, 0, flags], 12);
  for (let i = 0; i < 3; i++) {
    header[24 + i] = (width - 1) >>> (8 * i);
    header[27 + i] = (height - 1) >>> (8 * i);
  }
  const exif = new Uint8Array(8 + tiff.length + tiff.length % 2);
  exif.set([69, 88, 73, 70]);
  new DataView(exif.buffer).setUint32(4, tiff.length, true);
  exif.set(tiff, 8);
  data.setUint32(4, 22 + chunks.reduce((n, c) => n + c.length, 0) + exif.length, true);
  return new Blob([header, ...chunks, exif], { type: 'image/webp' });
}

export async function tagOutput(output, tags) {
  const { blob, width, height } = output;
  if (!['image/jpeg', 'image/webp'].includes(blob.type)) return;
  const app1 = buildMinimalExifApp1(tags);
  const app13 = blob.type === 'image/jpeg' ? iptcKeywords(tags.iptc || []) : new Uint8Array();
  if (!app1 && !app13.length) return;
  output.blob = blob.type === 'image/jpeg'
    ? new Blob([blob.slice(0, 2), app1 || new Uint8Array(), app13, blob.slice(2)], { type: blob.type })
    : webpWithExif(new Uint8Array(await blob.arrayBuffer()), app1.subarray(10), width, height);
  output.size = output.blob.size;
}

export function editJpeg(bytes, policy) {
  const { before, buffer } = scrubMetadata(bytes, { mode: 'all', keepICC: true });
  if (before.format !== 'jpeg') throw new Error('Selecione um JPEG.');
  const tags = selectTags(before.exif, policy);
  tags.Orientation = before.exif.Orientation;
  const app1 = buildMinimalExifApp1(tags);
  return new Blob([buffer.slice(0, 2), app1 || new Uint8Array(), iptcKeywords(policy.iptc || []), buffer.slice(2)], { type: 'image/jpeg' });
}

// Photoshop APP13 resource 0x0404, IPTC-IIM 1:90 UTF-8 and repeated 2:25 keywords.
export function iptcKeywords(tags) {
  const encoder = new TextEncoder();
  const data = [28,1,90,0,3,27,37,71];
  for (const label of new Set(tags)) {
    const bytes = encoder.encode(label.trim());
    if (!bytes.length || bytes.length > 64) continue;
    if (data.length + bytes.length > 65490) break;
    data.push(28,2,25,0,bytes.length,...bytes);
  }
  if (data.length === 8) return new Uint8Array();
  const header = encoder.encode('Photoshop 3.0\0' + '8BIM');
  const segment = new Uint8Array(4 + header.length + 8 + data.length + data.length%2);
  const view = new DataView(segment.buffer);
  segment.set([255,237]);
  view.setUint16(2,segment.length-2);
  segment.set(header,4);
  const offset = 4 + header.length;
  view.setUint16(offset,0x0404);
  view.setUint32(offset+4,data.length);
  segment.set(data,offset+8);
  return segment;
}
