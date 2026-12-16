import { generateQrMatrix } from './watermark.js';

export function stampText(text, { name, sequence, date }) {
  const values = { nome: name.replace(/\.[^.]+$/, ''), seq: String(sequence).padStart(3, '0'), data: date || '' };
  return text.replace(/\{(nome|seq|data)\}/g, (_, key) => values[key]);
}

export function stampBounds(w, h, width, height, settings) {
  const { angle, position, dx, dy, safe } = settings;
  const radians = angle * Math.PI / 180;
  const cos = Math.abs(Math.cos(radians)), sin = Math.abs(Math.sin(radians));
  const marginX = safe ? w * .1 : 0;
  const marginY = safe ? h * .15 : 0;
  const boxW = width * cos + height * sin;
  const boxH = width * sin + height * cos;
  const scale = Math.min(1, (w - marginX * 2) / boxW, (h - marginY * 2) / boxH);
  const coordinate = (extent, box, margin, point, offset) => {
    const min = box * scale / 2 + margin;
    const max = extent - min;
    const center = [min, extent / 2, max][point];
    return Math.max(min, Math.min(max, center + offset * (point === 2 ? -1 : 1)));
  };
  return {
    x: coordinate(w, boxW, marginX, position % 3, dx),
    y: coordinate(h, boxH, marginY, Math.floor(position / 3), dy),
    scale, radians
  };
}

function contrast(ctx, x, y) {
  const left = Math.max(0, Math.floor(x) - 5), top = Math.max(0, Math.floor(y) - 5);
  const { data } = ctx.getImageData(left, top, Math.min(11, ctx.canvas.width - left), Math.min(11, ctx.canvas.height - top));
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) sum += .213 * data[i] + .715 * data[i+1] + .072 * data[i+2];
  return sum / (data.length / 4) > 140 ? '#000000' : '#ffffff';
}

function drawQr(ctx, matrix, size) {
  const step = Math.floor(size / (matrix.length + 8));
  if (!step) throw new Error('Aumente o tamanho do QR ou a resolução da imagem.');
  const extent = step * (matrix.length + 8);
  ctx.translate(-Math.floor(extent / 2), -Math.floor(extent / 2));
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, extent, extent);
  ctx.fillStyle = '#000';
  matrix.forEach((row, y) => row.forEach((dark, x) => {
    if (dark) ctx.fillRect((x + 4) * step, (y + 4) * step, step, step);
  }));
}

async function drawLayer(canvas, layer) {
  const { width: w, height: h } = canvas;
  const ctx = canvas.getContext('2d');
  const { text, kind, logo, fontFile } = layer;
  const fonts = globalThis.fonts || globalThis.document?.fonts;
  const bar = kind === 'top' || kind === 'bottom';
  let face, bitmap;
  ctx.save();
  try {
    if (fontFile) {
      face = new FontFace('Pixlim' + crypto.randomUUID().replaceAll('-', ''), await fontFile.arrayBuffer());
      await face.load();
      fonts.add(face);
    }
    if (logo && (kind === 'logo' || bar)) bitmap = await createImageBitmap(logo);
    const size = Math.max(1, Math.round(w * layer.size / 100));
    const qr = kind === 'qr' ? generateQrMatrix(text) : null;
    ctx.font = size + 'px ' + (face?.family || layer.font);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.globalAlpha = layer.opacity / 100;
    ctx.globalCompositeOperation = layer.blend;
    if (bar) {
      const height = Math.min(h, Math.ceil(size * 1.7));
      const y = kind === 'top' ? 0 : h - height;
      ctx.fillStyle = '#101014';
      ctx.fillRect(0, y, w, height);
      const space = bitmap ? Math.min(w * .4, height * .8 * bitmap.width / bitmap.height) : 0;
      if (bitmap) {
        const bh = space * bitmap.height / bitmap.width;
        ctx.drawImage(bitmap, w * .02, y + (height - bh) / 2, space, bh);
      }
      ctx.fillStyle = layer.color;
      ctx.fillText(text, (w + space) / 2, y + height / 2, w * .9 - space);
      return;
    }
    const width = bitmap || qr ? size : Math.max(1, ctx.measureText(text).width + size * .25);
    const height = bitmap ? size * bitmap.height / bitmap.width : qr ? size : size * 1.5;
    const bounds = stampBounds(w, h, width, height, layer);
    const paint = (x, y) => {
      ctx.save();
      const color = layer.adaptive && !bitmap && !qr ? contrast(ctx, x, y) : layer.color;
      ctx.translate(qr ? Math.round(x) : x, qr ? Math.round(y) : y);
      ctx.rotate(bounds.radians);
      ctx.scale(bounds.scale, bounds.scale);
      if (bitmap) ctx.drawImage(bitmap, -width / 2, -height / 2, width, height);
      else if (qr) drawQr(ctx, qr, size);
      else {
        if (layer.outline) {
          ctx.strokeStyle = color === '#000000' ? '#ffffff' : '#000000';
          ctx.lineWidth = Math.max(1, size * .09);
          ctx.lineJoin = 'round';
          ctx.strokeText(text, 0, 0);
        }
        ctx.fillStyle = color;
        ctx.fillText(text, 0, 0);
      }
      ctx.restore();
    };
    if (!layer.tile) paint(bounds.x, bounds.y);
    else {
      const gap = Math.max(4, Math.max(w, h) / 48, size * .6);
      const stepX = width * bounds.scale + gap, stepY = height * bounds.scale + gap;
      const marginX = layer.safe ? w * .1 : 0, marginY = layer.safe ? h * .15 : 0;
      ctx.beginPath();
      ctx.rect(marginX, marginY, w - marginX * 2, h - marginY * 2);
      ctx.clip();
      for (let y = 0, row = 0; y < h; y += stepY, row++) {
        for (let x = row % 2 ? 0 : stepX / 2; x < w; x += stepX) paint(x, y);
      }
    }
  } finally {
    ctx.restore();
    bitmap?.close();
    if (face) fonts.delete(face);
  }
}

export async function drawStamps(canvas, layers = []) {
  for (const layer of layers) {
    if (layer.tool) drawAnnotation(canvas, layer);
    else await drawLayer(canvas, layer);
  }
  return canvas;
}

export function drawAnnotation(canvas, mark) {
  const { width: w, height: h } = canvas;
  const ctx = canvas.getContext('2d');
  const { tool, color, start, end, number } = mark;
  const x = start.x * w, y = start.y * h;
  const dx = (end.x - start.x) * w, dy = (end.y - start.y) * h;
  const weight = Math.max(1, Math.min(w, h) * .009);
  ctx.save();
  ctx.strokeStyle = ctx.fillStyle = color;
  ctx.lineWidth = weight;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  if (tool === 'step') {
    ctx.arc(x, y, weight * 4, 0, 2 * Math.PI);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#111';
    ctx.lineWidth = weight / 2;
    ctx.font = 'bold ' + weight * 5 + 'px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeText(number, x, y, weight * 7);
    ctx.fillText(number, x, y, weight * 7);
  } else if (tool === 'box') {
    ctx.strokeRect(x, y, dx, dy);
  } else if (tool === 'circle') {
    ctx.arc(x, y, Math.hypot(dx, dy), 0, Math.PI * 2);
    ctx.stroke();
  } else if (tool === 'highlight') {
    ctx.globalAlpha = .4;
    ctx.fillRect(x, y, dx, dy);
  } else {
    const angle = Math.atan2(dy, dx);
    ctx.moveTo(x, y);
    ctx.lineTo(x + dx, y + dy);
    for (const offset of [-.5, .5]) {
      ctx.moveTo(x + dx, y + dy);
      ctx.lineTo(x + dx - weight * 5 * Math.cos(angle + offset), y + dy - weight * 5 * Math.sin(angle + offset));
    }
    ctx.stroke();
  }
  ctx.restore();
}
