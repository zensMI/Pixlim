import { bindModel } from './models.js';
import { recommendations } from '../ai/photo-quality.js';
import { runPhotoAssessment } from '../core/worker-client.js';
import { VIDEO_INPUT_TYPES } from '../core/decoder.js';
import { readMetadata } from '../analysis/metadata.js';
import { filterBatchItems, sortBatchItems } from '../batch/workflow-runner.js';
import { calcSavingsPercent, formatBytes } from '../utils/format-bytes.js';

const PAGE_SIZE = 24;
const STATUS = {
  pending: 'Na fila', processing: 'Processando…', done: 'Concluída',
  error: 'Erro', cancelled: 'Cancelada', oversize: 'Acima do alvo'
};

export function bindBatchGrid(panel, { getItems, getActive, onOpen, onSelectionChange }) {
  const grid = panel.querySelector('#batch-grid');
  const filter = panel.querySelector('#batch-status-filter');
  const sort = panel.querySelector('#batch-sort');
  const format = panel.querySelector('#batch-format-filter');
  const size = panel.querySelector('#batch-size-filter');
  const previous = panel.querySelector('#batch-previous');
  const next = panel.querySelector('#batch-next');
  const pageLabel = panel.querySelector('#batch-page-label');
  const gpsFilter = panel.querySelector('#batch-gps-filter');
  const gpsStatus = panel.querySelector('#batch-gps-status');
  const locations = new WeakMap();
  let scanning = false;

  async function scanLocations() {
    if (scanning || !gpsFilter.value) return;
    scanning = true;
    let changed = false;
    try {
      for (const item of getItems()) {
        if (!gpsFilter.value || !getItems().includes(item)) break;
        if (locations.has(item.file)) continue;
        gpsStatus.textContent = 'Lendo localização…';
        let result = 'unknown';
        try {
          const meta = readMetadata(await item.file.arrayBuffer());
          if (meta.format !== 'unknown') result = meta.privacyRisk.hasGPS ? 'yes' : 'no';
        } catch {
          // Unreadable files stay separate from those with no GPS detected.
        }
        locations.set(item.file, result);
        changed = true;
      }
    } finally {
      scanning = false;
      if (changed) render();
    }
  }

  const reviewFilter = panel.querySelector('#batch-review-filter');
  const mark = document.getElementById('review-mark');
  const nameLabel = document.getElementById('review-name');
  const back = document.getElementById('review-prev');
  const forward = document.getElementById('review-next');
  const labels = new Map();
  for (const option of mark.options) {
    labels.set(option.value, option.text);
    reviewFilter.add(option.cloneNode(true));
  }
  mark.addEventListener('change', () => {
    const active = getActive();
    if (active) active.review = mark.value;
    render();
  });

  function move(step) {
    const count = visibleItems.length;
    if (!count) return;
    const current = visibleItems.findIndex(({ id }) => id === getActive()?.id);
    const index = current < 0 ? (step > 0 ? 0 : count - 1) : (current + step + count) % count;
    page = Math.floor(index / PAGE_SIZE);
    onOpen(visibleItems[index].id);
  }
  back.addEventListener('click', () => move(-1));
  forward.addEventListener('click', () => move(1));
  document.addEventListener('keydown', (event) => {
    if (panel.hidden || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
        event.target.closest('input, textarea, select, [contenteditable], [role="slider"], [role="tab"], dialog')) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      move(event.key === 'ArrowLeft' ? -1 : 1);
    }
  });
  const checked = new Set();
  let anchor = null;
  let page = 0;
  let rank = null;
  let visibleItems = [];
  const quality = id => document.getElementById('quality-' + id);
  const scope = quality('scope'), best = quality('best'), evaluate = quality('run');
  const assessmentStatus = quality('status');
  let assessment;
  bindModel(quality, render, 'panel', 'scope', 'nima.onnx', 'NIMA', evaluate);
  evaluate.onclick = async () => {
    if (assessment) { assessment.abort(); return; }
    const items = [...getItems()];
    const controller = assessment = new AbortController();
    evaluate.textContent = 'Cancelar avaliação';
    let failed = 0;
    try {
      for (const [index,item] of items.entries()) {
        if (controller.signal.aborted || !getItems().includes(item)) break;
        if (item.assessment) continue;
        assessmentStatus.textContent = 'Avaliando ' + (index+1) + ' de ' + items.length;
        try {
          const file = item.svgImport || VIDEO_INPUT_TYPES.has(item.mimeType) ? item.originalPreview : item.file;
          const result = await runPhotoAssessment(file, controller.signal);
          if (!controller.signal.aborted) item.assessment = result;
        } catch {
          if (!controller.signal.aborted) failed++;
        }
      }
    } finally {
      assessment = null;
      evaluate.textContent = 'Avaliar originais';
      page = 0;
      if (!controller.signal.aborted) sort.value = 'quality:desc';
      render();
      if (controller.signal.aborted) assessmentStatus.textContent = 'Avaliação cancelada. As notas já calculadas foram mantidas.';
      else if (failed) assessmentStatus.textContent += ' Falhas · ' + failed;
    }
  };

  function select(id, range, checkedState) {
    const index = visibleItems.findIndex((item) => item.id === id);
    const start = range ? visibleItems.findIndex((item) => item.id === anchor) : -1;
    const items = start < 0 ? [id] : visibleItems
      .slice(Math.min(index, start), Math.max(index, start) + 1).map((item) => item.id);
    for (const key of items) {
      if (checkedState) checked.add(key);
      else checked.delete(key);
    }
    anchor = id;
    onSelectionChange();
  }

  function render() {
    const items = getItems();
    const ids = new Set(items.map(({ id }) => id));
    for (const id of checked) if (!ids.has(id)) checked.delete(id);
    const types = [...new Set(items.map(({ mimeType }) => mimeType))].sort();
    if (format.options.length !== types.length + 1 || types.some((type, i) => type !== format.options[i + 1]?.value)) {
      const old = format.value;
      format.replaceChildren(new Option('Todos os formatos originais', ''));
      for (const type of types) format.add(new Option(type, type));
      if (types.includes(old)) format.value = old;
    }
    const winners = recommendations(items, scope.value);
    const assessed = items.filter(item => item.assessment).length;
    best.disabled = !winners.size;
    if (!winners.size) best.checked = false;
    if (!assessment) assessmentStatus.textContent = assessed
      ? 'Avaliadas · ' + assessed + ' de ' + items.length + ' · Sugestões · ' + winners.size +
        (scope.value === 'group' && !winners.size ? ' · Agrupe fotos parecidas para comparar.' : '')
      : '';
    const models = items.map((item) => ({
      ...item, name: item.file.name, originalSize: item.file.size,
      outputSize: item.outputBlob?.size, format: item.mimeType,
      savingsPercent: item.outputBlob ? calcSavingsPercent(item.file.size, item.outputBlob.size) : undefined,
      status: item.status === 'done' && item.targetMissed ? 'oversize' : item.status
    }));
    visibleItems = filterBatchItems(models, {
      format: format.value, status: filter.value,
      maxBytes: size.value ? Number(size.value) * 1024 : undefined
    });
    if (gpsFilter.value) {
      void scanLocations();
      visibleItems = visibleItems.filter((item) => locations.get(item.file) === gpsFilter.value);
      if (!scanning) gpsStatus.textContent = 'Campos lidos em JPEG, PNG e WebP';
    } else gpsStatus.textContent = '';
    if (reviewFilter.value !== 'all') {
      visibleItems = visibleItems.filter((item) => (item.review || '') === reviewFilter.value);
    }
    if (best.checked) visibleItems = visibleItems.filter(item => winners.has(item.id));
    if (rank) visibleItems = rank(visibleItems);
    if (sort.value) {
      const [by, direction] = sort.value.split(':');
      const score = {
        quality: item => item.assessment?.score,
        aesthetic: item => item.assessment?.aesthetic,
        sharpness: item => (item.assessment?.sharpness ?? item.sharpness)?.score
      }[by];
      if (score) visibleItems.sort((a,b) => (score(b) ?? -1) - (score(a) ?? -1));
      else visibleItems = sortBatchItems(visibleItems, by, direction);
    }

    const active = getActive();
    const position = visibleItems.findIndex(({ id }) => id === active?.id);
    const caption = position < 0 ? 'Fora do filtro' : `${position + 1}/${visibleItems.length}`;
    const title = `${caption} · ${active?.file.name || ''}`;
    if (nameLabel.textContent !== title) nameLabel.textContent = title;
    mark.value = active?.review || '';
    back.disabled = forward.disabled = !visibleItems.length || (visibleItems.length === 1 && position === 0);
    const pageCount = Math.max(1, Math.ceil(visibleItems.length / PAGE_SIZE));
    page = Math.min(page, pageCount - 1);
    previous.disabled = page === 0;
    next.disabled = page >= pageCount - 1;
    pageLabel.textContent = `Página ${page + 1} de ${pageCount} · ${visibleItems.length} visíveis · ${checked.size} selecionadas`;

    const focusedControl = grid.contains(document.activeElement) ? document.activeElement.dataset.focusKey : null;
    const cards = visibleItems.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map((item) => {
      const card = document.createElement('article');
      card.className = `batch-item${getActive()?.id === item.id ? ' is-selected' : ''}`;
      const action = document.createElement('button');
      action.type = 'button';
      action.className = 'batch-open';
      action.dataset.focusKey = `open-${item.id}`;
      action.setAttribute('aria-label', `Comparar ${item.name}`);
      action.addEventListener('click', (event) => {
        if (event.shiftKey || event.ctrlKey || event.metaKey) select(item.id, event.shiftKey, !checked.has(item.id));
        else onOpen(item.id);
      });
      const thumb = document.createElement(item.thumbnailUrl ? 'img' : 'span');
      thumb.className = `batch-thumb${item.thumbnailUrl ? '' : ' batch-thumb-placeholder'}`;
      if (item.thumbnailUrl) {
        thumb.loading = 'lazy';
        thumb.src = item.thumbnailUrl;
        thumb.alt = '';
      } else {
        thumb.textContent = item.mimeType.split('/').at(-1).toUpperCase();
        thumb.setAttribute('aria-hidden', 'true');
      }
      const name = document.createElement('span');
      name.className = 'batch-name';
      name.textContent = item.name;
      name.title = item.relativePath || item.name;
      action.append(thumb, name);

      const meta = document.createElement('div');
      meta.className = 'batch-meta';
      meta.textContent = item.outputBlob
        ? `${formatBytes(item.file.size)} → ${formatBytes(item.outputBlob.size)} · ${STATUS[item.status]}`
        : `${STATUS[item.status]} · ${formatBytes(item.file.size)}`;
      if (locations.get(item.file) === 'yes') meta.textContent += ' · GPS';
      if (item.semantic?.tags.length) meta.textContent += ' · ' + item.semantic.tags.join(', ');
      if (item.review) meta.textContent += ` · ${labels.get(item.review)}`;
      if (item.visualGroup) meta.textContent += ` · Grupo ${item.visualGroup}`;
      if (item.settings) meta.textContent += ' · Ajustes próprios';
      if (item.assessment) {
        const { aesthetic, score } = item.assessment;
        meta.textContent += ' · Estética ' + aesthetic.toFixed(2) + '/10 · Nota ' + score.toFixed(1) + '/100';
        if (winners.has(item.id)) {
          const badge = document.createElement('strong');
          badge.textContent = 'Sugestão da sequência';
          badge.className = 'quality-recommendation';
          action.append(badge);
        }
      }
      const sharpness = item.assessment?.sharpness ?? item.sharpness;
      if (sharpness) {
        meta.textContent += ' · Nitidez ' + sharpness.score + '/100';
        if (sharpness.isBlurry) meta.textContent += ' · Pouco detalhe ou desfoque';
        meta.title = 'Estimativa na imagem original reduzida a até 768 px. Áreas uniformes também reduzem a nota.';
      }
      if (item.error) meta.title = item.error;

      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.dataset.focusKey = `select-${item.id}`;
      checkbox.checked = checked.has(item.id);
      checkbox.setAttribute('aria-label', `Selecionar ${item.name}`);
      checkbox.addEventListener('click', (event) => select(item.id, event.shiftKey, checkbox.checked));
      card.append(action, meta, checkbox);
      return card;
    });
    grid.replaceChildren(...cards);
    if (focusedControl) {
      grid.querySelector(`[data-focus-key="${CSS.escape(focusedControl)}"]`)?.focus({ preventScroll: true });
    }
  }

  for (const input of [filter, format, sort, size, reviewFilter, gpsFilter, best, scope]) {
    input.addEventListener('input', () => { page = 0; render(); });
  }
  previous.addEventListener('click', () => { page--; render(); });
  next.addEventListener('click', () => { page++; render(); });
  const selectAll = () => {
    for (const item of visibleItems) checked.add(item.id);
    onSelectionChange();
  };
  panel.querySelector('#batch-select-all').addEventListener('click', selectAll);
  grid.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
      event.preventDefault();
      selectAll();
    }
  });

  function search(filter) {
    rank = filter;
    page = 0;
    if (filter) sort.value = '';
    render();
  }
  return { render, search, selected: () => getItems().filter(({ id }) => checked.has(id)) };
}
