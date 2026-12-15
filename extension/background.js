export const CONTEXT_MENU_ID = 'pixlim-optimize';
export const CONTEXT_MENU_TITLE = 'Otimizar com Pixlim';

export const DEFAULT_SETTINGS = {
  appUrl: 'https://pixlim.app',
  format: 'webp',
  target: '300kb',
  preset: 'web'
};

/**
 * Build the Pixlim app URL with query parameters for the selected image and settings.
 */
export function buildPixlimUrl(imageUrl, settings = DEFAULT_SETTINGS) {
  const base = (settings.appUrl || DEFAULT_SETTINGS.appUrl).replace(/\/+$/, '');
  const params = new URLSearchParams();
  if (imageUrl) params.set('image', imageUrl);
  if (settings.format) params.set('format', settings.format);
  if (settings.target) params.set('target', settings.target);
  if (settings.preset) params.set('preset', settings.preset);
  return `${base}/?${params.toString()}`;
}

/**
 * Register the Chrome/Edge context menu item.
 */
export function registerContextMenu(chromeApi = globalThis.chrome) {
  if (!chromeApi?.contextMenus) return;
  chromeApi.contextMenus.removeAll?.(() => {
    chromeApi.contextMenus.create({
      id: CONTEXT_MENU_ID,
      title: CONTEXT_MENU_TITLE,
      contexts: ['image']
    });
  });
}

/**
 * Handle context menu click events.
 */
export async function handleContextMenuClick(info, _tab, chromeApi = globalThis.chrome) {
  if (info?.menuItemId !== CONTEXT_MENU_ID || !info?.srcUrl) return null;

  let settings = { ...DEFAULT_SETTINGS };
  if (chromeApi?.storage?.sync?.get) {
    settings = await new Promise((resolve) => {
      chromeApi.storage.sync.get(DEFAULT_SETTINGS, (items) => resolve(items || DEFAULT_SETTINGS));
    });
  }

  const targetUrl = buildPixlimUrl(info.srcUrl, settings);
  if (chromeApi?.tabs?.create) {
    chromeApi.tabs.create({ url: targetUrl });
  }
  return targetUrl;
}

if (typeof globalThis.chrome !== 'undefined' && globalThis.chrome.runtime) {
  globalThis.chrome.runtime.onInstalled?.addListener(() => {
    registerContextMenu(globalThis.chrome);
  });

  globalThis.chrome.contextMenus?.onClicked?.addListener((info, tab) => {
    handleContextMenuClick(info, tab, globalThis.chrome);
  });
}
