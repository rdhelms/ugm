// The files that the Play page does not read into memory whole (web/files.ts): what is known of them, and what an archive
// (web/zip.ts) and a mod's rules (src/mod.ts) make of them.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { applyMod, checkMod, MOD_FORMAT, sha256, type Medium } from '../src/index.ts';
import { sha256In } from '../src/content.ts';
import { isLarge, LARGE, readBytes, sameBytes, whole, type Large } from '../web/files.ts';
import { lzhFile, lzhFiles } from '../web/lzh.ts';
import { meets } from '../web/setup.ts';
import { ungzipped, unzip, unzipFile, zip, zipNames } from '../web/zip.ts';

const bytes = new Uint8Array(LARGE + 3);
for (let i = 0; i < bytes.length; i += 4099) bytes[i] = i >> 5;
bytes.set([1, 2, 3], LARGE);

test('a file of more than LARGE bytes stays a Blob, with its SHA-256 and its start; a smaller one is held whole', async () => {
  const said: number[] = [];
  const file = await readBytes(new Blob([bytes]), (part) => said.push(part)) as Large;
  assert.ok(isLarge(file));
  assert.deepEqual([file.length, file.sha256], [bytes.length, sha256(bytes)]);
  assert.deepEqual(file.head, bytes.subarray(0, file.head.length));
  assert.ok(said.length > 1 && said.every((x, i) => x >= 0 && x < 1 && (i === 0 || x > said[i - 1])));
  assert.deepEqual(await whole(file), bytes);
  assert.equal(sameBytes(file, bytes), true);
  assert.equal(sameBytes(file, bytes.map((x, i) => (i === 5 ? 1 : x))), false);
  assert.ok(await readBytes(new Blob([bytes.subarray(3)])) instanceof Uint8Array);
  // A rule reads the start and the length; it knows nothing of the rest.
  const none = { named: null, at: [], onDisc: [], discHolds: null, zipHolds: null, bytes: null, atMost: null, holds: null, accesses: null, uniform: null };
  assert.equal(meets({ ...none, at: [{ offset: 4099, hex: ['80'] }], bytes: [bytes.length] }, 'x', file), true);
  assert.equal(meets({ ...none, at: [{ offset: LARGE, hex: ['010203'] }] }, 'x', file), false);
  assert.equal(meets({ ...none, holds: { hex: '010203', atLeast: 1, range: null } }, 'x', file), false);
});

test('a large file in an archive, stored or deflated, comes out of it as one', async () => {
  const small = new Uint8Array([7, 8, 9]);
  const stored = zip([{ name: 'disc.bin', bytes }, { name: 'disc.cue', bytes: small }]);
  for (const archive of [stored, await readBytes(new Blob([stored as BlobPart]))]) {
    const { files } = await unzipFile(archive);
    assert.deepEqual(files.map((f) => [f.name, isLarge(f.bytes) ? f.bytes.sha256 : f.bytes]), [['disc.bin', sha256(bytes)], ['disc.cue', small]]);
  }
  // The same entry deflated: its data, method and packed length changed in the archive.
  const packed = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
  const one = zip([{ name: 'disc.bin', bytes }]);
  const data = 30 + 'disc.bin'.length;
  const rest = one.slice(data + bytes.length);
  const archive = new Uint8Array(data + packed.length + rest.length);
  archive.set(one.subarray(0, data));
  archive.set(packed, data);
  archive.set(rest, data + packed.length);
  const v = new DataView(archive.buffer);
  v.setUint16(data + packed.length + 10, 8, true);
  v.setUint32(data + packed.length + 20, packed.length, true);
  v.setUint32(archive.length - 22 + 16, data + packed.length, true);
  const { files } = await unzipFile(archive);
  assert.deepEqual(files.map((f) => isLarge(f.bytes) && f.bytes.sha256), [sha256(bytes)]);
});

test('a rule can ask for an archive that holds a file with a name, which is found without unpacking it', () => {
  const none = { named: ['*.zip'], at: [], onDisc: [], discHolds: null, zipHolds: '*.swf', bytes: null, atMost: null, holds: null, accesses: null, uniform: null };
  const holding = (...names: string[]): Uint8Array => zip(names.map((name) => ({ name, bytes: new Uint8Array(3) })));
  assert.deepEqual(zipNames(holding('a/b.swf', 'c.txt')), ['a/b.swf', 'c.txt']);
  assert.deepEqual([holding('c.txt', 'game/START.SWF'), holding('c.txt'), new Uint8Array(40)].map((b) => meets(none, 'x.zip', b)), [true, false, false]);
});

test('an archive that follows other bytes in its file, such as those of a program, is read as it is without them', async () => {
  const files = [{ name: 'main.lua', bytes: new TextEncoder().encode('print(1) '.repeat(50)) }, { name: 'a/b.txt', bytes: new Uint8Array([1, 2, 3]) }];
  const archive = zip(files, 'said');
  const after = new Uint8Array(1000 + archive.length).fill(0x50);
  after.set(archive, 1000);
  assert.deepEqual(zipNames(after), ['main.lua', 'a/b.txt']);
  for (const read of [unzip, unzipFile]) assert.deepEqual(await read(after), await read(archive));
  assert.deepEqual(await unzip(after), { files, comment: 'said' });
});

test('a file that gzip compressed stands for the file in it, and any other for itself', async () => {
  const small = new Uint8Array([85, 69, 70]);
  for (const [name, what, want] of [['a.uef', small, 'a.uef'], ['b.rom.GZ', small, 'b.rom'], ['disc.iso.gz', bytes, 'disc.iso']] as [string, Uint8Array, string][]) {
    const packed = new Uint8Array(await new Response(new Blob([what as BlobPart]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
    const out = await ungzipped({ name, bytes: packed });
    assert.equal(out.name, want);
    assert.deepEqual(isLarge(out.bytes) ? out.bytes.sha256 : out.bytes, what.length > LARGE ? sha256(what) : what);
    await assert.rejects(ungzipped({ name, bytes: packed.slice(0, packed.length - 9) }), /damaged gzip file/);
  }
  const plain = { name: 'c.gz', bytes: small };
  assert.equal(await ungzipped(plain), plain);
});

test('a mod\'s rules can be for a medium that the machine reads in parts, no edit can change one, and no rules may repeat it', () => {
  const data = Uint8Array.from({ length: 2 ** 21 }, (_, i) => (i * 7 + (i >> 9)) & 255);
  const disc: Medium = { length: data.length, read: (at, count) => data.slice(at, at + count), sha256: () => sha256In(disc) };
  const media = new Map([['storage:disc', disc]]);
  const lenses = { machine: 't', root: 't', content: {}, lenses: [] };
  const mod = { format: MOD_FORMAT, machine: 't', base: { 'storage:disc': sha256(data) }, edits: [], rules: 'rules r { machine t; at machine.f; }' } as const;
  const asMod = (x: object) => ({ ...mod, edits: [], ...x });
  assert.deepEqual(checkMod(asMod({}), new Map(), lenses, media), []);
  assert.throws(() => applyMod(asMod({ base: { 'storage:disc': sha256(new Uint8Array(3)) } }), new Map(), lenses, media), /not the content this mod was made for/);
  assert.throws(() => applyMod(asMod({ edits: [{ target: 'storage:disc', offset: 0, bytes: '05' }] }), new Map(), lenses, media), /reads in parts/);
  // A run that lies across two of the blocks that the content is looked through in.
  const table = [...data.subarray(2 ** 20 - 4, 2 ** 20 + 4)].join(', ');
  assert.match(checkMod(asMod({ rules: `rules r { machine t; at machine.f; const T: u8[8] = [${table}]; }` }), new Map(), lenses, media).join(), /repeat 8 bytes of base content/);
});

test('an entry of an LHA archive is found by its name under each level of header, expanded, and checked against its CRC', () => {
  const latin = (t: string): number[] => [...t].map((c) => c.charCodeAt(0));
  const word = (v: number, n: number): number[] => Array.from({ length: n }, (_, i) => Math.floor(v / 256 ** i) & 255);
  const crc = (b: number[]): number => b.reduce((sum, x) => { sum ^= x; for (let i = 0; i < 8; i++) sum = (sum >> 1) ^ (sum & 1 ? 0xa001 : 0); return sum; }, 0);
  const entry = (level: number, name: string, method: string, data: number[], file: number[]): number[] => {
    const extra = level === 0 ? [] : [2, ...latin('dir'), ...word(level === 2 ? name.length + 3 : 0, 2)]; // a directory's name
    const fields = [...latin(method), ...word(data.length + (level === 1 ? extra.length : 0), 4), ...word(file.length, 4), 0, 0, 0, 0, 0x20, level];
    if (level === 2) {
      const rest = [...fields, ...word(crc(file), 2), 0x4d, ...word(extra.length, 2), ...extra, 1, ...latin(name), 0, 0];
      return [...word(rest.length + 2, 2), ...rest, ...data];
    }
    const rest = [...fields, name.length, ...latin(name), ...word(crc(file), 2), ...(level === 1 ? [0x4d, ...word(extra.length, 2)] : [])];
    return [rest.length, rest.reduce((a, b) => a + b, 0) & 255, ...rest, ...extra, ...data];
  };
  const abc = latin('abc'), spaces = latin('          ');
  // One block of -lh5- of one symbol: a copy of 10 bytes (symbol 263) from 1 byte back, before the file's start.
  const bits = (1).toString(2).padStart(16, '0') + '00000' + '00000' + '000000000' + (263).toString(2).padStart(9, '0') + '0000' + '0000';
  const copy = Array.from({ length: Math.ceil(bits.length / 8) }, (_, i) => parseInt(bits.slice(i * 8, i * 8 + 8).padEnd(8, '0'), 2));
  const archive = Uint8Array.from([0, 1, 2].flatMap((l) => [...entry(l, `STORED.${l}`, '-lh0-', abc, abc), ...entry(l, `COPY.${l}`, '-lh5-', copy, spaces)]).concat(0));
  const [plain, below] = ['', 'dir/']; // a header of level 0 names no directory of its own
  for (const l of [0, 1, 2]) {
    assert.deepEqual([...lzhFile(archive, `${l === 0 ? plain : below}STORED.${l}`)], abc);
    assert.deepEqual([...lzhFile(archive, `${l === 0 ? plain : below}COPY.${l}`)], spaces);
  }
  assert.deepEqual(lzhFiles(archive).map((f) => f.name), ['STORED.0', 'COPY.0', 'dir/STORED.1', 'dir/COPY.1', 'dir/STORED.2', 'dir/COPY.2']);
  assert.deepEqual(lzhFiles(Uint8Array.from([...entry(0, 'A\\B', '-lh0-', abc, abc), ...entry(0, 'D', '-lhd-', [], []), 0])).map((f) => f.name), ['A/B']);
  assert.throws(() => lzhFile(archive, 'NONE'), /holds no NONE/);
  const damaged = Uint8Array.from(entry(0, 'A', '-lh0-', latin('abd'), abc).concat(0));
  assert.throws(() => lzhFile(damaged, 'A'), /not the one that the LHA archive was made of/);
  assert.throws(() => lzhFile(Uint8Array.from(entry(2, 'A', '-lh1-', abc, abc).concat(0)), 'dir/A'), /method -lh1- is not read/);
});
