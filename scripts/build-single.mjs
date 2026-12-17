import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const LINK_TAG_RE = /<link\b([^>]*)\/?>/gi;
const MODULE_SCRIPT_RE = /<script\b([^>]*)>\s*<\/script>/gi;
const ATTR_RE = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const PORTABLE_META = '<meta name="pixlim-portable" content="true" />';

function parseAttributes(attrString) {
  const attrs = new Map();
  let match;
  ATTR_RE.lastIndex = 0;
  while ((match = ATTR_RE.exec(attrString)) !== null) {
    attrs.set(match[1].toLowerCase(), match[2] ?? match[3] ?? '');
  }
  return attrs;
}

function isExternalUrl(href) {
  return /^(?:https?:)?\/\//i.test(href) || /^data:/i.test(href);
}

/**
 * Strip external service worker registration statements for `file://` portability.
 *
 * @param {string} code
 * @returns {string}
 */
function stripServiceWorkerRegistration(code) {
  let result = code;

  // Remove `if ('serviceWorker' in navigator) { ... }` blocks containing `.register(`
  const blockRe = /if\s*\(\s*['"]serviceWorker['"]\s+in\s+navigator\s*\)\s*\{/g;
  let match;
  while ((match = blockRe.exec(result)) !== null) {
    const start = match.index;
    let depth = 1;
    let i = match.index + match[0].length;
    while (i < result.length && depth > 0) {
      if (result[i] === '{') depth++;
      else if (result[i] === '}') depth--;
      i++;
    }
    if (depth === 0) {
      const block = result.slice(start, i);
      if (/serviceWorker\s*\.register\s*\(/.test(block)) {
        result = `${result.slice(0, start)}${result.slice(i)}`;
        blockRe.lastIndex = start;
        continue;
      }
    }
    blockRe.lastIndex = match.index + match[0].length;
  }

  // Remove single-line `if ('serviceWorker' in navigator) navigator.serviceWorker.register(...);`
  result = result.replace(
    /if\s*\(\s*['"]serviceWorker['"]\s+in\s+navigator\s*\)\s*navigator\.serviceWorker\.register\([^;\n]*\)(?:\.catch\([^;\n]*\))?;?/g,
    ''
  );

  // Remove any remaining standalone `navigator.serviceWorker.register(...);`
  result = result.replace(
    /navigator\.serviceWorker\.register\([^;\n]*\)(?:\.catch\([^;\n]*\))?;?/g,
    ''
  );

  return result.replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Replace local `<link rel="stylesheet" href="...">` tags with inline `<style>` blocks.
 *
 * @param {string} html
 * @param {(href: string) => string} readFileFn
 * @returns {string}
 */
export function inlineStylesheets(html, readFileFn) {
  if (typeof html !== 'string') {
    throw new TypeError('html must be a string');
  }
  if (typeof readFileFn !== 'function') {
    throw new TypeError('readFileFn must be a function');
  }

  return html.replace(LINK_TAG_RE, (fullTag, attrString) => {
    const attrs = parseAttributes(attrString);
    const rel = attrs.get('rel');
    const href = attrs.get('href');

    if (!rel || rel.toLowerCase() !== 'stylesheet' || !href || isExternalUrl(href)) {
      return fullTag;
    }

    const css = String(readFileFn(href) ?? '');
    return `<style>\n${css}\n</style>`;
  });
}

/**
 * Replace `<script type="module" src="...">` with an inline `<script type="module">`
 * while stripping external service worker registration for `file://` portability.
 *
 * @param {string} html
 * @param {string} entryCode
 * @returns {string}
 */
export function inlineModuleBundle(html, entryCode) {
  if (typeof html !== 'string') {
    throw new TypeError('html must be a string');
  }
  if (typeof entryCode !== 'string') {
    throw new TypeError('entryCode must be a string');
  }

  const sanitized = stripServiceWorkerRegistration(entryCode)
    .replace(/<\/script/gi, '<\\/script');

  return html.replace(MODULE_SCRIPT_RE, (fullTag, attrString) => {
    const attrs = parseAttributes(attrString);
    const type = attrs.get('type');
    const src = attrs.get('src');

    if (!type || type.toLowerCase() !== 'module' || !src || isExternalUrl(src)) {
      return fullTag;
    }

    return `<script type="module">\n${sanitized}\n</script>`;
  });
}

function toPosixModuleId(absPath, rootDir) {
  return path.relative(rootDir, absPath).split(path.sep).join('/');
}

function parseNamedSpecifiers(rawList) {
  return rawList
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const asMatch = part.match(/^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/);
      if (asMatch) {
        return { imported: asMatch[1], local: asMatch[2] };
      }
      return { imported: part, local: part };
    });
}

function extractBindingNames(declText) {
  const names = [];
  let i = 0;
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let expectingKey = false;
  let expectIdent = true;

  while (i < declText.length) {
    const ch = declText[i];
    if (inSingle) {
      if (ch === '\\') { i += 2; continue; }
      if (ch === "'") inSingle = false;
      i++;
      continue;
    }
    if (inDouble) {
      if (ch === '\\') { i += 2; continue; }
      if (ch === '"') inDouble = false;
      i++;
      continue;
    }
    if (inTemplate) {
      if (ch === '\\') { i += 2; continue; }
      if (ch === '`') inTemplate = false;
      i++;
      continue;
    }
    if (ch === "'") { inSingle = true; i++; continue; }
    if (ch === '"') { inDouble = true; i++; continue; }
    if (ch === '`') { inTemplate = true; i++; continue; }
    if (ch === '/' && declText[i + 1] === '/') {
      const nl = declText.indexOf('\n', i);
      i = nl === -1 ? declText.length : nl + 1;
      continue;
    }
    if (ch === '/' && declText[i + 1] === '*') {
      const end = declText.indexOf('*/', i + 2);
      i = end === -1 ? declText.length : end + 2;
      continue;
    }

    if (depth === 0) {
      if (ch === ';' || ch === '\n') {
        if (!expectIdent) break;
      }
      if (ch === '=') {
        expectIdent = false;
        i++;
        continue;
      }
      if (ch === ',' && !expectIdent) {
        expectIdent = true;
        i++;
        continue;
      }
    }

    if (ch === '{' || ch === '[' || ch === '(') {
      depth++;
      if (ch === '{' && expectIdent) expectingKey = true;
      i++;
      continue;
    }
    if (ch === '}' || ch === ']' || ch === ')') {
      depth = Math.max(0, depth - 1);
      if (depth === 0) expectingKey = false;
      i++;
      continue;
    }

    if (expectIdent && /[A-Za-z_$]/.test(ch)) {
      const m = declText.slice(i).match(/^[A-Za-z_$][\w$]*/);
      const word = m[0];
      i += word.length;
      while (i < declText.length && /\s/.test(declText[i])) i++;
      if (expectingKey && declText[i] === ':') {
        i++;
        continue;
      }
      if (word !== 'let' && word !== 'const' && word !== 'var') {
        names.push(word);
      }
      if (depth === 0) expectIdent = false;
      continue;
    }

    i++;
  }
  return names;
}

function readStatementEnd(code, start) {
  let i = start;
  let braceDepth = 0;
  let parenDepth = 0;
  let bracketDepth = 0;
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;

  while (i < code.length) {
    const ch = code[i];
    if (inSingle) {
      if (ch === '\\') { i += 2; continue; }
      if (ch === "'") inSingle = false;
      i++;
      continue;
    }
    if (inDouble) {
      if (ch === '\\') { i += 2; continue; }
      if (ch === '"') inDouble = false;
      i++;
      continue;
    }
    if (inTemplate) {
      if (ch === '\\') { i += 2; continue; }
      if (ch === '`') inTemplate = false;
      i++;
      continue;
    }
    if (ch === "'") { inSingle = true; i++; continue; }
    if (ch === '"') { inDouble = true; i++; continue; }
    if (ch === '`') { inTemplate = true; i++; continue; }
    if (ch === '/' && code[i + 1] === '/') {
      const nl = code.indexOf('\n', i);
      i = nl === -1 ? code.length : nl + 1;
      continue;
    }
    if (ch === '/' && code[i + 1] === '*') {
      const end = code.indexOf('*/', i + 2);
      i = end === -1 ? code.length : end + 2;
      continue;
    }
    if (ch === '{') braceDepth++;
    else if (ch === '}') braceDepth = Math.max(0, braceDepth - 1);
    else if (ch === '(') parenDepth++;
    else if (ch === ')') parenDepth = Math.max(0, parenDepth - 1);
    else if (ch === '[') bracketDepth++;
    else if (ch === ']') bracketDepth = Math.max(0, bracketDepth - 1);
    else if (ch === ';' && braceDepth === 0 && parenDepth === 0 && bracketDepth === 0) {
      return i + 1;
    }
    i++;
  }
  return code.length;
}

function buildImportReplacement(clause, targetId) {
  const trimmed = clause.trim();
  if (trimmed.startsWith('*')) {
    const m = trimmed.match(/^\*\s+as\s+([A-Za-z_$][\w$]*)$/);
    if (m) return `const ${m[1]} = await __import(${JSON.stringify(targetId)});`;
  }
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    const specs = parseNamedSpecifiers(trimmed.slice(1, -1))
      .map(({ imported, local }) => (imported === local ? imported : `${imported}: ${local}`));
    return `const { ${specs.join(', ')} } = await __import(${JSON.stringify(targetId)});`;
  }
  const defaultAndNamed = trimmed.match(/^([A-Za-z_$][\w$]*)\s*,\s*\{([\s\S]*)\}$/);
  if (defaultAndNamed) {
    const specs = parseNamedSpecifiers(defaultAndNamed[2])
      .map(({ imported, local }) => (imported === local ? imported : `${imported}: ${local}`));
    return `const { default: ${defaultAndNamed[1]}, ${specs.join(', ')} } = await __import(${JSON.stringify(targetId)});`;
  }
  const defaultAndNs = trimmed.match(/^([A-Za-z_$][\w$]*)\s*,\s*\*\s+as\s+([A-Za-z_$][\w$]*)$/);
  if (defaultAndNs) {
    return `const ${defaultAndNs[2]} = await __import(${JSON.stringify(targetId)}); const ${defaultAndNs[1]} = ${defaultAndNs[2]}.default;`;
  }
  return `const { default: ${trimmed} } = await __import(${JSON.stringify(targetId)});`;
}

function transformModuleSource(code, filePath, rootDir, onDependency) {
  const dir = path.dirname(filePath);
  const exportsToRegister = [];
  let reexportCounter = 0;
  let out = '';
  let i = 0;
  let braceDepth = 0;
  const templateBraceStack = [];
  let canBeRegex = true;
  let atStatementStart = true;

  const resolveRel = (specifier) => {
    const abs = path.resolve(dir, specifier);
    onDependency(abs);
    return toPosixModuleId(abs, rootDir);
  };

  while (i < code.length) {
    const ch = code[i];

    // Comments
    if (ch === '/' && code[i + 1] === '/') {
      const nl = code.indexOf('\n', i);
      const end = nl === -1 ? code.length : nl + 1;
      out += code.slice(i, end);
      i = end;
      continue;
    }
    if (ch === '/' && code[i + 1] === '*') {
      const end = code.indexOf('*/', i + 2);
      const stop = end === -1 ? code.length : end + 2;
      out += code.slice(i, stop);
      i = stop;
      continue;
    }

    // Strings
    if (ch === "'" || ch === '"') {
      const quote = ch;
      let j = i + 1;
      while (j < code.length) {
        if (code[j] === '\\') { j += 2; continue; }
        if (code[j] === quote) { j++; break; }
        j++;
      }
      out += code.slice(i, j);
      i = j;
      canBeRegex = false;
      atStatementStart = false;
      continue;
    }

    // Template literals
    if (ch === '`') {
      let j = i + 1;
      while (j < code.length) {
        if (code[j] === '\\') { j += 2; continue; }
        if (code[j] === '$' && code[j + 1] === '{') {
          j += 2;
          templateBraceStack.push(braceDepth);
          braceDepth++;
          canBeRegex = true;
          break;
        }
        if (code[j] === '`') {
          j++;
          canBeRegex = false;
          atStatementStart = false;
          break;
        }
        j++;
      }
      out += code.slice(i, j);
      i = j;
      continue;
    }

    // Regex literal
    if (ch === '/' && canBeRegex) {
      let j = i + 1;
      let inClass = false;
      while (j < code.length) {
        if (code[j] === '\\') { j += 2; continue; }
        if (code[j] === '[' && !inClass) inClass = true;
        else if (code[j] === ']' && inClass) inClass = false;
        else if (code[j] === '/' && !inClass) {
          j++;
          while (j < code.length && /[a-z]/i.test(code[j])) j++;
          break;
        }
        j++;
      }
      out += code.slice(i, j);
      i = j;
      canBeRegex = false;
      atStatementStart = false;
      continue;
    }

    // Braces (including template expression closing)
    if (ch === '{') {
      braceDepth++;
      out += ch;
      i++;
      canBeRegex = true;
      atStatementStart = true;
      continue;
    }
    if (ch === '}') {
      braceDepth = Math.max(0, braceDepth - 1);
      if (templateBraceStack.length > 0 && templateBraceStack[templateBraceStack.length - 1] === braceDepth) {
        templateBraceStack.pop();
        let j = i + 1;
        while (j < code.length) {
          if (code[j] === '\\') { j += 2; continue; }
          if (code[j] === '$' && code[j + 1] === '{') {
            j += 2;
            templateBraceStack.push(braceDepth);
            braceDepth++;
            canBeRegex = true;
            break;
          }
          if (code[j] === '`') {
            j++;
            canBeRegex = false;
            atStatementStart = false;
            break;
          }
          j++;
        }
        out += code.slice(i, j);
        i = j;
        continue;
      }
      out += ch;
      i++;
      canBeRegex = false;
      atStatementStart = true;
      continue;
    }

    // Dynamic import('./...')
    if (code.startsWith('import', i) && (i === 0 || !/[\w$.]/.test(code[i - 1]))) {
      const dynMatch = code.slice(i).match(/^import\s*\(\s*(['"])(\.\.?\/[^'"]+)\1\s*\)/);
      if (dynMatch) {
        const targetId = resolveRel(dynMatch[2]);
        out += `__import(${JSON.stringify(targetId)})`;
        i += dynMatch[0].length;
        canBeRegex = false;
        atStatementStart = false;
        continue;
      }
    }

    // Top-level static import / export
    if (braceDepth === 0 && atStatementStart) {
      if (code.startsWith('import', i) && /[\s{*'\"]/.test(code[i + 6] || '')) {
        const sideEffectMatch = code.slice(i).match(/^import\s*(['"])(\.\.?\/[^'"]+)\1\s*;?/);
        if (sideEffectMatch) {
          const targetId = resolveRel(sideEffectMatch[2]);
          out += `await __import(${JSON.stringify(targetId)});`;
          i += sideEffectMatch[0].length;
          atStatementStart = true;
          canBeRegex = true;
          continue;
        }

        const fromMatch = code.slice(i).match(/^import\s+([\s\S]*?)\s+from\s*(['"])(\.\.?\/[^'"]+)\2\s*;?/);
        if (fromMatch) {
          const targetId = resolveRel(fromMatch[3]);
          out += buildImportReplacement(fromMatch[1], targetId);
          i += fromMatch[0].length;
          atStatementStart = true;
          canBeRegex = true;
          continue;
        }
      }

      if (code.startsWith('export', i) && /[\s{*]/ .test(code[i + 6] || '')) {
        const rest = code.slice(i);

        // export * from './...'
        const starFrom = rest.match(/^export\s*\*\s*from\s*(['"])(\.\.?\/[^'"]+)\1\s*;?/);
        if (starFrom) {
          const targetId = resolveRel(starFrom[2]);
          const tmp = `__re_${reexportCounter++}`;
          out += `const ${tmp} = await __import(${JSON.stringify(targetId)}); for (const __k of Object.keys(${tmp})) { if (__k !== 'default') Object.defineProperty(__exports, __k, { enumerable: true, get: () => ${tmp}[__k] }); }`;
          i += starFrom[0].length;
          atStatementStart = true;
          canBeRegex = true;
          continue;
        }

        // export * as ns from './...'
        const starAsFrom = rest.match(/^export\s*\*\s*as\s+([A-Za-z_$][\w$]*)\s+from\s*(['"])(\.\.?\/[^'"]+)\2\s*;?/);
        if (starAsFrom) {
          const targetId = resolveRel(starAsFrom[3]);
          out += `__exports.${starAsFrom[1]} = await __import(${JSON.stringify(targetId)});`;
          i += starAsFrom[0].length;
          atStatementStart = true;
          canBeRegex = true;
          continue;
        }

        // export { ... } from './...'
        const namedFrom = rest.match(/^export\s*\{([\s\S]*?)\}\s*from\s*(['"])(\.\.?\/[^'"]+)\2\s*;?/);
        if (namedFrom) {
          const targetId = resolveRel(namedFrom[3]);
          const tmp = `__re_${reexportCounter++}`;
          const specs = parseNamedSpecifiers(namedFrom[1]);
          const assigns = specs.map(({ imported, local }) =>
            `Object.defineProperty(__exports, ${JSON.stringify(local)}, { enumerable: true, get: () => ${tmp}[${JSON.stringify(imported)}] });`
          );
          out += `const ${tmp} = await __import(${JSON.stringify(targetId)}); ${assigns.join(' ')}`;
          i += namedFrom[0].length;
          atStatementStart = true;
          canBeRegex = true;
          continue;
        }

        // export { a, b as c }
        const namedLocal = rest.match(/^export\s*\{([\s\S]*?)\}\s*;?/);
        if (namedLocal) {
          const specs = parseNamedSpecifiers(namedLocal[1]);
          for (const { imported, local } of specs) {
            exportsToRegister.push({ exported: local, local: imported });
          }
          i += namedLocal[0].length;
          atStatementStart = true;
          canBeRegex = true;
          continue;
        }

        // export default ...
        const defMatch = rest.match(/^export\s+default\s+/);
        if (defMatch) {
          out += '__exports.default = ';
          i += defMatch[0].length;
          atStatementStart = false;
          canBeRegex = true;
          continue;
        }

        // export async function name / export function name
        const fnMatch = rest.match(/^export\s+(async\s+function\*?\s+|function\*?\s+)([A-Za-z_$][\w$]*)/);
        if (fnMatch) {
          exportsToRegister.push({ exported: fnMatch[2], local: fnMatch[2] });
          out += fnMatch[1] + fnMatch[2];
          i += fnMatch[0].length;
          atStatementStart = false;
          canBeRegex = false;
          continue;
        }

        // export class Name
        const clsMatch = rest.match(/^export\s+class\s+([A-Za-z_$][\w$]*)/);
        if (clsMatch) {
          exportsToRegister.push({ exported: clsMatch[1], local: clsMatch[1] });
          out += `class ${clsMatch[1]}`;
          i += clsMatch[0].length;
          atStatementStart = false;
          canBeRegex = false;
          continue;
        }

        // export const/let/var ...
        const varMatch = rest.match(/^export\s+(const|let|var)\s+/);
        if (varMatch) {
          const stmtEnd = readStatementEnd(code, i + varMatch[0].length);
          const declSlice = code.slice(i + varMatch[0].length, stmtEnd);
          for (const name of extractBindingNames(declSlice)) {
            exportsToRegister.push({ exported: name, local: name });
          }
          out += `${varMatch[1]} `;
          i += varMatch[0].length;
          atStatementStart = false;
          canBeRegex = false;
          continue;
        }
      }
    }

    if (/\s/.test(ch)) {
      out += ch;
      i++;
      continue;
    }

    if (ch === ';') {
      out += ch;
      i++;
      canBeRegex = true;
      atStatementStart = true;
      continue;
    }

    if ('([,:=!?&|^~+-*%<>'.includes(ch)) {
      canBeRegex = true;
    } else if (/[A-Za-z_$]/.test(ch)) {
      const wordMatch = code.slice(i).match(/^[A-Za-z_$][\w$]*/);
      const word = wordMatch[0];
      out += word;
      i += word.length;
      canBeRegex = /^(?:return|throw|case|typeof|void|delete|await|yield|in|of)$/.test(word);
      atStatementStart = false;
      continue;
    } else {
      canBeRegex = false;
    }

    atStatementStart = false;
    out += ch;
    i++;
  }

  if (exportsToRegister.length > 0) {
    const regs = exportsToRegister.map(
      ({ exported, local }) =>
        `Object.defineProperty(__exports, ${JSON.stringify(exported)}, { enumerable: true, get: () => ${local} });`
    );
    out += `\n${regs.join('\n')}`;
  }

  return out;
}

/**
 * Bundle an entry ES module and all of its relative static and dynamic imports
 * into a self-contained script with no unresolved relative imports.
 *
 * @param {string} entryPath
 * @param {string} [rootDir]
 * @returns {Promise<string>}
 */
export async function bundleRelativeModules(entryPath, rootDir = path.dirname(entryPath)) {
  const absEntry = path.resolve(entryPath);
  const absRoot = path.resolve(rootDir);
  const entryId = toPosixModuleId(absEntry, absRoot);

  const visited = new Set();
  const queue = [absEntry];
  const entries = [];

  while (queue.length > 0) {
    const current = queue.shift();
    if (visited.has(current)) continue;
    visited.add(current);

    const id = toPosixModuleId(current, absRoot);
    const source = await readFile(current, 'utf8');
    const transformed = transformModuleSource(source, current, absRoot, (depPath) => {
      if (!visited.has(depPath)) {
        queue.push(depPath);
      }
    });
    entries.push({ id, code: transformed });
  }

  const moduleDefinitions = entries
    .map(({ id, code }) => `  ${JSON.stringify(id)}: async (__exports, __import) => {\n${code}\n  }`)
    .join(',\n');

  return [
    'const __pixlimModules = {',
    moduleDefinitions,
    '};',
    'const __pixlimCache = new Map();',
    'async function __pixlimImport(id) {',
    '  if (__pixlimCache.has(id)) return __pixlimCache.get(id);',
    '  const factory = __pixlimModules[id];',
    '  if (!factory) throw new Error(`Module not found in portable bundle: ${id}`);',
    '  const exports = {};',
    '  const promise = (async () => {',
    '    await factory(exports, __pixlimImport);',
    '    return exports;',
    '  })();',
    '  __pixlimCache.set(id, promise);',
    '  return promise;',
    '}',
    `await __pixlimImport(${JSON.stringify(entryId)});`
  ].join('\n');
}

/**
 * Build a self-contained portable HTML document with inlined CSS, inlined JS,
 * and a `pixlim-portable` meta marker.
 *
 * @param {{ html: string, css?: string, js?: string }} options
 * @returns {string}
 */
export function buildPortableHtml({ html, css = '', js = '' }) {
  if (typeof html !== 'string') {
    throw new TypeError('html must be a string');
  }

  let output = inlineStylesheets(html, () => css);
  if (css && !/<style\b/i.test(output)) {
    output = output.replace(/<\/head>/i, () => `<style>\n${css}\n</style>\n</head>`);
  }

  // Strip PWA manifest links which are unsupported under file://
  output = output.replace(LINK_TAG_RE, (fullTag, attrString) => {
    const attrs = parseAttributes(attrString);
    return attrs.get('rel')?.toLowerCase() === 'manifest' ? '' : fullTag;
  });

  output = inlineModuleBundle(output, js);
  if (js && !/<script\b[^>]*type=["']module["'][^>]*>/i.test(output)) {
    const sanitized = stripServiceWorkerRegistration(js).replace(/<\/script/gi, '<\\/script');
    output = output.replace(
      /<\/body>/i,
      () => `<script type="module">\n${sanitized}\n</script>\n</body>`
    );
  }

  if (!/name=["']pixlim-portable["']/i.test(output)) {
    if (/<head\b[^>]*>/i.test(output)) {
      output = output.replace(/<head\b[^>]*>/i, (headTag) => `${headTag}\n    ${PORTABLE_META}`);
    } else {
      output = `${PORTABLE_META}\n${output}`;
    }
  }

  if (!/^\s*<!DOCTYPE\s+html>/i.test(output)) {
    output = `<!DOCTYPE html>\n${output}`;
  }

  return output;
}

function parseOutArg(argv, rootDir) {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--out=')) {
      return path.resolve(rootDir, arg.slice('--out='.length));
    }
    if (arg === '--out' && argv[i + 1]) {
      return path.resolve(rootDir, argv[i + 1]);
    }
  }
  return path.resolve(rootDir, 'dist/pixlim-single.html');
}

async function runCli() {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const rootDir = path.resolve(__dirname, '..');
  const outPath = parseOutArg(process.argv.slice(2), rootDir);

  const html = await readFile(path.resolve(rootDir, 'index.html'), 'utf8');

  // Collect all local stylesheets referenced in index.html
  const cssParts = [];
  let match;
  LINK_TAG_RE.lastIndex = 0;
  while ((match = LINK_TAG_RE.exec(html)) !== null) {
    const attrs = parseAttributes(match[1]);
    const href = attrs.get('href');
    if (attrs.get('rel')?.toLowerCase() === 'stylesheet' && href && !isExternalUrl(href)) {
      cssParts.push(await readFile(path.resolve(rootDir, href), 'utf8'));
    }
  }
  const css = cssParts.join('\n');

  // Locate entry module script in index.html (fallback to src/main.js)
  let entryHref = 'src/main.js';
  MODULE_SCRIPT_RE.lastIndex = 0;
  while ((match = MODULE_SCRIPT_RE.exec(html)) !== null) {
    const attrs = parseAttributes(match[1]);
    const src = attrs.get('src');
    if (attrs.get('type')?.toLowerCase() === 'module' && src && !isExternalUrl(src)) {
      entryHref = src;
      break;
    }
  }
  const js = await bundleRelativeModules(path.resolve(rootDir, entryHref), rootDir);

  const portableHtml = buildPortableHtml({ html, css, js });
  await mkdir(path.dirname(outPath), { recursive: true });
  await writeFile(outPath, portableHtml, 'utf8');

  console.log(`Built portable single-file HTML: ${outPath}`);
}

const isMain = Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  await runCli();
}
