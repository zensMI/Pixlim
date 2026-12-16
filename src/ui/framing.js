import { focusBox, frontalFaces } from '../ai/framing.js';
import { cubeFace, cubeFaces, detectDocument, frameImage, quadSize, validQuad } from '../pipeline/framing.js';
import { createZipBlob } from '../core/zip.js';
import { downloadBlob } from '../utils/download.js';
import { bindModel } from './models.js';
import { rotate90 } from '../pipeline/geometry.js';
import { runDecodeJob, runOrientationJob } from '../core/worker-client.js';
import { canvasToBlob, renderImage } from '../core/compressor.js';

const el = key => document.getElementById('frame-' + key);
const full = () => ({ x: 0, y: 0, width: 1, height: 1 });
const corners = ({ x, y, width, height }) => [[x,y],[x+width,y],[x+width,y+height],[x,y+height]];
const initial = () => ({
  orientation: 0, focus: '', privacy: false, box: full(), points: null, turn: 0, ratio: '', shape: 'rect', trim: '', tolerance: 12,
  horizontal: false, vertical: false, invert: false, autoCrop: true, angle: 0, k1: 0, skewX: 0, skewY: 0
});
const clamp = n => Math.min(1, Math.max(0, n));
const key = 'pixlim.framing.v1';

export function bindFraming(items, change) {
  const panel = el('panel'), canvas = el('source'), result = el('result');
  const histories = new WeakMap();
  const fields = ['focus','privacy','ratio','shape','trim','tolerance','horizontal','vertical','invert','autoCrop','angle','k1','skewX','skewY'];
  const axes = Object.keys(full());
  let active, image, w, h, drag, revision = 0, pending, presets = new Map();
  let config = initial();
  let original, applied, sourceWidth, sourceHeight;
  const orientation = id => document.getElementById('orientation-' + id);
  const orientationField = id => id === 'panel' ? panel : orientation(id);
  bindModel(orientationField, change, 'panel', 'scope', 'orientation-small.onnx', 'Orientação', orientation('run'));
  const status = text => { el('status').textContent = text; };
  function history(item) {
    if (!histories.has(item)) histories.set(item, { past: [], current: initial(), future: [] });
    return histories.get(item);
  }
  function read(item) {
    const c = history(item).current;
    if (JSON.stringify(c) === JSON.stringify(initial())) return [];
    return [{ ...c, op: 'frameImage', box: c.points ? null : c.box }];
  }
  function record(item, next) {
    const log = history(item);
    if (JSON.stringify(next) === JSON.stringify(log.current)) return;
    log.past.push(log.current);
    log.current = structuredClone(next);
    log.future.length = 0;
  }
  function sync() {
    if (!active) return;
    const log = history(active);
    config = { ...initial(), ...structuredClone(log.current) };
    if (original && applied !== config.orientation) {
      applied = config.orientation;
      image = applied ? rotate90(original, applied) : original;
      [w,h] = applied % 2 ? [sourceHeight,sourceWidth] : [sourceWidth,sourceHeight];
      canvas.width = image.width;
      canvas.height = image.height;
    }
    if (config.focus && image) refocus();
    for (const k of fields) {
      const input = el(k);
      if (input.type === 'checkbox') input.checked = config[k];
      else input.value = config[k];
    }
    el('mode').value = config.points ? 'perspective' : 'crop';
    el('undo').disabled = !log.past.length;
    el('redo').disabled = !log.future.length;
    for (const k of ['ratio','shape','focus','invert', ...axes]) el(k).disabled = !!config.points;
    draw();
  }
  function commit() {
    if (!active) return;
    record(active, config);
    sync();
    change();
  }
  for (const [from, to] of [['past','future'],['future','past']]) {
    el(from === 'past' ? 'undo' : 'redo').onclick = () => {
      const log = history(active);
      if (!log[from].length) return;
      log[to].push(log.current);
      log.current = log[from].pop();
      sync();
      change();
    };
  }

  const unit = k => el('percent').checked ? 100 : k === 'x' || k === 'width' ? w : h;
  function paint() {
    if (!panel.open || !image) return;
    const { width: W, height: H } = canvas;
    const ctx = canvas.getContext('2d');
    ctx.putImageData(image, 0, 0);
    const box = config.box;
    const points = config.points || corners(box);
    const handle = Math.max(1.5, W * 6 / Math.max(1, canvas.clientWidth));
    ctx.lineWidth = handle / 4;
    ctx.strokeStyle = '#21efff';
    ctx.fillStyle = '#02112488';
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    ctx.moveTo(points[0][0] * W, points[0][1] * H);
    for (const [x,y] of points) ctx.lineTo(x * W, y * H);
    ctx.closePath();
    ctx.fill('evenodd');
    ctx.stroke();
    ctx.fillStyle = '#ffac42';
    for (const [x,y] of points) ctx.fillRect(x*W-handle, y*H-handle, 2*handle, 2*handle);
    if (!config.points) {
      const guide = el('guide').value;
      const x = box.x*W, y = box.y*H, a = box.width*W, b = box.height*H;
      ctx.strokeStyle = '#fff';
      ctx.beginPath();
      for (const t of ({ thirds: [1/3,2/3], gold: [.382,.618], grid: [.25,.5,.75], center: [.5] }[guide] || [])) {
        ctx.moveTo(x+t*a,y); ctx.lineTo(x+t*a,y+b);
        ctx.moveTo(x,y+t*b); ctx.lineTo(x+a,y+t*b);
      }
      if (guide === 'portrait') {
        ctx.ellipse(x+a*.5,y+b*.38,a*.28,b*.29,0,0,2*Math.PI);
        ctx.moveTo(x,y+b);
        ctx.bezierCurveTo(x,y+b*.66,x+a,y+b*.66,x+a,y+b);
      }
      ctx.stroke();
    }
    try {
      const faces = config.privacy || config.focus === 'face' ? frontalFaces(image) : [];
      const notes = [];
      if (config.orientation) notes.push('Correção automática · ' + config.orientation*90 + '° no sentido horário.');
      if (config.focus === 'face' || config.privacy) {
        notes.push('Rostos frontais detectados na prévia · ' + faces.length + '.');
        if (config.focus === 'face' && !faces.length) notes.push('Recorte pelo assunto principal.');
        if (config.focus === 'face' && focusBox(image,w,h,config.ratio,'face').overflow)
          notes.push('A proporção pode cortar rostos. Ajuste o recorte.');
        if (config.privacy) {
          notes.push('A detecção pode falhar. Confira cada saída antes de compartilhar.');
          if (items().length > 1) notes.push('Aplique ao lote e clique em Comprimir Lote para atualizar os arquivos.');
        }
      }
      el('detections').textContent = notes.join(' ');
      const out = frameImage(image, { ...config, faces });
      result.width = out.width;
      result.height = out.height;
      result.getContext('2d').putImageData(out, 0, 0);
      const size = config.points ? quadSize(config.points, w, h) : {
        width: config.invert ? w : Math.max(1, Math.round(w*box.width)),
        height: config.invert ? h : Math.max(1, Math.round(h*box.height))
      };
      if (config.turn % 2) [size.width, size.height] = [size.height, size.width];
      const estimate = config.angle || config.trim || config.skewX || config.skewY;
      const scale = Math.max(w/W,h/H);
      const dims = estimate ? '≈ ' + Math.round(out.width*scale) + ' × ' + Math.round(out.height*scale) : size.width + ' × ' + size.height;
      status(dims + ' px antes do redimensionamento');
    } catch (error) { status(error.message); }
  }
  function draw() {
    if (!panel.open || !image) return;
    const box = config.box;
    for (const k of axes) {
      const input = el(k);
      input.step = el('percent').checked ? 'any' : 1;
      input.min = ['x','y'].includes(k) ? 0 : el('percent').checked ? .001 : 1;
      input.max = unit(k);
      input.value = +((box[k] * unit(k)).toFixed(el('percent').checked ? 4 : 0));
    }
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(paint);
  }

  async function update(item) {
    if (item === active && image && panel.open && sourceWidth === item.width && sourceHeight === item.height) return;
    active = item;
    const token = ++revision;
    drag = image = original = applied = null;
    canvas.width = result.width = 0;
    if (!panel.open || !item?.originalUrl) return;
    const img = new Image();
    img.src = item.originalUrl;
    try {
      await img.decode();
      if (revision !== token) return;
      w = item.width || img.naturalWidth;
      h = item.height || img.naturalHeight;
      const scale = Math.min(1, 600 / Math.max(w,h));
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      sourceWidth = w;
      sourceHeight = h;
      original = ctx.getImageData(0, 0, canvas.width, canvas.height);
      sync();
    } catch { if (revision === token) status('Imagem indisponível para recorte.'); }
  }
  panel.ontoggle = () => update(active);
  let detection;
  orientation('run').onclick = async () => {
    if (detection) { detection.abort(); return; }
    if (!active) return;
    const list = orientation('scope').value === 'all' ? [...items()] : [active];
    const output = orientation('result');
    detection = new AbortController();
    const { signal } = detection;
    orientation('run').textContent = 'Cancelar detecção';
    const corrections = new Map();
    let rotated = 0, uncertain = 0, failed = 0, confidence;
    try {
      for (const [index,item] of list.entries()) {
        if (signal.aborted || !items().includes(item)) break;
        output.textContent = 'Analisando ' + (index+1) + ' de ' + list.length;
        try {
          const result = await runOrientationJob(item.svgImport ? item.originalPreview : item.file, signal);
          if (signal.aborted || !items().includes(item)) break;
          confidence = Math.round(result.confidence * 100);
          if (!result.accepted) { uncertain++; continue; }
          if (result.turns) rotated++;
          corrections.set(item, result.turns);
        } catch {
          if (!signal.aborted) failed++;
        }
      }
      if (signal.aborted || !list.every(item => items().includes(item))) {
        output.textContent = 'Detecção cancelada. Nenhuma correção aplicada.';
        return;
      }
      for (const [item,turns] of corrections) {
        record(item, { ...history(item).current, orientation: turns });
      }
      if (corrections.has(active)) sync();
      output.textContent =
        'Giros automáticos · ' + rotated + ' · Incertas · ' + uncertain + ' · Falhas · ' + failed +
        (list.length === 1 && confidence !== undefined ? ' · Confiança de ' + confidence + '%' : '');
      if (corrections.size) change();
    } finally {
      detection = null;
      orientation('run').textContent = 'Detectar e corrigir';
    }
  };
  function ratio() {
    if (!config.ratio) return 0;
    const [a,b] = config.ratio.split(':').map(Number);
    return a*h/(b*w);
  }
  function refocus() {
    if (!config.ratio) config.ratio = '1:1';
    config.box = focusBox(image, w, h, config.ratio, config.focus).box;
  }
  function fit() {
    const r = ratio();
    const width = r ? Math.min(1,r) : 1, height = r ? Math.min(1,1/r) : 1;
    config.box = { x: (1-width)/2, y: (1-height)/2, width, height };
  }
  el('mode').onchange = () => {
    config.focus = '';
    config.points = el('mode').value === 'perspective' ? corners(config.box) : null;
    commit();
  };
  el('passport').onclick = () => {
    config.points = null;
    config.focus = '';
    config.ratio = '3:4';
    el('guide').value = 'portrait';
    fit();
    commit();
  };
  el('guide').onchange = el('percent').onchange = draw;
  el('detect').onclick = () => {
    if (!image) return;
    try { config.points = detectDocument(image); config.focus = ''; commit(); }
    catch (error) { status(error.message); }
  };
  for (const k of fields) el(k).onchange = () => {
    const input = el(k);
    if (!input.reportValidity()) return;
    config[k] = input.type === 'checkbox' ? input.checked : input.type === 'number' ? input.valueAsNumber || 0 : input.value;
    if (k === 'ratio' && !config.ratio) config.focus = '';
    if (k === 'focus' && config.focus) config.invert = false;
    if (k === 'ratio' || k === 'focus') {
      if (config.focus && image) refocus();
      else if (k === 'ratio') fit();
    }
    commit();
  };
  for (const k of axes) el(k).onchange = () => {
    config.focus = '';
    const b = config.box, r = ratio();
    const v = clamp(Number(el(k).value) / unit(k));
    if (k === 'x' || k === 'y') {
      b[k] = Math.min(1 - 1 / (k === 'x' ? w : h), v);
      b.width = Math.min(b.width, 1-b.x);
      b.height = Math.min(b.height, 1-b.y);
      if (r) {
        b.width = Math.min(b.width,b.height*r);
        b.height = b.width/r;
      }
    }
    if (k === 'width' || k === 'height') {
      b[k] = Math.max(k === 'width' ? 1/w : 1/h, v);
      if (r) {
        b.width = Math.min(1, r, k === 'width' ? b.width : b.height*r);
        b.height = b.width/r;
      }
      b.x = Math.min(b.x,1-b.width);
      b.y = Math.min(b.y,1-b.height);
    }
    commit();
  };
  el('left').onclick = () => { config.turn = (config.turn+3)%4; commit(); };
  el('right').onclick = () => { config.turn = (config.turn+1)%4; commit(); };
  el('reset').onclick = () => { config = initial(); commit(); };
  el('batch').onclick = () => {
    for (const item of items()) record(item, { ...config, orientation: history(item).current.orientation || 0 });
    change();
    status('Enquadramento copiado para ' + items().length + ' imagens.');
  };

  function coords(e) {
    const rect = canvas.getBoundingClientRect();
    function snap(value, length) {
      if (el('snap').checked && value < 7) return 0;
      if (el('snap').checked && value > length-7) return 1;
      return clamp(value/length);
    }
    return [snap(e.clientX-rect.left,rect.width), snap(e.clientY-rect.top,rect.height)];
  }
  canvas.onpointerdown = e => {
    if (!image || e.button || !e.isPrimary) return;
    const [x,y] = coords(e);
    const b = config.box, pts = config.points || corners(b);
    const index = pts.findIndex(([a,c]) => Math.hypot((a-x)*canvas.clientWidth,(c-y)*canvas.clientHeight) < 15);
    if (config.points && index < 0) return;
    const moving = index < 0 && (b.width < 1 || b.height < 1) && x>b.x && x<b.x+b.width && y>b.y && y<b.y+b.height;
    const [ax,ay] = index < 0 ? [x,y] : pts[(index+2)%4];
    canvas.setPointerCapture(e.pointerId);
    drag = { x,y,ax,ay,index,moving,box:{...b} };
  };
  canvas.onpointermove = e => {
    if (!drag || !e.isPrimary) return;
    const [x,y] = coords(e);
    config.focus = '';
    const { ax,ay,index,moving,box } = drag;
    if (config.points) {
      const next = config.points.slice();
      next[index] = [x,y];
      if (validQuad(next)) config.points = next;
    } else if (moving) {
      const place = (offset, span, length) => {
        const margin = el('snap').checked ? 7/length : 0;
        if (offset <= margin) return 0;
        if (offset+span >= 1-margin) return 1-span;
        return offset;
      };
      config.box.x = place(box.x+x-drag.x,box.width,canvas.clientWidth);
      config.box.y = place(box.y+y-drag.y,box.height,canvas.clientHeight);
    } else {
      let width = Math.abs(x-ax), height = Math.abs(y-ay);
      const r = ratio();
      if (r) { width = Math.min(width,height*r); height = width/r; }
      if (width*w < 1 || height*h < 1) return;
      config.box = { x: x<ax ? ax-width : ax, y: y<ay ? ay-height : ay, width, height };
    }
    draw();
  };
  canvas.onlostpointercapture = () => {
    if (!drag) return;
    drag = null;
    commit();
  };
  try { presets = new Map(JSON.parse(localStorage.getItem(key) || '[]')); }
  catch { status('Não foi possível ler os recortes salvos.'); }
  function refresh(save) {
    el('saved').replaceChildren(...Array.from(presets.keys(), name => new Option(name,name)));
    el('load').disabled = el('delete').disabled = !presets.size;
    if (save) {
      try { localStorage.setItem(key, JSON.stringify([...presets])); status('Recortes salvos neste navegador.'); }
      catch { status('Recortes disponíveis somente nesta sessão.'); }
    }
  }
  refresh(false);
  el('save').onclick = () => {
    const name = el('name').value.trim();
    if (!name) return status('Dê um nome ao recorte.');
    presets.set(name, structuredClone({ ...config, orientation: 0 }));
    refresh(true);
    el('saved').value = name;
  };
  el('load').onclick = () => { config = { ...structuredClone(presets.get(el('saved').value)), orientation: config.orientation }; commit(); };
  el('delete').onclick = () => { presets.delete(el('saved').value); refresh(true); };
  el('cube').onclick = async () => {
    if (!active) return;
    const file = active.file;
    el('cube').disabled = true;
    let bitmap;
    try {
      ({ bitmap } = await runDecodeJob(file));
      const source = renderImage(bitmap,bitmap.width,bitmap.height);
      const pixels = source.getContext('2d').getImageData(0,0,source.width,source.height);
      const size = Math.max(1, Math.round(source.width/4));
      source.width = source.height = size;
      const files = [];
      for (const face of Object.keys(cubeFaces)) {
        status('Gerando face ' + face);
        source.getContext('2d').putImageData(cubeFace(pixels,face,size),0,0);
        files.push({ name: face+'.png', data: await canvasToBlob(source,'image/png') });
      }
      downloadBlob(await createZipBlob(files), file.name.replace(/\.[^.]+$/, '')+'-cubemap.zip');
      status('Seis faces de ' + size + ' × ' + size + ' px.');
    } catch (error) { status(error.message); }
    finally { bitmap?.close(); el('cube').disabled = false; }
  };
  return { read, update };
}
