// Reads files out of a ZIP archive. EPUB and Word files are both ZIP archives.
//
// Only the parts that are asked for are read and unpacked, so a book full of
// pictures costs no more memory than its text.

export async function openZip(blob) {
  const tailStart = Math.max(0, blob.size - 65557); // the index's address is somewhere in here
  const tail = new DataView(await blob.slice(tailStart).arrayBuffer());
  let at = tail.byteLength - 22;
  while (at >= 0 && tail.getUint32(at, true) !== 0x06054b50) at--;
  if (at < 0) throw new Error('This file is damaged: its index is missing.');

  const size = tail.getUint32(at + 12, true), offset = tail.getUint32(at + 16, true);
  const buffer = await blob.slice(offset, offset + size).arrayBuffer();
  const index = new DataView(buffer);
  const files = new Map();
  for (let p = 0; p + 46 <= buffer.byteLength && index.getUint32(p, true) === 0x02014b50;) {
    const nameLength = index.getUint16(p + 28, true);
    const name = new TextDecoder().decode(new Uint8Array(buffer, p + 46, nameLength));
    files.set(name, { method: index.getUint16(p + 10, true), size: index.getUint32(p + 20, true), at: index.getUint32(p + 42, true) });
    p += 46 + nameLength + index.getUint16(p + 30, true) + index.getUint16(p + 32, true);
  }

  return {
    has: (name) => files.has(name),
    async read(name) {
      const file = files.get(name);
      if (!file) throw new Error(`This file is damaged: "${name}" is missing from it.`);
      const head = new DataView(await blob.slice(file.at, file.at + 30).arrayBuffer());
      const from = file.at + 30 + head.getUint16(26, true) + head.getUint16(28, true);
      const packed = blob.slice(from, from + file.size);
      if (file.method === 0) return packed.arrayBuffer();
      if (file.method !== 8) throw new Error('This file is packed in a way this reader does not know.');
      return new Response(packed.stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
    },
  };
}
