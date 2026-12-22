/* Reads a ZIP file: the clips Auto Clipper sends together, and Word documents. */
import { openSync, readSync, closeSync, fstatSync, createReadStream } from 'node:fs';
import { createInflateRaw, inflateRawSync } from 'node:zlib';
const bad = () => Object.assign(new Error('That file is damaged.'), { status: 415 });
export function entries(path) {
  const fd = openSync(path, 'r');
  try {
    const { size } = fstatSync(fd), read = (at, n) => { const b = Buffer.alloc(n); if (readSync(fd, b, 0, n, at) !== n) throw bad(); return b; };
    const n = Math.min(size, 65557), tail = read(size - n, n), e = tail.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1')); if (e < 0 || e + 22 > n) throw bad();
    const count = tail.readUInt16LE(e + 10), len = tail.readUInt32LE(e + 12), at = tail.readUInt32LE(e + 16); if (count === 0xffff || at === 0xffffffff || at + len > size || len > 5e6) throw bad();
    const dir = read(at, len), out = [];
    for (let p = 0, i = 0; i < count; i++) {
      if (p + 46 > len || dir.readUInt32LE(p) !== 0x02014b50) throw bad(); const a = dir.readUInt16LE(p + 28), local = dir.readUInt32LE(p + 42), h = read(local, 30); if (h.readUInt32LE(0) !== 0x04034b50) throw bad();
      out.push({ path, name: dir.subarray(p + 46, p + 46 + a).toString('utf8'), method: dir.readUInt16LE(p + 10), packed: dir.readUInt32LE(p + 20), size: dir.readUInt32LE(p + 24), at: local + 30 + h.readUInt16LE(26) + h.readUInt16LE(28) }); p += 46 + a + dir.readUInt16LE(p + 30) + dir.readUInt16LE(p + 32);
    }
    return out;
  } finally { closeSync(fd); }
}
/** The streams that give one file from the ZIP. */
export function streams(e) { if (![0, 8].includes(e.method)) throw bad(); const s = createReadStream(e.path, { start: e.at, end: Math.max(e.at, e.at + e.packed - 1) }); return e.method ? [s, createInflateRaw()] : [s]; }
/** One small file from the ZIP, kept under a limit. */
export function small(e, max = 2e7) { if (e.size > max || ![0, 8].includes(e.method)) throw bad(); const fd = openSync(e.path, 'r'); try { const b = Buffer.alloc(e.packed); readSync(fd, b, 0, e.packed, e.at); return e.method ? inflateRawSync(b, { maxOutputLength: max }) : b; } finally { closeSync(fd); } }
/** The words of a Word document. */
export function docx(path) { const e = entries(path).find(x => x.name === 'word/document.xml'); if (!e) throw Object.assign(new Error('That is not a Word document.'), { status: 415 }); return small(e).toString('utf8').replace(/<w:tab\/>/g, '\t').replace(/<w:br[^>]*>|<\/w:p>/g, '\n').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').replace(/\n{3,}/g, '\n\n').trim(); }
