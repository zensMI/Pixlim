import { bindColorEditor, colorName } from './color-editor.js';
// Numeric controls use [label, min, max, initial, step]. Lists use value/label pairs.
const radius = ['Raio (px)', 1, 30, 4];
const angle = ['Ângulo (°)', -180, 180, 0];
const intensity = ['Intensidade', 0, 1, .6, .05];
const amount = ['Ajuste', -100, 100, 10];
const definitions = {
  filterPreset: ['Estilo fotográfico', { preset: { cinematic: 'Cinematográfico', vintage: 'Vintage', portra: 'Kodak Portra', noir: 'Noir', pastel: 'Pastel', cyberpunk: 'Cyberpunk' } }],
  brightness: ['Brilho', { amount }], contrast: ['Contraste', { amount }], saturation: ['Saturação', { amount }],
  gaussianBlur: ['Desfoque gaussiano', { radius }],
  motionBlur: ['Desfoque de movimento', { distance: ['Distância (px)', 2, 80, 9], angle }],
  radialBlur: ['Desfoque radial e miniatura', { mode: { zoom: 'Zoom', spin: 'Giro', 'tilt-shift': 'Miniatura' }, amount: ['Força', 1, 40, 10] }],
  pixelate: ['Mosaico', { blockSize: ['Bloco (px)', 2, 128, 12] }],
  vignette: ['Vinheta', { intensity, radius: ['Raio', .1, 1.5, .75, .05], softness: ['Suavidade', .05, 1, .45, .05] }],
  filmGrain: ['Grão de filme', { amount: ['Intensidade', 1, 100, 20], size: ['Tamanho (px)', 1, 12, 1] }],
  chromaticAberration: ['Aberração cromática', { offsetX: ['Horizontal', -60, 60, 3], offsetY: ['Vertical', -60, 60, 0] }],
  sepia: ['Sépia', { intensity }],
  halftone: ['Retícula de jornal', { dotSize: ['Ponto (px)', 2, 40, 6], angle }],
  dither: ['Dither artístico', { algorithm: { atkinson: 'Atkinson', bayer4x4: 'Bayer 4×4', sierra: 'Sierra' } }],
  sobel: ['Bordas Sobel', { invert: { no: 'Bordas claras', yes: 'Desenho a lápis' } }],
  emboss: ['Relevo', { strength: ['Força', .1, 4, 1, .1] }],
  bloom: ['Brilho suave', { intensity, radius, threshold: ['Limiar', 0, 255, 200] }],
  crtScanlines: ['Tela CRT', { spacing: ['Intervalo', 2, 12, 3], opacity: ['Opacidade', 0, 1, .3, .05] }],
  glitch: ['Glitch RGB', { distance: ['Deslocamento', 1, 60, 8] }],
  windowFrame: ['Moldura de janela', { theme: { browser: 'Navegador', mac: 'macOS' } }],
  reflection: ['Reflexo de piso', { fraction: ['Altura relativa', .1, 1, .4, .05] }],
  colorBlindness: ['Simular daltonismo', { mode: { protanopia: 'Protanopia', deuteranopia: 'Deuteranopia', tritanopia: 'Tritanopia' } }],
  heatmap: ['Mapa de contraste', {}],
  paper: ['Textura de papel', { amount: ['Intensidade', 1, 40, 9] }]
};

export function bindEffects(change, current) {
  const get = key => document.getElementById('effects-' + key);
  const select = get('type'), fields = get('fields'), list = get('list'), saved = get('saved');
  const key = 'pixlim.effectRecipes.v1';
  let steps = [], recipes = new Map();
  const status = message => { get('status').textContent = message; };
  try { recipes = new Map(JSON.parse(localStorage.getItem(key) || '[]')); }
  catch { status('Armazenamento local indisponível.'); }
  for (const [op, [name]] of Object.entries(definitions)) select.add(new Option(name, op));
  function showFields(values = {}) {
    fields.replaceChildren();
    for (const [name, config] of Object.entries(definitions[select.value][1])) {
      const numeric = Array.isArray(config);
      const input = document.createElement(numeric ? 'input' : 'select');
      input.name = name;
      input.className = numeric ? 'input' : 'select';
      if (numeric) {
        const [, min, max, value, step = 1] = config;
        Object.assign(input, { type: 'number', min, max, step, value, required: true });
      } else for (const [v, title] of Object.entries(config)) input.add(new Option(title, v));
      if (name in values) input.value = values[name];
      const label = document.createElement('label');
      label.append(numeric ? config[0] : definitions[select.value][0], input);
      fields.append(label);
    }
  }
  select.onchange = () => showFields();
  showFields();
  function render() {
    list.replaceChildren();
    steps.forEach(({ op, params }, index) => {
      const row = document.createElement('li');
      list.append(row);
      const values = Object.entries(params).filter(([key, v]) => key !== 'cube' && typeof v !== 'object');
      row.append((definitions[op]?.[0] || colorName(op)) + ' ' + values.map(([, v]) => v).join(' · ') + ' ');
      function action(title, fn) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'chip-btn';
        btn.textContent = title;
        btn.onclick = () => { fn(); render(); };
        row.append(btn);
      }
      if (index) action('Subir', () => steps.splice(index - 1, 0, steps.splice(index, 1)[0]));
      action('Remover', () => steps.splice(index, 1));
    });
    status(steps.length + ' efeitos na receita.');
    updateColor();
    change();
  }
  get('add').onclick = () => {
    const params = {};
    for (const input of fields.querySelectorAll('input, select')) {
      if (!input.reportValidity()) return;
      params[input.name] = input.type === 'number' ? input.valueAsNumber : input.value;
    }
    steps.push({ op: select.value, params });
    render();
  };
  get('clear').onclick = () => { steps = []; render(); };
  function refresh() {
    saved.replaceChildren(...Array.from(recipes.keys(), name => new Option(name, name)));
    get('load').disabled = get('delete').disabled = !recipes.size;
  }
  function persist() {
    refresh();
    try { localStorage.setItem(key, JSON.stringify([...recipes])); status('Receitas atualizadas neste navegador.'); }
    catch { status('Sem espaço ou acesso ao armazenamento. Receita disponível apenas nesta sessão.'); }
  }
  refresh();
  get('save').onclick = () => {
    const name = get('name').value.trim();
    if (!name || !steps.length) return status('Adicione um efeito e dê um nome à receita.');
    recipes.set(name, steps.slice());
    persist();
    saved.value = name;
  };
  get('delete').onclick = () => { recipes.delete(saved.value); persist(); };
  get('load').onclick = () => {
    steps = recipes.get(saved.value).slice();
    get('name').value = saved.value;
    render();
  };
  const read = () => steps.flatMap(({ op, params }) => {
    if (op === 'paper') return [1, 4].map(size => ({ op: 'filmGrain', size, amount: params.amount / size ** .5, seed: 73 + size }));
    if (op === 'sobel') return [{ op, invert: params.invert === 'yes' }];
    return [{ op, ...params }];
  });
  const updateColor = bindColorEditor(current, read, ({ op, ...params }) => {
    steps.push({ op, params });
    render();
  });
  return { read, updateColor };
}
