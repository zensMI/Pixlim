# OCR local

Arquivos distribuídos sem recompilação a partir dos pacotes npm.

- tesseract.js 6.0.1 fornece dist/tesseract.esm.min.js, dist/worker.min.js e avisos de licença.
- tesseract.js-core 6.1.2 fornece tesseract-core-lstm.wasm.js, com WebAssembly embutido e sem dependência de SIMD.
- @tesseract.js-data/por e @tesseract.js-data/eng 1.0.0 fornecem os modelos 4.0.0_best_int do Tesseract, sob Apache 2.0.

Sirva os arquivos .traineddata.gz como dados binários gzip sem aplicar
Content-Encoding gzip ao próprio arquivo. O worker descompacta os modelos.
Ao atualizar os pacotes, revise os tamanhos e hashes SHA-256 em src/ui/ocr.js,
a versão do cache de OCR nesse módulo e no sw.js e a versão do cache da aplicação.
