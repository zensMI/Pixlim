import { drawAnnotation } from '../pipeline/stamps.js';
import { embedLsbWatermark, extractLsbWatermark } from '../pipeline/watermark.js';
import { decodePNG, encodePNG32 } from '../codecs/png8.js';
import { downloadBlob } from '../utils/download.js';

const field = (id) => document.getElementById(id);

export function bindAnnotations(getItem, onChange) {
  const panel = field('annotation-panel');
  const canvas = field('annotation-canvas');
  const ctx = canvas.getContext('2d');
  const tool = field('annotation-tool');
  const result = field('signature-result');
  let active, preview, pending, version = 0;

  function paint() {
    const marks = active?.annotations ?? [];
    field('annotation-count').textContent = 'Anotações · ' + marks.length;
    field('annotation-undo').disabled = field('annotation-clear').disabled = !marks.length;
    if (!preview) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(preview, 0, 0, canvas.width, canvas.height);
    for (const mark of marks) drawAnnotation(canvas, mark);
    if (pending) drawAnnotation(canvas, pending);
  }

  async function load() {
    const token = ++version;
    preview?.close();
    pending = preview = null;
    canvas.width = 0;
    if (!panel.open || !active?.originalPreview) return;
    try {
      const img = await createImageBitmap(active.annotationBase || active.outputPreview || active.originalPreview);
      if (token !== version) { img.close(); return; }
      const w = active.outputWidth || img.width;
      const h = active.outputHeight || img.height;
      const scale = Math.min(1, 1280 / Math.max(w, h));
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      preview = img;
      paint();
    } catch {
      if (token === version) field('annotation-count').textContent = 'Prévia indisponível.';
    }
  }

  function point(e) {
    const rect = canvas.getBoundingClientRect();
    const clamp = (n) => Math.max(0, Math.min(1, n));
    return { x: clamp((e.clientX - rect.left) / rect.width), y: clamp((e.clientY - rect.top) / rect.height) };
  }
  function changed() {
    if (!active.annotations.length) active.annotationBase = null;
    pending = null;
    paint();
    onChange();
  }
  panel.ontoggle = load;
  canvas.onpointerdown = (e) => {
    if (!preview || !e.isPrimary || e.button) return;
    canvas.setPointerCapture(e.pointerId);
    active.annotations ??= [];
    active.annotationBase ??= active.outputPreview || active.originalPreview;
    pending = {
      tool: tool.value, start: point(e), end: point(e), color: field('annotation-color').value,
      number: active.annotations.filter((mark) => mark.tool === 'step').length + 1
    };
    paint();
  };
  canvas.onpointermove = (e) => {
    if (!pending || !e.isPrimary) return;
    pending.end = point(e);
    paint();
  };
  canvas.onpointerup = (e) => {
    if (!pending || !e.isPrimary) return;
    pending.end = point(e);
    active.annotations.push(pending);
    changed();
  };
  canvas.onpointercancel = () => { pending = null; paint(); };
  field('annotation-undo').onclick = () => { active.annotations.pop(); changed(); };
  field('annotation-clear').onclick = () => { active.annotations = []; changed(); };

  field('signature-read').onclick = async () => {
    const item = getItem();
    if (!item) return;
    try {
      const pixels = await decodePNG(new Uint8Array(await item.file.arrayBuffer()));
      if (item === getItem()) result.textContent = extractLsbWatermark(pixels) || 'Nenhuma assinatura válida.';
    } catch {
      if (item === getItem()) result.textContent = 'Selecione um PNG de 8 bits compatível.';
    }
  };
  field('signature-write').onclick = async () => {
    const item = getItem();
    const message = field('signature-text').value.trim();
    if (!message || !item?.outputPreview) {
      result.textContent = 'Informe uma assinatura e aguarde a saída.';
      return;
    }
    const blob = item.outputPreview;
    let bitmap;
    try {
      bitmap = await createImageBitmap(blob);
      const source = document.createElement('canvas');
      source.width = bitmap.width;
      source.height = bitmap.height;
      const context = source.getContext('2d');
      context.drawImage(bitmap, 0, 0);
      const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height);
      const encoded = await encodePNG32(embedLsbWatermark(pixels, message));
      if (item !== getItem() || item.outputPreview !== blob || field('journalism-mode').checked) return;
      downloadBlob(new Blob([encoded], { type: 'image/png' }), 'assinada.png');
      result.textContent = 'PNG assinado.';
    } catch {
      result.textContent = 'Verifique o tamanho da imagem ou reduza a assinatura.';
    } finally {
      bitmap?.close();
    }
  };
  return {
    update(item) {
      if (item !== active) result.textContent = '';
      active = item;
      void load();
    }
  };
}
