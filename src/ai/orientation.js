import { infer } from './onnx.js';
import { createCanvas } from '../core/compressor.js';
import { decodeImage } from '../core/decoder.js';

export function orientationDecision(scores) {
  const confidence = Math.max(...scores);
  if (scores.length !== 4 || !Number.isFinite(confidence)) throw new Error('Orientação inválida.');
  const accepted = confidence >= .7;
  // The model labels clockwise displacement, so correct in the opposite direction.
  return { turns: accepted ? (4 - scores.indexOf(confidence)) % 4 : 0, confidence, accepted };
}

export async function detectOrientation(file) {
  const { bitmap, width, height } = await decodeImage(file);
  const side = 224, area = side * side;
  const ctx = createCanvas(side,side).getContext('2d');
  try {
    const scale = side / Math.max(width,height);
    const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
    ctx.fillStyle = '#808080';
    ctx.fillRect(0,0,side,side);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, Math.floor((side-w)/2), Math.floor((side-h)/2), w, h);
  } finally {
    bitmap.close();
  }
  const { data } = ctx.getImageData(0,0,side,side);
  const input = new Float32Array(area * 3);
  for (let c = 0; c < 3; c++) {
    for (let i = 0; i < area; i++) input[c*area+i] = data[i*4+c]/255;
  }
  return orientationDecision(await infer('orientation-small.onnx', input, [1,3,side,side]));
}

export function orientBitmap(bitmap, turns) {
  const { width, height } = bitmap;
  const result = createCanvas(turns % 2 ? height : width, turns % 2 ? width : height);
  const ctx = result.getContext('2d');
  ctx.translate(result.width/2, result.height/2);
  ctx.rotate(turns * Math.PI/2);
  ctx.drawImage(bitmap,-width/2,-height/2);
  return result;
}
