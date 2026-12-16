import { withModel } from './onnx.js';
import { createImageData, sampleBilinear } from '../pipeline/image-data.js';

// Include context for the convolution stack, then keep only the central tile.
// The network outputs 4× RGB. For 2×, average each 2×2 output block.
export async function superResolve(image, factor) {
  const { width, height, data } = image;
  if (![2,4].includes(factor) || Math.max(width, height) * factor > 4096) {
    throw new Error('Real-ESRGAN exige uma saída de até 4096 px por lado. Reduza a imagem ou o fator.');
  }
  const output = createImageData(width * factor, height * factor);
  const tile = 128, padding = 36, step = 4 / factor;
  return withModel('realesr-general-x4v3.onnx', async run => {
    for (let y = 0; y < height; y += tile) {
      for (let x = 0; x < width; x += tile) {
        const left = Math.max(0, x-padding), top = Math.max(0, y-padding);
        const w = Math.min(width, x+tile+padding)-left, h = Math.min(height, y+tile+padding)-top;
        const area = w*h;
        const input = new Float32Array(3*area);
        for (let j = 0; j < h; j++) {
          for (let i = 0; i < w; i++) {
            const src = ((top+j)*width+left+i)*4;
            for (let c = 0; c < 3; c++) input[c*area+j*w+i] = data[src+c]/255;
          }
        }
        const rgb = await run(input, [1,3,h,w]);
        if (rgb.length !== 48*area) throw new Error('Dimensões inesperadas do modelo.');
        for (let j = y*factor; j < Math.min(height,y+tile)*factor; j++) {
          for (let i = x*factor; i < Math.min(width,x+tile)*factor; i++) {
            const src = (j*step-top*4)*w*4 + i*step-left*4;
            const dest = (j*output.width+i)*4;
            for (let c = 0; c < 3; c++) {
              const k = src + c*16*area;
              const pixel = step === 1 ? rgb[k] : (rgb[k]+rgb[k+1]+rgb[k+4*w]+rgb[k+4*w+1])/4;
              output.data[dest+c] = pixel*255;
            }
            output.data[dest+3] = sampleBilinear(image,(i+.5)/factor-.5,(j+.5)/factor-.5)[3];
          }
        }
      }
    }
    return output;
  });
}
