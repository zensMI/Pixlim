import { runDecodeJob } from '../core/worker-client.js';
import { layoutPlan, toPixels } from '../pipeline/layout.js';
import { resize, splitImage, stitchImages } from '../pipeline/geometry.js';
import { canvasToBlob, createCanvas, renderImage } from '../core/compressor.js';
import { createZipBlob } from '../core/zip.js';
import { downloadBlob } from '../utils/download.js';

const size = key => document.getElementById('size-' + key);
const asset = key => document.getElementById('assets-' + key);
const scalar = {
  percent: ['Porcentagem (1 a 400)', 50, 1, 400, .1],
  longEdge: ['Maior lado (px)', 2048, 1, 16384, 1],
  shortEdge: ['Menor lado (px)', 1080, 1, 16384, 1],
  megapixels: ['Megapixels', 12, .001, 64, .001]
};

export function bindLayout(selected, items, change) {
  const panel = document.getElementById('panel-dimension');
  let axis = 'width', unit = 'px';
  function read() {
    const kind = size('kind').value;
    if (!kind) return null;
    const spec = { kind, axis };
    for (const input of size('advanced').querySelectorAll('input, select')) {
      const key = input.id.slice(5);
      if (input.type === 'number') {
        const v = input.valueAsNumber;
        const value = Number.isFinite(v) ? v : Number(input.defaultValue);
        const bounded = Math.max(input.min ? +input.min : -Infinity, Math.min(input.max ? +input.max : Infinity, value));
        spec[key] = input.step === 'any' || +input.step > 0 && +input.step < 1 ? bounded : Math.round(bounded);
      } else if (input.type === 'file') spec[key] = input.files[0];
      else if (input.type === 'checkbox') spec[key] = input.checked;
      else spec[key] = input.value;
    }
    spec.dpi = Number(spec.dpi);
    if (spec.background !== 'texture') delete spec.texture;
    return spec;
  }
  function update() {
    const item = selected();
    const kind = size('kind').value;
    size('advanced').hidden = !kind;
    size('basic').hidden = !!kind;
    size('box').hidden = kind !== 'box';
    size('mode').disabled = size('lock').checked;
    size('value-field').hidden = !scalar[kind];
    size('texture').hidden = size('background').value !== 'texture';
    if (!kind || !item?.width || !item?.height) return;
    const spec = read();
    if (spec.lock && kind === 'box') {
      const other = axis === 'width' ? 'height' : 'width';
      const ratio = unit === 'percent' ? 1 : item[other] / item[axis];
      size(other).value = +(spec[axis]*ratio).toFixed(4);
    }
    try {
      const { width, height } = layoutPlan(item,spec);
      const cm = n => (n * 2.54 / spec.dpi).toFixed(2);
      size('status').textContent = 'Estimativa sem recortes adicionais · ' + width + ' × ' + height + ' px · ' +
        cm(width) + ' × ' + cm(height) + ' cm a ' + spec.dpi + ' DPI';
    } catch (e) { size('status').textContent = e.message; }
  }
  panel.addEventListener('input', e => {
    if (!e.target.id.startsWith('size-')) return;
    const key = e.target.id.slice(5);
    if (key === 'kind' && scalar[e.target.value]) {
      const [label,value,min,max,step] = scalar[e.target.value];
      size('label').textContent = label;
      Object.assign(size('value'), { min, max, step, value });
    }
    if (key === 'width' || key === 'height') axis = key;
    if (key === 'unit') {
      const item = selected(), dpi = +size('dpi').value;
      const next = e.target.value;
      for (const k of ['width','height']) {
        const original = item?.[k] || 1;
        const px = toPixels(+size(k).value, unit, dpi, original);
        const scale = { px: 1, percent: 100/original, cm: 2.54/dpi, mm: 25.4/dpi, in: 1/dpi };
        size(k).value = +(px*scale[next]).toFixed(5);
      }
      unit = next;
    }
    update();
    change();
  });

  const relevant = {
    responsive: ['widths'], mobile: ['base'], slices: ['slice'],
    grid: ['cols','rows'], horizontal: ['gap'], vertical: ['gap']
  };
  asset('kind').onchange = () => {
    for (const k of Object.values(relevant).flat()) asset(k).parentElement.hidden = !relevant[asset('kind').value].includes(k);
  };
  asset('kind').onchange();
  asset('export').onclick = async () => {
    const btn = asset('export');
    btn.disabled = true;
    asset('status').textContent = 'Preparando arquivos…';
    try {
      const kind = asset('kind').value;
      const input = {};
      for (const k of relevant[kind]) {
        if (!asset(k).reportValidity() || !asset(k).value.trim()) throw new Error('Confira os parâmetros da exportação.');
        input[k] = k === 'widths' ? asset(k).value : Number(asset(k).value);
      }
      const list = ['horizontal','vertical'].includes(kind) ? items() : [selected()];
      if (input.gap != null && list.length < 2) throw new Error('Importe pelo menos duas imagens para costurar.');
      const files = list.map(item => {
        if (!item?.outputBlob || item.status !== 'done') throw new Error('Conclua o processamento das imagens primeiro.');
        return item.outputBlob;
      });
      const { blob, name } = await createAssets(files, kind, input, size('interpolation').value);
      downloadBlob(blob, name);
      asset('status').textContent = name + ' gerado.';
    } catch (error) { asset('status').textContent = error.message; }
    finally { btn.disabled = false; }
  };
  function load(spec) {
    size('kind').value = spec?.kind ?? '';
    size('texture').value = '';
    if (spec) {
      axis = spec.axis;
      unit = spec.unit;
      if (scalar[spec.kind]) {
        const [label,,min,max,step] = scalar[spec.kind];
        size('label').textContent = label;
        Object.assign(size('value'), { min,max,step });
      }
      for (const [key, value] of Object.entries(spec)) {
        if (key === 'axis') continue;
        const input = size(key);
        if (input.type === 'checkbox') input.checked = value;
        else input.value = value;
      }
    }
    update();
  }
  return { read, update, load };
}

function checkSize(w,h) {
  if (w*h > 64e6 || Math.max(w,h) > 16384) throw new Error('Saída acima de 64 MP ou 16384 px por lado.');
}

async function png(img) {
  const canvas = createCanvas(img.width,img.height);
  canvas.getContext('2d').putImageData(img,0,0);
  return canvasToBlob(canvas,'image/png');
}

async function createAssets(files, kind, input, interpolation) {
  const images = [];
  let total = 0;
  for (const file of files) {
    const { bitmap } = await runDecodeJob(file);
    try {
      const { width, height } = bitmap;
      total += width * height;
      if (total > 64e6) throw new Error('O conjunto excede 64 MP. Reduza as imagens antes de costurar.');
      const canvas = renderImage(bitmap,width,height);
      images.push(canvas.getContext('2d').getImageData(0,0,width,height));
    } finally { bitmap.close(); }
  }
  if (input.gap != null) {
    const horizontal = kind === 'horizontal';
    const span = images.reduce((n,img) => n + (horizontal ? img.width : img.height), input.gap * (images.length-1));
    checkSize(span, Math.max(...images.map(img => horizontal ? img.height : img.width)));
    return { blob: await png(stitchImages(images,{ direction: kind, gap: input.gap })), name: 'costura.png' };
  }
  const img = images[0], entries = [];
  if (kind === 'grid' || kind === 'slices') {
    if (input.cols > img.width || input.rows > img.height) throw new Error('Grade maior que a imagem.');
    const tiles = splitImage(img, { cols: input.cols, rows: input.rows, sliceHeight: input.slice });
    for (const [index,tile] of tiles.entries()) {
      entries.push({ name: 'parte-' + String(index+1).padStart(5,'0') + '.png', data: await png(tile) });
    }
  } else {
    const mobile = kind === 'mobile';
    const widths = mobile ? [1,2,3].map(n => n*input.base) : [...new Set(input.widths.trim().split(/[,\s]+/).map(Number))];
    if (widths.length > 20 || widths.some(n => !Number.isInteger(n) || n < 1 || n > 16384)) throw new Error('Use até 20 larguras de 1 a 16384 px.');
    for (const [i,width] of widths.entries()) {
      checkSize(width,Math.round(img.height*width/img.width));
      const suffix = mobile ? '@' + (i+1) + 'x' : '-' + width + 'w';
      entries.push({ name: 'imagem' + suffix + '.png', data: await png(resize(img,{ width, interpolation })) });
    }
  }
  return { blob: await createZipBlob(entries), name: kind + '.zip' };
}
