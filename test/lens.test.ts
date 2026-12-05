// Lenses (src/lens.ts): the lens laws for every lens of every machine, on generated inputs and on the original
// content that machines provide, and the meaning of each layout.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decode, elaborate, encode, generate, parseLenses, targetBytes, valueAt, withValueAt, type Lens, type Lenses } from '../src/index.ts';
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
  return { lenses, sizes: new Map(lenses.lenses.map((l) => [l.name, targetBytes(design, l.target)])) };
}

test('every lens of every machine keeps the lens laws on generated contents and values', () => {
  assert.ok(machinesWithLenses.length > 0);
  for (const dir of machinesWithLenses) {
    const { lenses, sizes } = lensesOf(dir);
    for (const lens of lenses.lenses) {
      const next = generator(0x1e45 + lens.name.length);
      for (let trial = 0; trial < 300; trial++) {
        // Four bytes of content from each number of the generator.
        const size = sizes.get(lens.name)!;
        const words = new Uint32Array(Math.ceil(size / 4));
        for (let i = 0; i < words.length; i++) words[i] = next();
        const content = new Uint8Array(words.buffer, 0, size);
        const value = generate(lens, next);
        const edited = encode(lens, value, content);
        const what = `${dir} lens "${lens.name}", trial ${trial}`;
        // Decoding what was just encoded gives back the edit.
        assert.deepEqual(decode(lens, edited), value, what);
        // Encoding an unchanged decoded value gives back the original bytes.
        assert.deepEqual(encode(lens, decode(lens, content), content), content, what);
        // An edit changes only what the lens shows: putting the old value back restores every byte.
        assert.deepEqual(encode(lens, decode(lens, content), edited), content, what);
      }
    }
  }
});

test('every lens keeps the lens laws on the original content its machine provides', () => {
  for (const dir of machinesWithLenses) {
    const { lenses } = lensesOf(dir);
    for (const [storage, file] of Object.entries(lenses.content)) {
      const content = new Uint8Array(readFileSync(join(root, 'machines', dir, file)));
      for (const lens of lenses.lenses.filter((l) => 'storage' in l.target && l.target.storage === storage)) {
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
