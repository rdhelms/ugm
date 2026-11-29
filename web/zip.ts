// Files the page gives the person to save: a download of bytes, and a zip archive (stored, not compressed) of several
// files, so that a description and its other files can be saved in one download; and the reading of such an archive
// that a person opens, stored or deflated.

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const DOS_DATE = 0x21; // 1980-01-01, the earliest date a zip entry can hold: the archive depends only on its files
const UTF8_NAMES = 0x0800;

// A zip archive of the files, in order, each stored as it is, with `comment` as the archive's comment.
export function zip(files: { name: string; bytes: Uint8Array }[], comment = ''): Uint8Array {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.bytes);
    const local = new Uint8Array(30 + name.length);
    const l = new DataView(local.buffer);
    l.setUint32(0, 0x04034b50, true);
    l.setUint16(4, 20, true);
    l.setUint16(6, UTF8_NAMES, true);
    l.setUint16(12, DOS_DATE, true);
    l.setUint32(14, crc, true);
    l.setUint32(18, f.bytes.length, true);
    l.setUint32(22, f.bytes.length, true);
    l.setUint16(26, name.length, true);
    local.set(name, 30);
    const entry = new Uint8Array(46 + name.length);
    const c = new DataView(entry.buffer);
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint16(8, UTF8_NAMES, true);
    c.setUint16(14, DOS_DATE, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, f.bytes.length, true);
    c.setUint32(24, f.bytes.length, true);
    c.setUint16(28, name.length, true);
    c.setUint32(42, offset, true);
    entry.set(name, 46);
    parts.push(local, f.bytes);
    central.push(entry);
    offset += local.length + f.bytes.length;
  }
  const size = central.reduce((n, e) => n + e.length, 0);
  const note = enc.encode(comment);
  if (note.length > 0xffff) throw new Error('the comment is too long for a zip archive');
  const end = new Uint8Array(22 + note.length);
  const e = new DataView(end.buffer);
  e.setUint16(20, note.length, true);
  end.set(note, 22);
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(8, files.length, true);
  e.setUint16(10, files.length, true);
  e.setUint32(12, size, true);
  e.setUint32(16, offset, true);
  const out = new Uint8Array(offset + size + end.length);
  let at = 0;
  for (const p of [...parts, ...central, end]) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

// Gives the person a file to save. Nothing is sent anywhere: the bytes go from this page to the browser's downloads.
export function download(name: string, data: Uint8Array | string, type: string): void {
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// The files of a zip archive, and its comment. Entries that are stored or deflated are read; any other is an error.
// Directory entries are left out.
export async function unzip(data: Uint8Array): Promise<{ files: { name: string; bytes: Uint8Array }[]; comment: string }> {
  const fail = (why: string): never => { throw new Error(`not a zip archive this page can read: ${why}`); };
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let end = -1;
  for (let i = data.length - 22; i >= Math.max(0, data.length - 22 - 0xffff); i--) {
    if (v.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) fail('it has no end of central directory');
  const dec = new TextDecoder();
  const count = v.getUint16(end + 10, true);
  let at = v.getUint32(end + 16, true);
  const comment = dec.decode(data.subarray(end + 22, end + 22 + v.getUint16(end + 20, true)));
  const files: { name: string; bytes: Uint8Array }[] = [];
  for (let k = 0; k < count; k++) {
    if (at + 46 > data.length || v.getUint32(at, true) !== 0x02014b50) fail('its central directory is damaged');
    const method = v.getUint16(at + 10, true);
    const packed = v.getUint32(at + 20, true);
    const size = v.getUint32(at + 24, true);
    const nameLength = v.getUint16(at + 28, true);
    const local = v.getUint32(at + 42, true);
    const name = dec.decode(data.subarray(at + 46, at + 46 + nameLength));
    at += 46 + nameLength + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
    if (name.endsWith('/')) continue;
    if (local + 30 > data.length || v.getUint32(local, true) !== 0x04034b50) fail(`the entry ${name} is damaged`);
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const raw = data.subarray(start, start + packed);
    if (raw.length !== packed) fail(`the entry ${name} is cut short`);
    let bytes: Uint8Array;
    if (method === 0) bytes = raw.slice();
    else if (method === 8) bytes = new Uint8Array(await new Response(new Blob([raw as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    else return fail(`the entry ${name} is packed in a way this page does not read (method ${method})`);
    if (bytes.length !== size) fail(`the entry ${name} does not have its stated size`);
    files.push({ name, bytes });
  }
  return { files, comment };
}
