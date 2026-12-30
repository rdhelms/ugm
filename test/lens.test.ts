// Lenses (src/lens.ts): the lens laws for every lens of every machine, on generated inputs and on the original
// content that machines provide, and the meaning of each layout.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { applyMod, decode, elaborate, encode, encodePart, fingerprint, fix, generate, MOD_FORMAT, nameIn, noteName, noteOf, parseLenses, placedBy, sentenceOf, targetBytes, targetKey, valueAt, withValueAt, type Layout, type Lens, type Lenses, type Mod } from '../src/index.ts';
import { inline, machineSources, root } from './load.ts';

// xorshift32: the same inputs on every host.
function generator(seed: number): () => number {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    return x;
  };
}

const machinesWithLenses = readdirSync(join(root, 'machines')).filter((d) => existsSync(join(root, 'machines', d, 'lenses.json'))).sort();

function lensesOf(dir: string): { lenses: Lenses; sizes: Map<string, number> } {
  const data = JSON.parse(readFileSync(join(root, 'machines', dir, 'lenses.json'), 'utf8'));
  const design = elaborate(machineSources(dir), data.root);
  const lenses = parseLenses(data, design);
  assert.equal(lenses.machine, dir);
  return { lenses, sizes: new Map(lenses.lenses.map((l) => [targetKey(l.target), targetBytes(design, l.target)])) };
}

// The leaves of a view; an array whose count a sum gives counts as 64 elements.
const leafCount = (l: Layout): number =>
  'array' in l ? Math.max(l.array, 64) * leafCount(l.of) : 'record' in l ? l.record.reduce((n, f) => n + leafCount(f.of), 0) : 1;

test('every lens of every machine keeps the lens laws on generated contents and values', () => {
  assert.ok(machinesWithLenses.length > 0);
  for (const dir of machinesWithLenses) {
    const { lenses, sizes } = lensesOf(dir);
    for (const spec of lenses.lenses) {
      const next = generator(0x1e45 + spec.name.length);
      const key = targetKey(spec.target);
      const keys = [key, ...placedBy(spec, lenses)];
      // Fewer trials for larger views and contents, so that each lens takes about the same time.
      const trials = Math.max(4, Math.min(300, Math.floor(400000 / Math.max(1, leafCount(spec.view), sizes.get(key)! / 16))));
      for (let trial = 0; trial < trials; trial++) {
        // Four bytes of content from each number of the generator, for the lens's target and the targets that place it.
        const contents = new Map(keys.map((k) => {
          const words = new Uint32Array(Math.ceil(sizes.get(k)! / 4));
          for (let i = 0; i < words.length; i++) words[i] = next();
          return [k, new Uint8Array(words.buffer, 0, sizes.get(k)!)];
        }));
        let lens: Lens;
        try {
          lens = fix(spec, lenses, (k) => contents.get(k));
        } catch {
          // Where the lens does not fit, it fits once every number that places it is 0.
          for (const m of spec.measures ?? []) for (const t of m.sum) {
            if (typeof t === 'number') continue;
            const ref = lenses.lenses.find((x) => x.name === t.lens)!;
            const k = targetKey(ref.target);
            contents.set(k, encode(ref, withValueAt(decode(ref, contents.get(k)!), t.path, 0), contents.get(k)!) as Uint8Array<ArrayBuffer>);
          }
          lens = fix(spec, lenses, (k) => contents.get(k));
        }
        const content = contents.get(key)!;
        const value = generate(lens, next);
        const edited = encode(lens, value, content);
        const what = `${dir} lens "${lens.name}", trial ${trial}`;
        // Decoding what was just encoded gives back the edit.
        assert.deepEqual(decode(lens, edited), value, what);
        // Encoding an unchanged decoded value gives back the original bytes.
        assert.deepEqual(encode(lens, decode(lens, content), content), content, what);
        // An edit changes only what the lens shows: putting the old value back restores every byte.
        assert.deepEqual(encode(lens, decode(lens, content), edited), content, what);
        // An edit through a lens does not move it.
        assert.deepEqual(fix(spec, lenses, (k) => (k === key ? edited : contents.get(k))), lens, what);
      }
    }
  }
});

test('every lens keeps the lens laws on the original content its machine provides', () => {
  for (const dir of machinesWithLenses) {
    const { lenses } = lensesOf(dir);
    for (const [storage, file] of Object.entries(lenses.content)) {
      const content = new Uint8Array(readFileSync(join(root, 'machines', dir, file)));
      for (const spec of lenses.lenses.filter((l) => 'storage' in l.target && l.target.storage === storage)) {
        const lens = fix(spec, lenses, (k) => (k === targetKey(spec.target) ? content : undefined));
        assert.deepEqual(encode(lens, decode(lens, content), content), content, `${dir} lens "${lens.name}" on ${file}`);
      }
    }
  }
});

test('the square machine\'s lenses show its cartridge as colours and a picture', () => {
  const { lenses } = lensesOf('square');
  const cart = new Uint8Array(readFileSync(join(root, 'machines/square/cartridge.bin')));
  const lens = (name: string): Lens => lenses.lenses.find((l) => l.name === name)!;
  assert.deepEqual(decode(lens('palette'), cart), [0xffffff, 0xff4040, 0x40ff40, 0x4040ff, 0xffff40, 0xff40ff, 0x40ffff, 0xc0c0c0]);
  const picture = (decode(lens('sprite'), cart) as number[][]).map((row) => row.map((p) => (p ? '#' : '.')).join(''));
  assert.deepEqual(picture, ['..####..', '.#....#.', '#.#..#.#', '#......#', '#.#..#.#', '#..##..#', '.#....#.', '..####..']);
});

// A machine with one 4-byte memory, for the meaning of each layout.
const design = inline('component t { mem m: u8[4]; reg r: u12; }', 't');
const lensOn = (view: unknown, at = 0, target: unknown = { memory: 'm' }): Lens =>
  parseLenses({ machine: 't', root: 't', lenses: [{ name: 'l', target, at, view }] }, design).lenses[0];
const bytes = Uint8Array.from([0x12, 0x34, 0x56, 0x78]);

test('layouts: numbers, bit lists, arrays, records and symbols', () => {
  assert.equal(decode(lensOn({ uint: 16 }), bytes), 0x3412); // little-endian: bit 0 is the low bit of byte 0
  assert.equal(decode(lensOn({ uint: 4 }, 12), bytes), 0x3);
  assert.equal(decode(lensOn({ bits: [8, 9, 10, 11, 12, 13, 14, 15, 0, 1, 2, 3, 4, 5, 6, 7] }), bytes), 0x1234); // big-endian
  assert.deepEqual(decode(lensOn({ array: 4, stride: 8, of: { uint: 8 } }), bytes), [0x12, 0x34, 0x56, 0x78]);
  assert.deepEqual(decode(lensOn({ array: 4, stride: -8, start: 24, of: { uint: 8 } }), bytes), [0x78, 0x56, 0x34, 0x12]);
  assert.deepEqual(decode(lensOn({ record: [{ name: 'hi', at: 4, of: { uint: 4 } }, { name: 'lo', at: 0, of: { uint: 4 } }] }), bytes), { hi: 1, lo: 2 });
  const sym = lensOn({ array: 2, stride: 8, of: { enum: { uint: 8 }, names: { '18': 'A', '86': 'B' } } });
  assert.deepEqual(decode(sym, bytes), ['A', 0x34]);
  assert.deepEqual(encode(sym, ['B', 7], bytes), Uint8Array.from([0x56, 7, 0x56, 0x78]));
  assert.throws(() => encode(sym, [18, 7], bytes), /is written as "A"/); // each value has one way of being written
  assert.throws(() => encode(sym, ['C', 7], bytes), /"C" is not a symbol/);
  assert.equal(decode(lensOn({ uint: 12 }, 0, { register: 'r' }), Uint8Array.from([0xcd, 0x0a])), 0xacd);
});

test('text: a string of one byte per character, padded with spaces when shorter', () => {
  const t = lensOn({ text: 4 });
  const word = Uint8Array.from([0x48, 0x4f, 0x50, 0x21]); // "HOP!"
  assert.equal(decode(t, word), 'HOP!');
  assert.deepEqual(encode(t, 'GO', word), Uint8Array.from([0x47, 0x4f, 0x20, 0x20]));
  assert.throws(() => encode(t, 'JUMPS', word), /longer than 4 characters/);
  assert.throws(() => encode(t, 'G\u20ac', word), /has no code from 0 to 255/);
  assert.throws(() => encode(t, 7, word), /is not text/);
  assert.deepEqual(decode(lensOn({ record: [{ name: 'a', at: 8, of: { text: 2 } }] }), word), { a: 'OP' });
});

test('reads: a record as text that names its fields, by the symbol of one; from: the element of another lens that a number picks', () => {
  const kinds = { enum: { uint: 8 }, names: { '0': 'nothing', '1': 'meets', '2': 'ends' } };
  const fields = [{ name: 'what', at: 0, of: kinds }, { name: 'who', at: 8, of: { enum: { uint: 8 }, names: { '0': 'all' }, from: 'things' } }];
  const things = { name: 'things', target: { memory: 'm' }, at: 0, view: { array: 2, stride: 16, of: { record: [{ name: 'n', at: 0, of: { uint: 8 } }, { name: 'called', at: 8, of: { text: 1 } }] } } };
  const parsed = (reads: unknown, others: unknown[] = [things]) => parseLenses({ machine: 't', root: 't', lenses: [{ name: 'l', target: { memory: 'm' }, at: 0, view: { record: fields, reads } }, ...others] }, design).lenses;
  const reads = { by: 'what', as: { meets: 'when {who} {what} it', ends: 'the game {what}' } };
  const [l, t] = parsed(reads);
  assert.deepEqual(l.view, { record: fields, reads });
  assert.deepEqual(decode(l, bytes), { what: 0x12, who: 0x34 }); // which bits it shows is as without them
  assert.deepEqual(encode(l, { what: 'meets', who: 'all' }, bytes), Uint8Array.from([1, 0, 0x56, 0x78]));
  assert.deepEqual(sentenceOf(reads.as.meets), [{ words: 'when ' }, { field: 'who' }, { words: ' ' }, { field: 'what' }, { words: ' it' }]);
  assert.throws(() => parsed({ by: 'who?', as: {} }), /reads\.by is not a field that is an enum/);
  assert.throws(() => parsed({ by: 'what', as: { meets: '{what} {whom}' } }), /names "whom", which is not a field/);
  assert.throws(() => parsed({ by: 'what', as: { meets: '{who}' } }), /does not name "what"/);
  assert.throws(() => parsed({ by: 'what', as: { meets: '{what} {what}' } }), /names a field twice/);
  assert.throws(() => parsed({ by: 'what', as: { flies: '{what}' } }), /not a symbol of "what"/);
  assert.throws(() => parsed({ by: 'what', as: { nothing: '{what}', meets: '{what}' } }), /has no text for "ends"/);
  assert.throws(() => parsed(reads, []), /picks from "things", which is not a lens/);
  assert.throws(() => parsed(reads, [{ ...things, view: { uint: 8 } }]), /picks from "things", whose view is not an array/);
  // What an element is called: its first text that is not blank.
  const elem = (t.view as Extract<Layout, { array: number }>).of;
  assert.equal(nameIn(elem, { n: 3, called: 'A' }), 'A');
  assert.equal(nameIn(elem, { n: 3, called: ' ' }), '');
  assert.equal(nameIn(elem, { n: 3, called: '\0' }), '');
  assert.equal(nameIn(kinds, 'meets'), '');
});

test('note: a note by its name, counted from the one given, and a rest', () => {
  const l = lensOn({ array: 4, stride: 8, of: { note: { uint: 8 }, above: 24 } });
  const tune = Uint8Array.from([0, 1, 37, 95]);
  assert.deepEqual(decode(l, tune), ['rest', 'C#1', 'C#4', 'B8']); // MIDI note 60 is C4
  assert.deepEqual(encode(l, ['A4', 'rest', 'C1', 'C#4'].map((n) => (n === 'C1' ? 'D1' : n)), tune), Uint8Array.from([45, 0, 2, 37]));
  assert.throws(() => encode(l, ['H4', 'rest', 'rest', 'rest'], tune), /H4/);
  assert.throws(() => encode(l, ['C1', 'rest', 'rest', 'rest'], tune), /C1/); // the note given is written as a rest
  for (let n = 0; n < 128; n++) assert.equal(noteOf(noteName(n)), n);
});

test('a part of a value is written as it is written with all the rest', () => {
  const l = lensOn({ record: [{ name: 'a', at: 0, of: { uint: 4 } }, { name: 'b', at: 8, of: { array: 3, stride: 8, of: { uint: 8 } } }] });
  for (const [part, value] of [[['a'], 7], [['b', 2], 99], [['b'], [1, 2, 3]]] as const) {
    assert.deepEqual(encodePart(l, [...part], value as never, bytes), encode(l, withValueAt(decode(l, bytes), [...part], value as never), bytes));
  }
  assert.throws(() => encodePart(l, ['b', 3], 1, bytes));
  assert.throws(() => encodePart(l, ['a'], 16, bytes), /16 is not a 4-bit number/);
});

test('encoding rejects values the lens cannot show', () => {
  const l = lensOn({ record: [{ name: 'a', at: 0, of: { uint: 4 } }, { name: 'b', at: 4, of: { array: 2, stride: 8, of: { uint: 8 } } }] });
  assert.throws(() => encode(l, { a: 16, b: [0, 0] }, bytes), /16 is not a 4-bit number/);
  assert.throws(() => encode(l, { a: 1, b: [0] }, bytes), /is not a list of 2 values/);
  assert.throws(() => encode(l, { a: 1 }, bytes), /lacks field "b"/);
  assert.throws(() => encode(l, { a: 1, b: [0, 0], c: 1 }, bytes), /has no field "c"/);
  assert.throws(() => encode(l, { a: '1', b: [0, 0] }, bytes), /is not a number/);
});

test('a lens reads every bit of its target at most once, and only bits inside it', () => {
  assert.throws(() => lensOn({ array: 2, stride: 4, of: { uint: 8 } }), /reads bit 4 twice/);
  assert.throws(() => lensOn({ uint: 8 }, 30), /reads bit 32, outside the 32 bits of memory:m/);
  assert.throws(() => lensOn({ uint: 8 }, 0, { memory: 'nothing' }), /no memory "nothing"/);
  assert.throws(() => lensOn({ enum: { uint: 2 }, names: { '4': 'X' } }), /code "4" that the layout cannot hold/);
  assert.throws(() => lensOn({ enum: { uint: 2 }, names: { '1': 'X', '2': 'X' } }), /a symbol twice/);
  assert.throws(() => lensOn({ uint: 54 }), /between 1 and 53/);
  assert.throws(() => lensOn({ uint: 8, extra: 1 }), /unknown field "extra"/);
});

test('parts of a value are read and replaced by path', () => {
  const v = { rows: [[1, 2], [3, 4]], name: 'x' };
  assert.equal(valueAt(v, ['rows', 1, 0]), 3);
  assert.deepEqual(withValueAt(v, ['rows', 1, 0], 9), { rows: [[1, 2], [9, 4]], name: 'x' });
  assert.deepEqual(v.rows[1], [3, 4]); // the original is unchanged
  assert.throws(() => valueAt(v, ['rows', 2]), /no part/);
  assert.throws(() => withValueAt(v, ['missing'], 1), /no part/);
});

test('rgb: a colour whose channels lie at given offsets, and arrays whose elements lie at listed offsets', () => {
  const bgr = lensOn({ rgb: 4, red: 0, green: 4, blue: 8 }); // ----BBBB GGGGRRRR, low byte first
  assert.equal(decode(bgr, Uint8Array.from([0x21, 0x03, 0, 0])), 0x123);
  assert.deepEqual(encode(bgr, 0xabc, bytes), Uint8Array.from([0xba, 0x3c, 0x56, 0x78]));
  assert.throws(() => lensOn({ rgb: 4, red: 0, green: 4 }), /not of all three/);
  assert.throws(() => lensOn({ rgb: 4, red: 0, green: 2, blue: 8 }), /reads bit 2 twice/);
  // Pixels of two to a byte, the left one in the high four bits.
  const nibbles = lensOn({ array: 4, offsets: [4, 0, 12, 8], of: { uint: 4 } });
  assert.deepEqual(decode(nibbles, bytes), [1, 2, 3, 4]);
  assert.throws(() => lensOn({ array: 4, offsets: [4, 0, 12], of: { uint: 4 } }), /not a list of 4 offsets/);
});

// A machine whose register `base` says where in memory `m` a table of two bytes starts, and how many of them.
const placed = inline('component t { mem m: u8[8]; reg base: u4; }', 't');
const placedLenses = (data: unknown) => parseLenses({ machine: 't', root: 't', lenses: [
  { name: 'base', target: { register: 'base' }, at: 0, view: { record: [{ name: 'place', at: 0, of: { uint: 2 } }, { name: 'count', at: 2, of: { uint: 2 } }] } },
  { name: 'table', target: { memory: 'm' }, at: { sum: [8, { lens: 'base', path: ['place'], times: 16 }] }, view: data },
] }, placed);

test('sums: a lens that another lens places and sizes is fixed in the contents before it is read', () => {
  const lenses = placedLenses({ array: { sum: [1, { lens: 'base', path: ['count'], times: 1 }] }, stride: 8, of: { uint: 8 } });
  const table = lenses.lenses[1];
  const m = Uint8Array.from([0, 1, 2, 3, 4, 5, 6, 7]);
  const at = (base: number) => fix(table, lenses, (k) => (k === 'register:base' ? Uint8Array.from([base]) : m));
  assert.throws(() => decode(table, m), /fix it in the contents first/);
  assert.deepEqual(decode(at(0), m), [1]); // place 0: from byte 1; count 0: one byte
  assert.deepEqual(decode(at(0b0110), m), [5, 6]); // place 2: from byte 5; count 1: two bytes
  assert.throws(() => at(0b1111), /reads bit 64, outside the 64 bits of memory:m here/);
  assert.deepEqual(placedBy(table, lenses), ['register:base']);
  // A mod through such a lens needs the fingerprint of what places it.
  const contents = new Map([['memory:m', m], ['register:base', Uint8Array.from([0b0001])]]);
  const edit = { lens: 'table', path: [0], value: 9 };
  assert.throws(() => applyMod({ format: MOD_FORMAT, machine: 't', base: { 'memory:m': fingerprint(m) }, edits: [edit] }, contents, lenses), /placed by register:base, which has no fingerprint/);
  const mod: Mod = { format: MOD_FORMAT, machine: 't', base: { 'memory:m': fingerprint(m), 'register:base': fingerprint(contents.get('register:base')!) }, edits: [edit] };
  assert.deepEqual(applyMod(mod, contents, lenses).contents.get('memory:m'), Uint8Array.from([0, 1, 2, 9, 4, 5, 6, 7]));
});

test('sums: a lens must fix when every number it names is 0, must not read what places it, and names only lenses without sums', () => {
  assert.throws(() => placedLenses({ array: 8, stride: 8, of: { uint: 8 } }), /reads bit 64, outside/);
  const same = inline('component t { mem m: u8[4]; }', 't');
  assert.throws(() => parseLenses({ machine: 't', root: 't', lenses: [
    { name: 'place', target: { memory: 'm' }, at: 0, view: { uint: 2 } },
    { name: 'data', target: { memory: 'm' }, at: { sum: [0, { lens: 'place', path: [], times: 8 }] }, view: { uint: 8 } },
  ] }, same), /reads bit 0, which places it/);
  assert.throws(() => parseLenses({ machine: 't', root: 't', lenses: [
    { name: 'a', target: { memory: 'm' }, at: { sum: [0] }, view: { uint: 2 } },
    { name: 'b', target: { memory: 'm' }, at: { sum: [8, { lens: 'a', path: [], times: 8 }] }, view: { uint: 8 } },
  ] }, same), /which is itself placed by sums/);
  assert.throws(() => parseLenses({ machine: 't', root: 't', lenses: [
    { name: 'a', target: { memory: 'm' }, at: 0, view: { text: 1 } },
    { name: 'b', target: { memory: 'm' }, at: { sum: [8, { lens: 'a', path: [], times: 8 }] }, view: { uint: 8 } },
  ] }, same), /shows no number there/);
});
