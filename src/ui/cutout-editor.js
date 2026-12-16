import { bindModel } from './models.js';
import { runCompressionFile, runDepthJob, runSegmentJob } from '../core/worker-client.js';
import { uniformBorder } from '../pipeline/cutout.js';
import { createZipBlob } from '../core/zip.js';
import { getBuiltInPreset } from '../presets/platforms.js';
import { downloadBlob } from '../utils/download.js';
import { VIDEO_INPUT_TYPES } from '../core/decoder.js';

const field = (id) => document.getElementById('cutout-' + id);
const keys = 'portrait focus radius removal key tolerance ramp mask invert expand feather outline strokeColor alpha clean center margin shadow background from to photo blend opacity'.split(' ');

function value(key) {
  const input = field(key);
  if (input.type === 'file') return input.files[0];
  if (input.type === 'checkbox') return input.checked;
  if (input.type === 'number') return Math.round(Math.max(+input.min, Math.min(+input.max, Number(input.value))));
  return input.value;
}

export function bindCutoutEditor({ getItems, getOptions, onChange }) {
  const panel = field('panel');
  const status = field('status');
  const canvas = field('canvas');
  const ctx = canvas.getContext('2d');
  const suggest = field('suggest');
  const defaults = new Map([...keys, 'view', 'tool', 'size'].map((key) => [key, value(key)]));
  let active, preview, operation, timer, pending, pack;
  const paths = new WeakMap();
  const sam = key => document.getElementById('sam-' + key);
  const segmentTool = () => value('tool').startsWith('sam-');
  const prompts = item => strokes(item).filter(step => step.tool === 'sam').map(step => step.point);
  let selectionJob, features, featureKey, guide;
  function releaseGuide() {
    features = featureKey = null;
    guide?.close();
    guide = null;
  }
  function cancelSelection() {
    selectionJob?.abort();
    selectionJob = null;
    sam('cancel').hidden = true;
  }
  const inputFile = item => item.svgImport ? item.originalPreview : item.file;
  const strokes = (item) => paths.get(item) || [];

  function settings() {
    const config = Object.fromEntries(keys.map((key) => [key, value(key)]));
    return (item) => {
      const history = strokes(item);
      const latest = history.findLast(step => step.tool === 'sam');
      const steps = latest ? history.filter(step => step.tool !== 'sam' || step === latest) : history;
      if (!steps.length && !['portrait', 'removal', 'mask', 'invert', 'expand', 'feather', 'outline', 'alpha', 'clean', 'center', 'shadow', 'background'].some((key) => config[key])) return null;
      return { ...config, strokes: steps };
    };
  }

  function options(item, config) {
    const { rotation, steps, maxW, maxH } = getOptions(item);
    return {
      originalType: item.mimeType, requestedFormat: 'image/png', quality: 1,
      maxW, maxH, rotation, steps, cutout: config
    };
  }

  function paint() {
    if (!preview) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const selecting = segmentTool() && value('view') === 'edit';
    if (selecting && guide && prompts(active).length) {
      ctx.globalAlpha = .28;
      ctx.drawImage(guide,0,0,canvas.width,canvas.height);
      ctx.globalAlpha = 1;
    }
    ctx.drawImage(preview, 0, 0);
    if (selecting) {
      const r = Math.max(3, 6*canvas.width/Math.max(1,canvas.clientWidth));
      for (const { x,y,keep } of prompts(active)) {
        ctx.beginPath();
        ctx.arc(x*canvas.width,y*canvas.height,r,0,Math.PI*2);
        ctx.fillStyle = keep ? '#00c980' : '#e43879';
        ctx.fill();
        ctx.lineWidth = r/3;
        ctx.strokeStyle = '#fff';
        ctx.stroke();
      }
    }
    if (!pending) return;
    ctx.strokeStyle = '#e43879';
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.lineWidth = ['polygon', 'lasso'].includes(pending.tool) ? 2 : Math.max(1, Math.min(canvas.width, canvas.height) * pending.size / 100);
    ctx.beginPath();
    for (const point of pending.points) ctx.lineTo(point.x * canvas.width, point.y * canvas.height);
    ctx.stroke();
  }

  async function refresh() {
    clearTimeout(timer);
    operation?.abort();
    const item = active;
    if (!panel.open || !item) return;
    if (VIDEO_INPUT_TYPES.has(item.mimeType)) {
      status.textContent = 'Para desenhar uma máscara, abra uma imagem estática.';
      return;
    }
    operation = new AbortController();
    const { signal } = operation;
    const view = value('view');
    const config = { ...settings()(item), maskOnly: view === 'alpha' };
    if (view === 'edit') Object.assign(config, { center: false, shadow: false, background: '', outline: 0 });
    status.textContent = 'Atualizando recorte…';
    try {
      const opts = options(item, config);
      opts.maxW = Math.min(900, opts.maxW || 900);
      opts.maxH = Math.min(900, opts.maxH || 900);
      const { blob } = await runCompressionFile(inputFile(item), 'quality', opts, signal);
      const next = await createImageBitmap(blob);
      if (signal.aborted) { next.close(); return; }
      preview?.close();
      preview = next;
      canvas.width = preview.width;
      canvas.height = preview.height;
      paint();
      if (!config.removal && !config.strokes?.length && view === 'edit') {
        const color = uniformBorder(ctx.getImageData(0, 0, canvas.width, canvas.height));
        suggest.hidden = !color;
        if (color) {
          suggest.textContent = 'Remover fundo uniforme ' + color;
          suggest.onclick = () => {
            field('key').value = color;
            field('removal').value = 'key';
            change();
          };
        }
      } else suggest.hidden = true;
      status.textContent = 'Prévia de até 900 px · ' + strokes(item).length + ' ações manuais.';
    } catch (error) {
      if (!signal.aborted) status.textContent = error.message;
    }
  }

  function change() {
    cancelSelection();
    clearTimeout(timer);
    operation?.abort();
    timer = setTimeout(refresh, 120);
    onChange();
  }

  function update(item) {
    if (item !== active) {
      mapJob?.abort();
      depth('status').textContent = '';
    }
    if (item !== active || !panel.open) {
      cancelSelection();
      releaseGuide();
      pending = null;
      preview?.close();
      preview = null;
      canvas.width = 0;
      suggest.hidden = true;
    }
    active = item;
    void refresh();
  }

  const depth = key => document.getElementById('depth-' + key);
  const depthField = key => ['panel', 'portrait'].includes(key) ? field(key) : depth(key);
  bindModel(depthField, change, 'panel', 'portrait', 'depth-small.onnx', 'Depth Anything V2', depth('export'));
  let mapJob;
  depth('export').onclick = async () => {
    if (mapJob) { mapJob.abort(); return; }
    const item = active;
    if (!item) return;
    mapJob = new AbortController();
    const { signal } = mapJob;
    const bits = Number(depth('bits').value);
    depth('export').textContent = 'Cancelar mapa';
    depth('status').textContent = 'Estimando profundidade…';
    try {
      const { blob } = await runDepthJob(item.svgImport || VIDEO_INPUT_TYPES.has(item.mimeType)
        ? item.originalPreview : item.file, bits, signal);
      if (!signal.aborted && item === active) {
        downloadBlob(blob, 'profundidade-' + bits + '.png');
        depth('status').textContent = 'Mapa pronto.';
      } else depth('status').textContent = '';
    } catch (error) {
      depth('status').textContent = signal.aborted ? 'Exportação cancelada.' : error.message;
    } finally {
      mapJob = null;
      depth('export').textContent = 'Baixar mapa';
    }
  };
  bindModel(field, change, 'panel', 'removal', 'u2netp.onnx', 'U²-NetP');
  panel.ontoggle = () => update(active);
  const backdrop = document.getElementById('comparison-background');
  backdrop.addEventListener('change', () => {
    canvas.style.background = document.getElementById('comparator').style.background;
  });
  for (const key of keys) field(key).oninput = change;
  field('view').onchange = () => { pending = null; void refresh(); };
  const samField = key => ['panel','tool'].includes(key) ? field(key) : sam(key);
  bindModel(samField, () => { releaseGuide(); change(); }, 'panel', 'tool',
    ['mobilesam.encoder.onnx','mobilesam.decoder.onnx'], 'MobileSAM');
  sam('delete').addEventListener('click', () => {
    cancelSelection();
    releaseGuide();
  });
  sam('cancel').onclick = () => {
    cancelSelection();
    status.textContent = 'Seleção cancelada.';
  };
  async function selectPoint(point) {
    if (selectionJob) return;
    const item = active;
    const points = [...prompts(item),point];
    if (!points.some(p => p.keep)) {
      status.textContent = 'Indique primeiro um ponto a manter.';
      return;
    }
    clearTimeout(timer);
    operation?.abort();
    const job = selectionJob = new AbortController();
    const { signal } = job;
    sam('cancel').hidden = false;
    status.textContent = 'Calculando seleção local…';
    try {
      const opts = options(item,null);
      opts.maxW = Math.min(opts.maxW || 1024,1024);
      opts.maxH = Math.min(opts.maxH || 1024,1024);
      const key = JSON.stringify(opts);
      if (featureKey !== key) releaseGuide();
      let source;
      if (!features) {
        const result = await runCompressionFile(inputFile(item),'quality',opts,signal);
        source = result.blob;
        const next = await createImageBitmap(source);
        if (signal.aborted) { next.close(); return; }
        guide?.close();
        guide = next;
      }
      const result = await runSegmentJob({ source, features, points },signal);
      if (signal.aborted || item !== active) return;
      featureKey = key;
      features = result.features ?? features;
      paths.set(item,[...strokes(item),{ tool:'sam',point,mask:result.mask }]);
      change();
    } catch (error) {
      if (!signal.aborted) status.textContent = error.message;
    } finally {
      if (selectionJob === job) cancelSelection();
    }
  }
  field('tool').onchange = () => {
    cancelSelection();
    pending = null;
    field('close').hidden = value('tool') !== 'polygon';
    field('view').value = 'edit';
    void refresh();
  };

  function point(event) {
    const rect = canvas.getBoundingClientRect();
    const unit = (n) => Math.min(1, Math.max(0, n));
    return { x: unit((event.clientX - rect.left) / rect.width), y: unit((event.clientY - rect.top) / rect.height) };
  }
  function commit() {
    if (!pending) return;
    if (['polygon', 'lasso'].includes(pending.tool) && pending.points.length < 3) {
      status.textContent = 'Marque pelo menos três pontos.';
      if (pending.tool === 'lasso') pending = null;
      return;
    }
    paths.set(active, [...strokes(active), pending]);
    pending = null;
    change();
  }
  canvas.onpointerdown = (event) => {
    if (!preview || !event.isPrimary || event.button !== 0) return;
    if (value('view') !== 'edit') { status.textContent = 'Escolha Editar recorte para desenhar.'; return; }
    if (segmentTool()) {
      void selectPoint({ ...point(event), keep: value('tool') === 'sam-keep' });
      return;
    }
    canvas.setPointerCapture(event.pointerId);
    pending ??= { tool: value('tool'), points: [], tolerance: value('tolerance'), size: value('size') };
    pending.points.push(point(event));
    paint();
  };
  canvas.onpointermove = (event) => {
    if (!pending || !event.isPrimary || ['wand', 'polygon'].includes(pending.tool)) return;
    pending.points.push(point(event));
    paint();
  };
  canvas.onpointerup = (event) => {
    if (!event.isPrimary || !pending || pending.tool === 'polygon') return;
    if (pending.tool !== 'wand') {
      const end = point(event);
      const last = pending.points.at(-1);
      if (end.x !== last.x || end.y !== last.y) pending.points.push(end);
    }
    commit();
  };
  canvas.onpointercancel = () => { pending = null; paint(); };
  field('close').onclick = commit;
  field('undo').onclick = () => {
    if (pending) {
      pending.points.pop();
      if (!pending.points.length) pending = null;
      paint();
    } else {
      paths.set(active, strokes(active).slice(0, -1));
      change();
    }
  };
  field('clear').onclick = () => {
    pending = null;
    paths.delete(active);
    releaseGuide();
    change();
  };
  field('reset').onclick = () => {
    for (const [key, initial] of defaults) {
      const input = field(key);
      if (input.type === 'checkbox') input.checked = initial;
      else input.value = initial ?? '';
    }
    field('close').hidden = true;
    field('clear').click();
  };

  field('export').onclick = async () => {
    const item = active;
    if (!item) return;
    field('export').disabled = true;
    try {
      const opts = options(item, { ...settings()(item), maskOnly: true });
      const { blob } = await runCompressionFile(inputFile(item), 'quality', opts);
      if (active === item) downloadBlob(blob, 'mascara.png');
    } catch (error) {
      status.textContent = error.message;
    } finally {
      field('export').disabled = false;
    }
  };
  field('pack').onclick = async () => {
    if (pack) { pack.abort(); return; }
    pack = new AbortController();
    const { signal } = pack;
    const items = getItems().slice();
    const config = settings();
    const files = [];
    field('pack').textContent = 'Cancelar pacote';
    try {
      for (const item of items) {
        status.textContent = 'Gerando sticker ' + (files.length + 1) + ' de ' + items.length;
        const opts = options(item, config(item));
        opts.preset = getBuiltInPreset('whatsapp-sticker');
        const result = await runCompressionFile(inputFile(item), 'preset', opts, signal);
        if (result.blob.type !== 'image/webp' || result.width !== 512 || result.height !== 512 || result.blob.size > 102400) {
          throw new Error('Não foi possível atender aos limites de 512 × 512 e 100 KB. Reduza a complexidade do recorte.');
        }
        files.push({ name: 'sticker-' + String(files.length + 1).padStart(3, '0') + '.webp', data: result.blob });
      }
      const zip = await createZipBlob(files);
      signal.throwIfAborted();
      downloadBlob(zip, 'stickers.zip');
      status.textContent = 'Pacote com ' + files.length + ' stickers gerado.';
    } catch (error) {
      status.textContent = signal.aborted ? 'Pacote cancelado.' : error.message;
    } finally {
      pack = null;
      field('pack').textContent = 'Pacote de stickers WebP';
    }
  };
  update(null);
  return { settings, update };
}
