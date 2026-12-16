import { bindModel } from './models.js';
const field = (key) => document.getElementById('restore-' + key);
const numeric = (key) => {
  const input = field(key);
  return Math.min(+input.max, Math.max(+input.min, Number(input.value)));
};

export function bindRestoration(onChange) {
  const panel = field('panel');
  const settings = field('settings');
  bindModel(field, onChange, 'settings', 'factor', 'realesr-general-x4v3.onnx', 'Real-ESRGAN');
  const canvases = [field('before'), field('after')];
  const points = new WeakMap();
  let active, pair, drag, revision = 0;
  let cx = .5, cy = .5;
  const edits = (item) => points.get(item) || [];
  const clamp = (v) => Math.max(0, Math.min(1, v));

  function read() {
    const config = {
      profile: field('profile').value, noise: field('noise').value, strength: numeric('strength') / 100,
      clarity: numeric('clarity') / 100, holes: numeric('holes'), fringe: field('fringe').value,
      factor: Number(field('factor').value.replace('ai', '')), neural: field('factor').value.startsWith('ai'), deblock: field('deblock').checked,
      deband: field('deband').checked, antialias: field('antialias').checked
    };
    const enabled = config.factor > 1 || Object.entries(config).some(([key, v]) => !['factor', 'strength'].includes(key) && v);
    const method = field('method').value;
    const sharpen = method ? { method, amount: numeric('amount') / 100, radius: numeric('radius'), threshold: numeric('threshold') } : null;
    return (item) => ({
      restore: enabled || edits(item).length ? { ...config, points: edits(item) } : null,
      sharpen
    });
  }

  function paint() {
    if (!panel.open || !pair) return;
    const zoom = Number(field('zoom').value);
    canvases.forEach((canvas, index) => {
      const image = pair[index];
      const { width, height } = canvas.getBoundingClientRect();
      if (!width || !height) return;
      canvas.width = Math.round(width);
      canvas.height = Math.round(height);
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingEnabled = false;
      const w = image.naturalWidth * zoom, h = image.naturalHeight * zoom;
      const left = Math.round(width / 2 - w * cx), top = Math.round(height / 2 - h * cy);
      ctx.drawImage(image, left, top, w, h);
      if (!index) return;
      ctx.strokeStyle = '#ff9842';
      ctx.lineWidth = 1.5;
      for (const point of edits(active)) {
        if (point.path) {
          ctx.save();
          ctx.lineCap = ctx.lineJoin = 'round';
          ctx.lineWidth = 2 * point.radius * Math.min(w, h) / 100;
          ctx.globalAlpha = .25;
          ctx.beginPath();
          for (const p of point.path) ctx.lineTo(left + p.x * w, top + p.y * h);
          ctx.stroke();
          ctx.restore();
        }
        ctx.beginPath();
        ctx.arc(left + point.x * w, top + point.y * h, point.radius * Math.min(w, h) / 100, 0, Math.PI * 2);
        ctx.stroke();
      }
    });
    field('status').textContent = edits(active).length + ' retoques · centro em ' + Math.round(cx * 100) + '%, ' + Math.round(cy * 100) + '%';
    field('undo').disabled = field('clear').disabled = !edits(active).length;
  }

  async function update(item) {
    const token = ++revision;
    if (item !== active) cx = cy = .5;
    active = item;
    pair = drag = null;
    for (const canvas of canvases) canvas.width = 0;
    if (!panel.open || !item?.outputUrl || !item.originalUrl) {
      field('status').textContent = 'Aguardando as prévias.';
      return;
    }
    const images = [item.originalUrl, item.outputUrl].map((url) => {
      const img = new Image();
      img.src = url;
      return img;
    });
    try {
      await Promise.all(images.map((img) => img.decode()));
      if (token !== revision) return;
      pair = images;
      paint();
    } catch {
      if (token === revision) field('status').textContent = 'Não foi possível visualizar este arquivo.';
    }
  }

  function replace(next) {
    if (!active) return;
    points.set(active, next);
    paint();
    onChange();
  }
  canvases.forEach((canvas, index) => {
    canvas.onpointerdown = (event) => {
      if (!pair || !event.isPrimary || event.button) return;
      const zoom = Number(field('zoom').value);
      const w = pair[index].naturalWidth * zoom, h = pair[index].naturalHeight * zoom;
      const kind = field('tool').value;
      if (index && kind !== 'pan') {
        const rect = canvas.getBoundingClientRect();
        const x = cx + (event.clientX - rect.left - rect.width / 2) / w;
        const y = cy + (event.clientY - rect.top - rect.height / 2) / h;
        if (x < 0 || x >= 1 || y < 0 || y >= 1) return;
        const point = { kind, x, y, radius: numeric('brush') };
        if (['mosaic', 'blur', 'glass'].includes(kind)) {
          canvas.setPointerCapture(event.pointerId);
          point.path = [{ x, y }];
          drag = { point, w, h, x: event.clientX, y: event.clientY };
          points.set(active, [...edits(active), point]);
          paint();
        } else replace([...edits(active), point]);
        return;
      }
      canvas.setPointerCapture(event.pointerId);
      drag = { x: event.clientX, y: event.clientY, cx, cy, w, h };
    };
    canvas.onpointermove = (event) => {
      if (!drag || !event.isPrimary) return;
      if (drag.point) {
        const { point, x, y, w, h } = drag;
        point.path.push({ x: clamp(point.x + (event.clientX - x) / w), y: clamp(point.y + (event.clientY - y) / h) });
        paint();
        return;
      }
      cx = clamp(drag.cx - (event.clientX - drag.x) / drag.w);
      cy = clamp(drag.cy - (event.clientY - drag.y) / drag.h);
      paint();
    };
    canvas.onlostpointercapture = () => {
      const changed = drag?.point;
      drag = null;
      if (changed) onChange();
    };
  });
  field('undo').onclick = () => replace(edits(active).slice(0, -1));
  field('clear').onclick = () => replace([]);
  field('zoom').onchange = paint;
  field('tool').onchange = () => { canvases[1].style.cursor = field('tool').value === 'pan' ? 'grab' : 'crosshair'; };
  panel.ontoggle = () => update(active);
  new ResizeObserver(paint).observe(canvases[0].parentElement);
  settings.oninput = () => {
    field('manual').hidden = !['manual', 'edges'].includes(field('method').value);
    onChange();
  };
  field('reset').onclick = () => {
    for (const input of settings.querySelectorAll('input, select')) {
      if (input.type === 'checkbox') input.checked = false;
      else if (input.tagName === 'SELECT') input.selectedIndex = 0;
      else input.value = input.defaultValue;
    }
    settings.oninput();
  };
  return { read, update };
}
