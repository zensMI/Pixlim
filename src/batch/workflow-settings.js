import { validateWorkflow } from './workflow-runner.js';
import { readProjectConfig, toRequestedFormat } from '../core/project-settings.js';

const EFFECTS = new Set(['grayscale', 'autoLevels', 'autoWhiteBalance', 'denoise', 'removeWhiteBackground', 'unsharpMask']);

export function compileWorkflow(raw) {
  const workflow = validateWorkflow(raw);
  const enabled = workflow.steps.filter((step) => step.enabled);
  const encode = enabled.at(-1);
  if (enabled.length > 24 || encode?.type !== 'encode' || enabled.slice(0, -1).some((step) => step.type === 'encode')) {
    throw new Error('O workflow deve ter até 24 etapas e terminar com uma única codificação.');
  }

  const settings = readProjectConfig({
    format: encode.format || 'webp',
    quality: encode.quality ?? 0.82,
    maxBytes: encode.maxBytes
  });
  const steps = [];
  for (const step of enabled.slice(0, -1)) {
    switch (step.type) {
      case 'auto-orient':
      case 'strip-metadata':
        // The decoder honors orientation, and the encoder creates an image from pixels.
        break;
      case 'crop': {
        const ratio = String(step.ratio ?? '');
        if (!/^[1-9]\d{0,3}(?:\.\d{1,4})?:[1-9]\d{0,3}(?:\.\d{1,4})?$/.test(ratio)) {
          throw new Error('Informe uma proporção de recorte como 1:1 ou 16:9.');
        }
        steps.push({ op: 'cropToAspectRatio', ratio });
        break;
      }
      case 'resize': {
        const { maxWidth, maxHeight } = readProjectConfig({ maxWidth: step.width, maxHeight: step.height });
        if (!maxWidth && !maxHeight) throw new Error('Informe a largura ou altura da etapa de redimensionamento.');
        steps.push({ op: 'resizeWithin', width: maxWidth ?? undefined, height: maxHeight ?? undefined });
        break;
      }
      case 'sharpen':
        steps.push({ op: 'unsharpMask' });
        break;
      case 'filter':
        if (!EFFECTS.has(step.effect)) throw new Error('Filtro de workflow inválido.');
        steps.push({ op: step.effect });
        break;
      case 'watermark':
        if (typeof step.text !== 'string' || !step.text.trim() || step.text.length > 120) {
          throw new Error('A marca d’água deve conter até 120 caracteres.');
        }
        steps.push({ op: 'watermarkText', text: step.text.trim() });
        break;
      default:
        throw new Error(`Etapa sem suporte no navegador: ${step.type}.`);
    }
  }

  return {
    workflow, steps,
    mode: settings.maxBytes ? 'target' : 'quality',
    requestedFormat: toRequestedFormat(settings.format),
    targetBytes: settings.maxBytes ?? undefined,
    quality: settings.quality
  };
}
