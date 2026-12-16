import { withSession, modelStore, modelUrl } from './onnx.js';
import { createCanvas } from '../core/compressor.js';
import { decodeImage } from '../core/decoder.js';

// First spelling is the exported label. Synonyms also translate common Portuguese queries.
const concepts = [
  ['cat','gato gata gatos gatas felino gatinho'], ['dog','cachorro cão cães cadela cachorra cachorros filhote'],
  ['bird','pássaro passarinho ave aves pássaros'], ['horse','cavalo cavalos'], ['fish','peixe peixes'],
  ['butterfly','borboleta'], ['wild animal','animal animais'], ['person','pessoa pessoas humano'],
  ['portrait','retrato rosto selfie'], ['astronaut','astronauta'], ['family','família'], ['baby','bebê'],
  ['child','criança crianças'], ['wedding','casamento'], ['crowd','multidão grupo'],
  ['mountain','montanha montanhas serra'], ['forest','floresta mata bosque'], ['tree','árvore árvores'],
  ['beach','praia'], ['ocean','mar oceano'], ['river','rio'], ['lake','lago'], ['waterfall','cachoeira'],
  ['sunset','entardecer poente'], ['sky','céu nuvem nuvens'], ['snow','neve'], ['flower','flor flores'],
  ['garden','jardim'], ['landscape','paisagem natureza'], ['building','edifício prédio arquitetura'],
  ['city','cidade urbano'], ['street','rua estrada'], ['bridge','ponte'], ['house','casa'],
  ['car','carro carros automóvel'], ['bus','ônibus'], ['train','trem'], ['airplane','avião'],
  ['bicycle','bicicleta'], ['motorcycle','moto motocicleta'], ['boat','barco navio'],
  ['food','comida alimento refeição prato'], ['coffee','café xícara'], ['cake','bolo'], ['fruit','fruta frutas'],
  ['book','livro livros'], ['laptop','notebook computador'], ['phone','celular telefone'],
  ['furniture','móveis'], ['clothing','roupa roupas'], ['shoes','sapato sapatos tênis'],
  ['sports','esporte esportes'], ['concert','show concerto'], ['painting','pintura arte'],
  ['illustration','ilustração desenho'], ['screenshot','captura interface print'], ['document','documento texto'],
  ['logo','logotipo marca'], ['map','mapa'], ['product','produto'], ['night','noite noturna'],
];
const translationsOnly = [
  ['red','vermelho vermelha'], ['blue','azul'], ['green','verde'], ['black','preto preta'], ['white','branco branca']
];

const fold = word => word.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'');
const translations = new Map([...concepts,...translationsOnly].flatMap(([en, pt]) => pt.split(' ').map(word => [fold(word), en])));
const skip = new Set('achar buscar procurar foto fotos fotografia imagem imagens de do da com um uma o a os as'.split(' '));

export function queryText(query) {
  const words = fold(query).replace(/por do sol/g,'sunset').match(/[a-z]+|[0-9]/g) || [];
  return words.filter(w => !skip.has(w)).map(w => translations.get(w) || w).join(' ');
}

let vocabulary;
async function tokenizer() {
  if (vocabulary) return vocabulary;
  const response = await (await modelStore()).match(modelUrl('tinyclip.json'));
  if (!response) throw new Error('Instale o modelo de busca.');
  const { model } = await response.json();
  const ranks = new Map(model.merges.map(([a,b],i) => [a+' '+b, i]));
  // Input is folded to ASCII before CLIP byte-pair encoding.
  vocabulary = text => {
    const ids = [49406];
    for (const word of text.split(' ')) {
      let parts = [...word];
      parts[parts.length-1] += '</w>';
      while (parts.length > 1) {
        let best = Infinity, pair;
        for (let i=1; i<parts.length; i++) {
          const key = parts[i-1]+' '+parts[i];
          const rank = ranks.get(key);
          if (rank < best) { best = rank; pair = key; }
        }
        if (!pair) break;
        const next = [];
        for (let i=0; i<parts.length; i++) {
          if (parts[i]+' '+parts[i+1] === pair) next.push(parts[i]+parts[++i]);
          else next.push(parts[i]);
        }
        parts = next;
      }
      ids.push(...parts.map(part => model.vocab[part]));
    }
    return [...ids.slice(0,76),49407];
  };
  return vocabulary;
}

async function pixels(file) {
  const { bitmap,width,height } = await decodeImage(file);
  const ctx = createCanvas(224,224).getContext('2d');
  try {
    const side = Math.min(width,height);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0,0,224,224);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap,(width-side)/2,(height-side)/2,side,side,0,0,224,224);
  } finally { bitmap.close(); }
  const data = ctx.getImageData(0,0,224,224).data;
  const input = new Float32Array(3*224*224);
  for (let c=0; c<3; c++) {
    const mean = [.48145466,.4578275,.40821073][c], std = [.26862954,.26130258,.27577711][c];
    for (let i=0; i<224*224; i++) input[c*224*224+i] = (data[4*i+c]/255-mean)/std;
  }
  return input;
}

export function similarity(a,b) {
  if (!a || !b || a.length !== b.length) return -1;
  let sum = 0;
  for (let i=0; i<a.length; i++) sum += a[i]*b[i];
  return sum;
}

export async function semanticJob({file,query}) {
  const words = file ? concepts.map(([word]) => word) : [queryText(query)];
  if (!words[0]) throw new Error('Digite um assunto para buscar.');
  const encode = await tokenizer();
  const rows = words.map(word => encode('a photo of a '+word));
  const n = Math.max(...rows.map(row => row.length));
  const ids = new BigInt64Array(rows.length*n), mask = new BigInt64Array(ids.length);
  rows.forEach((row,i) => row.forEach((id,j) => {
    ids[i*n+j] = BigInt(id);
    mask[i*n+j] = 1n;
  }));
  const image = file ? await pixels(file) : null;
  return withSession('tinyclip.onnx', async (session,ort) => {
    const feeds = {
      input_ids: new ort.Tensor('int64',ids,[rows.length,n]),
      attention_mask: new ort.Tensor('int64',mask,[rows.length,n]),
      pixel_values: new ort.Tensor('float32',image || new Float32Array(3*224*224),[1,3,224,224])
    };
    const result = await session.run(feeds, file ? ['image_embeds','text_embeds'] : ['text_embeds']);
    const vectors = result.text_embeds.data;
    if (!file) return { vector: vectors };
    const vector = result.image_embeds.data;
    const ranked = concepts.map(([,names],i) => ({
      label: names.split(' ')[0], score: similarity(vector,vectors.subarray(i*512,(i+1)*512))
    })).sort((a,b) => b.score-a.score);
    const tags = ranked.slice(0,3).filter(t => t.score >= .18 && t.score >= ranked[0].score-.025);
    return { vector, tags: tags.map(t => t.label) };
  });
}
