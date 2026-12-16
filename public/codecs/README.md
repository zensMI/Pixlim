# Codecs locais

Os arquivos foram copiados dos pacotes publicados [@jsquash/jpeg 1.6.0](https://www.npmjs.com/package/@jsquash/jpeg/v/1.6.0), [@jsquash/jxl 1.3.0](https://www.npmjs.com/package/@jsquash/jxl/v/1.3.0), [@jsquash/avif 2.1.1](https://www.npmjs.com/package/@jsquash/avif/v/2.1.1), [@jsquash/webp 1.5.0](https://www.npmjs.com/package/@jsquash/webp/v/1.5.0), [brotli-wasm 3.0.1](https://www.npmjs.com/package/brotli-wasm/v/3.0.1) e [libheif-js 1.23.7](https://www.npmjs.com/package/libheif-js/v/1.23.7). O Pixlim carrega as versões de um único thread sob demanda, a partir do mesmo servidor estático que serve a interface.

Cada pasta inclui a licença distribuída no pacote. A pasta MozJPEG inclui também os avisos do codec distribuídos pelo jSquash.

A pasta HQX contém o módulo JavaScript, o binário WebAssembly e as licenças de [@jsquash/resize 2.1.1](https://www.npmjs.com/package/@jsquash/resize/v/2.1.1), extraídos de `lib/hqx` e da raiz do pacote.

### DDS e JPEG 4:2:2

`raster/pixlim_raster.wasm` é compilado a partir de `tools/raster-wasm` com Rust 1.97.1 e o destino `wasm32-unknown-unknown`. As versões de jpeg-encoder, texpresso e libm estão no Cargo.lock. As licenças acompanham o binário. Para recompilar a partir da raiz do repositório, execute os comandos abaixo.

```sh
cargo build --manifest-path tools/raster-wasm/Cargo.toml --locked --release --target wasm32-unknown-unknown
cp tools/raster-wasm/target/wasm32-unknown-unknown/release/pixlim_raster.wasm public/codecs/raster/
```

### PSD

`psd/read.js` inclui ag-psd 34.2.6, pako 2.1.0 e base64-js 1.5.1. As três licenças estão na mesma pasta. Para gerar o módulo em um diretório temporário, use os comandos abaixo e copie o resultado para `public/codecs/psd/read.js`.

```sh
npm install --ignore-scripts --no-audit --no-fund ag-psd@34.2.6 pako@2.1.0 base64-js@1.5.1 esbuild@0.28.2
echo 'export { readPsd, initializeCanvas } from "ag-psd/dist-es/index.js"' > read.mjs
node_modules/.bin/esbuild read.mjs --bundle --minify --platform=browser --format=esm --outfile=read.js
```

### Leitor de códigos

O diretório zxing inclui o leitor de zxing-wasm 3.1.9 e o arquivo
dist/reader/zxing_reader.wasm do pacote. Para gerar reader.js, exporte
prepareZXingModule e readBarcodes de zxing-wasm/reader em um módulo e
empacote com esbuild 0.28.2 usando --format=esm --bundle --minify.
Substitua a URL padrão do jsDelivr pela expressão new URL(a,import.meta.url).href
na função locateFile do pacote minificado. A auditoria também configura
explicitamente o caminho local do WASM. As licenças acompanham os arquivos.

### Detecção de rostos

O módulo jsfeat/face.js reúne build/jsfeat-min.js e cascades/frontalface.js
do pacote jsfeat 0.0.8 (MIT). Substituímos a publicação global final da
biblioteca por uma exportação ESM após carregar o classificador de Haar.
A atribuição do classificador está no arquivo, junto ao código original.
