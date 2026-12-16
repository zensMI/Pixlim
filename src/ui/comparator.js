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

  function paint() {
    for (const image of [before, after]) {
      image.style.transform = `translate(${x}px, ${y}px) rotate(${rotation}deg) scale(${fit(image) * scale})`;
    }
    const native = fit(before) < 1 || fit(after) < 1;
    zoom.textContent = scale !== 1 ? 'Ajustar à tela' : native ? 'Zoom 100%' : 'Zoom 200%';
    zoom.setAttribute('aria-pressed', String(scale !== 1));
  }

  function resetZoom() {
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
  control('background').onchange = (e) => { view.style.background = e.target.value; };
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
    setImages(beforeUrl, afterUrl) {
      if (before.getAttribute('src') !== beforeUrl) before.src = beforeUrl || '';
      after.src = afterUrl || beforeUrl || '';
    },
    resetZoom
  };
}
