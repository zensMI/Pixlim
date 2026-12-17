/**
 * Offline OCR text translation (PT <-> EN <-> ES) with custom glossary support.
 * 100% local, zero external dependencies or network downloads.
 */

import { runOptionalOnnxModel, shouldUseOnnx } from './onnx-m16.js';

export const SUPPORTED_LANGUAGES = Object.freeze(['pt', 'en', 'es']);

// [pt, en, es] — arrays provide synonyms; index 0 is the canonical target form.
const LEXICON = [
  // Multi-word phrases (longest phrases first for clarity)
  ['saída de emergência', 'emergency exit', 'salida de emergencia'],
  ['cartão de crédito', 'credit card', 'tarjeta de crédito'],
  ['cartão de débito', 'debit card', 'tarjeta de débito'],
  ['proibido estacionar', 'no parking', 'prohibido estacionar'],
  ['proibido fumar', 'no smoking', 'prohibido fumar'],
  ['fora de serviço', 'out of order', 'fuera de servicio'],
  ['somente funcionários', 'staff only', 'solo personal'],
  ['não entre', 'do not enter', 'no entre'],
  ['wifi grátis', 'free wifi', 'wifi gratis'],
  ['nota fiscal', 'tax invoice', 'factura fiscal'],
  ['iniciar sessão', 'login', 'iniciar sesión'],
  ['encerrar sessão', 'logout', 'cerrar sesión'],
  ['bom dia', 'good morning', 'buenos días'],
  ['boa tarde', 'good afternoon', 'buenas tardes'],
  ['boa noite', 'good evening', 'buenas noches'],
  ['por favor', 'please', 'por favor'],
  [['obrigado', 'obrigada'], ['thank you', 'thanks'], ['gracias', 'muchas gracias']],

  // Signs & navigation
  ['bem-vindo', 'welcome', 'bienvenido'],
  ['saída', 'exit', 'salida'],
  ['entrada', 'entrance', 'entrada'],
  ['aberto', 'open', 'abierto'],
  ['fechado', 'closed', 'cerrado'],
  ['atenção', 'warning', 'atención'],
  ['cuidado', 'caution', 'cuidado'],
  ['perigo', 'danger', 'peligro'],
  ['proibido', 'prohibited', 'prohibido'],
  ['empurre', 'push', 'empuje'],
  ['puxe', 'pull', 'tire'],
  ['pare', 'stop', 'alto'],
  ['andar', 'floor', 'piso'],
  ['elevador', 'elevator', 'ascensor'],
  ['escadas', 'stairs', 'escaleras'],
  ['banheiro', ['restroom', 'bathroom'], 'baño'],
  ['esquerda', 'left', 'izquierda'],
  ['direita', 'right', 'derecha'],

  // Receipts, invoices & documents
  ['fatura', 'invoice', 'factura'],
  ['recibo', 'receipt', 'recibo'],
  ['subtotal', 'subtotal', 'subtotal'],
  ['total', 'total', 'total'],
  ['imposto', 'tax', 'impuesto'],
  ['desconto', 'discount', 'descuento'],
  ['preço', 'price', 'precio'],
  ['valor', 'amount', 'monto'],
  ['quantidade', 'quantity', 'cantidad'],
  ['descrição', 'description', 'descripción'],
  ['data', 'date', 'fecha'],
  ['hora', 'time', 'hora'],
  ['endereço', 'address', 'dirección'],
  ['telefone', 'phone', 'teléfono'],
  ['nome', 'name', 'nombre'],
  ['cliente', ['customer', 'client'], 'cliente'],
  ['pagamento', 'payment', 'pago'],
  ['cartão', 'card', 'tarjeta'],
  ['dinheiro', 'cash', 'efectivo'],
  ['troco', 'change', 'cambio'],
  ['número', 'number', 'número'],
  ['nota', 'note', 'nota'],
  ['notas', 'notes', 'notas'],
  ['página', 'page', 'página'],
  ['resumo', 'summary', 'resumen'],
  ['título', 'title', 'título'],

  // UI & software
  ['arquivo', 'file', 'archivo'],
  ['imagem', 'image', 'imagen'],
  ['salvar', 'save', 'guardar'],
  ['fechar', 'close', 'cerrar'],
  ['cancelar', 'cancel', 'cancelar'],
  ['confirmar', 'confirm', 'confirmar'],
  ['excluir', 'delete', 'eliminar'],
  ['editar', 'edit', 'editar'],
  ['buscar', 'search', 'buscar'],
  ['configurações', 'settings', 'configuración'],
  ['ajuda', 'help', 'ayuda'],
  ['erro', 'error', 'error'],
  ['sucesso', 'success', 'éxito'],
  ['enviar', 'submit', 'enviar'],
  ['baixar', 'download', 'descargar'],
  ['próximo', 'next', 'siguiente'],
  ['anterior', 'previous', 'anterior'],
  ['voltar', 'back', 'volver'],
  ['continuar', 'continue', 'continuar'],
  ['senha', 'password', 'contraseña'],
  ['usuário', 'username', 'usuario'],

  // Common words & connectors
  [['olá', 'oi'], ['hello', 'hi'], 'hola'],
  ['adeus', ['goodbye', 'bye'], 'adiós'],
  ['sim', 'yes', 'sí'],
  ['não', 'no', 'no'],
  ['e', 'and', 'y'],
  ['ou', 'or', 'o'],
  ['para', 'for', 'para'],
  ['com', 'with', 'con'],
  ['sem', 'without', 'sin'],
  ['de', 'from', 'de'],
  ['em', 'in', 'en'],
  ['mundo', 'world', 'mundo'],
  ['rua', 'street', 'calle'],
  ['avenida', 'avenue', 'avenida'],
  ['cidade', 'city', 'ciudad'],
  ['país', 'country', 'país'],
  ['hoje', 'today', 'hoy'],
  ['amanhã', 'tomorrow', 'mañana'],
  ['ontem', 'yesterday', 'ayer'],
  ['dia', 'day', 'día'],
  ['mês', 'month', 'mes'],
  ['ano', 'year', 'año'],
  ['água', 'water', 'agua'],
  ['café', 'coffee', 'café'],
  ['cardápio', 'menu', 'menú'],
  ['pedido', 'order', 'pedido'],
  ['mesa', 'table', 'mesa'],
  ['novo', 'new', 'nuevo'],
  ['antigo', 'old', 'antiguo'],
  ['bom', 'good', 'bueno'],
];

const LANG_INDEX = { pt: 0, en: 1, es: 2 };
const WORD_RE = /[\p{L}\p{N}]+(?:[-'’][\p{L}\p{N}]+)*/gu;
const LETTER_RE = /\p{L}/u;
const UPPER_RE = /\p{Lu}/u;
const LOWER_RE = /\p{Ll}/u;

const PAIR_MAPS = new Map();
let BUILTIN_MAX_WORDS = 1;

for (const from of SUPPORTED_LANGUAGES) {
  for (const to of SUPPORTED_LANGUAGES) {
    if (from !== to) PAIR_MAPS.set(`${from}->${to}`, new Map());
  }
}

for (const entry of LEXICON) {
  for (const from of SUPPORTED_LANGUAGES) {
    const srcRaw = entry[LANG_INDEX[from]];
    const srcForms = Array.isArray(srcRaw) ? srcRaw : [srcRaw];
    for (const to of SUPPORTED_LANGUAGES) {
      if (from === to) continue;
      const dstRaw = entry[LANG_INDEX[to]];
      const dstCanonical = Array.isArray(dstRaw) ? dstRaw[0] : dstRaw;
      const map = PAIR_MAPS.get(`${from}->${to}`);
      for (const form of srcForms) {
        const key = form.toLowerCase();
        const wordCount = key.split(/\s+/).length;
        if (wordCount > BUILTIN_MAX_WORDS) BUILTIN_MAX_WORDS = wordCount;
        if (!map.has(key)) map.set(key, dstCanonical);
      }
    }
  }
}

const DETECT_WORDS = {
  pt: new Set([
    'não', 'sim', 'olá', 'obrigado', 'obrigada', 'você', 'vocês', 'para', 'com',
    'sem', 'por', 'favor', 'está', 'estão', 'são', 'também', 'muito', 'mais',
    'menos', 'tudo', 'bom', 'boa', 'dia', 'tarde', 'noite', 'fatura', 'recibo',
    'nota', 'fiscal', 'preço', 'valor', 'endereço', 'telefone', 'nome',
    'quantidade', 'descrição', 'desconto', 'imposto', 'pagamento', 'cartão',
    'dinheiro', 'saída', 'entrada', 'aberto', 'fechado', 'atenção', 'proibido',
    'cuidado', 'empurre', 'puxe', 'esquerda', 'direita', 'rua', 'cidade',
    'país', 'arquivo', 'imagem', 'salvar', 'fechar', 'ajuda', 'erro', 'sucesso',
    'pela', 'preferência', 'emergência', 'de', 'e', 'a', 'o', 'os', 'as', 'um', 'uma',
  ]),
  en: new Set([
    'the', 'and', 'for', 'with', 'without', 'please', 'thank', 'thanks', 'you',
    'your', 'hello', 'good', 'morning', 'afternoon', 'evening', 'are', 'is',
    'was', 'were', 'this', 'that', 'from', 'into', 'not', 'very', 'more',
    'less', 'all', 'invoice', 'receipt', 'price', 'amount', 'date', 'address',
    'phone', 'name', 'quantity', 'description', 'discount', 'tax', 'payment',
    'card', 'cash', 'exit', 'entrance', 'open', 'closed', 'warning', 'caution',
    'danger', 'push', 'pull', 'welcome', 'left', 'right', 'street', 'city',
    'country', 'file', 'image', 'save', 'close', 'help', 'error', 'success',
    'enter', 'through', 'emergency', 'do', 'to', 'of', 'in', 'on',
  ]),
  es: new Set([
    'sí', 'hola', 'gracias', 'muchas', 'buenos', 'buenas', 'días', 'tardes',
    'noches', 'usted', 'ustedes', 'por', 'favor', 'está', 'están', 'son',
    'también', 'muy', 'más', 'menos', 'todo', 'bien', 'factura', 'recibo',
    'precio', 'fecha', 'dirección', 'teléfono', 'nombre', 'cantidad',
    'descripción', 'descuento', 'impuesto', 'pago', 'tarjeta', 'efectivo',
    'salida', 'entrada', 'abierto', 'cerrado', 'atención', 'prohibido',
    'cuidado', 'empuje', 'tire', 'izquierda', 'derecha', 'calle', 'ciudad',
    'país', 'archivo', 'imagen', 'guardar', 'cerrar', 'ayuda', 'error', 'éxito',
    'el', 'la', 'los', 'las', 'un', 'una', 'del', 'al', 'con', 'sin', 'pero',
    'qué', 'cómo', 'dónde', 'cuándo', 'su', 'y', 'o', 'de', 'emergencia',
  ]),
};

/**
 * Validates and normalizes a language code to 'pt' | 'en' | 'es'.
 * @param {string} lang
 * @param {string} label
 * @returns {'pt'|'en'|'es'}
 */
function normalizeLanguage(lang, label) {
  if (typeof lang !== 'string') {
    throw new RangeError(`Unsupported ${label} language: ${String(lang)}`);
  }
  const code = lang.trim().toLowerCase();
  if (!SUPPORTED_LANGUAGES.includes(code)) {
    throw new RangeError(`Unsupported ${label} language: ${lang}`);
  }
  return code;
}

/**
 * Detects whether OCR text is Portuguese ('pt'), English ('en'), or Spanish ('es').
 * @param {string} text
 * @returns {'pt'|'en'|'es'}
 */
export function detectLanguage(text) {
  if (typeof text !== 'string') {
    throw new TypeError('text must be a string');
  }
  if (!text.trim()) return 'en';

  const scores = { pt: 0, en: 0, es: 0 };

  const ptUnique = text.match(/[ãõç]/giu);
  if (ptUnique) scores.pt += ptUnique.length * 4;
  const ptSuffix = text.match(/(?:ção|ções|são|ões|ãos)\b/giu);
  if (ptSuffix) scores.pt += ptSuffix.length * 5;
  const ptDigraph = text.match(/(?:lh|nh|[êâôà])/giu);
  if (ptDigraph) scores.pt += ptDigraph.length * 2;

  const esUnique = text.match(/[ñ¿¡]/giu);
  if (esUnique) scores.es += esUnique.length * 5;
  const esSuffix = text.match(/(?:ción|ciones|sión)\b/giu);
  if (esSuffix) scores.es += esSuffix.length * 4;

  const sharedAccents = text.match(/[áéíóú]/giu);
  if (sharedAccents) {
    scores.pt += sharedAccents.length * 0.5;
    scores.es += sharedAccents.length * 0.5;
  }

  const words = text.toLowerCase().match(/\p{L}+/gu) || [];
  for (const word of words) {
    if (DETECT_WORDS.pt.has(word)) scores.pt += 3;
    if (DETECT_WORDS.en.has(word)) scores.en += 3;
    if (DETECT_WORDS.es.has(word)) scores.es += 3;
  }

  if (scores.pt > scores.en && scores.pt >= scores.es) return 'pt';
  if (scores.es > scores.en && scores.es > scores.pt) return 'es';
  return 'en';
}

/**
 * Tokenizes a single line (without line breaks) into alternating word and non-word tokens.
 * @param {string} line
 * @returns {Array<{ text: string, isWord: boolean }>}
 */
function tokenizeLine(line) {
  const tokens = [];
  let lastIndex = 0;
  WORD_RE.lastIndex = 0;

  for (const match of line.matchAll(WORD_RE)) {
    if (match.index > lastIndex) {
      tokens.push({ text: line.slice(lastIndex, match.index), isWord: false });
    }
    tokens.push({ text: match[0], isWord: true });
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < line.length) {
    tokens.push({ text: line.slice(lastIndex), isWord: false });
  }
  return tokens;
}

/**
 * Applies the capitalization pattern of sourceSpan to target.
 * @param {string} sourceSpan
 * @param {string} target
 * @param {boolean} preserveExact
 * @returns {string}
 */
function applyCase(sourceSpan, target, preserveExact) {
  if (preserveExact || !LETTER_RE.test(sourceSpan)) return target;

  const hasUpper = UPPER_RE.test(sourceSpan);
  if (!hasUpper) return target;

  const hasLower = LOWER_RE.test(sourceSpan);
  if (!hasLower) return target.toUpperCase();

  const sourceWords = sourceSpan.match(WORD_RE) || [];
  const allWordsCapitalized =
    sourceWords.length > 1 &&
    sourceWords.every((w) => UPPER_RE.test(w[0]));

  if (allWordsCapitalized) {
    return target.replace(WORD_RE, (w) => w[0].toUpperCase() + w.slice(1));
  }

  return target.replace(LETTER_RE, (ch) => ch.toUpperCase());
}

/**
 * Builds a normalized lookup map from a user-supplied glossary object.
 * @param {Record<string, string>|undefined} glossary
 * @returns {{ map: Map<string, { value: string, preserveExact: boolean }>, maxWords: number }}
 */
function buildGlossaryMap(glossary) {
  const map = new Map();
  let maxWords = 1;
  if (!glossary || typeof glossary !== 'object') return { map, maxWords };

  for (const [rawKey, rawVal] of Object.entries(glossary)) {
    if (typeof rawKey !== 'string' || typeof rawVal !== 'string') continue;
    const key = rawKey.trim().toLowerCase().replace(/\s+/g, ' ');
    if (!key) continue;
    const wordCount = key.split(' ').length;
    if (wordCount > maxWords) maxWords = wordCount;
    map.set(key, {
      value: rawVal,
      preserveExact: UPPER_RE.test(rawVal),
    });
  }
  return { map, maxWords };
}

/**
 * Translates a single line using longest-match-first glossary and dictionary lookup.
 * @param {string} line
 * @param {Map<string, string>} pairMap
 * @param {{ map: Map<string, { value: string, preserveExact: boolean }>, maxWords: number }} glossaryInfo
 * @returns {string}
 */
function translateLine(line, pairMap, glossaryInfo) {
  if (!line) return line;
  const tokens = tokenizeLine(line);
  const maxWords = Math.max(BUILTIN_MAX_WORDS, glossaryInfo.maxWords);
  let out = '';

  for (let i = 0; i < tokens.length; ) {
    if (!tokens[i].isWord) {
      out += tokens[i].text;
      i += 1;
      continue;
    }

    // Gather up to maxWords consecutive word tokens separated only by whitespace.
    const wordIndices = [i];
    let cursor = i + 1;
    while (wordIndices.length < maxWords && cursor + 1 < tokens.length) {
      const sep = tokens[cursor];
      const next = tokens[cursor + 1];
      if (!sep.isWord && /^\s+$/.test(sep.text) && next.isWord) {
        wordIndices.push(cursor + 1);
        cursor += 2;
      } else {
        break;
      }
    }

    let matched = false;
    for (let len = wordIndices.length; len >= 1; len -= 1) {
      const key = wordIndices
        .slice(0, len)
        .map((idx) => tokens[idx].text.toLowerCase())
        .join(' ');

      const glossaryHit = glossaryInfo.map.get(key);
      const dictHit = glossaryHit ? null : pairMap.get(key);

      if (glossaryHit || dictHit !== undefined) {
        const endIdx = wordIndices[len - 1];
        const sourceSpan = tokens
          .slice(i, endIdx + 1)
          .map((t) => t.text)
          .join('');
        const target = glossaryHit ? glossaryHit.value : dictHit;
        const preserveExact = glossaryHit ? glossaryHit.preserveExact : false;
        out += applyCase(sourceSpan, target, preserveExact);
        i = endIdx + 1;
        matched = true;
        break;
      }
    }

    if (!matched) {
      out += tokens[i].text;
      i += 1;
    }
  }

  return out;
}

function translateOcrTextSync(text, from, to, glossary) {
  if (from === to) return text;

  const pairMap = PAIR_MAPS.get(`${from}->${to}`);
  const glossaryInfo = buildGlossaryMap(glossary);

  const segments = text.split(/(\r\n|\n)/);
  return segments
    .map((seg, idx) => (idx % 2 === 1 ? seg : translateLine(seg, pairMap, glossaryInfo)))
    .join('');
}

function buildTranslateInputTensor(text, from, to) {
  const bytes = new TextEncoder().encode(text);
  const ids = Int32Array.from(bytes);
  return { type: 'int32', data: ids, dims: [1, ids.length], from, to, text };
}

function parseTranslateOnnxOutputs(outputs, originalText) {
  if (!outputs || typeof outputs !== 'object') {
    throw new Error('ocr-translate: invalid ONNX output');
  }
  if (typeof outputs.text === 'string') {
    if (originalText.trim().length > 0 && outputs.text.trim().length === 0) {
      throw new Error('ocr-translate: empty ONNX translation output');
    }
    return outputs.text;
  }

  const tensor = outputs.output ?? outputs.tokens ?? Object.values(outputs)[0];
  if (!tensor || !tensor.data || typeof tensor.data.length !== 'number') {
    throw new Error('ocr-translate: invalid ONNX output tensor');
  }
  const byteList = [];
  for (let i = 0; i < tensor.data.length; i++) {
    const code = Number(tensor.data[i]);
    if (code > 0 && code <= 255) byteList.push(code);
  }
  const decoded = new TextDecoder().decode(Uint8Array.from(byteList));
  if (originalText.trim().length > 0 && decoded.trim().length === 0) {
    throw new Error('ocr-translate: empty ONNX decoded output');
  }
  return decoded;
}

function attachArrayBackend(arr, backend, modelId) {
  Object.defineProperty(arr, 'backend', { value: backend, enumerable: false, configurable: true });
  Object.defineProperty(arr, 'modelId', { value: modelId, enumerable: false, configurable: true });
  return arr;
}

/**
 * Optional neural ONNX OCR text translation with automatic pure-JS fallback.
 *
 * @param {string} text
 * @param {{ from?: string, to: string, glossary?: Record<string, string>, useOnnx?: boolean, onnxSession?: object }} options
 * @returns {Promise<{ text: string, backend: 'onnx' | 'js-fallback', modelId: string }>}
 */
export async function translateOcrTextOnnx(text, options = {}) {
  if (typeof text !== 'string') {
    throw new TypeError('text must be a string');
  }
  if (!options || typeof options !== 'object') {
    throw new RangeError('options.to must be a supported language');
  }

  const to = normalizeLanguage(options.to, 'target');
  const from =
    options.from === undefined || options.from === 'auto'
      ? detectLanguage(text)
      : normalizeLanguage(options.from, 'source');

  if (from === to || !text.trim()) {
    return { text, backend: 'js-fallback', modelId: 'ocr-translate-onnx' };
  }

  const run = await runOptionalOnnxModel(
    'ocr-translate-onnx',
    () => buildTranslateInputTensor(text, from, to),
    () => translateOcrTextSync(text, from, to, options.glossary),
    {
      ...options,
      postprocess: (outputs) => parseTranslateOnnxOutputs(outputs, text)
    }
  );
  return {
    text: run.result,
    backend: run.backend,
    modelId: run.modelId
  };
}

/**
 * Translates OCR text between 'pt', 'en', and 'es', preserving line breaks,
 * punctuation, numbers, and capitalization, with optional custom glossary overrides
 * and optional ONNX Runtime WASM execution via `{ useOnnx: true, onnxSession }`.
 *
 * @param {string} text
 * @param {{ from?: string, to: string, glossary?: Record<string, string>, useOnnx?: boolean, onnxSession?: object }} options
 * @returns {string | Promise<string>}
 */
export function translateOcrText(text, options = {}) {
  if (typeof text !== 'string') {
    throw new TypeError('text must be a string');
  }
  if (!options || typeof options !== 'object') {
    throw new RangeError('options.to must be a supported language');
  }

  const to = normalizeLanguage(options.to, 'target');
  const from =
    options.from === undefined || options.from === 'auto'
      ? detectLanguage(text)
      : normalizeLanguage(options.from, 'source');

  if (shouldUseOnnx(options)) {
    return translateOcrTextOnnx(text, { ...options, from, to }).then((res) => res.text);
  }

  return translateOcrTextSync(text, from, to, options.glossary);
}

/**
 * Optional neural ONNX OCR block translation with automatic pure-JS fallback.
 *
 * @param {Array<{ text: string, bbox?: unknown }>} blocks
 * @param {{ from?: string, to: string, glossary?: Record<string, string>, useOnnx?: boolean, onnxSession?: object }} options
 * @returns {Promise<{ blocks: Array<{ text: string, bbox?: unknown, translatedText: string }>, backend: 'onnx' | 'js-fallback', modelId: string }>}
 */
export async function translateOcrBlocksOnnx(blocks, options = {}) {
  if (!Array.isArray(blocks)) {
    throw new TypeError('blocks must be an array');
  }
  for (const block of blocks) {
    if (!block || typeof block !== 'object' || typeof block.text !== 'string') {
      throw new TypeError('each block must be an object with a string text property');
    }
  }

  const to = normalizeLanguage(options?.to, 'target');
  const from =
    options?.from === undefined || options?.from === 'auto'
      ? detectLanguage(blocks.map((b) => b.text).join('\n'))
      : normalizeLanguage(options.from, 'source');

  if (blocks.length === 0) {
    return { blocks: [], backend: 'js-fallback', modelId: 'ocr-translate-onnx' };
  }

  const resolvedOptions = {
    ...options,
    from,
    to
  };

  const translated = await Promise.all(
    blocks.map(async (block) => {
      const res = await translateOcrTextOnnx(block.text, resolvedOptions);
      return {
        block: {
          ...block,
          translatedText: res.text
        },
        backend: res.backend
      };
    })
  );

  const backend = translated.some((entry) => entry.backend === 'onnx') ? 'onnx' : 'js-fallback';
  return {
    blocks: translated.map((entry) => entry.block),
    backend,
    modelId: 'ocr-translate-onnx'
  };
}

/**
 * Translates an array of OCR blocks (`{ text, bbox, ... }`), preserving all
 * existing metadata and adding `translatedText` without mutating inputs.
 *
 * @param {Array<{ text: string, bbox?: unknown }>} blocks
 * @param {{ from?: string, to: string, glossary?: Record<string, string>, useOnnx?: boolean, onnxSession?: object }} options
 * @returns {Array<{ text: string, bbox?: unknown, translatedText: string }> | Promise<Array<{ text: string, bbox?: unknown, translatedText: string }>>}
 */
export function translateOcrBlocks(blocks, options = {}) {
  if (!Array.isArray(blocks)) {
    throw new TypeError('blocks must be an array');
  }
  for (const block of blocks) {
    if (!block || typeof block !== 'object' || typeof block.text !== 'string') {
      throw new TypeError('each block must be an object with a string text property');
    }
  }

  const to = normalizeLanguage(options?.to, 'target');
  const from =
    options?.from === undefined || options?.from === 'auto'
      ? detectLanguage(blocks.map((b) => b.text).join('\n'))
      : normalizeLanguage(options.from, 'source');

  if (shouldUseOnnx(options)) {
    return translateOcrBlocksOnnx(blocks, { ...options, from, to }).then((res) =>
      attachArrayBackend(res.blocks, res.backend, res.modelId)
    );
  }

  const resolvedOptions = {
    from,
    to,
    glossary: options?.glossary,
  };

  return blocks.map((block) => ({
    ...block,
    translatedText: translateOcrTextSync(block.text, resolvedOptions.from, resolvedOptions.to, resolvedOptions.glossary),
  }));
}
