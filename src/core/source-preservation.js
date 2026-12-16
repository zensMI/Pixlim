import { makePngChunk, optimizePNGChunks, readPngChunks } from '../codecs/png8.js';

const ascii = (bytes, start, length) => String.fromCharCode(...bytes.subarray(start,start+length));
const join = chunks => {
  const out = new Uint8Array(chunks.reduce((n,p) => n+p.length,0));
  let offset = 0;
  for (const part of chunks) { out.set(part,offset); offset += part.length; }
  return out;
};

function jpegParts(bytes) {
  const parts = [];
  const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.length);
  if (view.getUint16(0) !== 0xffd8) return [];
  for (let pos = 2; pos+4 <= bytes.length && bytes[pos] === 255;) {
    const marker = bytes[pos+1], length = view.getUint16(pos+2);
    if (length < 2 || pos+2+length > bytes.length) return [];
    parts.push({ marker, pos, data: bytes.subarray(pos+4,pos+2+length) });
    if (marker === 0xda) break;
    pos += length+2;
  }
  return parts;
}

async function deflate(bytes, decode = false) {
  const stream = new Blob([bytes]).stream().pipeThrough(decode ? new DecompressionStream('deflate') : new CompressionStream('deflate'));
  const chunks = [];
  let total = 0;
  for await (const chunk of stream) {
    total += chunk.length;
    if (total > 2**20) throw new Error('Perfil ICC acima de 1 MB.');
    chunks.push(chunk);
  }
  return join(chunks);
}

export async function extractSRGB(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let profile;
  if (file.type === 'image/jpeg') {
    const segments = jpegParts(bytes).filter(p => p.marker === 0xe2 && ascii(p.data,0,12) === 'ICC_PROFILE\0');
    segments.sort((a,b) => a.data[12]-b.data[12]);
    if (!segments.length || segments.some(({data},i) => data[12] !== i+1 || data[13] !== segments.length)) return null;
    profile = join(segments.map(p => p.data.subarray(14)));
  } else if (file.type === 'image/png') {
    const icc = readPngChunks(bytes).find(p => p.type === 'iCCP');
    if (!icc) return null;
    const offset = icc.data.indexOf(0);
    if (offset < 1 || icc.data[offset+1] !== 0) return null;
    profile = await deflate(icc.data.subarray(offset+2),true);
  } else if (file.type === 'image/webp') {
    const view = new DataView(bytes.buffer);
    for (let i = 12; i+8 <= bytes.length;) {
      const size = view.getUint32(i+4,true);
      if (ascii(bytes,i,4) === 'ICCP') profile = bytes.subarray(i+8,i+8+size);
      i += 8+size+(size%2);
    }
  }
  if (!profile || profile.length < 132 || profile.length > 2**20 || ascii(profile,36,4) !== 'acsp' || ascii(profile,16,4) !== 'RGB ') return null;
  const view = new DataView(profile.buffer,profile.byteOffset,profile.length);
  if (view.getUint32(0) !== profile.length) return null;
  for (let i=0; i<view.getUint32(128) && 144+12*i<=profile.length; i++) {
    const tag = 132+12*i;
    if (ascii(profile,tag,4) !== 'desc') continue;
    const offset = view.getUint32(tag+4), size = view.getUint32(tag+8);
    if (offset+size > profile.length) continue;
    const description = new TextDecoder().decode(profile.subarray(offset,offset+size)).replaceAll('\0','');
    if (/sRGB/i.test(description)) return profile;
  }
  return null;
}

export async function attachSRGB(blob,profile) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (blob.type === 'image/jpeg') {
    const segments = [];
    const count = Math.ceil(profile.length/65519);
    for (let index = 0; index<count; index++) {
      const part = profile.subarray(index*65519,(index+1)*65519);
      const len = part.length+16;
      segments.push(Uint8Array.of(255,226,len>>8,len&255), 'ICC_PROFILE\0', Uint8Array.of(index+1,count),part);
    }
    const parts = jpegParts(bytes);
    const start = parts[0]?.marker === 0xe0 ? 6 + parts[0].data.length : 2;
    const pieces = [bytes.subarray(0,start),...segments];
    let offset = start;
    for (const p of parts) {
      if (p.marker === 0xe2 && ascii(p.data,0,12) === 'ICC_PROFILE\0') {
        pieces.push(bytes.subarray(offset,p.pos));
        offset = p.pos + 4 + p.data.length;
      }
    }
    return new Blob([...pieces,bytes.subarray(offset)],{type:blob.type});
  }
  if (blob.type === 'image/png') {
    const chunks = readPngChunks(bytes).filter(c => !['iCCP','sRGB'].includes(c.type));
    const data = join([new TextEncoder().encode('sRGB\0\0'), await deflate(profile)]);
    chunks.splice(1,0,{type:'iCCP',data});
    return new Blob([bytes.subarray(0,8), ...chunks.map(c => makePngChunk(c.type,c.data))],{type:blob.type});
  }
  return blob;
}

// Reuse compressed pixels only for simple static files without orientation,
// profiles, private application segments or unparsed trailing JPEG data.
export async function smallerSource(file, output, opts) {
  if (!opts.adaptive?.reuse || opts.journalism || opts.layout || opts.preset || opts.rotation ||
      opts.steps?.length || opts.stamps?.length || opts.cutout || opts.restore || opts.sharpen ||
      opts.adaptive.roi || opts.adaptive.smooth || opts.adaptive.clean || output.format !== file.type ||
      output.width !== output.originalWidth || output.height !== output.originalHeight ||
      !['image/jpeg','image/png','image/webp'].includes(file.type)) return output;
  const bytes = new Uint8Array(await file.arrayBuffer());
  let candidate = bytes;
  if (file.type === 'image/png') {
    if (readPngChunks(bytes).some(c => ['acTL','iCCP','eXIf'].includes(c.type))) return output;
    candidate = optimizePNGChunks(bytes,{ keepColorProfile: true });
  } else if (file.type === 'image/jpeg') {
    const parts = jpegParts(bytes);
    if (parts.at(-1)?.marker !== 0xda || !parts.some(p => p.marker === 0xc0)) return output;
    if (parts.some(p => p.marker >= 0xe0 && !(p.marker === 0xe0 && p.data.length === 14 && ascii(p.data,0,5) === 'JFIF\0'))) return output;
    for (let i=parts.at(-1).pos+4+parts.at(-1).data.length;i<bytes.length-2;i++) {
      if (bytes[i] === 255 && bytes[i+1] !== 0 && (bytes[i+1]<208 || bytes[i+1]>215)) return output;
    }
    if (bytes.at(-2) !== 255 || bytes.at(-1) !== 217) return output;
  } else {
    if (!['VP8 ','VP8L'].includes(ascii(bytes,12,4))) return output;
    const length = new DataView(bytes.buffer).getUint32(16,true);
    if (20 + length + length%2 !== bytes.length) return output;
  }
  if (candidate.length > output.blob.size || (opts.targetBytes && candidate.length > opts.targetBytes)) return output;
  const blob = new Blob([candidate], {type:file.type});
  return { ...output, blob, size:blob.size, previewBlob:blob, reusedSource:true, quality:undefined,
    score:output.metric === 'ssim' ? 1 : Infinity, metricMissed:false };
}
