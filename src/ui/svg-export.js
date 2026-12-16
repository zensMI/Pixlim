import { convertSvgToJsx, convertSvgToVue } from '../devtools/svg-base64-config.js';

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const ELEMENTS = new Set([
  'svg', 'g', 'defs', 'symbol', 'use', 'title', 'desc', 'path', 'rect', 'circle', 'ellipse', 'polygon', 'polyline',
  'line', 'text', 'tspan', 'textPath', 'linearGradient', 'radialGradient', 'stop', 'pattern', 'clipPath', 'mask',
  'marker', 'filter', 'feGaussianBlur', 'feColorMatrix', 'feBlend', 'feOffset', 'feFlood', 'feComposite',
  'feMerge', 'feMergeNode', 'feComponentTransfer', 'feFuncR', 'feFuncG', 'feFuncB', 'feFuncA', 'feDropShadow'
]);
function hasNonlocalUrl(value) {
  for (const [, target] of value.matchAll(/url\s*\(([^)]*)\)/gi)) {
    if (!/^['"]?#[\w.:-]+['"]?$/.test(target.trim())) return true;
  }
  return false;
}

export async function exportSvg(file, format, precision = 2) {
  if (file.size > 1024 * 1024) throw new Error('Selecione um SVG de até 1 MB.');
  const input = await file.text();
  if (/<!DOCTYPE|<!ENTITY/i.test(input)) throw new Error('O SVG deve usar XML sem declarações externas.');
  const document = new DOMParser().parseFromString(input, 'image/svg+xml');
  const svg = document.documentElement;
  if (svg?.localName !== 'svg' || svg.namespaceURI !== SVG_NAMESPACE || document.querySelector('parsererror')) {
    throw new Error('O arquivo não contém um SVG válido.');
  }

  const elements = [svg, ...svg.querySelectorAll('*')];
  for (const el of elements) {
    if (el.namespaceURI !== SVG_NAMESPACE || !ELEMENTS.has(el.localName)) {
      throw new Error(`O elemento <${el.localName}> é incompatível com a exportação de componentes.`);
    }

    for (const attr of [...el.attributes]) {
      const { name, value } = attr;
      if (name.startsWith('xmlns')) continue;
      if (name.startsWith('v-') || /^on/i.test(name) || /[{}<>]/.test(value) ||
          (attr.localName === 'href' && !/^#[\w.:-]+$/.test(value)) || hasNonlocalUrl(value)) {
        throw new Error(`O atributo ${name} contém uma referência ou instrução incompatível com componentes SVG.`);
      }
      if (name === 'style' && value.split(';').some((decl) => decl.trim() && !/^\s*(?:--)?[a-z-][a-z\d_-]*\s*:/i.test(decl))) {
        throw new Error('Estilo SVG incompatível.');
      }
    }
  }

  const walker = document.createTreeWalker(svg, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_CDATA_SECTION | NodeFilter.SHOW_PROCESSING_INSTRUCTION);
  while (walker.nextNode()) {
    const { nodeType, nodeValue } = walker.currentNode;
    if (nodeType !== Node.TEXT_NODE || /[{}]/.test(nodeValue)) {
      throw new Error('Use texto SVG comum, sem expressões de template ou instruções XML.');
    }
  }
  if (format === 'optimized') {
    const used = new Set();
    for (const el of elements) for (const attr of el.attributes) {
      if (attr.localName === 'href') used.add(attr.value.slice(1));
      if (['aria-labelledby','aria-describedby'].includes(attr.name)) attr.value.split(/\s+/).forEach(id => used.add(id));
      for (const match of attr.value.matchAll(/url\(\s*['"]?#([\w.:-]+)/gi)) used.add(match[1]);
    }
    const digits = Math.max(0, Math.min(8, Math.round(precision)));
    for (const el of elements) {
      if (el.hasAttribute('id') && !used.has(el.id)) el.removeAttribute('id');
      for (const child of [...el.childNodes]) {
        if (child.nodeType === Node.COMMENT_NODE || (child.nodeType === Node.TEXT_NODE && !child.textContent.trim() && !el.closest('text'))) child.remove();
      }
      if (el.localName !== 'path' || !el.hasAttribute('d')) continue;
      const path = el.getAttribute('d');
      // Keep arc flags and compact coordinates unambiguous.
      if (/[aA]/.test(path)) continue;
      const tokens = path.match(/[a-z]|[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi) || [];
      let compact = '';
      for (const token of tokens) {
        if (/^[a-z]$/i.test(token)) { compact += token; continue; }
        const value = String(+Number(token).toFixed(digits));
        if (/\d$/.test(compact) && !value.startsWith('-')) compact += ' ';
        compact += value;
      }
      if (compact) el.setAttribute('d',compact);
    }
    const code = new XMLSerializer().serializeToString(svg);
    const blob = new Blob([code], {type:'image/svg+xml'});
    return { filename: 'otimizada.svg', blob, preview: blob, code, summary: file.size + ' → ' + blob.size + ' bytes' };
  }
  const clean = new XMLSerializer().serializeToString(svg);
  const vue = format === 'vue';
  const code = vue ? convertSvgToVue(clean, { typescript: true }) : convertSvgToJsx(clean, { typescript: true });
  const box = svg.getAttribute('viewBox');
  return {
    filename: vue ? 'SvgIcon.vue' : 'SvgIcon.tsx',
    blob: new Blob([code], { type: 'text/plain' }),
    preview: new Blob([clean], { type: 'image/svg+xml' }),
    code, summary: `${elements.length} elementos${box ? ` · viewBox ${box}` : ''}`
  };
}
