// The pictures that the Saturn's background chip makes (machines/saturn-vdp2) against Ymir's (checks/saturn-ymir.ts). Each unit is
// a kind of picture: its registers from a pseudo-random sequence, over a memory of noise in which every fifth stretch is empty. What
// is compared is every dot, in 24-bit colour, and the picture's size.
//
// Not compared, because Ymir has ways of its own there that nothing else supports (they are not set below): the order of the four
// cells of a character of 2,048 colours; columns that stand by themselves in characters of four cells; lines that zoom by themselves
// in groups; more than the first cell of a character repeated outside of a turned field; the colours of a line where colours have
// 24 bits; a coefficient that moves the turned field across, where it has 32 bits; and shadows on sprites of priority 0.

import { elaborate } from '../src/elaborate.ts';
import { wasm } from '../src/wasm.ts';
import { checkOf, sequence, type Comparison, type Next } from './saturn-ymir.ts';

const VRAM = 0x05e00000;
const CRAM = 0x05f00000;
const REGISTERS = 0x05f80000;
const FRAMES = 0x05c80000; // VDP1's picture
const VDP1 = 0x05d00000;

// The chip's memories and registers in a case: the sprites' picture is of 16-bit numbers, as the colours are.
class Scene {
  vram: Uint32Array;
  colours: Uint32Array;
  sprites = new Uint32Array(131072);
  registers = new Uint32Array(144);
  n: Next;
  // The fields that are read for, one behind the other.
  fields: number[] = [];

  constructor(n: Next) {
    this.n = n;
    this.vram = Uint32Array.from({ length: 131072 }, (_, i) => {
      const r = this.noise();
      return (i >> 3) % 5 === 0 ? 0 : (i >> 3) % 7 === 0 ? r & 0x0f0f00ff : r;
    });
    this.colours = Uint32Array.from({ length: 2048 }, () => n(65536));
    this.set(0x00, 0x8000).set(0x0e, 0x1300).set(0xae, 0x7ff0);
    for (let r = 0x10; r < 0x20; r += 2) this.set(r, 0xffff);
    for (const r of [0x78, 0x7c, 0x88, 0x8c]) this.set(r, 1);
  }

  noise(): number { return ((this.n(65536) << 16) | this.n(65536)) >>> 0; }
  get(r: number): number { return this.registers[r >> 1]; }
  set(r: number, v: number): this { this.registers[r >> 1] = v & 0xffff; return this; }
  add(r: number, v: number): this { return this.set(r, this.get(r) | v); }

  // What each of the four halves of the memory is read for in the eight parts of a dot's time.
  reads(halves: number[][]): this {
    halves.forEach((l, h) => {
      const a = [...l, ...Array<number>(8).fill(15)];
      this.set(0x10 + h * 4, (a[0] << 12) | (a[1] << 8) | (a[2] << 4) | a[3]).set(0x12 + h * 4, (a[4] << 12) | (a[5] << 8) | (a[6] << 4) | a[7]);
    });
    return this;
  }

  // One of the four fields that do not turn: where its map is, and where it stands.
  field(k: number): this {
    const { n } = this;
    this.set(0x30 + 2 * k, n(65536)).set(0x40 + 4 * k, n(65536) & 0x3f3f).set(0x42 + 4 * k, n(65536) & 0x3f3f);
    if (k < 2) return this.set(0x70 + 16 * k, n(2048)).set(0x72 + 16 * k, n(256) << 8).set(0x74 + 16 * k, n(2048)).set(0x76 + 16 * k, n(256) << 8);
    return this.set(0x88 + 4 * k, n(2048)).set(0x8a + 4 * k, n(2048));
  }

  // Gives the fields that are shown the reads that they need, with as few colours as there is time for.
  share(): void {
    if (this.fields.length === 0) return;
    const NEED = [1, 2, 4, 4, 8];
    const colours = (k: number): { shift: number; at: number; mask: number } => ({ shift: [4, 12, 1, 5][k], at: k < 2 ? 0x28 : 0x2a, mask: [7, 3, 1, 1][k] });
    const needs = (k: number): number => { const c = colours(k); return NEED[(this.get(c.at) >> c.shift) & c.mask]; };
    const fewest = (k: number): void => { const c = colours(k); this.set(c.at, this.get(c.at) & ~(c.mask << c.shift)); };
    const flat = (k: number): boolean => k < 2 && ((this.get(0x28) >> [1, 9][k]) & 1) !== 0;
    if (this.get(0) & 2) { // 640 dots a line: a dot's time has four parts
      const k = this.fields[0];
      if (needs(k) > (flat(k) ? 4 : 2)) fewest(k);
      const l = [flat(k) ? 4 + k : k, 4 + k, 4 + k, flat(k) ? 4 + k : 15];
      this.reads([l, l, l, l]);
      return;
    }
    // In which parts characters may be read when the map is read in part 0 to 3.
    const AFTER = [[0, 1, 2, 4, 5, 6, 7], [0, 1, 2, 3, 5, 6, 7], [0, 1, 2, 3, 6, 7], [0, 1, 2, 3, 7]];
    const l = Array<number>(8).fill(15);
    this.fields.forEach((k, i) => { if (!flat(k)) l[i] = k; });
    for (let i = this.fields.length - 1; i >= 0; i--) {
      const k = this.fields[i];
      const from = (flat(k) ? [0, 1, 2, 3, 4, 5, 6, 7] : AFTER[i]).filter((p) => l[p] === 15).reverse();
      if (needs(k) > from.length - i) fewest(k);
      for (const p of from.slice(0, needs(k))) l[p] = 4 + k;
    }
    this.reads([l, l, l, l]);
  }
}

type Kind = (s: Scene) => void;
const pick = <T>(s: Scene, list: readonly T[]): T => list[s.n(list.length)];
const SIZES = [0, 1, 3]; // the maps' sizes in pages

const oneField = (k: number, colours: (s: Scene) => number): Kind => (s) => {
  const { n } = s;
  s.fields = [k];
  s.set(0x20, (1 << k) | (n(2) << (8 + k))).field(k).set(k < 2 ? 0xf8 : 0xfa, (1 + n(7)) << (8 * (k & 1)));
  s.set(0x3a, pick(s, SIZES) << (2 * k)).set(0x3c, n(8) << (4 * k)).set(0xe4, n(8) << (4 * k)).set(k < 2 ? 0x28 : 0x2a, colours(s));
};
const field0 = oneField(0, (s) => s.n(2) | (s.n(3) << 4));
const field2 = oneField(2, (s) => s.n(4));
const field3 = oneField(3, (s) => s.n(4) << 4);
const flat0: Kind = (s) => {
  field0(s);
  s.set(0x28, 2 | (s.n(4) << 2) | (s.n(5) << 4)).set(0x3c, s.n(4)).set(0x2c, s.n(64));
};
const zoomed: Kind = (s) => {
  pick(s, [field0, flat0])(s);
  const across = 0x40 + s.n(0x1c0);
  const down = 0x40 + s.n(0x1c0);
  s.set(0x78, across >> 8).set(0x7a, (across & 255) << 8).set(0x7c, down >> 8).set(0x7e, (down & 255) << 8).set(0x98, 2);
};
const byLines: Kind = (s) => {
  const { n } = s;
  pick(s, [field0, flat0])(s);
  s.set(0x9a, (n(4) << 1) | (n(2) ? 8 : n(4) << 4)).set(0xa0, n(8)).set(0xa2, n(65536)).set(0x98, 2);
};
const byLinesAll: Kind = (s) => {
  field0(s);
  const down = 0x40 + s.n(0x1c0);
  s.set(0x9a, 14).set(0xa0, s.n(8)).set(0xa2, s.n(65536)).set(0x98, 2).set(0x7c, down >> 8).set(0x7e, (down & 255) << 8);
};
const blocks: Kind = (s) => { pick(s, [field0, flat0, zoomed, field2, field3])(s); s.set(0x22, 31 | (s.n(256) << 8)); };
const four: Kind = (s) => {
  const { n } = s;
  s.fields = [0, 1, 2, 3];
  for (const k of s.fields) s.field(k);
  s.set(0x20, 15 | (n(16) << 8)).set(0xf8, n(65536) & 0x707).set(0xfa, n(65536) & 0x707).set(0x28, n(65536) & 0x1111).set(0x2a, n(64) & 0x33);
  s.set(0xe4, n(65536) & 0x7777).set(0xea, n(1024)).set(0x24, n(32)).set(0x26, n(65536));
};
const mixed: Kind = (s) => {
  const { n } = s;
  four(s);
  s.set(0xec, n(32) | (n(4) << 8)).set(0xee, n(1024));
  for (const r of [0x108, 0x10a, 0x10e]) s.set(r, n(65536) & 0x1f1f);
};
const lineColour: Kind = (s) => { mixed(s); s.set(0xe8, s.n(64)).set(0xa8, (s.n(2) << 15) | s.n(8)).set(0xaa, s.n(65536)); };
const windows: Kind = (s) => {
  const { n } = s;
  mixed(s);
  s.set(0xd0, n(65536) & 0x8f8f).set(0xd2, n(65536) & 0x8f8f).set(0xd6, n(65536) & 0x8f00);
  for (const r of [0xc0, 0xc8]) {
    const [x, y] = [n(400), n(150)];
    s.set(r, x).set(r + 2, y).set(r + 4, x + n(400)).set(r + 6, y + n(100));
  }
};
const sprites: Kind = (s) => {
  const { n } = s;
  s.sprites = s.sprites.map((_, i) => ((i >> 2) % 3 ? n(65536) : (i >> 2) % 6 ? pick(s, [0x8000, 0x7fe, 0x87fe, 0x3fe, 0x1fe, 0x7e, 0x3e, 0xfe]) : 0));
  s.set(0xe0, n(16) | (n(2) << 5)).set(0xe6, n(8) << 4);
  for (let r = 0xf0; r < 0xf8; r += 2) s.set(r, n(65536) & 0x707);
};
const mixedSprites: Kind = (s) => {
  const { n } = s;
  mixed(s);
  sprites(s);
  s.set(0xe0, n(16) | (n(2) << 5) | (n(8) << 8) | (n(4) << 12)).set(0xec, n(128) | (n(4) << 8));
  for (let r = 0x100; r < 0x108; r += 2) s.set(r, n(65536) & 0x1f1f);
};

// The field that turns, with its two tables of 24 words.
const turned: Kind = (s) => {
  const { n } = s;
  s.set(0x0e, 0x13fe).set(0x20, 0x10 | (n(2) << 12)).set(0xfc, 1 + n(7)).set(0x38, n(65536)).set(0x2a, (n(2) << 8) | (n(5) << 12)).set(0xe6, n(8)).set(0x3e, n(8) | (n(8) << 4));
  for (let r = 0x50; r < 0x70; r += 2) s.set(r, n(65536) & 0x707);
  const at = 0x40000 + n(16) * 256;
  s.set(0xbc, at >> 17).set(0xbe, at >> 1);
  const slope = (): number => (n(0x30000) - 0x18000) & 0xfffc0;
  const place = (): number => n(0x1000000) & 0x1fffffc0;
  const step = (): number => (n(0x8000) - 0x4000) & 0x7ffc0;
  const point = (): number[] => [(n(0x4000) << 16) | n(0x4000), n(0x4000) << 16];
  for (const table of [at, at + 0x80]) {
    s.vram.set([
      place(), place(), n(0x400000) & 0x1fffffc0, step(), (0x10000 + n(0x2000)) & 0x7ffc0, 0x10000, step(),
      slope(), slope(), slope(), slope(), slope(), slope(), ...point(), ...point(),
      place(), place(), 0x8000 + n(0x18000), 0x8000 + n(0x18000), n(0x1000000), n(0x20000) & 0x3ffffc0, n(0x20000) & 0x3ffffc0,
    ], table >> 2);
  }
};
const withCoefficients: Kind = (s) => {
  const { n } = s;
  turned(s);
  const small = n(2);
  const half = (i: number): number => (n(13) ? 0 : 0x8000) | (0x3c0 + ((i * 3) & 0x7f));
  for (let i = 0; i < 0x8000; i++) s.vram[i] = small ? half(2 * i) * 65536 + half(2 * i + 1) : ((n(13) ? 0 : 0x80) | n(128)) * 0x1000000 + 0xf000 + ((i * 37) & 0x1fff);
  for (let i = 1024; i < 2048; i++) s.colours[i] = i & 1 ? s.vram[i >> 1] & 0xffff : s.vram[i >> 1] >>> 16;
  s.set(0xb4, 1 | (small << 1) | (n(3) << 2) | (n(2) << 4)).set(0xb6, n(2)).set(0xe8, n(2) << 4).set(0xec, n(2) << 4).set(0x10c, n(32));
  if (n(3) === 0) s.set(0x0e, 0x93ff);
  else {
    s.set(0x0e, 0x13f9).set(0x3e, 0).set(0x38, (n(2) << 15) | n(0x400)).set(0x2a, s.get(0x2a) & ~0x100);
    for (let r = 0x50; r < 0x70; r += 2) s.set(r, (n(65536) & 0x0f0f) | (s.get(0x38) ? 0x1010 : 0x0808));
  }
};

const KINDS: [string, Kind][] = [
  ['the colour behind all fields', (s) => { s.set(0xac, (s.n(2) << 15) | s.n(8)).set(0xae, s.n(65536)).set(0, 0x8000 | s.n(2) | (s.n(2) << 4)); }],
  ['the first field', field0],
  ['the first field in 32,768 and in 16,777,216 colours', oneField(0, (s) => s.n(2) | ((3 + s.n(2)) << 4))],
  ['the second field', oneField(1, (s) => (s.n(2) << 8) | (s.n(4) << 12))],
  ['the third field', field2],
  ['the fourth field', field3],
  ['a picture without characters', flat0],
  ['a picture without characters in the second field', (s) => { oneField(1, () => 0)(s); s.set(0x28, (2 | (s.n(4) << 2) | (s.n(4) << 4)) << 8).set(0x3c, s.n(4) << 4).set(0x2c, s.n(64) << 8); }],
  ['zoom', zoomed],
  ['lines that stand and zoom by themselves', byLines],
  ['lines whose place, row and zoom are all their own', byLinesAll],
  ['columns that stand by themselves', (s) => {
    field0(s);
    s.fields = [];
    s.set(0x28, s.get(0x28) & ~1).reads(Array<number[]>(4).fill([0, 12, 4, 4, 4, 4, 4, 4])).set(0x9a, 1).set(0x9c, s.n(8)).set(0x9e, s.n(65536));
  }],
  ['dots in blocks', blocks],
  ['dots in blocks, with lines by themselves', (s) => { byLinesAll(s); s.set(0x22, 31 | (s.n(256) << 8)); }],
  ['dots in blocks, 448 lines', (s) => { blocks(s); s.set(0, 0x80c0); }],
  ['four fields', four],
  ['fields that show through each other', mixed],
  ["a line's own colour", lineColour],
  ['three fields mixed', (s) => { pick(s, [lineColour, mixed])(s); s.set(0xec, s.n(64) | (s.n(4) << 8) | 0x400).set(0x0e, 0x300 | (s.n(3) << 12)); }],
  ['colours moved', (s) => { mixed(s); s.set(0x110, s.n(128)).set(0x112, s.n(128)); for (let r = 0x114; r < 0x120; r += 2) s.set(r, s.n(512)); }],
  ['the three forms of the colour memory', (s) => { mixed(s); s.set(0x0e, 0x300 | (s.n(3) << 12)); }],
  ['windows', windows],
  ['windows whose edges a table holds for each line', (s) => { windows(s); s.set(0xd8, 0x8000 | s.n(8)).set(0xda, s.n(65536)).set(0xdc, (s.n(2) << 15) | s.n(8)).set(0xde, s.n(65536)).set(0xc6, 300).set(0xc2, 0); }],
  ['sprites', sprites],
  ['sprites and fields mixed', mixedSprites],
  ['shadows', (s) => { mixedSprites(s); s.set(0xe2, s.n(64) | 0x100); for (let r = 0xf0; r < 0xf8; r += 2) s.add(r, 0x101); }],
  ['the window that sprites make', (s) => { mixedSprites(s); s.set(0xe0, (2 + s.n(6)) | 16).set(0xd0, s.n(65536) & 0xb0b0).set(0xd2, s.n(65536) & 0xb0b0).set(0xd4, s.n(65536) & 0x80b0).set(0xd6, s.n(65536) & 0xb000); }],
  ['640 dots a line', (s) => { pick(s, [field0, flat0, sprites, field2])(s); s.set(0, 0x8002 | s.n(2)); }],
  ['448 lines', (s) => { pick(s, [field0, flat0, byLines, field2, windows])(s); s.set(0, 0x80c0 | s.n(2)); }],
  ['a turned field', turned],
  ['a turned picture without characters', (s) => { turned(s); s.set(0x2a, 0x200 | (s.n(2) << 10) | (s.n(5) << 12)).set(0x3e, s.n(4)).set(0x2e, s.n(64)).set(0x3a, s.n(4) << 10); }],
  ['a turned field of another size, and what is outside of it', (s) => { turned(s); s.set(0x3a, (pick(s, SIZES) << 8) | (s.n(4) << 10)).set(0xb8, s.n(65536)); }],
  ['a field turned by a coefficient for each line or dot', withCoefficients],
  ['two turned fields in one, that share the picture', (s) => {
    const { n } = s;
    withCoefficients(s);
    s.set(0xb0, 1 + n(3)).set(0xb4, (n(65536) & 0x1d1d) | 1 | ((s.get(0xb4) & 2) * 0x101)).set(0xb6, n(65536) & 0x303);
    if ((s.get(0xb4) & 0x0c) === 0x0c) s.set(0xb4, s.get(0xb4) ^ 4);
    if ((s.get(0xb4) & 0xc00) === 0xc00) s.set(0xb4, s.get(0xb4) ^ 0x800);
    s.set(0x3a, ((pick(s, SIZES) | (n(4) << 2)) * 0x1100) & 0xff00).set(0xd6, 2 + n(2)).set(0xc0, 100).set(0xc4, 400).set(0xc6, 180).set(0xc2, 20);
  }],
  ['two turned fields, one behind the other', (s) => {
    const { n } = s;
    turned(s);
    s.set(0x20, 0x30).set(0xf8, 1 + n(7)).set(0x28, n(2) | (n(3) << 4)).set(0x30, n(65536)).set(0xb4, 0).set(0x3e, 0).set(0x34, 0);
    for (let r = 0x60; r < 0x70; r += 2) s.set(r, (n(65536) & 0x0f0f) | (s.get(0x30) >> 15 ? 0x3030 : 0x1818));
  }],
];
const CASES = 3;
const PER_LINE = 1820;

function sceneOf(unit: number, k: number): Scene {
  const s = new Scene(sequence(1 + unit * CASES + k));
  KINDS[unit][1](s);
  if ((s.get(0x28) & 0x73) === 0x21) s.set(0x28, s.get(0x28) & ~1);
  if ((s.get(0x28) & 0x3300) === 0x2100) s.set(0x28, s.get(0x28) & ~0x100);
  if ((s.get(0x2a) & 0x7300) === 0x2100) s.set(0x2a, s.get(0x2a) & ~0x100);
  if ((s.get(0x3a) & 0xc00) === 0x400 || (s.get(0x3a) & 0xc000) === 0x4000) s.set(0x2a, s.get(0x2a) & ~0x100);
  if (s.get(0x0e) & 0x2000) s.set(0xe8, 0);
  s.share();
  return s;
}

export const saturnVdp2: Comparison = {
  id: 'saturn-vdp2-ymir',
  machine: 'saturn-vdp2',
  unit: 'kind of picture',
  units: KINDS.map(([name]) => name),
  cases: CASES,
  files: ['machines/saturn-vdp2/saturn-vdp2.ugm'],
  orders(unit, k) {
    const s = sceneOf(unit, k);
    const mode = [1, REGISTERS + 0x0e, 1, s.get(0x0e)];
    // The sprites' picture is written into the one that is drawn, which then takes the place of the one that is shown.
    return [7, VRAM, s.vram.length, ...s.vram, ...mode, 1, CRAM, 2048, ...s.colours,
      1, VDP1, 3, 0, 0, 0, 1, FRAMES, s.sprites.length, ...s.sprites, 2, 1, 1, VDP1 + 2, 1, 3, 2, 2, 1, VDP1 + 2, 1, 2,
      ...[...s.registers].flatMap((v, i) => (i < 1 || i > 5 ? [1, REGISTERS + i * 2, 1, v] : [])), 2, 3, 3];
  },
  // Ymir has red in the lowest bits.
  judged: (answer) => answer.map((v, i) => (i < 2 ? v : ((v & 0xff) << 16) | (v & 0xff00) | ((v >>> 16) & 0xff))),
  runner(sources) {
    const m = wasm(elaborate(sources, 'saturn_vdp2'));
    m.setInput('clocks', 16n);
    return (unit, k) => {
      const s = sceneOf(unit, k);
      m.writeMemory(m.memSlot('vram'), s.vram);
      // In the form with two copies of 1,024 colours, what was written last counts.
      if ((s.get(0x0e) & 0x3000) === 0) s.colours.copyWithin(0, 1024);
      m.writeMemory(m.memSlot('cram'), s.colours);
      m.writeMemory(m.memSlot('sprites'), s.sprites);
      m.writeMemory(m.memSlot('regs'), s.registers);
      m.run(Math.ceil((PER_LINE * 263) / 16) * 3, [], () => false);
      m.settle();
      const size = [m.signalNumber(m.signalSlot('columns')), m.signalNumber(m.signalSlot('rows'))];
      const dots = new Uint32Array(360448);
      m.copyMemory(m.memSlot('picture'), dots);
      return [...size, ...dots.subarray(0, size[0] * size[1])];
    };
  },
  saw: [
    '4f1597f1f294838f', '09eaefa30c06abc2', '24b96fd867026d4b', 'fcdafcacb562704d', 'b55a8a2920085e35', '3b1ee77b48196aa3',
    '9ad06724d72f558a', 'c63b93a87e39cf3b', '5648709eab0613bd', '0c8cca78f128bb0b', '486a9aca0b7f92cf', 'a43edb502fe4890e',
    'e69df27a6772cd3c', '878200d2df5e8518', 'a69729d3282d2b79', 'c761c0f018ed56c1', '593777d224e89f90', '5ca42e8570bc5f4e',
    '60626702a6637f78', '9fed9b4a8f13dcd0', 'ab36ed30b009f349', 'cb8be3851cfa977e', '47c461d031534484', 'e991dc02bc7939f9',
    '94db8f08954bd073', '95c0827a67f35aa4', 'a105731d2f2ec714', '46b4c94215baa579', 'fa9f4648c9f44fd5', '02714849542c4680',
    '27fedd15f5527a56', '21be495519284246', '5a672cdd45a56a90', '4f0d5b53107708e0', 'a645f967c7bc988f',
  ],
};
export const saturnVdp2Ymir = checkOf(saturnVdp2);
