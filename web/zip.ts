// Files the page gives the person to save: a download of bytes, and a zip archive (stored, not compressed) of several
// files, so that a description and its other files can be saved in one download; and the reading of such an archive
// that a person opens, stored or deflated, of the other archives that a page takes, and of a file that gzip compressed.

import { isLarge, readBytes, startOf, whole, type FileBytes } from './files.ts';
import { lzhFiles } from './lzh.ts';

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
type Archive<T> = { files: { name: string; bytes: T }[]; comment: string };
export const unzip = (data: Uint8Array): Promise<Archive<Uint8Array>> =>
  entries(data.length, async (at, count) => data.subarray(at, at + count), async (at, count, stored) => (stored ? data.slice(at, at + count) : new Uint8Array(await inflated(new Blob([data.subarray(at, at + count) as BlobPart])).arrayBuffer())));

// As unzip, of an archive that may be large or hold a large file (files.ts), neither of which is read into memory whole.
export const unzipFile = (data: FileBytes, said: (part: number) => void = () => {}): Promise<Archive<FileBytes>> => {
  const blob = isLarge(data) ? data.blob : new Blob([data as BlobPart]);
  return entries(blob.size, async (at, count) => new Uint8Array(await blob.slice(at, at + count).arrayBuffer()), async (at, count, stored) => {
    const raw = blob.slice(at, at + count);
    return readBytes(stored ? raw : await inflated(raw).blob(), said);
  });
};

// An archive (.zip, or .lzh and .lha, lzh.ts) that a person gives by its name: the files it holds, and its comment.
export const isArchive = (name: string): boolean => /\.(zip|lzh|lha)$/i.test(name);
export const unarchived = async (name: string, data: FileBytes, said: (part: number) => void = () => {}): Promise<Archive<FileBytes>> =>
  (/\.zip$/i.test(name) ? unzipFile(data, said) : { files: lzhFiles(await whole(data)), comment: '' });

export const inflated = (raw: Blob, form: CompressionFormat = 'deflate-raw'): Response => new Response(raw.stream().pipeThrough(new DecompressionStream(form)));

// A file that gzip compressed (RFC 1952: it begins with 1F 8B 08) stands for the file in it, under its name without ".gz";
// any other file for itself.
export async function ungzipped<F extends { name: string; bytes: FileBytes }>(f: F, said: (part: number) => void = () => {}): Promise<F | { name: string; bytes: FileBytes }> {
  const [a, b, method] = startOf(f.bytes);
  if (a !== 0x1f || b !== 0x8b || method !== 8) return f;
  const blob = isLarge(f.bytes) ? f.bytes.blob : new Blob([f.bytes as BlobPart]);
  const file = await inflated(blob, 'gzip').blob().catch(() => { throw new Error(`${f.name} is a damaged gzip file`); });
  return { name: f.name.replace(/\.gz$/i, ''), bytes: await readBytes(file, said) };
}

type Entry = { name: string; method: number; packed: number; size: number; local: number };
// The entries that a zip archive's central directory lists, or null when it is damaged.
function listed(directory: Uint8Array, count: number): Entry[] | null {
  const v = new DataView(directory.buffer, directory.byteOffset, directory.byteLength);
  const out: Entry[] = [];
  let at = 0;
  for (let left = count; left > 0; left--) {
    if (at + 46 > directory.length || v.getUint32(at, true) !== 0x02014b50) return null;
    const nameLength = v.getUint16(at + 28, true);
    out.push({ name: new TextDecoder().decode(directory.subarray(at + 46, at + 46 + nameLength)), method: v.getUint16(at + 10, true), packed: v.getUint32(at + 20, true), size: v.getUint32(at + 24, true), local: v.getUint32(at + 42, true) });
    at += 46 + nameLength + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return out;
}
// Where a zip archive's end of central directory record is in `tail`, which ends as the archive does, or -1.
function endIn(tail: Uint8Array): number {
  let end = tail.length - 22;
  while (end >= 0 && !(tail[end] === 0x50 && tail[end + 1] === 0x4b && tail[end + 2] === 5 && tail[end + 3] === 6)) end--;
  return Math.max(end, -1);
}
// How many bytes are before the archive in its file, such as those of a program that takes its data from an archive after it: the
// places that an archive states count from its own beginning, and its central directory ends where its end record (`end`) begins.
const before = (v: DataView, at: number, end: number): number => Math.max(0, end - v.getUint32(at + 12, true) - v.getUint32(at + 16, true));
// The names of the files that a zip archive holds; none when the bytes are no such archive.
export function zipNames(data: Uint8Array): string[] {
  const end = endIn(data.subarray(Math.max(0, data.length - 22 - 0xffff)));
  if (end < 0) return [];
  const e = Math.max(0, data.length - 22 - 0xffff) + end;
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const from = before(v, e, e) + v.getUint32(e + 16, true);
  return (listed(data.subarray(from, from + v.getUint32(e + 12, true)), v.getUint16(e + 10, true)) ?? []).map((x) => x.name).filter((name) => !name.endsWith('/'));
}

async function entries<T extends { length: number }>(length: number, read: (at: number, count: number) => Promise<Uint8Array>, take: (at: number, count: number, stored: boolean) => Promise<T>): Promise<Archive<T>> {
  const fail = (why: string): never => { throw new Error(`not a zip archive this page can read: ${why}`); };
  const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
  const tail = await read(Math.max(0, length - 22 - 0xffff), 22 + 0xffff);
  const t = view(tail);
  const end = endIn(tail);
  if (end < 0) fail('it has no end of central directory');
  const dec = new TextDecoder();
  const comment = dec.decode(tail.subarray(end + 22, end + 22 + t.getUint16(end + 20, true)));
  const base = before(t, end, length - tail.length + end);
  const directory = await read(base + t.getUint32(end + 16, true), t.getUint32(end + 12, true));
  const files: { name: string; bytes: T }[] = [];
  for (const { name, method, packed, size, local } of listed(directory, t.getUint16(end + 10, true)) ?? fail('its central directory is damaged')) {
    if (name.endsWith('/')) continue;
    const head = await read(base + local, 30);
    if (head.length < 30 || view(head).getUint32(0, true) !== 0x04034b50) fail(`the entry ${name} is damaged`);
    const start = base + local + 30 + view(head).getUint16(26, true) + view(head).getUint16(28, true);
    if (start + packed > length) fail(`the entry ${name} is cut short`);
    if (method !== 0 && method !== 8) fail(`the entry ${name} is packed in a way this page does not read (method ${method})`);
    const bytes = await take(start, packed, method === 0);
    if (bytes.length !== size) fail(`the entry ${name} does not have its stated size`);
    files.push({ name, bytes });
  }
  return { files, comment };
}
