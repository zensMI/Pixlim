import { it } from 'node:test';
import assert from 'node:assert/strict';
import { orientationDecision } from '../src/ai/orientation.js';

it('converts clockwise displacement to the inverse correction', () => {
  for (let turn = 0; turn < 4; turn++) {
    const probabilities = [.1,.1,.1,.1];
    probabilities[turn] = .7;
    const result = orientationDecision(probabilities);
    assert.ok(result.accepted);
    assert.equal(result.turns,(4-turn)%4);
  }
});

it('keeps uncertain orientations unchanged and rejects invalid predictions', () => {
  const result = orientationDecision([.1,.69,.11,.1]);
  assert.equal(result.turns,0);
  assert.equal(result.accepted,false);
  assert.throws(() => orientationDecision([.1,.2,NaN,.5]), /inválida/);
});
