import { infer } from './onnx.js';
import { createCanvas } from '../core/compressor.js';
import { cloneImageData } from '../pipeline/image-data.js';

// Bound attention memory while preserving the aspect ratio on a 14 px patch grid.
export async function estimateDepth(source) {
  const scale = 518 / Math.max(source.width, source.height);
  const round = n => 14 * Math.max(1, Math.round(n * scale / 14));
  const width = round(source.width), height = round(source.height);
  const ctx = createCanvas(width, height).getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, width, height);
  const pixels = ctx.getImageData(0, 0, width, height).data;
  const area = width * height;
  const input = new Float32Array(area * 3);
  for (let c = 0; c < 3; c++) {
    const mean = [.485, .456, .406][c], std = [.229, .224, .225][c];
    for (let i = 0; i < area; i++) input[c*area+i] = (pixels[4*i+c]/255 - mean) / std;
  }
  const data = await infer('depth-small.onnx', input, [1,3,height,width]);
  let low = Infinity, high = -Infinity;
  for (const value of data) { low = Math.min(low, value); high = Math.max(high, value); }
  if (data.length !== area || !Number.isFinite(high-low) || high <= low) {
    throw new Error('Não foi possível estimar a profundidade.');
  }
  for (let i = 0; i < area; i++) data[i] = (data[i]-low)/(high-low);
  return { data, width, height };
}

export function depthSampler(map, width, height) {
  const { data, width: w, height: h } = map;
  return (x, y) => {
    const u = Math.min(w-1, Math.max(0, (x+.5)*w/width-.5));
    const v = Math.min(h-1, Math.max(0, (y+.5)*h/height-.5));
    const left = Math.floor(u), top = Math.floor(v);
    const right = Math.min(w-1,left+1), bottom = Math.min(h-1,top+1);
    const dx = u-left, dy = v-top;
    return (data[top*w+left]*(1-dx) + data[top*w+right]*dx)*(1-dy) +
      (data[bottom*w+left]*(1-dx) + data[bottom*w+right]*dx)*dy;
  };
}

export async function depthPng(file, bits) {
  const { decodeImage } = await import('../core/decoder.js');
  const { encodeGrayPNG } = await import('../codecs/png8.js');
  const { bitmap, width, height } = await decodeImage(file);
  let map;
  try { map = await estimateDepth(bitmap); }
  finally { bitmap.close(); }
  const bytes = await encodeGrayPNG(width, height, bits, depthSampler(map, width, height));
  return new Blob([bytes], { type: 'image/png' });
}

// A golden-angle disk approximates a circular aperture. Avoid bleeding nearby
// foreground colors into distant pixels at a depth discontinuity.
const disk = Array.from({length: 40}, (_, i) => {
  const r = Math.sqrt((i+.5)/40), angle = i * 2.39996323;
  return [r*Math.cos(angle), r*Math.sin(angle)];
});

export function portrait(image, map, focus, radius) {
  const { width, height, data } = image;
  const output = cloneImageData(image);
  const sample = depthSampler(map,width,height);
  // Keep a rolling window of depth rows so the aperture samples need no
  // further interpolation and scratch memory stays independent of height.
  const margin = Math.ceil(radius), rows = 2*margin+1;
  const depths = new Float32Array(rows*width);
  let filled = 0;
  for (let y = 0; y < height; y++) {
    while (filled < Math.min(height, y+margin+1)) {
      const offset = (filled%rows)*width;
      for (let x = 0; x < width; x++) depths[offset+x] = sample(x,filled);
      filled++;
    }
    for (let x = 0; x < width; x++) {
      const z = depths[(y%rows)*width+x];
      const r = radius * Math.min(1, (focus-z)/.4);
      const i = (y*width+x)*4;
      if (r < .5 || !data[i+3]) continue;
      let red = data[i], green = data[i+1], blue = data[i+2], weight = 1;
      for (const [dx,dy] of disk) {
        const u = Math.round(x+r*dx), v = Math.round(y+r*dy);
        if (u<0 || v<0 || u>=width || v>=height) continue;
        const j = (v*width+u)*4;
        const a = data[j+3]/255 * Math.max(0, Math.min(1,(z+.12-depths[(v%rows)*width+u])/.06));
        red += data[j]*a;
        green += data[j+1]*a;
        blue += data[j+2]*a;
        weight += a;
      }
      output.data[i] = red/weight;
      output.data[i+1] = green/weight;
      output.data[i+2] = blue/weight;
    }
  }
  return output;
}
