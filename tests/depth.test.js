import { it } from 'node:test';
import assert from 'node:assert/strict';
import { depthSampler, portrait } from '../src/ai/depth.js';
import { encodeGrayPNG, readPngChunks, zlibDecompress } from '../src/codecs/png8.js';

it('samples depth at pixel centers, preserving edges on an enlarged map', () => {
  const sample = depthSampler({width:2, height:2, data:[0,.5,.5,1]},5,3);
  assert.equal(sample(0,0),0);
  assert.equal(sample(2,1),.5);
  assert.equal(sample(4,2),1);
});

it('writes big-endian grayscale samples with independent 16-bit precision and row filters', async () => {
  const levels = [0,1,255,256,32768,65535];
  const png = await encodeGrayPNG(3,2,16,(x,y) => levels[3*y+x]/65535);
  const chunks = readPngChunks(png);
  const raw = await zlibDecompress(chunks.find(c => c.type === 'IDAT').data,14);
  assert.deepEqual([...raw],[0,0,0,0,1,0,255,0,1,0,128,0,255,255]);
  assert.throws(() => encodeGrayPNG(1,1,9,() => 0), /bits/);
});

it('keeps the near layer out of the distant aperture across rolling depth rows', () => {
  const width = 20, height = 40;
  const data = new Uint8ClampedArray(width*height*4);
  const depth = new Float32Array(width*height);
  for (let i = 0; i < depth.length; i++) {
    depth[i] = Math.floor(i/width)%7 === 0 ? 1 : 0;
    data.set(depth[i] ? [255,0,0,255] : [0,0,(i%2)*255,155],i*4);
  }
  const result = portrait({width,height,data},{width,height,data:depth},.6,4);
  assert.notDeepEqual(result.data,data);
  for (let i = 0; i < depth.length; i++) {
    assert.equal(result.data[i*4],data[i*4]);
    assert.equal(result.data[i*4+3],data[i*4+3]);
    if (depth[i]) assert.equal(result.data[i*4+2],0);
  }
});
