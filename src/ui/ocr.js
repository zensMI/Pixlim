const base = new URL('../../public/ocr/', import.meta.url);
const url = file => new URL(file, base).href;
const engine = ['tesseract.esm.min.js', 'worker.min.js', 'tesseract-core-lstm.wasm.js'];
const models = { por: 'por.traineddata.gz', eng: 'eng.traineddata.gz' };
const assets = {
  'eng.traineddata.gz': { bytes: 2952873, sha256: '45b4cb346724ac1774f1c36f42f182b887bcdb28ebe63e6fff90ac41f3fcff91' },
  'por.traineddata.gz': { bytes: 1392239, sha256: 'dacebc1386ddaaf8389f81094236cca0d690897cde693d48cbdaa881c86e2b4c' },
  'tesseract-core-lstm.wasm.js': { bytes: 3954181, sha256: '775a35df6f2ae100e02609443e6bd5cafcd07983dd6175454ca4a432a7730687' },
  'tesseract.esm.min.js': { bytes: 63220, sha256: 'da6267cfe5036ae718a59eece3b5744a4655b0b8faa9f16259362b783d74c9bb' },
  'worker.min.js': { bytes: 111162, sha256: '38645599043239c0eb6db08a6504a92dcdc292200535f3e9339cd77c4443b842' },
};
const mb = bytes => (bytes / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + ' MB';
const cache = () => caches.open('pixlim-ocr-v1');

async function recognize(source, language, progress) {
  const { default: tesseract } = await import('../../public/ocr/tesseract.esm.min.js');
  const worker = await tesseract.createWorker(language, 1, {
    workerPath: url(engine[1]), corePath: url(engine[2]), langPath: base.href,
    workerBlobURL: false, cacheMethod: 'none',
    logger: message => {
      if (message.status === 'recognizing text') progress(Math.round(message.progress * 100));
    },
    errorHandler: () => {} // Rejections are handled by the panel.
  });
  try {
    const { data } = await worker.recognize(source);
    return data.text.trim();
  } finally {
    await worker.terminate();
  }
}

export function bindOcr(getItem) {
  const field = id => document.getElementById('ocr-' + id);
  const language = field('language');
  const status = field('status');
  const text = field('text');
  const drafts = new WeakMap();
  let current, busy = false, present = new Set();
  const required = () => [...engine, models[language.value]];
  const missing = () => required().filter(file => !present.has(file));
  const size = files => mb([...files].reduce((sum, file) => sum + assets[file].bytes, 0));

  function display() {
    language.disabled = busy;
    field('install').disabled = busy || !missing().length || !globalThis.caches;
    field('delete').disabled = busy || !present.has(models[language.value]);
    field('read').disabled = busy || !!missing().length || !current?.originalPreview;
    field('copy').disabled = !text.value;
    text.readOnly = busy;
    field('storage').textContent = !globalThis.caches ? 'O armazenamento local requer HTTPS ou localhost.' :
      (missing().length ? 'Download de ' + size(missing()) : 'Idioma instalado') +
      ' · Total de OCR em cache ' + size(present);
  }

  async function refresh() {
    try {
      const store = await cache();
      const keys = new Set((await store.keys()).map(request => request.url));
      present = new Set(Object.keys(assets).filter(file => keys.has(url(file))));
    } catch {
      present.clear();
      status.textContent = 'Armazenamento de idiomas indisponível.';
    }
    display();
  }

  async function run(task) {
    if (busy) return;
    busy = true;
    display();
    try {
      await task();
    } catch {
      status.textContent = 'Falha no OCR. Verifique o espaço local e a disponibilidade do pacote de idioma.';
    } finally {
      busy = false;
      await refresh();
    }
  }

  field('install').onclick = () => run(async () => {
    status.textContent = 'Baixando arquivos de reconhecimento…';
    const store = await cache();
    const files = missing();
    const responses = await Promise.all(files.map(async file => {
      const response = await fetch(url(file), { cache: 'no-store' });
      const data = await response.clone().arrayBuffer();
      const digest = await crypto.subtle.digest('SHA-256', data);
      const hex = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
      if (!response.ok || data.byteLength !== assets[file].bytes || hex !== assets[file].sha256) {
        throw new Error('Pacote inválido');
      }
      return response;
    }));
    const added = [];
    try {
      for (const [index, file] of files.entries()) {
        await store.put(url(file), responses[index]);
        added.push(file);
      }
    } catch (error) {
      await Promise.all(added.map(file => store.delete(url(file))));
      throw error;
    }
    status.textContent = 'Idioma pronto para uso offline.';
  });

  field('delete').onclick = () => run(async () => {
    const store = await cache();
    await store.delete(url(models[language.value]));
    const remaining = await Promise.all(Object.values(models).map(file => store.match(url(file))));
    if (!remaining.some(Boolean)) await Promise.all(engine.map(file => store.delete(url(file))));
    status.textContent = 'Idioma removido.';
  });

  field('read').onclick = () => run(async () => {
    const item = current;
    status.textContent = 'Iniciando reconhecimento…';
    const value = await recognize(item.originalPreview, language.value, percent => {
      if (current === item) status.textContent = 'Reconhecendo texto · ' + percent + '%';
    });
    drafts.set(item, value);
    if (current !== item) return;
    text.value = value;
    status.textContent = value ? 'Confira o texto antes de copiar.' : 'Nenhum texto reconhecido.';
  });

  field('copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(text.value);
      status.textContent = 'Texto copiado.';
    } catch {
      text.select();
      status.textContent = 'Copie manualmente o texto selecionado.';
    }
  };
  text.oninput = () => {
    if (current) drafts.set(current, text.value);
    display();
  };
  field('panel').ontoggle = () => { if (field('panel').open) void refresh(); };
  language.onchange = () => { status.textContent = ''; display(); };
  return () => {
    if (current !== getItem()) {
      current = getItem();
      text.value = drafts.get(current) ?? '';
      status.textContent = '';
    }
    display();
  };
}
