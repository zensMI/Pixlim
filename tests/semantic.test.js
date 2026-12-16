import { it } from 'node:test';
import assert from 'node:assert/strict';
import { queryText } from '../src/ai/semantic.js';
import { rankMatches } from '../src/ui/semantic.js';
import { iptcKeywords, tagOutput } from '../src/analysis/tag-editor.js';
import { readMetadata } from '../src/analysis/metadata.js';

it('translates common Portuguese subjects and retains open English phrases', () => {
  assert.equal(queryText('Achar foto com cachorro'), 'dog');
  assert.equal(queryText('CÃES'), 'dog');
  assert.equal(queryText('pôr do sol'), 'sunset');
  assert.equal(queryText('bright orange sailboat'), 'bright orange sailboat');
});

it('ranks by content, excludes missing vectors and preserves the queue', () => {
  const rows = [{semantic:{vector:[.29,.2]}},{},{semantic:{vector:[.31,.2]}},{semantic:{vector:[.12,.1]}}];
  assert.deepEqual(rankMatches(rows,[1,0]),[rows[2],rows[0]]);
  assert.deepEqual(rankMatches(rows,[0,-1]),[]);
  assert.equal(rankMatches(rows,null),rows);
});

it('encodes repeated UTF-8 IPTC records and rejects oversized labels', async () => {
  const output = {blob:new Blob([new Uint8Array([255,216,255,217])],{type:'image/jpeg'})};
  await tagOutput(output,{iptc:['cão','árvore','cão','é'.repeat(33)]});
  const info = readMetadata(await output.blob.arrayBuffer());
  assert.deepEqual(info.iptc.Keywords,['cão','árvore']);
  assert.equal(output.size,output.blob.size);
  assert.equal(iptcKeywords([]).length,0);
});
