// Searching a running machine for the place of a value (src/search.ts): every form in which a machine can keep a number,
// what each look keeps, and the search on published games, where it ends at the place that the game's own source gives.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { elaborate, encodeAs, expressionOf, Machine, placeValue, Search, Session, sha256, setPlace, valueOf, withRules, type Design, type Form, type Source } from '../src/index.ts';
import { wasm } from '../src/wasm.ts';
import { nodeEnv } from './corpus.ts';
import { machineDesign } from './load.ts';
import { playTableTennis, tableTennisRom } from './table-tennis.ts';

const MACHINE: Source = { file: 'cells.ugm', text: `component cells {
  mem ram: u8[64];
  mem wide: u16[8];
  mem rom: u8[64];
  mem pixels: u24[4];
  reg lives: u6;
  reg long: u40;
  wire f: u1;
  host video screen(memory = pixels, width = 2, height = 2, frame = f);
  comb { f = 1; }
  tick { ram[63] = rom[0]; wide[7] = 0; pixels[0] = 0; lives = lives; long = long; }
}` };
const design = elaborate([MACHINE], 'cells');
const machine = (): Machine => new Machine(design);
const put = (m: Machine, mem: string, at: number, ...values: number[]): void => values.forEach((v, i) => m.setMemValue(m.memSlot(mem), at + i, BigInt(v)));
const left = (s: Search, m: Machine): string[] => s.list(m, 100).map((f) => `${expressionOf(f)} ${f.form.kind}`);

test('a value is found in every form in which bytes, words and registers keep it', () => {
  const m = machine();
  const s = new Search(design);
  put(m, 'ram', 3, 0x39, 0x30); // 12345 as a number, the low byte first
  put(m, 'ram', 8, 0x30, 0x39); // the high byte first
  put(m, 'ram', 12, 0x45, 0x23, 0x01); // decimal, low first
  put(m, 'ram', 20, 0x01, 0x23, 0x45);
  put(m, 'ram', 30, 1, 2, 3, 4, 5); // a digit in each byte
  put(m, 'ram', 40, 5, 4, 3, 2, 1);
  put(m, 'wide', 2, 12345);
  s.look(m, { is: 12345 });
  assert.deepEqual(left(s, m), [
    'cat(machine.ram[0x4], machine.ram[0x3]) number',
    'cat(machine.ram[0x8], machine.ram[0x9]) number',
    'cat(machine.ram[0xE], machine.ram[0xD], machine.ram[0xC]) decimal',
    'cat(machine.ram[0x14], machine.ram[0x15], machine.ram[0x16]) decimal',
    'cat(machine.ram[0x1E], machine.ram[0x1F], machine.ram[0x20], machine.ram[0x21], machine.ram[0x22]) digits',
    'cat(machine.ram[0x2C], machine.ram[0x2B], machine.ram[0x2A], machine.ram[0x29], machine.ram[0x28]) digits',
    'machine.wide[0x2] number',
  ]);
  assert.equal(s.count, 7);
});

test('a value of one element is one place, found in the fewest elements, and followed when it outgrows them', () => {
  const m = machine();
  for (let i = 0; i < 64; i++) put(m, 'ram', i, 200);
  put(m, 'ram', 10, 7, 0);
  m.setReg('lives', 7n);
  const s = new Search(design);
  s.look(m, { is: 7 });
  assert.deepEqual(left(s, m), ['machine.ram[0xA] number', 'machine.lives number']);
  put(m, 'ram', 10, 300 & 255, 300 >> 8);
  s.look(m, { is: 300 });
  assert.deepEqual(left(s, m), ['cat(machine.ram[0xB], machine.ram[0xA]) number']);
  put(m, 'ram', 10, 0, 0);
  s.look(m, { is: 5 });
  assert.equal(s.count, 0);
  assert.deepEqual(left(s, m), []);
});

test('a value that is not known as a number is followed by how it changes', () => {
  const m = machine();
  const s = new Search(design);
  put(m, 'ram', 5, 90);
  put(m, 'ram', 6, 90);
  s.look(m, null);
  assert.ok(s.count >= 64 + 8 + 1);
  put(m, 'ram', 5, 80);
  put(m, 'ram', 6, 95);
  s.look(m, { now: 'less' });
  put(m, 'ram', 9, 1);
  s.look(m, { now: 'same' });
  put(m, 'ram', 5, 85);
  s.look(m, { now: 'more' });
  assert.deepEqual(left(s, m).filter((x) => !x.startsWith('cat')), ['machine.ram[0x5] number']);
  s.look(m, { now: 'changed' });
  assert.equal(s.count, 0);
});

test('what the machine never writes, its pictures, and state wider than 32 bits are not searched', () => {
  const m = machine();
  for (let i = 0; i < 64; i++) put(m, 'ram', i, 1);
  for (let i = 0; i < 8; i++) put(m, 'wide', i, 1);
  put(m, 'rom', 0, 99);
  put(m, 'pixels', 0, 99);
  m.setReg('long', 99n);
  const s = new Search(design);
  s.look(m, { is: 99 });
  assert.equal(s.count, 0);
  assert.throws(() => new Search(design).look(m, { now: 'less' }), /the first look has none before it/);
});

test('a number below 0 is found as two\'s complement, and each form writes back what it reads', () => {
  const m = machine();
  put(m, 'ram', 1, 0xfe);
  const s = new Search(design);
  s.look(m, { is: -2 });
  assert.deepEqual(left(s, m), ['machine.ram[0x1] number']);
  const forms: [Form, number, number, bigint][] = [
    [{ kind: 'number', parts: 2, low: true }, 8, 0x1234, 0x1234n],
    [{ kind: 'number', parts: 2, low: false }, 8, 0x1234, 0x1234n],
    [{ kind: 'decimal', parts: 2, low: true }, 8, 1234, 0x1234n],
    [{ kind: 'digits', parts: 3, low: false }, 8, 407, 0x040007n],
    [{ kind: 'number', parts: 2, low: true }, 16, 70000, 70000n],
  ];
  for (const [form, width, value, bits] of forms) {
    assert.equal(encodeAs(form, width, value), bits);
    assert.equal(valueOf(form, width, bits), value);
  }
  assert.throws(() => encodeAs({ kind: 'decimal', parts: 1, low: true }, 8, 100), /100 does not fit in 8 bits as decimal digits/);
  assert.equal(valueOf({ kind: 'decimal', parts: 1, low: true }, 8, 0x1an), null);
});

test('a found place, named in rules, is the place that was found', () => {
  const m = machine();
  put(m, 'ram', 33, 0x07, 0x12);
  const s = new Search(design);
  s.look(m, { is: 1207 });
  const [f] = s.list(m, 1);
  const w = withRules([MACHINE], 'cells', `rules r { machine cells; at machine.f; place score = ${expressionOf(f)}; }`);
  const d = elaborate(w.sources, w.root);
  const x = new Machine(d);
  setPlace(x, d.places![0], encodeAs(f.form, f.width, 4321));
  assert.deepEqual([33, 34].map((i) => Number(x.memValue(x.memSlot('ram'), i))), [0x21, 0x43]);
  assert.equal(valueOf(f.form, f.width, placeValue(x, d.places![0])), 4321);
});

// Follows a value that the game shows, looking each time it changes, until one place is left.
function follow(design: Design, looks: { search: Search; seen: string[] }, s: Session, shown: number): void {
  looks.search.look(s.machine, { is: shown });
  looks.seen.push(looks.search.count === 1 ? expressionOf(looks.search.list(s.machine, 1)[0]) : String(looks.search.count));
}

test('on a published NES game, three looks at player 1\'s score leave the one place where the game\'s source keeps it', async () => {
  const nes = machineDesign('nes', 'nes');
  const looks = { search: new Search(nes), seen: [] as string[] };
  let score = -1;
  playTableTennis(nes, await tableTennisRom(), 1300, (s, frame) => {
    const ram = (i: number) => Number(s.machine.memValue(s.machine.memSlot('ram'), i));
    // What the picture shows once the table is shown (scroll_nmt is 0): the score.
    if (frame < 60 || ram(0x06) !== 0 || ram(0x17) === score) return;
    score = ram(0x17);
    follow(nes, looks, s, score);
  });
  assert.equal(score, 2);
  assert.equal(looks.seen.length, 3);
  assert.equal(looks.seen[2], 'machine.ram[0x17]');
});
