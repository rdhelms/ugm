// Konami's boards of Aliens, Crime Fighters, Super Contra, Gang Busters and Block Hole (machines/konami-052001) against MAME's own drivers for them, as checks/mame-board.ts compares a board: programs of
// UGM's own for the 052001 and the Z80, with sprites, tiles, colours and sounds that UGM makes.

import { assemble052001 } from './asm052001.ts';
import { pictureRom, player } from './konami-tmnt-mame.ts';
import { random } from './m68k-blanks.ts';
import { checkOf, extent, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import type { Row } from './nemesis-mame.ts';
import { assembleZ80 } from './z80asm.ts';
import type { GameSet, Sets } from '../web/sets.ts';

type Random = (below: number) => number;
const hex = (n: number): string => `$${n.toString(16)}`;
const word = (n: number): number[] => [n >> 8, n & 0xff];

// Where each board has its things: the chips' window; its RAM's first byte that is always RAM; the colours; the bank and where the fixed end of the ROM begins in it; the instructions that put the colours before the
// RAM; the Z80's addresses of the YM2151, the order and the 007232, and for the latter whose bank is no YM2151's output, of the bank.
type Map = { window: number; ram: number; colours: number; shades: number; bank: number; fixed: number; shows: string; opm: number; latch: number; player: number; banks?: number };
const MAPS: Record<string, Map> = {
  konami_aliens: { window: 0x4000, ram: 0x400, colours: 0, shades: 512, bank: 0x2000, fixed: 0x28000, shows: 'LDA #$20\n        STA $5f88', opm: 0xa000, latch: 0xc000, player: 0xe000 },
  crime_fighters: { window: 0x2000, ram: 0x400, colours: 0, shades: 512, bank: 0x6000, fixed: 0x18000, shows: 'SETLINE #$20', opm: 0xa000, latch: 0xc000, player: 0xe000 },
  super_contra: { window: 0, ram: 0x4000, colours: 0x5800, shades: 1024, bank: 0x6000, fixed: 0x8000, shows: 'CLRA\n        STA $1f80', opm: 0xc000, latch: 0xa000, player: 0xb000, banks: 0xf000 },
  gang_busters: { window: 0, ram: 0x4000, colours: 0x5800, shades: 1024, bank: 0x6000, fixed: 0x8000, shows: 'CLRA\n        STA $1f80', opm: 0xc000, latch: 0xa000, player: 0xb000, banks: 0xf000 },
  block_hole: { window: 0, ram: 0x4000, colours: 0x5800, shades: 1024, bank: 0x6000, fixed: 0x8000, shows: 'SETLINE #0', opm: 0xc000, latch: 0xa000, player: 0xb000 },
};
const RESULTS = 0x200; // from the RAM's first byte on, what the program reads

const LIST = 0x8000, PROGRAM = 0xfd00;

// What the 052001 does in each vertical blank: a list of bytes.
class Orders {
  readonly bytes: number[] = [];
  writes(all: [at: number, value: number][]): void { for (let k = 0; k < all.length; k += 200) { const some = all.slice(k, k + 200); this.bytes.push(1, some.length, ...some.flatMap(([at, v]) => [...word(at), v])); } }
  copy(to: number, from: number, count: number): void { this.bytes.push(2, ...word(to), ...word(from), ...word(count)); }
  lines(value: number): void { this.bytes.push(3, value); }
  reads(all: number[]): void { this.bytes.push(4, all.length, ...all.flatMap(word)); }
  mode(value: number): void { this.bytes.push(5, value & 0xfe); } // the 051960's first register, whose bit 0 ends an interrupt
  puts(to: number, all: number[]): void { this.bytes.push(6, ...word(to), ...word(all.length), ...all); }
  ends(): void { this.bytes.push(0); }
}

// The game's ROM with the program. It blackens the colours, does the first part of the list while nothing can be seen, up to its first end, and a part in each vertical blank from then on, until the list ends with a 7.
function programOf(set: GameSet, orders: Orders, r: Random): Uint8Array {
  const m = MAPS[set.root], own = m.window === 0 ? null : m.window + 0x3800;
  const maincpu = Uint8Array.from({ length: extent(set, 'maincpu') }, () => r(256)); // so that no two ROMs are alike
  const list = [...orders.bytes, 7];
  if (list.length > PROGRAM - LIST) throw new Error('too long a list');
  maincpu.set(list, m.fixed);
  const at = (n: number): string => hex(m.ram + n);
  // At first the RAM's bytes from 100 on: the interrupts so far, 101: one came, 102: the list, 104: the next result, 106: the mode, 108: for a copy
  const code = assemble052001(`
        .org ${hex(PROGRAM)}
start:  ORCC #$50
        LDS #${at(0x100)}
        ${m.shows}
        LDX #${hex(m.colours)}
        LDU #${hex(2 * m.shades)}
        CLRA
        BSET
        LDX #${at(RESULTS)}
        STX ${at(0x104)}
        LDY #${hex(LIST)}
        JSR next
        JSR ends
frame:  ANDCC #$ef
wait:   LDA ${at(0x101)}
        BEQ wait
        ORCC #$10
        CLR ${at(0x101)}
        JSR next
        BRA frame

next:   LDA ,Y+
        BEQ done
        DECA
        BEQ writes
        DECA
        BEQ copy
        DECA
        BEQ lines
        DECA
        BEQ reads
        DECA
        BEQ mode
        DECA
        BEQ puts
stop:   BRA stop
done:   RTS
writes: LDB ,Y+
write:  LDX ,Y++
        LDA ,Y+
        STA ,X
        DECBJNZ write
        BRA next
copy:   LDX ,Y++
        LDU ,Y++
        STU ${at(0x108)}
        LDU ,Y++
        STY ${at(0x102)}
        LDY ${at(0x108)}
        BMOVE
        LDY ${at(0x102)}
        BRA next
lines:  SETLINE ,Y+
        BRA next
reads:  LDB ,Y+
        LDU ${at(0x104)}
read:   LDX ,Y++
        LDA ,X
        STA ,U+
        DECBJNZ read
        STU ${at(0x104)}
        BRA next
mode:   LDA ,Y+
        STA ${at(0x106)}
        STA ${hex(m.window + 0x3800)}
        BRA next
puts:   LDX ,Y++
        LDU ,Y++
        BMOVE
        BRA next

irq:    INC ${at(0x100)}
        INC ${at(0x101)}
        JSR ends
        RTI
ends:   ${own ? `LDA ${at(0x106)}
        ORA #1
        STA ${hex(own)}` : `CLRA
        STA $1d00
        LDA #4
        STA $1d00`}
        RTS
        .org $fff6
        .word start, irq, start, start, start
`);
  for (const [a, b] of code) maincpu[m.fixed + a - 0x8000] = b;
  return maincpu;
}

const z80 = (source: string): Uint8Array => assembleZ80(new Map([['p.asm', source]]), 'p.asm').memory.slice(0, 0x8000);
const SILENT = z80('        org 0\n        di\nhere    jr here\n');

// Pictures: tiles, sprites, scrolls of each kind, shadows, the layers' order and the picture turned around, others of each after each picture.
function picture(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed), set = setOf(all, name), m = MAPS[set.root], w = m.window;
  const sprite = (): number[] => {
    const down = r(4) === 0 ? r(512) : 20 + r(220), across = r(4) === 0 ? r(512) : 80 + r(340);
    const zoom = (): number => (r(2) === 0 ? 0 : r(64) << 2) | r(2) << 1;
    return [(r(8) === 0 ? 0 : 0x80) | r(128), r(256), r(256), r(256), zoom() | down >> 8, down & 255, zoom() | across >> 8, across & 255];
  };
  const some = (n: number): number[] => Array.from({ length: n }, () => r(256));
  const o = new Orders();
  // Random bytes for the memory that has no more need of being different from others come from the list itself.
  const noise = LIST + 9;
  o.puts(w, some(0x1800));
  o.copy(w + 0x2000, noise, 0x1800);
  o.puts(w + 0x3c00, Array.from({ length: 128 }, sprite).flat());
  o.puts(w + 0x1800, [...some(0x400), r(2) * 0x40]);
  o.writes([[0x1c80, 0], [0x1d00, 4], [0x1d80, r(256)], [0x1f00, r(256)], [0x1e80, 6], [0x3800, 0], [0x3801, 0]].map(([a, v]) => [w + a, v]));
  o.puts(w + 0x3810, some(0x3e0));
  o.ends();
  const MODES = [0x00, 0x03, 0x02, 0x04, 0x18, 0x10, 0x20, 0x1b, 0x12, 0x24, 0x01, 0x07];
  const colours = some(2 * m.shades);
  for (let k = 0; k < frames; k++) {
    const turned = k % 8 >= 6 ? 1 : 0, flip = r(4) * 2;
    if (k < 4) o.puts(m.colours + k * m.shades / 2, colours.slice(k * m.shades / 2, (k + 1) * m.shades / 2));
    if (set.root === 'super_contra') o.writes([[0x1f80, r(2) << 7 | r(16)]]);
    if (set.root === 'gang_busters') o.writes([[0x1f80, r(2) << 3]]);
    o.mode(turned << 3);
    o.writes([
      [w + 0x3801, [0, 0, 0, 1, 2, 4, 3][r(7)]],
      // MAME makes the tiles anew when bits 2..1 of 1E80 change, and not when 1C00 does.
      ...[[0x1c80, MODES[k % MODES.length]], [0x1c00, r(2) * 0x40], [0x1e80, flip ^ 2 | turned], [0x1e80, flip | turned], [r(2) ? 0x1d80 : 0x1f00, r(256)], [0x180c, r(256)], [0x1a00, r(256)], [0x1a01, r(256)], [0x380c, r(256)],
        [0x3a00, r(256)], [0x3a01, r(256)]].map(([a, v]): [number, number] => [w + a, v]),
      ...Array.from({ length: 12 }, (): [number, number] => [w + r(0x1800), r(256)]), ...Array.from({ length: 12 }, (): [number, number] => [w + 0x2000 + r(0x1800), r(256)]),
    ]);
    for (let n = 0; n < 6; n++) o.puts(w + 0x3c00 + 8 * r(128), sprite());
    o.ends();
  }
  return {
    name: `pictures, ${name}`, set: name, frames, held: [],
    storages: { maincpu: programOf(set, o, r), soundcpu: SILENT, tiles: pictureRom(extent(set, 'tiles'), r, 8), sprites: pictureRom(extent(set, 'sprites'), r, 32) },
  };
}

// The Z80 keeps each order that an interrupt tells it of, from 8100 on.
const ordersOf = (m: Map): Uint8Array => z80(`
        org 0
        di
        ld sp, 0x8080
        ld hl, 0x8100
        xor a
        im 1
        ei
here    halt
        jr here
        org 038h
        push af
        ld a, (${m.latch})
        ld (hl), a
        inc hl
        pop af
        ei
        ret
`);

// The boards' reads and writes other than pictures: in each vertical blank the 052001 writes to every memory, gives the Z80 an order, chooses banks, and reads the memories, the ROMs, also through the chips, and the
// controls, which change with every frame.
function busRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed), set = setOf(all, name), root = set.root, m = MAPS[root], w = m.window;
  const o = new Orders();
  o.ends();
  // Colours that nothing shown has, the RAM behind them, the chips' memories, and what of the window's page of registers is the 052109's.
  const shades = m.colours + 0x180, taken = root === 'konami_aliens' ? [8, 12] : root === 'crime_fighters' ? [8, 9, 10, 11, 12, 13, 14, 15] : root === 'block_hole' ? [4, 8, 12] : [0, 4, 8, 12, 24];
  const places = [m.ram + 0x17f0, shades, shades + 0x70, w, w + 0x17f0, w + 0x2000, w + 0x3780, w + 0x3c00, w + 0x3ff0];
  const free = Array.from({ length: 32 }, (_, n) => n).filter((n) => !taken.includes(n));
  const put = (at: number): [number, number] => [at + r(16), r(256)];
  for (let k = 0; k < frames; k++) {
    for (const second of [0, 1]) {
      const banks = r(root === 'konami_aliens' ? 24 : 16), rom = (k + second) % 3 === 0 ? 1 : 0, view = second;
      const control: [number, number][] = [];
      // The bank, the colours or the RAM behind them, and the tiles' ROM in the window.
      if (root === 'konami_aliens') { o.lines(banks); control.push([w + 0x1f88, view << 5]); }
      if (root === 'crime_fighters') o.lines(banks | view << 5 | r(2) << 7);
      if (root === 'super_contra') control.push([0x1f80, banks | view << 4]);
      if (root === 'gang_busters') { o.lines(banks); control.push([0x1f80, view | r(4) << 4]); }
      if (root === 'block_hole') o.lines(banks & 3 | view << 5);
      o.writes([...control, ...places.flatMap((at) => [put(at), put(at)]), ...Array.from({ length: 4 }, (): [number, number] => [w + 0x1f80 + free[r(free.length)], r(256)]),
        [w + 0x1e00, r(256)], [w + 0x1d80, r(256)], [w + 0x1f00, r(256)], [w + 0x3802, r(256)], [w + 0x3803, r(256)], [w + 0x3804, r(256)]]);
      // In the first half the sprites' ROM, too, in every second picture.
      o.mode(k % 2 === 1 && second === 0 ? 0x20 : 0);
      if (rom) {
        if (root === 'konami_aliens') o.writes([[w + 0x1f88, view << 5 | 0x40]]);
        if (root === 'crime_fighters') o.lines(banks | view << 5 | 0x40);
        if (root === 'super_contra' || root === 'gang_busters') o.writes([[0x1f98, 1 | r(128) << 1]]);
        if (root === 'block_hole') o.lines(banks & 3 | view << 5 | 0x40);
      }
      o.reads([
        ...Array.from({ length: 32 }, (_, n) => w + 0x1f80 + n).filter(() => second === 0 || r(4) === 0),
        ...places.flatMap((at) => [at + r(16), at + r(16)]), ...Array.from({ length: 4 }, () => m.bank + r(0x2000)), 0x8000 + r(0x7d00), 0x8000 + r(0x7d00), w + r(0x1800), w + 0x2000 + r(0x1800),
        // MAME gives Super Contra's screen no vertical blank to read.
        ...(root === 'super_contra' || root === 'gang_busters' ? [] : [w + 0x3800]), w + 0x3801, w + 0x3c00 + r(0x400), w + 0x3804, w + 0x3805, w + 0x3806, w + 0x3807, w + 0x3c00 + r(0x400), w + 0x3806,
      ]);
      if (rom) {
        if (root === 'konami_aliens') o.writes([[w + 0x1f88, view << 5]]);
        if (root === 'crime_fighters') o.lines(banks | view << 5);
        if (root === 'super_contra' || root === 'gang_busters') o.writes([[0x1f98, r(128) << 1]]);
        if (root === 'block_hole') o.lines(banks & 3 | view << 5);
      }
    }
    const latch = w + 0x1f00 + (w ? 0x8c : 0x84);
    o.writes([[latch, r(256)], ...(w ? [] : [[0x1f88, r(256)] as [number, number]])]);
    o.ends();
  }
  return {
    name: `the bus, ${name}`, set: name, frames,
    held: Array.from({ length: frames }, (_, k) => Array.from({ length: 4 }, () => (k === 0 ? 0 : r(65536) & 0x9fff))),
    storages: {
      maincpu: programOf(set, o, r), soundcpu: ordersOf(m), tiles: Uint8Array.from({ length: extent(set, 'tiles') }, () => r(256)), sprites: Uint8Array.from({ length: extent(set, 'sprites') }, () => r(256)),
    },
  };
}

// The YM2151 or the 007232 of a board, at random, while the other is silent.
function soundRun(all: Sets, name: string, part: 'YM2151' | '007232', seed: number, frames: number, right?: true): BoardRun {
  const r = random(seed), set = setOf(all, name), m = MAPS[set.root], unit = 128;
  // MAME's recording has the first 20 ms twice or not at all, so nothing is heard in them.
  const rows: Row[] = [[0x8000, 0, Math.ceil((3579545 * 0.026) / unit)]];
  const limit = Math.floor((frames * 0.0165 * 3579545) / unit);
  const length = (): number => rows.reduce((n, [, , wait]) => n + wait + 1, 0);
  const storages: Record<string, Uint8Array> = {};
  const write = (register: number, value: number, wait = 1): void => { rows.push([m.opm, register, 1], [m.opm + 1, value, wait]); };
  if (part === 'YM2151') {
    for (let c = 0; c < 8; c++) { write(0x20 + c, r(4) * 0x40 | r(64)); write(0x28 + c, r(128)); write(0x30 + c, r(256)); }
    for (let o = 0; o < 32; o++) { write(0x40 + o, r(128)); write(0x60 + o, 24 + r(60)); write(0x80 + o, 0x10 + r(16) + r(4) * 64); write(0xa0 + o, r(32)); write(0xc0 + o, r(32)); write(0xe0 + o, r(256)); }
    while (length() < limit) write(8, (r(3) === 0 ? 0 : r(16) << 3) | r(8), 1 + r(40));
  } else {
    // MAME leaves out a sample of the second voice where the first one ends, so in the first half only the first plays, and in the second it begins again at its end.
    storages.samples = Uint8Array.from({ length: extent(set, 'samples') }, (_, i) => ((i & 0x1ffff) === 0x1fffe || r(700) === 0 ? 128 : 0) | r(128));
    const banks = storages.samples.length >> 17;
    const starts = (k: number, speed: number, at: number, wait: number): void => {
      [speed & 0xff, speed >> 8, at & 0xff, (at >> 8) & 0xff, at >> 16].forEach((x, i) => rows.push([m.player + 6 * k + i, x, 1]));
      rows.push([m.player + 6 * k + 5, r(256), wait]);
    };
    const voice = (k: number, loops: number): void => {
      // The highest speed only for the first: a voice that is already playing goes on over all that MAME finds missing at once, however much, and the described one over 33 samples at most.
      const speed = length() < 1000 ? 0xfff : (r(4) === 0 ? 0xf00 + r(256) : r(4096)) & 0xf7f;
      rows.push([m.player + 13, loops, 1], [m.player + 12, r(256), 1]);
      starts(k, speed, r(8) === 0 ? 0x1ff80 + r(100) : r(0x1ff00), 1 + r(60));
    };
    // MAME takes a new bank for the samples before it that it has not yet made, too, so the bank changes while both voices are at their end.
    const change = (): void => {
      rows.push([m.player + 13, 0, 1]);
      for (const k of [1, 0]) starts(k, 0xf00, 0x1fffe, 12);
      rows.push([m.player + 13, 0, 1]); // which has it make them
      if (m.banks) rows.push([m.banks, r(banks) | r(banks) << 2, 2]); else write(0x1b, r(4) << 6, 2);
    };
    while (length() < limit / 2) { change(); for (let n = 0; n < 3; n++) voice(0, r(2)); }
    while (length() < limit) { change(); for (let n = 0; n < 5; n++) voice(r(2), 1 | r(2) << 1); }
  }
  const o = new Orders();
  o.ends();
  return {
    name: `the ${part}${right ? ', right' : ''}, ${name}`, set: name, storages: { maincpu: programOf(set, o, r), soundcpu: player(rows, unit, 100), ...storages }, frames, held: [],
    sound: { of: part, rate: part === 'YM2151' ? 55930 : 27965, samples: Math.floor((part === 'YM2151' ? 55930 : 27965) * frames * 0.016) - 4, skip: 4, ...(right ? { right } : {}) },
  };
}

// MAME's sample from the board's signals: each chip's as a share of 1, times how loud the board makes it.
function soundOf(set: GameSet, of: string, right?: boolean): ReturnType<NonNullable<BoardCheck['sound']>> {
  const f = Math.fround;
  const whole = (v: number): number => Math.trunc(Math.max(-1, Math.min(1, v)) * 32767);
  if (of === 'YM2151') {
    const loud = f(set.root === 'konami_aliens' || set.root === 'block_hole' ? 0.6 : 1);
    if (set.root === 'crime_fighters') return { first: 1, strobe: 'board.opm.step', signals: [right ? 'board.opm.right' : 'board.opm.left'], mix: ([v]) => whole(f(v / 32768)) };
    return { first: 1, strobe: 'board.opm.step', signals: ['board.opm.left', 'board.opm.right'], mix: ([l, r]) => whole(f(f(f(l / 32768) * loud) + f(f(r / 32768) * loud))) };
  }
  const lower = set.root === 'konami_aliens' || set.root === 'crime_fighters'; // the first voice's volume is the port's lower half
  let volumes = 0xff; // when the chip made the sample, a step before it is heard
  return { first: 0, strobe: 'board.player_strobe', signals: ['board.player.level_a', 'board.player.level_b', 'board.player.port'], mix: ([a, b, port]) => {
    const part = (v: number, volume: number): number => f(f((v * 34 * (volume & 15)) / 32768) * f(0.2));
    const now = whole(f(part(a, lower ? volumes : volumes >> 4) + part(b, lower ? volumes >> 4 : volumes)));
    volumes = port;
    return now;
  } };
}

const NAMES = ['aliens', 'crimfght', 'scontra', 'gbusters', 'blockhl'];

export const KONAMI_052001: BoardCheck = {
  id: 'konami-052001-mame',
  machine: 'konami-052001',
  files: ['konami-052001/konami-052001', 'k052001/k052001', 'k052109/k052109', 'k051960/k051960', 'z80/z80', 'ym2151/ym2151', 'ym3812/ym3812', 'k007232/k007232', 'cabinet/cabinet'].map((f) => `machines/${f}.ugm`),
  ports: ['SYSTEM', 'P1', 'P2', 'P3', 'P4', 'DSW1', 'DSW2', 'DSW3'].map((tag) => ({ tag, bits: 8 })),
  frameTicks: (root) => (root === 'super_contra' || root === 'gang_busters' ? 101403 : 101376),
  memory: (set) => {
    const { ram, window } = MAPS[set.root];
    return [
      { storage: 'board.ram', at: window ? 0x400 : 0, bytes: 1, cpu: ':maincpu', from: ram, to: window ? 0x1fff : 0x57ff },
      { storage: 'board.sound_ram', bytes: 1, cpu: ':audiocpu', from: 0x8000, to: 0x87ff },
    ];
  },
  sound: (_rate, right, set, of) => soundOf(set, of!, right),
  runs: (all) => [
    ...NAMES.map((name, k) => picture(all, name, 1 + k, 40)), ...NAMES.map((name, k) => busRun(all, name, 11 + k, 24)),
    soundRun(all, 'aliens', 'YM2151', 31, 60), soundRun(all, 'crimfght', 'YM2151', 32, 60), soundRun(all, 'crimfght', 'YM2151', 32, 60, true), soundRun(all, 'scontra', 'YM2151', 33, 60),
    soundRun(all, 'aliens', '007232', 34, 60), soundRun(all, 'crimfght', '007232', 35, 60), soundRun(all, 'scontra', '007232', 36, 60),
  ],
  seen: [
    { pictures: '86a662a6b83796eda0ff7f6766ce05fca5071bd83d47989a97b98753efeed852', memory: 'e626199ed5e56d1e4ae3480f1c9d50eb811bb302172deffb62d7a609fa995f88' },
    { pictures: 'bf331b1e3a274daf9f07697707dcb9372a934268120914c0a54524cca7120422', memory: 'c22d27d612ed101f8fd2b58c3d7f4fdf591857ce2e499435a70402727f067771' },
    { pictures: '5449f0b5c99f2c13ab9a28c0f964db22c7d5750f351decccc367a7179097a8b5', memory: '9cf1ff8f12d23c8be3076e043bc15d6550dbeb7c14cf2872fecc6a7dde4e36c7' },
    { pictures: 'cdbadd6536ca99f8ce230611586bb1726ad9ea9a018365a37b4b04bbce5ea45d', memory: 'ac216e125552060643c35209927601485667b53db09c4f4fd32fde203fbc531d' },
    { pictures: 'ebad8ad98b988291ad758ab150bf4da98cab9848ca9885682a7639c807480086', memory: '56e7c496bb972ff096ccd7146e31309931aa7e412cf4ebd187a81b46b821e38a' },
    { pictures: '384adf3f1f609ce570bfefa7e2a644a1f543e7ee2367a161d36fbcba709753d7', memory: 'd4d8687ee3bc8d91f6446d31528b72d4dece6252e0caac29cefb09300eebd571' },
    { pictures: '6171b571f4e158b5ce3dab0e9c565caea7d77906b0dfe0b782c744a741b6c596', memory: 'c5beacfb66ab3b7dadc3ba0b5214a4700555be4d55ae73fda12fc9bba18f467d' },
    { pictures: '6171b571f4e158b5ce3dab0e9c565caea7d77906b0dfe0b782c744a741b6c596', memory: '479aae0282061f0fb1937debfd94c83e8f0b32822f997fe049d3b74df9df20d9' },
    { pictures: '6171b571f4e158b5ce3dab0e9c565caea7d77906b0dfe0b782c744a741b6c596', memory: '0f144e2e0a43e3bd155e922746f6a847156ed09f352aac97ed0d10f6998855f5' },
    { pictures: '384adf3f1f609ce570bfefa7e2a644a1f543e7ee2367a161d36fbcba709753d7', memory: 'bfed65b18f44fc877b1bbc070826e9cb9bb74bb302c79fcf7cdb8c60fe192894' },
    { pictures: 'ee8eb0720bd43b3de9f3a8e92bede1ebe97aa2a0c96dc6f504df93d2b51056a5', memory: '75a1f2d392dad006ba2bdaee5452efb6773cfc64565ea2e1c7153529ede2292e', sound: '33c6662b850a394c11b0393cb72884cdf0a35d20817dec804fe1b6a4ff24e533' },
    { pictures: '377911fbca3b690f717c8f3a1c53df98f751214434f060ea72bb57c9a0b8b1b2', memory: 'a185a2dd336a5aded584866713bb55daad29e56b0e4d1bbb4a16590e734e97ae', sound: 'a4753817d962ce623244e5dedc93367e6a0f27c45e690f593e9f8aef448386bc' },
    { pictures: '377911fbca3b690f717c8f3a1c53df98f751214434f060ea72bb57c9a0b8b1b2', memory: 'a185a2dd336a5aded584866713bb55daad29e56b0e4d1bbb4a16590e734e97ae', sound: '5bb459198449b4b3789a9004592dc27cdef005b099073395d5ec61ef4caa8694' },
    { pictures: '377911fbca3b690f717c8f3a1c53df98f751214434f060ea72bb57c9a0b8b1b2', memory: '7c396362e87abe7a319bc290fcf19ec9d32728bc6d4d77bcb163413aa8ae1d42', sound: 'd7089fde028aee44a2f48f1f7def297c65e371747f3fb4f6fe317d705ed02513' },
    { pictures: 'ee8eb0720bd43b3de9f3a8e92bede1ebe97aa2a0c96dc6f504df93d2b51056a5', memory: '75a1f2d392dad006ba2bdaee5452efb6773cfc64565ea2e1c7153529ede2292e', sound: 'd95a0e7d0a404e173693028ea2411adbda40437107d561000b4cb0145d16b69c' },
    { pictures: '377911fbca3b690f717c8f3a1c53df98f751214434f060ea72bb57c9a0b8b1b2', memory: 'a185a2dd336a5aded584866713bb55daad29e56b0e4d1bbb4a16590e734e97ae', sound: '7dd87c83f0393e3d3b9429084abd91636987cb12a28e0d69e553da226e085e59' },
    { pictures: '377911fbca3b690f717c8f3a1c53df98f751214434f060ea72bb57c9a0b8b1b2', memory: '7c396362e87abe7a319bc290fcf19ec9d32728bc6d4d77bcb163413aa8ae1d42', sound: '1556ca1badd6a1a39322d19da36ab196aa6bc6c2bfc6b0c0a001285b094079b4' },
  ],
};

export const konami052001Mame = checkOf(KONAMI_052001);
