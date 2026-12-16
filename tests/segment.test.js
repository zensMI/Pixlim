import { it } from 'node:test';
import assert from 'node:assert/strict';
import { promptInputs } from '../src/ai/segment.js';

it('maps prompts to the unpadded portrait region and appends a no-box token', () => {
  const { coords,labels } = promptInputs([
    {x:.5,y:.25,keep:true}, {x:.25,y:.75,keep:false}
  ],400,800);
  assert.deepEqual([...coords],[256,256,128,768,0,0]);
  assert.deepEqual([...labels],[1,0,-1]);
});

it('requires at least one positive point', () => {
  assert.throws(() => promptInputs([],120,80), /manter/);
  assert.throws(() => promptInputs([{x:.5,y:.5,keep:false}],120,80), /manter/);
});
