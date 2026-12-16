import { simulateBandwidthSavings } from '../codecs/registry.js';
import { encodeBlurHash, encodeThumbHash } from '../analysis/placeholders.js';
import { formatBytes } from '../utils/format-bytes.js';
import { renderImage } from '../core/compressor.js';

const field = key => document.getElementById('adaptive-' + key);
const number = input => Math.max(+input.min, Math.min(+input.max, input.valueAsNumber || 0));

export function bindAdaptive(selected, change, cache) {
  let previous, msPerMB = 450;
  const tolerance = document.getElementById('target-tolerance');
  const effort = document.getElementById('codec-effort');
  const read = () => ({
    reuse: field('reuse').checked, icc: field('icc').checked,
    metric: field('metric').value, minimum: number(field('minimum')),
    wasm: field('wasm').checked, effort: Number(effort.value),
    tolerance: number(tolerance)/100,
    smooth: field('smooth').checked, clean: field('clean').checked, compact: field('compact').checked,
    roi: field('roi').checked ? { x: number(field('x'))/100, y: number(field('y'))/100, radius: number(field('radius'))/100 } : null
  });
  field('panel').oninput = event => {
    if (event.target === field('metric')) {
      const ssim = field('metric').value === 'ssim';
      field('limit').hidden = !field('metric').value;
      Object.assign(field('minimum'),ssim ? { value: .96, max: 1, step: .001 } : { value: 35, max: 100, step: .1 });
    }
    field('focus').hidden = !field('roi').checked;
    if (event.target === field('cache')) {
      if (!field('cache').checked) cache.clear();
      return;
    }
    change();
  };
  tolerance.oninput = change;
  const savings = () => {
    const item = selected();
    if (!item?.outputBlob) { field('savings').textContent = ''; return; }
    const { savedBytesTotal } = simulateBandwidthSavings(item.file.size-item.outputBlob.size,Number(field('views').value));
    field('savings').textContent = formatBytes(savedBytesTotal) + ' economizados por mês';
  };
  field('views').oninput = savings;
  function update(item) {
    const output = item?.outputs?.[0];
    if (output !== previous) {
      field('code').value = '';
      field('tiny').removeAttribute('src');
      field('tiny').hidden = field('code').hidden = true;
      previous = output;
    }
    savings();
    field('hashes').disabled = !output;
    const info = [];
    if (output?.reusedSource) info.push('Pixels originais mantidos sem nova perda');
    if (output?.iccApplied) info.push('Perfil ICC sRGB preservado');
    if (output?.cached) info.push('Resultado reutilizado da sessão');
    if (output?.attempts) info.push(output.attempts + (output.attempts === 1 ? ' tentativa' : ' tentativas'));
    if (output && !output.metric && field('metric').value && !field('panel').hidden && output.codecId) {
      info.push('Busca perceptual indisponível para este codec');
    }
    if (output?.metric) {
      info.push(output.metric.toUpperCase() + ' ' + output.score.toFixed(4) + (output.metric === 'psnr' ? ' dB' : ''));
      if (output.metricMissed) info.push('Mínimo de ' + output.minimum + ' não atingido');
    }
    if (output?.retried) info.push('Recomprimido para caber no tamanho original');
    field('result').textContent = item?.status === 'error' ? item.error : info.join(' · ');
  }
  field('hashes').onclick = async () => {
    const output = previous;
    if (!output) return;
    let bitmap;
    try {
      bitmap = await createImageBitmap(output.previewBlob || output.blob);
      if (previous !== output) return;
      const sample = renderImage(bitmap,100,100);
      const data = sample.getContext('2d').getImageData(0,0,sample.width,sample.height);
      const canvas = document.createElement('canvas');
      const scale = 20/Math.max(bitmap.width,bitmap.height);
      canvas.width = Math.max(1,Math.round(bitmap.width*scale));
      canvas.height = Math.max(1,Math.round(bitmap.height*scale));
      canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
      const lqip = canvas.toDataURL('image/webp',.4);
      field('code').value = JSON.stringify({
        lqip, blurHash: encodeBlurHash(data), thumbHash: encodeThumbHash(data).base64
      },null,2);
      field('tiny').src = lqip;
      field('tiny').hidden = field('code').hidden = false;
    } catch {
      if (previous === output) field('result').textContent = 'Escolha uma imagem com prévia para gerar os códigos.';
    } finally { bitmap?.close(); }
  };
  function estimate(items) {
    const mb = items.reduce((sum,{file}) => sum + file.size/1048576,0);
    const start = performance.now();
    const seconds = Math.max(1, Math.round((items.length*65 + mb*msPerMB) * (field('metric').value ? 4 : 1)/1000));
    field('time').textContent = 'Estimativa inicial para ' + items.length + ' arquivos · cerca de ' + seconds + ' s';
    return () => {
      const elapsed = performance.now()-start;
      if (mb > .5 && !field('metric').value) msPerMB = Math.max(50,Math.min(10000,elapsed/mb));
    };
  }
  return { read, update, estimate, cacheEnabled: () => field('cache').checked, cap: () => field('cap').checked };
}
