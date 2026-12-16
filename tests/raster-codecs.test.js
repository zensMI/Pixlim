import { it } from 'node:test';
import assert from 'node:assert/strict';
import { encodeLZW, decodeLZW } from '../src/codecs/tiff-lzw.js';
import { decodeTIFF, encodeTIFF } from '../src/codecs/tiff.js';
import { quantizeImageData } from '../src/codecs/png8.js';
import { decodeDDS } from '../src/codecs/raster-wasm.js';
import { validateImageFile } from '../src/core/decoder.js';

it('TIFF LZW handles early changes, end codes and dictionary resets', () => {
  let seed = 997;
  const noise = Uint8Array.from({ length: 120000 }, () => {
    seed = (Math.imul(seed,1664525) + 1013904223) >>> 0;
    return seed >>> 24;
  });
  for (const n of [0,1,253,254,255,256,257,512,1000,2048,4096,120000]) {
    const src = noise.slice(0,n);
    assert.deepEqual(decodeLZW(encodeLZW(src),n),src);
  }
  assert.throws(() => decodeLZW(encodeLZW(noise), 200));
  assert.throws(() => decodeLZW(new Uint8Array(0), 12));
});

it('preserves alpha and repeated runs through the TIFF LZW container', async () => {
  const data = new Uint8ClampedArray(128 * 128 * 4);
  for (let i=0;i<data.length;i+=4) data.set([123,22,54,i%256],i);
  const bytes = await encodeTIFF({width:128,height:128,data},{compression:'lzw'});
  assert.ok(bytes.length < data.length/2);
  const result = await decodeTIFF(bytes);
  assert.equal(result.compression,5);
  assert.deepEqual(result.data,data);
});

it('retains isolated transparent and opaque pixels missed by palette sampling', () => {
  for (const alpha of [0,255]) {
    const img = { width:512,height:256,data:new Uint8ClampedArray(512*256*4).fill(alpha) };
    img.data.set([10,20,30,255-alpha],4);
    const {data,palette} = quantizeImageData(img,{maxColors:2,dither:false});
    assert.equal(palette.length,2);
    assert.equal(data[7],255-alpha);
    assert.equal(data[3],alpha);
  }
});

it('recognizes Photoshop and DDS file extensions and rejects incomplete DDS blocks', async () => {
  for (const ext of ['PSD','dds']) assert.ok(validateImageFile({name:'image.'+ext,size:200}).valid);
  const bytes = new Uint8Array(128);
  const view = new DataView(bytes.buffer);
  bytes.set([68,68,83,32,124]);
  view.setUint32(12,7,true);
  view.setUint32(16,5,true);
  bytes.set([68,88,84,53],84);
  await assert.rejects(decodeDDS(bytes), /incompleto/);
});
