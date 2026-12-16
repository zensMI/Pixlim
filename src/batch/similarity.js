import { decodeImage } from '../core/decoder.js';
import { createCanvas } from '../core/compressor.js';

export async function imageFingerprint(file) {
  const { bitmap, width, height } = await decodeImage(file);
  try {
    const canvas = createCanvas(9, 8);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 9, 8);
    ctx.drawImage(bitmap, 0, 0, 9, 8);
    const { data } = ctx.getImageData(0, 0, 9, 8);
    const colors = [0, 0, 0];
    const luma = [];
    for (let i = 0; i < data.length; i += 4) {
      for (let channel = 0; channel < 3; channel++) colors[channel] += data[i + channel];
      luma.push(data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722);
    }
    let bits = 0n;
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        bits = (bits << 1n) | BigInt(luma[y * 9 + x] > luma[y * 9 + x + 1]);
      }
    }
    return { bits, ratio: width / height, colors: colors.map((sum) => sum / 72) };
  } finally {
    bitmap.close();
  }
}

export function groupSimilarImages(items) {
  const groups = [];
  for (const item of items) {
    const hash = item.fingerprint;
    if (!hash) {
      groups.push([item]);
      continue;
    }
    const group = groups.find((candidate) =>
      candidate.every((previous) => previous.fingerprint && similar(previous.fingerprint, hash))
    );
    if (group) group.push(item);
    else groups.push([item]);
  }
  return groups;
}

function similar(a, b) {
  if (Math.abs(Math.log(a.ratio / b.ratio)) > 0.15 ||
      a.colors.some((color, i) => Math.abs(color - b.colors[i]) > 32)) return false;
  let different = a.bits ^ b.bits;
  let count = 0;
  while (different && count <= 5) {
    different &= different - 1n;
    count++;
  }
  return count <= 5;
}
