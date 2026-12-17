/**
 * Local JS Plugin Hooks Registry (Module 20, Feature #496).
 * Zero-dependency ES module safe for Node, main thread, and Web Workers.
 */

export const HOOK_NAMES = Object.freeze([
  'afterDecode',
  'beforeEncode',
  'beforeResize',
  'afterExport'
]);

const HOOK_SET = new Set(HOOK_NAMES);
const DEFAULT_PRIORITY = 100;

export class PluginHookError extends Error {
  /**
   * @param {string} pluginName
   * @param {string} hookName
   * @param {unknown} cause
   */
  constructor(pluginName, hookName, cause) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    super(`Plugin "${pluginName}" failed in hook "${hookName}": ${reason}`, { cause });
    this.name = 'PluginHookError';
    this.pluginName = pluginName;
    this.hookName = hookName;
  }
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function normalizeHooks(plugin, name) {
  if (plugin.hooks !== undefined && !isPlainObject(plugin.hooks)) {
    throw new TypeError(`Plugin "${name}" hooks must be a plain object.`);
  }

  const rawHooks = { ...(plugin.hooks ?? {}) };
  for (const hookName of HOOK_NAMES) {
    if (plugin[hookName] !== undefined && rawHooks[hookName] === undefined) {
      rawHooks[hookName] = plugin[hookName];
    }
  }

  const normalized = {};
  for (const [hookName, handler] of Object.entries(rawHooks)) {
    if (!HOOK_SET.has(hookName)) {
      throw new Error(`Unsupported hook "${hookName}" on plugin "${name}".`);
    }
    if (typeof handler !== 'function') {
      throw new TypeError(`Hook "${hookName}" on plugin "${name}" must be a function.`);
    }
    normalized[hookName] = handler;
  }

  return normalized;
}

/**
 * Create an isolated plugin registry supporting priority-ordered async lifecycle hooks.
 * @param {{ isolateErrors?: boolean, onError?: (error: PluginHookError) => void }} [options]
 */
export function createPluginRegistry(options = {}) {
  if (!isPlainObject(options)) {
    throw new TypeError('Registry options must be a plain object.');
  }

  const isolateByDefault = Boolean(options.isolateErrors);
  const registryOnError = typeof options.onError === 'function' ? options.onError : null;
  const plugins = new Map();
  let nextSeq = 0;

  function sortedEntries() {
    return Array.from(plugins.values()).sort(
      (a, b) => a.priority - b.priority || a.seq - b.seq
    );
  }

  /**
   * Register a plugin definition.
   * @param {{ name: string, priority?: number, enabled?: boolean, version?: string, description?: string, hooks?: Record<string, Function> }} plugin
   */
  function register(plugin) {
    if (!isPlainObject(plugin)) {
      throw new TypeError('Plugin must be an object.');
    }

    const name = typeof plugin.name === 'string' ? plugin.name.trim() : '';
    if (!name) {
      throw new TypeError('Plugin requires a non-empty name.');
    }
    if (plugins.has(name)) {
      throw new Error(`Plugin "${name}" is already registered.`);
    }

    const priority = plugin.priority === undefined ? DEFAULT_PRIORITY : plugin.priority;
    if (typeof priority !== 'number' || !Number.isFinite(priority)) {
      throw new TypeError(`Plugin "${name}" priority must be a finite number.`);
    }

    const enabled = plugin.enabled === undefined ? true : plugin.enabled;
    if (typeof enabled !== 'boolean') {
      throw new TypeError(`Plugin "${name}" enabled flag must be a boolean.`);
    }

    const hooks = normalizeHooks(plugin, name);
    const entry = {
      name,
      priority,
      enabled,
      version: typeof plugin.version === 'string' ? plugin.version : undefined,
      description: typeof plugin.description === 'string' ? plugin.description : undefined,
      hooks,
      seq: nextSeq++
    };

    plugins.set(name, entry);
    return {
      name: entry.name,
      priority: entry.priority,
      enabled: entry.enabled,
      hooks: Object.keys(entry.hooks)
    };
  }

  /**
   * Remove a registered plugin by name.
   * @param {string} name
   * @returns {boolean}
   */
  function unregister(name) {
    if (typeof name !== 'string' || !name.trim()) {
      return false;
    }
    return plugins.delete(name.trim());
  }

  /**
   * Return registered plugin metadata in deterministic execution order.
   */
  function list() {
    return sortedEntries().map((entry) => ({
      name: entry.name,
      priority: entry.priority,
      enabled: entry.enabled,
      ...(entry.version !== undefined ? { version: entry.version } : {}),
      ...(entry.description !== undefined ? { description: entry.description } : {}),
      hooks: Object.keys(entry.hooks)
    }));
  }

  /**
   * Execute all enabled handlers for a lifecycle hook in deterministic priority order.
   * @template T
   * @param {'afterDecode' | 'beforeEncode' | 'beforeResize' | 'afterExport'} hookName
   * @param {T} payload
   * @param {Record<string, unknown>} [context]
   * @returns {Promise<T>}
   */
  async function runHook(hookName, payload, context = {}) {
    if (!HOOK_SET.has(hookName)) {
      throw new Error(`Unsupported hook "${hookName}".`);
    }

    const safeContext = isPlainObject(context) ? context : {};
    const isolate = Boolean(safeContext.isolateErrors ?? isolateByDefault);
    const contextOnError = typeof safeContext.onError === 'function' ? safeContext.onError : null;
    const errorSink = Array.isArray(safeContext.errors) ? safeContext.errors : null;

    let currentPayload = payload;
    const runners = sortedEntries().filter(
      (entry) => entry.enabled && typeof entry.hooks[hookName] === 'function'
    );

    for (const entry of runners) {
      const hookContext = {
        ...safeContext,
        hookName,
        pluginName: entry.name
      };

      try {
        const nextPayload = await entry.hooks[hookName](currentPayload, hookContext);
        if (nextPayload !== undefined) {
          currentPayload = nextPayload;
        }
      } catch (err) {
        const wrapped =
          err instanceof PluginHookError &&
          err.pluginName === entry.name &&
          err.hookName === hookName
            ? err
            : new PluginHookError(entry.name, hookName, err);

        if (!isolate) {
          throw wrapped;
        }

        if (errorSink) {
          errorSink.push(wrapped);
        }
        if (contextOnError) {
          contextOnError(wrapped);
        } else if (registryOnError) {
          registryOnError(wrapped);
        }
      }
    }

    return currentPayload;
  }

  return {
    register,
    unregister,
    list,
    runHook
  };
}
