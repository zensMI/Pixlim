export const assets = {
  'mobilesam.encoder.onnx': { bytes: 28195125, sha256: '4125037c5e24d6ea58e201b20e8d8fbbbd1135c0b881e34a8074b8c4f07e6918' },
  'mobilesam.decoder.onnx': { bytes: 16514086, sha256: 'b0735abf07c7affddf20fffc3ce750f44af387ee6a7323880e909389ed15d279' },
  'nima.onnx': { bytes: 12867270, sha256: 'c58b0c39b5b8f752b1b0ebf10e07e48406780ce3bf9d4647f8c43898748fe69c' },
  'tinyclip.json': { bytes: 3642073, sha256: '6d9109cc838977f3ca94a379eec36aecc7c807e1785cd729660ca2fc0171fb35' },
  'tinyclip.onnx': { bytes: 24281512, sha256: '10921310ddef06557ec1598d1260470a0a4db53f70ffe0deb60b946dcad6d27a' },
  'orientation-small.onnx': { bytes: 22143909, sha256: 'df53b42101d5b9eaf9acbfb88b82aed9ea491118c2f81b981571f971ceb0ee3c' },
  'depth-small.onnx': { bytes: 27258801, sha256: 'fcf51f1b230362b28690bb9d1809bf0431f29cad20534e3f589bd7285547f20d' },
  'realesr-general-x4v3.onnx': { bytes: 4871181, sha256: '09b757accd747d7e423c1d352b3e8f23e77cc5742d04bae958d4eb8082b76fa4' },
  'ort-wasm-simd-threaded.mjs': { bytes: 20856, sha256: '30dd851d9c00622940500f71ddd2ff8820c5cb65270816080175b958705385a8' },
  'ort-wasm-simd-threaded.wasm': { bytes: 11210254, sha256: '71aef04959c5c1b6de461b6538e2058e306610034a85aad2742d0c7fd4533fe4' },
  'ort.wasm.min.mjs': { bytes: 48259, sha256: '6ef726f355b791129f7ddf3f62e7877a16b9b777abe87004b8ab306e6b9cf265' },
  'u2netp.onnx': { bytes: 4574861, sha256: '309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8' },
};

const base = new URL('../../public/models/', import.meta.url);
export const modelUrl = file => new URL(file, base).href;
export const modelStore = () => caches.open('pixlim-onnx-v1');
export const runtimeFiles = Object.keys(assets).filter(file => file.startsWith('ort'));

export function infer(model, input, shape) {
  return withModel(model, run => run(input, shape));
}

export function withModel(model, process) {
  return withSession(model, (session, ort) => process(async (input, shape) => {
    const tensor = new ort.Tensor('float32', input, shape);
    const [name] = session.outputNames;
    const result = await session.run({ [session.inputNames[0]]: tensor }, [name]);
    return result[name].data;
  }));
}

export async function withSession(model, process) {
  const store = await modelStore();
  const weights = await store.match(modelUrl(model));
  if (!weights) throw new Error('Baixe o modelo antes de processar a imagem.');
  const ort = await import('../../public/models/ort.wasm.min.mjs');
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = base.href;
  const session = await ort.InferenceSession.create(await weights.arrayBuffer(), { executionProviders: ['wasm'] });
  try {
    return await process(session, ort);
  } finally {
    await session.release();
  }
}
