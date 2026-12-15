import { canvasToBlob, renderImage } from './core/compressor.js';
import { decodeImage, validateImageFile, VIDEO_INPUT_TYPES } from './core/decoder.js';
import { readProjectConfig, readQueryConfig, toRequestedFormat } from './core/project-settings.js';
import { serializePixlimConfig } from './devtools/svg-base64-config.js';
import { calcPercentSize, DEFAULT_MAX_DIMENSION } from './core/resizer.js';
import { ANIMATION_OUTPUTS } from './codecs/formats.js';
import { ADDITIONAL_OUTPUTS } from './core/process-image.js';
import { formatLabel } from './core/converter.js';
import { runCompressionJob, runDecodeJob, runWithConcurrency } from './core/worker-client.js';
import { createZipBlob } from './core/zip.js';
import { bindDeveloperTools } from './ui/developer-tools.js';
import { bindImageAnalysis } from './ui/image-analysis.js';
import { bindPlatformPresets } from './ui/platform-presets.js';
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
  panelPreset: document.getElementById('panel-preset'),
  outputFormatField: document.getElementById('output-format-field'),
  targetSize: document.getElementById('target-size'),
  targetUnit: document.getElementById('target-unit'),
  targetPriority: document.getElementById('target-priority'),
  presetKbBtns: document.querySelectorAll('[data-preset-kb]'),
  maxWidth: document.getElementById('max-width'),
  maxHeight: document.getElementById('max-height'),
  dimPresetBtns: document.querySelectorAll('[data-dim-preset]'),
  dimPercentBtns: document.querySelectorAll('[data-dim-percent]'),
  qualitySlider: document.getElementById('quality-slider'),
  qualityValue: document.getElementById('quality-value'),
  outputFormat: document.getElementById('output-format'),
  effortField: document.getElementById('codec-effort-field'),
  effort: document.getElementById('codec-effort'),
  effortValue: document.getElementById('codec-effort-value'),
  rotation: document.getElementById('rotation'),
  cropRatio: document.getElementById('crop-ratio'),
  imageEffect: document.getElementById('image-effect'),
  watermark: document.getElementById('watermark-text'),
  archiveFormat: document.getElementById('archive-format'),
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

const extendedOptions = document.createElement('optgroup');
extendedOptions.label = 'Outros formatos';
for (const { id, label } of ADDITIONAL_OUTPUTS) {
  extendedOptions.append(new Option(label, id));
}
els.outputFormat.append(extendedOptions);

const comparator = createComparator(els.comparator);

const state = {
  mode: 'target', // 'target' | 'dimension' | 'quality'
  items: [], // Array of { id, file, mimeType, originalUrl, width, height, outputBlob, outputUrl, outputWidth, outputHeight, outputFormat, quality, status, error }
  selectedIndex: 0,
  isProcessing: false,
  isLoading: false,
  pendingFiles: null,
  targetLimits: {},
  configuredQuality: null,
  presetOutputOverride: false,
  recompressAfterJob: false,
  debounceTimer: null
};

const imageAnalysis = bindImageAnalysis({
  inspect: document.getElementById('inspect-image'),
  exportButton: document.getElementById('export-metadata'),
  summary: document.getElementById('image-analysis-summary'),
  palette: document.getElementById('image-palette'),
  getItem: getSelectedItem
});

const selectedPlatformPreset = bindPlatformPresets(els.panelPreset, () => {
  if (state.mode === 'preset') scheduleAutoRecompress();
});

function revokeItemUrls(item) {
  if (item.originalUrl) URL.revokeObjectURL(item.originalUrl);
  if (item.outputUrl) URL.revokeObjectURL(item.outputUrl);
}

function getSelectedItem() {
  return state.items[state.selectedIndex] || null;
}

function readOptions(item) {
  let requestedFormat = els.outputFormat.value;
  if (requestedFormat === 'original') {
    if (item.mimeType === 'image/gif') requestedFormat = 'gif';
    if (VIDEO_INPUT_TYPES.has(item.mimeType)) requestedFormat = 'webp-animation';
  }
  const rotation = Number(els.rotation.value);
  const steps = [];
  if (els.cropRatio.value) steps.push({ op: 'cropToAspectRatio', ratio: els.cropRatio.value });
  if (els.imageEffect.value) steps.push({ op: els.imageEffect.value });
  if (els.watermark.value.trim()) steps.push({ op: 'watermarkText', text: els.watermark.value.trim() });
  const edits = { rotation, steps, effort: Number(els.effort.value) };
  const backgroundColor = els.jpegBgColor.value || '#ffffff';

  if (state.mode === 'preset') {
    const preset = selectedPlatformPreset.value();
    if (state.presetOutputOverride) preset.outputOverride = requestedFormat;
    return { mode: 'preset', options: { preset, originalType: item.mimeType, ...edits } };
  }

  if (state.mode === 'target') {
    const val = Number(els.targetSize.value) || 300;
    const unit = els.targetUnit.value;
    return {
      mode: 'target',
      options: {
        targetBytes: toBytes(val, unit),
        minQuality: Number(els.targetPriority.value),
        maxQuality: state.configuredQuality ?? undefined,
        requestedFormat,
        originalType: item.mimeType,
        maxW: DEFAULT_MAX_DIMENSION,
        maxH: DEFAULT_MAX_DIMENSION,
        ...state.targetLimits,
        backgroundColor,
        ...edits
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
        quality: state.configuredQuality ?? 0.82,
        backgroundColor,
        ...edits
      }
    };
  }

  // quality mode
  const quality = Number(els.qualitySlider.value) / 100;
  return {
    mode: 'quality',
    options: {
      maxW: DEFAULT_MAX_DIMENSION,
      maxH: DEFAULT_MAX_DIMENSION,
      requestedFormat,
      originalType: item.mimeType,
      quality,
      backgroundColor,
      ...edits
    }
  };
}

function updateModeUI(mode) {
  state.mode = mode;
  els.tabBtns.forEach((btn) => {
    const active = btn.dataset.mode === mode;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
    btn.tabIndex = active ? 0 : -1;
  });
  els.panelTarget.hidden = mode !== 'target';
  els.panelDimension.hidden = mode !== 'dimension';
  els.panelQuality.hidden = mode !== 'quality';
  els.panelPreset.hidden = mode !== 'preset';
  els.outputFormatField.hidden = mode === 'preset';
  updateJpegBgVisibility();
  if (mode === 'preset') scheduleAutoRecompress();
}

function updateJpegBgVisibility() {
  const fmt = els.outputFormat.value;
  const item = getSelectedItem();
  const isJpeg = fmt === 'image/jpeg' || fmt === 'mozjpeg' || (fmt === 'original' && item?.mimeType === 'image/jpeg');
  els.jpegBgField.hidden = state.mode === 'preset' || !isJpeg;
  els.effortField.hidden = state.mode === 'preset' || !['avif-wasm', 'avif-lossless', 'webp-lossless', 'jxl'].includes(fmt);
}

function renderSelectedItem() {
  const item = getSelectedItem();
  if (!item) return;

  imageAnalysis.reset();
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
      item.entryCount ? `${item.entryCount} arquivos` : item.dpi ? `${item.dpi} DPI` : item.frameCount ? `${item.frameCount} quadro(s)` : item.codecId
        ? ADDITIONAL_OUTPUTS.find(({ id }) => id === item.codecId).label
        : item.outputFormat === 'image/png'
        ? 'Sem perda (lossless)'
        : `Qualidade ~${Math.round((item.quality ?? 0.8) * 100)}%`;
    els.badgeAfter.textContent = `Depois (${formatBytes(item.outputBlob.size)})`;
    els.downloadBtn.disabled = false;

    if (item.targetMissed) {
      els.honestNotice.hidden = false;
      els.honestNotice.textContent = 'O arquivo ficou acima do tamanho alvo com este formato. Escolha um formato mais compacto ou aumente o limite.';
    } else if (item.outputBlob.size > item.file.size) {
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
  } else {
    els.batchSummary.textContent = `${doneCount} de ${state.items.length} processadas`;
  }

  els.downloadZipBtn.disabled = state.isProcessing || doneCount === 0;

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

async function compressSingleItem(item, { mode, options }) {
  item.status = 'processing';

  try {
    const isAnimation = ANIMATION_OUTPUTS.has(options.requestedFormat);
    const hasAnimationSource = isAnimation && ['image/gif', 'image/png', 'image/apng', 'image/webp'].includes(item.mimeType);
    const isVideo = VIDEO_INPUT_TYPES.has(item.mimeType);
    let capturedFrames;
    if (isVideo && isAnimation) {
      const { captureVideoFrames } = await import('./ui/video-input.js');
      capturedFrames = await captureVideoFrames(item.file, options);
    }
    const decode = item.mimeType === 'image/heic' ? runDecodeJob : decodeImage;
    const bitmap = hasAnimationSource || capturedFrames ? null :
      (await decode(isVideo ? item.originalPreview : item.file)).bitmap;
    const result = await runCompressionJob(bitmap, mode, {
      ...options,
      originalType: isVideo && !isAnimation ? 'image/png' : options.originalType,
      animationFile: hasAnimationSource ? item.file : undefined,
      capturedFrames,
      poster: capturedFrames ? item.originalPreview : undefined
    });

    if (item.outputUrl) URL.revokeObjectURL(item.outputUrl);
    item.outputBlob = result.blob;
    item.outputPreview = result.previewBlob || result.blob;
    item.outputUrl = URL.createObjectURL(item.outputPreview);
    item.outputWidth = result.width;
    item.outputHeight = result.height;
    item.outputFormat = result.format;
    item.quality = result.quality;
    item.codecId = result.codecId;
    item.frameCount = result.frameCount;
    item.entryCount = result.entryCount;
    item.dpi = result.dpi;
    const targetBytes = options.preset?.maxBytes ?? options.targetBytes;
    item.targetMissed = result.format !== 'application/zip' && Boolean(targetBytes && result.size > targetBytes);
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
  if (state.isLoading || state.isProcessing || state.items.length === 0) return;
  const jobs = state.items.map((item) => ({ item, settings: readOptions(item) }));
  state.recompressAfterJob = false;
  state.isProcessing = true;
  els.compressBtn.disabled = true;
  els.downloadZipBtn.disabled = true;

  try {
    await runWithConcurrency(
      jobs,
      async ({ item, settings }) => {
        await compressSingleItem(item, settings);
        renderSelectedItem();
        renderBatchGrid();
      },
      2
    );
    await renderHistory();
    if (state.items.every(({ status }) => status === 'done')) {
      showToast(state.items.length > 1 ? 'Lote comprimido com sucesso!' : 'Imagem otimizada!', 'success');
    }
  } finally {
    state.isProcessing = false;
    els.compressBtn.disabled = false;
    renderBatchGrid();
    if (state.pendingFiles) {
      const files = state.pendingFiles;
      state.pendingFiles = null;
      void handleIncomingFiles(files);
    } else if (state.recompressAfterJob && state.items.length === 1) {
      scheduleAutoRecompress();
    }
  }
}

async function handleIncomingFiles(files) {
  if (state.isProcessing || state.isLoading) {
    state.pendingFiles = files;
    return;
  }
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

  state.isLoading = true;
  els.compressBtn.disabled = true;
  state.items.forEach(revokeItemUrls);
  state.items = [];
  state.selectedIndex = 0;

  for (const { file, mimeType } of limited) {
    let preview = file;
    let width = 0;
    let height = 0;
    try {
      if (VIDEO_INPUT_TYPES.has(mimeType)) {
        const { captureVideoPoster } = await import('./ui/video-input.js');
        ({ width, height, preview } = await captureVideoPoster(file));
      } else {
        const decoded = await (mimeType === 'image/heic' ? runDecodeJob(file) : decodeImage(file));
        try {
          width = decoded.width;
          height = decoded.height;
          if (decoded.needsPreview) {
            preview = await canvasToBlob(renderImage(decoded.bitmap, 1024, 1024), 'image/png');
          }
        } finally {
          decoded.bitmap.close();
        }
      }
    } catch {
      // Fallback dimensions if decode fails early
    }

    state.items.push({
      id: crypto.randomUUID ? crypto.randomUUID() : String(Math.random()),
      file,
      mimeType,
      originalPreview: preview,
      originalUrl: URL.createObjectURL(preview),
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

  if (state.items.some(({ mimeType }) => VIDEO_INPUT_TYPES.has(mimeType)) &&
      !ANIMATION_OUTPUTS.has(els.outputFormat.value)) {
    els.outputFormat.value = 'webp-animation';
  }
  els.dropzone.classList.add('is-compact');
  els.workspace.hidden = false;
  comparator.resetZoom();
  renderSelectedItem();
  renderBatchGrid();

  state.isLoading = false;
  if (state.pendingFiles) {
    const nextFiles = state.pendingFiles;
    state.pendingFiles = null;
    if (await handleIncomingFiles(nextFiles)) return true;
  }
  await compressAll();
  return true;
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
    const name = document.createElement('span');
    const filename = document.createElement('strong');
    filename.textContent = entry.filename;
    name.append(filename, ` (${entry.width}×${entry.height} • ${formatLabel(entry.format)})`);
    const size = document.createElement('span');
    const outputSize = document.createElement('strong');
    outputSize.style.color = 'var(--accent)';
    outputSize.textContent = formatBytes(entry.outputSize);
    size.append(`${formatBytes(entry.originalSize)} → `, outputSize, ` (${-Number(pct)}%)`);
    row.append(name, size);
    els.historyList.appendChild(row);
  });
}

function scheduleAutoRecompress() {
  clearTimeout(state.debounceTimer);
  state.debounceTimer = setTimeout(() => {
    if (state.items.length !== 1) return;
    if (state.isProcessing) {
      state.recompressAfterJob = true;
    } else {
      void compressAll();
    }
  }, 180);
}

function snapshotProject() {
  const budgetPage = Number(document.getElementById('dev-budget-page').value) * 1024;
  const budgetImage = Number(document.getElementById('dev-budget-image').value) * 1024;
  const dimensions = state.mode === 'dimension'
    ? { maxWidth: Number(els.maxWidth.value) || null, maxHeight: Number(els.maxHeight.value) || null }
    : { maxWidth: state.targetLimits.maxW, maxHeight: state.targetLimits.maxH };
  return {
    mode: state.mode,
    format: els.outputFormat.value.replace(/^image\//, ''),
    quality: state.mode === 'dimension' ? (state.configuredQuality ?? 0.82) : Number(els.qualitySlider.value) / 100,
    ...dimensions,
    maxBytes: state.mode === 'target' ? toBytes(els.targetSize.value, els.targetUnit.value) || 300 * 1024 : null,
    ...(state.mode === 'preset' ? selectedPlatformPreset.selection() : {}),
    overridePresetFormat: state.presetOutputOverride,
    rotation: Number(els.rotation.value),
    cropRatio: els.cropRatio.value,
    imageEffect: els.imageEffect.value,
    watermark: els.watermark.value,
    effort: Number(els.effort.value),
    priority: Number(els.targetPriority.value),
    backgroundColor: els.jpegBgColor.value,
    renamePattern: els.keepSuffix.checked ? '{name}-otimizada' : '{name}',
    performanceBudget: { maxPageBytes: budgetPage, maxImageBytes: budgetImage }
  };
}

function applyProject(config) {
  if (config.mode === 'preset' && !selectedPlatformPreset.select(config.preset, config.presetVariant)) {
    throw new Error('O preset da configuração não está disponível neste navegador.');
  }
  els.outputFormat.value = toRequestedFormat(config.format);
  els.qualitySlider.value = String(Math.round(config.quality * 100));
  state.configuredQuality = config.quality;
  els.qualityValue.textContent = els.qualitySlider.value;
  els.maxWidth.value = config.maxWidth ?? '';
  els.maxHeight.value = config.maxHeight ?? '';
  els.targetSize.value = (config.maxBytes ?? 300 * 1024) / 1024;
  els.targetUnit.value = 'KB';
  els.targetPriority.value = Object.values({ balanced: 0.25, quality: 0.5, dimension: 0 }).includes(config.priority)
    ? String(config.priority) : '0.25';
  state.targetLimits = config.mode === 'target'
    ? { maxW: config.maxWidth ?? DEFAULT_MAX_DIMENSION, maxH: config.maxHeight ?? DEFAULT_MAX_DIMENSION }
    : {};
  state.presetOutputOverride = config.overridePresetFormat;
  els.rotation.value = String(config.rotation);
  els.cropRatio.value = config.cropRatio;
  els.imageEffect.value = config.imageEffect;
  els.watermark.value = config.watermark;
  els.effort.value = String(config.effort);
  els.effortValue.value = els.effort.value;
  els.jpegBgColor.value = config.backgroundColor;
  els.keepSuffix.checked = config.renamePattern !== '{name}';
  document.getElementById('dev-budget-page').value = config.performanceBudget.maxPageBytes / 1024;
  document.getElementById('dev-budget-image').value = config.performanceBudget.maxImageBytes / 1024;
  updateModeUI(config.mode);
  if (state.items.length) scheduleAutoRecompress();
}

document.getElementById('export-project-config').addEventListener('click', () => {
  try {
    const blob = new Blob([serializePixlimConfig(snapshotProject())], { type: 'application/json' });
    downloadBlob(blob, '.pixlimrc.json');
  } catch (error) {
    showToast(error.message, 'error');
  }
});

const projectInput = document.getElementById('import-project-config');
projectInput.addEventListener('change', async () => {
  const file = projectInput.files[0];
  projectInput.value = '';
  if (!file) return;
  try {
    if (file.size > 64 * 1024) throw new Error('O arquivo de configuração deve ter até 64 KB.');
    applyProject(readProjectConfig(await file.text()));
    showToast('Configuração carregada.', 'success');
  } catch (error) {
    showToast(error.message, 'error');
  }
});

bindDeveloperTools(document.getElementById('developer-tools'), {
  getSelectedItem,
  getItems: () => state.items
});

document.getElementById('copy-image-bookmarklet').addEventListener('click', async () => {
  try {
    const { makeImageBookmarklet } = await import('./ui/remote-image.js');
    await navigator.clipboard.writeText(makeImageBookmarklet(location.href));
    showToast('Código do favorito copiado.', 'success');
  } catch {
    showToast('A área de transferência não está disponível.', 'error');
  }
});

function applyBookmarkletUrl() {
  const bookmarkletUrl = new URLSearchParams(location.hash.slice(1)).get('image-url');
  if (!bookmarkletUrl) return;
  document.getElementById('remote-source').open = true;
  document.getElementById('remote-source-url').value = bookmarkletUrl;
  history.replaceState(history.state, '', location.pathname + location.search);
}

window.addEventListener('hashchange', applyBookmarkletUrl);
applyBookmarkletUrl();

const remoteForm = document.getElementById('remote-source-form');
const remoteSubmit = remoteForm.querySelector('button');

async function importRemoteUrl(url) {
  if (remoteSubmit.disabled) return;
  remoteSubmit.disabled = true;
  try {
    const { loadRemoteImage } = await import('./ui/remote-image.js');
    const file = await loadRemoteImage(url);
    await handleIncomingFiles([file]);
  } catch (error) {
    showToast(error.message, 'error');
  } finally {
    remoteSubmit.disabled = false;
  }
}

remoteForm.addEventListener('submit', (event) => {
  event.preventDefault();
  void importRemoteUrl(document.getElementById('remote-source-url').value);
});

// Event bindings
initDropzone({
  dropzoneEl: els.dropzone,
  fileInputEl: els.fileInput,
  onFiles: handleIncomingFiles,
  onRemoteUrl: importRemoteUrl
});

els.tabBtns.forEach((btn, index) => {
  btn.tabIndex = btn.dataset.mode === state.mode ? 0 : -1;
  btn.addEventListener('click', () => updateModeUI(btn.dataset.mode));
  btn.addEventListener('keydown', (event) => {
    const last = els.tabBtns.length - 1;
    const destinations = {
      ArrowLeft: index > 0 ? index - 1 : last,
      ArrowRight: index < last ? index + 1 : 0,
      Home: 0, End: last
    };
    if (!Object.hasOwn(destinations, event.key)) return;
    event.preventDefault();
    const next = els.tabBtns[destinations[event.key]];
    updateModeUI(next.dataset.mode);
    next.focus();
  });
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
  state.configuredQuality = Number(els.qualitySlider.value) / 100;
  els.qualityValue.textContent = els.qualitySlider.value;
  scheduleAutoRecompress();
});

els.effort.addEventListener('input', () => {
  els.effortValue.value = els.effort.value;
  scheduleAutoRecompress();
});
els.outputFormat.addEventListener('change', () => {
  updateJpegBgVisibility();
  scheduleAutoRecompress();
});

for (const input of [els.rotation, els.cropRatio, els.imageEffect, els.targetPriority]) {
  input.addEventListener('change', scheduleAutoRecompress);
}
els.watermark.addEventListener('input', scheduleAutoRecompress);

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
  const archive = els.archiveFormat.value;
  els.downloadZipBtn.textContent = 'Gerando arquivo…';

  try {
    const entries = ready.map((it) => ({
      name: buildOutputFilename(it.file.name, it.outputFormat, els.keepSuffix.checked),
      data: it.outputBlob
    }));
    let blob;
    if (archive === 'zip') {
      blob = await createZipBlob(entries);
    } else {
      const { createTar, createTarGz } = await import('./codecs/tar.js');
      const files = await Promise.all(entries.map(async ({ name, data }) => ({
        name, data: new Uint8Array(await data.arrayBuffer())
      })));
      const bytes = archive === 'tar' ? createTar(files) : await createTarGz(files);
      blob = new Blob([bytes], { type: archive === 'tar' ? 'application/x-tar' : 'application/gzip' });
    }
    downloadBlob(blob, `pixlim-otimizadas.${archive}`);
    showToast(`Arquivo gerado com ${entries.length} imagens!`, 'success');
  } catch (err) {
    showToast(`Erro ao gerar o arquivo: ${err?.message || err}`, 'error');
  } finally {
    els.downloadZipBtn.disabled = false;
    els.downloadZipBtn.textContent = 'Baixar lote';
  }
});

els.clearHistoryBtn.addEventListener('click', async () => {
  await clearHistoryEntries();
  await renderHistory();
  showToast('Histórico local limpo.', 'info');
});

try {
  const queryConfig = readQueryConfig(location.search);
  if (queryConfig) applyProject(queryConfig);
} catch (error) {
  showToast(error.message, 'error');
}

// Initialize history & Service Worker
renderHistory();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Ignore SW registration failure in unsupported/non-HTTPS contexts
    });
  });
}
