import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  SUPPORTED_LANGUAGES,
  detectLanguage,
  translateOcrText,
  translateOcrBlocks,
} from '../src/ai/ocr-translate.js';

describe('SUPPORTED_LANGUAGES', () => {
  it('exposes pt, en, and es as supported languages', () => {
    assert.deepEqual([...SUPPORTED_LANGUAGES], ['pt', 'en', 'es']);
  });
});

describe('detectLanguage', () => {
  it('identifies Portuguese from diacritics and common words', () => {
    assert.equal(detectLanguage('Atenção: não empurre a porta de saída.'), 'pt');
    assert.equal(detectLanguage('Nota fiscal e recibo de pagamento com desconto.'), 'pt');
    assert.equal(detectLanguage('Bom dia, obrigado pela preferência!'), 'pt');
  });

  it('identifies English from common words and phrases', () => {
    assert.equal(detectLanguage('Warning: please do not enter through the exit.'), 'en');
    assert.equal(detectLanguage('Invoice total with tax and discount.'), 'en');
    assert.equal(detectLanguage('Good morning, thank you for your payment!'), 'en');
  });

  it('identifies Spanish from diacritics, inverted punctuation, and common words', () => {
    assert.equal(detectLanguage('¡Atención! ¿Dónde está la salida de emergencia?'), 'es');
    assert.equal(detectLanguage('Buenos días, muchas gracias por su pago con tarjeta.'), 'es');
    assert.equal(detectLanguage('Factura y recibo con descuento e impuesto.'), 'es');
  });

  it('handles neutral/empty strings and rejects non-strings', () => {
    assert.ok(SUPPORTED_LANGUAGES.includes(detectLanguage('')));
    assert.ok(SUPPORTED_LANGUAGES.includes(detectLanguage('12345 - 6789')));
    assert.throws(() => detectLanguage(null), TypeError);
    assert.throws(() => detectLanguage(42), TypeError);
  });
});

describe('translateOcrText', () => {
  it('translates multi-word phrases and single words between pt, en, and es', () => {
    assert.equal(
      translateOcrText('good morning, thank you', { from: 'en', to: 'pt' }),
      'bom dia, obrigado'
    );
    assert.equal(
      translateOcrText('bom dia, obrigado', { from: 'pt', to: 'es' }),
      'buenos días, gracias'
    );
    assert.equal(
      translateOcrText('buenos días, gracias', { from: 'es', to: 'en' }),
      'good morning, thank you'
    );
    assert.equal(
      translateOcrText('saída de emergência', { from: 'pt', to: 'en' }),
      'emergency exit'
    );
    assert.equal(
      translateOcrText('emergency exit', { from: 'en', to: 'es' }),
      'salida de emergencia'
    );
    assert.equal(
      translateOcrText('tarjeta de crédito', { from: 'es', to: 'pt' }),
      'cartão de crédito'
    );
  });

  it('preserves line breaks, punctuation, numbers, and capitalization', () => {
    const src = 'INVOICE #2026-01\nTotal: $149.90 (10% discount)\r\nThank you!';
    const pt = translateOcrText(src, { from: 'en', to: 'pt' });
    assert.equal(
      pt,
      'FATURA #2026-01\nTotal: $149.90 (10% desconto)\r\nObrigado!'
    );

    const es = translateOcrText('Exit: Floor 3.', { from: 'en', to: 'es' });
    assert.equal(es, 'Salida: Piso 3.');
  });

  it('does not corrupt substrings inside larger words', () => {
    const out = translateOcrText('number 5 note', { from: 'en', to: 'pt' });
    assert.equal(out, 'número 5 nota');
  });

  it('applies custom glossary overrides with longest-match precedence', () => {
    const text = 'Invoice from Pixlim for nota fiscal urgente.';
    const out = translateOcrText(text, {
      from: 'en',
      to: 'pt',
      glossary: {
        invoice: 'recibo personalizado',
        Pixlim: 'Pixlim Studio',
        'nota fiscal': 'NF',
        'nota fiscal urgente': 'NF-e Prioritária',
      },
    });
    assert.equal(
      out,
      'Recibo personalizado de Pixlim Studio para NF-e Prioritária.'
    );
  });

  it('auto-detects source language when from is omitted or auto', () => {
    const out = translateOcrText('Bom dia, obrigado!', { to: 'en' });
    assert.equal(out, 'Good morning, thank you!');

    const outAuto = translateOcrText('¡Gracias!', { from: 'auto', to: 'en' });
    assert.equal(outAuto, '¡Thank you!');
  });

  it('returns original text unchanged when from === to', () => {
    const original = 'Total: $10.00 — Invoice #1';
    assert.equal(
      translateOcrText(original, {
        from: 'en',
        to: 'en',
        glossary: { Invoice: 'Receipt' },
      }),
      original
    );
  });

  it('throws RangeError for unsupported languages and TypeError for invalid text', () => {
    assert.throws(
      () => translateOcrText('hello', { from: 'en', to: 'fr' }),
      RangeError
    );
    assert.throws(
      () => translateOcrText('hello', { from: 'de', to: 'en' }),
      RangeError
    );
    assert.throws(
      () => translateOcrText('hello', { from: 'en', to: '' }),
      RangeError
    );
    assert.throws(
      () => translateOcrText('hello', { from: 'en' }),
      RangeError
    );
    assert.throws(
      () => translateOcrText(123, { from: 'en', to: 'pt' }),
      TypeError
    );
  });
});

describe('translateOcrBlocks', () => {
  it('preserves bounding-box metadata while adding translatedText without mutating input', () => {
    const blocks = [
      {
        text: 'EXIT',
        bbox: { x: 10, y: 20, width: 80, height: 30 },
        confidence: 0.98,
      },
      {
        text: 'Total: $25.00',
        bbox: { x: 10, y: 70, width: 140, height: 24 },
        confidence: 0.95,
      },
    ];
    const snapshot = structuredClone(blocks);

    const translated = translateOcrBlocks(blocks, { from: 'en', to: 'pt' });

    assert.deepEqual(blocks, snapshot);
    assert.equal(translated.length, 2);
    assert.deepEqual(translated[0], {
      text: 'EXIT',
      bbox: { x: 10, y: 20, width: 80, height: 30 },
      confidence: 0.98,
      translatedText: 'SAÍDA',
    });
    assert.deepEqual(translated[1], {
      text: 'Total: $25.00',
      bbox: { x: 10, y: 70, width: 140, height: 24 },
      confidence: 0.95,
      translatedText: 'Total: $25.00',
    });
  });

  it('auto-detects language across combined blocks when from is omitted', () => {
    const blocks = [
      { text: 'Total: $10', bbox: { x: 0, y: 0, width: 50, height: 20 } },
      { text: 'Obrigado', bbox: { x: 0, y: 25, width: 50, height: 20 } },
    ];
    const translated = translateOcrBlocks(blocks, { to: 'en' });
    assert.equal(translated[1].translatedText, 'Thank you');
  });

  it('handles empty blocks array and validates options and inputs', () => {
    assert.deepEqual(translateOcrBlocks([], { from: 'en', to: 'pt' }), []);
    assert.throws(
      () => translateOcrBlocks([], { from: 'en', to: 'ja' }),
      RangeError
    );
    assert.throws(
      () => translateOcrBlocks('not-an-array', { from: 'en', to: 'pt' }),
      TypeError
    );
    assert.throws(
      () => translateOcrBlocks([{ bbox: {} }], { from: 'en', to: 'pt' }),
      TypeError
    );
  });
});
