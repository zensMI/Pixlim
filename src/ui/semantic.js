import { similarity } from '../ai/semantic.js';
import { runSemanticJob } from '../core/worker-client.js';
import { bindModel } from './models.js';

const field = id => document.getElementById('semantic-' + id);

export function rankMatches(items, vector) {
  if (!vector) return items;
  const ranked = items.map(item => ({
    item, score: similarity(item.semantic?.vector, vector)
  })).sort((a,b) => b.score-a.score);
  if (!ranked.length) return [];
  const minimum = Math.max(.17, ranked[0].score - .045);
  return ranked.filter(row => row.score >= minimum).map(row => row.item);
}

export function bindSemantic(batch, getItems, renderHistory) {
  const status = field('status');
  let vector, job;
  const filter = rows => rankMatches(rows,vector);
  function clear() {
    job?.abort();
    vector = null;
    field('query').value = status.textContent = '';
    batch.search(null);
    void renderHistory();
  }
  bindModel(field, clear, 'panel', 'mode', ['tinyclip.onnx','tinyclip.json'], 'TinyCLIP', field('run'));
  field('clear').onclick = clear;
  field('query').oninput = () => { if (!field('query').value) clear(); };
  field('query').onkeydown = event => {
    if (event.key === 'Enter') { event.preventDefault(); field('run').click(); }
  };
  field('run').onclick = async () => {
    job?.abort();
    job = new AbortController();
    const { signal } = job;
    status.textContent = 'Comparando assuntos…';
    try {
      const result = await runSemanticJob({ query: field('query').value },signal);
      if (signal.aborted) return;
      vector = result.vector;
      batch.search(filter);
      const count = await renderHistory();
      if (!signal.aborted) status.textContent = 'Correspondências no lote · ' + filter(getItems()).length +
        ' · No histórico · ' + count;
    } catch (error) {
      if (!signal.aborted) status.textContent = error.message;
    }
  };
  return {
    filter, mode: () => field('mode').value,
    display(item) {
      field('tags').textContent = item?.semantic
        ? 'Rótulos da seleção · ' + (item.semantic.tags.join(', ') || 'Nenhum com confiança suficiente') : '';
    },
    privacy(enabled) {
      field('panel').hidden = enabled;
      if (enabled) {
        field('mode').value = '';
        for (const item of getItems()) delete item.semantic;
        field('tags').textContent = '';
        clear();
      }
    }
  };
}
