# Plano de Expansão Pixlim — Novos Formatos + 500 Novas Features

> Princípio inegociável: **100% local, zero servidor, zero custo por uso**. Codecs pesados (WASM) e modelos de IA (WebGPU/ONNX) devem ser carregados sob demanda (*lazy-loading*) e cacheados no Service Worker apenas quando o usuário ativar a funcionalidade.

---

## Parte 1 — Novos Formatos para Baixar e Converter

### 1.1 Formatos Raster (Imagem)
| Formato | Entrada | Saída | Tecnologia Local | Caso de Uso |
| --- | :---: | :---: | --- | --- |
| **WebP (Lossy / Lossless)** | Sim | Sim | Canvas nativo | Padrão web geral |
| **AVIF** | Sim | Sim | Canvas nativo + fallback WASM | Máxima compressão moderna |
| **JPEG XL (`.jxl`)** | Sim | Sim | `libjxl` WASM | Compressão superior ao AVIF + lossless de JPEG |
| **MozJPEG (`.jpg`)** | Sim | Sim | MozJPEG WASM | JPEG ~10–15% menor que Canvas padrão + Progressive |
| **PNG-8 Quantizado** | Sim | Sim | `image-q` / NeuQuant JS | Reduz PNG em 60–80% mantendo transparência |
| **APNG (PNG Animado)** | Sim | Sim | `UPNG.js` | Animações sem perda com alpha |
| **GIF Animado** | Sim | Sim | `gifenc` / `omggif` | Memes, previews leves, compatibilidade universal |
| **ICO Multi-resolução** | Sim | Sim | Encoder binário JS puro | Favicons (`16, 32, 48, 64, 128, 256px` em 1 arquivo) |
| **CUR (Cursor Windows)** | Sim | Sim | Encoder binário JS puro | Cursores customizados com hotspot X/Y |
| **TIFF (`.tif`)** | Sim | Sim | `UTIF.js` | Impressão, gráfica, arquivamento |
| **BMP (`.bmp`)** | Sim | Sim | Encoder binário JS puro | Sistemas legados / embarcados |
| **TGA (Targa)** | Sim | Sim | Encoder binário JS puro | Pipelines 3D e engines de jogos |
| **QOI (Quite OK Image)** | Sim | Sim | Encoder JS (~150 linhas) | Compressão lossless ultrarrápida |
| **HEIC / HEIF** | Sim | Sim | `libheif` WASM | Fotos de iPhone/iOS |
| **DDS (DXT1/DXT5)** | Sim | Sim | WASM / WebGL | Texturas para Unity, Unreal, Godot |
| **PPM / PGM / PBM** | Sim | Sim | Encoder texto/binário JS | Ferramentas acadêmicas e visão computacional |

### 1.2 Formatos Vetoriais, Documentos & Código
| Formato | Saída | Tecnologia Local | Caso de Uso |
| --- | :---: | --- | --- |
| **SVG (Vetorizado)** | Sim | `imagetracerjs` / `vtracer` WASM | Transformar logos/ícones raster em vetor |
| **PDF (1 página ou álbum)** | Sim | Gerador PDF JS puro / `pdf-lib` | Enviar várias fotos em 1 PDF leve |
| **Base64 / Data URI (`.txt`)** | Sim | `FileReader` / `btoa` | Embutir direto em CSS/HTML/JSON |
| **HTML `<picture>` + `srcset`** | Sim | Template generator | Snippet pronto com AVIF + WebP + JPEG |
| **Favicon Pack (`.zip`)** | Sim | `createZipBlob` + `ICO` | `favicon.ico`, `apple-touch-icon`, `manifest.json` |
| **Spritesheet (`.png` + `.json`/`.css`)** | Sim | Canvas packing | Jogos 2D e ícones web |
| **TAR / TAR.GZ** | Sim | `CompressionStream('gzip')` | Alternativa ao ZIP para Linux/macOS |

---

## Parte 2 — Catálogo das 500 Novas Features (20 Módulos × 25)

### Módulo 1 — Formatos & Codecs Avançados (001–025)
1. Suporte a exportação JPEG XL (`.jxl`) via WASM.
2. Suporte a decodificação `.jxl` para visualização e conversão.
3. Encoder MozJPEG WASM com opção de JPEG Progressivo.
4. Controle de subamostragem de croma (`4:4:4`, `4:2:2`, `4:2:0`) no JPEG.
5. Quantização PNG-8 (paleta de 2 a 256 cores) estilo TinyPNG local.
6. Dithering Floyd-Steinberg configurável para PNG-8 e GIF.
7. Exportação para `.ico` multi-camada (16x16 até 256x256).
8. Exportação para `.cur` com definição de ponto *hotspot* X/Y.
9. Exportação para `.tiff` sem compressão ou com LZW/Deflate.
10. Exportação para `.tga` (24-bit e 32-bit com alpha).
11. Exportação para `.qoi` (Quite OK Image).
12. Exportação para `.bmp` (24-bit e 32-bit).
13. Decodificação de `.heic`/`.heif` (fotos do iPhone) 100% no navegador.
14. Decodificação de `.psd` (Photoshop) achatando camadas visíveis.
15. Decodificação de `.svg` com escolha de DPI/escala de rasterização.
16. Vetorização de bitmap para `.svg` (tracing colorido ou P&B).
17. Exportação de imagem única ou lote para `.pdf` com margens configuráveis.
18. Exportação de GIF animado preservando todos os frames.
19. Conversão de GIF animado para WebP animado.
20. Conversão de vídeo curto (`.mp4`/`.webm`) para GIF ou WebP animado.
21. Exportação para APNG (PNG animado).
22. Extração de todos os frames de um GIF/APNG/WebP animado em ZIP.
23. Exportação para textura `.dds` (DXT1/DXT5) para jogos.
24. Exportação para `.ppm`/`.pgm`/`.pbm`.
25. Conversão direta para Data URI / Base64 com cópia com 1 clique.

### Módulo 2 — Motor de Compressão Inteligente (026–050)
26. Modo "Auto Inteligente": escolhe WebP/AVIF/JPEG/PNG conforme conteúdo.
27. Detector de transparência real (verifica se canal alpha tem pixels < 255).
28. Conversão automática de PNG sem transparência real para WebP/JPEG.
29. Compressão perceptual guiada por SSIM mínimo (ex: manter SSIM >= 0.96).
30. Compressão perceptual guiada por PSNR mínimo.
31. Modo "Sem perda" (Lossless) para WebP e AVIF.
32. Controle de esforço de compressão (*effort / speed* 0–9) no AVIF/WebP.
33. Pré-suavização (*smoothing*) leve antes do JPEG para reduzir artefatos de bloco.
34. Remoção de canal alpha invisível (pixels transparentes com RGB lixo) para comprimir melhor PNG/WebP.
35. Otimização de PNG via remoção de chunks não essenciais (`tEXt`, `iTXt`, `pHYs`).
36. Estimativa de tempo de compressão antes de iniciar lotes grandes.
37. Cache de resultados recentes na sessão para alternar parâmetros sem re-decodificar.
38. Tolerância configurável no modo Tamanho Alvo (ex: aceitar até 5% abaixo).
39. Prioridade configurável no Tamanho Alvo: "Priorizar Qualidade" vs "Priorizar Dimensão".
40. Trava de "Nunca gerar arquivo maior que o original" com fallback automático.
41. Compressão seletiva por região (ROI — mais qualidade no centro/rosto, menos nas bordas).
42. Preservação opcional de perfil de cor ICC sRGB.
43. Conversão automática de Display P3 / AdobeRGB para sRGB (evita cores lavadas na web).
44. Simulador de economia de banda mensal (ex: "Para 10.000 views, economiza 27 GB").
45. Modo "Ultra-leve" (< 50 KB) para thumbnails e placeholders.
46. Geração de LQIP (Low Quality Image Placeholder) em 20px + Base64.
47. Geração de BlurHash string para carregamento progressivo em apps.
48. Geração de ThumbHash string (suporta transparência e aspect ratio).
49. Otimização de SVGs via minificação de paths, remoção de IDs e precisão decimal.
50. Modo "Re-encode zero-waste" que detecta se a imagem já está no mínimo ótimo.

### Módulo 3 — Redimensionamento, Proporções & Enquadramento (051–075)
51. Redimensionamento exato (Largura × Altura) com 3 modos: *Contain*, *Cover*, *Stretch*.
52. Modo *Pad / Letterbox*: preenche sobras com cor sólida ou fundo desfocado.
53. Redimensionamento pelo maior lado (*Long Edge*, ex: 2048px).
54. Redimensionamento pelo menor lado (*Short Edge*).
55. Redimensionamento por megapixels alvo (ex: reduzir câmera de 48 MP para 12 MP).
56. Escala por porcentagem livre (1% a 100%, ou upscale opcional até 400%).
57. Escolha de algoritmo de interpolação: Bilinear, Bicúbico, Lanczos3, Nearest-Neighbor (Pixel Art).
58. Modo Pixel Art (desativa `imageSmoothingEnabled` para manter bordas nítidas).
59. Trava de proporção (*Lock Aspect Ratio*) com toggle rápido.
60. Calculadora automática de DPI para impressão (150 DPI, 300 DPI, 600 DPI em cm/mm/pol).
61. Conversão de unidades na UI: `px`, `%`, `cm`, `mm`, `polegadas`.
62. Redimensionamento condicional ("Só redimensionar se maior que X px").
63. Gerador de múltiplos tamanhos de uma vez (*Responsive Set*: 320w, 640w, 1024w, 1920w).
64. Gerador de assets `@1x`, `@2x`, `@3x` para iOS/Android.
65. Enquadramento automático para proporções padrão (`1:1`, `4:5`, `16:9`, `9:16`, `3:2`, `21:9`).
66. Espaçamento interno (*Padding / Margin*) em pixels ou %.
67. Borda arredondada (*Border Radius*) com fundo transparente ou colorido.
68. Moldura estilo Polaroid / Galeria com legenda opcional.
69. Sombra projetada (*Drop Shadow*) configurável para prints e mockups.
70. Fundo gradiente (linear ou radial) atrás de imagens transparentes.
71. Fundo com padrão xadrez/grade ou imagem de textura local.
72. Ajuste automático para potência de 2 (`256`, `512`, `1024`, `2048`) para texturas 3D.
73. Divisão de imagem longa em fatias (*Image Splitter* para carrossel Instagram ou PDF).
74. Grade de corte NxM (ex: dividir foto em 3x3 para feed).
75. Costura de múltiplas imagens (*Image Stitcher* horizontal ou vertical).

### Módulo 4 — Recorte (Crop), Rotação & Geometria (076–100)
76. Crop interativo livre diretamente no canvas.
77. Crop travado por aspect ratio (`1:1`, `4:3`, `16:9`, `9:16`, `4:5`, `A4`).
78. Guias visuais no crop: Regra dos Terços, Proporção Áurea, Grade 4x4, Centro.
79. Crop circular / oval com transparência externa.
80. Crop por coordenadas exatas (`X, Y, W, H`) via teclado.
81. Auto-crop de bordas sólidas ou transparentes (*Trim Whitespace / Trim Alpha*).
82. Rotação rápida em incrementos de `90°` (horário e anti-horário).
83. Rotação livre de precisão (`-45°` a `+45°`) com endireitamento de horizonte.
84. Auto-preenchimento ou auto-crop após rotação livre para não deixar cantos pretos.
85. Espelhamento horizontal (*Flip H*) e vertical (*Flip V*).
86. Correção de perspectiva 4 pontos (útil para fotos de documentos/quadros).
87. Correção de distorção de lente (barril / almofada).
88. Correção de inclinação (*Skew* X/Y).
89. Centralização automática de objeto baseado em bounding-box não transparente.
90. Histórico de Undo/Redo ilimitado para cortes e transformações geométricas.
91. Visualização de dimensões finais do crop em tempo real.
92. Snap magnético do crop nas bordas da imagem.
93. Inverter seleção do crop (preencher interior / manter exterior).
94. Crop em lote usando coordenadas relativas (%) para todas as imagens.
95. Salvar e reutilizar presets de crop personalizados.
96. Modo "Foto 3x4 / Passaporte" com guia de cabeça e ombros.
97. Recorte em formato de máscara personalizada (estrela, hexágono, squircle).
98. Conversão de panorama 360° equiretangular para cubemap (6 faces).
99. Remoção de barras pretas (*letterbox*) de screenshots de filmes/jogos.
100. Alinhamento automático de documento fotografado em ângulo.

### Módulo 5 — Ajustes de Cor, Luz & Tone Mapping (101–125)
101. Slider de Brilho (-100 a +100).
102. Slider de Contraste (-100 a +100).
103. Slider de Saturação (-100 a +100).
104. Slider de Vibrance (saturação inteligente que protege tons de pele).
105. Temperatura de cor (Quente / Frio em Kelvin).
106. Matiz / Tonalidade (*Hue* e *Tint* Verde/Magenta).
107. Exposição (*Exposure* em EV).
108. Realces (*Highlights*) e Sombras (*Shadows*) independentes.
109. Pontos de Branco e Preto (*Whites* / *Blacks*).
110. Ajuste de Gama (*Gamma*).
111. Curvas RGB interativas (Master, Red, Green, Blue).
112. Níveis (*Levels*: entrada/saída com histograma ao vivo).
113. Balanço de branco automático (*Auto White Balance*).
114. Conta-gotas para definir ponto neutro de cinza/branco.
115. Auto-contraste / Auto-níveis com 1 clique.
116. Equalização de histograma (CLAHE local para fotos escuras).
117. Misturador de canais (*Channel Mixer* R/G/B).
118. HSL seletivo por faixa de cor (Vermelho, Laranja, Amarelo, Verde, Ciano, Azul, Roxo, Magenta).
119. Conversão para Escala de Cinza ponderada por luminância (Rec.709).
120. Suporte a importação de LUTs `.cube` (3D LUT) para color grading local.
121. Negativo / Inversão de cores.
122. Posterização (redução de níveis tonais).
123. Limiar (*Threshold*) preto e branco puro para documentos/assinaturas.
124. Duotone (mapear sombras e luzes para 2 cores da marca).
125. Correção de desbotamento (*Dehaze* simples via contraste local).

### Módulo 6 — Filtros, Efeitos & Estilização (126–150)
126. Desfoque Gaussiano (*Gaussian Blur*) com raio configurável.
127. Desfoque de Movimento (*Motion Blur*) direcional.
128. Desfoque Radial / Tilt-Shift (efeito miniatura).
129. Pixelização / Mosaico para censurar placas, rostos ou dados sensíveis.
130. Pincel de censura (Blur ou Pixelate) arrastando o mouse sobre áreas específicas.
131. Vinheta (*Vignette*) configurável (intensidade, raio e suavidade).
132. Grão de filme analógico (*Film Grain*) com tamanho e intensidade.
133. Aberração cromática estilizada.
134. Presets de estilo fotográfico (Cinematográfico, Vintage, Kodak Portra, Noir, Pastel, Cyberpunk).
135. Sépia configurável.
136. Efeito Halftone / Retícula de jornal.
137. Efeito Dither artístico (Atkinson, Bayer 4x4, Sierra).
138. Detecção de bordas (Sobel / Sketch / Desenho a lápis).
139. Relevo (*Emboss*).
140. Brilho suave (*Glow / Bloom*) nas altas luzes.
141. Efeito CRT / Scanlines retrô.
142. Efeito Glitch controlado (deslocamento de canais RGB).
143. Moldura de janela de navegador / macOS para screenshots de código/UI.
144. Reflexo de piso (*Floor Reflection*) para fotos de produto.
145. Efeito *Glassmorphism* em áreas selecionadas.
146. Filtro de daltonismo (simulação Protanopia, Deuteranopia, Tritanopia para checar acessibilidade).
147. Mapa de calor de contraste / atenção visual.
148. Sobreposição de textura de papel/ruído sutil.
149. Salvar receita de filtros + ajustes como Preset customizado.
150. Aplicar preset de filtro em lote nas 20 imagens.

### Módulo 7 — Nitidez, Redução de Ruído & Restauração (151–175)
151. *Unsharp Mask* (Quantidade, Raio, Limiar) para recuperar nitidez pós-resize.
152. Nitidez adaptativa leve automática após redução de dimensão.
153. Filtro *High Pass* para realce de microcontraste / clareza (*Clarity*).
154. Redução de ruído de luminância (Bilateral Filter em WebGL/Canvas).
155. Redução de ruído cromático (remove manchas coloridas em fotos noturnas).
156. Filtro Mediana para remover ruído "sal e pimenta" / poeira de scanner.
157. Remoção de moiré leve em fotos de telas.
158. Remoção de artefatos de bloqueio JPEG (*Deblocking*).
159. Restauração de documento escaneado (fundo branco limpo + texto nítido).
160. Remoção de olhos vermelhos por clique na pupila.
161. Pincel de correção simples (*Spot Healing* por média de vizinhos) para poeira/manchas.
162. Realce de texto em prints/slides antes de comprimir.
163. Suavização de pele preservando bordas (*Frequency Separation* simplificada).
164. Correção de *banding* em gradientes (adiciona micro-dither imperceptível).
165. Anti-aliasing pós-recorte em bordas serrilhadas.
166. Remoção de halo branco/preto ao redor de recortes PNG (*Decontaminate Edges / Defringe*).
167. Preenchimento de furos pequenos de transparência (*Inpaint* simples).
168. Nitidez apenas em bordas (máscara de borda Sobel) sem amplificar ruído do céu.
169. Restauração de contraste em fotos subexpostas.
170. Redução de reflexo/brilho excessivo (*Highlight Recovery* suave).
171. Melhoria automática de legibilidade para QR Codes e códigos de barras.
172. Upscale nítido para ilustrações (xBRZ / HQx) em WASM.
173. Reconstrução de bordas em screenshots com texto pequeno.
174. Preview em tela dividida específico para nitidez (100% e 200%).
175. Perfil "Pós-compressão segura" que aplica micro-nitidez antes do WebP/AVIF.

### Módulo 8 — Transparência, Recorte de Fundo & Máscaras (176–200)
176. Chroma Key (remover cor sólida ou faixa de cor com tolerância + *feather*).
177. Varinha mágica (*Magic Wand*) por clique para tornar fundo transparente.
178. Pincel de apagar / restaurar transparência manualmente.
179. Borracha de fundo inteligente por contraste de borda.
180. Converter fundo branco de produto/logo em transparente com suavização de borda.
181. Substituir transparência por cor sólida, gradiente ou outra imagem.
182. Inverter canal alpha (transparente vira opaco e vice-versa).
183. Expansão ou contração de máscara (*Erode / Dilate* em pixels).
184. Suavização de borda da máscara (*Feather* 0–20px).
185. Exportar apenas a máscara alpha como imagem P&B.
186. Importar uma imagem P&B externa como máscara alpha.
187. Visualizador de canal alpha isolado (checar resíduos semi-transparentes).
188. Remoção automática de fundo branco em assinaturas digitalizadas.
189. Centralizar objeto recortado com margem uniforme (ideal para e-commerce).
190. Adicionar contorno (*Stroke / Outline*) colorido ao redor de stickers/recortes PNG.
191. Gerador automático de pacote de Stickers (512x512 WebP para WhatsApp/Telegram).
192. Limpar pixels 100% transparentes para evitar vazamento de cor na interpolação.
193. Multiplicar / Desmultiplicar alpha (*Premultiplied Alpha* toggle).
194. Modo "Fundo de verificação" alternável: xadrez escuro, xadrez claro, branco, preto, verde chroma.
195. Mesclar duas imagens usando modos de mistura (*Multiply, Screen, Overlay, Soft Light*).
196. Recorte rápido por polígono / laço livre.
197. Preenchimento de fundo com desfoque da própria imagem (efeito Stories/Reels).
198. Gerador de sombra realista no chão para produtos recortados.
199. Detecção de fundo uniforme para sugerir remoção com 1 clique.
200. Batch: aplicar mesma cor de fundo ou remoção de branco em todas as imagens do lote.

### Módulo 9 — Marca d'Água, Texto & Assinaturas (201–225)
201. Marca d'água de texto com fonte, tamanho, cor e opacidade.
202. Marca d'água de imagem/logo (PNG/SVG local) com escala proporcional.
203. Posicionamento em grade 9 pontos (cantos, centros, meio) + offset em px.
204. Modo Mosaico (*Tiled Watermark*) diagonal repetido na imagem inteira.
205. Rotação livre da marca d'água.
206. Modos de mesclagem na marca d'água (Normal, Overlay, Soft Light, Difference).
207. Marca d'água adaptativa (muda cor para claro/escuro conforme luminância do fundo).
208. Sombra ou contorno no texto da marca d'água para garantir leitura.
209. Inserção de múltiplos textos / legendas em camadas simples.
210. Carregamento de fontes locais do sistema ou `.woff2`/`.ttf` do usuário.
211. Inserção automática de data/hora do EXIF como carimbo na foto.
212. Inserção automática de nome do arquivo ou numeração sequencial na imagem.
213. Tarja de proteção / aviso ("AMOSTRA", "CONFIDENCIAL") com 1 clique.
214. QR Code gerado localmente e aplicado como marca d'água no canto.
215. Anotações simples para prints: setas, retângulos, círculos e destaque (*highlighter*).
216. Numeração de passos (1, 2, 3...) clicando na imagem para tutoriais.
217. Barra de rodapé/cabeçalho com branding (logo + URL do site).
218. Salvar templates de marca d'água no `localStorage`.
219. Aplicar marca d'água em lote mantendo tamanho proporcional à largura de cada foto.
220. Marca d'água invisível por esteganografia LSB simples (assinatura de autoria).
221. Leitor de marca d'água esteganográfica local.
222. Modo "Proteção contra IA" (perturbação visual sutil opcional).
223. Preview em tempo real da marca d'água antes de exportar.
224. Trava de posição segura (*Safe Area*) para não cortar no Instagram/TikTok.
225. Exportar com e sem marca d'água em 2 arquivos simultâneos.

### Módulo 10 — Metadados EXIF, IPTC, XMP & Privacidade (226–250)
226. Inspetor completo de metadados EXIF (câmera, lente, ISO, abertura, obturador, distância focal).
227. Visualizador de coordenadas GPS (latitude/longitude) extraídas da foto antes de apagar.
228. Alerta visual de privacidade quando uma foto contém GPS ou número de série da câmera.
229. Remoção granular: apagar só GPS, manter câmera/data, ou apagar tudo.
230. Preservação opcional de Copyright (`Artist`, `Copyright`) ao exportar JPEG/WebP.
231. Editor de metadados básicos (Autor, Direitos Autorais, Descrição, Palavras-chave).
232. Remoção de miniatura (*EXIF Thumbnail*) embutida que às vezes revela a foto antes do crop!
233. Exportação dos metadados da foto em `.json` ou `.csv`.
234. Verificação de integridade SHA-256 do arquivo original e do arquivo final.
235. Remoção de metadados XMP e IPTC (Photoshop/Lightroom).
236. Limpeza de blocos de histórico de edição em PNG/PSD.
237. Correção manual de data/hora EXIF em lote (+X horas de fuso horário).
238. Renomeação em lote usando tokens EXIF (`{data}-{camera}-{seq}.webp`).
239. Modo "Paranoia / Jornalismo": remove EXIF, normaliza timestamp do ZIP, adiciona micro-ruído contra fingerprint de sensor.
240. Relatório visual "Antes vs Depois" mostrando exatamente quais tags foram removidas.
241. Leitura de perfil de cor ICC embutido e exibição do espaço de cor.
242. Leitura de *Depth Map* / foto retrato (quando presente em metadados XMP).
243. Detecção de imagem gerada por IA via tags C2PA / IPTC / PNG `parameters` (Stable Diffusion/ComfyUI).
244. Visualizador de prompt de IA embutido em PNGs gerados por Stable Diffusion/Midjourney/ComfyUI.
245. Limpeza específica de prompts de IA embutidos antes de publicar.
246. Cópia de resumo EXIF formatado para legenda de fotografia.
247. Filtro no lote: destacar apenas imagens que possuem GPS.
248. Verificação de orientação EXIF com preview dos 8 estados possíveis.
249. Suporte a escrita de EXIF mínimo em JPEG sem re-comprimir quando o usuário só quer editar tags.
250. Botão "Limpar tudo da memória" com destruição explícita de blobs e object URLs.

### Módulo 11 — Análise Visual, Métricas & Inspeção (251–275)
251. Histograma RGB e de Luminância em tempo real (original vs comprimida).
252. Cálculo de SSIM (Structural Similarity Index) real no Worker.
253. Cálculo de PSNR (Peak Signal-to-Noise Ratio) em dB.
254. Mapa de calor de diferença pixel-a-pixel (*Diff Heatmap*) entre original e comprimida.
255. Modo *Difference Blend* (amplificado 5x/10x) para enxergar artefatos invisíveis.
256. Extrator de paleta de cores dominantes (5 a 10 cores em HEX/RGB/HSL).
257. Cópia da paleta extraída em CSS Variables ou JSON.
258. Conta-gotas (*Eyedropper*) com lupa 8x mostrando RGB, HEX e HSL do pixel sob o mouse.
259. Medidor de contraste WCAG (AA/AAA) entre duas cores clicadas na imagem.
260. Detector de *clipping* (piscar áreas 100% estouradas em branco ou esmagadas em preto).
261. Contagem de cores únicas na imagem (útil para decidir PNG-8 vs WebP).
262. Cálculo de entropia / complexidade da imagem para estimar compressibilidade.
263. Detector de texto/print vs foto contínua (ajuda na recomendação de formato).
264. Régua e medidor de distância/ângulo em pixels entre dois pontos.
265. Inspeção de canais isolados (ver apenas R, G, B ou Alpha).
266. Zoom preciso: 25%, 50%, 100%, 200%, 400%, 800% com grade de pixels no zoom alto.
267. Comparação de tamanho lado a lado em tabela: JPEG vs WebP vs AVIF para a mesma imagem.
268. Benchmark instantâneo ("Testar 3 formatos agora") mostrando qual ficou menor com qualidade equivalente.
269. Alerta de *upscale* detectado (avisa se uma imagem já parece ser baixa resolução esticada).
270. Alerta de dupla compressão JPEG (detecta se o arquivo já veio muito degradado).
271. Estimativa de tempo de carregamento em 3G, 4G e Fibra para o arquivo final.
272. Pontuação de "Saúde Web" (0–100) baseada em peso, dimensões e formato moderno.
273. Gráfico de distribuição de economia no lote.
274. Visualização de grade de blocos 8x8/16x16 para inspecionar compressão.
275. Exportar relatório de auditoria de imagens em Markdown/CSV.

### Módulo 12 — Comparação Avançada & Visualização (276–300)
276. Comparador modo Cortina Vertical (atual, aprimorado).
277. Comparador modo Cortina Horizontal.
278. Comparador Lado a Lado (*Side-by-Side*) com pan e zoom sincronizados.
279. Comparador Multi-Way (Original vs WebP vs AVIF vs JPEG ao mesmo tempo em 4 quadrantes).
280. Comparador tipo "Piscar / Segurar espaço" (*Hold Spacebar to see Original*).
281. Lupa flutuante (*Loupe*) que segue o cursor comparando antes/depois em 200%.
282. Modo Tela Cheia (*Fullscreen*) no comparador.
283. Pan (arrastar imagem com Space+Click) quando em zoom > 100%.
284. Scroll do mouse para zoom suave centralizado no cursor.
285. Mini-mapa (*Navigator*) no canto quando ampliado.
286. Simulador de contexto: ver a imagem dentro de um card de e-commerce, post de blog ou feed mobile.
287. Simulador de modo claro vs modo escuro atrás de imagens transparentes.
288. Indicador visual de área visível (*Above the fold*) para banners hero.
289. Grade de alinhamento e guias arrastáveis.
290. Alternar exibição de badges e UI do comparador (modo "Preview Limpo").
291. Comparar duas imagens diferentes enviadas pelo usuário (A vs B).
292. Slideshow rápido para revisar imagens de um lote com setas `←` / `→`.
293. Marcação de "Aprovada / Rejeitada / Favorita" durante revisão do lote.
294. Zoom automático para região de maior erro (onde o Diff Heatmap encontrou mais perda).
295. Preview de ícone em múltiplos tamanhos reais (`16px, 32px, 64px, 128px`) lado a lado.
296. Preview de imagem circular (avatar) em vários tamanhos.
297. Preview de Open Graph (como aparece no WhatsApp, X/Twitter, LinkedIn, Discord).
298. Simulador de tela Retina vs tela padrão.
299. Rotação temporária apenas da visualização sem alterar o arquivo.
300. Reset rápido da visualização com duplo clique.

### Módulo 13 — Processamento em Lote (Batch) & Automação (301–325)
301. Aumentar limite de lote com fila virtualizada (100+ imagens sem estourar RAM, decodificando sob demanda).
302. Pool de Web Workers dinâmico baseado em `navigator.hardwareConcurrency`.
303. Upload de pasta inteira (`webkitdirectory`) preservando estrutura de subpastas no ZIP.
304. Padrões de renomeação em lote: prefixo, sufixo, substituir texto, lowercase, slugify (sem acentos/espaços).
305. Numeração sequencial configurável (`produto-001.webp`, `produto-002.webp`).
306. Pausar, retomar e cancelar processamento em lote no meio.
307. Reprocessar apenas itens com erro ou acima do tamanho alvo.
308. Configurações individuais por imagem dentro do lote (override de modo/formato).
309. Ordenar lote por nome, tamanho original, economia %, dimensões ou status.
310. Filtrar lote por formato, status ou tamanho.
311. Seleção múltipla com `Shift+Click` e `Ctrl+A` para ações em massa.
312. Remover imagens selecionadas do lote ou arrastar novas para adicionar ao lote atual.
313. Exportar múltiplos formatos de saída no mesmo lote (ex: gerar WebP + JPEG fallback no ZIP).
314. Limite de tamanho TOTAL do ZIP (ex: "comprimir todas para caberem em 10 MB no anexo de e-mail").
315. Dividir ZIP automaticamente em partes (ex: `parte-1.zip`, `parte-2.zip` de até 25 MB cada para Gmail).
316. Exportação direta para pasta local usando **File System Access API** (`showDirectoryPicker`) sem precisar de ZIP!
317. Modo "Watch Folder" local no navegador (re-escaneia pasta selecionada via File System Access API).
318. Pipelines encadeados (*Workflows*): ex: `Auto-orient -> Crop 1:1 -> Resize 1080px -> Nitidez -> WebP 300KB`.
319. Salvar e importar/exportar Workflows em arquivo `.json`.
320. Modo "Dry Run" (simular tamanho final estimado do lote antes de salvar).
321. Deduplicação automática de imagens idênticas no lote (via hash SHA-256 ou perceptual pHash).
322. Agrupamento de imagens visualmente similares no lote.
323. Resumo final do lote exportável em CSV/JSON (nome antigo, novo, economia).
324. Notificação sonora ou Web Notification ao terminar lote grande em segundo plano.
325. Prioridade de fila (mover imagem específica para o topo da fila).

### Módulo 14 — Presets por Plataforma (326–350)
326. WhatsApp (Foto padrão ~200 KB, 1600px).
327. WhatsApp Sticker (512x512, WebP transparente < 100 KB).
328. Instagram Feed Quadrado (1080x1080) e Retrato (1080x1350).
329. Instagram Stories / Reels Cover (1080x1920).
330. YouTube Thumbnail (1280x720, < 2 MB, JPEG/WebP nítido).
331. X / Twitter Post (1200x675) e Header (1500x500).
332. LinkedIn Post (1200x627) e Banner (1584x396).
333. Open Graph / SEO Meta Image (`1200x630`, < 300 KB).
334. Shopify / WooCommerce Produto (`2048x2048`, < 400 KB, WebP).
335. Mercado Livre / Amazon (fundo branco puro `#FFFFFF`, mínimo `1200x1200`).
336. iFood / Rappi Cardápio (proporção 4:3 ou 1:1 leve).
337. Google Meu Negócio (720x720, < 500 KB).
338. Discord Emoji (128x128, < 256 KB) e Sticker (320x320, < 512 KB).
339. Twitch Emotes Pack (gera `28x28`, `56x56`, `112x112` em ZIP).
340. Slack Emoji (128x128, < 128 KB).
341. Substack / Medium / Ghost Cover (`1456x1048`, < 300 KB).
342. Favicon Completo Web (16, 32, 48, 180 Apple, 192/512 PWA).
343. App Store / Google Play Screenshots (resoluções oficiais).
344. Envio por E-mail / Newsletter (600px de largura, JPEG progressivo < 150 KB).
345. Documentos / Editais / Gov.br (PDF ou JPEG < 500 KB legível).
346. Impressão 10x15cm (300 DPI -> 1200x1800px).
347. Impressão A4 (300 DPI -> 2480x3508px).
348. Papel de parede Desktop 4K (3840x2160) e Ultrawide (3440x1440).
349. Papel de parede Mobile (1170x2532 / 1440x3200).
350. Criador de Presets do Usuário (salvar qualquer combinação de regras com nome e ícone).

### Módulo 15 — Ferramentas para Desenvolvedores & Web Performance (351–375)
351. Gerador automático de tag HTML `<picture>` com `<source type="image/avif">`, `webp` e fallback `<img>`.
352. Gerador de atributos `srcset` e `sizes` com múltiplos breakpoints (`400w`, `800w`, `1200w`, `1600w`).
353. Cópia de código React/Next.js `<Image>` ou Astro `<Picture>` com `width` e `height` reais (evita CLS).
354. Gerador de CSS `image-set()` para backgrounds responsivos.
355. Spritesheet Packer (algoritmo MaxRects) gerando PNG único + CSS classes ou JSON Phaser/PixiJS.
356. Fatiador de Spritesheet (importar sprite grid e baixar frames individuais em ZIP).
357. Otimizador de imagens dentro de um arquivo `.html`, `.md` ou `.css` (lê Data URIs e recomprime).
358. Conversor de imagem para ASCII Art / Braille Unicode.
359. Conversor de imagem para array de pixels JSON / C header (`uint8_t[]`) para Arduino/ESP32/OLED.
360. Gerador de `manifest.json` + HTML `<link rel="icon">` pronto para copiar junto com o Favicon Pack.
361. Validador de orçamento de performance (*Performance Budget*): define limite (ex: 150 KB/página) e sinaliza imagens que estouram.
362. Simulador de Core Web Vitals (impacto estimado no LCP).
363. Gerador de placeholders SVG minimalistas (formas geométricas ou gradiente dominante).
364. Extrator de cores CSS (`--color-primary`, `--color-bg`, etc.) a partir de uma referência visual.
365. Inspecionar e converter arquivos `.svg` para React TSX / Vue component.
366. Modo "Paste URL" (quando CORS permitir) ou arrastar imagem direto de outra aba do navegador.
367. Gerador de Open Graph + Twitter Card meta tags completas.
368. Codificador/Decodificador Base64 standalone com preview.
369. Comparador de peso Gzip/Brotli para SVGs e Base64.
370. Exportar configurações do projeto em `.pixlimrc.json` para compartilhar com o time.
371. Modo headless via URL Query Params (ex: `?preset=ecommerce&format=webp`) para links diretos de equipe.
372. API `postMessage` para embedar o Pixlim em `<iframe>` de CMS/admin interno.
373. Web Component `<pixlim-compressor>` reutilizável.
374. Bookmarklet para capturar/comprimir imagens de qualquer página.
375. Gerador de mapa de imagem HTML (`<map><area>`).

### Módulo 16 — IA / Visão Computacional 100% Local (WebGPU / ONNX / Transformers.js) (376–400)
> Todos executados localmente no navegador via WebGPU / WASM após download opcional do modelo (cacheado no navegador).
376. Remoção de fundo por IA (modelo RMBG / U2Net / MODNet local).
377. Super-resolução / Upscale 2x e 4x por IA (Real-ESRGAN / SwinIR ONNX leve).
378. Detecção automática de rostos para *Smart Crop* (nunca cortar a cabeça no crop 1:1).
379. Desfoque ou pixelização automática de todos os rostos detectados (privacidade em massa).
380. Desfoque automático de placas de carro detectadas.
381. Detecção de objeto principal (*Saliency Detection*) para centralizar produto automaticamente.
382. Classificador automático de cena ("Foto", "Print/UI", "Documento", "Logo/Ilustração") para escolher formato ideal.
383. OCR local (Tesseract.js / ONNX) para extrair texto de prints e documentos.
384. Geração automática de texto alternativo (`alt="..."`) acessível offline (modelo de captioning leve).
385. Sugestão automática de nome de arquivo SEO-friendly baseado no conteúdo da imagem.
386. Colorização automática de fotos em preto e branco.
387. Remoção de ruído por IA para fotos noturnas extremas.
388. Restauração facial leve em fotos antigas ou tremidas.
389. Remoção de objetos simples por pincel (*Inpainting* LaMa ONNX local).
390. Desfoque de fundo estilo Modo Retrato (*Bokeh* sintético usando mapa de profundidade Depth Anything).
391. Mapa de profundidade (*Depth Map*) exportável em PNG 16-bit/8-bit.
392. Segmentação semântica por clique (*SAM* leve / MobileSAM local).
393. Detecção automática de orientação correta (mesmo quando não há tag EXIF!) para fotos viradas.
394. Detecção de desfoque/tremido (*Blur Score*) para sinalizar fotos ruins no lote.
395. Detecção de código QR / Código de barras na imagem com decodificação instantânea.
396. Tradução ou cópia de texto extraído via OCR direto do preview.
397. Busca semântica no histórico local / lote ("achar foto com cachorro").
398. Auto-tagueamento IPTC usando rótulos locais.
399. Estimativa de qualidade estética / nitidez para escolher a melhor foto de uma sequência.
400. Gerenciador de modelos locais (ver tamanho em cache, baixar ou apagar modelos de IA quando quiser).

### Módulo 17 — UX, Produtividade & Atalhos (401–425)
401. Paleta de comandos (`Ctrl+K` / `Cmd+K`) para buscar qualquer ferramenta ou preset.
402. Atalhos de teclado completos (`Ctrl+V` colar, `Ctrl+S` baixar, `Espaço` antes/depois, `R` rotacionar, `C` crop).
403. Copiar imagem otimizada direto para o Clipboard (`navigator.clipboard.write` PNG/WebP) sem precisar baixar arquivo.
404. Arrastar imagem otimizada direto do preview para fora do navegador (para WhatsApp Web, Figma, Notion, Desktop).
405. Histórico de edições (*Undo/Redo*) por imagem.
406. Comparação rápida de "Configuração A vs Configuração B" antes de aplicar no lote.
407. Modo "Drop & Go" (soltou a imagem -> comprime com último preset e já baixa automaticamente).
408. Barra de status com consumo de memória estimado e uso de Workers.
409. Onboarding interativo rápido (3 dicas na primeira visita, dispensável).
410. Exemplos prontos embutidos ("Testar com foto de exemplo / PNG transparente / Print") para quem quer experimentar sem subir arquivo.
411. Arrastar e reordenar imagens no lote.
412. Tela de edição em foco (*Zen Mode*) ocultando painéis secundários.
413. Painel colapsável de "Opções Avançadas" para manter a UI limpa para iniciantes.
414. Salvamento automático das últimas preferências do usuário (`localStorage`).
415. Duplicar imagem no lote para exportar em duas versões diferentes.
416. Visualização em lista detalhada além da grade de miniaturas no lote.
417. Feedback tátil/visual claro ao copiar, baixar ou concluir lote.
418. Suporte a gestos *pinch-to-zoom* e *swipe* em telas touch/mobile.
419. Share Target API (aparecer no menu "Compartilhar" do Android quando instalado como PWA).
420. File Handling API (abrir `.jpg`/`.png`/`.webp` direto do gerenciador de arquivos no PWA desktop).
421. Indicador de qualidade estimada com semáforo visual (Excelente / Bom / Agressivo).
422. Dicas contextuais não intrusivas (ex: "PNG detectado sem transparência, WebP economiza 72%").
423. Botão "Resetar todos os ajustes" com 1 clique.
424. Exportar e importar todas as configurações/presets em backup JSON.
425. Modo Kiosk / Simplificado para equipes não técnicas (só Dropzone + 3 botões grandes).

### Módulo 18 — PWA, Offline, Armazenamento & Performance (426–450)
426. Estratégia *Stale-While-Revalidate* inteligente no Service Worker com aviso de nova versão disponível.
427. Modo 100% Offline verificado com indicador de status de rede na UI.
428. Uso de `createImageBitmap` com `resizeWidth`/`resizeHeight` nativo para imagens gigantes (10.000px+) sem estourar memória.
429. Tiling de canvas para processar imagens > 16.384px (acima do limite de textura WebGL/Canvas do navegador).
430. Aceleração por **WebGL2 / WebGPU** para filtros de cor, nitidez e desfoque em tempo real (60 FPS).
431. Streaming de ZIP via **OPFS (Origin Private File System)** para montar ZIPs de 500 MB+ sem travar a RAM.
432. Limpeza agressiva de `ImageBitmap`, WebGL textures e `ObjectURL` após cada tarefa.
433. Persistência de rascunho da sessão atual em IndexedDB/OPFS (opcional, com botão de apagar) para não perder trabalho ao recarregar.
434. Lazy-loading de módulos WASM via dynamic `import()` apenas sob demanda.
435. Pré-carregamento inteligente em `requestIdleCallback`.
436. Suporte a `SharedArrayBuffer` (quando COOP/COEP ativo) para codecs WASM multi-thread (AVIF/JXL muito mais rápidos).
437. Fallback automático para single-thread quando `SharedArrayBuffer` não estiver disponível.
438. Telemetria de performance 100% local (tempo de decode, tempo de encode, MB/s) exibida ao usuário.
439. Proteção contra travamento de aba: watchdog que cancela ou reduz concorrência se memória ficar crítica.
440. Suporte a cancelamento real via `AbortController` dentro dos Workers.
441. Build opcional ultraleve (< 50 KB inicial) mantendo zero dependências no bundle principal.
442. Cache seletivo de codecs WASM no `CacheStorage` com controle de versão.
443. Modo "Economia de Bateria" (limita concorrência a 1 Worker e reduz preview ao vivo).
444. Teste automático de capacidades do navegador ao iniciar (AVIF, WebP, WebGPU, OffscreenCanvas, OPFS, File System API).
445. Painel "Diagnóstico do Navegador" mostrando o que é suportado nativamente vs via WASM.
446. Tratamento gracioso de imagens corrompidas com tentativa de recuperação parcial.
447. Suporte a arquivos grandes (> 50 MB configurável até 500 MB em desktop).
448. Compactação de histórico antigo no IndexedDB.
449. Modo portátil: gerar versão arquivo único (`pixlim-single.html`) para rodar direto via `file://` ou pendrive.
450. Testes automatizados E2E (Playwright) validando PWA offline, Workers e memória.

### Módulo 19 — Acessibilidade, Internacionalização & Temas (451–475)
451. Suporte completo a leitores de tela (ARIA live regions para progresso de lote e resultados).
452. Navegação 100% por teclado (incluindo slider do comparador, crop e ordenação de lote).
453. Modo Alto Contraste (*High Contrast*) respeitando `prefers-contrast: more`.
454. Respeito a `prefers-reduced-motion` (desativa animações e transições).
455. Tema Claro (*Light Mode*) além do Dark Mode padrão, com alternância manual ou automática (`prefers-color-scheme`).
456. Tema OLED Pure Black (`#000000`) e temas de acento customizáveis.
457. Internacionalização (i18n) inicial: Português (BR), Inglês, Espanhol, Francês, Alemão, Japonês.
458. Detecção automática de idioma do navegador com seletor persistente.
459. Formatação de números e bytes localizada (`3,0 MB` vs `3.0 MB`).
460. Suporte a layouts RTL (Árabe / Hebraico).
461. Tamanho de fonte ajustável na interface (Padrão / Grande).
462. Foco visível de alta legibilidade (`:focus-visible`) em todos os controles interativos.
463. Rótulos claros sem jargão técnico obrigatório (modo simples vs modo técnico).
464. Glossário rápido inline ("O que é WebP? O que é EXIF?").
465. Contraste AA/AAA garantido em todos os textos, badges e botões.
466. Legendas textuais para todas as cores de status (não depender só de cor verde/vermelho).
467. Suporte a controle por voz / ditado de comandos básicos (Web Speech API opcional).
468. Impressão limpa da página de relatório de auditoria (`@media print`).
469. Modo daltônico para gráficos e mapas de calor (paleta Viridis/Cividis no Diff Heatmap).
470. Confirmação acessível antes de descartar lote não baixado.
471. Mensagens de erro acionáveis em linguagem humana (explicando como resolver).
472. Suporte a zoom de navegador de até 200% sem quebra de layout.
473. Área de toque mínima de 44x44px em controles mobile.
474. Documentação de atalhos acessível via `?`.
475. Declaração clara e auditável de privacidade offline dentro do app.

### Módulo 20 — Ecossistema (CLI, Desktop, Extensão & Integrações) (476–500)
476. **CLI Node.js (`pixlim-cli`)** usando Sharp compartilhando os mesmos presets e regras de tamanho alvo.
477. Comando CLI `pixlim ./pasta --target 300kb --format webp --recursive`.
478. Modo *watch* no CLI para otimizar automaticamente toda imagem salva em uma pasta.
479. **GitHub Action oficial** para comprimir imagens automaticamente em Pull Requests.
480. **Pre-commit hook** local para evitar commits com PNGs/JPEGs gigantes.
481. **App Desktop via Tauri** (empacotando o mesmo front-end web em ~8 MB, com drag & drop nativo).
482. Integração com menu de contexto do sistema no Tauri ("Comprimir com Pixlim" no clique direito).
483. **Extensão de Navegador (Chrome/Firefox/Edge)** para clicar com o botão direito em qualquer imagem da web e "Otimizar/Converter com Pixlim".
484. Plugin para **VS Code** abrindo o Pixlim em Webview ao clicar em imagens do projeto.
485. Plugin para **WordPress / Ghost** (rodando no navegador do admin antes do upload, zero carga no servidor).
486. Widget embeddable para agências colocarem no painel de seus clientes.
487. Modo **White-label** configurável por arquivo JSON (logo, cores e marca da agência).
488. **Raycast / Alfred Extension** chamando o CLI local.
489. Script de integração com **Obsidian** (otimizar imagens coladas no vault).
490. Script de integração com **Hugo / Astro / Next.js** para gerar assets responsivos.
491. **Atalho iOS (Apple Shortcuts)** abrindo o PWA via Share Sheet.
492. Servidor local opcional via Docker (`nginx:alpine` estático, ~15 MB) para uso em intranets corporativas sem internet.
493. Suporte a **Web Share API** para enviar a imagem já comprimida direto para WhatsApp/Telegram/E-mail no celular.
494. Gerador de link de configuração compartilhável (sem enviar imagens, só os parâmetros).
495. Modo **Benchmark Público** para comparar velocidade de codecs no dispositivo do usuário.
496. Sistema de **Plugins JS locais** (hooks `beforeEncode` / `afterDecode`) para usuários avançados.
497. Exportação de métricas de sustentabilidade (estimativa de CO₂ economizado por menos tráfego de rede).
498. Galeria local de comparação de codecs com imagens padrão de teste (CC0).
499. Suporte a atualização automática silenciosa no app Tauri / CLI.
500. **Suite de Verificação Automática**: runner local que testa todas as combinações de formato, transparência, EXIF e tamanho alvo a cada release.

---

## Parte 3 — Arquitetura & Fases de Execução

Para escalar de **15 arquivos** para **500 features** sem transformar o Pixlim em um app lento ou pesado:

1. **Bundle Principal Enxuto (< 60 KB)**: manter a v1.1 atual como núcleo rápido.
2. **Pipeline Declarativo de Operações**:
   `Decode (WASM/Native) -> Orient -> Crop/Geometry -> Color/Filters (WebGL2) -> Watermark -> Resize -> Encode (Native/WASM)`
3. **Codecs & IA sob demanda (*Lazy Loading*)**:
   - `codecs/` carrega `mozjpeg.wasm`, `jxl.wasm`, `libheif.wasm` apenas quando o usuário seleciona o formato.
   - `ai/` carrega `onnxruntime-web` / `transformers.js` apenas quando o usuário ativa remoção de fundo, upscale ou OCR.

### Roadmap de Execução Recomendado
- **Fase 1 — Formatos & Compressão Pro** (Módulos 1, 2, 10): MozJPEG, PNG-8, ICO, PDF, TIFF, GIF animado, HEIC, SSIM e inspetor EXIF.
- **Fase 2 — Editor Visual & Lote Avançado** (Módulos 3, 4, 8, 9, 13): Crop interativo, Chroma Key, marca d'água, File System Access API e ZIP por OPFS.
- **Fase 3 — Cor, Filtros & DevTools** (Módulos 5, 6, 7, 11, 12, 14, 15): WebGL2 filters, Diff Heatmap, `<picture>` generator, Spritesheet e Presets de plataforma.
- **Fase 4 — IA Local WebGPU** (Módulo 16): Remoção de fundo, Smart Crop por rosto, Upscale 4x, OCR e Alt-text offline.
- **Fase 5 — Polimento & Ecossistema** (Módulos 17, 18, 19, 20): Paleta `Ctrl+K`, i18n, acessibilidade AAA, CLI Sharp, Tauri Desktop e Extensão de Navegador.
