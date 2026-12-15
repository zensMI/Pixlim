import { cp, mkdir, rm } from 'node:fs/promises';

const project = new URL('../', import.meta.url);
const dist = new URL('dist/', project);
const assets = ['index.html', 'embed.html', 'manifest.json', 'sw.js', 'public', 'src', 'integrations/web-component'];

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });
await Promise.all(assets.map((asset) => cp(
  new URL(asset, project),
  new URL(asset, dist),
  { recursive: true }
)));

console.log('Pixlim pronto em dist/.');
