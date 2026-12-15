function normalizeText(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function scoreMatch(item, queryNorm) {
  if (!queryNorm) return 1;

  const title = normalizeText(item.title);
  const subtitle = normalizeText(item.subtitle);
  const category = normalizeText(item.category);
  const keywords = (item.keywords || []).map(normalizeText).join(' ');

  if (title === queryNorm) return 100;
  if (title.startsWith(queryNorm)) return 85;

  const words = title.split(/\s+/);
  if (words.some((w) => w.startsWith(queryNorm))) return 70;
  if (title.includes(queryNorm)) return 55;
  if (keywords.includes(queryNorm)) return 40;
  if (subtitle.includes(queryNorm) || category.includes(queryNorm)) return 25;

  // Multi-token AND match across all searchable fields
  const tokens = queryNorm.split(/\s+/).filter(Boolean);
  if (tokens.length > 1) {
    const haystack = `${title} ${subtitle} ${category} ${keywords}`;
    if (tokens.every((tok) => haystack.includes(tok))) return 20;
  }

  return 0;
}

/**
 * Searchable registry for commands and presets.
 */
export class CommandRegistry {
  constructor() {
    /** @type {Map<string, object>} */
    this.commands = new Map();
    /** @type {string[]} */
    this.recentIds = [];
  }

  /**
   * Register a single command or preset.
   * @param {{
   *   id: string,
   *   title: string,
   *   subtitle?: string,
   *   category?: string,
   *   keywords?: string[],
   *   shortcut?: string,
   *   when?: () => boolean,
   *   run: (ctx?: any) => any
   * }} command
   */
  register(command) {
    if (!command || typeof command.id !== 'string' || !command.id) {
      throw new TypeError('Command must have a non-empty string id');
    }
    if (typeof command.title !== 'string' || !command.title) {
      throw new TypeError(`Command "${command.id}" must have a title`);
    }
    if (typeof command.run !== 'function') {
      throw new TypeError(`Command "${command.id}" must have a run() function`);
    }
    this.commands.set(command.id, {
      category: 'command',
      keywords: [],
      ...command,
    });
    return this;
  }

  /**
   * Register multiple commands at once.
   * @param {Array<Parameters<CommandRegistry['register']>[0]>} list
   */
  registerMany(list) {
    for (const item of list) {
      this.register(item);
    }
    return this;
  }

  /**
   * Remove a command by id.
   * @param {string} id
   * @returns {boolean}
   */
  unregister(id) {
    this.recentIds = this.recentIds.filter((r) => r !== id);
    return this.commands.delete(id);
  }

  /**
   * Remove all registered commands.
   */
  clear() {
    this.commands.clear();
    this.recentIds = [];
  }

  /**
   * Search registered commands & presets.
   * @param {string} [query='']
   * @param {{ category?: string, limit?: number }} [options]
   */
  search(query = '', options = {}) {
    const { category, limit = 50 } = options;
    const queryNorm = normalizeText(query);
    const results = [];

    for (const cmd of this.commands.values()) {
      if (category && cmd.category !== category) continue;
      if (typeof cmd.when === 'function' && !cmd.when()) continue;

      const score = scoreMatch(cmd, queryNorm);
      if (score > 0) {
        const recentBoost = !queryNorm && this.recentIds.includes(cmd.id)
          ? 10 - this.recentIds.indexOf(cmd.id) * 0.1
          : 0;
        results.push({ cmd, score: score + recentBoost });
      }
    }

    results.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.cmd.title.localeCompare(b.cmd.title);
    });

    return results.slice(0, limit).map((r) => r.cmd);
  }

  /**
   * Execute a command by id and record it in recent history.
   * @param {string} id
   * @param {any} [ctx]
   */
  async execute(id, ctx) {
    const cmd = this.commands.get(id);
    if (!cmd) {
      throw new Error(`Command not found: ${id}`);
    }
    if (typeof cmd.when === 'function' && !cmd.when()) {
      return undefined;
    }

    this.recentIds = [id, ...this.recentIds.filter((r) => r !== id)].slice(0, 10);
    return await cmd.run(ctx);
  }

  /**
   * Get recently executed command objects.
   */
  getRecent() {
    return this.recentIds
      .map((id) => this.commands.get(id))
      .filter((cmd) => cmd && (typeof cmd.when !== 'function' || cmd.when()));
  }
}

/**
 * Mount an accessible Ctrl+K / Cmd+K command palette UI onto the document.
 * @param {{
 *   registry: CommandRegistry,
 *   doc?: Document,
 *   win?: Window,
 *   placeholder?: string,
 *   emptyText?: string,
 *   onExecute?: (command: object, result: any) => void
 * }} options
 */
export function mountCommandPalette(options) {
  const {
    registry,
    doc = globalThis.document,
    win = globalThis.window,
    placeholder = 'Buscar comandos ou presets...',
    emptyText = 'Nenhum comando encontrado',
    onExecute,
  } = options;

  let openState = false;
  let activeIndex = 0;
  let currentItems = [];

  let overlayEl = null;
  let inputEl = null;
  let listEl = null;
  let previousFocus = null;

  function renderList() {
    if (!listEl || !doc) return;
    listEl.innerHTML = '';

    if (currentItems.length === 0) {
      const empty = doc.createElement('li');
      empty.className = 'cmd-palette__empty';
      empty.textContent = emptyText;
      listEl.appendChild(empty);
      inputEl?.removeAttribute('aria-activedescendant');
      return;
    }

    if (activeIndex >= currentItems.length) activeIndex = 0;
    if (activeIndex < 0) activeIndex = currentItems.length - 1;

    currentItems.forEach((cmd, idx) => {
      const li = doc.createElement('li');
      li.id = `cmd-palette-opt-${idx}`;
      li.className = `cmd-palette__item${idx === activeIndex ? ' is-active' : ''}`;
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', idx === activeIndex ? 'true' : 'false');

      const titleSpan = doc.createElement('span');
      titleSpan.className = 'cmd-palette__title';
      titleSpan.textContent = cmd.title;
      li.appendChild(titleSpan);

      if (cmd.subtitle) {
        const subSpan = doc.createElement('span');
        subSpan.className = 'cmd-palette__subtitle';
        subSpan.textContent = cmd.subtitle;
        li.appendChild(subSpan);
      }

      if (cmd.shortcut) {
        const kbd = doc.createElement('kbd');
        kbd.className = 'cmd-palette__shortcut';
        kbd.textContent = cmd.shortcut;
        li.appendChild(kbd);
      }

      li.addEventListener('click', () => runIndex(idx));
      listEl.appendChild(li);
    });

    inputEl?.setAttribute('aria-activedescendant', `cmd-palette-opt-${activeIndex}`);
  }

  async function runIndex(idx) {
    const cmd = currentItems[idx];
    if (!cmd) return;
    close();
    const result = await registry.execute(cmd.id);
    onExecute?.(cmd, result);
  }

  function ensureDom() {
    if (overlayEl || !doc?.body) return;

    overlayEl = doc.createElement('div');
    overlayEl.className = 'cmd-palette-overlay';
    overlayEl.setAttribute('role', 'dialog');
    overlayEl.setAttribute('aria-modal', 'true');
    overlayEl.setAttribute('aria-label', 'Command Palette');
    overlayEl.hidden = true;

    const modal = doc.createElement('div');
    modal.className = 'cmd-palette';

    inputEl = doc.createElement('input');
    inputEl.type = 'search';
    inputEl.className = 'cmd-palette__input';
    inputEl.placeholder = placeholder;
    inputEl.setAttribute('role', 'combobox');
    inputEl.setAttribute('aria-autocomplete', 'list');
    inputEl.setAttribute('aria-expanded', 'true');
    inputEl.setAttribute('aria-controls', 'cmd-palette-list');

    listEl = doc.createElement('ul');
    listEl.id = 'cmd-palette-list';
    listEl.className = 'cmd-palette__list';
    listEl.setAttribute('role', 'listbox');

    inputEl.addEventListener('input', () => {
      activeIndex = 0;
      currentItems = registry.search(inputEl.value);
      renderList();
    });

    inputEl.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        activeIndex += 1;
        renderList();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        activeIndex -= 1;
        renderList();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        runIndex(activeIndex);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        close();
      }
    });

    overlayEl.addEventListener('click', (e) => {
      if (e.target === overlayEl) close();
    });

    modal.appendChild(inputEl);
    modal.appendChild(listEl);
    overlayEl.appendChild(modal);
    doc.body.appendChild(overlayEl);
  }

  function open(initialQuery = '') {
    ensureDom();
    openState = true;
    activeIndex = 0;
    currentItems = registry.search(initialQuery);

    if (doc?.activeElement && doc.activeElement !== inputEl) {
      previousFocus = doc.activeElement;
    }

    if (overlayEl) {
      overlayEl.hidden = false;
      overlayEl.classList.add('is-open');
    }
    if (inputEl) {
      inputEl.value = initialQuery;
      renderList();
      inputEl.focus?.();
    }
  }

  function close() {
    openState = false;
    if (overlayEl) {
      overlayEl.hidden = true;
      overlayEl.classList.remove('is-open');
    }
    previousFocus?.focus?.();
    previousFocus = null;
  }

  function toggle() {
    if (openState) close();
    else open();
  }

  const onGlobalKeydown = (e) => {
    if ((e.ctrlKey || e.metaKey) && String(e.key).toLowerCase() === 'k') {
      e.preventDefault();
      toggle();
    } else if (openState && e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  };

  win?.addEventListener?.('keydown', onGlobalKeydown);

  return {
    open,
    close,
    toggle,
    isOpen: () => openState,
    destroy: () => {
      win?.removeEventListener?.('keydown', onGlobalKeydown);
      overlayEl?.remove?.();
      overlayEl = null;
      inputEl = null;
      listEl = null;
    },
  };
}
