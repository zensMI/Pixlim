# Pixlim

Conversor e compressor de imagens **100% local, gratuito e sem backend**. Tudo roda direto no navegador usando Canvas API, `OffscreenCanvas`, `createImageBitmap` e Web Workers.

> Suas imagens nunca saem do dispositivo. Feche a aba e tudo some.

## Recursos

- **3 modos de compressão**:
  - **Tamanho alvo**: busca binária automática de qualidade (e redução de dimensão se necessário) para atingir o limite em KB/MB (ex: 300 KB). A prioridade do modo define a qualidade mínima antes de reduzir as dimensões.
  - **Por dimensão**: largura/altura máxima ou escala em % (50%, 25%), mantendo proporção e sem nunca ampliar.
  - **Por qualidade**: slider 0–100% com feedback em tempo real.
- **Presets**: ajustes rápidos de tamanho e catálogo por plataforma, impressão e publicação. Inclui variantes, pacotes Twitch/favicon e presets personalizados com importação e exportação JSON.
- **Exportação**: WebP, JPEG, PNG, AVIF (com fallback para WebP), PNG-8, BMP, TIFF, ICO, CUR, TGA, QOI, PPM, PGM, PBM, SVG vetorizado, PDF de uma página, MozJPEG progressivo e JPEG XL, WebP sem perda e AVIF sem perda.
- **Importação**: JPEG, PNG, WebP, AVIF, GIF, BMP, TIFF básico, ICO, CUR, TGA, QOI, PPM, PGM, PBM, JPEG XL e a imagem principal de um arquivo HEIC/HEIF.
- **Animações**: converte GIF, APNG e WebP animado, preservando quadros, duração e repetições. Também extrai quadros compostos para um ZIP de PNGs. Vídeos MP4/WebM de até 15 segundos podem virar GIF ou WebP animado, com amostragem a 12 quadros por segundo.
- **Edição**: rotação em quartos de volta, recorte por proporção, escala de cinza, ajustes automáticos de cor, nitidez, redução de ruído, remoção de fundo branco e marca d’água de texto.
- **Análise local**: paleta dominante, SSIM e PSNR em uma amostra com proporção compatível e download de metadados JSON com SHA-256.
- **Privacidade**: remoção automática de metadados EXIF/GPS, respeitando orientação antes da limpeza.
- **Comparador Antes/Depois**: slider arrastável + Zoom 100%.
- **Lote**: até 20 imagens com até dois processos simultâneos e download em ZIP, TAR ou TAR.GZ offline.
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

## Testes

```bash
npm test
```
