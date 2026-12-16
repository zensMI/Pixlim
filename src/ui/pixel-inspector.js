import { rgbToHex, rgbToHsl, checkWCAGContrast } from '../analysis/color.js';

const field = (name) => document.getElementById('pixel-' + name);

export function bindPixelInspector() {
  const panel = field('panel');
  const view = field('view');
  const canvas = field('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const lens = field('lens').getContext('2d', { willReadFrequently: true });
  const zoom = field('zoom');
  const source = field('source');
  const mode = field('mode');
  const block = field('block');
  const measure = field('measure');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let images, item, revision = 0, timer, frame;
  let points = [];
  let highlight = true;
  const image = () => images[Number(source.value)];

  function grid(step, stroke) {
    ctx.strokeStyle = stroke;
    ctx.beginPath();
    for (let x = -view.scrollLeft % step; x < canvas.width; x += step) {
      ctx.moveTo(x + .5, 0);
      ctx.lineTo(x + .5, canvas.height);
    }
    for (let y = -view.scrollTop % step; y < canvas.height; y += step) {
      ctx.moveTo(0, y + .5);
      ctx.lineTo(canvas.width, y + .5);
    }
    ctx.stroke();
  }

  function paint() {
    if (!images || !panel.open || !view.clientWidth) return;
    const scale = Number(zoom.value);
    const w = image().naturalWidth * scale;
    const h = image().naturalHeight * scale;
    field('space').style.width = Math.ceil(w) + 'px';
    field('space').style.height = Math.ceil(h) + 'px';
    canvas.width = Math.min(view.clientWidth, Math.ceil(w));
    canvas.height = Math.min(view.clientHeight, Math.ceil(h));
    ctx.imageSmoothingEnabled = scale < 1;
    const draw = (img) => ctx.drawImage(img, -view.scrollLeft, -view.scrollTop, w, h);
    draw(image());
    const kind = mode.value;
    const difference = kind === '5' || kind === '10';
    if (kind !== 'image' && (kind !== 'clip' || highlight)) {
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const data = pixels.data;
      let other;
      if (difference) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        draw(images[1 - Number(source.value)]);
        other = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      }
      const channel = 'rgba'.indexOf(kind);
      for (let i = 0; i < data.length; i += 4) {
        if (difference) {
          for (let c = i; c < i + 3; c++) data[c] = Math.abs(data[c] - other[c]) * Number(kind);
          data[i + 3] = 255;
        } else if (kind === 'clip') {
          if (!data[i + 3]) continue;
          const sum = data[i] + data[i + 1] + data[i + 2];
          if (sum === 0) data[i + 2] = 255;
          if (sum === 765) data[i + 1] = 0;
        } else {
          const value = data[i + channel];
          data[i] = data[i + 1] = data[i + 2] = value;
          data[i + 3] = 255;
        }
      }
      ctx.putImageData(pixels, 0, 0);
    }
    if (scale >= 4) grid(scale, '#8888');
    if (Number(block.value)) grid(Number(block.value) * scale, '#00ceed');
    ctx.strokeStyle = '#ff9300';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (const p of points) {
      const x = (p.x + .5) * scale - view.scrollLeft;
      const y = (p.y + .5) * scale - view.scrollTop;
      ctx.lineTo(x, y);
      ctx.strokeRect(x - 4, y - 4, 8, 8);
    }
    ctx.stroke();
  }

  function pick(event) {
    if (!images) return;
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor((event.clientX - rect.left + view.scrollLeft) / Number(zoom.value));
    const y = Math.floor((event.clientY - rect.top + view.scrollTop) / Number(zoom.value));
    if (x < 0 || y < 0 || x >= image().naturalWidth || y >= image().naturalHeight) return;
    lens.clearRect(0, 0, 136, 136);
    lens.imageSmoothingEnabled = false;
    lens.drawImage(image(), x - 8, y - 8, 17, 17, 0, 0, 136, 136);
    const [r, g, b, a] = lens.getImageData(68, 68, 1, 1).data;
    lens.strokeStyle = '#ff9300';
    lens.strokeRect(63.5, 63.5, 9, 9);
    const { h, s, l } = rgbToHsl(r, g, b);
    const hex = rgbToHex(r, g, b);
    field('info').textContent = `(${x}, ${y}) · ${hex} · RGB ${r}, ${g}, ${b} · HSL ${h}° ${s}% ${l}% · Alfa ${a}/255`;
    return { x, y, hex, a };
  }

  canvas.onpointermove = pick;
  canvas.onclick = (event) => {
    const p = pick(event);
    if (!p) return;
    if (points.length === 2) points = [];
    points.push(p);
    measure.textContent = 'Ponto A · ' + p.hex + ' · selecione o ponto B.';
    if (points.length === 2) {
      const [a, b] = points;
      const dx = b.x - a.x, dy = b.y - a.y;
      const contrast = checkWCAGContrast(a.hex, b.hex);
      const grade = (aa, aaa) => aaa ? 'AAA' : aa ? 'AA' : 'abaixo de AA';
      const angle = Math.atan2(dy, dx) * 180 / Math.PI;
      measure.textContent = `${a.hex} → ${b.hex} · ${Math.hypot(dx, dy).toFixed(2)} px · ${angle.toFixed(1)}° (sentido horário) · ` +
        (a.a === 255 && b.a === 255
          ? `WCAG ${contrast.ratio}:1 · texto normal ${grade(contrast.aaNormal, contrast.aaaNormal)} · grande ${grade(contrast.aaLarge, contrast.aaaLarge)}`
          : 'O contraste depende do fundo transparente.');
    }
    paint();
  };

  function clear() {
    points = [];
    field('info').textContent = measure.textContent = '';
    lens.clearRect(0, 0, 136, 136);
  }
  function changeMode() {
    clearInterval(timer);
    highlight = true;
    if (images && mode.value === 'clip' && !reduced.matches) {
      timer = setInterval(() => { highlight = !highlight; paint(); }, 850);
    }
    paint();
  }
  function reset() {
    revision++;
    clearInterval(timer);
    cancelAnimationFrame(frame);
    clear();
    images = null;
    canvas.width = 0;
    view.scrollTo(0, 0);
  }
  async function load() {
    reset();
    if (!panel.open || !item) return;
    const token = revision;
    const pair = [item.originalUrl, item.outputUrl].map((url) => {
      const img = new Image();
      img.src = url;
      return img;
    });
    try {
      await Promise.all(pair.map((img) => img.decode()));
      if (revision !== token) return;
      images = pair;
      changeMode();
    } catch {
      if (revision === token) measure.textContent = 'Inspeção indisponível para esta prévia.';
    }
  }
  view.onscroll = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(paint);
  };
  field('clear').onclick = () => { clear(); paint(); };
  source.onchange = () => { clear(); view.scrollTo(0, 0); paint(); };
  mode.onchange = changeMode;
  zoom.onchange = block.onchange = paint;
  panel.ontoggle = load;
  new ResizeObserver(paint).observe(view);
  return (next) => { item = next; void load(); };
}
