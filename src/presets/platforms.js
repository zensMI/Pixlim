/**
 * Built-in platform presets for Pixlim (Module 14: features 326–349).
 * All presets are pure data definitions for 100% local client-side processing.
 */

export const PRESET_CATEGORIES = Object.freeze({
  MESSAGING: 'messaging',
  SOCIAL: 'social',
  ECOMMERCE: 'ecommerce',
  COMMUNITY: 'community',
  PUBLISHING: 'publishing',
  WEB_APP: 'web-app',
  PRINT: 'print',
  WALLPAPER: 'wallpaper',
  CUSTOM: 'custom'
});

/**
 * @typedef {Object} PresetVariant
 * @property {string} id
 * @property {string} label
 * @property {number} width
 * @property {number} height
 * @property {string} [format]
 * @property {number} [maxBytes]
 */

/**
 * @typedef {Object} PlatformPreset
 * @property {string} id
 * @property {number} featureNumber
 * @property {string} name
 * @property {string} category
 * @property {string} icon
 * @property {string} description
 * @property {number|null} width
 * @property {number|null} height
 * @property {'cover'|'contain'|'max'|'stretch'} fit
 * @property {'webp'|'jpeg'|'png'|'avif'|'pdf'} format
 * @property {number|null} maxBytes
 * @property {number} quality
 * @property {string|null} [background]
 * @property {number} [dpi]
 * @property {string} [aspectRatio]
 * @property {boolean} [progressive]
 * @property {PresetVariant[]} [variants]
 * @property {string[]} tags
 */

/** @type {readonly PlatformPreset[]} */
export const PLATFORM_PRESETS = Object.freeze([
  // 326. WhatsApp
  {
    id: 'whatsapp',
    featureNumber: 326,
    name: 'WhatsApp Foto',
    category: PRESET_CATEGORIES.MESSAGING,
    icon: '💬',
    description: 'Foto padrão otimizada para envio rápido no WhatsApp (~200 KB, máx. 1600px).',
    width: 1600,
    height: 1600,
    fit: 'max',
    format: 'jpeg',
    maxBytes: 200 * 1024,
    quality: 0.82,
    tags: ['whatsapp', 'messaging', 'photo', 'fast']
  },
  // 327. WhatsApp Sticker
  {
    id: 'whatsapp-sticker',
    featureNumber: 327,
    name: 'WhatsApp Sticker',
    category: PRESET_CATEGORIES.MESSAGING,
    icon: '🏷️',
    description: 'Figurinha 512x512 em WebP transparente abaixo de 100 KB.',
    width: 512,
    height: 512,
    fit: 'contain',
    format: 'webp',
    maxBytes: 100 * 1024,
    quality: 0.85,
    background: 'transparent',
    aspectRatio: '1:1',
    tags: ['whatsapp', 'sticker', 'webp', 'transparent']
  },
  // 328. Instagram Feed (Quadrado & Retrato)
  {
    id: 'instagram-feed-square',
    featureNumber: 328,
    name: 'Instagram Feed Quadrado',
    category: PRESET_CATEGORIES.SOCIAL,
    icon: '📸',
    description: 'Post quadrado 1080x1080 para feed do Instagram.',
    width: 1080,
    height: 1080,
    fit: 'cover',
    format: 'jpeg',
    maxBytes: 1024 * 1024,
    quality: 0.88,
    aspectRatio: '1:1',
    variants: [
      { id: 'instagram-feed-square', label: 'Quadrado (1:1)', width: 1080, height: 1080 },
      { id: 'instagram-feed-portrait', label: 'Retrato (4:5)', width: 1080, height: 1350 }
    ],
    tags: ['instagram', 'feed', 'square', 'social']
  },
  {
    id: 'instagram-feed-portrait',
    featureNumber: 328,
    name: 'Instagram Feed Retrato',
    category: PRESET_CATEGORIES.SOCIAL,
    icon: '🖼️',
    description: 'Post retrato 1080x1350 (4:5) para máximo alcance no feed do Instagram.',
    width: 1080,
    height: 1350,
    fit: 'cover',
    format: 'jpeg',
    maxBytes: 1024 * 1024,
    quality: 0.88,
    aspectRatio: '4:5',
    tags: ['instagram', 'feed', 'portrait', 'social']
  },
  // 329. Instagram Stories / Reels Cover
  {
    id: 'instagram-stories',
    featureNumber: 329,
    name: 'Instagram Stories / Reels',
    category: PRESET_CATEGORIES.SOCIAL,
    icon: '📱',
    description: 'Capa vertical 1080x1920 (9:16) para Stories e Reels.',
    width: 1080,
    height: 1920,
    fit: 'cover',
    format: 'jpeg',
    maxBytes: 1500 * 1024,
    quality: 0.88,
    aspectRatio: '9:16',
    tags: ['instagram', 'stories', 'reels', 'vertical']
  },
  // 330. YouTube Thumbnail
  {
    id: 'youtube-thumbnail',
    featureNumber: 330,
    name: 'YouTube Thumbnail',
    category: PRESET_CATEGORIES.SOCIAL,
    icon: '▶️',
    description: 'Miniatura nítida 1280x720 (16:9) abaixo de 2 MB.',
    width: 1280,
    height: 720,
    fit: 'cover',
    format: 'jpeg',
    maxBytes: 2 * 1024 * 1024,
    quality: 0.9,
    aspectRatio: '16:9',
    tags: ['youtube', 'thumbnail', 'video', 'cover']
  },
  // 331. X / Twitter (Post & Header)
  {
    id: 'x-post',
    featureNumber: 331,
    name: 'X / Twitter Post',
    category: PRESET_CATEGORIES.SOCIAL,
    icon: '𝕏',
    description: 'Imagem para post no X (1200x675, 16:9).',
    width: 1200,
    height: 675,
    fit: 'cover',
    format: 'webp',
    maxBytes: 1024 * 1024,
    quality: 0.86,
    aspectRatio: '16:9',
    variants: [
      { id: 'x-post', label: 'Post (16:9)', width: 1200, height: 675 },
      { id: 'x-header', label: 'Header (3:1)', width: 1500, height: 500 }
    ],
    tags: ['x', 'twitter', 'post', 'social']
  },
  {
    id: 'x-header',
    featureNumber: 331,
    name: 'X / Twitter Header',
    category: PRESET_CATEGORIES.SOCIAL,
    icon: '𝕏',
    description: 'Banner de perfil do X / Twitter (1500x500).',
    width: 1500,
    height: 500,
    fit: 'cover',
    format: 'webp',
    maxBytes: 1500 * 1024,
    quality: 0.88,
    aspectRatio: '3:1',
    tags: ['x', 'twitter', 'header', 'banner']
  },
  // 332. LinkedIn (Post & Banner)
  {
    id: 'linkedin-post',
    featureNumber: 332,
    name: 'LinkedIn Post',
    category: PRESET_CATEGORIES.SOCIAL,
    icon: '💼',
    description: 'Imagem para publicação no LinkedIn (1200x627).',
    width: 1200,
    height: 627,
    fit: 'cover',
    format: 'jpeg',
    maxBytes: 1024 * 1024,
    quality: 0.88,
    aspectRatio: '1.91:1',
    variants: [
      { id: 'linkedin-post', label: 'Post (1200x627)', width: 1200, height: 627 },
      { id: 'linkedin-banner', label: 'Banner (1584x396)', width: 1584, height: 396 }
    ],
    tags: ['linkedin', 'post', 'business']
  },
  {
    id: 'linkedin-banner',
    featureNumber: 332,
    name: 'LinkedIn Banner',
    category: PRESET_CATEGORIES.SOCIAL,
    icon: '💼',
    description: 'Capa de perfil do LinkedIn (1584x396).',
    width: 1584,
    height: 396,
    fit: 'cover',
    format: 'jpeg',
    maxBytes: 1024 * 1024,
    quality: 0.88,
    aspectRatio: '4:1',
    tags: ['linkedin', 'banner', 'cover']
  },
  // 333. Open Graph / SEO Meta Image
  {
    id: 'open-graph',
    featureNumber: 333,
    name: 'Open Graph / SEO',
    category: PRESET_CATEGORIES.WEB_APP,
    icon: '🌐',
    description: 'Meta imagem OG/Twitter Card 1200x630 abaixo de 300 KB.',
    width: 1200,
    height: 630,
    fit: 'cover',
    format: 'jpeg',
    maxBytes: 300 * 1024,
    quality: 0.85,
    aspectRatio: '1.91:1',
    tags: ['og', 'seo', 'meta', 'social']
  },
  // 334. Shopify / WooCommerce Produto
  {
    id: 'shopify-product',
    featureNumber: 334,
    name: 'Shopify / WooCommerce',
    category: PRESET_CATEGORIES.ECOMMERCE,
    icon: '🛍️',
    description: 'Foto de produto 2048x2048 em WebP abaixo de 400 KB.',
    width: 2048,
    height: 2048,
    fit: 'contain',
    format: 'webp',
    maxBytes: 400 * 1024,
    quality: 0.85,
    aspectRatio: '1:1',
    tags: ['shopify', 'woocommerce', 'ecommerce', 'product']
  },
  // 335. Mercado Livre / Amazon
  {
    id: 'mercadolivre-product',
    featureNumber: 335,
    name: 'Mercado Livre / Amazon',
    category: PRESET_CATEGORIES.ECOMMERCE,
    icon: '📦',
    description: 'Produto com fundo branco puro #FFFFFF e mínimo 1200x1200.',
    width: 1200,
    height: 1200,
    fit: 'contain',
    format: 'jpeg',
    maxBytes: 800 * 1024,
    quality: 0.9,
    background: '#FFFFFF',
    aspectRatio: '1:1',
    tags: ['mercadolivre', 'amazon', 'marketplace', 'white-bg']
  },
  // 336. iFood / Rappi Cardápio
  {
    id: 'ifood-menu',
    featureNumber: 336,
    name: 'iFood / Rappi Cardápio',
    category: PRESET_CATEGORIES.ECOMMERCE,
    icon: '🍔',
    description: 'Foto leve de prato para cardápio digital (4:3, 1200x900).',
    width: 1200,
    height: 900,
    fit: 'cover',
    format: 'jpeg',
    maxBytes: 350 * 1024,
    quality: 0.84,
    aspectRatio: '4:3',
    variants: [
      { id: 'ifood-menu-4x3', label: 'Cardápio 4:3', width: 1200, height: 900 },
      { id: 'ifood-menu-1x1', label: 'Cardápio 1:1', width: 1000, height: 1000 }
    ],
    tags: ['ifood', 'rappi', 'delivery', 'food']
  },
  // 337. Google Meu Negócio
  {
    id: 'google-business',
    featureNumber: 337,
    name: 'Google Meu Negócio',
    category: PRESET_CATEGORIES.ECOMMERCE,
    icon: '📍',
    description: 'Imagem quadrada 720x720 abaixo de 500 KB para Google Business.',
    width: 720,
    height: 720,
    fit: 'cover',
    format: 'jpeg',
    maxBytes: 500 * 1024,
    quality: 0.86,
    aspectRatio: '1:1',
    tags: ['google', 'business', 'local', 'seo']
  },
  // 338. Discord Emoji & Sticker
  {
    id: 'discord-emoji',
    featureNumber: 338,
    name: 'Discord Emoji',
    category: PRESET_CATEGORIES.COMMUNITY,
    icon: '🎮',
    description: 'Emoji Discord 128x128 abaixo de 256 KB.',
    width: 128,
    height: 128,
    fit: 'contain',
    format: 'png',
    maxBytes: 256 * 1024,
    quality: 0.9,
    background: 'transparent',
    aspectRatio: '1:1',
    variants: [
      { id: 'discord-emoji', label: 'Emoji (128x128)', width: 128, height: 128, maxBytes: 256 * 1024 },
      { id: 'discord-sticker', label: 'Sticker (320x320)', width: 320, height: 320, maxBytes: 512 * 1024 }
    ],
    tags: ['discord', 'emoji', 'gaming']
  },
  {
    id: 'discord-sticker',
    featureNumber: 338,
    name: 'Discord Sticker',
    category: PRESET_CATEGORIES.COMMUNITY,
    icon: '✨',
    description: 'Sticker Discord 320x320 abaixo de 512 KB.',
    width: 320,
    height: 320,
    fit: 'contain',
    format: 'png',
    maxBytes: 512 * 1024,
    quality: 0.9,
    background: 'transparent',
    aspectRatio: '1:1',
    tags: ['discord', 'sticker', 'gaming']
  },
  // 339. Twitch Emotes Pack
  {
    id: 'twitch-emotes',
    featureNumber: 339,
    name: 'Twitch Emotes Pack',
    category: PRESET_CATEGORIES.COMMUNITY,
    icon: '🟣',
    description: 'Pack completo Twitch Emotes (28x28, 56x56, 112x112) em PNG.',
    width: 112,
    height: 112,
    fit: 'contain',
    format: 'png',
    maxBytes: 100 * 1024,
    quality: 0.92,
    background: 'transparent',
    aspectRatio: '1:1',
    variants: [
      { id: 'twitch-28', label: '28x28', width: 28, height: 28, format: 'png' },
      { id: 'twitch-56', label: '56x56', width: 56, height: 56, format: 'png' },
      { id: 'twitch-112', label: '112x112', width: 112, height: 112, format: 'png' }
    ],
    tags: ['twitch', 'emotes', 'pack', 'stream']
  },
  // 340. Slack Emoji
  {
    id: 'slack-emoji',
    featureNumber: 340,
    name: 'Slack Emoji',
    category: PRESET_CATEGORIES.COMMUNITY,
    icon: '💬',
    description: 'Emoji customizado para Slack 128x128 abaixo de 128 KB.',
    width: 128,
    height: 128,
    fit: 'contain',
    format: 'png',
    maxBytes: 128 * 1024,
    quality: 0.88,
    background: 'transparent',
    aspectRatio: '1:1',
    tags: ['slack', 'emoji', 'workspace']
  },
  // 341. Substack / Medium / Ghost Cover
  {
    id: 'substack-cover',
    featureNumber: 341,
    name: 'Substack / Medium / Ghost',
    category: PRESET_CATEGORIES.PUBLISHING,
    icon: '📰',
    description: 'Capa editorial 1456x1048 abaixo de 300 KB.',
    width: 1456,
    height: 1048,
    fit: 'cover',
    format: 'webp',
    maxBytes: 300 * 1024,
    quality: 0.85,
    aspectRatio: '1.39:1',
    tags: ['substack', 'medium', 'ghost', 'blog', 'cover']
  },
  // 342. Favicon Completo Web
  {
    id: 'favicon-pack',
    featureNumber: 342,
    name: 'Favicon Pack Web/PWA',
    category: PRESET_CATEGORIES.WEB_APP,
    icon: '🔖',
    description: 'Pack completo de favicons (16, 32, 48, 180 Apple, 192/512 PWA).',
    width: 512,
    height: 512,
    fit: 'contain',
    format: 'png',
    maxBytes: null,
    quality: 0.95,
    background: 'transparent',
    aspectRatio: '1:1',
    variants: [
      { id: 'favicon-16', label: 'Favicon 16x16', width: 16, height: 16, format: 'png' },
      { id: 'favicon-32', label: 'Favicon 32x32', width: 32, height: 32, format: 'png' },
      { id: 'favicon-48', label: 'Favicon 48x48', width: 48, height: 48, format: 'png' },
      { id: 'apple-touch-icon', label: 'Apple Touch 180x180', width: 180, height: 180, format: 'png' },
      { id: 'pwa-192', label: 'PWA 192x192', width: 192, height: 192, format: 'png' },
      { id: 'pwa-512', label: 'PWA 512x512', width: 512, height: 512, format: 'png' }
    ],
    tags: ['favicon', 'pwa', 'apple-touch-icon', 'web']
  },
  // 343. App Store / Google Play Screenshots
  {
    id: 'app-store-screenshots',
    featureNumber: 343,
    name: 'App Store / Google Play',
    category: PRESET_CATEGORIES.WEB_APP,
    icon: '📲',
    description: 'Resoluções oficiais de screenshots para App Store e Google Play.',
    width: 1290,
    height: 2796,
    fit: 'cover',
    format: 'png',
    maxBytes: null,
    quality: 0.92,
    aspectRatio: '9:19.5',
    variants: [
      { id: 'iphone-67', label: 'iPhone 6.7" (1290x2796)', width: 1290, height: 2796, format: 'png' },
      { id: 'iphone-65', label: 'iPhone 6.5" (1242x2688)', width: 1242, height: 2688, format: 'png' },
      { id: 'ipad-129', label: 'iPad 12.9" (2048x2732)', width: 2048, height: 2732, format: 'png' },
      { id: 'google-play-phone', label: 'Google Play (1080x1920)', width: 1080, height: 1920, format: 'png' }
    ],
    tags: ['appstore', 'googleplay', 'mobile', 'screenshots']
  },
  // 344. Envio por E-mail / Newsletter
  {
    id: 'email-newsletter',
    featureNumber: 344,
    name: 'E-mail / Newsletter',
    category: PRESET_CATEGORIES.PUBLISHING,
    icon: '✉️',
    description: 'Largura 600px em JPEG progressivo abaixo de 150 KB.',
    width: 600,
    height: 2000,
    fit: 'max',
    format: 'jpeg',
    maxBytes: 150 * 1024,
    quality: 0.82,
    progressive: true,
    tags: ['email', 'newsletter', 'marketing', 'lightweight']
  },
  // 345. Documentos / Editais / Gov.br
  {
    id: 'gov-br',
    featureNumber: 345,
    name: 'Documentos / Gov.br',
    category: PRESET_CATEGORIES.PUBLISHING,
    icon: '🏛️',
    description: 'JPEG ou PDF de uma página abaixo de 500 KB para editais e portais Gov.br.',
    width: 1654,
    height: 2339,
    fit: 'max',
    format: 'jpeg',
    maxBytes: 500 * 1024,
    quality: 0.85,
    variants: [{ id: 'gov-br-pdf', label: 'PDF de uma página', width: 1654, height: 2339, format: 'pdf' }],
    tags: ['gov.br', 'documentos', 'editais', 'pdf']
  },
  // 346. Impressão 10x15cm (300 DPI)
  {
    id: 'print-10x15',
    featureNumber: 346,
    name: 'Impressão 10x15cm (300 DPI)',
    category: PRESET_CATEGORIES.PRINT,
    icon: '🖨️',
    description: 'Resolução fotográfica 1200x1800px a 300 DPI.',
    width: 1200,
    height: 1800,
    fit: 'cover',
    format: 'jpeg',
    maxBytes: null,
    quality: 0.95,
    dpi: 300,
    aspectRatio: '2:3',
    tags: ['print', '10x15', '300dpi', 'photo']
  },
  // 347. Impressão A4 (300 DPI)
  {
    id: 'print-a4',
    featureNumber: 347,
    name: 'Impressão A4 (300 DPI)',
    category: PRESET_CATEGORIES.PRINT,
    icon: '📄',
    description: 'Formato A4 2480x3508px a 300 DPI.',
    width: 2480,
    height: 3508,
    fit: 'contain',
    format: 'jpeg',
    maxBytes: null,
    quality: 0.95,
    dpi: 300,
    background: '#FFFFFF',
    aspectRatio: '1:1.414',
    tags: ['print', 'a4', '300dpi']
  },
  // 348. Papel de parede Desktop 4K & Ultrawide
  {
    id: 'wallpaper-desktop-4k',
    featureNumber: 348,
    name: 'Wallpaper Desktop 4K',
    category: PRESET_CATEGORIES.WALLPAPER,
    icon: '🖥️',
    description: 'Papel de parede Desktop 4K (3840x2160) ou Ultrawide (3440x1440).',
    width: 3840,
    height: 2160,
    fit: 'cover',
    format: 'webp',
    maxBytes: null,
    quality: 0.92,
    aspectRatio: '16:9',
    variants: [
      { id: 'wallpaper-desktop-4k', label: '4K UHD (3840x2160)', width: 3840, height: 2160 },
      { id: 'wallpaper-ultrawide', label: 'Ultrawide (3440x1440)', width: 3440, height: 1440 }
    ],
    tags: ['wallpaper', 'desktop', '4k', 'ultrawide']
  },
  {
    id: 'wallpaper-ultrawide',
    featureNumber: 348,
    name: 'Wallpaper Ultrawide',
    category: PRESET_CATEGORIES.WALLPAPER,
    icon: '🖥️',
    description: 'Papel de parede Ultrawide 21:9 (3440x1440).',
    width: 3440,
    height: 1440,
    fit: 'cover',
    format: 'webp',
    maxBytes: null,
    quality: 0.92,
    aspectRatio: '21:9',
    tags: ['wallpaper', 'ultrawide', 'desktop']
  },
  // 349. Papel de parede Mobile
  {
    id: 'wallpaper-mobile',
    featureNumber: 349,
    name: 'Wallpaper Mobile',
    category: PRESET_CATEGORIES.WALLPAPER,
    icon: '📱',
    description: 'Papel de parede vertical para smartphones (1170x2532 / 1440x3200).',
    width: 1170,
    height: 2532,
    fit: 'cover',
    format: 'webp',
    maxBytes: null,
    quality: 0.92,
    aspectRatio: '9:19.5',
    variants: [
      { id: 'wallpaper-mobile-iphone', label: 'iPhone (1170x2532)', width: 1170, height: 2532 },
      { id: 'wallpaper-mobile-android', label: 'Android QHD+ (1440x3200)', width: 1440, height: 3200 }
    ],
    tags: ['wallpaper', 'mobile', 'phone']
  }
]);

/**
 * Look up a built-in preset by ID.
 * @param {string} id
 * @returns {PlatformPreset | null}
 */
export function getBuiltInPreset(id) {
  return PLATFORM_PRESETS.find((preset) => preset.id === id) || null;
}

/**
 * Filter built-in presets by category or search query.
 * @param {{ category?: string, query?: string }} [filter]
 * @returns {PlatformPreset[]}
 */
export function listBuiltInPresets(filter = {}) {
  const { category, query } = filter;
  const q = query ? query.trim().toLowerCase() : '';
  return PLATFORM_PRESETS.filter((preset) => {
    if (category && preset.category !== category) return false;
    if (!q) return true;
    return (
      preset.name.toLowerCase().includes(q) ||
      preset.id.toLowerCase().includes(q) ||
      preset.description.toLowerCase().includes(q) ||
      preset.tags.some((t) => t.includes(q))
    );
  });
}
