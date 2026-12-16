import { bindSemantic } from './ui/semantic.js';
import { runSemanticJob } from './core/worker-client.js';
import { bindCodecSettings, codecSettings, showCodecSettings } from './ui/codec-settings.js';
import { createSessionCache } from './core/session-cache.js';
import { bindAdaptive } from './ui/adaptive.js';
import { bindLayout } from './ui/layout.js';
import { bindFraming } from './ui/framing.js';
import { bindEffects } from './ui/effects.js';
import { bindRestoration } from './ui/restoration.js';
import { bindCutoutEditor } from './ui/cutout-editor.js';
import { bindAnnotations } from './ui/annotations.js';
import { bindStampEditor } from './ui/stamp-editor.js';
import { createSessionUrl, releaseSessionUrl, releaseAllSessionUrls } from './utils/session-urls.js';
import { readMetadata } from './analysis/metadata.js';
import { editJpeg, selectTags, shiftExifDate, tagOutput } from './analysis/tag-editor.js';
import { bindComparisonTools } from './ui/comparison-tools.js';
import { bindContextPreview } from './ui/context-preview.js';
import { batchEntries, batchSummaryRows } from './batch/archive-entries.js';
import { createBatchWorkflowRunner, deduplicateBatchByHash, exportBatchSummaryCsv, exportBatchSummaryJson } from './batch/workflow-runner.js';
import { computeBatchTotalTarget, splitIntoMultipartZips } from './batch/zip-splitter.js';
import { createDirectoryWatcher, isFileSystemAccessSupported, pickOutputDirectory, writeFilesToDirectory } from './batch/fs-opfs.js';
import { bindBatchWorkflow } from './ui/batch-workflow.js';
import { bindBatchGrid } from './ui/batch-grid.js';
import { canvasToBlob, renderImage } from './core/compressor.js';
import { decodeImage, validateImageFile, VIDEO_INPUT_TYPES } from './core/decoder.js';
import { readProjectConfig, readQueryConfig, toRequestedFormat } from './core/project-settings.js';
import { serializePixlimConfig } from './devtools/svg-base64-config.js';
import { DEFAULT_MAX_DIMENSION } from './core/resizer.js';
import { ANIMATION_OUTPUTS } from './codecs/formats.js';
import { ADDITIONAL_OUTPUTS } from './core/process-image.js';
import { formatLabel } from './core/converter.js';
import { stopSessionWorkers, runCompressionFile, runCompressionJob, runDecodeJob, runFingerprintJob, runWithConcurrency } from './core/worker-client.js';
import { createZipBlob, zipArchiveSize } from './core/zip.js';
import { bindDeveloperTools } from './ui/developer-tools.js';
import { bindImageAnalysis } from './ui/image-analysis.js';
import { bindPlatformPresets } from './ui/platform-presets.js';
import { initDropzone } from './ui/dropzone.js';
import { createComparator } from './ui/comparator.js';
import { showToast } from './ui/toast.js';
import { calcSavingsPercent, formatBytes, toBytes } from './utils/format-bytes.js';
import { buildOutputFilename, downloadBlob } from './utils/download.js';
import { clearHistoryEntries, getHistoryEntries, saveHistoryEntry } from './utils/history.js';

const MAX_BATCH_FILES = 200;
const batchField = (id) => document.getElementById(`batch-${id}`);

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

const updateContext = bindContextPreview();
const comparator = createComparator(els.comparator);
const comparisonTools = bindComparisonTools(comparator);

const state = {
  mode: 'target', // 'target' | 'dimension' | 'quality'
  items: [], // Array of { id, file, mimeType, originalUrl, width, height, outputBlob, outputUrl, outputWidth, outputHeight, outputFormat, quality, status, error }
  selectedIndex: 0,
  isProcessing: false,
  runner: null,
  exporting: false,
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

const batchGrid = bindBatchGrid(els.batchSection, {
  getItems: () => state.items,
  getActive: getSelectedItem,
  onOpen: (id) => openBatchItem(id),
  onSelectionChange: renderBatchGrid
});

const semantic = bindSemantic(batchGrid, () => state.items, renderHistory);
const workflowSettings = bindBatchWorkflow(batchField('workflow'), () => state.items);

function revokeItemUrls(item) {
  releaseComparisonUrls(item);
  if (item.thumbnailUrl) releaseSessionUrl(item.thumbnailUrl);
}

function releaseComparisonUrls(item) {
  if (item.originalUrl) releaseSessionUrl(item.originalUrl);
  if (item.outputUrl) releaseSessionUrl(item.outputUrl);
  item.originalUrl = item.outputUrl = null;
}

function getSelectedItem() {
  return state.items[state.selectedIndex] || null;
}

function readOptions(item) {
  let requestedFormat = els.outputFormat.value;
  if (requestedFormat === 'original') {
    if (['image/svg+xml','image/vnd.adobe.photoshop'].includes(item.mimeType)) requestedFormat = 'image/png';
    if (item.mimeType === 'image/gif') requestedFormat = 'gif';
    if (VIDEO_INPUT_TYPES.has(item.mimeType)) requestedFormat = 'webp-animation';
  }
  const rotation = Number(els.rotation.value);
  const steps = [];
  if (els.cropRatio.value) steps.push({ op: 'cropToAspectRatio', ratio: els.cropRatio.value });
  if (els.imageEffect.value) steps.push({ op: els.imageEffect.value });
  const edits = { rotation, steps, codecOptions: codecSettings(requestedFormat), effort: Number(els.effort.value) };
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
        layout: layoutEditor.read(),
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
  showCodecSettings(state.mode === 'preset' ? '' : fmt);
  const item = getSelectedItem();
  const isJpeg = fmt === 'image/jpeg' || fmt === 'mozjpeg' || (fmt === 'original' && item?.mimeType === 'image/jpeg');
  els.jpegBgField.hidden = state.mode === 'preset' || !isJpeg;
  document.getElementById('adaptive-panel').hidden = state.mode === 'preset';
  els.effortField.hidden = state.mode === 'preset' || (!document.getElementById('adaptive-wasm').checked && !['avif-wasm', 'avif-lossless', 'webp-lossless', 'jxl'].includes(fmt));
}

function renderSelectedItem() {
  const item = getSelectedItem();
  if (!item) return;

  semantic.display(item);
  imageAnalysis.reset();
  if (!item.originalUrl && item.originalPreview) item.originalUrl = createSessionUrl(item.originalPreview);
  if (!item.outputUrl && item.outputPreview) item.outputUrl = createSessionUrl(item.outputPreview);
  updateContext(item.originalUrl, item.outputUrl);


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
      item.outputs[0]?.reusedSource ? 'Sem recodificação' : item.entryCount ? `${item.entryCount} arquivos` : item.dpi ? `${item.dpi} DPI` : item.frameCount ? `${item.frameCount} quadro(s)` : item.codecId
        ? ADDITIONAL_OUTPUTS.find(({ id }) => id === item.codecId).label
        : item.outputFormat === 'image/png'
        ? 'Sem perda (lossless)'
        : `Qualidade ~${Math.round((item.quality ?? 0.8) * 100)}%`;
    els.badgeAfter.textContent = `Depois (${formatBytes(item.outputBlob.size)})`;
    els.downloadBtn.disabled = item.status !== 'done';
    els.downloadBtn.textContent = item.outputs.some((entry) => entry.unmarked) ? 'Baixar as duas versões' : 'Baixar imagem';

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
    els.statOutputMeta.textContent = item.error || 'Aguardando';
    els.statSavings.textContent = '—';
    els.statQualityInfo.textContent = '—';
    els.badgeAfter.textContent = 'Depois';
    els.downloadBtn.disabled = true;
    els.honestNotice.hidden = true;
  }

  tagField('lossless').disabled = journalism.checked || item.mimeType !== 'image/jpeg';
  comparisonTools.update(item);
  framing.update(item);
  layoutEditor.update();
  adaptiveEditor.update(item);
  restoration.update(item);
  updateColor();
  annotations.update(item);
  cutoutEditor.update(item);
  els.compressBtn.textContent =
    state.items.length > 1 ? `Comprimir Lote (${state.items.length})` : 'Comprimir';
  updateJpegBgVisibility();
}

function renderBatchGrid() {
  els.batchSection.hidden = state.items.length < 2;
  batchField('review').hidden = els.batchSection.hidden;
  if (els.batchSection.hidden) return;

  const done = state.items.filter(({ status }) => status === 'done');
  const errors = state.items.filter(({ status }) => status === 'error').length;
  const pending = state.items.filter(({ status }) => status === 'pending' || status === 'cancelled').length;
  const selected = batchGrid.selected();
  els.batchTitle.textContent = `Lote de imagens (${state.items.length}/${MAX_BATCH_FILES})`;
  const oversized = done.filter(({ targetMissed }) => targetMissed).length;
  const originals = done.reduce((bytes, { file }) => bytes + file.size, 0);
  const primaryBytes = done.reduce((bytes, { outputBlob }) => bytes + outputBlob.size, 0);
  els.batchSummary.textContent = `${done.length} concluídas de ${state.items.length}` +
    (errors ? ` · ${errors} com erro` : '') + (oversized ? ` · ${oversized} acima do alvo` : '') +
    (done.length ? ` · ${formatBytes(originals)} → ${formatBytes(primaryBytes)}` : '');
  els.downloadZipBtn.disabled = state.isProcessing || state.exporting || !done.length;
  const distribution = batchField('distribution');
  const buckets = [0, 0, 0, 0, 0];
  for (const item of done) {
    const ratio = item.outputBlob.size / item.file.size;
    buckets[ratio > 1 ? 0 : ratio > .75 ? 1 : ratio > .5 ? 2 : ratio > .25 ? 3 : 4]++;
  }
  distribution.replaceChildren(...['Aumentou', '0 a <25%', '25 a <50%', '50 a <75%', '75 a 100%'].map((label, i) => {
    const row = document.createElement('label');
    const bar = document.createElement('progress');
    bar.max = done.length || 1;
    bar.value = buckets[i];
    row.append(label, bar, String(buckets[i]));
    return row;
  }));
  els.batchProgress.style.width = `${Math.round((done.length + errors) * 100 / state.items.length)}%`;
  batchField('pause').disabled = !state.runner;
  batchField('pause').textContent = state.runner?.state.paused ? 'Retomar' : 'Pausar';
  batchField('cancel').disabled = !state.runner || state.runner.state.cancelled;
  batchField('retry').disabled = state.isProcessing || !(pending || errors || oversized);
  batchField('remove').disabled = state.isProcessing || !selected.length;
  batchField('priority').disabled = !selected.length;
  batchField('override').disabled = state.isProcessing || !selected.length;
  batchField('clear-overrides').disabled = state.isProcessing || !selected.some((item) => item.settings);
  batchField('deduplicate').disabled = state.isProcessing || state.isLoading;
  batchField('similar').disabled = state.isProcessing || state.isLoading;
  batchField('export-folder').disabled = state.isProcessing || state.exporting || !done.length;
  batchGrid.render();
}

function openBatchItem(id) {
  const index = state.items.findIndex((item) => item.id === id);
  if (index < 0) return;
  const previous = getSelectedItem();
  if (previous && previous.id !== id) releaseComparisonUrls(previous);
  state.selectedIndex = index;
  comparator.resetZoom();
  renderSelectedItem();
  renderBatchGrid();
  const item = getSelectedItem();
  void prepareItemPreview(item).then(() => {
    if (getSelectedItem() === item) renderSelectedItem();
  }).catch(() => {});
}

function prepareItemPreview(item) {
  if (item.previewReady) return Promise.resolve();
  item.previewPromise ??= (async () => {
    if (item.svgImport) {
      const { rasterizeSvg } = await import('./ui/svg-import.js');
      Object.assign(item, await rasterizeSvg(item.file,item.svgImport));
    } else if (VIDEO_INPUT_TYPES.has(item.mimeType)) {
      const { captureVideoPoster } = await import('./ui/video-input.js');
      const info = await captureVideoPoster(item.file);
      Object.assign(item, { width: info.width, height: info.height, originalPreview: info.preview });
    } else {
      const { bitmap, width, height, needsPreview } = await runDecodeJob(item.file);
      try {
        item.width = width;
        item.height = height;
        if (needsPreview) item.originalPreview = await canvasToBlob(renderImage(bitmap, 1024, 1024), 'image/png');
      } finally {
        bitmap.close();
      }
    }
    item.previewReady = true;
    if (item.originalUrl && item.originalPreview !== item.file) {
      releaseSessionUrl(item.originalUrl);
      item.originalUrl = null;
    }
  })().finally(() => { item.previewPromise = null; });
  return item.previewPromise;
}

async function executeImage(item, mode, options, signal) {
  signal.throwIfAborted();
  const run = (kind,opts) => {
    const encode = async () => {
      const result = await executeUncached(item,kind,opts,signal);
      if (opts.journalism || (!opts.adaptive?.reuse && !opts.adaptive?.icc)) return result;
      const { smallerSource, extractSRGB, attachSRGB } = await import('./core/source-preservation.js');
      const output = await smallerSource(item.file,result,opts);
      if (!opts.adaptive.icc || !['image/png','image/jpeg'].includes(output.format)) return output;
      const profile = await extractSRGB(item.file);
      if (!profile) return output;
      const blob = await attachSRGB(output.blob,profile);
      return { ...output, blob, size: blob.size, iccApplied: true };
    };
    return adaptiveEditor.cacheEnabled() && !VIDEO_INPUT_TYPES.has(item.mimeType)
      ? resultCache.run(item.id,kind,opts,encode) : encode();
  };
  const result = await run(mode,options);
  if (!options.capOriginal || result.blob.size <= item.file.size) return result;
  const limited = withByteLimit({ mode,options },item.file.size);
  const retry = await run(limited.mode,limited.options);
  return { ...retry, retried: true };
}

async function executeUncached(item, mode, options, signal) {
  signal.throwIfAborted();
  const isAnimation = ANIMATION_OUTPUTS.has(options.requestedFormat);
  const hasAnimationSource = isAnimation && ['image/gif', 'image/png', 'image/apng', 'image/webp'].includes(item.mimeType);
  const isVideo = VIDEO_INPUT_TYPES.has(item.mimeType);
  if (hasAnimationSource) return runCompressionJob(null, mode, { ...options, animationFile: item.file }, signal);

  if (isVideo) {
    await prepareItemPreview(item);
    if (isAnimation) {
      const { captureVideoFrames } = await import('./ui/video-input.js');
      const capturedFrames = await captureVideoFrames(item.file, { ...options, signal });
      return runCompressionJob(null, mode, { ...options, capturedFrames, poster: item.originalPreview }, signal);
    }
    return runCompressionFile(new File([item.originalPreview], 'quadro.png', { type: 'image/png' }),
      mode, { ...options, originalType: 'image/png' }, signal);
  }
  if (item.svgImport) {
    await prepareItemPreview(item);
    return runCompressionFile(item.originalPreview,mode,{ ...options, originalType: 'image/png' },signal);
  }
  return runCompressionFile(item.file, mode, options, signal);
}

function commitItemOutputs(item, outputs) {
  const primary = outputs[0];
  if (item.outputUrl) releaseSessionUrl(item.outputUrl);
  if (item.thumbnailUrl) releaseSessionUrl(item.thumbnailUrl);
  Object.assign(item, {
    outputs,
    width: item.width || primary.originalWidth || primary.width,
    height: item.height || primary.originalHeight || primary.height,
    sharpness: primary.sharpness,
    outputBlob: primary.blob,
    outputPreview: primary.previewBlob || primary.blob,
    outputUrl: null,
    thumbnailUrl: primary.thumbnail ? createSessionUrl(primary.thumbnail) : null,
    outputWidth: primary.width,
    outputHeight: primary.height,
    outputFormat: primary.format,
    quality: primary.quality,
    codecId: primary.codecId,
    frameCount: primary.frameCount,
    entryCount: primary.entryCount,
    dpi: primary.dpi,
    targetMissed: outputs.some((output) => output.targetMissed),
    status: 'done',
    error: null
  });
}

function withByteLimit(settings, target) {
  if (!target) return settings;
  const { options } = settings;
  if (options.preset) return {
    ...settings,
    options: { ...options, preset: {
      ...options.preset, maxBytes: Math.min(options.preset.maxBytes ?? Infinity, target)
    } }
  };
  return { mode: 'target', options: { ...options, targetBytes: Math.min(options.targetBytes ?? Infinity, target) } };
}

const tagField = (key) => document.getElementById('tag-' + key);
tagField('camera').onchange = () => { tagField('hours').disabled = !tagField('camera').checked; };

const journalism = document.getElementById('journalism-mode');
journalism.addEventListener('change', () => {
  if (state.isProcessing || state.isLoading || state.exporting) {
    journalism.checked = !journalism.checked;
    showToast('Aguarde a tarefa atual ou cancele o processamento.', 'warning');
    return;
  }
  const active = journalism.checked;
  semantic.privacy(active);
  if (active) resultCache.clear();
  for (const key of ['icc','reuse','cache']) document.getElementById('adaptive-' + key).disabled = active;
  for (const field of document.querySelectorAll('#tag-editor input, #tag-editor button')) field.disabled = active;
  tagField('hours').disabled = active || !tagField('camera').checked;
  document.getElementById('tag-editor').hidden = active;
  document.getElementById('signature-panel').hidden = active;
  clearTimeout(state.debounceTimer);
  clearArchiveParts();
  for (const item of state.items) {
    revokeItemUrls(item);
    Object.assign(item, {
      outputBlob: null, outputPreview: null, outputs: [], thumbnailUrl: null,
      outputUrl: null, status: 'pending', error: null, targetMissed: false
    });
  }
  renderSelectedItem();
  renderBatchGrid();
  void compressAll();
});

function readTagPolicy() {
  if (journalism.checked) return { camera: false, credit: false, hours: 0, fields: {} };
  const fields = {};
  for (const key of ['Artist', 'Copyright', 'ImageDescription', 'XPKeywords']) {
    const value = tagField(key).value.trim();
    if (value) fields[key] = value;
  }
  return {
    fields, camera: tagField('camera').checked, credit: tagField('credit').checked,
    hours: tagField('camera').checked ? Math.max(-168, Math.min(168, Number(tagField('hours').value))) : 0
  };
}

tagField('lossless').onclick = async () => {
  const item = getSelectedItem();
  if (!item) return;
  const policy = readTagPolicy();
  try {
    if (!journalism.checked && semantic.mode() === 'iptc') {
      item.semantic ??= await runSemanticJob({ file: item.file });
      policy.iptc = item.semantic.tags;
      semantic.display(item);
    }
    const blob = editJpeg(await item.file.arrayBuffer(), policy);
    downloadBlob(blob, item.file.name.replace(/\.[^.]+$/, '') + '-tags.jpg');
  } catch (error) {
    showToast(error.message, 'error');
  }
};

async function compressAll({ items = state.items } = {}) {
  if (state.isLoading || state.isProcessing || state.exporting || items.length === 0) return;
  const batch = state.items.length > 1;
  const policy = readTagPolicy();
  const privateMode = journalism.checked;
  const indexing = !privateMode && semantic.mode();
  const perturb = document.getElementById('stamp-noise').checked;
  const editor = readStamps();
  const cutoutFor = cutoutEditor.settings();
  const restoreFor = restoration.read();
  const effects = readEffects();
  const adaptive = state.mode === 'preset' ? null : adaptiveEditor.read();
  const capOriginal = state.mode !== 'preset' && adaptiveEditor.cap();
  const extraFormats = batch
    ? ['jpeg', 'webp', 'png', 'avif'].filter((format) => batchField(`extra-${format}`).checked)
      .map((format) => `image/${format}`)
    : [];
  const totalBudget = batch ? readBudget('total-budget') : 0;
  const archiveExpected = els.archiveFormat.value;
  if (totalBudget && archiveExpected !== 'zip') {
    showToast('O alvo total está disponível para a exportação ZIP.', 'warning');
    return;
  }
  const rename = readBatchRename();
  const maxNameBytes = totalBudget ? Math.max(...items.map((item) =>
    new TextEncoder().encode(item.relativePath || item.file.name).length
  )) + (rename.pattern.length + rename.prefix.length + rename.suffix.length + rename.replace.length * 4) * 4 + 24 : 0;
  const target = totalBudget
    ? computeBatchTotalTarget(state.items.length * (1 + extraFormats.length + Number(editor.dual)), totalBudget, maxNameBytes).perImageTargetBytes
    : null;
  if (totalBudget && !target) {
    showToast('O orçamento é pequeno demais para os cabeçalhos do ZIP. Aumente o limite.', 'warning');
    return;
  }
  const jobs = new Map(items.map((item) => [item.id, {
    item, frameSteps: framing.read(item), settings: withByteLimit(item.settings ?? workflowSettings(item) ?? readOptions(item), target)
  }]));
  const historyWrites = [];
  const runner = createBatchWorkflowRunner({
    stepHandlers: {
      async encode(_state, _step, entry, signal) {
        const { item, settings, frameSteps } = jobs.get(entry.id);
        item.status = 'processing';
        if (getSelectedItem() === item) els.downloadBtn.disabled = true;
        renderBatchGrid();
        const stamps = await editor.resolve(item, state.items.indexOf(item) + 1, privateMode);
        const opts = { ...settings.options, adaptive, capOriginal, steps: [...frameSteps, ...(settings.options.steps ?? []), ...effects], ...restoreFor(item), cutout: cutoutFor(item), thumbnail: batch, stamps: [...stamps, ...(item.annotations || [])] };
        if (privateMode || perturb) {
          opts.journalism = true;
          opts.steps = [...(opts.steps ?? []), { op: 'privacyNoise' }];
        }
        const first = await executeImage(item, settings.mode, opts, signal);
        const outputs = [first];
        for (const format of extraFormats) {
          if (outputs.some((output) => output.format === format)) continue;
          const alternatePreset = opts.preset ? {
            ...opts.preset, pack: false, outputOverride: format, progressive: false
          } : undefined;
          const alternate = withByteLimit({ mode: settings.mode, options: {
            ...opts, requestedFormat: format, thumbnail: false, preset: alternatePreset
          } }, target);
          const output = await executeImage(item, alternate.mode, alternate.options, signal);
          const limit = alternate.options.preset?.maxBytes ?? alternate.options.targetBytes;
          output.targetMissed = Boolean(limit && output.blob.size > limit);
          if (!outputs.some(({ format }) => format === output.format)) outputs.push(output);
        }
        if (editor.dual && stamps.length) {
          const plain = await executeImage(item, settings.mode, { ...opts, stamps: item.annotations || [], thumbnail: false }, signal);
          plain.unmarked = true;
          const limit = opts.preset?.maxBytes ?? opts.targetBytes;
          plain.targetMissed = Boolean(limit && plain.blob.size > limit);
          outputs.push(plain);
        }
        if (indexing && !item.semantic) {
          const file = item.svgImport || VIDEO_INPUT_TYPES.has(item.mimeType) ? item.originalPreview : item.file;
          item.semantic = await runSemanticJob({ file }, signal);
        }
        const keywords = indexing === 'iptc' ? item.semantic.tags : [];
        if (keywords.length || policy.camera || policy.credit || Object.keys(policy.fields).length) {
          const source = policy.camera || policy.credit ? readMetadata(await item.file.arrayBuffer()).exif : {};
          const tags = { ...selectTags(source, policy), iptc: keywords };
          for (const output of outputs) {
            await tagOutput(output, tags);
            const limit = opts.preset?.maxBytes ?? opts.targetBytes;
            if (limit && output.blob.size > limit) output.targetMissed = true;
          }
        }
        signal.throwIfAborted();
        if (capOriginal && outputs.some(output => output.blob.size > item.file.size)) {
          throw new Error('Não foi possível manter o arquivo abaixo do tamanho original com estes ajustes.');
        }
        item.dateShift = policy.hours;
        const cap = opts.preset?.maxBytes ?? opts.targetBytes;
        first.targetMissed = first.format !== 'application/zip' && Boolean(cap && first.blob.size > cap);
        const currentFrame = framing.read(item)[0];
        if (currentFrame?.privacy && (!frameSteps[0]?.privacy || currentFrame.orientation !== frameSteps[0].orientation)) {
          throw new Error('Pixelização ou orientação alterada durante o processamento. Comprima novamente.');
        }
        item.facePrivacy = Boolean(frameSteps[0]?.privacy);
        item.processedOrientation = frameSteps[0]?.orientation;
        commitItemOutputs(item, outputs);
        if (first.fallbackUsed) showToast('AVIF indisponível. A saída foi convertida para WebP.', 'warning');
        if (!privateMode) historyWrites.push(saveHistoryEntry({
          semantic: indexing ? item.semantic : undefined,
          filename: buildOutputFilename(item.file.name, item.outputFormat, els.keepSuffix.checked),
          originalSize: item.file.size, outputSize: item.outputBlob.size, format: item.outputFormat,
          width: item.outputWidth, height: item.outputHeight, timestamp: Date.now()
        }));
        return { data: first.blob, outputSize: first.blob.size, width: first.width, height: first.height, format: first.format };
      }
    }
  });
  runner.enqueue(items.map((item) => ({ id: item.id, name: item.file.name, originalSize: item.file.size })));
  state.runner = runner;
  clearArchiveParts();
  state.recompressAfterJob = false;
  state.isProcessing = true;
  els.compressBtn.disabled = true;
  const finishEstimate = adaptiveEditor.estimate(items);
  renderBatchGrid();

  try {
    const report = await runner.run({ onProgress({ item: execution }) {
      const { item } = jobs.get(execution.id);
      if (execution.status !== 'done') {
        item.status = execution.status;
        item.error = execution.error;
        if (items.length === 1 && execution.status === 'error') showToast(item.error, 'error');
      }
      if (getSelectedItem() === item) renderSelectedItem();
      renderBatchGrid();
    } });
    if (report.cancelled) {
      for (const { id, status } of runner.getQueue()) {
        if (status === 'pending') jobs.get(id).item.status = 'cancelled';
      }
    } else {
      const errors = report.results.filter(({ status }) => status === 'error').length;
      if (errors && items.length > 1) showToast(`${errors} arquivos apresentaram erro.`, 'warning');
      else if (!errors) {
        showToast(batch ? 'Lote processado.' : 'Imagem otimizada!', 'success');
        if (batch && batchField('notification').checked && globalThis.Notification?.permission === 'granted') {
          const registration = await navigator.serviceWorker?.getRegistration();
          await registration?.showNotification('Pixlim', { body: `${items.length} arquivos processados.` }).catch(() => {});
        }
      }
    }
    await Promise.allSettled(historyWrites);
    await renderHistory();
  } finally {
    finishEstimate();
    state.runner = null;
    state.isProcessing = false;
    els.compressBtn.disabled = false;
    renderSelectedItem();
    renderBatchGrid();
    if (state.pendingFiles) {
      runPendingImport();
    } else if (state.recompressAfterJob && state.items.length === 1) {
      scheduleAutoRecompress();
    }
  }
}

function makeBatchItem(file, mimeType, path, watchKey) {
  return {
    id: crypto.randomUUID ? crypto.randomUUID() : String(Math.random()),
    file, mimeType, watchKey, relativePath: path || file.webkitRelativePath || file.name,
    originalUrl: null, originalPreview: VIDEO_INPUT_TYPES.has(mimeType) ? null : file,
    width: 0, height: 0, outputBlob: null, outputs: [],
    outputUrl: null, thumbnailUrl: null, outputWidth: 0, outputHeight: 0, outputFormat: '',
    status: 'pending', error: null
  };
}

async function handleIncomingFiles(files, append = document.getElementById('append-batch').checked) {
  if (state.isProcessing || state.isLoading || state.exporting) {
    state.pendingFiles = {
      files: append && state.pendingFiles ? [...state.pendingFiles.files, ...files] : files,
      append: append && (state.pendingFiles?.append ?? true)
    };
    return;
  }
  const valid = [];
  for (const entry of files) {
    const file = entry.file || entry;
    if ((file.type === 'image/svg+xml' || /\.svg$/i.test(file.name)) && file.size <= 50*1024*1024) {
      const item = makeBatchItem(file,'image/svg+xml',entry.relativePath,entry.watchKey);
      item.originalPreview = null;
      item.svgImport = { dpi: Number(document.getElementById('svg-dpi').value),
        scale: Math.max(1,Math.min(1600,Number(document.getElementById('svg-scale').value) || 100)) };
      valid.push(item);
      continue;
    }
    const check = validateImageFile(file);
    if (check.valid) valid.push(makeBatchItem(file, check.mimeType, entry.relativePath, entry.watchKey));
    else if (files.length === 1) showToast(check.error, 'error');
  }
  if (files.length > 1 && valid.length < files.length) {
    showToast(`${files.length - valid.length} arquivos incompatíveis ou acima do limite foram ignorados.`, 'warning');
  }
  if (!valid.length) return;

  const active = getSelectedItem();
  const replacementKeys = new Set(valid.map(({ watchKey }) => watchKey).filter(Boolean));
  const oldItems = append ? state.items.filter(({ watchKey }) => !replacementKeys.has(watchKey)) : [];
  const capacity = MAX_BATCH_FILES - oldItems.length;
  const added = valid.slice(0, capacity);
  if (added.length < valid.length) showToast(`O lote tem capacidade para ${MAX_BATCH_FILES} arquivos.`, 'warning');
  if (!added.length) return;

  if (!append) {
    state.items.forEach(revokeItemUrls);
    state.items = added;
    state.selectedIndex = 0;
  } else {
    const replacementIds = new Set(added.map(({ watchKey }) => watchKey).filter(Boolean));
    state.items = state.items.filter((item) => {
      if (!replacementIds.has(item.watchKey)) return true;
      revokeItemUrls(item);
      return false;
    });
    state.items.push(...added);
    state.selectedIndex = Math.max(0, state.items.indexOf(active));
  }
  clearArchiveParts();
  if (state.items.some(({ mimeType }) => VIDEO_INPUT_TYPES.has(mimeType)) &&
      !ANIMATION_OUTPUTS.has(els.outputFormat.value)) els.outputFormat.value = 'webp-animation';
  els.dropzone.classList.add('is-compact');
  els.workspace.hidden = false;
  openBatchItem(getSelectedItem().id);
  await compressAll({ items: added });
  return true;
}

async function renderHistory() {
  const entries = await getHistoryEntries();
  if (!entries.length) {
    els.historySection.hidden = true;
    return 0;
  }
  els.historySection.hidden = false;
  els.historyList.innerHTML = '';

  const matches = semantic.filter(entries);
  matches.slice(0, matches === entries ? 8 : matches.length).forEach((entry) => {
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
    if (entry.semantic?.tags.length) name.append(' · ' + entry.semantic.tags.join(', '));
    row.append(name, size);
    els.historyList.appendChild(row);
  });
  return matches.length;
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
    layout: state.mode === 'dimension' ? layoutEditor.read() : null,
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
  layoutEditor.load(config.layout);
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
    if (layoutEditor.read()?.background === 'texture') showToast('Selecione a textura local novamente.', 'warning');
    else showToast('Configuração carregada.', 'success');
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
    const kind = document.getElementById('size-kind');
    kind.value = 'percent';
    kind.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('size-value').value = btn.dataset.dimPercent;
    layoutEditor.update();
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
const { read: readEffects, updateColor } = bindEffects(scheduleAutoRecompress, getSelectedItem);
bindCodecSettings(() => state.items,scheduleAutoRecompress);
const resultCache = createSessionCache();
const adaptiveEditor = bindAdaptive(getSelectedItem, () => {
  updateJpegBgVisibility();
  scheduleAutoRecompress();
}, resultCache);
const layoutEditor = bindLayout(getSelectedItem, () => state.items, scheduleAutoRecompress);
const framing = bindFraming(() => state.items, () => {
  let invalidated = false;
  for (const item of state.items) {
    const frame = framing.read(item)[0];
    if (!item.outputBlob || !frame?.privacy || (item.facePrivacy && item.processedOrientation === frame.orientation)) continue;
    if (item.outputUrl) releaseSessionUrl(item.outputUrl);
    if (item.thumbnailUrl) releaseSessionUrl(item.thumbnailUrl);
    Object.assign(item, {
      status: 'pending', outputBlob: null, outputPreview: null, outputs: [],
      outputUrl: null, thumbnailUrl: null, error: null
    });
    invalidated = true;
  }
  if (invalidated) {
    clearArchiveParts();
    renderSelectedItem();
    renderBatchGrid();
  }
  scheduleAutoRecompress();
});
const restoration = bindRestoration(scheduleAutoRecompress);
const cutoutEditor = bindCutoutEditor({
  getItems: () => state.items,
  getOptions: item => {
    const options = (item.settings ?? workflowSettings(item) ?? readOptions(item)).options;
    return { ...options, steps: [...framing.read(item), ...(options.steps ?? [])] };
  },
  onChange: scheduleAutoRecompress
});
const readStamps = bindStampEditor(scheduleAutoRecompress);
const annotations = bindAnnotations(getSelectedItem, scheduleAutoRecompress);
document.getElementById('stamp-noise').onchange = scheduleAutoRecompress;

els.compressBtn.addEventListener('click', () => {
  clearTimeout(state.debounceTimer);
  void compressAll();
});

els.downloadBtn.addEventListener('click', async () => {
  const item = getSelectedItem();
  if (!item?.outputBlob) return;
  const filename = journalism.checked
    ? buildOutputFilename('imagem', item.outputFormat, false)
    : buildOutputFilename(item.file.name, item.outputFormat, els.keepSuffix.checked);
  const plain = item.outputs.find((entry) => entry.unmarked);
  if (plain) {
    const zip = await createZipBlob([
      { name: filename.replace(/(\.[^.]+)$/, '-com-marca$1'), data: item.outputBlob },
      { name: filename.replace(/(\.[^.]+)$/, '-sem-marca$1'), data: plain.blob }
    ]);
    downloadBlob(zip, filename.replace(/\.[^.]+$/, '-versoes.zip'));
  } else downloadBlob(item.outputBlob, filename);
});

function clearArchiveParts() {
  const container = batchField('parts');
  for (const link of container.querySelectorAll('[download]')) releaseSessionUrl(link.href);
  container.replaceChildren();
}

function readBudget(name) {
  const mb = Number(batchField(name).value);
  return Number.isFinite(mb) && mb > 0 && mb <= 4095 ? Math.round(mb * 1024 * 1024) : 0;
}

function readBatchRename() {
  return {
    pattern: batchField('rename-pattern').value.trim(),
    seqStart: Math.max(0, Math.min(1000000, Math.floor(Number(batchField('sequence').value)) || 0)),
    prefix: batchField('prefix').value,
    suffix: batchField('suffix').value,
    find: batchField('find').value,
    replace: batchField('replace').value,
    lowercase: batchField('lowercase').checked,
    slugify: batchField('slug').checked
  };
}

async function getBatchEntries() {
  if (journalism.checked) {
    return batchEntries(state.items, { rename: { pattern: 'imagem-{seq}' }, keepSuffix: false, anonymous: true });
  }
  const rename = readBatchRename();
  const items = state.items.slice();
  if (/\{(data|camera)\}/.test(rename.pattern)) {
    for (const item of items) {
      if (item.capture) continue;
      try {
        const { exif } = readMetadata(await item.file.arrayBuffer());
        item.capture = { camera: exif.Model || exif.Make, date: exif.DateTimeOriginal || exif.DateTime };
      } catch {
        item.capture = {};
      }
    }
    for (const item of items) {
      const date = shiftExifDate(item.capture.date, item.dateShift);
      item.captureDate = date?.slice(0, 10).replaceAll(':', '-');
    }
  }
  return batchEntries(items, { rename, keepSuffix: els.keepSuffix.checked });
}

function runPendingImport() {
  if (!state.pendingFiles || state.isProcessing || state.isLoading || state.exporting) return;
  const { files, append } = state.pendingFiles;
  state.pendingFiles = null;
  void handleIncomingFiles(files, append);
}

document.getElementById('folder-input').addEventListener('change', (event) => {
  const files = Array.from(event.target.files);
  event.target.value = '';
  if (files.length) void handleIncomingFiles(files);
});

batchField('pause').addEventListener('click', () => {
  if (!state.runner) return;
  if (state.runner.state.paused) state.runner.resume();
  else state.runner.pause();
  renderBatchGrid();
});
batchField('cancel').addEventListener('click', () => {
  state.runner?.cancel();
  renderBatchGrid();
});
batchField('retry').addEventListener('click', () => {
  void compressAll({ items: state.items.filter((item) => item.status !== 'done' || item.targetMissed) });
});

function removeBatchItems(items) {
  const removed = new Set(items.map(({ id }) => id));
  const active = getSelectedItem();
  for (const item of items) revokeItemUrls(item);
  state.items = state.items.filter(({ id }) => !removed.has(id));
  state.selectedIndex = Math.max(0, state.items.indexOf(active));
  if (!state.items.length) {
    els.workspace.hidden = true;
    els.dropzone.classList.remove('is-compact');
    updateContext(null, null);
    imageAnalysis.reset();
    cutoutEditor.update(null);
    framing.update(null);
    restoration.update(null);
    updateColor();
    annotations.update(null);
    comparisonTools.update(null);
  } else {
    openBatchItem(getSelectedItem().id);
  }
  clearArchiveParts();
  renderBatchGrid();
}

batchField('remove').addEventListener('click', () => removeBatchItems(batchGrid.selected()));
batchField('priority').addEventListener('click', () => {
  const active = getSelectedItem();
  const items = batchGrid.selected();
  const picked = new Set(items);
  for (const item of [...items].reverse()) state.runner?.prioritize(item.id);
  state.items = [...items, ...state.items.filter((item) => !picked.has(item))];
  state.selectedIndex = Math.max(0, state.items.indexOf(active));
  renderBatchGrid();
});
batchField('override').addEventListener('click', () => {
  const items = batchGrid.selected();
  for (const item of items) item.settings = readOptions(item);
  showToast(`Ajustes individuais salvos em ${items.length} arquivos.`, 'success');
  renderBatchGrid();
});
batchField('clear-overrides').addEventListener('click', () => {
  for (const item of batchGrid.selected()) item.settings = undefined;
  renderBatchGrid();
});
batchField('deduplicate').addEventListener('click', async () => {
  if (state.isLoading || state.isProcessing) return;
  state.isLoading = true;
  els.compressBtn.disabled = true;
  renderBatchGrid();
  try {
    const { duplicates } = await deduplicateBatchByHash(state.items.map((item) => ({
      name: item.relativePath || item.file.name, data: item.file, item
    })));
    removeBatchItems(duplicates.map(({ item }) => item.item));
    showToast(`${duplicates.length} duplicatas encontradas.`, 'success');
  } catch (error) {
    showToast(error.message, 'error');
  } finally {
    state.isLoading = false;
    els.compressBtn.disabled = false;
    renderBatchGrid();
    runPendingImport();
  }
});
batchField('similar').addEventListener('click', async () => {
  if (state.isLoading || state.isProcessing) return;
  state.isLoading = true;
  els.compressBtn.disabled = true;
  renderBatchGrid();
  const active = getSelectedItem();
  try {
    const { groupSimilarImages } = await import('./batch/similarity.js');
    await runWithConcurrency(state.items, async (item) => {
      if (item.fingerprint || VIDEO_INPUT_TYPES.has(item.mimeType)) return;
      try { item.fingerprint = await runFingerprintJob(item.file); } catch { /* Keep unsupported items ungrouped. */ }
    }, 4);
    const groups = groupSimilarImages(state.items);
    state.items = groups.flat();
    state.selectedIndex = Math.max(0, state.items.indexOf(active));
    let sequence = 0;
    for (const group of groups) {
      const label = group.length > 1 ? ++sequence : null;
      for (const item of group) item.visualGroup = label;
    }
    showToast(`${sequence} grupos aproximados encontrados.`, 'success');
  } finally {
    state.isLoading = false;
    els.compressBtn.disabled = false;
    renderBatchGrid();
    runPendingImport();
  }
});

let watchedFolder;
const watchButton = document.getElementById('watch-folder');
const watchStatus = document.getElementById('watch-folder-status');
watchButton.hidden = !isFileSystemAccessSupported();
watchButton.addEventListener('click', async () => {
  if (watchedFolder) {
    watchedFolder.stop();
    watchedFolder = null;
    watchButton.textContent = 'Monitorar pasta';
    watchStatus.textContent = 'Monitoramento encerrado.';
    return;
  }
  watchButton.disabled = true;
  try {
    const folder = await pickOutputDirectory({ mode: 'read' });
    const id = crypto.randomUUID();
    const watcher = createDirectoryWatcher(folder, {
      extensions: ['jpeg', 'jpg', 'png', 'webp', 'avif', 'gif', 'bmp', 'apng', 'jxl', 'heic', 'heif', 'tif', 'tiff', 'qoi', 'tga', 'ppm', 'pgm', 'pbm', 'ico', 'cur'],
      onNewFiles: async (entries) => {
        if (watchedFolder !== watcher) return;
        await handleIncomingFiles(entries.map((entry) => ({
          ...entry, relativePath: `${folder.name}/${entry.relativePath}`, watchKey: `${id}/${entry.relativePath}`
        })), true);
      },
      onError: (error) => { watchStatus.textContent = error.message; }
    });
    watchedFolder = watcher;
    watchButton.textContent = 'Parar monitoramento';
    watchStatus.textContent = `Monitorando ${folder.name}.`;
    watcher.start();
    void watcher.scanOnce().catch((error) => { watchStatus.textContent = error.message; });
  } catch (error) {
    if (error.name !== 'AbortError') watchStatus.textContent = error.message;
  } finally {
    watchButton.disabled = false;
  }
});

batchField('notification').closest('label').hidden = !globalThis.Notification;
batchField('notification').addEventListener('change', async (event) => {
  if (event.target.checked && await Notification.requestPermission() !== 'granted') event.target.checked = false;
});
batchField('export-folder').hidden = !isFileSystemAccessSupported();
batchField('export-folder').addEventListener('click', async () => {
  if (state.exporting) return;
  state.exporting = true;
  renderBatchGrid();
  try {
    const destination = await pickOutputDirectory();
    const entries = await getBatchEntries();
    const name = `pixlim-${new Date().toISOString().replace(/[:.]/g, '-')}-${crypto.randomUUID().slice(0, 8)}`;
    const folder = await destination.getDirectoryHandle(name, { create: true });
    const written = await writeFilesToDirectory(folder, entries);
    showToast(`${written.length} arquivos salvos na pasta ${name}.`, 'success');
  } catch (error) {
    if (error.name !== 'AbortError') showToast(error.message, 'error');
  } finally {
    state.exporting = false;
    renderBatchGrid();
    runPendingImport();
  }
});

for (const [format, exportSummary] of [['csv', exportBatchSummaryCsv], ['json', exportBatchSummaryJson]]) {
  batchField(`summary-${format}`).addEventListener('click', async () => {
    const rows = batchSummaryRows(state.items, await getBatchEntries());
    downloadBlob(new Blob([exportSummary(rows)], { type: format === 'json' ? 'application/json' : 'text/csv' }),
      `pixlim-lote.${format}`);
  });
}

els.downloadZipBtn.addEventListener('click', async () => {
  if (state.exporting) return;
  const archive = els.archiveFormat.value;
  const totalBudget = readBudget('total-budget');
  const partBudget = readBudget('part-budget');

  state.exporting = true;
  renderBatchGrid();
  const partsElement = batchField('parts');
  clearArchiveParts();
  els.downloadZipBtn.textContent = 'Gerando arquivo…';
  try {
    const entries = await getBatchEntries();
    if (!entries.length) return;
    if (archive === 'zip' && totalBudget && zipArchiveSize(entries) > totalBudget) {
      throw new Error('O ZIP excede o orçamento total. Reprocesse todo o lote com um alvo menor por imagem ou aumente o orçamento.');
    }
    if (archive === 'zip' && partBudget) {
      const parts = await splitIntoMultipartZips(entries, { maxPartBytes: partBudget });
      for (const part of parts) {
        const control = document.createElement(part.oversizedSingleFile ? 'span' : 'a');
        control.className = 'chip-btn';
        control.textContent = `Parte ${part.partNumber} · ${formatBytes(part.size)}`;
        if (part.oversizedSingleFile) {
          control.textContent += ' · acima do limite';
        } else {
          control.href = createSessionUrl(part.blob);
          control.download = part.fileName;
        }
        partsElement.append(control);
      }
      return;
    }
    let blob;
    if (archive === 'zip') {
      blob = await createZipBlob(entries);
    } else {
      const { createTar, createTarGz } = await import('./codecs/tar.js');
      const files = [];
      for (const { name, data } of entries) files.push({ name, data: new Uint8Array(await data.arrayBuffer()), mtime: journalism.checked ? 0 : undefined });
      const bytes = archive === 'tar' ? createTar(files) : await createTarGz(files);
      blob = new Blob([bytes], { type: archive === 'tar' ? 'application/x-tar' : 'application/gzip' });
    }
    downloadBlob(blob, `pixlim-otimizadas.${archive}`);
    showToast(`Arquivo gerado com ${entries.length} arquivos.`, 'success');
  } catch (err) {
    showToast(`Erro ao gerar o arquivo: ${err.message}`, 'error');
  } finally {
    state.exporting = false;
    els.downloadZipBtn.textContent = 'Baixar lote';
    renderBatchGrid();
    runPendingImport();
  }
});

document.getElementById('clear-session').addEventListener('click', () => {
  clearTimeout(state.debounceTimer);
  state.pendingFiles = null;
  state.recompressAfterJob = false;
  watchedFolder?.stop();
  watchedFolder = null;
  state.runner?.cancel();
  resultCache.clear();
  stopSessionWorkers();
  clearArchiveParts();
  for (const item of state.items) revokeItemUrls(item);
  state.items = [];
  imageAnalysis.reset();
  comparisonTools.update(null);
  updateContext(null, null);
  releaseAllSessionUrls();
  for (const input of document.querySelectorAll('input[type=file], textarea, input[type=text], input[type=url], input:not([type])')) {
    input.value = '';
  }
  for (const canvas of document.querySelectorAll('canvas')) canvas.width = 0;
  els.workspace.hidden = true;
  // Discard pending decoders, module closures and private form state in this document.
  location.reload();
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
