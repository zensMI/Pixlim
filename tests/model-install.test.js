import { it } from 'node:test';
import assert from 'node:assert/strict';
import { installVerified } from '../src/ai/install.js';
import { superResolve } from '../src/ai/super-resolution.js';

const asset = {
  bytes: 3, sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
};
const files = ['engine', 'model'];
const assets = { engine: asset, model: asset };

it('rejects a same-length weight substitution before caching any files', async () => {
  const store = new Map();
  store.put = store.set;
  const url = file => 'data:text/plain,' + (file === 'model' ? 'abd' : 'abc');
  await assert.rejects(installVerified(store, files, assets, url), /Pacote inválido/);
  assert.equal(store.size, 0);
});

it('rolls back new files after a quota error and keeps prior models', async () => {
  const cached = new Map([['prior', true]]);
  const store = {
    put(key, value) {
      if (cached.size === 2) throw new Error('quota');
      cached.set(key, value);
    },
    delete: key => cached.delete(key)
  };
  await assert.rejects(installVerified(store, files, assets, () => 'data:text/plain,abc'), /quota/);
  assert.deepEqual([...cached.keys()], ['prior']);
});

it('rejects excessive dimensions before allocating a neural upscale buffer', async () => {
  await assert.rejects(superResolve({width:1025,height:300},4), /4096/);
  await assert.rejects(superResolve({width:300,height:2049},2), /4096/);
});
