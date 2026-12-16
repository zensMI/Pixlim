# Pixlim

Conversor e compressor de imagens **100% local, gratuito e sem backend**. Tudo roda direto no navegador usando Canvas API, `OffscreenCanvas`, `createImageBitmap` e Web Workers.

> Suas imagens nunca saem do dispositivo. Feche a aba e tudo some.

## Recursos

- **3 modos de compressão**:
  - **Tamanho alvo**: busca binária automática de qualidade (e redução de dimensão se necessário) para atingir o limite em KB/MB (ex: 300 KB). A prioridade do modo define a qualidade mínima antes de reduzir as dimensões.
  - **Por dimensão**: largura/altura máxima ou escala em % (50%, 25%), mantendo proporção e sem nunca ampliar.
  - **Por qualidade**: slider 0–100% com feedback em tempo real.
- **Presets**: ajustes rápidos de tamanho e catálogo por plataforma, impressão e publicação. Inclui variantes, pacotes Twitch/favicon e presets personalizados com importação e exportação JSON.
- **Exportação**: WebP, JPEG, PNG, AVIF (com fallback para WebP), PNG-8, BMP, TIFF, ICO, CUR, TGA, QOI, PPM, PGM, PBM, SVG vetorizado, PDF individual ou multipágina, DDS, JPEG com controle de croma e JPEG XL, WebP sem perda e AVIF sem perda.
- **Importação**: JPEG, PNG, WebP, AVIF, GIF, BMP, TIFF, PSD de 8 bits, SVG, DDS, ICO, CUR, TGA, QOI, PPM, PGM, PBM, JPEG XL e a imagem principal de um arquivo HEIC/HEIF.
- **Animações**: converte GIF, APNG e WebP animado, preservando quadros, duração e repetições. Também extrai quadros compostos para um ZIP de PNGs. Vídeos MP4/WebM de até 15 segundos podem virar GIF ou WebP animado, com amostragem a 12 quadros por segundo.
- **Edição**: rotação em quartos de volta, recorte por proporção, escala de cinza, ajustes automáticos de cor, nitidez, redução de ruído, remoção de fundo branco e marca d’água de texto.
- **Análise local**: paleta dominante, SSIM e PSNR em uma amostra com proporção compatível e download de metadados JSON com SHA-256.
- **Privacidade**: remoção automática de metadados EXIF/GPS, respeitando orientação antes da limpeza.
- **Comparador Antes/Depois**: slider arrastável + Zoom 100%.
- **Lote**: até 200 arquivos com decodificação sob demanda, paginação de 24 cartões e pool de até quatro Workers conforme o dispositivo. Inclui importação de pasta com preservação de subpastas, seleção múltipla, renomeação, prioridade, pausa, cancelamento e reprocessamento.
- **Exportação de lote**: ZIP com orçamento total e partes individuais, TAR, TAR.GZ, formatos adicionais JPEG, WebP, PNG e AVIF e relatório CSV/JSON. Nos navegadores com File System Access, é possível monitorar uma pasta e exportar arquivos para uma nova pasta local.
- **Workflows de lote**: etapas JSON de recorte, redimensionamento, nitidez, filtros e marca d’água, com estimativa de tamanho e aplicação a um lote. A deduplicação usa SHA-256 e o agrupamento visual compara hashes perceptuais.
- **Ferramentas para desenvolvedores**: conjuntos de imagens responsivas com HTML, Astro, Next.js e CSS, atlas e grade de sprites, SVG para TSX/Vue, arte ASCII/Braille, pixels em JSON e C, Base64, mapa de links, imagens embutidas em documentos, Gzip/Brotli e orçamento de página com LCP simulado.
- **PWA**: instalável e funcional offline após o primeiro carregamento. Os codecs WASM ficam disponíveis offline depois do primeiro uso de cada codec.

O catálogo completo da expansão está em [plano-500-features.md](plano-500-features.md).

## Rodando localmente

Como o projeto usa ES Modules e Web Workers, sirva a pasta via HTTP local:

```bash
npm run dev
```

Ou com qualquer servidor estático:

```bash
python3 -m http.server 5173
```

## Build estático

```bash
npm run build
```

O comando recria `dist/` com a aplicação e os codecs locais. A pasta pode ser servida na raiz ou em um subdiretório em hospedagem estática com HTTPS.

## Configuração e incorporação

O painel de desenvolvedores importa e exporta `.pixlimrc.json`. Links para a aplicação também aceitam parâmetros como `?preset=ecommerce&format=webp` ou `?maxWidth=1200&maxBytes=307200&format=webp`.

Para incorporar, abra `embed.html?parentOrigin=https%3A%2F%2Fcms.example` em um iframe e informe a origem exata do site hospedeiro em `parentOrigin`. Depois de carregar o iframe, envie um `File` local de imagem ao Pixlim.

```js
iframe.contentWindow.postMessage(
  { type: 'pixlim:convert', id: 'foto-1', file: arquivo, config: { format: 'webp', maxWidth: 1200 } },
  origemPixlim
);
```

A resposta `pixlim:result` contém `id`, `blob`, `filename`, `width`, `height` e `format`. Em caso de falha, `pixlim:error` contém `id` e `error`. No listener do site hospedeiro, confira `event.origin` e `event.source` antes de usar a resposta. As mensagens e o processamento ficam no navegador.

O build também inclui um Web Component para páginas que servem a pasta `dist/`.

```html
<script type="module" src="./integrations/web-component/pixlim-compressor.js"></script>
<pixlim-compressor target="300kb" format="image/webp" max-width="1920"></pixlim-compressor>
```

Ao concluir a conversão, o componente emite `pixlim:compressed` com o Blob, o nome sugerido, as dimensões e o indicador `targetMet`.

A importação por URL depende da permissão CORS do servidor da imagem. O bookmarklet abre o endereço no campo de importação. O download começa ao clicar em **Carregar imagem**.

## Testes

```bash
npm test
```

### Revisar um lote

Use ← e → para percorrer a lista filtrada. Marque imagens como aprovadas, rejeitadas ou favoritas e filtre pela avaliação. As marcações duram enquanto o lote permanece aberto. Os filtros não alteram o conteúdo do ZIP.

No comparador, escolha a cortina vertical, horizontal ou a vista lado a lado. A roda amplia a região sob o cursor. Segure Espaço para conferir o original ou arraste com Espaço para mover a prévia ampliada. Clique duas vezes para restaurar a posição, a rotação e o zoom. A rotação da prévia não afeta a exportação.

Com Playwright para Python e Chromium instalados, execute `python tests/browser_batch.py` para verificar o processamento offline, a revisão e o ZIP de 107 imagens em três formatos. O teste inicia um servidor temporário na interface local.

### Conferir a imagem em contexto

Abra **Prévia em contexto** para alternar entre o original e a saída otimizada. Os ícones e avatares aparecem em 16, 32, 64 e 128 px. A comparação de densidade usa duas amostras de 160 e 320 pixels no mesmo espaço de 160 pixels CSS. O resultado depende da tela e da resolução da imagem.

Os modelos de loja, blog, feed e compartilhamento social simulam recortes locais. O banner considera a imagem no topo da página, ocupando toda a largura informada e mantendo sua proporção. A linha tracejada indica o fim da primeira área visível quando há conteúdo abaixo dela.

No comparador, **Grade e guias** mostra os terços e duas guias móveis. Arraste cada guia ou use as setas com a guia em foco. **Lupa 200%** acompanha o ponteiro e exibe o mesmo ponto relativo nas duas imagens.

### Comparar arquivos e formatos

Em **Comparar arquivos, formatos e diferenças**, selecione uma imagem B compatível com o navegador para compará-la com o original. Use **Voltar à saída** para recuperar a comparação com a versão otimizada. O arquivo B não entra no lote.

**Ampliar maior diferença** alinha as prévias sobre fundo branco, com até 1536 px no lado maior, e destaca a região de maior diferença média RGB em uma grade de até 16 × 16 regiões. Recortes, rotações e mudanças de proporção também influenciam a medida. Clique no minimapa para deslocar a área ampliada.

**Comparar quatro formatos** exibe o original e conversões independentes em WebP, AVIF e JPEG com qualidade de 82% e dimensão máxima de 2048 px. Para usar AVIF offline em navegadores sem codificador nativo, carregue o codec uma vez com conexão. O comparador sinaliza formatos indisponíveis e preserva a saída para download.

### Inspecionar metadados e privacidade

Em **Análise da imagem**, clique em **Analisar** para consultar os campos lidos do original e da saída, os dois hashes SHA-256 e a legenda fotográfica. A comparação mostra somente tags reconhecidas. A ausência de um campo no relatório não garante que o arquivo esteja livre de metadados. Os arquivos JSON e CSV podem incluir localização, número de série, texto e prompts.

O filtro **Localização** lê os originais do lote em sequência. A inspeção cobre JPEG, PNG e WebP, com leitura parcial de EXIF, XMP, IPTC e ICC. O indicador C2PA registra um possível sinal de procedência e não verifica assinaturas ou autoria.

Para PNG, **Baixar PNG sem campos de prompt** remove os blocos textuais com chaves reconhecidas de geração e preserva os demais dados do original. Essa cópia pode conter GPS e outras informações pessoais.

Execute `python tests/browser_metadata.py` com Playwright e Chromium para testar localmente os alertas, o filtro, os relatórios, os hashes e a limpeza seletiva de PNG.

### Editar tags de JPEG e WebP

Em **Metadados de saída**, escolha se deseja manter autor e copyright ou fabricante, modelo e datas EXIF. Preencha os campos para substituir valores e clique em **Comprimir**. A configuração vale para todas as saídas JPEG e WebP estáticas do lote. A inclusão de tags aumenta o tamanho final. O Pixlim sinaliza quando o resultado excede o alvo.

Para ajustar o horário da câmera, ative a preservação das datas e informe o deslocamento em horas. No padrão de nome do lote, use `{data}-{camera}-{seq}` para incluir a data de captura corrigida e o modelo ou fabricante. Na ausência desses campos, aparecem `sem-data` e `sem-camera`. Esses nomes podem revelar informações mesmo quando a saída não contém EXIF.

**Baixar JPEG original com estas tags** grava uma cópia do JPEG selecionado sem recomprimir a imagem. Mantém a orientação e o perfil ICC, substitui o EXIF pelo conjunto mínimo escolhido e descarta os segmentos XMP, IPTC e comentários do cabeçalho. Essa opção não aplica cortes ou outros ajustes visuais e não garante a remoção de dados em segmentos proprietários.

### Orientação e privacidade da sessão

Depois de analisar uma imagem, abra **Conferir as oito orientações EXIF** para ver rotações e espelhamentos. O destaque identifica o valor lido. As simulações usam uma miniatura e não alteram a saída.

Ative **Modo Jornalismo** antes de abrir arquivos sensíveis. Ao alternar o modo, o Pixlim reprocessa o lote atual. O modo suspende novas gravações no histórico, ignora a edição de tags, aplica microrruído aleatório aos canais RGB visíveis e substitui nomes e subpastas por uma sequência neutra no ZIP. Os ZIPs usam data fixa. A compressão pode reduzir ou eliminar o ruído. O recurso não garante anonimato nem impede identificação pelo sensor, conteúdo, marcas d’água ou relatórios. Os registros anteriores permanecem no histórico.

**Limpar tudo da memória** interrompe o monitoramento e o processamento, encerra os workers, revoga URLs temporárias e recarrega a página. O navegador controla a liberação física da memória. A ação preserva os downloads, o cache offline, os presets e o histórico local. Use **Limpar histórico** para apagar os registros de otimização.

### Auditoria visual

Abra **Análise da imagem** para atualizar os histogramas, a paleta e as métricas a cada conversão. A contagem de cores RGB e a entropia de luminância percorrem as prévias decodificadas completas em blocos. Alguns formatos usam uma prévia reduzida ou o primeiro quadro. SSIM e PSNR comparam amostras alinhadas de até 1536 px no lado maior, quando as proporções permitem. Um corte ou efeito também influencia essas medidas.

A estimativa de cena e os alertas de ampliação ou recompressão são heurísticos. A detecção de blocos usa uma área central de até 1024 × 1024 px. A nota de saúde web considera bytes, dimensões e formato. Os tempos simulam apenas a transferência a 0,4, 10 e 100 Mbps. Baixe o relatório individual em Markdown ou CSV, ou copie a paleta em CSS ou JSON.

Em **Inspecionar pixels**, use a lupa e clique em dois pontos para medir distância, ângulo e contraste WCAG. O contraste exige duas cores opacas. As grades de pixels aparecem a partir de 400%. Há opções para canais isolados, extremos de luminosidade, blocos e diferenças amplificadas. Com movimento reduzido, os extremos aparecem sem piscar.

Em **Comparar arquivos, formatos e diferenças**, marque a opção de aproximação por SSIM para testar as três conversões sobre branco. O WebP a 82% define a referência. O Pixlim testa até oito níveis de qualidade por formato e só indica o menor quando todos ficam a até 0,005 da referência. SSIM próximo não garante qualidade perceptual idêntica. No lote, expanda **Distribuição da economia** para ver as faixas de redução das saídas principais.

Execute `python tests/browser_visual.py` com Playwright e Chromium para validar o Worker, a análise offline, a paleta, o inspetor e os relatórios.

### Marcas d’água e anotações

Abra **Marcas d’água e legendas** para sobrepor textos, logos PNG/SVG locais, QR, cabeçalhos e rodapés. Cada camada tem seus próprios ajustes. O tamanho é proporcional à largura da imagem. A área segura reserva 10% de cada lateral e 15% no topo e na base. Os atalhos **AMOSTRA** e **CONFIDENCIAL** criam avisos diagonais. Para QR, use até 106 bytes de texto e confira a leitura após comprimir ou reduzir a imagem.

Os campos aceitam `{nome}` sem extensão, `{seq}` com três dígitos e `{data}` com a data EXIF disponível. No modo Jornalismo o nome vira “imagem” e a data fica vazia. Textos digitados e logos podem identificar o autor. Os modelos locais guardam texto e ajustes. Os arquivos de fonte e logo precisam ser selecionados novamente ao carregar o modelo.

A prévia individual é atualizada automaticamente. Para lotes, clique em **Comprimir Lote** após os ajustes. A exportação dupla inclui uma cópia adicional da saída principal sem as camadas visíveis do editor. Anotações, efeitos e marcas definidas no workflow permanecem nas duas versões. As anotações são individuais. Defina o recorte e a rotação antes de desenhar.

A assinatura LSB gera um PNG separado na resolução da prévia otimizada. Reabra o PNG e use **Ler assinatura** para conferir o texto. A assinatura não é criptográfica e pode se perder com novas conversões. A perturbação sutil adiciona ruído visual e não garante proteção contra treinamento de IA.

Execute `python tests/browser_stamps.py` com Playwright, Chromium, NumPy e OpenCV para conferir os downloads offline, inclusive a leitura independente do QR.

### Recortar fundos e editar a máscara

Abra **Recorte de fundo e máscara** para remover uma cor, um fundo branco, o papel de uma assinatura ou um fundo estimado pelas bordas. Se as bordas forem uniformes, o editor sugere uma cor para remoção. Para proteger regiões internas de mesma cor, use a varinha mágica em vez da remoção global. A borracha por contraste compara os pixels sob o pincel com a cor inicial do traço.

Em **Editar recorte**, clique ou arraste para apagar e restaurar. O laço e o polígono preservam o interior. A prévia usa até 900 px no lado maior. Os pontos são relativos ao quadro, e detalhes de borda podem variar com a resolução. Defina a rotação e o enquadramento antes de desenhar. A edição manual é individual. Alterações nos controles de fundo e na máscara P&B externa valem para o lote inteiro ao clicar em **Comprimir Lote**.

Confira o canal alfa ou a composição final. O seletor de fundo do comparador altera apenas a visualização. O preenchimento dentro do editor altera a saída. O PNG da máscara inclui os ajustes de borda e a centralização antes do fundo, da sombra e das marcas. A opção Stories encaixa a imagem em uma tela vertical 9:16 sobre uma ampliação desfocada do original. Esse fundo pode revelar conteúdo removido pelo recorte.

**Pacote de stickers WebP** usa as imagens estáticas do lote, os recortes e o preset de 512 × 512 com limite de 100 KB por arquivo. Exporte com fundo transparente para manter os recortes. O ZIP contém os arquivos WebP para importar no aplicativo de destino.

Execute `python tests/browser_cutout.py` com Playwright, Chromium, NumPy e OpenCV para verificar localmente máscaras, composição e stickers.

### Nitidez e restauração

Escolha o perfil e os filtros nos ajustes de restauração. Na comparação a 100% ou 200%, arraste para mover as duas vistas ou clique na saída para corrigir olhos vermelhos e manchas. Cada imagem guarda seus pontos durante a sessão. Em lote, clique em Comprimir para atualizar as saídas.

A nitidez é aplicada após o redimensionamento, antes da codificação. O modo automático atua nas reduções e o perfil seguro aplica nitidez leve em WebP e AVIF. O HQX local amplia ilustrações em 2×, 3× ou 4× até 4096 px por lado. Os limites de dimensão da exportação ainda podem reduzir a saída. Os filtros de recuperação ajustam os pixels disponíveis e não recuperam detalhes perdidos em áreas totalmente brancas ou pretas.

Execute `python tests/browser_restoration.py` para verificar no Chromium offline o ZIP com retoques individuais, o HQX e a saída binária para códigos.

### Filtros e receitas

Depois de abrir uma imagem, escolha um efeito em **Filtros e receitas**, ajuste os parâmetros e clique em **Adicionar à receita**. Use **Subir** para mudar a ordem. Salvar com um nome já existente substitui a sequência nesse navegador. Carregue a receita e comprima o lote para aplicar a mesma sequência a todas as imagens.

Na visualização de nitidez, escolha um pincel de mosaico, desfoque ou vidro fosco e arraste sobre a saída. Os traços pertencem à imagem selecionada e ficam fora das receitas. Mudanças de enquadramento podem deslocar a área coberta. Confira o arquivo final antes de compartilhar. Desfoque e mosaico podem deixar informações reconhecíveis.

O teste `python tests/browser_effects.py` verifica a persistência offline, uma receita em 20 PNGs, o pincel de mosaico e os efeitos nos quadros extraídos em ZIP.

### Cor e luz

O painel **Cor e luz** mostra uma prévia do original com a receita de filtros e o ajuste em edição. O histograma de luminância usa essa prévia, reduzida inicialmente a até 360 px por lado. O enquadramento, a restauração e a compressão final podem mudar o resultado. Clique em **Adicionar à receita** para incluir cada ajuste. Os dois comandos automáticos adicionam o ajuste imediatamente.

Nas curvas, selecione RGB ou um canal, arraste os pontos e clique duas vezes para remover um ponto interno. Para neutralizar uma dominante, selecione o conta-gotas e clique em uma área que deveria ser cinza ou branca. A receita guarda os ganhos dos canais e os aplica a todo o lote. A importação de LUT aceita arquivos locais .cube de uma ou três dimensões. A tabela acompanha a receita salva e pode exceder a cota de armazenamento do navegador.

Execute `python tests/browser_color.py` para conferir a prévia, o histograma e os pixels exportados offline.

### Recorte e geometria

Abra **Recorte e geometria** e arraste no original ou informe X, Y, largura e altura em pixels ou porcentagens. A seleção acontece antes dos limites de exportação e da rotação geral. Para um círculo, combine a proporção 1:1 com a máscara oval. Use PNG ou WebP com transparência para preservar a área apagada.

O histórico de recorte pertence a cada imagem da sessão. **Copiar proporções para o lote** replica a seleção e as transformações usando coordenadas relativas em cada original. Os presets locais também guardam essas coordenadas. Em imagens com proporções diferentes, o formato da seleção pode mudar. A prévia estima as dimensões após operações como remoção de bordas ou inclinação. A exportação ainda respeita os limites de tamanho configurados.

Para documentos, prefira uma folha clara sobre fundo escuro. Confira os quatro cantos detectados e arraste as alças se necessário. A guia de foto 3×4 ajuda no enquadramento. A conversão de panoramas usa o original equiretangular completo, idealmente 2:1, e gera as faces px, nx, py, ny, pz e nz em um ZIP de PNGs.

Execute `python tests/browser_framing.py` para verificar seleção por arraste, histórico, recortes relativos, máscaras, documentos, cubemap e coordenadas exatas offline.

### Dimensões, impressão e conjuntos de imagens

Na aba **Dimensões**, escolha largura e altura, lado maior ou menor, megapixels, escala de 1 a 400%, potência de dois ou o tamanho original com moldura. Os limites máximos tradicionais continuam disponíveis. Para preservar a proporção com dimensões exatas, use **Completar com fundo**. **Conter** ajusta a imagem aos limites e pode resultar em uma dimensão menor. A trava de proporção usa o último eixo alterado para cada imagem.

A estimativa usa as dimensões do original. O cálculo da exportação considera recortes e alterações anteriores. O limite condicional afeta o redimensionamento e mantém as margens e os efeitos escolhidos. A saída avançada aceita até 64 MP e 16384 px por lado, incluindo moldura e sombra, conforme a memória disponível. PNG e JPEG recebem a densidade de impressão escolhida. O arquivo de projeto guarda os parâmetros de dimensão. Ao reabrir o projeto, selecione novamente a textura local, se usada.

Em **Conjuntos de tamanhos, fatias e costura**, comprima primeiro e depois gere os PNGs da última saída. Os conjuntos responsivos e de aplicativos podem ampliar arquivos menores. A costura combina as saídas do lote na ordem atual e admite até 64 MP de entrada somada. Use uma saída estática decodificável para essas operações.

Execute `python tests/browser_layout.py` para verificar dimensões, densidade PNG e JPEG, Pixel Art, fundos, costura, ZIPs e reimportação das configurações no Chromium offline.

### Compressão perceptual e economia

Em **Compressão perceptual e otimização**, selecione SSIM ou PSNR para buscar uma qualidade de codificação que alcance o mínimo escolhido. A busca substitui a qualidade manual nas saídas estáticas JPEG, WebP, PNG e AVIF do navegador. O Pixlim decodifica cada tentativa e compara com a imagem editada na mesma resolução, antes da suavização seletiva. O SSIM mede luminância e o PSNR mede RGB. A redução de dimensões em si não entra nessa pontuação. Se o mínimo for inviável, a interface avisa. Ao usar o WebAssembly para controlar o esforço, carregue o codec uma vez com conexão para disponibilizá-lo offline.

No modo **Tamanho alvo**, a tolerância permite encerrar a busca de qualidade convencional quando o tamanho já está perto do limite inferior escolhido. O limite superior permanece o mesmo. O atalho **Ultra-leve** usa 48 KB. O tempo inicial do lote é uma estimativa baseada no volume de entrada e nas execuções desta sessão.

**Nunca gerar arquivo maior que o original** tenta recomprimir quando necessário e bloqueia saídas que ainda excedam o original. **Evitar recodificação sem economia** compara com pixels comprimidos do mesmo formato quando não há edições e a estrutura do JPEG, WebP ou PNG é compatível. O cache de sessão guarda até 32 resultados ou 48 MiB. O modo jornalismo limpa e desativa o cache, a reutilização de originais e a cópia de ICC.

A conversão para sRGB usa o gerenciamento de cores do navegador. A opção ICC copia um perfil RGB identificado como sRGB de JPEG, PNG ou WebP para JPEG ou PNG. Use **Economia mensal e prévias de carregamento** para estimar a transferência evitada e gerar LQIP de 20 px, BlurHash e ThumbHash. Em Ferramentas de desenvolvedor, **SVG otimizado** remove IDs sem referências locais e arredonda coordenadas de caminhos sem arcos. Confira o resultado antes de substituir arquivos usados com CSS externo.

Execute `python tests/browser_adaptive.py` para testar qualidade, cache, ICC, otimização de SVG, economia, transparência e controle de esforço. O teste usa Playwright, Chromium, Pillow, NumPy e OpenCV.

### Formatos avançados

Em **Resolução de entrada SVG**, ajuste o DPI e a escala antes de escolher arquivos. A rasterização usa a referência de 96 DPI do navegador. Um SVG de 1 polegada a 150 DPI e 200% gera 300 px. O importador rejeita scripts, HTML embutido e declarações externas. Para manter caminhos vetoriais, use o otimizador de SVG nas ferramentas de desenvolvedor.

O leitor PSD aceita 8 bits por canal e compõe camadas rasterizadas visíveis. Para máscaras, efeitos, ajustes e modos de mesclagem incompatíveis com Canvas, usa a imagem composta salva no arquivo. Salve com compatibilidade maximizada nesses casos. O leitor de DDS abre a superfície principal de texturas DXT1 ou DXT5.

Os controles aparecem conforme o formato selecionado. **JPEG avançado** oferece saída sequencial ou progressiva. MozJPEG codifica o modo automático, 4:4:4 e 4:2:0. A opção 4:2:2 usa jpeg-encoder em WebAssembly. PNG-8 e GIF aceitam paleta de 2 a 256 cores e intensidade do dithering. CUR limita o ponto ativo à imagem exportada. TIFF oferece LZW, Deflate e dados sem compressão. BMP e TGA aceitam 24 ou 32 bits. DDS exporta uma superfície sem mipmaps. SVG oferece vetorização colorida ou por limiar.

Para um documento multipágina, selecione PDF, configure a margem em pontos e processe o lote. Clique em **Juntar páginas do lote em um PDF**. A ordem segue o lote e o alvo de tamanho se aplica a cada saída individual.

Execute `python tests/browser_formats.py` para verificar os arquivos exportados com Chromium e Pillow, inclusive reimportação de DDS, TIFF gerado externamente, composição de PSD e rasterização SVG. A amostra `tests/fixtures/layers.psd` contém fundo azul, metade esquerda vermelha e uma camada verde oculta.

Na auditoria visual, o Pixlim lê QR e códigos de barras na prévia original
de até 1536 px. O conteúdo aparece como texto, sem abrir links.
Códigos pequenos podem exigir um recorte em arquivo separado.
A sugestão de nome e o rascunho de texto alternativo usam a cena estimada,
a orientação e as cores da saída. Revise o texto para descrever o assunto
e a finalidade da imagem. As edições ficam na sessão para aquela saída.

### OCR local

Em Análise da imagem, abra Extrair texto e gerenciar idiomas. Escolha
português ou inglês e baixe o pacote uma vez por navegador em HTTPS ou
localhost. O motor compartilhado ocupa 4,13 MB, o português 1,39 MB e o
inglês 2,95 MB. O painel mostra o espaço ocupado e permite remover cada
idioma. Ao remover o último, o Pixlim também apaga o motor do cache de OCR.

A extração ocorre em um worker no dispositivo, inclusive após recarregar
offline. Revise o resultado antes de copiar. A leitura usa a prévia original,
que pode ter resolução reduzida em formatos convertidos para visualização.

### Enquadramento e rostos

Escolha uma proporção e selecione Assunto principal ou Priorizar rostos
frontais. Na proporção livre, o modo automático começa em 1:1. Você pode
ajustar a caixa à mão para voltar ao modo manual. Sem rostos detectados,
o Pixlim estima o assunto pelo contraste, pelas bordas e pela cor.

A pixelização é independente do recorte. Para processar várias fotos, use
Aplicar enquadramento e privacidade ao lote e depois Comprimir Lote. O
Pixlim refaz a detecção por imagem em uma amostra de até 600 px. Confira
cada resultado antes de compartilhar. Rostos pequenos, inclinados ou de
perfil podem passar despercebidos. A pixelização não garante anonimato.

### Remoção de fundo por IA

Em Recorte de fundo e máscara, baixe o pacote U²-NetP e selecione IA local
em Remoção. O pacote inclui o motor ONNX e ocupa cerca de 15,85 MB.
O modelo estima uma máscara de 320 × 320 px, aplicada à imagem na resolução
de trabalho. Para detalhes finos, revise a prévia e use os pincéis.
Escolha PNG ou WebP para preservar a transparência. O pacote pode ser
removido no mesmo painel. A instalação requer HTTPS ou localhost.

### Ampliação de fotos por IA

Nos ajustes de restauração, baixe Real-ESRGAN e escolha 2× ou 4× em
Ampliação. O modelo ocupa 4,87 MB e compartilha o motor ONNX de 11,28 MB
com a remoção de fundo. Ao remover o último modelo, o aplicativo também
libera o motor. A ampliação usa blocos com sobreposição e aceita até 4096 px
por lado na saída. O modo 2× reduz a previsão 4× pela média dos pixels.
Compare com a foto original antes de usar o resultado, pois a IA pode
inventar detalhes. O limite de tamanho de arquivo pode reduzir as dimensões.

O teste em tests/browser_upscale.py requer onnxruntime no Python e compara
os pixels no Chromium offline com a execução do modelo na imagem inteira.

### Profundidade e modo retrato

Em Recorte de fundo e máscara, baixe Depth Anything V2 Small. O pacote
quantizado ocupa cerca de 27,3 MB além do motor ONNX compartilhado.
O mapa do original pode ser salvo como PNG em escala de cinza de 8 ou 16 bits.
A estimativa usa até 518 px no lado maior e é interpolada nas dimensões do
original. Tons claros indicam planos próximos. As distâncias são relativas
a cada imagem e não representam medidas em metros.

O modo retrato mantém em foco os planos acima do percentual escolhido.
O raio controla a intensidade máxima do desfoque em pixels. A imagem
enquadrada é analisada a cada exportação, inclusive em lote. Confira
contornos finos e reflexos, onde o modelo pode confundir os planos.

### Orientação pelo conteúdo

Em Recorte e geometria, baixe o modelo de orientação. Selecione uma imagem
ou o lote inteiro e use Detectar e corrigir. A análise local considera
quatro orientações em passos de 90° após a leitura normal do EXIF. O
Pixlim preserva a orientação atual quando a confiança é inferior a 70%.
Cancelar interrompe a análise sem aplicar correções parciais.

A correção é individual, vem antes do recorte e pode ser desfeita.
Revise o resultado, especialmente se já havia um recorte manual ou giro
adicional. Em lote, clique em Comprimir Lote para gerar os novos arquivos.

### Busca visual e rótulos IPTC

Abra Busca por conteúdo e palavras-chave IPTC e instale o TinyCLIP.
O pacote tem 27,92 MB além do motor ONNX compartilhado. Ative a indexação
e comprima as imagens. O aplicativo compara o texto com vetores calculados
sobre o recorte quadrado central do original. Para buscar, use por exemplo
“achar foto com cachorro”. A busca aceita termos comuns em português e
frases em inglês. Objetos nas bordas podem passar despercebidos.

O histórico local mantém até 25 registros, sem os arquivos das fotos.
Quando a indexação está ativa, cada novo registro inclui um vetor de
512 números e até três rótulos estimados. Esses dados podem revelar o
assunto das imagens. Remover o modelo libera o pacote. Para apagar os
registros indexados, use Limpar histórico. Registros antigos sem vetores
ficam fora da pesquisa. O modo jornalismo desativa a indexação.

O modo de gravação de rótulos inclui palavras-chave IPTC-IIM apenas
nos JPEGs. Confira os rótulos antes de compartilhar. Os rascunhos de
texto alternativo e nome de arquivo também aproveitam os assuntos detectados.

### Comparar fotos de uma sequência

Na grade do lote, abra Escolher fotos de uma sequência, instale o NIMA
e clique em Avaliar originais. O aplicativo sugere a maior nota do lote.
Para comparar várias sequências, use Agrupar parecidas e selecione Cada
grupo de fotos parecidas. Grupos com menos de duas fotos avaliadas ficam
sem sugestão. Empates mantêm todas as vencedoras.

A nota de 0 a 100 combina a média estética prevista pelo modelo, convertida
da escala 1–10 para 0–100 (peso de 70%), com a nitidez (30%). São pesos
escolhidos para esta interface. Desfoque intencional e fundos uniformes
podem baixar a nota. A ordem visual e o filtro de sugestões preservam as
marcações pessoais. O filtro não limita o conteúdo do ZIP.

### Seleção por clique

Em Recorte de fundo e máscara, baixe a IA de seleção MobileSAM (44,71 MB
além do motor ONNX compartilhado). Escolha IA · Manter ponto e clique no
assunto. Adicione pontos de inclusão e exclusão para orientar o modelo.
Os pontos são indicações. Confira a seleção na prévia da máscara e use
Apagar ou Restaurar para corrigir contornos. Desfazer remove a última ação.

A máscara é estimada com até 1024 px no lado maior e pertence apenas à foto
editada. Faça o enquadramento antes de marcar pontos. Se mudar a geometria,
revise a máscara, pois as coordenadas são relativas. Remover o pacote preserva
as máscaras já geradas na sessão. Limpar traços descarta a seleção atual.
