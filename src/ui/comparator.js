export function createComparator(view) {
  const before = view.querySelector('[data-comp-before]');
  const after = view.querySelector('[data-comp-after]');
  const clip = view.querySelector('[data-comp-clip]');
  const handle = view.querySelector('[data-comp-handle]');
  const zoom = view.querySelector('[data-comp-zoom]');
  const control = (id) => document.getElementById('comparison-' + id);
  const mode = control('mode');
  const horizontal = () => mode.value === 'horizontal';
  const paired = () => mode.value === 'pair';
  let position = 50;
  let rotation = 0;
  let scale = 1;
  let x = 0;
  let y = 0;
  let space = false;
  let drag = null;

  function divide(value) {
    position = Math.max(0, Math.min(100, value));
    const pct = position + '%';
    clip.style.clipPath = paired() ? 'none' : horizontal() ? `inset(${pct} 0 0 0)` : `inset(0 0 0 ${pct})`;
    handle.hidden = paired();
    handle.style.left = horizontal() ? '0' : pct;
    handle.style.top = horizontal() ? pct : '0';
    handle.setAttribute('aria-valuenow', String(Math.round(position)));
    handle.setAttribute('aria-orientation', horizontal() ? 'vertical' : 'horizontal');
    handle.firstElementChild.textContent = horizontal() ? '↕' : '↔';
  }

  function fit(image) {
    const { naturalWidth: w, naturalHeight: h } = image;
    if (!w || !h || !clip.clientWidth || !clip.clientHeight) return 1;
    const sideways = rotation % 180 !== 0;
    return Math.min(1, clip.clientWidth / (sideways ? h : w), clip.clientHeight / (sideways ? w : h));
  }

  const map = control('map');
  map.onpointerdown = (event) => {
    event.stopPropagation();
    const rect = before.getBoundingClientRect();
    const ratio = Math.min(map.width / rect.width, map.height / rect.height);
    if (!Number.isFinite(ratio)) return;
    const bounds = map.getBoundingClientRect();
    const offset = (pixel, extent, size) =>
      Math.max(-size / 2, Math.min(size / 2, (extent / 2 - pixel) / ratio));
    x = offset(event.clientX - bounds.left, bounds.width, rect.width);
    y = offset(event.clientY - bounds.top, bounds.height, rect.height);
    paint();
  };
  map.ondblclick = (event) => event.stopPropagation();

  function drawMap() {
    map.hidden = scale <= 1 || !before.naturalWidth || !before.clientWidth;
    if (map.hidden) return;
    const rect = before.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const frame = before.parentElement.getBoundingClientRect();
    const ratio = Math.min(map.width / rect.width, map.height / rect.height);
    const ctx = map.getContext('2d');
    ctx.clearRect(0, 0, map.width, map.height);
    ctx.save();
    ctx.translate(map.width / 2, map.height / 2);
    ctx.rotate(rotation * Math.PI / 180);
    const factor = fit(before) * scale * ratio;
    ctx.scale(factor, factor);
    ctx.drawImage(before, -before.naturalWidth / 2, -before.naturalHeight / 2);
    ctx.restore();
    ctx.strokeStyle = '#a3e635';
    ctx.lineWidth = 2;
    const left = Math.max(1, map.width / 2 - (frame.width / 2 + x) * ratio);
    const top = Math.max(1, map.height / 2 - (frame.height / 2 + y) * ratio);
    const right = Math.min(map.width - 1, map.width / 2 + (frame.width / 2 - x) * ratio);
    const bottom = Math.min(map.height - 1, map.height / 2 + (frame.height / 2 - y) * ratio);
    if (right > left && bottom > top) ctx.strokeRect(left, top, right - left, bottom - top);
  }

  function paint() {
    for (const image of [before, after]) {
      image.style.transform = `translate(${x}px, ${y}px) rotate(${rotation}deg) scale(${fit(image) * scale})`;
    }
    drawMap();
    const native = fit(before) < 1 || fit(after) < 1;
    zoom.textContent = scale !== 1 ? 'Ajustar à tela' : native ? 'Zoom 100%' : 'Zoom 200%';
    zoom.setAttribute('aria-pressed', String(scale !== 1));
  }

  const guides = view.querySelector('.comparison-guides');
  const loupe = view.querySelector('.comparison-loupe');
  function placeGuide(guide, value) {
    const percent = Math.max(0, Math.min(100, value));
    guide.style[guide.dataset.axis === 'x' ? 'left' : 'top'] = percent + '%';
    guide.title = Math.round(percent) + '%';
  }
  for (const guide of guides.children) {
    const vertical = guide.dataset.axis === 'x';
    guide.onpointerdown = (e) => {
      e.stopPropagation();
      guide.setPointerCapture(e.pointerId);
    };
    guide.onpointermove = (e) => {
      if (!guide.hasPointerCapture(e.pointerId)) return;
      const rect = guides.getBoundingClientRect();
      placeGuide(guide, 100 * (vertical ? (e.clientX - rect.left) / rect.width : (e.clientY - rect.top) / rect.height));
    };
    guide.onkeydown = (e) => {
      const keys = vertical ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
      if (!keys.includes(e.key)) return;
      e.preventDefault();
      placeGuide(guide, parseFloat(vertical ? guide.style.left : guide.style.top) + (e.key === keys[0] ? -1 : 1));
    };
  }
  control('grid').onclick = (e) => {
    guides.hidden = !guides.hidden;
    e.currentTarget.setAttribute('aria-pressed', String(!guides.hidden));
  };
  control('loupe').onclick = (e) => {
    const active = e.currentTarget.getAttribute('aria-pressed') !== 'true';
    e.currentTarget.setAttribute('aria-pressed', String(active));
    loupe.hidden = true;
  };
  view.addEventListener('pointerleave', () => { loupe.hidden = true; });
  view.addEventListener('pointermove', (event) => {
    if (control('loupe').getAttribute('aria-pressed') !== 'true') return;
    const bounds = view.getBoundingClientRect();
    const px = event.clientX - bounds.left;
    const py = event.clientY - bounds.top;
    const image = paired() && px > bounds.width / 2 ? after : before;
    const rect = image.getBoundingClientRect();
    const u = (event.clientX - rect.left) / rect.width;
    const v = (event.clientY - rect.top) / rect.height;
    loupe.hidden = !(u >= 0 && u <= 1 && v >= 0 && v <= 1 && before.naturalWidth && after.naturalWidth);
    if (loupe.hidden) return;
    loupe.style.left = Math.max(0, Math.min(px - loupe.offsetWidth / 2, view.clientWidth - loupe.offsetWidth)) + 'px';
    loupe.style.top = (py > loupe.offsetHeight + 16 ? py - loupe.offsetHeight - 12 : py + 12) + 'px';
    loupe.querySelectorAll('canvas').forEach((canvas, i) => {
      const img = i ? after : before;
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      const sideways = rotation % 180 !== 0;
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.save();
      ctx.translate(56 - 2 * (u - .5) * (sideways ? h : w), 56 - 2 * (v - .5) * (sideways ? w : h));
      ctx.rotate(rotation * Math.PI / 180);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, -w, -h, 2 * w, 2 * h);
      ctx.restore();
    });
  });

  function resetZoom() {
    loupe.hidden = true;
    for (const guide of guides.children) placeGuide(guide, 33.333);
    scale = 1;
    x = y = rotation = 0;
    divide(50);
    paint();
  }

  for (const image of [before, after]) image.addEventListener('load', paint);
  new ResizeObserver(paint).observe(clip);
  zoom.onclick = () => {
    const nativeScale = Math.max(1 / fit(before), 1 / fit(after));
    scale = scale === 1 ? (nativeScale === 1 ? 2 : nativeScale) : 1;
    x = y = 0;
    paint();
  };
  mode.onchange = () => {
    view.classList.toggle('pair', paired());
    view.classList.toggle('horizontal', horizontal());
    resetZoom();
  };
  control('background').onchange = (e) => { const value = e.target.value;
    view.style.background = value === 'light-grid'
      ? 'repeating-conic-gradient(#fff 0 25%, #ddd 0 50%) 0 0 / 20px 20px' : value; };
  control('rotate').onclick = () => {
    rotation = (rotation + 90) % 360;
    x = y = 0;
    paint();
  };
  control('clean').onclick = (e) => {
    e.currentTarget.setAttribute('aria-pressed', String(view.classList.toggle('clean')));
  };
  const full = control('full');
  full.hidden = !document.fullscreenEnabled;
  full.onclick = async () => {
    try { await view.requestFullscreen(); }
    catch { full.textContent = 'Tela cheia indisponível'; }
  };

  function release() {
    space = false;
    drag = null;
    view.classList.remove('original');
  }
  window.addEventListener('blur', release);
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Space' || e.defaultPrevented || !view.offsetWidth ||
        e.target.closest('button, input, select, textarea, [contenteditable], dialog') ||
        view.getBoundingClientRect().bottom < 0 || view.getBoundingClientRect().top > innerHeight) return;
    e.preventDefault();
    if (!e.repeat) {
      space = true;
      view.classList.add('original');
    }
  });
  window.addEventListener('keyup', (e) => { if (e.code === 'Space') release(); });
  view.addEventListener('wheel', (e) => {
    if (e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    const rect = e.target.closest('.comparator-layer')?.getBoundingClientRect() || view.getBoundingClientRect();
    const next = Math.min(Math.max(32, 2 / fit(before)), Math.max(1, scale * Math.exp(-e.deltaY * .002)));
    const dx = e.clientX - rect.left - rect.width / 2;
    const dy = e.clientY - rect.top - rect.height / 2;
    x = next === 1 ? 0 : dx - (dx - x) * next / scale;
    y = next === 1 ? 0 : dy - (dy - y) * next / scale;
    scale = next;
    paint();
  }, { passive: false });

  function move(e) {
    if (drag?.id !== e.pointerId) return;
    if (drag.pan) {
      x = e.clientX - drag.left;
      y = e.clientY - drag.top;
      paint();
    } else {
      const rect = view.getBoundingClientRect();
      divide(100 * (horizontal() ? (e.clientY - rect.top) / rect.height : (e.clientX - rect.left) / rect.width));
    }
  }
  view.onpointerdown = (e) => {
    if (!e.isPrimary || e.button || e.target.closest('button')) return;
    const pan = space || paired();
    if (pan && scale === 1) return;
    if (!pan && view.classList.contains('clean')) return;
    view.focus({ preventScroll: true });
    view.setPointerCapture(e.pointerId);
    view.classList.remove('original');
    drag = { id: e.pointerId, pan, left: e.clientX - x, top: e.clientY - y };
    move(e);
  };
  view.onpointermove = move;
  view.onlostpointercapture = () => { drag = null; };
  view.ondblclick = (e) => {
    if (e.target.closest('button')) return;
    guides.hidden = true;
    control('grid').setAttribute('aria-pressed', 'false');
    control('loupe').setAttribute('aria-pressed', 'false');
    view.classList.remove('clean');
    control('clean').setAttribute('aria-pressed', 'false');
    resetZoom();
  };
  handle.onkeydown = (e) => {
    const keys = horizontal() ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight'];
    if (!keys.includes(e.key)) return;
    e.preventDefault();
    divide(position + (e.key === keys[0] ? -3 : 3));
  };
  resetZoom();
  return {
    focusRegion(point) {
      resetZoom();
      const rect = before.getBoundingClientRect();
      scale = Math.max(4, Math.min(32, clip.clientWidth / rect.width * 4, clip.clientHeight / rect.height * 4));
      x = (.5 - point.x) * rect.width * scale;
      y = (.5 - point.y) * rect.height * scale;
      paint();
    },
    setImages(beforeUrl, afterUrl) {
      if (before.getAttribute('src') !== beforeUrl) before.src = beforeUrl || '';
      after.src = afterUrl || beforeUrl || '';
    },
    resetZoom
  };
}
