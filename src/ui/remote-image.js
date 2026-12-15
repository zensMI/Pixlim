import { MAX_FILE_SIZE_BYTES } from '../core/decoder.js';

export async function loadRemoteImage(raw) {
  let url;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new Error('Informe a URL completa de uma imagem.');
  }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Use uma URL HTTP ou HTTPS sem credenciais.');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  try {
    const response = await fetch(url, {
      mode: 'cors',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: controller.signal
    });
    if (!response.ok) throw new Error(`O servidor respondeu com HTTP ${response.status}.`);

    const type = (response.headers.get('content-type') ?? '').split(';')[0].toLowerCase();
    if (type && type !== 'application/octet-stream' && !type.startsWith('image/')) {
      throw new Error('O endereço fornecido não retornou uma imagem.');
    }
    if (Number(response.headers.get('content-length')) > MAX_FILE_SIZE_BYTES) throw sizeError();

    const reader = response.body?.getReader();
    if (!reader) throw new Error('O servidor não retornou dados da imagem.');
    const chunks = [];
    let length = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > MAX_FILE_SIZE_BYTES) throw sizeError();
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    if (!length) throw new Error('A imagem recebida está vazia.');
    const path = new URL(response.url || url).pathname.split('/').at(-1);
    let name = path || 'imagem-remota';
    try { name = decodeURIComponent(name); } catch { /* Keep the escaped filename. */ }
    name = name.replace(/[/\\\x00-\x1f]/g, '-').slice(-180);
    return new File(chunks, name || 'imagem-remota', { type: type.startsWith('image/') ? type : '' });
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('O download da imagem excedeu o tempo limite.');
    if (error instanceof TypeError) throw new Error('Não foi possível acessar a imagem. Confira a conexão e a permissão CORS do servidor.');
    throw error;
  } finally {
    clearTimeout(timeout);
    controller.abort();
  }
}

function sizeError() {
  return new Error('A imagem remota excede o limite de 50 MB.');
}

export function makeImageBookmarklet(appLocation) {
  const app = new URL(appLocation);
  app.hash = '';
  app.search = '';
  const entry = JSON.stringify(app.href);

  return `javascript:(()=>{const images=[...new Set([...document.images].map(i=>i.currentSrc||i.src).filter(s=>/^https?:/i.test(s)))].slice(0,30);if(!images.length){alert("Nenhuma imagem HTTP(S) nesta página.");return}const list=images.map((s,i)=>(i+1)+". "+s.slice(0,160)).join("\\n");const choice=Number(prompt("Qual imagem abrir no Pixlim?\\n"+list,"1"));if(Number.isInteger(choice)&&images[choice-1])window.open(${entry}+"#image-url="+encodeURIComponent(images[choice-1]),"_blank","noopener");})()`;
}
