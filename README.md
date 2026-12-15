# Pixlim

Conversor e compressor de imagens **100% local, gratuito e sem backend**. Tudo roda direto no navegador usando Canvas API, `OffscreenCanvas`, `createImageBitmap` e Web Workers.

> Suas imagens nunca saem do dispositivo. Feche a aba e tudo some.

## Recursos

- **3 modos de compressão**:
  - **Tamanho alvo**: busca binária automática de qualidade (e redução de dimensão se necessário) para atingir o limite em KB/MB (ex: 300 KB).
  - **Por dimensão**: largura/altura máxima ou escala em % (50%, 25%), mantendo proporção e sem nunca ampliar.
  - **Por qualidade**: slider 10–100% com feedback em tempo real.
- **Presets rápidos**: WhatsApp (200 KB), Site / Blog (300 KB), E-commerce (800 KB), Impressão (2 MB).
- **Conversão de formato**: WebP, JPEG, PNG, AVIF (com fallback automático para WebP).
- **Privacidade**: remoção automática de metadados EXIF/GPS, respeitando orientação antes da limpeza.
- **Comparador Antes/Depois**: slider arrastável + Zoom 100%.
- **Lote + ZIP**: até 20 imagens com fila de concorrência = 2 e download em ZIP offline.
- **PWA**: instalável e funcional offline após o primeiro carregamento.

## Rodando localmente

Como o projeto usa ES Modules e Web Workers, sirva a pasta via HTTP local:

```bash
npm run dev
```

Ou com qualquer servidor estático:

```bash
python3 -m http.server 5173
```

## Testes

```bash
npm test
```
