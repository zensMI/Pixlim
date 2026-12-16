import { getOrientationTransform } from '../utils/exif.js';

const names = [
  'Normal', 'Espelho horizontal', 'Rotação de 180°', 'Espelho vertical',
  'Transposição', '90° à direita', 'Transposição inversa', '90° à esquerda'
];

function transform(source, width, height, orientation) {
  const layout = getOrientationTransform(width, height, orientation);
  const canvas = document.createElement('canvas');
  canvas.width = layout.width;
  canvas.height = layout.height;
  const ctx = canvas.getContext('2d');
  layout.applyTransform(ctx, width, height);
  ctx.drawImage(source, 0, 0, width, height);
  return canvas;
}

export function bindOrientationPreview() {
  const panel = document.getElementById('orientation-panel');
  const status = document.getElementById('orientation-status');
  const grid = document.getElementById('orientation-grid');
  let source;
  let current;
  let revision = 0;

  function clear() {
    revision++;
    grid.replaceChildren();
    status.textContent = '';
  }

  panel.ontoggle = async () => {
    clear();
    if (!panel.open || !source) return;
    const token = revision;
    status.textContent = 'Preparando orientações…';
    let bitmap;
    try {
      bitmap = await createImageBitmap(source, { imageOrientation: 'from-image' });
      if (token !== revision) return;
      const ratio = Math.min(1, 200 / Math.max(bitmap.width, bitmap.height));
      const width = Math.max(1, Math.round(bitmap.width * ratio));
      const height = Math.max(1, Math.round(bitmap.height * ratio));
      // The decoder already applied EXIF. Undo it before simulating each tag.
      const inverse = current === 6 ? 8 : current === 8 ? 6 : current || 1;
      const raw = transform(bitmap, width, height, inverse);
      for (let i = 1; i <= 8; i++) {
        const figure = document.createElement('figure');
        const label = document.createElement('figcaption');
        label.textContent = i + ' · ' + names[i - 1];
        if (i === current) {
          figure.setAttribute('aria-current', 'true');
          label.textContent += ' · original';
        }
        figure.append(transform(raw, raw.width, raw.height, i), label);
        grid.append(figure);
      }
      status.textContent = current ? 'Orientação EXIF lida · ' + current :
        'Sem orientação EXIF válida nos campos lidos. Prévia baseada na imagem exibida.';
    } catch {
      if (token === revision) status.textContent = 'Prévia de orientação indisponível para este arquivo.';
    } finally {
      bitmap?.close();
    }
  };

  return (blob, tag) => {
    clear();
    panel.open = false;
    source = blob;
    current = Number.isInteger(tag) && tag >= 1 && tag <= 8 ? tag : null;
  };
}
