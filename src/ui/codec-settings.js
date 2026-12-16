import { runDecodeJob } from '../core/worker-client.js';
import { renderImage } from '../core/compressor.js';
import { downloadBlob } from '../utils/download.js';

const field = key => document.getElementById('codec-' + key);
const number = key => {
  const input = field(key);
  return Math.round(Math.min(+input.max,Math.max(+input.min,input.valueAsNumber || 0)));
};

export function showCodecSettings(format) {
  for (const group of document.querySelectorAll('[data-codecs]')) {
    group.hidden = !group.dataset.codecs.split(' ').includes(format);
  }
}

export function codecSettings(format) {
  switch (format) {
    case 'mozjpeg': return { progressive: field('progressive').checked, chroma: field('chroma').value };
    case 'gif':
    case 'png8': return { maxColors: number('colors'), dither: field('dither').checked, ditherStrength: number('strength') / 100 };
    case 'dds': return { compression: field('dds').value };
    case 'tiff': return { compression: field('tiff').value };
    case 'bmp':
    case 'tga': return { bpp: Number(field('bits').value) };
    case 'cur': return { hotspotX: number('x'), hotspotY: number('y') };
    case 'svg': return { mode: field('trace').value, threshold: number('threshold'), maxColors: number('trace-colors') };
    case 'pdf': return { pageSize: field('page').value, margin: number('margin') };
    default: return {};
  }
}

export function bindCodecSettings(items, change) {
  field('settings').oninput = change;
  field('pdf-batch').onclick = async () => {
    const button = field('pdf-batch');
    const status = field('pdf-status');
    button.disabled = true;
    try {
      const { buildPDF } = await import('../codecs/pdf.js');
      const files = items().map(item => {
        if (item.status !== 'done' || item.outputFormat !== 'application/pdf') throw new Error('Comprima o lote em PDF antes de juntar as páginas.');
        return item.outputPreview;
      });
      const pages = files.map((file,i) => async () => {
        status.textContent = 'Página ' + (i+1) + ' de ' + files.length;
        const { bitmap,width,height } = await runDecodeJob(file);
        try {
          const canvas = renderImage(bitmap,width,height);
          return canvas.getContext('2d').getImageData(0,0,width,height);
        } finally { bitmap.close(); }
      });
      const bytes = await buildPDF(pages,codecSettings('pdf'));
      downloadBlob(new Blob([bytes],{type:'application/pdf'}),'pixlim-lote.pdf');
      status.textContent = files.length + ' páginas exportadas.';
    } catch (error) { status.textContent = error.message; }
    finally { button.disabled = false; }
  };
}
