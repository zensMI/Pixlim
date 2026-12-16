import { checkedPixelCount } from '../codecs/raster-limits.js';
import { canvasToBlob, createCanvas } from '../core/compressor.js';

export async function rasterizeSvg(file, { dpi, scale }) {
  const source = await file.text();
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw new Error('Use SVG sem declarações externas.');
  const doc = new DOMParser().parseFromString(source,'image/svg+xml');
  const root = doc.documentElement;
  if (root.namespaceURI !== 'http://www.w3.org/2000/svg' || root.localName !== 'svg' || doc.querySelector('parsererror,script,foreignObject')) {
    throw new Error('Use um SVG válido sem scripts nem conteúdo HTML.');
  }
  const view = root.viewBox.baseVal;
  function length(name, fallback) {
    const value = root.getAttribute(name);
    if (!value || value.includes('%')) return fallback;
    return root[name].baseVal.value || fallback;
  }
  const w = length('width', view.width || 300);
  const h = length('height', view.height || 150);
  const width = Math.max(1,Math.round(w * dpi/96 * scale/100));
  const height = Math.max(1,Math.round(h * dpi/96 * scale/100));
  checkedPixelCount(width,height);
  if (!view.width || !view.height) root.setAttribute('viewBox','0 0 ' + w + ' ' + h);
  root.setAttribute('width',width);
  root.setAttribute('height',height);
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(root)], { type:'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = createCanvas(width,height);
    canvas.getContext('2d').drawImage(img,0,0,width,height);
    const blob = await canvasToBlob(canvas,'image/png');
    return { width,height,originalPreview:new File([blob],'svg.png',{type:'image/png'}) };
  } finally { URL.revokeObjectURL(url); }
}
