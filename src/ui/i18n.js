const STORAGE_KEY = 'pixlim.locale';
const RTL_LANGS = new Set(['ar', 'he', 'fa', 'ur', 'yi', 'ps', 'sd', 'ug']);

/**
 * Metadata for built-in supported locales.
 */
export const SUPPORTED_LOCALES = [
  { code: 'pt-BR', name: 'Portuguese (Brazil)', nativeName: 'Português (BR)', rtl: false },
  { code: 'en', name: 'English', nativeName: 'English', rtl: false },
  { code: 'es', name: 'Spanish', nativeName: 'Español', rtl: false },
  { code: 'fr', name: 'French', nativeName: 'Français', rtl: false },
  { code: 'de', name: 'German', nativeName: 'Deutsch', rtl: false },
  { code: 'ja', name: 'Japanese', nativeName: '日本語', rtl: false },
];

const dictionaries = {
  'pt-BR': {
    'app.title': 'Pixlim',
    'app.tagline': 'Compressor e conversor de imagens 100% local no navegador',
    'dropzone.title': 'Arraste suas imagens aqui',
    'dropzone.subtitle': 'ou clique para selecionar arquivos (JPEG, PNG, WebP, AVIF)',
    'dropzone.pasteHint': 'Dica: pressione Ctrl+V para colar da área de transferência',
    'action.compress': 'Comprimir',
    'action.download': 'Baixar',
    'action.downloadZip': 'Baixar tudo (.zip)',
    'action.copy': 'Copiar imagem',
    'action.reset': 'Resetar ajustes',
    'action.undo': 'Desfazer',
    'action.redo': 'Refazer',
    'action.cancel': 'Cancelar',
    'action.rotate': 'Rotacionar 90°',
    'action.crop': 'Recortar',
    'settings.format': 'Formato de saída',
    'settings.quality': 'Qualidade',
    'settings.targetSize': 'Tamanho alvo',
    'settings.resize': 'Redimensionar',
    'settings.stripExif': 'Remover metadados EXIF',
    'settings.advanced': 'Opções avançadas',
    'status.processing': 'Processando {count} imagem(ns)...',
    'status.done': 'Concluído! Economia de {percent}%',
    'status.error': 'Erro ao processar arquivo',
    'status.offline': 'Modo offline ativo',
    'quality.excellent': 'Excelente',
    'quality.good': 'Bom',
    'quality.aggressive': 'Agressivo',
    'theme.dark': 'Escuro',
    'theme.light': 'Claro',
    'theme.oled': 'OLED Preto Puro',
    'theme.highContrast': 'Alto Contraste',
    'a11y.shortcuts': 'Atalhos de teclado',
    'a11y.commandPalette': 'Paleta de comandos',
    'a11y.searchCommands': 'Buscar comandos ou presets...',
    'privacy.offlineNotice': 'Suas imagens nunca saem do seu dispositivo.',
    'error.unsupportedFormat': 'Formato não suportado: {format}',
    'error.fileTooLarge': 'Arquivo excede o limite de {limit}',
  },
  en: {
    'app.title': 'Pixlim',
    'app.tagline': '100% local in-browser image compressor and converter',
    'dropzone.title': 'Drop your images here',
    'dropzone.subtitle': 'or click to browse files (JPEG, PNG, WebP, AVIF)',
    'dropzone.pasteHint': 'Tip: press Ctrl+V to paste from clipboard',
    'action.compress': 'Compress',
    'action.download': 'Download',
    'action.downloadZip': 'Download all (.zip)',
    'action.copy': 'Copy image',
    'action.reset': 'Reset settings',
    'action.undo': 'Undo',
    'action.redo': 'Redo',
    'action.cancel': 'Cancel',
    'action.rotate': 'Rotate 90°',
    'action.crop': 'Crop',
    'settings.format': 'Output format',
    'settings.quality': 'Quality',
    'settings.targetSize': 'Target size',
    'settings.resize': 'Resize',
    'settings.stripExif': 'Strip EXIF metadata',
    'settings.advanced': 'Advanced options',
    'status.processing': 'Processing {count} image(s)...',
    'status.done': 'Done! Saved {percent}%',
    'status.error': 'Failed to process file',
    'status.offline': 'Offline mode active',
    'quality.excellent': 'Excellent',
    'quality.good': 'Good',
    'quality.aggressive': 'Aggressive',
    'theme.dark': 'Dark',
    'theme.light': 'Light',
    'theme.oled': 'OLED Pure Black',
    'theme.highContrast': 'High Contrast',
    'a11y.shortcuts': 'Keyboard shortcuts',
    'a11y.commandPalette': 'Command palette',
    'a11y.searchCommands': 'Search commands or presets...',
    'privacy.offlineNotice': 'Your images never leave your device.',
    'error.unsupportedFormat': 'Unsupported format: {format}',
    'error.fileTooLarge': 'File exceeds the {limit} limit',
  },
  es: {
    'app.title': 'Pixlim',
    'app.tagline': 'Compresor y conversor de imágenes 100% local en el navegador',
    'dropzone.title': 'Arrastra tus imágenes aquí',
    'dropzone.subtitle': 'o haz clic para seleccionar archivos (JPEG, PNG, WebP, AVIF)',
    'dropzone.pasteHint': 'Consejo: pulsa Ctrl+V para pegar desde el portapapeles',
    'action.compress': 'Comprimir',
    'action.download': 'Descargar',
    'action.downloadZip': 'Descargar todo (.zip)',
    'action.copy': 'Copiar imagen',
    'action.reset': 'Restablecer ajustes',
    'action.undo': 'Deshacer',
    'action.redo': 'Rehacer',
    'action.cancel': 'Cancelar',
    'action.rotate': 'Rotar 90°',
    'action.crop': 'Recortar',
    'settings.format': 'Formato de salida',
    'settings.quality': 'Calidad',
    'settings.targetSize': 'Tamaño objetivo',
    'settings.resize': 'Redimensionar',
    'settings.stripExif': 'Eliminar metadatos EXIF',
    'settings.advanced': 'Opciones avanzadas',
    'status.processing': 'Procesando {count} imagen(es)...',
    'status.done': '¡Listo! Ahorro del {percent}%',
    'status.error': 'Error al procesar el archivo',
    'status.offline': 'Modo sin conexión activo',
    'quality.excellent': 'Excelente',
    'quality.good': 'Bueno',
    'quality.aggressive': 'Agresivo',
    'theme.dark': 'Oscuro',
    'theme.light': 'Claro',
    'theme.oled': 'OLED Negro Puro',
    'theme.highContrast': 'Alto Contraste',
    'a11y.shortcuts': 'Atajos de teclado',
    'a11y.commandPalette': 'Paleta de comandos',
    'a11y.searchCommands': 'Buscar comandos o presets...',
    'privacy.offlineNotice': 'Tus imágenes nunca salen de tu dispositivo.',
    'error.unsupportedFormat': 'Formato no compatible: {format}',
    'error.fileTooLarge': 'El archivo supera el límite de {limit}',
  },
  fr: {
    'app.title': 'Pixlim',
    'app.tagline': 'Compresseur et convertisseur d’images 100 % local dans le navigateur',
    'dropzone.title': 'Déposez vos images ici',
    'dropzone.subtitle': 'ou cliquez pour parcourir les fichiers (JPEG, PNG, WebP, AVIF)',
    'dropzone.pasteHint': 'Astuce : appuyez sur Ctrl+V pour coller depuis le presse-papiers',
    'action.compress': 'Compresser',
    'action.download': 'Télécharger',
    'action.downloadZip': 'Tout télécharger (.zip)',
    'action.copy': 'Copier l’image',
    'action.reset': 'Réinitialiser',
    'action.undo': 'Annuler',
    'action.redo': 'Rétablir',
    'action.cancel': 'Annuler',
    'action.rotate': 'Pivoter de 90°',
    'action.crop': 'Rogner',
    'settings.format': 'Format de sortie',
    'settings.quality': 'Qualité',
    'settings.targetSize': 'Taille cible',
    'settings.resize': 'Redimensionner',
    'settings.stripExif': 'Supprimer les métadonnées EXIF',
    'settings.advanced': 'Options avancées',
    'status.processing': 'Traitement de {count} image(s)...',
    'status.done': 'Terminé ! {percent}% économisés',
    'status.error': 'Échec du traitement du fichier',
    'status.offline': 'Mode hors ligne actif',
    'quality.excellent': 'Excellent',
    'quality.good': 'Bon',
    'quality.aggressive': 'Agressif',
    'theme.dark': 'Sombre',
    'theme.light': 'Clair',
    'theme.oled': 'OLED Noir Pur',
    'theme.highContrast': 'Contraste élevé',
    'a11y.shortcuts': 'Raccourcis clavier',
    'a11y.commandPalette': 'Palette de commandes',
    'a11y.searchCommands': 'Rechercher des commandes ou préréglages...',
    'privacy.offlineNotice': 'Vos images ne quittent jamais votre appareil.',
    'error.unsupportedFormat': 'Format non pris en charge : {format}',
    'error.fileTooLarge': 'Le fichier dépasse la limite de {limit}',
  },
  de: {
    'app.title': 'Pixlim',
    'app.tagline': '100 % lokaler Bildkompressor und -konverter im Browser',
    'dropzone.title': 'Bilder hier ablegen',
    'dropzone.subtitle': 'oder klicken, um Dateien auszuwählen (JPEG, PNG, WebP, AVIF)',
    'dropzone.pasteHint': 'Tipp: Strg+V drücken, um aus der Zwischenablage einzufügen',
    'action.compress': 'Komprimieren',
    'action.download': 'Herunterladen',
    'action.downloadZip': 'Alle herunterladen (.zip)',
    'action.copy': 'Bild kopieren',
    'action.reset': 'Zurücksetzen',
    'action.undo': 'Rückgängig',
    'action.redo': 'Wiederholen',
    'action.cancel': 'Abbrechen',
    'action.rotate': 'Um 90° drehen',
    'action.crop': 'Zuschneiden',
    'settings.format': 'Ausgabeformat',
    'settings.quality': 'Qualität',
    'settings.targetSize': 'Zielgröße',
    'settings.resize': 'Größe ändern',
    'settings.stripExif': 'EXIF-Metadaten entfernen',
    'settings.advanced': 'Erweiterte Optionen',
    'status.processing': 'Verarbeite {count} Bild(er)...',
    'status.done': 'Fertig! {percent}% gespart',
    'status.error': 'Fehler beim Verarbeiten der Datei',
    'status.offline': 'Offline-Modus aktiv',
    'quality.excellent': 'Hervorragend',
    'quality.good': 'Gut',
    'quality.aggressive': 'Aggressiv',
    'theme.dark': 'Dunkel',
    'theme.light': 'Hell',
    'theme.oled': 'OLED Reines Schwarz',
    'theme.highContrast': 'Hoher Kontrast',
    'a11y.shortcuts': 'Tastaturkürzel',
    'a11y.commandPalette': 'Befehlspalette',
    'a11y.searchCommands': 'Befehle oder Presets suchen...',
    'privacy.offlineNotice': 'Ihre Bilder verlassen niemals Ihr Gerät.',
    'error.unsupportedFormat': 'Nicht unterstütztes Format: {format}',
    'error.fileTooLarge': 'Datei überschreitet das Limit von {limit}',
  },
  ja: {
    'app.title': 'Pixlim',
    'app.tagline': 'ブラウザ上で100%ローカル完結の画像圧縮・変換ツール',
    'dropzone.title': 'ここに画像をドロップ',
    'dropzone.subtitle': 'またはクリックしてファイルを選択 (JPEG, PNG, WebP, AVIF)',
    'dropzone.pasteHint': 'ヒント: Ctrl+V でクリップボードから貼り付けできます',
    'action.compress': '圧縮',
    'action.download': 'ダウンロード',
    'action.downloadZip': 'すべてダウンロード (.zip)',
    'action.copy': '画像をコピー',
    'action.reset': '設定をリセット',
    'action.undo': '元に戻す',
    'action.redo': 'やり直す',
    'action.cancel': 'キャンセル',
    'action.rotate': '90°回転',
    'action.crop': '切り抜き',
    'settings.format': '出力形式',
    'settings.quality': '画質',
    'settings.targetSize': '目標サイズ',
    'settings.resize': 'リサイズ',
    'settings.stripExif': 'EXIFメタデータを削除',
    'settings.advanced': '詳細オプション',
    'status.processing': '{count} 枚の画像を処理中...',
    'status.done': '完了！ {percent}% 削減しました',
    'status.error': 'ファイルの処理に失敗しました',
    'status.offline': 'オフラインモード有効',
    'quality.excellent': '非常に良好',
    'quality.good': '良好',
    'quality.aggressive': '高圧縮',
    'theme.dark': 'ダーク',
    'theme.light': 'ライト',
    'theme.oled': 'OLED ピュアブラック',
    'theme.highContrast': 'ハイコントラスト',
    'a11y.shortcuts': 'キーボードショートカット',
    'a11y.commandPalette': 'コマンドパレット',
    'a11y.searchCommands': 'コマンドやプリセットを検索...',
    'privacy.offlineNotice': '画像がデバイス外に送信されることはありません。',
    'error.unsupportedFormat': '非対応の形式: {format}',
    'error.fileTooLarge': 'ファイルサイズが上限 ({limit}) を超えています',
  },
};

const rtlOverrides = new Map();
const listeners = new Set();
let currentLocale = 'pt-BR';

/**
 * Normalize a BCP-47 locale tag to a registered locale code if possible.
 * @param {string} raw
 * @returns {string|null}
 */
export function normalizeLocale(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (dictionaries[trimmed]) return trimmed;

  const lower = trimmed.toLowerCase();
  for (const key of Object.keys(dictionaries)) {
    if (key.toLowerCase() === lower) return key;
  }

  const base = lower.split('-')[0];
  if (base === 'pt') return 'pt-BR';
  if (dictionaries[base]) return base;

  return null;
}

/**
 * Register or extend a locale dictionary (supports custom RTL locales like 'ar' or 'he').
 * @param {string} code
 * @param {Record<string, string>} messages
 * @param {{ rtl?: boolean }} [options]
 */
export function registerLocale(code, messages, options = {}) {
  if (!code || typeof code !== 'string') {
    throw new TypeError('Locale code must be a non-empty string');
  }
  dictionaries[code] = { ...(dictionaries[code] || {}), ...messages };
  if (typeof options.rtl === 'boolean') {
    rtlOverrides.set(code, options.rtl);
  }
}

/**
 * Determine whether a locale uses Right-to-Left (RTL) layout.
 * @param {string} [locale=currentLocale]
 * @returns {boolean}
 */
export function isRTL(locale = currentLocale) {
  if (rtlOverrides.has(locale)) return rtlOverrides.get(locale);
  const base = String(locale || '').toLowerCase().split('-')[0];
  return RTL_LANGS.has(base);
}

/**
 * Get CSS/HTML text direction for a locale.
 * @param {string} [locale=currentLocale]
 * @returns {'rtl'|'ltr'}
 */
export function getDirection(locale = currentLocale) {
  return isRTL(locale) ? 'rtl' : 'ltr';
}

/**
 * Detect the best initial locale from storage or browser navigator.
 * @param {Navigator|undefined} [nav=globalThis.navigator]
 * @param {Storage|undefined} [storage=globalThis.localStorage]
 * @returns {string}
 */
export function detectLocale(nav = globalThis.navigator, storage = globalThis.localStorage) {
  try {
    const saved = storage?.getItem?.(STORAGE_KEY);
    const normalizedSaved = normalizeLocale(saved);
    if (normalizedSaved) return normalizedSaved;
  } catch {
    // Ignore storage access errors
  }

  const candidates = [];
  if (Array.isArray(nav?.languages)) candidates.push(...nav.languages);
  if (nav?.language) candidates.push(nav.language);

  for (const candidate of candidates) {
    const normalized = normalizeLocale(candidate);
    if (normalized) return normalized;
  }

  return 'pt-BR';
}

/**
 * Get the currently active locale code.
 * @returns {string}
 */
export function getLocale() {
  return currentLocale;
}

/**
 * Set the active locale, optionally persisting and updating document attributes.
 * @param {string} locale
 * @param {{ persist?: boolean, doc?: Document, storage?: Storage }} [options]
 * @returns {string} The resolved active locale
 */
export function setLocale(locale, options = {}) {
  const {
    persist = true,
    doc = globalThis.document,
    storage = globalThis.localStorage,
  } = options;

  const resolved = normalizeLocale(locale) || (dictionaries[locale] ? locale : null);
  if (!resolved) {
    throw new RangeError(`Unsupported locale: ${locale}`);
  }

  currentLocale = resolved;

  if (persist) {
    try {
      storage?.setItem?.(STORAGE_KEY, resolved);
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }

  if (doc?.documentElement) {
    doc.documentElement.lang = resolved;
    doc.documentElement.dir = getDirection(resolved);
  }

  for (const cb of listeners) {
    cb(resolved, { rtl: isRTL(resolved), dir: getDirection(resolved) });
  }

  return resolved;
}

/**
 * Subscribe to locale changes.
 * @param {(locale: string, meta: { rtl: boolean, dir: 'rtl'|'ltr' }) => void} callback
 * @returns {() => void} Unsubscribe function
 */
export function onLocaleChange(callback) {
  listeners.add(callback);
  return () => listeners.delete(callback);
}

/**
 * Translate a key using the active or specified locale, interpolating `{var}` placeholders.
 * @param {string} key
 * @param {Record<string, string|number>} [params]
 * @param {string} [locale=currentLocale]
 * @returns {string}
 */
export function t(key, params = {}, locale = currentLocale) {
  const template =
    dictionaries[locale]?.[key] ??
    dictionaries.en?.[key] ??
    dictionaries['pt-BR']?.[key] ??
    key;

  return template.replace(/\{(\w+)\}/g, (match, name) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match
  );
}

/**
 * Format a number according to the active or specified locale.
 * @param {number} value
 * @param {Intl.NumberFormatOptions} [options]
 * @param {string} [locale=currentLocale]
 * @returns {string}
 */
export function formatNumber(value, options = {}, locale = currentLocale) {
  if (!Number.isFinite(value)) return '0';
  return new Intl.NumberFormat(locale, options).format(value);
}

/**
 * Format byte count with localized decimal separators (e.g. `3,0 MB` in pt-BR vs `3.0 MB` in en).
 * @param {number} bytes
 * @param {number} [decimals=1]
 * @param {string} [locale=currentLocale]
 * @returns {string}
 */
export function formatBytesLocalized(bytes, decimals = 1, locale = currentLocale) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), sizes.length - 1);
  const value = bytes / Math.pow(k, i);
  const digits = i === 0 ? 0 : dm;

  const formatted = new Intl.NumberFormat(locale, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(i === 0 ? Math.round(value) : value);

  return `${formatted} ${sizes[i]}`;
}

/**
 * Initialize i18n by detecting and applying the initial locale.
 * @param {{ nav?: Navigator, doc?: Document, storage?: Storage }} [options]
 * @returns {string}
 */
export function initI18n(options = {}) {
  const detected = detectLocale(options.nav, options.storage);
  return setLocale(detected, {
    persist: false,
    doc: options.doc,
    storage: options.storage,
  });
}
