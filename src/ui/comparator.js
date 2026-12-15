/**
 * Interactive Before/After image comparator with draggable slider and 100% zoom toggle.
 * @param {HTMLElement} containerEl
 */
export function createComparator(containerEl) {
  let position = 50; // percentage 0..100
  let zoomed = false;
  let dragging = false;

  const beforeImg = containerEl.querySelector('[data-comp-before]');
  const afterImg = containerEl.querySelector('[data-comp-after]');
  const afterClip = containerEl.querySelector('[data-comp-clip]');
  const handleEl = containerEl.querySelector('[data-comp-handle]');
  const zoomBtn = containerEl.querySelector('[data-comp-zoom]');

  function setPosition(pct) {
    position = Math.min(100, Math.max(0, pct));
    afterClip.style.clipPath = `inset(0 0 0 ${position}%)`;
    handleEl.style.left = `${position}%`;
    handleEl.setAttribute('aria-valuenow', String(Math.round(position)));
  }

  function updateFromClientX(clientX) {
    const rect = containerEl.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setPosition(pct);
  }

  handleEl.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    dragging = true;
    handleEl.setPointerCapture(e.pointerId);
  });

  containerEl.addEventListener('pointerdown', (e) => {
    if (e.target.closest('[data-comp-zoom]')) return;
    dragging = true;
    updateFromClientX(e.clientX);
  });

  window.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    updateFromClientX(e.clientX);
  });

  window.addEventListener('pointerup', () => {
    dragging = false;
  });

  handleEl.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setPosition(position - 3);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setPosition(position + 3);
    }
  });

  if (zoomBtn) {
    zoomBtn.addEventListener('click', () => {
      zoomed = !zoomed;
      containerEl.classList.toggle('is-zoomed', zoomed);
      zoomBtn.textContent = zoomed ? 'Ajustar à tela' : 'Zoom 100%';
      zoomBtn.setAttribute('aria-pressed', String(zoomed));
    });
  }

  setPosition(50);

  return {
    setImages(beforeUrl, afterUrl) {
      beforeImg.src = beforeUrl || '';
      afterImg.src = afterUrl || beforeUrl || '';
      setPosition(50);
    },
    resetZoom() {
      zoomed = false;
      containerEl.classList.remove('is-zoomed');
      if (zoomBtn) {
        zoomBtn.textContent = 'Zoom 100%';
        zoomBtn.setAttribute('aria-pressed', 'false');
      }
    }
  };
}
