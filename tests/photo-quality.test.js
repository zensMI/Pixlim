import { it } from 'node:test';
import assert from 'node:assert/strict';
import { expectedRating, recommendations } from '../src/ai/photo-quality.js';

it('computes the mean on the NIMA 1–10 rating scale', () => {
  assert.equal(expectedRating([.25,0,0,0,0,0,0,0,0,.75]),7.75);
  assert.throws(() => expectedRating([1,0]));
  assert.throws(() => expectedRating(new Float32Array(10)));
  assert.throws(() => expectedRating([1,0,0,0,0,0,0,0,NaN,0]));
});

it('keeps all joint winners and ignores singletons and encoder quality', () => {
  const items = [
    { id: 1, visualGroup: 1, assessment: { score: 56 } },
    { id: 2, visualGroup: 1, assessment: { score: 56 } },
    { id: 3, visualGroup: 2, assessment: { score: 88 } },
    { id: 4, visualGroup: 2, quality: .96 },
    { id: 5, assessment: { score: 93 } }
  ];
  assert.deepEqual([...recommendations(items,'group')],[1,2]);
  assert.deepEqual([...recommendations(items,'all')],[5]);
  assert.equal(recommendations(items.slice(2,4),'all').size,0);
});
