// TIFF uses MSB-first codes with an early width change, unlike GIF.
export function encodeLZW(bytes) {
  const out = new Uint8Array(Math.ceil(bytes.length * 1.51) + 16);
  let bitCount = 0, bits = 0, pos = 0, width = 9, next = 258;
  const dict = new Map();
  function write(value) {
    bits = (bits << width) | value;
    bitCount += width;
    while (bitCount >= 8) {
      bitCount -= 8;
      out[pos++] = bits >>> bitCount;
    }
  }
  write(256);
  let prefix = bytes[0];
  for (let i = 1; i < bytes.length; i++) {
    const key = prefix*256 + bytes[i];
    const index = dict.get(key);
    if (index !== undefined) { prefix = index; continue; }
    write(prefix);
    dict.set(key,next++);
    if (next === 1 << width && width < 12) width++;
    if (next === 4095) {
      write(256);
      dict.clear();
      width = 9;
      next = 258;
    }
    prefix = bytes[i];
  }
  if (bytes.length) write(prefix);
  if (next === (1 << width)-1 && width < 12) width++;
  write(257);
  if (bitCount) out[pos++] = bits << (8-bitCount);
  return out.slice(0,pos);
}

export function decodeLZW(bytes, limit) {
  const dict = Array.from({length:256}, (_,i) => Uint8Array.of(i));
  let pos = 0, width = 9, next = 258, previous, count = 0, bits = 0, offset = 0;
  const out = new Uint8Array(limit);
  while (true) {
    while (count < width) {
      if (pos >= bytes.length) throw new Error('TIFF LZW incompleto.');
      bits = (bits << 8) | bytes[pos++];
      count += 8;
    }
    count -= width;
    const code = (bits >>> count) & ((1 << width)-1);
    if (code === 256) { next = 258; width = 9; previous = null; continue; }
    if (code === 257) return out.slice(0,offset);
    let entry = code < next ? dict[code] : null;
    if (previous && next < 4096) {
      if (code > next) throw new Error('Código LZW inválido.');
      const sequence = new Uint8Array(previous.length+1);
      sequence.set(previous);
      sequence[previous.length] = (entry || previous)[0];
      dict[next++] = sequence;
      if (!entry) entry = sequence;
      if (next === (1 << width)-1 && width < 12) width++;
    }
    if (!entry || offset+entry.length > limit) throw new Error('Dados LZW incompatíveis com o TIFF.');
    out.set(entry,offset);
    offset += entry.length;
    previous = entry;
  }
}
