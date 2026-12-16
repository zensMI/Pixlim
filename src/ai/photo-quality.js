import { infer } from './onnx.js';
import { decodeImage } from '../core/decoder.js';
import { createCanvas, renderImage } from '../core/compressor.js';
import { computeBlurScore } from './vision.js';

export function expectedRating(distribution) {
  if (distribution.length !== 10 || distribution.some(x => !Number.isFinite(x) || x < 0)) {
    throw new Error('Distribuição de qualidade inválida.');
  }
  const total = distribution.reduce((n,p) => n+p,0);
  if (Math.abs(total-1) > .001) throw new Error('Probabilidades inválidas.');
  return distribution.reduce((n,p,i) => n+(i+1)*p,0)/total;
}

export async function assessPhoto(file) {
  const { bitmap } = await decodeImage(file);
  const side = 224;
  const ctx = createCanvas(side,side).getContext('2d');
  let sharpness;
  try {
    const sample = renderImage(bitmap,768,768,'#ffffff');
    sharpness = computeBlurScore(sample.getContext('2d').getImageData(0,0,sample.width,sample.height));
    ctx.fillStyle = '#fff';
    ctx.fillRect(0,0,side,side);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap,0,0,side,side);
  } finally { bitmap.close(); }
  const { data } = ctx.getImageData(0,0,side,side);
  const input = new Float32Array(side*side*3);
  for (let i = 0; i < side*side; i++) {
    for (let c = 0; c < 3; c++) input[i*3+c] = data[i*4+c]/127.5-1;
  }
  const aesthetic = expectedRating(await infer('nima.onnx', input, [1,side,side,3]));
  return { aesthetic, sharpness, score: 70*(aesthetic-1)/9 + .3*sharpness.score };
}

// Keep ties and manual marks intact. Unmatched photos are not bursts.
export function recommendations(items, scope) {
  const groups = new Map(), best = new Set();
  for (const item of items) {
    if (!item.assessment) continue;
    const key = scope === 'group' ? item.visualGroup : 'all';
    if (!key) continue;
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(item);
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const maximum = Math.max(...group.map(item => item.assessment.score));
    for (const item of group) if (item.assessment.score === maximum) best.add(item.id);
  }
  return best;
}
