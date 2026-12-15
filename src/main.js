import { decodeImage, validateImageFile } from './core/decoder.js';
import { calcPercentSize, DEFAULT_MAX_DIMENSION } from './core/resizer.js';
import { formatLabel } from './core/converter.js';
import { runCompressionJob, runWithConcurrency } from './core/worker-client.js';
import { createZipBlob } from './core/zip.js';
import { initDropzone } from './ui/dropzone.js';
import { createComparator } from './ui/comparator.js';
import { showToast } from './ui/toast.js';
import { calcSavingsPercent, formatBytes, toBytes } from './utils/format-bytes.js';
import { buildOutputFilename, downloadBlob } from './utils/download.js';
import { clearHistoryEntries, getHistoryEntries, saveHistoryEntry } from './utils/history.js';

const MAX_BATCH_FILES = 20;

const els = {
  dropzone: document.getElementById('dropzone'),
  fileInput: document.getElementById('file-input'),
  workspace: document.getElementById('workspace'),
  comparator: document.getElementById('comparator'),
  badgeBefore: document.getElementById('badge-before'),
  badgeAfter: document.getElementById('badge-after'),
  statOriginal: document.getElementById('stat-original'),
  statOriginalMeta: document.getElementById('stat-original-meta'),
  statOutput: document.getElementById('stat-output'),
  statOutputMeta: document.getElementById('stat-output-meta'),
  statSavings: document.getElementById('stat-savings'),
  statQualityInfo: document.getElementById('stat-quality-info'),
  tabBtns: document.querySelectorAll('.tab-btn'),
  panelTarget: document.getElementById('panel-target'),
  panelDimension: document.getElementById('panel-dimension'),
  panelQuality: document.getElementById('panel-quality'),
  targetSize: document.getElementById('target-size'),
  targetUnit: document.getElementById('target-unit'),
  presetKbBtns: document.querySelectorAll('[data-preset-kb]'),
  maxWidth: document.getElementById('max-width'),
  maxHeight: document.getElementById('max-height'),
  dimPresetBtns: document.querySelectorAll('[data-dim-preset]'),
  dimPercentBtns: document.querySelectorAll('[data-dim-percent]'),
  qualitySlider: document.getElementById('quality-slider'),
  qualityValue: document.getElementById('quality-value'),
  outputFormat: document.getElementById('output-format'),
  jpegBgField: document.getElementById('jpeg-bg-field'),
  jpegBgColor: document.getElementById('jpeg-bg-color'),
  keepSuffix: document.getElementById('keep-suffix'),
  honestNotice: document.getElementById('honest-notice'),
  compressBtn: document.getElementById('compress-btn'),
  downloadBtn: document.getElementById('download-btn'),
  batchSection: document.getElementById('batch-section'),
  batchTitle: document.getElementById('batch-title'),
  batchSummary: document.getElementById('batch-summary'),
  batchProgress: document.getElementById('batch-progress'),
  batchGrid: document.getElementById('batch-grid'),
  downloadZipBtn: document.getElementById('download-zip-btn'),
  historySection: document.getElementById('history-section'),
  historyList: document.getElementById('history-list'),
  clearHistoryBtn: document.getElementById('clear-history-btn')
};

const comparator = createComparator(els.comparator);

const state = {
  mode: 'target', // 'target' | 'dimension' | 'quality'
  items: [], // Array of { id, file, mimeType, originalUrl, width, height, outputBlob, outputUrl, outputWidth, outputHeight, outputFormat, quality, status, error }
  selectedIndex: 0,
  isProcessing: false,
  debounceTimer: null
};

function revokeItemUrls(item) {
  if (item.originalUrl) URL.revokeObjectURL(item.originalUrl);
  if (item.outputUrl) URL.revokeObjectURL(item.outputUrl);
}

function getSelectedItem() {
  return state.items[state.selectedIndex] || null;
}

function readOptions(item) {
  const requestedFormat = els.outputFormat.value;
  const backgroundColor = els.jpegBgColor.value || '#ffffff';

  if (state.mode === 'target') {
    const val = Number(els.targetSize.value) || 300;
    const unit = els.targetUnit.value;
    return {
      mode: 'target',
      options: {
        targetBytes: toBytes(val, unit),
        requestedFormat,
        originalType: item.mimeType,
        maxW: DEFAULT_MAX_DIMENSION,
        maxH: DEFAULT_MAX_DIMENSION,
        backgroundColor
      }
    };
  }

  if (state.mode === 'dimension') {
    const maxW = Number(els.maxWidth.value) || DEFAULT_MAX_DIMENSION;
    const maxH = Number(els.maxHeight.value) || DEFAULT_MAX_DIMENSION;
    return {
      mode: 'dimension',
      options: {
        maxW,
        maxH,
        requestedFormat,
        originalType: item.mimeType,
        quality: 0.82,
        backgroundColor
      }
    };
  }

  // quality mode
  const quality = (Number(els.qualitySlider.value) || 80) / 100;
  return {
    mode: 'quality',
    options: {
      maxW: DEFAULT_MAX_DIMENSION,
      maxH: DEFAULT_MAX_DIMENSION,
      requestedFormat,
      originalType: item.mimeType,
      quality,
      backgroundColor
    }
  };
}

function updateModeUI(mode) {
  state.mode = mode;
  els.tabBtns.forEach((btn) => {
    const active = btn.dataset.mode === mode;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  els.panelTarget.hidden = mode !== 'target';
  els.panelDimension.hidden = mode !== 'dimension';
  els.panelQuality.hidden = mode !== 'quality';
}

function updateJpegBgVisibility() {
  const fmt = els.outputFormat.value;
  const item = getSelectedItem();
  const isJpeg = fmt === 'image/jpeg' || (fmt === 'original' && item?.mimeType === 'image/jpeg');
  els.jpegBgField.hidden = !isJpeg;
}

function renderSelectedItem() {
  const item = getSelectedItem();
  if (!item) return;

  comparator.setImages(item.originalUrl, item.outputUrl || item.originalUrl);

  els.statOriginal.textContent = formatBytes(item.file.size);
  els.statOriginalMeta.textContent = `${item.width}×${item.height} • ${formatLabel(item.mimeType)}`;
  els.badgeBefore.textContent = `Antes (${formatBytes(item.file.size)})`;

  if (item.outputBlob) {
    const savings = calcSavingsPercent(item.file.size, item.outputBlob.size);
    const sign = savings >= 0 ? '-' : '+';
    els.statOutput.textContent = formatBytes(item.outputBlob.size);
    els.statOutputMeta.textContent = `${item.outputWidth}×${item.outputHeight} • ${formatLabel(item.outputFormat)}`;
    els.statSavings.textContent = `${sign}${Math.abs(savings).toFixed(1)}%`;
    els.statQualityInfo.textContent =
      item.outputFormat === 'image/png'
        ? 'Sem perda (lossless)'
        : `Qualidade ~${Math.round((item.quality || 0.8) * 100)}%`;
    els.badgeAfter.textContent = `Depois (${formatBytes(item.outputBlob.size)})`;
    els.downloadBtn.disabled = false;

    if (item.outputBlob.size > item.file.size) {
      els.honestNotice.hidden = false;
      els.honestNotice.textContent =
        'Aviso: o arquivo gerado ficou maior que o original (comum ao aumentar qualidade de um JPEG já comprimido ou converter para PNG). Tente WebP ou qualidade menor.';
    } else {
      els.honestNotice.hidden = true;
    }
  } else {
    els.statOutput.textContent = item.status === 'processing' ? 'Comprimindo...' : '—';
    els.statOutputMeta.textContent = 'Aguardando';
    els.statSavings.textContent = '—';
    els.statQualityInfo.textContent = '—';
    els.badgeAfter.textContent = 'Depois';
    els.downloadBtn.disabled = true;
    els.honestNotice.hidden = true;
  }

  els.compressBtn.textContent =
    state.items.length > 1 ? `Comprimir Lote (${state.items.length})` : 'Comprimir';
  updateJpegBgVisibility();
}

function renderBatchGrid() {
  if (state.items.length <= 1) {
    els.batchSection.hidden = true;
    return;
  }

  els.batchSection.hidden = false;
  els.batchTitle.textContent = `Lote de imagens (${state.items.length}/${MAX_BATCH_FILES})`;

  const doneCount = state.items.filter((it) => it.status === 'done').length;
  const totalOrig = state.items.reduce((s, it) => s + it.file.size, 0);
  const totalOut = state.items.reduce((s, it) => s + (it.outputBlob ? it.outputBlob.size : 0), 0);

  if (doneCount === state.items.length && totalOut > 0) {
    const pct = calcSavingsPercent(totalOrig, totalOut).toFixed(1);
    els.batchSummary.textContent = `${doneCount} concluídas • ${formatBytes(totalOrig)} → ${formatBytes(totalOut)} (-${pct}%)`;
    els.downloadZipBtn.disabled = false;
  } else {
    els.batchSummary.textContent = `${doneCount} de ${state.items.length} processadas`;
    els.downloadZipBtn.disabled = doneCount === 0;
  }

  els.batchProgress.style.width = `${Math.round((doneCount / state.items.length) * 100)}%`;

  els.batchGrid.innerHTML = '';
  state.items.forEach((item, index) => {
    const card = document.createElement('div');
    card.className = `batch-item ${index === state.selectedIndex ? 'is-selected' : ''}`;
    card.addEventListener('click', () => {
      state.selectedIndex = index;
      renderSelectedItem();
      renderBatchGrid();
    });

    const img = document.createElement('img');
    img.className = 'batch-thumb';
    img.src = item.outputUrl || item.originalUrl;
    img.alt = item.file.name;

    const name = document.createElement('div');
    name.className = 'batch-name';
    name.textContent = item.file.name;

    const meta = document.createElement('div');
    meta.className = 'batch-meta';

    if (item.status === 'done' && item.outputBlob) {
      const pct = calcSavingsPercent(item.file.size, item.outputBlob.size).toFixed(0);
      meta.innerHTML = `<span>${formatBytes(item.file.size)} → <strong>${formatBytes(item.outputBlob.size)}</strong></span><span style="color:var(--accent)">-${pct}%</span>`;
    } else if (item.status === 'processing') {
      meta.textContent = 'Processando...';
    } else if (item.status === 'error') {
      meta.innerHTML = `<span style="color:var(--danger)">Erro</span>`;
    } else {
      meta.textContent = `${formatBytes(item.file.size)} • Na fila`;
    }

    card.append(img, name, meta);
    els.batchGrid.appendChild(card);
  });
}

async function compressSingleItem(item) {
  item.status = 'processing';
  const { mode, options } = readOptions(item);

  try {
    const { bitmap } = await decodeImage(item.file);
    const result = await runCompressionJob(bitmap, mode, options);

    if (item.outputUrl) URL.revokeObjectURL(item.outputUrl);
    item.outputBlob = result.blob;
    item.outputUrl = URL.createObjectURL(result.blob);
    item.outputWidth = result.width;
    item.outputHeight = result.height;
    item.outputFormat = result.format;
    item.quality = result.quality;
    item.status = 'done';

    if (result.fallbackUsed) {
      showToast('AVIF não suportado neste navegador; convertido para WebP automaticamente.', 'warning');
    }

    await saveHistoryEntry({
      filename: buildOutputFilename(item.file.name, result.format, els.keepSuffix.checked),
      originalSize: item.file.size,
      outputSize: result.blob.size,
      format: result.format,
      width: result.width,
      height: result.height,
      timestamp: Date.now()
    });
  } catch (err) {
    item.status = 'error';
    item.error = err?.message || 'Falha ao comprimir';
    showToast(`${item.file.name}: ${item.error}`, 'error');
  }
}

async function compressAll() {
  if (state.isProcessing || state.items.length === 0) return;
  state.isProcessing = true;
  els.compressBtn.disabled = true;
  els.downloadZipBtn.disabled = true;

  try {
    await runWithConcurrency(
      state.items,
      async (item) => {
        await compressSingleItem(item);
        renderSelectedItem();
        renderBatchGrid();
      },
      2
    );
    await renderHistory();
    showToast(
      state.items.length > 1 ? 'Lote comprimido com sucesso!' : 'Imagem otimizada!',
      'success'
    );
  } finally {
    state.isProcessing = false;
    els.compressBtn.disabled = false;
  }
}

async function handleIncomingFiles(files) {
  const validFiles = [];
  for (const file of files) {
    const check = validateImageFile(file);
    if (!check.valid) {
      showToast(check.error, 'error', 5000);
      continue;
    }
    if (check.warning) {
      showToast(check.warning, 'warning', 4500);
    }
    validFiles.push({ file, mimeType: check.mimeType });
  }

  if (validFiles.length === 0) return;

  const limited = validFiles.slice(0, MAX_BATCH_FILES);
  if (validFiles.length > MAX_BATCH_FILES) {
    showToast(`Máximo de ${MAX_BATCH_FILES} imagens por lote. As demais foram ignoradas.`, 'warning');
  }

  // Clean up previous session URLs
  state.items.forEach(revokeItemUrls);
  state.items = [];
  state.selectedIndex = 0;

  for (const { file, mimeType } of limited) {
    const originalUrl = URL.createObjectURL(file);
    let width = 0;
    let height = 0;
    try {
      const decoded = await decodeImage(file);
      width = decoded.width;
      height = decoded.height;
      decoded.bitmap.close();
    } catch {
      // Fallback dimensions if decode fails early
    }

    state.items.push({
      id: crypto.randomUUID ? crypto.randomUUID() : String(Math.random()),
      file,
      mimeType,
      originalUrl,
      width,
      height,
      outputBlob: null,
      outputUrl: null,
      outputWidth: 0,
      outputHeight: 0,
      outputFormat: '',
      quality: 0.8,
      status: 'pending',
      error: null
    });
  }

  els.dropzone.classList.add('is-compact');
  els.workspace.hidden = false;
  comparator.resetZoom();
  renderSelectedItem();
  renderBatchGrid();

  // Auto-run compression immediately for instant feedback
  await compressAll();
}

async function renderHistory() {
  const entries = await getHistoryEntries();
  if (!entries.length) {
    els.historySection.hidden = true;
    return;
  }
  els.historySection.hidden = false;
  els.historyList.innerHTML = '';

  entries.slice(0, 8).forEach((entry) => {
    const pct = calcSavingsPercent(entry.originalSize, entry.outputSize).toFixed(1);
    const row = document.createElement('div');
    row.className = 'history-row';
    row.innerHTML = `
      <span><strong>${entry.filename}</strong> (${entry.width}×${entry.height} • ${formatLabel(entry.format)})</span>
      <span>${formatBytes(entry.originalSize)} → <strong style="color:var(--accent)">${formatBytes(entry.outputSize)}</strong> (-${pct}%)</span>
    `;
    els.historyList.appendChild(row);
  });
}

function scheduleAutoRecompress() {
  clearTimeout(state.debounceTimer);
  state.debounceTimer = setTimeout(() => {
    if (state.items.length === 1 && !state.isProcessing) {
      compressAll();
    }
  }, 180);
}

// Event bindings
initDropzone({
  dropzoneEl: els.dropzone,
  fileInputEl: els.fileInput,
  onFiles: handleIncomingFiles
});

els.tabBtns.forEach((btn) => {
  btn.addEventListener('click', () => updateModeUI(btn.dataset.mode));
});

els.presetKbBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    els.presetKbBtns.forEach((b) => b.classList.remove('is-active'));
    btn.classList.add('is-active');
    const kb = Number(btn.dataset.presetKb);
    if (kb >= 1024 && kb % 1024 === 0) {
      els.targetSize.value = String(kb / 1024);
      els.targetUnit.value = 'MB';
    } else {
      els.targetSize.value = String(kb);
      els.targetUnit.value = 'KB';
    }
    scheduleAutoRecompress();
  });
});

els.dimPresetBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    const dim = Number(btn.dataset.dimPreset);
    els.maxWidth.value = String(dim);
    els.maxHeight.value = String(dim);
    scheduleAutoRecompress();
  });
});

els.dimPercentBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    const item = getSelectedItem();
    if (!item) return;
    const pct = Number(btn.dataset.dimPercent);
    const { w, h } = calcPercentSize(item.width, item.height, pct);
    els.maxWidth.value = String(w);
    els.maxHeight.value = String(h);
    scheduleAutoRecompress();
  });
});

els.qualitySlider.addEventListener('input', () => {
  els.qualityValue.textContent = els.qualitySlider.value;
  scheduleAutoRecompress();
});

els.outputFormat.addEventListener('change', () => {
  updateJpegBgVisibility();
  scheduleAutoRecompress();
});

els.compressBtn.addEventListener('click', compressAll);

els.downloadBtn.addEventListener('click', () => {
  const item = getSelectedItem();
  if (!item?.outputBlob) return;
  const filename = buildOutputFilename(item.file.name, item.outputFormat, els.keepSuffix.checked);
  downloadBlob(item.outputBlob, filename);
});

els.downloadZipBtn.addEventListener('click', async () => {
  const ready = state.items.filter((it) => it.status === 'done' && it.outputBlob);
  if (ready.length === 0) return;

  els.downloadZipBtn.disabled = true;
  els.downloadZipBtn.textContent = 'Gerando ZIP...';

  try {
    const entries = ready.map((it) => ({
      name: buildOutputFilename(it.file.name, it.outputFormat, els.keepSuffix.checked),
      data: it.outputBlob
    }));
    const zipBlob = await createZipBlob(entries);
    downloadBlob(zipBlob, 'pixlim-otimizadas.zip');
    showToast(`ZIP gerado com ${entries.length} imagens!`, 'success');
  } catch (err) {
    showToast(`Erro ao gerar ZIP: ${err?.message || err}`, 'error');
  } finally {
    els.downloadZipBtn.disabled = false;
    els.downloadZipBtn.textContent = 'Baixar tudo em ZIP';
  }
});

els.clearHistoryBtn.addEventListener('click', async () => {
  await clearHistoryEntries();
  await renderHistory();
  showToast('Histórico local limpo.', 'info');
});

// Initialize history & Service Worker
renderHistory();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Ignore SW registration failure in unsupported/non-HTTPS contexts
    });
  });
}
