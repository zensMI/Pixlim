import { checkedPixelCount } from './raster-limits.js';
import { createCanvas2D } from '../pipeline/image-data.js';

export async function decodePSD(bytes) {
  if (bytes.length < 26 || String.fromCharCode(...bytes.subarray(0,4)) !== '8BPS') throw new Error('Cabeçalho PSD inválido.');
  const header = new DataView(bytes.buffer,bytes.byteOffset,bytes.length);
  const width = header.getUint32(18), height = header.getUint32(14);
  checkedPixelCount(width,height);
  if (header.getUint16(22) !== 8) throw new Error('Use PSD com 8 bits por canal.');
  const { readPsd, initializeCanvas } = await import('../../public/codecs/psd/read.js');
  initializeCanvas((w,h) => createCanvas2D(w,h).canvas, (w,h) => {
    checkedPixelCount(w,h);
    return new ImageData(w,h);
  });
  const psd = readPsd(bytes,{ useImageData:true, skipThumbnail:true, totalMemoryLimit: 512*1024*1024 });
  const modes = new Set(['normal','pass through','multiply','screen','overlay','darken','lighten','difference','exclusion','hue','saturation','color','luminosity','color burn','color dodge','hard light','soft light']);
  function needsComposite(layer) {
    return !layer.hidden && (layer.mask || layer.effects || layer.adjustment || layer.clipping || layer.vectorMask ||
      !modes.has(layer.blendMode ?? 'normal') || layer.children?.some(needsComposite));
  }
  // Photoshop stores an already rendered composite for features not expressible in Canvas.
  if (!psd.children?.length || psd.children.some(needsComposite)) {
    if (psd.imageData) return psd.imageData;
    throw new Error('Salve o PSD com compatibilidade maximizada para ler a composição.');
  }
  function flatten(layers) {
    const { canvas,ctx } = createCanvas2D(width,height);
    for (const layer of layers) {
      if (layer.hidden || layer.opacity === 0) continue;
      let tile;
      if (layer.children) tile = flatten(layer.children);
      else if (layer.imageData) {
        const pixels = layer.imageData;
        const pair = createCanvas2D(pixels.width,pixels.height);
        pair.ctx.putImageData(pixels,0,0);
        tile = pair.canvas;
      } else continue;
      ctx.save();
      ctx.globalAlpha = layer.opacity ?? 1;
      if (!['normal','pass through'].includes(layer.blendMode)) ctx.globalCompositeOperation = layer.blendMode.replaceAll(' ','-');
      ctx.drawImage(tile,layer.children ? 0 : layer.left || 0,layer.children ? 0 : layer.top || 0);
      ctx.restore();
      tile.width = tile.height = 1;
    }
    return canvas;
  }
  return flatten(psd.children).getContext('2d').getImageData(0,0,width,height);
}
