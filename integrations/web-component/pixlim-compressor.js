/**
 * <pixlim-compressor> Web Component
 * Widget embeddable para otimização local de imagens no navegador ou abertura do Pixlim.
 */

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
      quality: Number(this.getAttribute?.('quality')) || 0.82,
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
    const { format, maxWidth, quality } = this.config;

    if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas !== 'function') {
      const fallbackDetail = {
        file,
        name: file.name,
        originalBytes: file.size || 0,
        outputBytes: file.size || 0,
        format
      };
      this.dispatchEvent?.(new CustomEvent('pixlim:compressed', { detail: fallbackDetail, bubbles: true }));
      return fallbackDetail;
    }

    const bitmap = await createImageBitmap(file);
    const scale = bitmap.width > maxWidth ? maxWidth / bitmap.width : 1;
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0, w, h);
    const blob = await canvas.convertToBlob({ type: format, quality });

    const detail = {
      blob,
      name: file.name,
      width: w,
      height: h,
      originalBytes: file.size,
      outputBytes: blob.size,
      format
    };

    this.dispatchEvent?.(new CustomEvent('pixlim:compressed', { detail, bubbles: true }));
    return detail;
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
        input[type="file"] { display: none; }
      </style>
      <label class="dropzone">
        <div class="label-text">${safeLabel}</div>
        <div class="meta">${safeMeta}</div>
        <input type="file" accept="image/*" />
      </label>
    `;

    const labelEl = this.shadowRoot.querySelector?.('.label-text');
    if (labelEl) labelEl.textContent = label;
    const metaEl = this.shadowRoot.querySelector?.('.meta');
    if (metaEl) metaEl.textContent = `Formato: ${format} · Alvo: ${target}`;

    const input = this.shadowRoot.querySelector?.('input[type="file"]');
    input?.addEventListener('change', (e) => {
      const file = e.target?.files?.[0];
      if (file) this.compressFile(file);
    });
  }
}

if (typeof globalThis.customElements !== 'undefined' && !globalThis.customElements.get('pixlim-compressor')) {
  globalThis.customElements.define('pixlim-compressor', PixlimCompressor);
}
