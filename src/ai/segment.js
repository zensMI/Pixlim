import { infer, withSession } from './onnx.js';
import { createCanvas, canvasToBlob } from '../core/compressor.js';

const side = 1024;
export function promptInputs(points, width, height) {
  if (!points.some(p => p.keep)) throw new Error('Indique primeiro o que deseja manter.');
  const scale = side / Math.max(width,height);
  const coords = new Float32Array((points.length + 1) * 2);
  const labels = new Float32Array(points.length + 1);
  for (const [index,point] of points.entries()) {
    coords[index*2] = point.x * Math.round(width*scale);
    coords[index*2+1] = point.y * Math.round(height*scale);
    labels[index] = point.keep ? 1 : 0;
  }
  // SAM's no-box prompt includes a final padding point.
  labels[points.length] = -1;
  return { coords, labels };
}

async function encode(source) {
  const bitmap = await createImageBitmap(source);
  const scale = side/Math.max(bitmap.width,bitmap.height);
  const w = Math.max(1, Math.round(bitmap.width*scale));
  const h = Math.max(1, Math.round(bitmap.height*scale));
  const ctx = createCanvas(w,h).getContext('2d');
  try {
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap,0,0,w,h);
  } finally { bitmap.close(); }
  const pixels = ctx.getImageData(0,0,w,h).data;
  const rgb = new Float32Array(w*h*3);
  for (let i = 0; i < w*h; i++) {
    rgb[3*i] = pixels[4*i];
    rgb[3*i+1] = pixels[4*i+1];
    rgb[3*i+2] = pixels[4*i+2];
  }
  // This export handles RGB normalization and padding inside the encoder.
  const embedding = await infer('mobilesam.encoder.onnx',rgb,[h,w,3]);
  return { embedding, width:w, height:h };
}

export async function segment({ source, features, points }) {
  const { embedding,width,height } = features ?? await encode(source);
  const { coords, labels } = promptInputs(points,width,height);
  const mask = await withSession('mobilesam.decoder.onnx', async (session,ort) => {
    const tensor = (data, dims) => new ort.Tensor('float32',data,dims);
    const results = await session.run({
      image_embeddings: tensor(embedding,[1,256,64,64]),
      point_coords: tensor(coords,[1,labels.length,2]),
      point_labels: tensor(labels,[1,labels.length]),
      mask_input: tensor(new Float32Array(256*256),[1,1,256,256]),
      has_mask_input: tensor(new Float32Array(1),[1]),
      orig_im_size: tensor(new Float32Array([height,width]),[2])
    }, ['masks']);
    return results.masks.data;
  });
  if (mask.length !== width*height) throw new Error('Dimensões de máscara inválidas.');
  const canvas = createCanvas(width,height);
  const ctx = canvas.getContext('2d');
  const rgba = ctx.createImageData(width,height);
  let area = 0;
  for (let i=0; i<mask.length; i++) {
    if (mask[i] > 0) {
      rgba.data[i*4+3] = 255;
      area++;
    }
  }
  if (!area) throw new Error('Seleção vazia. Tente outro ponto.');
  ctx.putImageData(rgba,0,0);
  return {
    mask: await canvasToBlob(canvas,'image/png'),
    features: features ? null : { embedding,width,height }
  };
}
