# Modelos locais

O motor WebAssembly vem de onnxruntime-web 1.22.0 (dist/ort.wasm.min.mjs,
dist/ort-wasm-simd-threaded.mjs e dist/ort-wasm-simd-threaded.wasm).
A licença MIT e os avisos de terceiros acompanham os binários.

O [U²-NetP](https://github.com/xuebinqin/U-2-Net) usa o
[modelo ONNX do rembg](https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx).
A licença Apache 2.0 está em LICENSE-U2Net.

Os arquivos são servidos pela própria instalação. Preserve seus bytes,
use os tipos MIME de JavaScript e WebAssembly e atualize os hashes SHA-256
em src/ai/onnx.js e a versão do cache em sw.js e src/ai/onnx.js ao trocar arquivos.

[Real-ESRGAN](https://github.com/xinntao/Real-ESRGAN) usa a
[conversão ONNX de realesr-general-x4v3](https://huggingface.co/Heliosoph/realesrgan-onnx/blob/main/realesr-general-x4v3.onnx).
O arquivo LICENSE-RealESRGAN contém a licença BSD de três cláusulas.

O arquivo depth-small.onnx corresponde ao modelo quantizado
[Depth Anything V2 Small](https://huggingface.co/onnx-community/depth-anything-v2-small/blob/main/onnx/model_quantized.onnx).
O modelo usa a licença Apache 2.0, cujo texto está em LICENSE-U2Net.

O arquivo orientation-small.onnx é a versão ONNX quantizada de
[tinylens/image-orientation-small](https://huggingface.co/tinylens/image-orientation-small),
sob Apache 2.0 (texto em LICENSE-U2Net). O modelo recebe a imagem RGB
redimensionada para caber em 224 × 224, com preenchimento cinza.

O modelo TinyCLIP-ViT-8M-16-Text-3M-YFCC15M (MIT) usa os arquivos
[onnx/model_quantized.onnx e tokenizer.json](https://huggingface.co/onnx-community/TinyCLIP-ViT-8M-16-Text-3M-YFCC15M-ONNX/tree/9463a9c508a344c837ffefe9d724f3827bf2dc79)
renomeados para tinyclip.onnx e tinyclip.json. A licença está em LICENSE-TinyCLIP.

O arquivo nima.onnx é a [conversão MobileNet de cromsc](https://huggingface.co/cromsc/nima-mobilenet-aesthetic)
do avaliador de estética [NIMA da idealo](https://github.com/idealo/image-quality-assessment).
A licença do projeto original está em LICENSE-NIMA. A entrada é RGB
224 × 224 em NHWC, normalizada em [-1,1]. A saída tem dez probabilidades.

A seleção usa [MobileSAM](https://github.com/ChaoningZhang/MobileSAM)
sob Apache 2.0 (LICENSE-MobileSAM), com [encoder e decoder ONNX de
PulpCut](https://huggingface.co/PulpCut/mobilesam-onnx/tree/main).
O encoder recebe RGB em HWC e o decoder usa coordenadas na área
redimensionada sem preenchimento, com um ponto final de rótulo -1.
