import { infer } from './onnx.js';
import { createCanvas } from '../core/compressor.js';
import { cloneImageData } from '../pipeline/image-data.js';

export async function isolateForeground(canvas, image) {
  const size = 320, area = size * size;
  const sample = createCanvas(size, size);
  const ctx = sample.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(canvas, 0, 0, size, size);
  const pixels = ctx.getImageData(0, 0, size, size);
  const input = new Float32Array(3 * area);
  let peak = 1;
  for (let i = 0; i < pixels.data.length; i += 4) {
    peak = Math.max(peak, pixels.data[i], pixels.data[i+1], pixels.data[i+2]);
  }
  // U²-NetP expects normalized RGB planes in NCHW order.
  for (let c = 0; c < 3; c++) {
    const mean = [.485, .456, .406][c], deviation = [.229, .224, .225][c];
    for (let i = 0; i < area; i++) input[c*area+i] = (pixels.data[4*i+c]/peak - mean) / deviation;
  }
  const mask = await infer('u2netp.onnx', input, [1,3,size,size]);
  let low = Infinity, high = -Infinity;
  for (const v of mask) { low = Math.min(low, v); high = Math.max(high, v); }
  if (!(high > low) || mask.length !== area) throw new Error('Não foi possível identificar o assunto.');
  for (let i = 0; i < area; i++) pixels.data[4*i+3] = 255 * (mask[i]-low) / (high-low);
  ctx.putImageData(pixels,0,0);
  const { width, height } = image;
  const output = cloneImageData(image);
  // Scale the alpha channel in strips to limit scratch space on large photos.
  const strip = createCanvas(width, Math.min(height, 256));
  const target = strip.getContext('2d');
  for (let y = 0; y < height; y += strip.height) {
    target.clearRect(0, 0, width, strip.height);
    target.drawImage(sample, 0, -y, width, height);
    const alpha = target.getImageData(0, 0, width, Math.min(strip.height, height-y)).data;
    for (let i = 3; i < alpha.length; i += 4) output.data[4*y*width+i] *= alpha[i]/255;
  }
  return output;
}
