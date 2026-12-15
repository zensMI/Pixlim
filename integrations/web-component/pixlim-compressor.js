/**
 * <pixlim-compressor> Web Component
 * Widget embeddable para otimização local de imagens no navegador ou abertura do Pixlim.
 */

import { runCompressionJob, runDecodeJob } from '../../src/core/worker-client.js';
import { readProjectConfig, projectJob } from '../../src/core/project-settings.js';
import { validateImageFile, VIDEO_INPUT_TYPES } from '../../src/core/decoder.js';
import { ANIMATION_OUTPUTS } from '../../src/codecs/formats.js';
import { buildOutputFilename } from '../../src/utils/download.js';

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const BaseHTMLElement = typeof HTMLElement !== 'undefined' ? HTMLElement : class {};

export class PixlimCompressor extends BaseHTMLElement {
  static get observedAttributes() {
    return ['target', 'format', 'max-width', 'quality', 'label'];
  }

  constructor() {
    super();
    if (typeof this.attachShadow === 'function') {
      this.attachShadow({ mode: 'open' });
    }
  }

  get config() {
    return {
      target: this.getAttribute?.('target') || '300kb',
      format: this.getAttribute?.('format') || 'image/webp',
      maxWidth: Number(this.getAttribute?.('max-width')) || 1920,
      quality: this.getAttribute?.('quality') === null ? 0.82 : Number(this.getAttribute?.('quality') ?? 0.82),
      label: this.getAttribute?.('label') || 'Solte uma imagem ou clique para otimizar (Pixlim)'
    };
  }

  connectedCallback() {
    this.render();
  }

  attributeChangedCallback() {
    this.render();
  }

  async compressFile(file) {
    if (!file) return null;
    if (this.processing) throw new Error('O componente já está processando uma imagem.');
    this.processing = true;
    try {
      const { format, maxWidth, quality, target } = this.config;
      const validation = validateImageFile(file);
      if (!validation.valid) throw new Error(validation.error);
      if (VIDEO_INPUT_TYPES.has(validation.mimeType)) throw new Error('Selecione um arquivo de imagem.');
      const config = readProjectConfig({
        format: format.replace(/^image\//, ''), maxWidth, quality, maxBytes: targetBytes(target)
      });
      const { mode, options } = projectJob(config, validation.mimeType);
      const animation = ANIMATION_OUTPUTS.has(options.requestedFormat) &&
        ['image/gif', 'image/png', 'image/apng', 'image/webp'].includes(validation.mimeType);
      const bitmap = animation ? null : (await runDecodeJob(file)).bitmap;
      const result = await runCompressionJob(bitmap, mode, { ...options, animationFile: animation ? file : undefined });
      const detail = {
        blob: result.blob,
        name: file.name,
        filename: buildOutputFilename(file.name, result.format),
        width: result.width,
        height: result.height,
        originalBytes: file.size,
        outputBytes: result.blob.size,
        format: result.format,
        targetMet: result.blob.size <= config.maxBytes
      };
      this.dispatchEvent(new CustomEvent('pixlim:compressed', { detail, bubbles: true }));
      return detail;
    } catch (error) {
      this.dispatchEvent(new CustomEvent('pixlim:error', { detail: { error: error.message }, bubbles: true }));
      throw error;
    } finally {
      this.processing = false;
    }
  }

  render() {
    if (!this.shadowRoot) return;
    const { label, format, target } = this.config;
    const safeLabel = escapeHtml(label);
    const safeMeta = `Formato: ${escapeHtml(format)} · Alvo: ${escapeHtml(target)}`;
    this.shadowRoot.innerHTML = `
      <style>
        :host { display: block; font-family: system-ui, sans-serif; }
        .dropzone {
          border: 2px dashed #38bdf8;
          border-radius: 12px;
          padding: 20px;
          text-align: center;
          background: #0f172a;
          color: #f8fafc;
          cursor: pointer;
        }
        .meta { font-size: 12px; color: #94a3b8; margin-top: 6px; }
        input[type="file"] { position: absolute; width: 1px; height: 1px; opacity: 0; overflow: hidden; }
        .dropzone:focus-within { outline: 2px solid #38bdf8; outline-offset: 3px; }
        .dropzone.is-dragover { background: #164e63; }
      </style>
      <label class="dropzone">
        <div class="label-text">${safeLabel}</div>
        <div class="meta" role="status">${safeMeta}</div>
        <input type="file" accept="image/*" />
      </label>
    `;

    const labelEl = this.shadowRoot.querySelector?.('.label-text');
    if (labelEl) labelEl.textContent = label;
    const metaEl = this.shadowRoot.querySelector?.('.meta');
    if (metaEl) metaEl.textContent = `Formato: ${format} · Alvo: ${target}`;

    const input = this.shadowRoot.querySelector?.('input[type="file"]');
    const zone = this.shadowRoot.querySelector('.dropzone');
    if (!input || !zone || !metaEl) return;
    const submit = async (file) => {
      if (!file) return;
      metaEl.textContent = 'Processando…';
      try {
        const output = await this.compressFile(file);
        metaEl.textContent = output.targetMet
          ? `${output.width} × ${output.height} · ${output.outputBytes} bytes`
          : `Tamanho alvo excedido · ${output.outputBytes} bytes`;
      } catch (error) {
        metaEl.textContent = error.message;
      } finally {
        input.value = '';
      }
    };
    input.addEventListener('change', () => void submit(input.files[0]));
    zone.addEventListener('dragover', (event) => {
      event.preventDefault();
      zone.classList.add('is-dragover');
    });
    zone.addEventListener('dragleave', () => zone.classList.remove('is-dragover'));
    zone.addEventListener('drop', (event) => {
      event.preventDefault();
      zone.classList.remove('is-dragover');
      void submit(event.dataTransfer?.files[0]);
    });
  }
}

function targetBytes(value) {
  const match = /^(\d+(?:[.,]\d+)?)\s*(b|kb|kib|mb|mib)?$/i.exec(value.trim());
  if (!match) throw new Error('Informe um tamanho alvo como 300kb ou 1mb.');
  const units = match[2]?.toLowerCase() || 'kb';
  const multiplier = units.startsWith('m') ? 1024 ** 2 : units.startsWith('k') ? 1024 : 1;
  return Math.round(Number(match[1].replace(',', '.')) * multiplier);
}

if (typeof globalThis.customElements !== 'undefined' && !globalThis.customElements.get('pixlim-compressor')) {
  globalThis.customElements.define('pixlim-compressor', PixlimCompressor);
}
