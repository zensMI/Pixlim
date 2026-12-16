/**
 * Batch Rename Token Engine (Module 13: Features 304–305).
 * Supports {name}, {slug}, {date}, {seq}, {ext}, {width}, {height}, {format}, {preset}.
 */

/**
 * Convert arbitrary text into an ASCII URL/file-safe slug without accents or spaces.
 * @param {string} text
 * @returns {string}
 */
export function slugifyText(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function splitBaseAndExt(filename) {
  const baseOnly = String(filename || 'imagem').split(/[\\/]/).pop() || 'imagem';
  const dot = baseOnly.lastIndexOf('.');
  if (dot <= 0) return { base: baseOnly, ext: '' };
  return {
    base: baseOnly.slice(0, dot),
    ext: baseOnly.slice(dot + 1).toLowerCase()
  };
}

function formatDateToken(dateInput) {
  const d = dateInput instanceof Date ? dateInput : dateInput ? new Date(dateInput) : new Date();
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Format a single output filename from a token pattern and item metadata.
 * @param {string} pattern - e.g. '{slug}-{date}-{seq}'
 * @param {Object} context
 * @param {string} context.originalName
 * @param {number} [context.seq=1]
 * @param {Date|string|number} [context.date]
 * @param {string} [context.ext]
 * @param {number} [context.width]
 * @param {number} [context.height]
 * @param {string} [context.format]
 * @param {string} [context.preset]
 * @param {Object} [options]
 * @param {number} [options.seqPadding=3]
 * @param {string} [options.prefix='']
 * @param {string} [options.suffix='']
 * @param {string} [options.find='']
 * @param {string} [options.replace='']
 * @param {boolean} [options.lowercase=false]
 * @param {boolean} [options.slugify=false]
 * @returns {string}
 */
export function formatRenameToken(pattern, context, options = {}) {
  const {
    seqPadding = 3,
    prefix = '',
    suffix = '',
    find = '',
    replace = '',
    lowercase = false,
    slugify = false
  } = options;

  const parsed = splitBaseAndExt(context.originalName);
  let baseName = parsed.base;
  if (find) {
    baseName = baseName.split(find).join(replace);
  }

  const outFormat = String(context.format || context.ext || parsed.ext || 'webp')
    .toLowerCase()
    .replace(/^\./, '');
  const outExt = outFormat === 'jpeg' ? 'jpg' : outFormat;
  const seqStr = String(Math.max(0, Number(context.seq ?? 1))).padStart(seqPadding, '0');
  const dateStr =
    typeof context.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(context.date)
      ? context.date
      : formatDateToken(context.date);
  const slugStr = slugifyText(baseName) || 'imagem';

  const activePattern = pattern && String(pattern).trim() ? String(pattern) : '{name}';
  const hasExtToken = activePattern.includes('{ext}');

  const tokens = {
    name: baseName,
    slug: slugStr,
    date: dateStr,
    data: context.captureDate || 'sem-data',
    camera: context.camera || 'sem-camera',
    seq: seqStr,
    ext: outExt,
    width: context.width != null ? String(context.width) : '',
    height: context.height != null ? String(context.height) : '',
    format: outFormat,
    preset: context.preset ? String(context.preset) : ''
  };

  let stem = activePattern.replace(/\{(name|slug|date|data|camera|seq|ext|width|height|format|preset)\}/g, (_, key) => {
    return tokens[key] ?? '';
  });

  if (hasExtToken) {
    // Separate explicit extension if {ext} was placed at end
    const dot = stem.lastIndexOf(`.${outExt}`);
    if (dot > 0 && dot === stem.length - outExt.length - 1) {
      stem = stem.slice(0, dot);
    }
  }

  stem = `${prefix}${stem}${suffix}`;
  if (slugify) {
    stem = slugifyText(stem) || 'imagem';
  } else if (lowercase) {
    stem = stem.toLowerCase();
  }

  // Sanitize illegal filename characters
  stem = stem.replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').trim() || 'imagem';

  return outExt ? `${stem}.${outExt}` : stem;
}

/**
 * Rename an entire batch of items with sequential numbering and automatic collision resolution.
 * @param {Array<{ name: string, format?: string, ext?: string, width?: number, height?: number, preset?: string }>} items
 * @param {Object} [options]
 * @param {string} [options.pattern='{name}']
 * @param {number} [options.seqStart=1]
 * @param {number} [options.seqPadding=3]
 * @param {Date|string|number} [options.date]
 * @param {string} [options.prefix]
 * @param {string} [options.suffix]
 * @param {string} [options.find]
 * @param {string} [options.replace]
 * @param {boolean} [options.lowercase]
 * @param {boolean} [options.slugify]
 * @returns {Array<{ originalName: string, outputName: string, seq: number }>}
 */
export function renameBatchItems(items, options = {}) {
  const { pattern = '{name}', seqStart = 1, date, ...rest } = options;
  const seen = new Map();

  return items.map((item, idx) => {
    const seq = seqStart + idx;
    let candidate = formatRenameToken(
      pattern,
      {
        originalName: item.name,
        seq,
        date,
        ext: item.ext,
        format: item.format,
        width: item.width,
        height: item.height,
        preset: item.preset
      },
      rest
    );

    const key = candidate.toLowerCase();
    if (seen.has(key)) {
      const count = seen.get(key) + 1;
      seen.set(key, count);
      const dot = candidate.lastIndexOf('.');
      candidate =
        dot > 0
          ? `${candidate.slice(0, dot)}-${count}${candidate.slice(dot)}`
          : `${candidate}-${count}`;
    } else {
      seen.set(key, 1);
    }

    return {
      originalName: item.name,
      outputName: candidate,
      seq
    };
  });
}
