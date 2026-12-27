// A game's saves in a file (web/saves.ts), and the form that their bytes have there (web/delta.ts).

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { deltas, RUN, sourcesIn, undelta } from '../web/delta.ts';
import { holdsSaves, pack, readSaves, unpack, writeSaves, type Packed } from '../web/saves.ts';
import { inflated, unzip, zip, zipNames } from '../web/zip.ts';

// Bytes that do not repeat, the same for the same seed.
function bytesOf(count: number, seed: number): Uint8Array {
  let x = seed;
  return Uint8Array.from({ length: count }, () => {
    x = (Math.imul(x, 1103515245) + 12345) >>> 0;
    return x >>> 16;
  });
}
const joined = (...parts: Uint8Array[]): Uint8Array => Uint8Array.from(parts.flatMap((p) => [...p]));
// Whether `text` holds a run of `count` bytes of `of`.
const holdsRun = (text: Uint8Array, of: Uint8Array, count: number): boolean => {
  const whole = Buffer.from(text);
  for (let i = 0; i + count <= of.length; i++) if (whole.includes(Buffer.from(of.subarray(i, i + count)))) return true;
  return false;
};

const game = bytesOf(5000, 1);
const disk = bytesOf(3000, 2);

test('bytes come back from their delta and its sources, and the delta holds no run of a source that is twice as long as RUN', () => {
  const write = deltas([game, disk]);
  const changed = game.slice();
  changed[2500] ^= 1;
  const cases: Record<string, [Uint8Array, number[]]> = {
    nothing: [new Uint8Array(0), []],
    'bytes of its own': [bytesOf(700, 3), []],
    'one byte again and again': [new Uint8Array(100_000).fill(7), []],
    'a whole source': [game, [0]],
    'a source with a byte changed': [changed, [0]],
    'runs of both, at other places, among bytes of its own': [joined(bytesOf(13, 4), game.subarray(1001, 2222), new Uint8Array(333), disk.subarray(77), bytesOf(5, 5)), [0, 1]],
    'a run that is as long as always found': [joined(bytesOf(9, 6), game.subarray(17, 16 + 2 * RUN), bytesOf(9, 7)), [0]],
  };
  for (const [name, [bytes, from]] of Object.entries(cases)) {
    const delta = write(bytes);
    assert.deepEqual(undelta(delta, [game, disk]), bytes, name);
    assert.deepEqual(sourcesIn(delta).sort(), from, name);
    for (const source of [game, disk]) assert.equal(holdsRun(delta, source, 2 * RUN), false, name);
  }
  assert.ok(write(changed).length < 20);
  // A source that is not looked through is compared at the same places.
  const beside = deltas([disk, game], 0)(changed);
  assert.ok(beside.length < 20);
  assert.deepEqual(undelta(beside, [disk, game]), changed);
});

test('a damaged delta, or one without its sources, is refused', () => {
  const delta = deltas([game])(joined(bytesOf(40, 8), game.subarray(0, 900)));
  for (let n = 0; n < delta.length; n++) assert.throws(() => undelta(delta.subarray(0, n), [game]), /damaged/);
  assert.throws(() => undelta(delta, []), /damaged/);
  assert.throws(() => undelta(delta, [game.subarray(0, 100)]), /damaged/);
  assert.throws(() => undelta(Uint8Array.from([0xff, 0xff, 0xff, 0xff, 0xff, 0x7f, 0, 0]), []), /damaged/);
});

const values = () => [
  { key: 'save/nes/battery', value: bytesOf(64, 9) },
  { key: 'media/nes/cartridge', value: { file: 'one.nes', bytes: game } },
  { key: 'disk/nes/2', value: { file: 'two', bytes: joined(disk.subarray(0, 1000), bytesOf(200, 10), disk.subarray(1200)), original: disk, added: 5 } },
  { key: 'state/abc/1', value: { saved: 1, state: { design: 'abc', tick: 12, state: joined(bytesOf(50, 11), game), drives: { a: null } }, picture: { image: new Blob([bytesOf(30, 12) as BlobPart], { type: 'image/png' }), across: 8, down: 7 } } },
];
const about = { id: 'a'.repeat(32), name: 'One', machine: 'nes', setup: 'A game', root: 'nes', files: ['b'.repeat(64)], opened: 3 };
const packed = async (): Promise<Packed> => ({ game: about, command: '', opens: 'one.nes', ...await pack(values(), [{ name: 'the cartridge', bytes: game }, { name: 'the second disk', bytes: disk }]) });

test('the values of a game come back from a file with its content, which the file does not hold; what needs content that is not there is left, with its name', async () => {
  const file = await writeSaves([await packed()]);
  assert.ok(holdsSaves(zipNames(file)));
  const [read] = await readSaves(file);
  assert.deepEqual(read.game, about);
  const { files } = await unzip(file);
  for (const f of files) {
    const written = f.name.startsWith('values/') ? new Uint8Array(await inflated(new Blob([f.bytes as BlobPart])).arrayBuffer()) : f.bytes;
    for (const source of [game, disk]) assert.equal(holdsRun(written, source, 2 * RUN), false, f.name);
  }
  const all = await unpack(read, [{ name: 'x', bytes: disk }, { name: 'y', bytes: game }]);
  assert.deepEqual([all.left, all.lacks], [[], []]);
  assert.deepEqual(all.made, values());
  const image = (v: { key: string; value: unknown }[]) => (v[3].value as { picture: { image: Blob } }).picture.image;
  assert.equal(image(all.made).type, 'image/png');
  assert.deepEqual(await image(all.made).arrayBuffer(), await image(values()).arrayBuffer());
  const some = await unpack(read, [{ name: 'y', bytes: game }]);
  assert.deepEqual([some.made.map((v) => v.key), some.left.map((v) => v.key), some.lacks], [['save/nes/battery', 'media/nes/cartridge', 'state/abc/1'], ['disk/nes/2'], ['the second disk']]);
  assert.deepEqual((await unpack({ ...read, values: some.left }, [{ name: 'x', bytes: disk }])).made, [values()[2]]);
});

test('a file that says what no file of saves says is refused', async () => {
  const good = await packed();
  const refused = async (change: (p: Packed) => void) => {
    const p = structuredClone(good);
    change(p);
    await assert.rejects(readSaves(await writeSaves([p])), /damaged/);
  };
  await refused((p) => { p.values[0].key = 'setup-game/nes/A game'; });
  await refused((p) => { p.values[0].key = '../games/x'; });
  await refused((p) => { p.game.id = '../x'; });
  await refused((p) => { p.game.name = 5 as unknown as string; });
  await refused((p) => { (p as { sources: unknown }).sources = null; });
  await assert.rejects(readSaves(zip([{ name: 'x', bytes: game }])), /holds no saves/);
  const list = (o: unknown) => zip([{ name: 'ugm-saves.json', bytes: new TextEncoder().encode(JSON.stringify(o)) }]);
  await assert.rejects(readSaves(list({ format: 2, games: [] })), /newer UGM/);
  await assert.rejects(readSaves(list({ format: 1, games: [null] })), /damaged/);
});
