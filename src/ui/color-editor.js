import { buildCurveLut, parseCubeLut } from '../pipeline/color.js';
import { runPipeline } from '../pipeline/pipeline.js';
import { luminance } from '../pipeline/image-data.js';

const shift = [-100, 100, 0];
const angle = [-180, 180, 0];
const gamma = [.1, 4, 1, .05];
const black = [0, 255, 0], white = [0, 255, 255];
const ranges = {
  brightness: ['Brilho', shift], contrast: ['Contraste', shift], saturation: ['Saturação', shift],
  vibrance: ['Vivacidade', shift], temperature: ['Temperatura (K)', [1000, 15000, 6500, 50]],
  tint: ['Verde a magenta', shift], exposure: ['Exposição (EV)', [-5, 5, 0, .1]],
  highlightsShadows: ['Luzes e sombras', { highlights: ['Realces', shift], shadows: ['Sombras', shift], whites: ['Brancos', shift], blacks: ['Pretos', shift] }],
  gamma: ['Gama', gamma],
  levels: ['Níveis', { inBlack: ['Preto de entrada', black], inWhite: ['Branco de entrada', white], gamma: ['Meios-tons', gamma], outBlack: ['Preto de saída', black], outWhite: ['Branco de saída', white] }],
  curves: ['Curvas RGB'], neutral: ['Conta-gotas de cinza neutro'], clahe: ['Contraste local (CLAHE)', { clip: ['Limite de contraste', [1, 12, 2, .25]], grid: ['Divisões por eixo', [1, 16, 8]] }],
  channelMixer: ['Misturador de canais'], hsl: ['HSL por faixa', { hue: ['Matiz', angle], saturation: ['Saturação', shift], lightness: ['Luminosidade', shift] }],
  grayscale: ['Cinza Rec.709'], lut: ['LUT .cube', { intensity: ['Intensidade', [0, 1, 1, .01]] }],
  invert: ['Negativo'], posterize: ['Posterização', [2, 64, 4]], threshold: ['Limiar', [0, 255, 128]],
  duotone: ['Duotone'], dehaze: ['Remover névoa', shift],
  autoWhiteBalance: ['Balanço de branco automático'], autoLevels: ['Níveis automáticos']
};
const bands = { all: 'Todas as cores', red: 'Vermelho', orange: 'Laranja', yellow: 'Amarelo', green: 'Verde', cyan: 'Ciano', blue: 'Azul', purple: 'Roxo', magenta: 'Magenta' };

export function bindColorEditor(current, readEffects, add) {
  const get = key => document.getElementById('color-' + key);
  const panel = get('panel'), select = get('type'), fields = get('fields');
  const preview = get('preview'), hist = get('histogram'), graph = get('curve');
  let base, version = 0, params, channel, band, sample, cube, parsed, pending;
  const status = text => { get('status').textContent = text; };
  for (const [op, [label]] of Object.entries(ranges)) select.add(new Option(label, op));

  function step() {
    const op = select.value;
    if (op === 'hsl' && band !== 'all') return { op, bands: { [band]: params } };
    if (op === 'neutral') {
      if (!sample) return null;
      const mean = sample.reduce((a, b) => a + b) / 3;
      return { op: 'channelMixer', matrix: sample.map((v, i) => sample.map((_, j) => i === j ? mean / v : 0)) };
    }
    if (op === 'lut') return cube ? { op, cube, ...params } : null;
    return { op, ...params };
  }

  function paintCurve() {
    const ctx = graph.getContext('2d');
    ctx.fillStyle = '#172335';
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = '#64748b';
    ctx.beginPath();
    for (let x = 0; x < 256; x += 64) {
      ctx.moveTo(x, 0); ctx.lineTo(x, 255);
      ctx.moveTo(0, x); ctx.lineTo(255, x);
    }
    ctx.stroke();
    const lut = buildCurveLut(params[channel]);
    ctx.strokeStyle = ctx.fillStyle = { master: '#fff', r: '#ff7f76', g: '#81ea97', b: '#89baff' }[channel];
    ctx.beginPath();
    lut.forEach((v, x) => ctx.lineTo(x, 255 - v));
    ctx.stroke();
    for (const [x, y] of params[channel]) ctx.fillRect(x - 4, 251 - y, 8, 8);
  }

  function draw() {
    if (!panel.open) return;
    if (select.value === 'curves') paintCurve();
    const draft = step();
    get('add').disabled = !draft;
    if (!base) return;
    const img = draft ? runPipeline(base, [draft.op === 'lut' ? { op: 'lut', lut: parsed, intensity: draft.intensity } : draft]) : base;
    preview.width = img.width;
    preview.height = img.height;
    preview.getContext('2d').putImageData(img, 0, 0);
    const bins = new Uint32Array(256);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3]) bins[Math.round(luminance(d[i], d[i + 1], d[i + 2]))]++;
    const ctx = hist.getContext('2d');
    ctx.clearRect(0, 0, 256, 64);
    ctx.fillStyle = '#439fc7';
    const peak = Math.max(1, ...bins);
    bins.forEach((n, x) => ctx.fillRect(x, 64, 1, -64 * Math.sqrt(n / peak)));
  }
  function redraw() {
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(draw);
  }

  async function update() {
    const token = ++version;
    const url = current()?.originalUrl;
    base = null;
    preview.width = hist.width = 256;
    if (!panel.open || !url) return;
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      if (token !== version) return;
      const scale = Math.min(1, 360 / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      base = runPipeline(canvas, readEffects());
      draw();
    } catch { if (token === version) status('Prévia de cor indisponível para esta imagem.'); }
  }

  function control(label, input) {
    const node = document.createElement('label');
    node.append(label, input);
    fields.append(node);
    return node;
  }
  function choice(label, options, change) {
    const input = document.createElement('select');
    input.className = 'select';
    for (const [key, text] of Object.entries(options)) input.add(new Option(text, key));
    input.onchange = () => { change(input.value); redraw(); };
    control(label, input);
  }
  function slider(key, label, [min, max, value, step = 1], set = v => { params[key] = v; }) {
    const input = document.createElement('input'), output = document.createElement('output');
    Object.assign(input, { type: 'range', name: key, min, max, step, value });
    control(label + ' ', input).append(output);
    input.oninput = () => { set(input.valueAsNumber); output.value = input.value; redraw(); };
    input.oninput();
  }

  function reset() {
    fields.replaceChildren();
    status('');
    params = {};
    sample = cube = parsed = null;
    channel = 'master';
    band = 'all';
    const op = select.value;
    graph.hidden = op !== 'curves';
    get('file').hidden = op !== 'lut';
    get('file').value = '';
    preview.style.cursor = op === 'neutral' ? 'crosshair' : '';
    if (op === 'neutral') status('Clique em um cinza ou branco na prévia para neutralizar a cor.');
    if (op === 'hsl') choice('Faixa', bands, value => { band = value; });
    if (op === 'curves') {
      for (const key of ['master', 'r', 'g', 'b']) params[key] = [[0, 0], [255, 255]];
      choice('Canal', { master: 'RGB', r: 'Vermelho', g: 'Verde', b: 'Azul' }, value => { channel = value; });
      status('Clique e arraste os pontos da curva. Clique duas vezes para remover um ponto interno.');
    }
    if (op === 'channelMixer') {
      params.matrix = [[], [], []];
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
        slider('mix' + i + j, 'RGB'[j] + ' → ' + 'RGB'[i] + ' (%)', [-200, 200, i === j ? 100 : 0], v => { params.matrix[i][j] = v / 100; });
      }
    }
    if (op === 'duotone') {
      for (const [key, label, value] of [['shadowColor', 'Sombras', '#16203c'], ['highlightColor', 'Luzes', '#ffd37e']]) {
        const input = document.createElement('input');
        input.type = 'color';
        input.value = params[key] = value;
        input.oninput = () => { params[key] = input.value; redraw(); };
        control(label, input);
      }
    }
    const [label, spec] = ranges[op];
    if (Array.isArray(spec)) slider(({ gamma: 'gamma', exposure: 'ev', temperature: 'kelvin', threshold: 'cutoff', posterize: 'levels' })[op] || 'amount', label, spec);
    else for (const [key, [name, limits]] of Object.entries(spec || {})) slider(key, name, limits);
    redraw();
  }

  const relative = (e, canvas) => {
    const rect = canvas.getBoundingClientRect();
    return [Math.floor((e.clientX - rect.left) * canvas.width / rect.width), Math.floor((e.clientY - rect.top) * canvas.height / rect.height)];
  };
  let point;
  graph.onpointerdown = e => {
    if (e.button) return;
    const [x, y] = relative(e, graph);
    const points = params[channel];
    point = points.find(p => Math.abs(p[0] - x) < 8);
    if (!point) {
      point = [x, 255 - y];
      points.push(point);
      points.sort((a, b) => a[0] - b[0]);
    }
    graph.setPointerCapture(e.pointerId);
    graph.onpointermove(e);
  };
  graph.onpointermove = e => {
    if (!point || !graph.hasPointerCapture(e.pointerId)) return;
    const [x, y] = relative(e, graph);
    const points = params[channel], i = points.indexOf(point);
    if (i > 0 && i < points.length - 1) point[0] = Math.max(points[i - 1][0] + 1, Math.min(points[i + 1][0] - 1, x));
    point[1] = Math.max(0, Math.min(255, 255 - y));
    redraw();
  };
  graph.ondblclick = e => {
    const [x] = relative(e, graph);
    params[channel] = params[channel].filter(([v]) => !v || v === 255 || Math.abs(v - x) >= 8);
    redraw();
  };
  preview.onclick = e => {
    if (!base || select.value !== 'neutral') return;
    const [x, y] = relative(e, preview);
    const i = 4 * (y * base.width + x);
    const rgb = [...base.data.slice(i, i + 3)];
    if (!base.data[i + 3] || Math.min(...rgb) < 5) return status('Escolha um ponto visível e mais claro.');
    sample = rgb;
    status('Amostra RGB ' + rgb.join(', '));
    draw();
  };
  get('file').onchange = async e => {
    const file = e.target.files[0];
    cube = null;
    draw();
    if (!file) return;
    try {
      const text = await file.text();
      if (e.target.files[0] !== file) return;
      parsed = parseCubeLut(text);
      cube = text;
      status(file.name);
      draw();
    } catch { status('LUT inválida. Confira o tamanho e os valores da tabela .cube.'); }
  };
  function commit(draft) {
    if (!draft) return;
    add(draft);
    select.value = "brightness";
    reset();
    status('Ajuste adicionado em Filtros e receitas.');
  }
  get('add').onclick = () => commit(step());
  for (const op of ['autoWhiteBalance', 'autoLevels']) get(op).onclick = () => commit({ op });
  get('reset').onclick = reset;
  select.onchange = reset;
  panel.ontoggle = update;
  reset();
  return update;
}

export function colorName(op) { return ranges[op]?.[0]; }
