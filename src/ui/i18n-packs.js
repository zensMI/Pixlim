const DEFAULT_LOCALE = 'pt-BR';
const DEFAULT_ACCENT_HEX = '#6366f1';
const RTL_LANGS = new Set(['ar', 'he', 'fa', 'ur', 'yi', 'ps', 'sd', 'ug']);

/**
 * Supported locale codes for Pixlim (#457, #460).
 */
export const SUPPORTED_LOCALES = Object.freeze([
  'pt-BR',
  'en',
  'es',
  'fr',
  'de',
  'ja',
  'ar',
  'he',
]);

const LOCALE_BY_LOWER = new Map(SUPPORTED_LOCALES.map((code) => [code.toLowerCase(), code]));
const LOCALE_BY_PRIMARY = new Map();
for (const code of SUPPORTED_LOCALES) {
  const primary = code.toLowerCase().split('-')[0];
  if (!LOCALE_BY_PRIMARY.has(primary)) {
    LOCALE_BY_PRIMARY.set(primary, code);
  }
}

/**
 * Pure black OLED theme CSS custom properties (#456).
 */
export const OLED_THEME_TOKENS = Object.freeze({
  '--bg': '#000000',
  '--surface': '#070709',
  '--surface-elevated': '#111116',
  '--border': '#22222c',
  '--text': '#ffffff',
  '--text-muted': '#a1a1aa',
});

const BASE_THEME_TOKENS = Object.freeze({
  dark: Object.freeze({
    '--bg': '#0f1117',
    '--surface': '#181b24',
    '--surface-elevated': '#212633',
    '--border': '#2d3344',
    '--text': '#f3f4f6',
    '--text-muted': '#9ca3af',
  }),
  light: Object.freeze({
    '--bg': '#f8fafc',
    '--surface': '#ffffff',
    '--surface-elevated': '#f1f5f9',
    '--border': '#cbd5e1',
    '--text': '#0f172a',
    '--text-muted': '#475569',
  }),
  oled: OLED_THEME_TOKENS,
});

const TRANSLATION_PACKS = {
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
    'a11y.searchCommands': 'Buscar comandos o preajustes...',
    'privacy.offlineNotice': 'Tus imágenes nunca salen de tu dispositivo.',
    'error.unsupportedFormat': 'Formato no compatible: {format}',
    'error.fileTooLarge': 'El archivo supera el límite de {limit}',
  },
  fr: {
    'app.title': 'Pixlim',
    'app.tagline': "Compresseur et convertisseur d'images 100 % local dans le navigateur",
    'dropzone.title': 'Déposez vos images ici',
    'dropzone.subtitle': 'ou cliquez pour parcourir les fichiers (JPEG, PNG, WebP, AVIF)',
    'dropzone.pasteHint': 'Astuce : appuyez sur Ctrl+V pour coller depuis le presse-papiers',
    'action.compress': 'Compresser',
    'action.download': 'Télécharger',
    'action.downloadZip': 'Tout télécharger (.zip)',
    'action.copy': "Copier l'image",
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
    'status.done': 'Terminé ! {percent}% économisé',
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
    'dropzone.subtitle': 'oder klicken zum Auswählen (JPEG, PNG, WebP, AVIF)',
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
    'status.processing': '{count} Bild(er) werden verarbeitet...',
    'status.done': 'Fertig! {percent}% gespart',
    'status.error': 'Datei konnte nicht verarbeitet werden',
    'status.offline': 'Offline-Modus aktiv',
    'quality.excellent': 'Ausgezeichnet',
    'quality.good': 'Gut',
    'quality.aggressive': 'Aggressiv',
    'theme.dark': 'Dunkel',
    'theme.light': 'Hell',
    'theme.oled': 'OLED Reines Schwarz',
    'theme.highContrast': 'Hoher Kontrast',
    'a11y.shortcuts': 'Tastaturkürzel',
    'a11y.commandPalette': 'Befehlspalette',
    'a11y.searchCommands': 'Befehle oder Vorlagen suchen...',
    'privacy.offlineNotice': 'Ihre Bilder verlassen niemals Ihr Gerät.',
    'error.unsupportedFormat': 'Nicht unterstütztes Format: {format}',
    'error.fileTooLarge': 'Datei überschreitet das Limit von {limit}',
  },
  ja: {
    'app.title': 'Pixlim',
    'app.tagline': 'ブラウザ上で100%ローカル動作する画像圧縮・変換ツール',
    'dropzone.title': 'ここに画像をドロップ',
    'dropzone.subtitle': 'またはクリックしてファイルを選択 (JPEG, PNG, WebP, AVIF)',
    'dropzone.pasteHint': 'ヒント: Ctrl+V でクリップボードから貼り付け',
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
    'status.done': '完了！{percent}% 削減',
    'status.error': 'ファイルの処理に失敗しました',
    'status.offline': 'オフラインモード有効',
    'quality.excellent': '最高',
    'quality.good': '良好',
    'quality.aggressive': '高圧縮',
    'theme.dark': 'ダーク',
    'theme.light': 'ライト',
    'theme.oled': 'OLED ピュアブラック',
    'theme.highContrast': 'ハイコントラスト',
    'a11y.shortcuts': 'キーボードショートカット',
    'a11y.commandPalette': 'コマンドパレット',
    'a11y.searchCommands': 'コマンドやプリセットを検索...',
    'privacy.offlineNotice': '画像が端末から外部に送信されることはありません。',
    'error.unsupportedFormat': '未対応の形式: {format}',
    'error.fileTooLarge': 'ファイルが上限 {limit} を超えています',
  },
  ar: {
    'app.title': 'Pixlim',
    'app.tagline': 'ضاغط ومحول صور محلي بالكامل 100% داخل المتصفح',
    'dropzone.title': 'اسحب الصور وأفلتها هنا',
    'dropzone.subtitle': 'أو انقر لاختيار الملفات (JPEG, PNG, WebP, AVIF)',
    'dropzone.pasteHint': 'تلميح: اضغط Ctrl+V للصق من الحافظة',
    'action.compress': 'ضغط',
    'action.download': 'تنزيل',
    'action.downloadZip': 'تنزيل الكل (.zip)',
    'action.copy': 'نسخ الصورة',
    'action.reset': 'إعادة ضبط الإعدادات',
    'action.undo': 'تراجع',
    'action.redo': 'إعادة',
    'action.cancel': 'إلغاء',
    'action.rotate': 'تدوير 90°',
    'action.crop': 'قص',
    'settings.format': 'تنسيق الإخراج',
    'settings.quality': 'الجودة',
    'settings.targetSize': 'الحجم المستهدف',
    'settings.resize': 'تغيير الأبعاد',
    'settings.stripExif': 'إزالة بيانات EXIF',
    'settings.advanced': 'خيارات متقدمة',
    'status.processing': 'جارٍ معالجة {count} صورة...',
    'status.done': 'تم! تم توفير {percent}%',
    'status.error': 'فشل في معالجة الملف',
    'status.offline': 'وضع عدم الاتصال نشط',
    'quality.excellent': 'ممتاز',
    'quality.good': 'جيد',
    'quality.aggressive': 'مكثف',
    'theme.dark': 'داكن',
    'theme.light': 'فاتح',
    'theme.oled': 'OLED أسود نقي',
    'theme.highContrast': 'تباين عالٍ',
    'a11y.shortcuts': 'اختصارات لوحة المفاتيح',
    'a11y.commandPalette': 'لوحة الأوامر',
    'a11y.searchCommands': 'ابحث عن الأوامر أو الإعدادات المسبقة...',
    'privacy.offlineNotice': 'صورك لا تغادر جهازك أبدًا.',
    'error.unsupportedFormat': 'تنسيق غير مدعوم: {format}',
    'error.fileTooLarge': 'يتجاوز الملف حد {limit}',
  },
  he: {
    'app.title': 'Pixlim',
    'app.tagline': 'דוחס וממיר תמונות מקומי 100% בדפדפן',
    'dropzone.title': 'גרור את התמונות לכאן',
    'dropzone.subtitle': 'או לחץ לבחירת קבצים (JPEG, PNG, WebP, AVIF)',
    'dropzone.pasteHint': 'טיפ: לחץ Ctrl+V כדי להדביק מהלוח',
    'action.compress': 'דחיסה',
    'action.download': 'הורדה',
    'action.downloadZip': 'הורד הכל (.zip)',
    'action.copy': 'העתק תמונה',
    'action.reset': 'איפוס הגדרות',
    'action.undo': 'ביטול',
    'action.redo': 'ביצוע מחדש',
    'action.cancel': 'ביטול',
    'action.rotate': 'סובב 90°',
    'action.crop': 'חיתוך',
    'settings.format': 'פורמט פלט',
    'settings.quality': 'איכות',
    'settings.targetSize': 'גודל יעד',
    'settings.resize': 'שינוי גודל',
    'settings.stripExif': 'הסרת מטא-נתוני EXIF',
    'settings.advanced': 'אפשרויות מתקדמות',
    'status.processing': 'מעבד {count} תמונות...',
    'status.done': 'הושלם! נחסכו {percent}%',
    'status.error': 'עיבוד הקובץ נכשל',
    'status.offline': 'מצב לא מקוון פעיל',
    'quality.excellent': 'מצוין',
    'quality.good': 'טוב',
    'quality.aggressive': 'אגרסיבי',
    'theme.dark': 'כהה',
    'theme.light': 'בהיר',
    'theme.oled': 'OLED שחור טהור',
    'theme.highContrast': 'ניגודיות גבוהה',
    'a11y.shortcuts': 'קיצורי מקלדת',
    'a11y.commandPalette': 'לוח פקודות',
    'a11y.searchCommands': 'חפש פקודות או הגדרות...',
    'privacy.offlineNotice': 'התמונות שלך לעולם לא עוזבות את המכשיר.',
    'error.unsupportedFormat': 'פורמט לא נתמך: {format}',
    'error.fileTooLarge': 'הקובץ חורג מהמגבלה של {limit}',
  },
};

function resolveSupportedLocale(locale) {
  if (typeof locale !== 'string') return null;
  const normalized = locale.trim().replace(/_/g, '-').toLowerCase();
  if (!normalized) return null;
  if (LOCALE_BY_LOWER.has(normalized)) {
    return LOCALE_BY_LOWER.get(normalized);
  }
  const primary = normalized.split('-')[0];
  return LOCALE_BY_PRIMARY.get(primary) ?? null;
}

/**
 * Return true when the locale uses a right-to-left script (#460).
 * @param {string} locale
 * @returns {boolean}
 */
export function isRtlLocale(locale) {
  if (typeof locale !== 'string') return false;
  const primary = locale.trim().replace(/_/g, '-').toLowerCase().split('-')[0];
  return Boolean(primary && RTL_LANGS.has(primary));
}

/**
 * Match a navigator language list (or single language string) to SUPPORTED_LOCALES (#458).
 * Falls back to `'pt-BR'` when no candidate matches.
 * @param {readonly string[] | string | null | undefined} languages
 * @returns {string}
 */
export function detectPreferredLocale(languages) {
  const candidates = Array.isArray(languages)
    ? languages
    : typeof languages === 'string'
      ? [languages]
      : [];

  for (const candidate of candidates) {
    const resolved = resolveSupportedLocale(candidate);
    if (resolved) return resolved;
  }

  return DEFAULT_LOCALE;
}

/**
 * Translate a UI key for the given locale with optional explicit fallback (#457).
 * @param {string} locale
 * @param {string} key
 * @param {string} [fallback]
 * @returns {string}
 */
export function translateKey(locale, key, fallback) {
  const resolved = resolveSupportedLocale(locale) ?? DEFAULT_LOCALE;
  const localized = TRANSLATION_PACKS[resolved]?.[key];
  if (typeof localized === 'string' && localized.length > 0) {
    return localized;
  }
  if (fallback !== undefined && fallback !== null) {
    return String(fallback);
  }
  return (
    TRANSLATION_PACKS.en?.[key] ??
    TRANSLATION_PACKS[DEFAULT_LOCALE]?.[key] ??
    String(key ?? '')
  );
}

/**
 * Format a byte count with localized decimal separators and units (#459).
 * @param {number} bytes
 * @param {string} [locale='pt-BR']
 * @param {number} [decimals=1]
 * @returns {string}
 */
export function formatLocalizedBytes(bytes, locale = DEFAULT_LOCALE, decimals = 1) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';

  const resolved = resolveSupportedLocale(locale) ?? DEFAULT_LOCALE;
  const k = 1024;
  const dm = Number.isFinite(decimals) && decimals >= 0 ? Math.floor(decimals) : 1;
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const unitIndex = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), units.length - 1);
  const value = bytes / Math.pow(k, unitIndex);
  const digits = unitIndex === 0 ? 0 : dm;

  const formatted = new Intl.NumberFormat(resolved, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(unitIndex === 0 ? Math.round(value) : value);

  return `${formatted} ${units[unitIndex]}`;
}

function normalizeHexColor(accentHex) {
  if (typeof accentHex !== 'string') {
    throw new RangeError(`Invalid hex accent color: ${String(accentHex)}`);
  }
  const trimmed = accentHex.trim();
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(trimmed);
  if (!match) {
    throw new RangeError(`Invalid hex accent color: ${accentHex}`);
  }
  const raw = match[1].toLowerCase();
  if (raw.length === 3) {
    return `#${raw[0]}${raw[0]}${raw[1]}${raw[1]}${raw[2]}${raw[2]}`;
  }
  return `#${raw}`;
}

function parseHexRgb(hex) {
  return [
    Number.parseInt(hex.slice(1, 3), 16),
    Number.parseInt(hex.slice(3, 5), 16),
    Number.parseInt(hex.slice(5, 7), 16),
  ];
}

function darkenHex(hex, factor = 0.85) {
  const [r, g, b] = parseHexRgb(hex).map((channel) =>
    Math.max(0, Math.min(255, Math.round(channel * factor)))
  );
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

/**
 * Build CSS custom property tokens for `'dark'`, `'light'`, or `'oled'` with a validated hex accent (#456).
 * @param {'dark'|'light'|'oled'} [mode='dark']
 * @param {string} [accentHex='#6366f1']
 * @returns {Record<string, string>}
 */
export function buildThemeTokens(mode = 'dark', accentHex = DEFAULT_ACCENT_HEX) {
  const base = BASE_THEME_TOKENS[mode];
  if (!base) {
    throw new RangeError(`Unsupported theme mode: ${String(mode)}`);
  }

  const normalizedAccent = normalizeHexColor(accentHex);
  const [r, g, b] = parseHexRgb(normalizedAccent);

  return {
    ...base,
    '--accent': normalizedAccent,
    '--accent-hover': darkenHex(normalizedAccent),
    '--accent-soft': `rgba(${r}, ${g}, ${b}, 0.16)`,
  };
}
