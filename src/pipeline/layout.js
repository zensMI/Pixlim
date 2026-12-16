import { addPadding, borderRadius, dropShadow, polaroidFrame, resize, resizePlan } from './geometry.js';
import { createCanvas2D } from './image-data.js';

export function toPixels(value, unit, dpi, original) {
  const scale = { px: 1, cm: dpi / 2.54, mm: dpi / 25.4, in: dpi, percent: original / 100 }[unit];
  return Math.max(1, Math.round(value * scale));
}

export function layoutPlan(img, spec) {
  const { kind, unit, dpi, mode, interpolation, onlyIfLargerThan } = spec;
  const options = { mode, interpolation, onlyIfLargerThan };
  if (kind === 'box') {
    options.width = toPixels(spec.width, unit, dpi, img.width);
    options.height = toPixels(spec.height, unit, dpi, img.height);
    if (spec.lock) {
      if (spec.axis === 'height') delete options.width;
      else delete options.height;
      options.mode = 'contain';
    }
  } else if (kind === 'power') {
    options.mode = 'stretch';
    options.powerOf2 = true;
  } else if (kind !== 'original') {
    options[kind] = spec.value;
    options.mode = 'stretch';
  }
  const size = resizePlan(img, options);
  const padding = spec.percentPadding ? Math.round(Math.min(size.width,size.height) * spec.padding / 100) : spec.padding;
  const border = spec.frame ? spec.border : 0;
  const bottom = spec.frame === 'photo' ? border * 3 : border;
  const shadow = spec.shadow ? spec.blur * 2 + Math.max(Math.abs(spec.offsetX), Math.abs(spec.offsetY)) : 0;
  const width = size.width + 2 * (padding + border + shadow);
  const height = size.height + 2 * (padding + shadow) + border + bottom;
  if (!(width > 0 && height > 0) || Math.max(width, height) > 16384 || width * height > 64e6) {
    throw new Error('Reduza a saída para até 64 MP e 16384 px por lado, incluindo as margens.');
  }
  return { options, size, padding, border, bottom, width, height };
}

export async function applyLayout(canvas, spec) {
  if (!spec) return canvas;
  const { options, size, padding, border, bottom, width, height } = layoutPlan(canvas, spec);
  const ctx = canvas.getContext('2d');
  const original = ctx.getImageData(0, 0, canvas.width, canvas.height);
  let img = size.skip || (size.width === original.width && size.height === original.height) ? original : resize(original, options);
  if (spec.radius) img = borderRadius(img, { radius: spec.radius });
  if (padding) img = addPadding(img, { padding });
  if (spec.frame) img = polaroidFrame(img, { border, bottomBorder: bottom, caption: spec.caption, background: spec.frameColor });
  if (spec.shadow) img = dropShadow(img, { blur: spec.blur, offsetX: spec.offsetX, offsetY: spec.offsetY, color: spec.shadowColor + '80' });
  canvas.width = width;
  canvas.height = height;
  ctx.putImageData(img, 0, 0);
  ctx.save();
  ctx.globalCompositeOperation = 'destination-over';
  const { background, color, endColor } = spec;
  if (background === 'blur') {
    const pair = createCanvas2D(original.width, original.height);
    pair.ctx.putImageData(original, 0, 0);
    const scale = Math.max(width/original.width,height/original.height)*1.2;
    const w = original.width * scale, h = original.height * scale;
    ctx.filter = 'blur(' + Math.max(1, Math.min(width,height)/30) + 'px)';
    ctx.drawImage(pair.canvas,(width-w)/2,(height-h)/2,w,h);
  } else if (background === 'texture') {
    if (!spec.texture) throw new Error('Selecione uma textura local.');
    const tile = await createImageBitmap(spec.texture);
    try {
      ctx.fillStyle = ctx.createPattern(tile, 'repeat');
      ctx.fillRect(0,0,width,height);
    } finally { tile.close(); }
  } else if (background === 'checker' || background === 'grid') {
    const { canvas: tile, ctx: brush } = createCanvas2D(32,32);
    brush.fillStyle = color;
    brush.fillRect(0,0,32,32);
    brush.fillStyle = endColor;
    const stripe = background === 'grid';
    brush.fillRect(0,0,stripe ? 32 : 16,stripe ? 1 : 16);
    if (stripe) brush.fillRect(0,0,1,32);
    else brush.fillRect(16,16,16,16);
    ctx.fillStyle = ctx.createPattern(tile, 'repeat');
    ctx.fillRect(0,0,width,height);
  } else if (background) {
    if (background === 'solid') ctx.fillStyle = color;
    else {
      const gradient = background === 'linear' ? ctx.createLinearGradient(0,0,width,height)
        : ctx.createRadialGradient(width/2,height/2,0,width/2,height/2,Math.hypot(width,height)/2);
      gradient.addColorStop(0,color);
      gradient.addColorStop(1,endColor);
      ctx.fillStyle = gradient;
    }
    ctx.fillRect(0,0,width,height);
  }
  ctx.restore();
  return canvas;
}
