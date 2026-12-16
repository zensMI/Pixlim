import { it } from 'node:test';
import assert from 'node:assert/strict';
import { createSessionCache } from '../src/core/session-cache.js';
import { searchQuality, preparePixels } from '../src/core/adaptive.js';
import { smallerSource } from '../src/core/source-preservation.js';
import { encodePNG32, makePngChunk } from '../src/codecs/png8.js';

it('finds the first qualifying quality in a monotonic encoder and reports infeasible minima', async () => {
  const encode = async q => ({ score: q, blob: {size: q*10} });
  for (const q of [0,1,30,85,99,100]) {
    assert.equal((await searchQuality(encode,c => c.score >= q)).score,q);
  }
  assert.equal((await searchQuality(encode,c => c.score >= 101)).metricMissed,true);
});

it('bounds cached bytes, refreshes on access and avoids sharing mutated output metadata', async () => {
  const cache = createSessionCache(8,2);
  let calls = 0;
  const run = (id,opts = {}) => cache.run(id,'quality',opts,async () => {
    calls++;
    return { blob: new Blob(['test']) };
  });
  const first = await run('one');
  first.blob = new Blob(['metadata']);
  await run('two');
  assert.equal(await (await run('one')).blob.text(),'test');
  await run('three');
  assert.equal((await run('two')).cached,undefined);
  assert.equal(calls,4);
  for (const opts of [{journalism:true},{texture:new Blob(['data'])}]) {
    await run('private',opts);
    assert.equal((await run('private',opts)).cached,undefined);
  }
  cache.clear();
  assert.equal((await run('two')).cached,undefined);
});

it('clears invisible RGB and leaves the source buffer intact', () => {
  const image = { width:2, height:1, data:Uint8ClampedArray.of(3,4,5,0,6,7,8,255) };
  assert.deepEqual([...preparePixels(image,'image/png',{clean:true}).data],[0,0,0,0,6,7,8,255]);
  assert.equal(image.data[0],3);
});

it('strips textual chunks in reused PNGs and refuses reuse for edited or private jobs', async () => {
  const bytes = await encodePNG32({ width:1, height:1, data:Uint8ClampedArray.of(12,34,56,255) });
  const tag = makePngChunk('tEXt',new TextEncoder().encode('Comment\0private'));
  const file = new Blob([bytes.slice(0,33),tag,bytes.slice(33)],{type:'image/png'});
  const output = {width:1,height:1,originalWidth:1,originalHeight:1,blob:file,format:'image/png'};
  const opts = {adaptive:{reuse:true}};
  const result = await smallerSource(file,output,opts);
  assert.equal(result.reusedSource,true);
  assert.ok(!(await result.blob.text()).includes('private'));
  for (const edits of [{steps:[{op:'crop'}]}, {journalism:true}, {stamps:[{}]}, {cutout:{}}]) {
    assert.equal(await smallerSource(file,output,{...opts,...edits}),output);
  }
});
