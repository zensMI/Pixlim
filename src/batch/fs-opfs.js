import { normalizeRelativePath } from './folder-structure.js';

/**
 * File System Access API & Origin Private File System (OPFS) Streaming Helpers (Features 301, 316, 317).
 */

/**
 * Check whether the File System Access API (`showDirectoryPicker`) is available.
 * @param {any} [env=globalThis]
 * @returns {boolean}
 */
export function isFileSystemAccessSupported(env = globalThis) {
  return Boolean(env && typeof env.showDirectoryPicker === 'function');
}

/**
 * Check whether Origin Private File System (`navigator.storage.getDirectory`) is available.
 * @param {any} [env=globalThis]
 * @returns {boolean}
 */
export function isOpfsSupported(env = globalThis) {
  return Boolean(env?.navigator?.storage && typeof env.navigator.storage.getDirectory === 'function');
}

/**
 * Request readwrite directory handle from user via File System Access API.
 * @param {{ id?: string, mode?: 'read'|'readwrite', startIn?: string }} [options]
 * @param {any} [env=globalThis]
 */
export async function pickOutputDirectory(options = {}, env = globalThis) {
  if (!isFileSystemAccessSupported(env)) {
    throw new Error('File System Access API não suportada neste navegador.');
  }
  return env.showDirectoryPicker({
    mode: options.mode || 'readwrite',
    ...(options.id ? { id: options.id } : {}),
    ...(options.startIn ? { startIn: options.startIn } : {})
  });
}

/**
 * Traverse or create nested subdirectories inside a FileSystemDirectoryHandle.
 * @param {any} rootDirHandle
 * @param {string[]} dirSegments
 */
export async function ensureSubdirectoryHandle(rootDirHandle, dirSegments) {
  let current = rootDirHandle;
  for (const seg of dirSegments) {
    if (!seg || seg === '.') continue;
    current = await current.getDirectoryHandle(seg, { create: true });
  }
  return current;
}

/**
 * Stream a ReadableStream, Blob, Uint8Array, ArrayBuffer, or string to a FileSystemFileHandle.
 * Uses chunked async iteration over streams to minimize peak memory pressure.
 * @param {any} fileHandle
 * @param {ReadableStream | Blob | Uint8Array | ArrayBuffer | string} data
 * @returns {Promise<number>} Total bytes written
 */
export async function streamDataToFileHandle(fileHandle, data) {
  const writable = await fileHandle.createWritable();
  let bytesWritten = 0;

  try {
    let stream = null;
    if (data && typeof data.getReader === 'function') {
      stream = data;
    } else if (data && typeof data.stream === 'function') {
      stream = data.stream();
    }

    if (stream) {
      const reader = stream.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          const chunk = value instanceof Uint8Array ? value : new Uint8Array(value);
          await writable.write(chunk);
          bytesWritten += chunk.byteLength;
        }
      } catch (error) {
        await reader.cancel(error).catch(() => {});
        throw error;
      } finally {
        reader.releaseLock();
      }
    } else if (typeof data === 'string') {
      const encoded = new TextEncoder().encode(data);
      await writable.write(encoded);
      bytesWritten = encoded.byteLength;
    } else if (data instanceof ArrayBuffer) {
      const view = new Uint8Array(data);
      await writable.write(view);
      bytesWritten = view.byteLength;
    } else if (ArrayBuffer.isView(data)) {
      const view = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
      await writable.write(view);
      bytesWritten = view.byteLength;
    } else {
      throw new Error('Tipo de dado não suportado para gravação em arquivo.');
    }
    await writable.close();
    return bytesWritten;
  } catch (error) {
    await writable.abort?.().catch(() => {});
    throw error;
  }
}

/**
 * Export multiple processed files directly into a local directory (preserving subfolders) without ZIP (Feature 316).
 * @param {any} rootDirHandle - FileSystemDirectoryHandle
 * @param {Array<{ path: string, data: ReadableStream | Blob | Uint8Array | ArrayBuffer | string }>} entries
 * @param {{ onProgress?: (info: { completed: number, total: number, path: string, bytesWritten: number }) => void, signal?: AbortSignal }} [options]
 */
export async function writeFilesToDirectory(rootDirHandle, entries, options = {}) {
  const { onProgress, signal } = options;
  const written = [];
  let completed = 0;

  for (const entry of entries) {
    if (signal?.aborted) {
      throw new Error('Exportação para pasta local cancelada.');
    }
    const cleanPath = normalizeRelativePath(entry.path || entry.name);
    if (!cleanPath) continue;

    const segments = cleanPath.split('/');
    const fileName = segments.pop();
    const targetDir = await ensureSubdirectoryHandle(rootDirHandle, segments);
    const fileHandle = await targetDir.getFileHandle(fileName, { create: true });
    const bytesWritten = await streamDataToFileHandle(fileHandle, entry.data);

    completed += 1;
    const record = { path: cleanPath, bytesWritten };
    written.push(record);
    if (onProgress) {
      onProgress({ completed, total: entries.length, path: cleanPath, bytesWritten });
    }
  }

  return written;
}

/**
 * Recursively scan a FileSystemDirectoryHandle for image/media files.
 * @param {any} dirHandle
 * @param {{ extensions?: string[], prefix?: string }} [options]
 */
export async function scanDirectoryFiles(dirHandle, options = {}) {
  const {
    extensions = ['jpg', 'jpeg', 'png', 'webp', 'avif', 'gif', 'bmp', 'svg'],
    prefix = ''
  } = options;
  const extSet = new Set(extensions.map((e) => e.toLowerCase().replace(/^\./, '')));
  const found = [];

  for await (const entry of dirHandle.values()) {
    const relPath = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.kind === 'directory') {
      const nested = await scanDirectoryFiles(entry, { extensions, prefix: relPath });
      found.push(...nested);
    } else if (entry.kind === 'file') {
      const ext = entry.name.includes('.') ? entry.name.split('.').pop().toLowerCase() : '';
      if (extSet.size === 0 || extSet.has(ext)) {
        const file = await entry.getFile();
        found.push({
          relativePath: relPath,
          name: entry.name,
          size: file.size,
          lastModified: file.lastModified,
          file,
          handle: entry
        });
      }
    }
  }

  return found;
}

/**
 * Local "Watch Folder" helper that periodically rescans a FileSystemDirectoryHandle and emits new/updated files (Feature 317).
 * @param {any} dirHandle
 * @param {{ intervalMs?: number, extensions?: string[], onNewFiles: (files: Array<any>) => void | Promise<void> }} options
 */
export function createDirectoryWatcher(dirHandle, options) {
  const { intervalMs = 2500, extensions, onNewFiles, onError } = options;
  const seenFingerprints = new Map();
  let timer = null;
  let scanning = false;

  async function scanOnce() {
    if (scanning) return [];
    scanning = true;
    try {
      const all = await scanDirectoryFiles(dirHandle, { extensions });
      const fresh = [];
      for (const item of all) {
        const fingerprint = `${item.size}:${item.lastModified}`;
        if (seenFingerprints.get(item.relativePath) !== fingerprint) {
          seenFingerprints.set(item.relativePath, fingerprint);
          fresh.push(item);
        }
      }
      if (fresh.length > 0 && onNewFiles) {
        await onNewFiles(fresh);
      }
      return fresh;
    } finally {
      scanning = false;
    }
  }

  return {
    scanOnce,
    start() {
      if (timer !== null) return;
      timer = setInterval(() => {
        scanOnce().catch((error) => onError?.(error));
      }, intervalMs);
    },
    stop() {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    },
    get isRunning() {
      return timer !== null;
    }
  };
}

/**
 * OPFS (Origin Private File System) streaming scratch store so large 100+ image batches
 * offload encoded outputs to disk instead of keeping all blobs in RAM (Feature 301).
 * @param {{ getRoot?: () => Promise<any>, namespace?: string }} [options]
 */
export function createOpfsScratchStore(options = {}) {
  const {
    namespace = 'pixlim-batch-scratch',
    getRoot = () => {
      if (!isOpfsSupported()) {
        throw new Error('OPFS não suportado neste ambiente.');
      }
      return globalThis.navigator.storage.getDirectory();
    }
  } = options;

  async function getNamespaceDir() {
    const root = await getRoot();
    return root.getDirectoryHandle(namespace, { create: true });
  }

  function safeKey(key) {
    return String(key).replace(/[^a-zA-Z0-9._-]/g, '_');
  }

  return {
    async write(key, data) {
      const dir = await getNamespaceDir();
      const fh = await dir.getFileHandle(safeKey(key), { create: true });
      const bytesWritten = await streamDataToFileHandle(fh, data);
      return { key: safeKey(key), bytesWritten };
    },

    async readFile(key) {
      const dir = await getNamespaceDir();
      const fh = await dir.getFileHandle(safeKey(key), { create: false });
      return fh.getFile();
    },

    async readBytes(key) {
      const file = await this.readFile(key);
      return new Uint8Array(await file.arrayBuffer());
    },

    async remove(key) {
      const dir = await getNamespaceDir();
      await dir.removeEntry(safeKey(key));
    },

    async list() {
      const dir = await getNamespaceDir();
      const keys = [];
      for await (const entry of dir.values()) {
        if (entry.kind === 'file') keys.push(entry.name);
      }
      return keys;
    },

    async clear() {
      const root = await getRoot();
      try {
        await root.removeEntry(namespace, { recursive: true });
      } catch {
        // Ignore if directory does not exist yet
      }
    }
  };
}
