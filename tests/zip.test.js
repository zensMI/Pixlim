import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { crc32, createZipBlob } from '../src/core/zip.js';

describe('zip packager', () => {
  it('computes standard IEEE 802.3 CRC-32', () => {
    const bytes = new TextEncoder().encode('123456789');
    assert.equal(crc32(bytes), 0xcbf43926);
  });

  it('creates a valid PKZIP archive with deduplicated filenames', async () => {
    const blob = await createZipBlob([
      { name: 'foto.webp', data: new Uint8Array([1, 2, 3, 4]) },
      { name: 'foto.webp', data: new Uint8Array([5, 6, 7]) }
    ]);

    assert.equal(blob.type, 'application/zip');
    const buf = await blob.arrayBuffer();
    const view = new DataView(buf);

    // Local file header signature at byte 0
    assert.equal(view.getUint32(0, true), 0x04034b50);

    // EOCD signature at end of file (last 22 bytes)
    const eocdOffset = buf.byteLength - 22;
    assert.equal(view.getUint32(eocdOffset, true), 0x06054b50);
    assert.equal(view.getUint16(eocdOffset + 8, true), 2);  // entries on disk
    assert.equal(view.getUint16(eocdOffset + 10, true), 2); // total entries

    // Verify deduplicated entry name 'foto-2.webp' appears in archive
    const text = new TextDecoder().decode(buf);
    assert.ok(text.includes('foto.webp'));
    assert.ok(text.includes('foto-2.webp'));
  });
});
