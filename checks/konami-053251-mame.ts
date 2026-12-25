// Konami's boards of Punk Shot, Lightning Fighters, Bells & Whistles and Thunder Cross II (machines/konami-053251) against MAME's own driver for them, as checks/mame-board.ts compares a board: programs of
// UGM's own for the 68000 and the Z80, with sprites, tiles, colours and sounds that UGM makes.

import { abs, an, Asm68k, d, imm, ind, post } from './asm68k.ts';
import { pictureRom, player } from './konami-tmnt-mame.ts';
import { checkOf, extent, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import { random } from './m68k-blanks.ts';
import { pause, type Row } from './nemesis-mame.ts';
import { assembleZ80 } from './z80asm.ts';
import type { GameSet, Sets } from '../web/sets.ts';

const z80 = (source: string): Uint8Array => assembleZ80(new Map([['p.asm', source]]), 'p.asm').memory.slice(0, 0x8000);

// Where a board has what. `tiles` has an address line without a wire but where `whole`; `calls`: what is written where for the Z80's interrupt; `shows`: the bit of `register` that gives the tiles' ROM; `opm` to `urgent`: the Z80's.
type Map = {
  ram: number; colours: number; tiles: number; whole?: true; register: number; shows: number; calls: [number, number][]; ports: number; order: number; inputs: number[]; level: number;
  registers?: number; figures?: number; objects?: number; zooms?: number; touch?: number; pins?: number; says?: [number, number];
  soundRam: number; opm: number; player: number; urgent?: number;
};
const MAPS: Record<string, Map> = {
  punk_shot: {
    ram: 0x80000, colours: 0x90000, tiles: 0x100000, register: 0xa0020, shows: 8, calls: [[0xa0020, 4], [0xa0020, 0]], ports: 0xa0040, order: 0xa0060, inputs: [0xa0000, 0xa0002, 0xa0004, 0xa0006], level: 4,
    registers: 0x110000, figures: 0x110400, soundRam: 0xf000, opm: 0xf800, player: 0xfc00, urgent: 0xfa00,
  },
  lightning_fighters: {
    ram: 0x90000, colours: 0x80000, tiles: 0x100000, register: 0xa0018, shows: 8, calls: [[0xa0018, 0], [0xa0018, 4]], ports: 0xa0020, order: 0xe0000, inputs: [0xa0000, 0xa0002, 0xa0004, 0xa0006, 0xa0008, 0xa0010], level: 5,
    objects: 0xb0000, zooms: 0xc0000, soundRam: 0x8000, opm: 0xa000, player: 0xc000,
  },
  bells_and_whistles: {
    ram: 0x204000, colours: 0x400000, tiles: 0x180000, whole: true, register: 0x700300, shows: 8, calls: [[0x780604, 0]], ports: 0x780600, order: 0x780700, inputs: [0x700000, 0x700002, 0x700004, 0x700006], level: 4,
    objects: 0x300000, zooms: 0x680000, touch: 0x500000, pins: 0x700200, says: [0x700006, 0], soundRam: 0xf000, opm: 0xf800, player: 0xfa00, urgent: 0xfc00,
  },
  thunder_cross_ii: {
    ram: 0x100000, colours: 0x200000, tiles: 0x600000, register: 0x500100, shows: 0x40, calls: [[0x500100, 0], [0x500100, 0x20]], ports: 0x400000, order: 0x300000, inputs: [0x500200, 0x500202], level: 4,
    registers: 0x700000, figures: 0x700400, touch: 0x500000, pins: 0x500100, says: [0x500202, 8], soundRam: 0xf000, opm: 0xf800, player: 0xfc00, urgent: 0xfa00,
  },
};

// The address of a byte of the 052109's memory. A byte of its second 8 KiB is an odd one, which only the write of a byte reaches.
const tile = (m: Map, at: number): number => m.tiles + (m.whole ? (at & 0x1fff) << 1 : ((at & 0x1800) << 2) + ((at & 0x7ff) << 1)) + (at >> 13);

// What the 68000 does, one thing after another: up to the first `ends` with its interrupt off, and then in each vertical blank up to the next.
class Orders {
  readonly words: number[] = [];
  private readonly m: Map;
  constructor(m: Map) { this.m = m; this.copy(m.colours, Array(0x800).fill(0)); } // MAME shows other colours until all are written
  private op(kind: number, at: number, ...more: number[]): this { this.words.push(kind, at >>> 16, at & 0xffff, ...more); return this; }
  put(at: number, word: number): this { return this.op(1, at, word & 0xffff); }
  putByte(at: number, byte: number): this { return this.op(2, at, byte & 0xff); }
  get(at: number): this { return this.op(3, at); }
  getByte(at: number): this { return this.op(4, at); }
  copy(at: number, words: number[]): this { return this.op(5, at, words.length - 1, ...words); }
  // Bytes, each as a word's lower half, for every second address.
  copyBytes(at: number, bytes: number[]): this { return this.op(6, at, bytes.length - 1, ...bytes); }
  wait(cycles: number): this { return this.op(7, Math.ceil(cycles / 10)); }
  ends(): this { return this.op(0, 0); }
  tile(at: number, byte: number): this { return this.putByte(tile(this.m, at), byte); }
}

function programOf(set: GameSet, m: Map, orders: Orders, r: (n: number) => number): Uint8Array {
  const out = Uint8Array.from({ length: extent(set, 'maincpu') }, () => r(256)); // so that no two ROMs are alike
  const a = new Asm68k(0);
  const { ram } = m, control = tile(m, 0x1d00);
  a.dcl(ram + 0x800, 'start');
  for (let v = 2; v < 64; v++) a.dcl(v === 24 + m.level ? 'blank' : 'stuck');
  a.label('stuck').b('ra', 'stuck');
  a.label('start').moveToSr(imm(0x2700)).move('l', imm(ram + 0x1000), abs(ram + 4)).move('l', imm('orders'), abs(ram)).b('sr', 'run');
  a.move('w', imm(0x400), abs(control)).label('wait').stop(0x2000).b('ra', 'wait');
  a.label('blank').push().move('w', imm(0), abs(control)).move('w', imm(0x400), abs(control)).b('sr', 'run').pop().rte();
  a.label('run').move('l', abs(ram), an(0)).move('l', abs(ram + 4), an(2));
  a.label('next').move('w', post(0), d(0)).move('l', post(0), an(1)).tst('w', d(0)).b('eq', 'over');
  a.subq('w', 1, d(0)).b('ne', 'op2').move('w', post(0), ind(1)).b('ra', 'next');
  a.label('op2').subq('w', 1, d(0)).b('ne', 'op3').move('w', post(0), d(1)).move('b', d(1), ind(1)).b('ra', 'next');
  a.label('op3').subq('w', 1, d(0)).b('ne', 'op4').move('w', ind(1), post(2)).b('ra', 'next');
  a.label('op4').subq('w', 1, d(0)).b('ne', 'op5').moveq(0, 1).move('b', ind(1), d(1)).move('w', d(1), post(2)).b('ra', 'next');
  a.label('op5').subq('w', 1, d(0)).b('ne', 'op6').move('w', post(0), d(1)).label('copy').move('w', post(0), post(1)).db('f', 1, 'copy').b('ra', 'next');
  a.label('op6').subq('w', 1, d(0)).b('ne', 'op7').move('w', post(0), d(1)).label('bytes').move('w', post(0), d(0)).move('b', d(0), ind(1)).addq('l', 2, an(1)).db('f', 1, 'bytes').b('ra', 'next');
  a.label('op7').move('w', an(1), d(1)).label('while').db('f', 1, 'while').b('ra', 'next');
  a.label('over').move('l', an(0), abs(ram)).move('l', an(2), abs(ram + 4)).rts();
  a.label('orders').dcw(...orders.words);
  for (let k = 0; k < 64; k++) a.dcw(0, 0, 0);
  const code = a.bytes();
  if (code.length > out.length) throw new Error(`${set.name}: the program has ${code.length} bytes`);
  out.set(code);
  return out;
}

const silent = (m: Map): Uint8Array => z80(`
        org 0
        di
        ld sp, ${m.soundRam + 0x80}
here    jr here
        org 066h
        retn
`);

// A sprite of the 051960, as its 8 bytes, and of the 053245, as its 8 words.
const small = (r: (n: number) => number): number[] => {
  const down = r(4) === 0 ? r(512) : 20 + r(220), across = r(4) === 0 ? r(512) : 80 + r(340);
  const zoom = (): number => (r(2) === 0 ? 0 : r(64) << 2) | r(2) << 1;
  return [(r(8) === 0 ? 0 : 0x80) | r(128), r(256), r(256), r(256), zoom() | down >> 8, down & 255, zoom() | across >> 8, across & 255];
};
const large = (r: (n: number) => number): number[] => {
  // 40 hexadecimal is as the ROM has it, and more is smaller.
  const zoom = (): number => [0x40, 0x40, 0x40, 0x20 + r(0x40), 0x20 + r(0x100), 0x18 + r(16), r(64) === 0 ? r(16) : 0x80, r(0x2800)][r(8)];
  const place = (at: number): number => (r(4) === 0 ? r(65536) : at & 0x3ff | r(64) << 10);
  return [
    (r(8) === 0 ? 0 : 0x8000) | r(8) << 12 | (r(3) === 0 ? r(16) : r(2) | r(2) << 2) << 8 | r(256), r(65536), place(-r(230) - 20), place(r(360) - 10), zoom(), zoom(),
    r(3) === 0 ? r(1024) : r(256), r(65536),
  ];
};
const pairs = (b: number[]): number[] => b.flatMap((v, i) => (i % 2 ? [] : [(v << 8) | b[i + 1]]));

// Puts sprite n where the 68000 has it.
function sprite(o: Orders, m: Map, n: number, r: (n: number) => number): void {
  if (m.figures) o.copy(m.figures + 8 * n, pairs(small(r)));
  else large(r).forEach((w, i) => o.put(m.objects! + (n << 7) + (i << 2), w));
}

// Pictures: tiles, sprites, scrolls of each kind, shadows, what lies in front, and the picture turned around, others of each after each picture.
function picture(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed), set = setOf(all, name), m = MAPS[set.root], o = new Orders(m);
  const some = (n: number, below: number): number[] => Array.from({ length: n }, () => r(below));
  for (let k = 0; k < 3; k++) { o.copy(tile(m, k * 0x800), some(0x800, 65536)); o.copyBytes(tile(m, 0x2000 + k * 0x800), some(0x800, 256)); }
  o.copy(tile(m, 0x1800), some(0x400, 65536));
  o.copyBytes(tile(m, 0x3800), some(0x400, 256));
  for (let n = 0; n < 128; n++) sprite(o, m, n, r);
  for (const [at, v] of [[0x1c00, r(2) * 0x40], [0x1c80, 0], [0x1d00, 0], [0x1d80, r(256)], [0x1f00, r(256)], [0x1e80, 6]]) o.tile(at, v);
  if (m.registers) o.copy(m.registers, [0, 0, 0, 0]); else for (let k = 0; k < 8; k++) o.put(m.zooms! + 4 * k, 0);
  o.ends();
  const MODES = [0x00, 0x03, 0x02, 0x04, 0x18, 0x10, 0x20, 0x1b, 0x12, 0x24, 0x01, 0x07];
  for (let k = 0; k < frames; k++) {
    const turned = k % 8 >= 6 ? 1 : 0, flip = r(4) * 2;
    if (k < 4) o.copy(m.colours + k * 0x400, some(0x200, 65536));
    // How far to the back each source lies: near the sprites' four, and some as far as others.
    for (let n = 0; n < 5; n++) if (k === 0 || r(2)) o.put(m.order + 2 * n, 30 + r(4) * 8 + r(4));
    o.put(m.order + 18, r(64)).put(m.order + 20, r(64));
    if (m.whole) o.put(m.register, r(2) << 7);
    // MAME makes the tiles anew when bits 2..1 of 1E80 change, and not when 1C00 does.
    for (const [at, v] of [
      [0x1c80, MODES[k % MODES.length]], [0x1c00, r(2) * 0x40], [0x1e80, flip ^ 2 | turned], [0x1e80, flip | turned], [r(2) ? 0x1d80 : 0x1f00, r(256)], [0x180c, r(256)], [0x1a00, r(256)], [0x1a01, r(256)],
      [0x380c, r(256)], [0x3a00, r(256)], [0x3a01, r(256)],
    ]) o.tile(at, v);
    for (let n = 0; n < 12; n++) o.tile(r(0x1800), r(256)).tile(0x2000 + r(0x1800), r(256));
    for (let n = 0; n < 6; n++) sprite(o, m, r(128), r);
    if (m.registers) o.put(m.registers, turned << 11 | [0, 0, 0, 1, 2, 4, 3][r(7)]);
    else {
      const [across, down] = [0, 1].map(() => (r(3) === 0 ? r(65536) : r(16)));
      o.put(m.zooms!, across).put(m.zooms! + 4, down).put(m.zooms! + 8, (turned ? r(4) : 0) | r(256) << 8);
      // The chip copies the sprites when this is written or read; in some pictures it does not.
      if (k % 5 === 1) o.get(m.zooms! + 12); else if (k % 5 !== 3) o.put(m.zooms! + 12, r(65536));
    }
    o.ends();
  }
  return {
    name: `pictures, ${name}`, set: name, frames, held: [],
    storages: { maincpu: programOf(set, m, o, r), soundcpu: silent(m), tiles: pictureRom(extent(set, 'tiles'), r, 8), sprites: pictureRom(extent(set, 'sprites'), r, 32) },
  };
}

// The Z80 first allows the interrupt that cannot be masked again and again, which keeps how far it had counted when it came. Then at each order it keeps what the 68000 wrote, answers, plays a few bytes and keeps
// which voices play for a while, reads the samples' ROM, and allows that interrupt, which is counted.
const ordersOf = (m: Map): Uint8Array => z80(`
        org 0
        di
        ld sp, ${m.soundRam + 0x80}
        im 1
        ld hl, ${m.soundRam + 0x100}
        ld de, ${m.soundRam + 0x600}
        ld b, 0
        jr begin
        org 038h
        jp order
        org 066h
        push af
        ld a, b
        ld (de), a
        inc de
        pop af
        retn
begin   ld c, 128
again   ld b, 0
        ${m.urgent ? `ld (${m.urgent}), a` : 'nop'}
${'        inc b\n'.repeat(27)}${pause(200)}
        dec c
        jr nz, again
        ld b, 0EEh
        ld a, 3
        ld (${m.player + 0x2f}), a
        xor a
        ld (${m.player + 0x10}), a
        ld a, 0Eh
        ld (${m.player + 0x11}), a
        ei
here    halt
        jr here
order   push af
        ${m.urgent ? `ld (${m.urgent}), a` : 'nop'}
        ld a, (${m.player})
        ld (hl), a
        inc hl
        ld (${m.player + 2}), a
        ld (${m.player + 0x0c}), a
        and 15
        ld (${m.player + 0x12}), a
        ld a, (${m.player + 1})
        ld (hl), a
        inc hl
        cpl
        ld (${m.player + 3}), a
        ld (${m.player + 0x0d}), a
        ld a, 0
        ld (${m.player + 0x28}), a
        ld a, 2
        ld (${m.player + 0x28}), a
${pause(200)}${`        ld a, (${m.player + 0x29})
        ld (hl), a
        inc hl
${pause(486)}`.repeat(8)}${`        ld a, (${m.player + 0x2e})
        ld (hl), a
        inc hl
`.repeat(3)}
        pop af
        ei
        ret
`);

// The boards' reads and writes other than pictures: the settings first; then in each vertical blank the 68000 writes to every memory, gives the Z80 an order, and reads the memories, the ROMs through the chips, and the
// controls, which change with every frame.
function busRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed), set = setOf(all, name), m = MAPS[set.root], o = new Orders(m);
  if (m.registers) o.put(m.registers, 0); else for (let k = 0; k < 8; k++) o.put(m.zooms! + 4 * k, 0);
  if (m.pins && m.says) {
    const [out] = m.says;
    const pins = (cs: number, clk: number, di: number): Orders => o.put(m.pins!, di | cs << 1 | clk << 2);
    const send = (value: number, bits: number): void => { for (let k = bits - 1; k >= 0; k--) { const b = (value >> k) & 1; pins(1, 0, b); pins(1, 1, b); } };
    const start = (what: number, at: number): void => { pins(0, 0, 0); pins(1, 0, 0); o.get(out); send(0x800 | (what << 9) | at, 12); };
    const read = (at: number): void => { start(2, at); o.get(out); for (let k = 0; k < 8; k++) { pins(1, 0, 0); pins(1, 1, 0); o.get(out); } };
    const mhz = set.root === 'bells_and_whistles' ? 16 : 12;
    const done = (microseconds: number): void => { pins(0, 0, 0); pins(1, 0, 0); o.get(out).wait(microseconds * 0.8 * mhz).get(out).wait(microseconds * 0.4 * mhz).get(out); };
    const write = (what: number, at: number, byte: number): void => { start(what, at); send(byte, 8); done(1750); };
    for (let n = 0; n < 4; n++) read(r(128));
    write(1, 5, r(256)); read(5);
    start(0, 0x180);
    for (const [what, at] of [[1, 5], [3, 9], [1, 127], [1, 0x24]]) { write(what, at, r(256)); read(at & 127); }
    start(0, 0x100); done(8000); read(127); read(3);
    write(1, 1, r(256)); start(0, 0); write(1, 1, r(256)); read(1);
  }
  const shades = m.colours + 0xe00; // which nothing shown has
  const memory = [m.ram + 0x3f00, shades, m.colours + 0xff0, ...(m.figures ? [m.figures, m.figures + 0x3f0] : [m.objects!, m.objects! + 0x10, m.objects! + 0x62, m.objects! + 0x3ff0])];
  const chip = [0, 0x7f0, 0x800, 0x1000, 0x1780, 0x2000, 0x27f0, 0x3000, 0x3780];
  o.ends();
  for (let k = 0; k < frames; k++) {
    // What the Z80 answered.
    o.get(m.ports).get(m.ports + 2);
    for (const at of memory) o.put(at + 2 * r(8), r(65536)).putByte(at + r(16), r(256)).get(at + 2 * r(8)).getByte(at + r(16));
    for (const at of chip) o.tile(at + r(16), r(256)).getByte(tile(m, at + r(16)));
    o.get(tile(m, 0x800)).get(0x100 + 2 * r(0x1000)).getByte(r(0x2000));
    for (const at of [0x1e00, 0x1d80, 0x1f00]) o.tile(at, r(256));
    o.put(m.register, m.shows | (m.whole ? r(2) << 7 : 0));
    for (let n = 0; n < 6; n++) o.getByte(tile(m, r(0x4000)));
    o.get(tile(m, r(0x1800))).put(m.register, 0);
    if (m.registers) {
      o.put(m.registers + 2, r(65536)).put(m.registers + 4, r(65536)).put(m.registers, 0x2000 | r(256));
      for (const at of [m.figures! + 0x5a, m.registers + 4, m.registers + 6, m.figures! + 0x2a4, m.registers + 6]) o.get(at);
      o.getByte(m.figures! + r(0x400)).getByte(m.registers + 5).put(m.registers, 0).get(m.registers).get(m.registers + 4).get(m.figures! + 2 * r(0x200));
    } else {
      o.put(m.zooms! + 16, r(65536)).put(m.zooms! + 20, r(65536)).get(m.zooms! + 24).put(m.zooms! + 8, 0x10 | r(256) << 8);
      o.get(m.zooms! + 24).get(m.zooms! + 26).get(m.zooms! + 28).getByte(m.zooms! + 29).get(m.zooms! + 16).put(m.zooms! + 8, 0);
    }
    if (m.touch) for (let n = 0; n < 4; n++) {
      const set24 = (at: number, v: number): void => { for (let i = 0; i < 3; i++) o.put(m.touch! + 2 * (at + i), (v >> (16 - 8 * i)) & 255); };
      const [x, y] = [r(1 << 24), r(1 << 24)], near = (v: number): number => (v + [r(256) - 128, r(1024) - 512, r(4096) - 2048][r(3)]) & 0xffffff;
      set24(1, x); set24(9, y); set24(0x15, near(x)); set24(0x11, near(y));
      for (const at of [4, 6, 7, 0xc, 0xe, 0xf]) if (r(3)) o.put(m.touch + 2 * at, r(256));
      o.get(m.touch + 0x30).get(m.touch + 2 * r(0x18));
    }
    for (const at of m.inputs) o.get(at);
    o.getByte(m.inputs[0]).getByte(m.inputs[1] + 1).get(m.inputs[m.inputs.length - 1]);
    o.put(m.ports, r(256)).put(m.ports + 2, r(256));
    for (const [at, v] of m.calls) o.put(at, v);
    o.ends();
  }
  const bytes = (storage: string): Uint8Array => Uint8Array.from({ length: extent(set, storage) }, () => r(256));
  return {
    name: `the bus, ${name}`, set: name, frames, held: Array.from({ length: frames }, (_, k) => Array.from({ length: 4 }, () => (k === 0 ? 0 : r(65536) & 0x9fff))),
    storages: { maincpu: programOf(set, m, o, r), soundcpu: ordersOf(m), tiles: bytes('tiles'), sprites: bytes('sprites'), samples: bytes('samples'), ...(m.pins ? { eeprom: bytes('eeprom') } : {}) },
  };
}

// The YM2151 or the 053260 of a board, at random, while the other is silent.
function soundRun(all: Sets, name: string, part: 'YM2151' | '053260', seed: number, frames: number, right?: true): BoardRun {
  const r = random(seed), set = setOf(all, name), m = MAPS[set.root], unit = 128;
  // MAME's recording has the first 20 ms twice or not at all, so nothing is heard in them.
  const rows: Row[] = [[m.soundRam, 0, Math.ceil((3579545 * 0.026) / unit)]];
  const limit = Math.floor((frames * 0.0165 * 3579545) / unit);
  const length = (): number => rows.reduce((n, [, , wait]) => n + wait + 1, 0);
  const storages: Record<string, Uint8Array> = {};
  if (part === 'YM2151') {
    const write = (register: number, value: number, wait = 1): void => { rows.push([m.opm, register, 1], [m.opm + 1, value, wait]); };
    for (let c = 0; c < 8; c++) { write(0x20 + c, r(4) * 0x40 | r(64)); write(0x28 + c, r(128)); write(0x30 + c, r(256)); }
    for (let o = 0; o < 32; o++) { write(0x40 + o, r(128)); write(0x60 + o, 24 + r(60)); write(0x80 + o, 0x10 + r(16) + r(4) * 64); write(0xa0 + o, r(32)); write(0xc0 + o, r(32)); write(0xe0 + o, r(256)); }
    while (length() < limit) write(8, (r(3) === 0 ? 0 : r(16) << 3) | r(8), 1 + r(40));
  } else {
    storages.samples = Uint8Array.from({ length: extent(set, 'samples') }, () => r(256));
    const write = (register: number, value: number, wait = 1): void => { rows.push([m.player + register, value, wait]); };
    write(0x2f, 6); write(0x2c, r(64)); write(0x2d, r(64));
    let keys = 0;
    while (length() < limit) {
      const v = r(4);
      const speed = r(4) === 0 ? 0xf80 + r(128) : r(4096), bytes = r(3) === 0 ? r(65536) : r(400);
      [speed & 255, speed >> 8, bytes & 255, bytes >> 8, r(256), r(256), r(256), r(256)].forEach((x, i) => write(8 + 8 * v + i, x));
      write(0x2a, r(256));
      write(0x28, (keys &= ~(1 << v)) | r(16) << 4);
      write(0x28, (keys |= 1 << v) | r(16) << 4, 1 + r(60));
      if (r(4) === 0) write(0x2c + r(2), r(64), 1 + r(20));
      if (r(12) === 0) { write(0x2f, 4, 1 + r(20)); write(0x2f, 6); }
    }
  }
  const o = new Orders(m);
  o.ends();
  return {
    name: `the ${part}${right ? ', right' : ''}, ${name}`, set: name, frames, held: [],
    storages: { maincpu: programOf(set, m, o, r), soundcpu: player(rows, unit, 100, m.soundRam + 0x80, m.urgent ? `        ld a, 0\n        ld (${m.urgent}), a` : '        nop'), ...storages },
    sound: { of: part, rate: 55930, samples: Math.floor(55930 * frames * 0.016) - 4, skip: 4, ...(right ? { right } : {}), ...(set.name === 'punkshot' && part === '053260' ? { steps: { zero: 0, size: 32 } } : {}) },
  };
}

// MAME's sample from the board's signals: each chip's as a share of 1, times how loud the board makes it.
function soundOf(set: GameSet, of: string, right?: boolean): ReturnType<NonNullable<BoardCheck['sound']>> {
  const f = Math.fround;
  const whole = (v: number): number => Math.trunc(Math.max(-1, Math.min(1, v)) * 32767);
  const share = (v: number): number => f((v === 32767 ? 32768 : v) / 32768); // as loud as it can be is a whole in MAME
  const swapped = set.root === 'bells_and_whistles';
  const [music, samples] = ({ punk_shot: [1, 0.7], lightning_fighters: [1, 0.7], bells_and_whistles: [0.7, 0.5], thunder_cross_ii: [0.25, 0.5] } as Record<string, [number, number]>)[set.root];
  const first = of === 'YM2151' ? 1 : 0;
  const chip = of === 'YM2151' ? 'board.opm' : 'board.player', loud = f(of === 'YM2151' ? music : samples), strobe = of === 'YM2151' ? 'board.opm.step' : 'board.player.strobe';
  if (set.root === 'punk_shot') return { first, strobe, signals: [`${chip}.left`, `${chip}.right`], mix: ([l, r]) => whole(f(f(share(l) * loud) + f(share(r) * loud))) };
  return { first, strobe, signals: [`${chip}.${(right ?? false) !== (swapped && of !== 'YM2151') ? 'right' : 'left'}`], mix: ([v]) => whole(f(share(v) * loud)) };
}

const NAMES = ['punkshot', 'lgtnfght', 'blswhstl', 'thndrx2'];

export const KONAMI_053251: BoardCheck = {
  id: 'konami-053251-mame',
  machine: 'konami-053251',
  files: ['konami-053251/konami-053251', 'k052109/k052109', 'k051960/k051960', 'k053245/k053245', 'k053251/k053251', 'k054000/k054000', 'k053260/k053260', 'eeprom93c46/eeprom93c46', 'm68000/m68000', 'z80/z80', 'ym2151/ym2151',
    'ym3812/ym3812', 'cabinet/cabinet'].map((x) => `machines/${x}.ugm`),
  ports: [
    { tag: 'DSW1_DSW2', or: ['P1_COINS', 'COINS'], bits: 16 }, { tag: 'COINS_DSW3', or: ['P2_EEPROM', 'P1'], bits: 16 }, { tag: 'P3_P4', or: ['P2'], bits: 16 }, { tag: 'P1_P2', or: ['DSW1'], bits: 16 },
    { tag: 'DSW2', bits: 16 }, { tag: 'DSW3', bits: 16 },
  ],
  frameTicks: (root) => (root === 'bells_and_whistles' ? 266667 : 200000),
  drawnLate: (set) => set.root !== 'thunder_cross_ii',
  memory: (set) => {
    const { ram, soundRam } = MAPS[set.root];
    return [
      { storage: 'board.ram', at: 0x1000, bytes: 2, cpu: ':maincpu', from: ram + 0x1000, to: ram + 0x3fff },
      { storage: 'board.sound_ram', at: 0x100, bytes: 1, cpu: ':audiocpu', from: soundRam + 0x100, to: soundRam + 0x7ff }, // from after the stack on
    ];
  },
  sound: (_rate, right, set, of) => soundOf(set, of!, right),
  runs: (all) => [
    ...NAMES.map((name, k) => picture(all, name, 1 + k, 40)), ...NAMES.map((name, k) => busRun(all, name, 11 + k, 24)),
    soundRun(all, 'punkshot', 'YM2151', 31, 60), soundRun(all, 'lgtnfght', 'YM2151', 32, 60, true), soundRun(all, 'blswhstl', 'YM2151', 33, 60), soundRun(all, 'thndrx2', 'YM2151', 34, 60, true),
    // The seed of punkshot's, whose board adds the 053260's two outputs, is such that no sample lies within 0.003 of the edge between two steps, where MAME's own depends on its compiler.
    soundRun(all, 'punkshot', '053260', 107, 60), soundRun(all, 'lgtnfght', '053260', 36, 60), soundRun(all, 'blswhstl', '053260', 37, 60, true), soundRun(all, 'thndrx2', '053260', 38, 60),
  ],
  seen: [
    { pictures: '0b4485d59ce24fb3e383ae8bf5e6e6b8d585b67cdeb14402d34f5814a6f2e2bb', memory: '175c6cc0a98c16f18e333b5622415d3d962a5d1c05044d34823c8541d6abfcd5' },
    { pictures: '743d244ce2adee10cf5246873c7dc2c686e79cae8763f7b0c4e1e348e5a5a7a3', memory: '175c6cc0a98c16f18e333b5622415d3d962a5d1c05044d34823c8541d6abfcd5' },
    { pictures: '9ff5911be930581b161f3f3fe44f140a554367f15dd2e25785281f7f3a1a13cc', memory: '175c6cc0a98c16f18e333b5622415d3d962a5d1c05044d34823c8541d6abfcd5' },
    { pictures: '803dfa658adbc6044cbb416f9da74e1a5159156c31215c88200dbc2cf0726366', memory: '175c6cc0a98c16f18e333b5622415d3d962a5d1c05044d34823c8541d6abfcd5' },
    { pictures: '384adf3f1f609ce570bfefa7e2a644a1f543e7ee2367a161d36fbcba709753d7', memory: '8b7a8fa48b70ad7f83c91f5fb663505e8f27f37c36d10c5df3e3d9b690e2dd54' },
    { pictures: '6171b571f4e158b5ce3dab0e9c565caea7d77906b0dfe0b782c744a741b6c596', memory: '6dd208c93d05af46387c92e1be524e64403efa64b3109610f11d8fa7c83bd5f7' },
    { pictures: '6171b571f4e158b5ce3dab0e9c565caea7d77906b0dfe0b782c744a741b6c596', memory: 'c84db530c151fa932340939f894b95435b6a65375ef0754215daf50dfed03a5a' },
    { pictures: '384adf3f1f609ce570bfefa7e2a644a1f543e7ee2367a161d36fbcba709753d7', memory: '327cfbfbe18f3e5f70bff80ab665d327f9c68c8b24293594fecad9c5020441a9' },
    { pictures: 'ee8eb0720bd43b3de9f3a8e92bede1ebe97aa2a0c96dc6f504df93d2b51056a5', memory: '175c6cc0a98c16f18e333b5622415d3d962a5d1c05044d34823c8541d6abfcd5', sound: 'bfa811f147e31429ef9aca7b042f86408ab74d6c72b5f1cdd822ff62067a7b69' },
    { pictures: '377911fbca3b690f717c8f3a1c53df98f751214434f060ea72bb57c9a0b8b1b2', memory: '175c6cc0a98c16f18e333b5622415d3d962a5d1c05044d34823c8541d6abfcd5', sound: '5bb459198449b4b3789a9004592dc27cdef005b099073395d5ec61ef4caa8694' },
    { pictures: '377911fbca3b690f717c8f3a1c53df98f751214434f060ea72bb57c9a0b8b1b2', memory: '175c6cc0a98c16f18e333b5622415d3d962a5d1c05044d34823c8541d6abfcd5', sound: '975cec07f69b21b4cf4753c87db3af434e66c92f14a9ab3cbc961cf709041bd0' },
    { pictures: 'ee8eb0720bd43b3de9f3a8e92bede1ebe97aa2a0c96dc6f504df93d2b51056a5', memory: '175c6cc0a98c16f18e333b5622415d3d962a5d1c05044d34823c8541d6abfcd5', sound: 'b98e0ca6a64de1e35343aca35391250c94456d409675be1e16070ba0d3eeca4a' },
    { pictures: 'ee8eb0720bd43b3de9f3a8e92bede1ebe97aa2a0c96dc6f504df93d2b51056a5', memory: '175c6cc0a98c16f18e333b5622415d3d962a5d1c05044d34823c8541d6abfcd5', sound: '7722fc378d0e695be0b29c1d9e73983bc879da1c5b7052bd44cb7943d7b1157f' },
    { pictures: '377911fbca3b690f717c8f3a1c53df98f751214434f060ea72bb57c9a0b8b1b2', memory: '175c6cc0a98c16f18e333b5622415d3d962a5d1c05044d34823c8541d6abfcd5', sound: '8ffd39deb60836d2feebc362dab596fec88b9f162d2c8233777b61211d12fd37' },
    { pictures: '377911fbca3b690f717c8f3a1c53df98f751214434f060ea72bb57c9a0b8b1b2', memory: '175c6cc0a98c16f18e333b5622415d3d962a5d1c05044d34823c8541d6abfcd5', sound: '134b4bd90614c03eddfa122251459d248455629111b975bc028c2d952b91c94d' },
    { pictures: 'ee8eb0720bd43b3de9f3a8e92bede1ebe97aa2a0c96dc6f504df93d2b51056a5', memory: '175c6cc0a98c16f18e333b5622415d3d962a5d1c05044d34823c8541d6abfcd5', sound: '9acbee819aebbd7fc27d9a73373873697ab3576b58df8614ec112a9cfbe31589' },
  ],
};

export const konami053251Mame = checkOf(KONAMI_053251);
