// Konami's boards of Nemesis, Salamander and their family (machines/nemesis) against MAME's own driver for them, as checks/mame-board.ts compares a board: programs of
// UGM's own for the 68000 and the Z80, with sprites, tiles, colours and sounds that UGM makes.

import { abs, an, type Asm68k, d, imm, post } from './asm68k.ts';
import { checkOf, extent, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import { blanksProgram, random, type Words, type Write } from './m68k-blanks.ts';
import { stored } from './seta-mame.ts';
import { assembleZ80 } from './z80asm.ts';
import type { GameSet, Sets } from '../web/sets.ts';

const z80 = (source: string, length: number): Uint8Array => assembleZ80(new Map([['p.asm', source]]), 'p.asm').memory.slice(0, length);

// Where the set's memory map has what, by the numbers of nemesis-board.ugm.
function mapOf(all: Sets, set: GameSet) {
  const pages = stored(all, set, 'pages'), ports = stored(all, set, 'ports'), board = stored(all, set, 'board');
  const page = (kind: number): number => pages.indexOf(kind) * 0x1000; // negative: the map has none
  const at = (i: number): number => page(4 + (i >> 7)) + ((i >> 5) & 3) * 0x400 + (i & 31) * 2;
  const port = (find: (does: number) => boolean): number => { const i = ports.findIndex(find); return i < 0 ? -1 : at(i); };
  // The RAM for the program: the longest that is a page of `ram` after another.
  let ram = 0, long = 0;
  pages.forEach((_, p) => { let n = 0; while (pages[p + n] >= 0x96 && pages[p + n] === pages[p] + n) n++; if (n > long) { long = n; ram = p; } });
  const control = port((x) => x >> 4 === 7);
  // Interrupts A, B and C allowed, and the picture turned around and upside down.
  const allow = (a: number, b: number, c: number): Write[] => {
    const to = (does: number, value: number): Write[] => { const p = port((x) => x >> 4 === does); return p < 0 ? [] : [[p, value]]; };
    return control >= 0 ? [...to(7, a | b << 1), ...to(3, b)] : [...to(2, a), ...to(3, b), ...to(6, c << 8)];
  };
  const turn = (x: number, y: number, more = 0): Write[] => control >= 0 ? [[control, 3 | x << 2 | y << 3 | more]] : [[port((v) => v >> 4 === 5), x | more], [port((v) => v >> 4 === 4), y]];
  return {
    ram: ram * 0x1000, base: (pages[ram] - 0x80) * 0x1000, bytes: long * 0x1000, port, page, allow, turn, control,
    pixels: page(0x80), tiles: [page(0x90), page(0x91)], colours: [page(0x92), page(0x93)], sprites: page(0x94), scrolls: Math.max(page(0x95), page(10)), palette: page(11), bytes_of_palette: page(8), shared: page(0x20),
    reads: ports.flatMap((x, i) => ((x & 15) > 0 && (x & 15) < 9 ? [at(i)] : [])), converter: port((x) => (x & 15) === 9), ready: port((x) => (x & 15) >= 10),
    // The interrupt from which the program writes is A's; B's, or with `c` C's, is counted.
    level: board[0] || board[3], counted: board[1] || board[2] || undefined, c: board[4],
  };
}
type Map68 = ReturnType<typeof mapOf>;

const loop = (a: Asm68k, name: string, times: number, body: () => void): void => { a.move('w', imm(times - 1), d(0)).label(name); body(); a.db('f', 0, name); };

// The palette is made black first, because MAME gives it colours at power-on, and gets its own in the first vertical blank.
function program(m: Map68, first: Words[], blanks: Write[][], more: { pixels?: number[]; palette?: number[]; reads?: number[]; counted?: number } = {}): Uint8Array {
  const { pixels, palette, reads, counted = m.counted } = more;
  return blanksProgram({ ram: m.ram, stack: m.ram + 0x1000, level: m.level, counted }, [{ at: m.ram + 0x10, words: [0, 0, 0, 0] }, ...first], blanks, reads, {
    before: (a) => {
      a.lea(abs(Math.max(m.palette, m.bytes_of_palette)), 1);
      loop(a, 'black', m.palette >= 0 ? 0x800 : 0x1000, () => a.clr('w', post(1)));
      if (!pixels) return;
      // The pixels are the same 8 KiB eight times over, each time with other colours.
      a.lea(abs(m.pixels), 1).moveq(0, 2).label('eighth').lea(abs('pixels'), 0);
      loop(a, 'copypixels', 0x1000, () => a.move('w', post(0), d(1)).dcw(0xb541).move('w', d(1), post(1))); // EOR.W D2,D1
      a.addi('w', 0x1111, d(2)).cmpi('w', 0x8888, d(2)).b('ne', 'eighth');
    },
    enter: palette && ((a) => {
      a.tst('w', abs(m.ram + 0x14)).b('ne', 'coloured').addq('w', 1, abs(m.ram + 0x14)).lea(abs('palette'), 0).lea(abs(Math.max(m.palette, m.bytes_of_palette)), 1);
      loop(a, 'colour', 0x800, () => (m.palette >= 0 ? a.move('w', post(0), post(1)) : a.move('w', post(0), d(1)).dcw(0x0389, 1).addq('l', 4, an(1)))); // MOVEP.W D1,1(A1)
      a.b('ra', 'done').label('coloured');
    }),
    code: () => {},
    data: (a) => { a.label('pixels').dcw(...pixels ?? []).label('palette').dcw(...palette ?? []); },
  });
}

const words = (n: number, make: (i: number) => number): number[] => Array.from({ length: n }, (_, i) => make(i));

// The Z80 does nothing.
const silent = (set: GameSet): Uint8Array => z80('        org 0\n        di\nhere    jr here\n', extent(set, 'soundcpu'));

// Pictures: tiles, sprites, scrolls of each line and column, and the picture turned around and upside down, others of each after each picture.
function picture(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const m = mapOf(all, set);
  // Tiles of which many have a part that is transparent
  const pixels: number[] = [];
  while (pixels.length < 0x1000) { const how = r(4), one = r(16) * 0x1111; for (let i = 0; i < 16; i++) pixels.push(how === 0 ? 0 : how === 1 ? one : how === 2 ? r(65536) & (r(2) * 0xffff) : r(65536)); }
  const tile = (): number => (r(4) === 0 ? r(0x800) : r(65536));
  // A sprite's eight words. Its number's upper bits, and a size of more than a byte, are in few.
  const sprite = (): number[] => {
    const size = [0x80, 0x80, 0x80, 0x40, 0x100, 0x60, r(256), r(256), 0xff][r(9)];
    const upper = r(8) === 0 ? r(4) : size >> 8;
    return [r(256), r(2) | r(8) << 3 | upper << 6, (r(6) === 0 ? r(256) << 8 : 0) | (size & 0xff), r(6) === 0 ? 0xff00 | r(256) : r(0x800), r(8) === 0 ? r(256) : r(64), r(256), r(256), r(65536)];
  };
  const scroll = (smooth: boolean): number[] => { const by = words(4, () => r(512)); return words(0x800, (i) => (i < 0x400 && smooth ? (i & 0x100 ? by[i >> 9] >> 8 : by[i >> 9] & 255) : i < 0x400 && i & 0x100 ? r(2) : r(256))); };
  const first: Words[] = [
    ...m.tiles.map((at): Words => ({ at, words: words(0x800, tile) })), ...m.colours.map((at): Words => ({ at, words: words(0x800, () => r(256)) })),
    { at: m.sprites, words: words(256, () => 0).flatMap(sprite) }, { at: m.scrolls, words: scroll(seed % 2 === 0) },
    ...m.allow(1, 0, 0).map(([at, w]): Words => ({ at, words: [w] })),
  ];
  const blanks = Array.from({ length: frames }, (_, k): Write[] => [
    ...m.turn(k >> 2 & 1, k >> 3 & 1), ...Array.from({ length: 4 }, (): Write[] => { const n = r(256); return sprite().slice(0, 7).map((w, i): Write => [m.sprites + 16 * n + 2 * i, w]); }).flat(),
    ...Array.from({ length: 4 }, (): Write => [m.pixels + 2 * r(0x8000), r(65536)]), ...Array.from({ length: 6 }, (): Write => [m.tiles[r(2)] + 2 * r(0x800), r(65536)]), ...Array.from({ length: 6 }, (): Write => [m.colours[r(2)] + 2 * r(0x800), r(256)]),
    ...Array.from({ length: 10 }, (): Write => [m.scrolls + 2 * r(0x200) + 0x400 * r(2), r(256)]), ...Array.from({ length: 6 }, (): Write => [m.scrolls + 0xf00 + 2 * r(128), r(256)]),
  ]);
  const rest = random(seed);
  const maincpu = Uint8Array.from({ length: extent(set, 'maincpu') }, () => rest(256)); // so that no two ROMs are alike
  maincpu.set(program(m, first, blanks, { pixels, palette: words(0x800, () => r(0x8000)) }));
  return { name: `pictures, ${name}`, set: name, storages: { maincpu, soundcpu: silent(set) }, frames, held: [] };
}

// The Z80 keeps each order that an interrupt tells it of, and what the ports of the first AY-3-8910 give, and counts the NMIs; from 100 hexadecimal in its RAM on.
const ORDERS = (set: GameSet): Uint8Array => {
  const early = set.root.startsWith('nemesis'), ram = early ? 0x4000 : 0x8000;
  return z80(`
        org 0
        di
        ld sp, ${ram + 0x80}
        ld hl, ${ram + 0x100}
        xor a
        ld (${ram}), a
${early ? '        ld a, 14\n        ld (0E006h), a\n' : ''}        im 1
        ei
here    halt
        jr here
        org 038h
        push af
        ld a, (${early ? '0E001h' : set.root.includes('OPL') ? '0D000h' : '0A000h'})
        ld (hl), a
        inc hl
${early ? '        nop\n        nop\n        nop\n        nop\n        nop\n        nop\n        ld a, (0E086h)\n        ld (hl), a\n        inc hl\n' : ''}        ld a, (${ram})
        ld (hl), a
        inc hl
        pop af
        ei
        ret
        org 066h
        push af
        ld a, (${ram})
        inc a
        ld (${ram}), a
        pop af
        retn
`, extent(set, 'soundcpu'));
};

// The boards' reads and writes other than pictures: in each interrupt the 68000 writes to every memory, gives the Z80 an order and starts the converter, and reads the memories, the controls and the
// converter, and it counts the interrupts B or, with `c`, C. The controls change with every frame.
function busRun(all: Sets, name: string, seed: number, frames: number, c = false): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const m = mapOf(all, set);
  const palette = Math.max(m.palette, m.bytes_of_palette);
  const memories = [m.pixels, m.pixels + 0xfffa, ...m.tiles, ...m.colours, m.colours[1] + 0xffa, m.sprites, m.scrolls, m.scrolls + 0x400, m.scrolls + 0xf00, m.scrolls + 0xf80, m.scrolls + 0x1100, palette, palette + 0x7f8, ...(m.shared > 0 ? [m.shared + 0x2000, m.shared + 0x7ff8] : [])];
  const voltage = m.port((x) => x >> 4 === 8), order = m.port((x) => x >> 4 === 1);
  const blanks = Array.from({ length: frames }, (_, k): Write[] => {
    const which = r(5), more = m.control >= 0 ? r(2) << 12 : 0;
    return [
      ...(k === 0 ? m.allow(1, Number(!c && m.counted !== undefined), Number(c)) : []), ...memories.map((at): Write => [at + 2 * r(3), r(65536)]), [order, r(65536)], ...m.turn(0, 0, more), ...m.turn(0, 0, more | (m.control >= 0 ? 0x800 : 0x100)),
      ...(voltage > 0 ? [[voltage, [0, 1, 12, 13, 2][which]] as Write] : []), ...(m.converter > 0 ? [[m.converter, r(256)] as Write] : []),
    ];
  });
  const reads = [
    ...(m.converter > 0 ? [m.ready, ...Array.from({ length: 40 }, () => m.ram + 0x10), m.ready, m.converter, m.ready] : []), m.ram + 0x10, ...m.reads, ...memories.flatMap((at) => [at, at + 2, at + 4]), ...(m.shared > 0 ? Array.from({ length: 8 }, (_, i) => m.shared + 0x200 + 2 * i) : []),
  ];
  const maincpu = new Uint8Array(extent(set, 'maincpu'));
  maincpu.set(program(m, m.allow(1, 0, 0).map(([at, w]): Words => ({ at, words: [w] })), blanks, { reads, ...(c ? { counted: m.c } : {}) }));
  // Not the controls that turn the wheel, which MAME turns by keys of its own, and no coins, whose contact MAME closes for five frames each time.
  const turning = [0, 0], turns = stored(all, set, 'turns');
  for (let k = 0; k < 48; k += 12) for (const w of turns.slice(k, k + 2)) if ((w & 0x40) === 0) turning[(w >> 4) & 1] |= 1 << (w & 15);
  if (name === 'hcrash') turning[0] |= 0x20; // the brake of a cabinet that MAME has only where the switches say so
  return {
    name: `the bus, ${name}`, set: name, storages: { maincpu, soundcpu: ORDERS(set) }, frames,
    held: Array.from({ length: frames }, (_, k) => [0, 1].map((n) => (k === 0 ? 0 : r(65536) & 0xdfff & ~turning[n]))),
  };
}

// Z80 instructions that take exactly so many cycles.
export function pause(cycles: number): string {
  for (let tens = 0; tens < 4; tens++) for (let sevens = 0; sevens < 4; sevens++) {
    const rest = cycles - 10 * tens - 7 * sevens;
    if (rest >= 0 && rest % 4 === 0) return '        inc ix\n'.repeat(tens) + '        ld a, 0\n'.repeat(sevens) + '        nop\n'.repeat(rest / 4);
  }
  throw new Error(`no instructions of ${cycles} cycles`);
}

// A Z80 program that writes a table's bytes: each of `rows` is an address, a value, and how many units of time to wait before the next, 1 to 255, one of which has gone by with the row itself, so that every
// write falls at the same point between two of the chip's samples. A unit is so many cycles, and the first row is `late` cycles later than it could be. It copies `copied` to 8000 hexadecimal first, and
// keeps what `kept` gives after each row, if a chip is slow. An NMI, which some boards give it once a picture, takes a unit.
export type Row = [a: number, value: number, wait: number];
function player(set: GameSet, rows: Row[], unit: number, late: number, copied?: Uint8Array, kept?: string): Uint8Array {
  const each = 64 + (kept ? 66 : 0); // what a row takes without what it waits
  // The GX400's stack is where the memory is not compared, for an NMI may come an instruction earlier or later than MAME's.
  const early = set.root.startsWith('nemesis'), gx400 = early && extent(set, 'soundcpu') === 0x2000;
  const out = z80(`
        org 0
        di
        jp start
        org 066h
        push af
${pause(unit - 46)}        pop af
        retn
start   ld sp, ${!early ? 0x8080 : gx400 ? 0x5000 : 0x4080}
        ld iy, ${early ? 0x4100 : 0x8100}
        ld hl, 0x1800
        ld de, 0x8000
        ld bc, ${copied?.length ?? 1}
${copied ? '        ldir\n' : ''}        ld hl, 0x300
${pause(late)}next    ld e, (hl)
        inc hl
        ld d, (hl)
        inc hl
        ld a, (hl)
        inc hl
        ld (de), a
        ld b, (hl)
        inc hl
${kept ? `        ld a, (${kept})\n        and ${early ? 0x20 : 1}\n        ld (iy+0), a\n        inc iy\n${pause(17)}` : ''}${pause((unit * 4 - each) % unit + (each > 3 * unit ? unit : 0))}wait
${pause(unit - 13)}        djnz wait
        jp next
`, extent(set, 'soundcpu'));
  if (out.slice(0x300).some((x) => x)) throw new Error('the program reaches into its table');
  if (0x300 + 4 * rows.length > (copied ? 0x1800 : out.length)) throw new Error('more rows than the ROM holds');
  rows.forEach(([a, value, wait], k) => out.set([a & 0xff, a >> 8, value, wait], 0x300 + 4 * k));
  if (copied) out.set(copied, 0x1800);
  return out;
}

const PARTS = ['AY-3-8910', '005289', 'VLM5030', '007232', 'YM2151', 'YM3812', '051649'] as const;
const UNITS = { 'AY-3-8910': 160, '005289': 130, VLM5030: 220, '007232': 128, YM2151: 128, YM3812: 144, '051649': 130 };
const RATES = { 'AY-3-8910': 223721, '005289': 715909, VLM5030: 8135, '007232': 27965, YM2151: 55930, YM3812: 49715, '051649': 715909 };

const waveGain = (set: GameSet, part: string): number => (part === '051649' ? 0.38 : set.name === 'konamigt' ? 0.6 : 0.35);

// A chip of a board, at random, while the others are silent.
function soundRun(all: Sets, name: string, part: (typeof PARTS)[number], seed: number, frames: number, right?: true): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const early = set.root.startsWith('nemesis'), opl = set.root.includes('OPL');
  const unit = part === 'VLM5030' && !early ? 440 : UNITS[part];
  // MAME's recording has the first 20 ms twice or not at all, so nothing is heard in them.
  const rows: Row[] = [[early ? 0x4000 : 0x8000, 0, Math.ceil(((early ? 1789772 : 3579545) * 0.026) / unit)]];
  const storages: Record<string, Uint8Array> = early ? { waves: new Uint8Array(512).fill(8) } : {}; // of silent levels
  const limit = Math.floor((frames * 0.0165 * (early ? 1789772 : 3579545)) / unit); // in units
  const length = (): number => rows.reduce((n, [, , wait]) => n + wait, 0);
  let copied: Uint8Array | undefined, kept: string | undefined;
  const psg = (chip: number, register: number, value: number, wait = 1): void => { rows.push([chip === 1 ? 0xe006 : 0xe005, register, 1], [chip === 1 ? 0xe106 : 0xe405, value, wait]); };
  if (early) { psg(1, 7, 0x3f); psg(2, 7, 0xff); }
  if (part === 'AY-3-8910') {
    while (rows.length < 1840 && length() < limit) {
      const chip = 1 + r(2), register = r(14);
      if (r(20) === 0) rows.push([0xe007 | r(2) << 11, 0, 1 + r(4)]);
      else psg(chip, register, register === 7 ? (chip === 2 ? 0xc0 : 0) | r(64) : register < 6 ? (register & 1 ? r(4) : r(256)) : register >= 8 && register < 11 ? r(chip === 1 ? 20 : 16) : r(256), 1 + r(12));
    }
  } else if (part === '005289') {
    storages.waves = Uint8Array.from({ length: 512 }, () => r(256));
    psg(2, 14, r(256)); psg(2, 15, r(256));
    while (rows.length < 1700 && length() < limit) {
      const k = r(2);
      if (r(3) === 0) psg(2, 14 + k, r(256), 1 + r(20));
      else rows.push([(k ? 0xc000 : 0xa000) | (r(4) === 0 ? r(4096) : 0xe00 | r(512)), r(256), 1], [0xe003 + k, r(256), 1 + r(20)]);
    }
  } else if (part === 'VLM5030') {
    // Phrases of random frames, of which one in twelve is silent, and one in thirty the last.
    const bytes = early ? 0x800 : extent(set, 'voices'), phrases = 32;
    const rom = Uint8Array.from({ length: bytes }, () => r(256));
    for (let p = 0, at = 0x200; p < phrases; p++) {
      rom.set([at >> 8, at & 0xff], 2 * p);
      for (let ends = false; !ends && at < bytes - 8;) {
        const how = r(30);
        if (how === 0) { rom[at++] = 3 | r(64) << 2; ends = true; } else if (how < 3) rom[at++] = 1 | r(3) << 2; else { rom[at] &= 0xfe; at += 6; }
      }
      rom[bytes - 1] = 3;
    }
    const line = (rst: number, st: number, data: number, wait = 1): void => { if (early) rows.push([0xe008 | rst << 6 | st << 5, 0, 1], [0xe000 | rst << 6 | st << 5, data, wait]); else rows.push([0xd000, data, 1], [0xf000, rst | st << 1, wait]); };
    if (early) { copied = rom; kept = '0E086h'; psg(1, 7, 0x3f); rows.push([0xe006, 14, 1]); } else { storages.voices = rom; kept = '0E000h'; }
    while (length() < limit) {
      if (r(3) === 0) { line(1, 0, 0); line(0, 0, r(256), 2); }
      const phrase = 2 * r(phrases);
      line(0, 1, phrase, 3);
      line(0, 0, phrase, 10 + r(240));
    }
  } else if (part === '007232') {
    // MAME leaves out a sample of the second voice where the first one ends, so in the first half only the first plays, and in the second it begins again at its end.
    const rom = Uint8Array.from({ length: extent(set, 'samples') }, () => (r(700) === 0 ? 128 : 0) | r(128));
    storages.samples = rom;
    const voice = (k: number, loops: number): void => {
      // The highest speed only for the first: a voice that is already playing goes on over all that MAME finds missing at once, however much, and the described one over 33 samples at most.
      const speed = length() < 1000 ? 0xfff : (r(4) === 0 ? 0xf00 + r(256) : r(4096)) & 0xf7f;
      const at = r(8) === 0 ? 0x1ff80 + r(100) : r(0x1ff00);
      if (opl) rows.push([0xb00c, 0, 1], [0xc000, r(16), 1]); // in silence, because MAME changes the banks of the samples before too, back to the last write to the chip
      [speed & 0xff, speed >> 8, at & 0xff, (at >> 8) & 0xff, at >> 16].forEach((x, i) => rows.push([0xb000 + 6 * k + i, x, 1]));
      rows.push([0xb00d, loops, 1], [0xb00c, r(256), 1], [0xb005 + 6 * k, r(256), 1 + r(60)]);
    };
    while (length() < limit / 2) voice(0, r(2));
    while (length() < limit) voice(r(2), 1 | r(2) << 1);
  } else if (part === '051649') {
    for (let i = 0; i < 0x80; i++) rows.push([0x9800 + i, r(256), 1]);
    rows.push([0x988f, 31, 1]);
    while (length() < limit) { const at = r(20); rows.push(at < 1 ? [0x988f, r(32), 1 + r(8)] : at < 6 ? [0x988a + r(5), r(16), 1 + r(8)] : at < 12 ? [0x9800 + r(0x80), r(256), 1 + r(8)] : [0x9880 + r(10), r(256), 1 + r(8)]); }
  } else {
    const at = opl ? 0xa000 : 0xc000;
    const write = (register: number, value: number, wait = 1): void => { rows.push([at, register, 1], [at + 1, value, wait]); };
    if (part === 'YM2151') {
      for (let c = 0; c < 8; c++) { write(0x20 + c, r(4) * 0x40 | r(64)); write(0x28 + c, r(128)); write(0x30 + c, r(256)); }
      for (let o = 0; o < 32; o++) { write(0x40 + o, r(128)); write(0x60 + o, 14 + r(60)); write(0x80 + o, 0x10 + r(16) + r(4) * 64); write(0xa0 + o, r(32)); write(0xc0 + o, r(32)); write(0xe0 + o, r(256)); }
      while (length() < limit) write(8, (r(3) === 0 ? 0 : r(16) << 3) | r(8), 1 + r(40));
    } else {
      write(1, 0x20);
      for (const o of [0, 1, 2, 3, 4, 5, 8, 9, 10, 11, 12, 13, 16, 17, 18, 19, 20, 21]) { write(0x20 + o, r(256)); write(0x40 + o, r(4) * 64 + r(24)); write(0x60 + o, 0x40 + r(192)); write(0x80 + o, r(256)); write(0xe0 + o, r(4)); }
      for (let c = 0; c < 9; c++) { write(0xa0 + c, r(256)); write(0xc0 + c, r(16)); }
      while (length() < limit) write(0xb0 + r(9), r(4) === 0 ? r(32) : 0x20 | (r(6) + 1) << 2 | r(4), 1 + r(40));
    }
  }
  const maincpu = new Uint8Array(extent(set, 'maincpu'));
  maincpu.set(program(mapOf(all, set), [], []));
  const rate = RATES[part];
  // A step of its samples, of which those of two chips are the mean of five of the chip's.
  const size = part === 'VLM5030' && early ? 0.7 / 512 : part === '005289' ? (0.2 * waveGain(set, part)) / 512 : part === '051649' ? (0.2 * waveGain(set, part)) / 1024 : 0;
  return {
    name: `the ${part}, ${name}${right ? ', right' : ''}`, set: name, storages: { maincpu, soundcpu: player(set, rows, unit, LATE[part], copied, kept), ...storages }, frames, held: [],
    // MAME's Z80 writes 5 cycles of the 005289 earlier than the described one, in which the voices, which play from power-on, go on by 5 levels.
    ...(part === '005289' ? { apart: { waves: storages.waves.map((_, i, all) => all[(i & ~31) | ((i - 5) & 31)]) } } : {}),
    sound: { of: part, rate, samples: Math.floor(rate * frames * 0.016) - 4, skip: 4, ...(right ? { right } : {}), ...(part === 'AY-3-8910' ? { steps: { zero: 0, size: 32 } } : size ? { steps: { zero: part === '051649' ? 0 : -0.375 * 32767, size: size * 32767 } } : {}) },
  };
}
const LATE = { 'AY-3-8910': 30, '005289': 20, VLM5030: 200, '007232': 70, YM2151: 60, YM3812: 20, '051649': 20 };

// MAME's samples of an AY-3-8910: its outputs' resistances by the level, against the board's; alone, and three together, of which the lowest and the highest are 0 and 3.
const RESISTANCES = [15950, 15350, 15090, 14760, 14275, 13620, 12890, 11370, 10600, 8590, 7190, 5985, 4820, 3945, 3017, 2345];
const VOLUMES = [0, 148, 193, 252, 343, 476, 639, 1040, 1283, 2101, 2909, 3863, 5161, 6539, 8656, 10922]; // of the description's
const joined = (levels: number[]): number => { // -1: the envelope's level 0, which is pulled up like the levels above 0
  const up = levels.reduce((n, level) => n + 1 / RESISTANCES[Math.max(level, 0)], levels.filter((level) => level !== 0).length / 800000);
  return up / (up + levels.length / 8000000 + 1 / 1000);
};
const one = (level: number): number => Math.fround(((joined([level]) - joined([0])) / (joined([15]) - joined([0])) - 0.25) * 0.5);
const three = (levels: number[]): number => Math.fround(((joined(levels) - joined([0, 0, 0])) / (joined([15, 15, 15]) - joined([0, 0, 0]))) * 3);

// MAME's sample from the board's signals: each chip's as a share of 1, times how loud the board makes it.
function soundOf(set: GameSet, of: (typeof PARTS)[number], right: boolean): ReturnType<NonNullable<BoardCheck['sound']>> {
  const f = Math.fround;
  const loud = { salamand: [0.08, 2.5, 1.2], blkpnthr: [0.1, 0, 1], hcrash: [0.1, 2, 0.5] }[set.name] ?? [0.3, 0, 1];
  const whole = (v: number): number => Math.trunc(Math.max(-1, Math.min(1, v)) * 32767);
  const rest = f(f(one(0) + one(0)) + one(0)); // of the AY-3-8910s
  if (of === 'AY-3-8910') {
    // The described board's own sum, in whole numbers, is to be where its outputs and the same filter make it, but for 5.
    const kept = [0, 0, 0];
    let filtered = 0; // whether the filter was on a sample ago: MAME turns it on and off at the end of the sample
    const held = [0, 0, 0], goes = f(1 - Math.exp(-1 / (((1356 * 10000) / 11356) * 33e-9) / 223721));
    return {
      first: 1, strobe: 'psg1.strobe', signals: ['psg1.out_a', 'psg1.out_b', 'psg1.out_c', 'psg2.out_a', 'psg2.out_b', 'psg2.out_c', 'filters', 'psg1.joined', 'sound'],
      mix: (v) => {
        const own = Math.abs(Math.min((kept[0] + kept[1] + kept[2]) * 1.5 + v[7] * 0.6, 32767) - v[8]) <= 5;
        kept.forEach((x, k) => { kept[k] = v[6] ? x + (v[3 + k] - x) * goes : v[3 + k]; });
        const levels = v.slice(0, 6).map((x) => VOLUMES.indexOf(x)); // -1: 50, the envelope's level 0
        levels.slice(3).forEach((level, k) => { held[k] = filtered ? f(held[k] + f(f(one(level) - held[k]) * goes)) : one(level); });
        filtered = v[6];
        if (!own) return NaN;
        return whole(held.reduce((n, x) => f(n + x), f(three(levels.slice(0, 3)) * f(0.2))));
      },
    };
  }
  if (of === '005289' || of === '051649') {
    let sum = 0, n = of === '051649' ? 2 : 0; // MAME's Z80 writes 2 cycles later than the described one
    const gain = f(waveGain(set, of));
    return { first: 0, strobe: 'fast', signals: [of === '005289' ? 'waver.level' : 'scc.level'], mix: ([v]) => {
      sum += v;
      if (++n < 5) return null;
      const mean = f((sum / (of === '051649' ? 1024 : 512)) * f(0.2));
      sum = n = 0;
      return whole(of === '051649' ? f(mean * gain) : f(rest + f(mean * gain)));
    } };
  }
  if (of === 'VLM5030') return { first: 0, strobe: 'voice.step', signals: ['voice.level'], mix: ([v]) => whole(set.root.startsWith('nemesis') ? f(rest + f(f(v / 512) * f(0.7))) : f(f(v / 512) * f(loud[1]))) };
  if (of === '007232') {
    let volumes = 0xff; // when the chip made the sample, a step before it is heard
    return { first: 0, strobe: 'player_strobe', signals: ['player.level_a', 'player.level_b', 'player.port'], mix: ([a, b, port]) => {
      const part = (v: number, volume: number): number => f(f((v * 34 * (volume & 15)) / 32768) * f(loud[0]));
      const now = whole(f(part(a, volumes >> 4) + part(b, volumes)));
      volumes = port;
      return now;
    } };
  }
  return of === 'YM2151' ? { first: 1, strobe: 'opm.step', signals: [right !== (set.name === 'salamand') ? 'opm.right' : 'opm.left'], mix: ([v]) => whole(f(f(v / 32768) * f(loud[2]))) } : { first: 1, strobe: 'opl.step', signals: ['opl.level'], mix: ([v]) => whole(f(v / 32768)) };
}

export const NEMESIS: BoardCheck = {
  id: 'nemesis-mame',
  machine: 'nemesis',
  files: ['nemesis/nemesis-board', 'nemesis/nemesis', 'nemesis/salamander', 'm68000/m68000', 'z80/z80', 'ay38910/ay38910', 'k005289/k005289', 'vlm5030/vlm5030', 'k007232/k007232', 'k051649/k051649', 'ym2151/ym2151', 'ym3812/ym3812', 'cabinet/cabinet'].map((f) => `machines/${f}.ugm`),
  ports: [
    ...['IN0', 'IN1', 'IN2', 'DSW0', 'DSW1', 'TEST', 'IN3', 'nothing', 'WHEEL', 'ACCEL'].map((tag) => ({ tag, bits: 8 })), { tag: 'nothing', bits: 16 },
  ],
  frameTicks: () => 152065, // more than the longest
  memory: (set, all) => {
    const m = mapOf(all, set);
    return [
      { storage: 'board.ram', at: m.base + 0x1000, bytes: 2, cpu: ':maincpu', from: m.ram + 0x1000, to: m.ram + 0x3fff },
      set.root.startsWith('nemesis') ? { storage: 'shared', bytes: 1 as const, cpu: ':audiocpu', from: 0x4000, to: 0x47ff } : { storage: 'sound_ram', bytes: 1 as const, cpu: ':audiocpu', from: 0x8000, to: 0x87ff },
    ];
  },
  sound: (_rate, right, set, of) => soundOf(set, of as (typeof PARTS)[number], right === true),
  runs: (all) => [
    ...['nemesis', 'twinbee', 'rf2', 'konamigt', 'salamand', 'blkpnthr', 'citybomb', 'kittenk', 'hcrash'].map((name, k) => picture(all, name, 1 + k, 30)),
    ...['nemesis', 'konamigt', 'rf2', 'salamand', 'blkpnthr', 'citybomb', 'kittenk', 'hcrash'].map((name, k) => busRun(all, name, 40 + k, 40)), busRun(all, 'gradius', 31, 40, true),
    // The seed of the AY-3-8910's, whose filter gives every value between two, is such that no sample lies within 0.003 of the edge between two steps, where MAME's own depends on its compiler.
    soundRun(all, 'gradius', 'AY-3-8910', 145, 60), soundRun(all, 'konamigt', '005289', 52, 60), soundRun(all, 'gradius', 'VLM5030', 53, 60), soundRun(all, 'salamand', 'VLM5030', 54, 60), soundRun(all, 'hcrash', 'VLM5030', 55, 60),
    soundRun(all, 'blkpnthr', '007232', 56, 60), soundRun(all, 'citybomb', '007232', 61, 60), soundRun(all, 'salamand', 'YM2151', 58, 60), soundRun(all, 'salamand', 'YM2151', 58, 60, true), soundRun(all, 'citybomb', 'YM3812', 59, 40),
    soundRun(all, 'kittenk', '051649', 60, 60),
  ],
  seen: [
    { pictures: 'f9c4bc4430e77c357c714200848de1482a2d26a379785f5beb858537e5f13d29', memory: '90b446c6472fde83a94e15bcef5e4b2ea20522db2c242448f6a825bb2a3f42b1' },
    { pictures: '2f0885a213658e3d7c0d49d18ffed079ccffdbd87dfae539dc7befcf88acbe56', memory: '90b446c6472fde83a94e15bcef5e4b2ea20522db2c242448f6a825bb2a3f42b1' },
    { pictures: '9927ccb307e1f31dc6d0f335904470538f06853a54a5e9d0373f65a2ddec0874', memory: '90b446c6472fde83a94e15bcef5e4b2ea20522db2c242448f6a825bb2a3f42b1' },
    { pictures: 'da319243c546fca121427ed271267c8ebcb468854eb26bafedae51e1117c2b6e', memory: '90b446c6472fde83a94e15bcef5e4b2ea20522db2c242448f6a825bb2a3f42b1' },
    { pictures: '63705364919c0f6021022cfb17cd5c23f7dc95e777b70ca089669e5dfcea76d0', memory: '90b446c6472fde83a94e15bcef5e4b2ea20522db2c242448f6a825bb2a3f42b1' },
    { pictures: '4dbb4c4f0821b2e3f62b13042475791438be89c7d5c5e1cec09cfb151ef9232d', memory: '90b446c6472fde83a94e15bcef5e4b2ea20522db2c242448f6a825bb2a3f42b1' },
    { pictures: 'cb0b15079db33337ff5c7b43494dccfc949968362ec0509307fbb8e847aa5360', memory: '90b446c6472fde83a94e15bcef5e4b2ea20522db2c242448f6a825bb2a3f42b1' },
    { pictures: 'f26e8ff4497c371f4a8ea9c366dfd3787556430939bf899bed528d4a74cb55b4', memory: '90b446c6472fde83a94e15bcef5e4b2ea20522db2c242448f6a825bb2a3f42b1' },
    { pictures: '08e5322479f35c2c04eabf6738c37e26d552fca2e59e884b4b155e738e46e1e7', memory: '90b446c6472fde83a94e15bcef5e4b2ea20522db2c242448f6a825bb2a3f42b1' },
    { pictures: 'e27c8218066e37fbfa8ec63db24e9b0041dd84df85847a4ec6277375342ed464', memory: '62380835819a7a79ce510ef6b24b50d3e982598126c10b08e566914df15b95b2' },
    { pictures: '34243c8e33760dfe3a8ed7e6d06a7de18e248714c131cb6a03ac7ff7c30ffc1d', memory: 'beb494f99751b063b5ffb5a663791d529c637d9441e0a5032999cb4b5eb9778a' },
    { pictures: '8a91cb79f3437cc712126a43c3fb2c82cdad834dc95cca35d06fdba502a12458', memory: '11b0f7dd54aed45e2224caa0bbf62d46f3465977cec66bcf65ed51ea8c2beb35' },
    { pictures: 'c29918fad912beb6d77198e4b8c1175d1e00988a4992b076beb85c43eeaadf2a', memory: 'be5656c06f1c9f54a3b5bc617a5d6e6d3ab1f497d9e15d03a782a0daccf350b5' },
    { pictures: '656b23929fcc4dbdd819bf8228874dd5e754a69f49fff8eb9cc4b53497d271bc', memory: '5a50cdc08d0b58220575cb1fffa415e0e2904fe6db1e30f640824f3548c17875' },
    { pictures: '017ea78add6796ddc3bddb7c100ff1795aaca51cd016e6f03ac1114cdcf6e63d', memory: '8cfe1e3f46d22cc7a3f25a889fd974fdf2d778dadaa7f234e6f4b04399949864' },
    { pictures: 'b9047d0c79d6188116cdb3254b9ecc87466ec0d2392da8ef5a4fad975122f1ce', memory: '37b62bc0aea1de9724ac379f7fad22957790aba8af78d48f3d805ca0b857e8a7' },
    { pictures: '72eb60865bbad21020f62718a829d7c5f80320a729ad8c3a47de147465167110', memory: '17ed5492e1f76ce4b5b80a9c72ccc53ece1db2cdce205560d68eda64c87a1f1f' },
    { pictures: '9342ac7def2f2466029da627e97e1dc4f3c97289100fa01eb704f0181ed397fc', memory: '7a387d72fb93706529cf0ef5b6f7ba551b1eb2ff40c3fe0c5816879f219ad97c' },
    { pictures: '9d7fff07db9003d741aa36c2c4b7095e2697ca9f3bc900f29475a38f54217bf6', memory: '90b446c6472fde83a94e15bcef5e4b2ea20522db2c242448f6a825bb2a3f42b1', sound: 'b8168816b4338ff702db2d805308a28715e7b3620d187cca3ad0a6dca7226770' },
    { pictures: '9d7fff07db9003d741aa36c2c4b7095e2697ca9f3bc900f29475a38f54217bf6', memory: '90b446c6472fde83a94e15bcef5e4b2ea20522db2c242448f6a825bb2a3f42b1', sound: '1244c7f974ebcd49488cca7fe5a7040911c6c920246c9b17b3ab8e9b698b7bcc' },
    { pictures: '9d7fff07db9003d741aa36c2c4b7095e2697ca9f3bc900f29475a38f54217bf6', memory: 'f4e3b6bcec48426e7f523a6e6cca1795a4ec4fc4d51a1348b8c01d1d8100e054', sound: '36858ab030d45d698097ceebc6df06c2766b9db92e32cec4753d499885c5395b' },
    { pictures: '9d7fff07db9003d741aa36c2c4b7095e2697ca9f3bc900f29475a38f54217bf6', memory: '80255b51a3e5b6f8c65381c346cf1bd40a918080017cdfc0ddf7e0044e6eb328', sound: '455cdc2e332da495938904268a56f8ec9e76cb2d2e90065d9187bcaf44160059' },
    { pictures: '9d7fff07db9003d741aa36c2c4b7095e2697ca9f3bc900f29475a38f54217bf6', memory: '170e5b33d9b127657b5491bc17908558c628e8e3980d82e1b6048772b12c4840', sound: '68471504bc969ca25db5f92af40781d2481ac5d9d1cbfadffa71eed17ea4a90e' },
    { pictures: '9d7fff07db9003d741aa36c2c4b7095e2697ca9f3bc900f29475a38f54217bf6', memory: '90b446c6472fde83a94e15bcef5e4b2ea20522db2c242448f6a825bb2a3f42b1', sound: '7d4a6e3bb27007f589ab8de814b15ed54c8dfa855fecf551c88251c41d16229f' },
    { pictures: '9d7fff07db9003d741aa36c2c4b7095e2697ca9f3bc900f29475a38f54217bf6', memory: '90b446c6472fde83a94e15bcef5e4b2ea20522db2c242448f6a825bb2a3f42b1', sound: 'a3e31a580c0e911d07089e6b81670c2074666542bf45c40d55d2d32f4e701a4c' },
    { pictures: '9d7fff07db9003d741aa36c2c4b7095e2697ca9f3bc900f29475a38f54217bf6', memory: '90b446c6472fde83a94e15bcef5e4b2ea20522db2c242448f6a825bb2a3f42b1', sound: '470ade825f2ad6e4bb5a563e0f8c3b1d8ae1c47e3c0da151aeee56af1da40ea2' },
    { pictures: '9d7fff07db9003d741aa36c2c4b7095e2697ca9f3bc900f29475a38f54217bf6', memory: '90b446c6472fde83a94e15bcef5e4b2ea20522db2c242448f6a825bb2a3f42b1', sound: 'e4a3797440de75555706fadc8cb191b144b1fa802f87e62c0d1a4ed889ffe65e' },
    { pictures: 'cd70213f27e94268ef20d507d89e623def8b6baf5991674f8ef6ec6b4607320f', memory: '90b446c6472fde83a94e15bcef5e4b2ea20522db2c242448f6a825bb2a3f42b1', sound: '41badb93d919949c391628acac95ef815490593f5dda607c6b089d5705aeba64' },
    { pictures: '9d7fff07db9003d741aa36c2c4b7095e2697ca9f3bc900f29475a38f54217bf6', memory: '90b446c6472fde83a94e15bcef5e4b2ea20522db2c242448f6a825bb2a3f42b1', sound: '75cd0791e286a8cef2544e72cb333155fc7849b7e8e016fa3a665216e3753151' },
  ],
};

export const nemesisMame = checkOf(NEMESIS);
