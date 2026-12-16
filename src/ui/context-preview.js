function element(tag, text = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

function picture(url, ratio) {
  const img = element('img');
  img.src = url;
  img.alt = 'Prévia da imagem selecionada';
  if (ratio) img.style.aspectRatio = ratio;
  return img;
}

function labeled(content, label) {
  const figure = element('figure');
  figure.append(content, element('figcaption', label));
  return figure;
}

function densitySample(image, density) {
  const canvas = element('canvas');
  canvas.width = canvas.height = 160 * density;
  const ctx = canvas.getContext('2d');
  const side = Math.min(image.naturalWidth, image.naturalHeight);
  ctx.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2,
    side, side, 0, 0, canvas.width, canvas.height);
  return labeled(canvas, density === 1 ? 'Padrão · 160 px' : 'Retina · 320 px');
}

function socialCards(url) {
  return ['WhatsApp', 'X / Twitter', 'LinkedIn', 'Discord'].map((network) => {
    const card = element('article');
    const title = element('strong', 'Uma nova publicação');
    const site = element('small', 'exemplo.com');
    const img = picture(url, network === 'X / Twitter' ? '2 / 1' : '1.91 / 1');
    if (network === 'WhatsApp') {
      card.className = 'context-message';
      const body = element('div');
      body.append(title, site);
      card.append(img, body);
    } else if (network === 'Discord') {
      card.className = 'context-embed';
      card.append(site, title, img);
    } else {
      card.append(img, title, site);
      if (network === 'X / Twitter') card.className = 'context-post';
    }
    return labeled(card, network);
  });
}

export function bindContextPreview() {
  const field = (id) => document.getElementById('context-' + id);
  const panel = field('preview');
  const mode = field('mode');
  const source = field('source');
  const stage = field('stage');
  const caption = field('caption');
  const viewport = field('viewport');
  let inputUrl, outputUrl;
  let version = 0;

  async function render() {
    const token = ++version;
    stage.replaceChildren();
    if (!panel.open) return;
    const url = source.value === 'input' ? inputUrl : outputUrl;
    const kind = mode.value;
    stage.dataset.mode = kind;
    viewport.hidden = kind !== 'hero';
    if (!url) {
      caption.textContent = 'Prévia indisponível. Confira o processamento ou selecione outra imagem.';
      return;
    }
    const image = picture(url);
    caption.textContent = 'Preparando prévia…';
    try {
      await image.decode();
    } catch {
      if (version === token) caption.textContent = 'Não foi possível exibir esta imagem.';
      return;
    }
    if (version !== token) return;
    caption.textContent = '';
    if (kind === 'icons' || kind === 'avatars') {
      for (const size of [16, 32, 64, 128]) {
        const img = picture(url);
        img.width = img.height = size;
        stage.append(labeled(img, size + ' px'));
      }
    } else if (kind === 'density') {
      caption.textContent = 'Mesmo recorte em 160 px de tela. O detalhe visível depende da resolução do monitor e da imagem.';
      stage.append(densitySample(image, 1), densitySample(image, 2));
    } else if (kind === 'social') {
      caption.textContent = 'Simulações de compartilhamento. O recorte pode variar por aplicativo e dispositivo.';
      stage.append(...socialCards(url));
    } else if (kind === 'hero') {
      if (![field('width'), field('height')].every((input) => input.value && input.validity.valid)) {
        caption.textContent = 'Use largura de 320 a 3840 px e altura de 200 a 2160 px.';
        return;
      }
      const height = field('width').valueAsNumber * image.naturalHeight / image.naturalWidth;
      const percent = Math.min(100, 100 * field('height').valueAsNumber / height);
      caption.textContent = `Banner de ${Math.round(height)} px de altura no topo da página. ${percent.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% visível antes de rolar.`;
      const banner = element('div');
      const fold = element('div');
      fold.style.top = percent + '%';
      fold.hidden = percent === 100;
      banner.append(image, fold);
      stage.append(banner);
    } else {
      const card = element('article');
      if (kind === 'shop') card.append(picture(url, '1'), element('strong', 'Produto em destaque'), element('small', 'R$ 89,90'));
      if (kind === 'blog') card.append(element('strong', 'Diário de viagem'), element('small', 'Fotografia · 4 min de leitura'), image, element('p', 'A primeira parada do dia foi também a mais inesperada.'));
      if (kind === 'feed') card.append(element('strong', '@galeria'), picture(url, '4 / 5'), element('small', '♡ 128 curtidas'));
      stage.append(card);
    }
  }

  panel.addEventListener('toggle', render);
  panel.addEventListener('input', render);
  return (input, output) => {
    if (input === inputUrl && output === outputUrl) return;
    inputUrl = input;
    outputUrl = output;
    render();
  };
}
