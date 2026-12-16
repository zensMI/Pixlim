import { checkedPixelCount } from './raster-limits.js';

let modulePromise;
async function convert(mode, bytes, width, height, quality = 85, progressive = true) {
  checkedPixelCount(width, height);
  if (width > 65535 || height > 65535) throw new Error('Dimensão acima de 65535 px.');
  const expected = mode <= 2 ? width * height * 4 : blockSize(width,height,mode === 3);
  if (bytes.length < expected) throw new Error('Bloco de pixels incompleto.');
  modulePromise ??= fetch(new URL('../../public/codecs/raster/pixlim_raster.wasm',import.meta.url))
    .then(r => r.arrayBuffer()).then(data => WebAssembly.compile(data))
    .catch(error => { modulePromise = null; throw error; });
  const { exports: codec } = await WebAssembly.instantiate(await modulePromise);
  const offset = codec.reserve_input(expected);
  new Uint8Array(codec.memory.buffer,offset,expected).set(bytes.subarray(0,expected));
  const result = codec.convert(mode,width,height,Math.max(1,Math.min(100,quality)),Number(progressive));
  if (!codec.output_len()) throw new Error('Falha no codec local.');
  return new Uint8Array(codec.memory.buffer,result,codec.output_len()).slice();
}

const blockSize = (w,h,bc1) => Math.ceil(w/4)*Math.ceil(h/4)*(bc1 ? 8 : 16);

export function encode422({width,height,data}, {quality,progressive}) {
  return convert(0,data,width,height,quality,progressive);
}

export async function encodeDDS({width,height,data}, {compression = 'DXT5'} = {}) {
  if (!['DXT1','DXT5'].includes(compression)) throw new Error('Use DXT1 ou DXT5.');
  const blocks = await convert(compression === 'DXT1' ? 1 : 2,data,width,height);
  const bytes = new Uint8Array(128+blocks.length);
  const header = new DataView(bytes.buffer);
  bytes.set([68,68,83,32]);
  for (const [offset,value] of [[4,124],[8,0x81007],[12,height],[16,width],[20,blocks.length],[76,32],[80,4],[108,4096]]) {
    header.setUint32(offset,value,true);
  }
  bytes.set(new TextEncoder().encode(compression),84);
  bytes.set(blocks,128);
  return bytes;
}

export async function decodeDDS(bytes) {
  const header = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const fourCC = String.fromCharCode(...bytes.subarray(84,88));
  if (bytes.length < 128 || header.getUint32(0,true) !== 0x20534444 || header.getUint32(4,true) !== 124 ||
      !['DXT1','DXT5'].includes(fourCC)) throw new Error('DDS inválido ou sem DXT1/DXT5.');
  const width = header.getUint32(16,true), height = header.getUint32(12,true);
  const data = await convert(fourCC === 'DXT1' ? 3 : 4,bytes.subarray(128),width,height);
  return { width,height,data: new Uint8ClampedArray(data.buffer) };
}
