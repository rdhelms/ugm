// Sega's Y Board (machines/sega-y-board) against MAME's own driver for it, as checks/mame-board.ts compares a board:
// programs of UGM's own for the three 68000s and the Z80, with sprites of both kinds that UGM makes.

import { abs, Asm68k, imm } from './asm68k.ts';
import { checkOf, extent, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import { blanksProgram, random, type Words, type Write } from './m68k-blanks.ts';
import { bytes, LISTENER, oldSprite, pause, put, sampleRows, some, soundWriter, spritesRom, table, words, type Random } from './sega-16bit.ts';
import { SILENT, ym2151Rows } from './taito-sound.ts';
import type { Sets } from '../web/sets.ts';

const MULTIPLIER = 0x080000, SOUND = 0x082000, DIVIDER = 0x084000, SHARED = 0x0c0000, PORTS = 0x100000, MEASURED = 0x100040, FAR_SPRITES = 0x180000, TURNING = 0x180000, SPRITES = 0x188000, COLOURS = 0x190000,
  CHANGE = 0x198000, RAM = 0x1f0000, X_RAM = 0x1f8000;

// Port E of the 315-5296: the picture and the Z80 on, no 68000 held in reset.
const RUNS = 0x90;
const begin = (a: Asm68k): void => { a.move('w', imm(RUNS), abs(PORTS + 8)).move('w', imm(0x80), abs(PORTS + 14)).move('w', imm(0x98), abs(PORTS + 30)); };

// A program for one of the 68000s. Its interrupts last as long as a line, and the program for them longer.
const program = (ram: number, first: Words[], blanks: Write[][], reads: number[] = [], more: { start?: (a: Asm68k) => void; enter?: (a: Asm68k) => void } = {}): Uint8Array =>
  blanksProgram({ ram, stack: ram + 0x7f00, level: 4, counted: 2 }, first, blanks, reads, {
    start: more.start ?? (() => {}), data: () => {}, code: (a) => { a.stop(0x2300); }, // MAME gives no interrupt before the first vertical blank
    enter: (a) => { pause(a, 1500, 'beam'); more.enter?.(a); }, // the board draws the picture a line after the interrupt
    count: (a) => { pause(a.push(), 1500, 'line').pop(); },
  });
const main = (blanks: Write[][] = [], reads: number[] = [], enter?: (a: Asm68k) => void): Uint8Array => program(RAM, [], blanks, reads, { start: begin, enter });
const still = (): Uint8Array => { const a = new Asm68k(0); a.dcl(0x1ffff0, 'start').label('start').stop(0x2700).b('ra', 'start'); return a.bytes(); };

// The other picture's sprites: LISTED of them at the front of their RAM, each naming the next one drawn, and their colours behind those.
const LISTED = 240;
function farSprite(r: Random, next: number): number[] {
  const near = (): number => (r(8) === 0 ? r(4096) : 0x600 + r(512)), size = [0x200, 0x100 + r(0x200), 0x180 + r(0x100), r(0x800)][r(4)];
  return [
    (r(16) === 0 ? 0x5000 & r(65536) : 0) | (LISTED / 2 + r(0x7ff - LISTED / 2)), (r(2) << 12) | near(), (r(16) << 12) | near(), r(65536), r(12) === 0 ? r(500) : r(70),
    (r(3) === 0 ? r(8) : 7 - r(3)) << 12 | size, (r(8) << 12) | (r(16) << 8) | (((r(3) === 0 ? -1 : 1) * r(12)) & 0xff), next,
  ];
}
function farSprites(r: Random): number[] {
  const order = Array.from({ length: LISTED - 1 }, (_, i) => i + 1);
  for (let i = order.length - 1; i > 0; i--) { const j = r(i + 1); [order[i], order[j]] = [order[j], order[i]]; }
  const next = new Map([0, ...order].map((n, i) => [n, order[i] ?? 0]));
  return [...Array.from({ length: LISTED }, (_, i) => farSprite(r, next.get(i)!)).flat(), ...Array.from({ length: 0x8000 - 8 * LISTED }, () => (r(12) === 0 ? 0x1fe + r(40) : r(512)))];
}
// Words of 16 pixels, some empty; every bank the first one moved on.
function farRom(r: Random, size: number): Uint8Array {
  const bank = 0x80000, rom = new Uint8Array(size);
  for (let i = 0; i < bank; i += 8) { const empty = r(4) === 0, last = r(5) === 0; for (let k = 0; k < 8; k++) rom[i + k] = empty ? 0 : r(256); if (last) rom[i + 7] |= 0x0f; }
  for (let at = bank; at < size; at += bank) { const by = 8 * r(0x10000); rom.set(rom.subarray(by, bank), at); rom.set(rom.subarray(0, by), at + bank - by); }
  return rom;
}
// Between which places sprites are drawn, for each two lines, or that they are not.
const bound = (r: Random, i: number): number => (r(24) === 0 ? r(4) << 14 : 0) | (r(6) === 0 ? r(0x1000) : i % 2 === 0 ? 0x600 + r(60) : 0x7ff - r(60));
// How the picture is turned: where it begins, and the four steps.
function turning(r: Random): number[] {
  const upright = r(3) === 0, step = (): number => (upright ? 0 : r(0xa000) - 0x5000);
  const all = [r(0x800000), r(0x800000), upright ? 0x4000 : step(), upright ? 0x4000 : step(), step(), step()];
  return all.flatMap((v) => [(v >>> 16) & 0xffff, v & 0xffff]);
}

function pictureRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const turned = (): number[] => [...Array.from({ length: 0x3f0 }, (_, i) => bound(r, i)), ...turning(r), 0, 0, 0, 0];
  const list = [...Array.from({ length: 60 }, () => oldSprite(r, 3)).flat(), 0, 0, 0x8000, 0, 0, 0, 0, 0];
  const x = Array.from({ length: frames }, (): Write[] => Array.from({ length: 6 }, () => { const n = r(LISTED); return put(FAR_SPRITES + 16 * n, farSprite(r, 0).slice(0, 7)); }).flat());
  const y = Array.from({ length: frames }, (): Write[] => [
    ...put(TURNING + 0x7e0, turning(r)), ...some(r, 8, TURNING, 512, (i) => bound(r, i)), ...some(r, 4, COLOURS, 8192, () => r(65536)), ...Array.from({ length: 4 }, () => put(SPRITES + 16 * r(60), oldSprite(r, 3))).flat(),
  ]);
  return {
    name: `pictures, ${name}`, set: name, frames, held: [],
    storages: {
      maincpu: main(), soundcpu: SILENT, sprites: spritesRom(r, extent(set, 'sprites')), far_sprites: farRom(r, extent(set, 'far_sprites')), subx: program(X_RAM, [table(FAR_SPRITES, farSprites(r))], x),
      suby: program(RAM, [table(COLOURS, words(r, 8192)), table(SPRITES, list), table(TURNING, turned()), { at: RAM + 0x20, words: [0] }], y, [], { start: (a) => { a.tst('w', abs(CHANGE)); }, enter: (a) => { a.tst('w', abs(CHANGE)); } }),
    },
  };
}

// The YM2151's voices, or the sample player's channels, at random.
function soundRun(all: Sets, part: 'FM' | 'samples', right: boolean, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const fm = part === 'FM', rate = fm ? 62921 : 31460;
  return {
    name: `${fm ? 'the YM2151' : 'the samples'}, ${right ? 'right' : 'left'}`, set: 'gforce2', frames, held: [],
    storages: { maincpu: main(), subx: still(), suby: still(), soundcpu: soundWriter(fm ? ym2151Rows(r) : sampleRows(r, 0xf000, () => r(256)), fm ? 10 : 28), pcm: bytes(r, extent(setOf(all, 'gforce2'), 'pcm')) },
    sound: { of: part, rate, samples: Math.floor(rate * frames * 0.0166), ...(right ? { right } : {}) },
  };
}

// What the chips that reckon are given: factors, dividends and divisors of both kinds.
const reckoning = (r: Random): Write[] => [
  [MULTIPLIER, r(65536)], [MULTIPLIER + 2, r(65536)],
  [DIVIDER, r(3) === 0 ? r(65536) : r(4) === 0 ? 0xffff : r(8)], [DIVIDER + 2, r(65536)], [DIVIDER + (r(2) === 0 ? 0x14 : 0x1c), r(12) === 0 ? 0 : r(65536)],
];
const reckoned = [...[0, 2, 4, 6].map((k) => MULTIPLIER + k), ...[0, 2, 4, 6, 8, 10, 12].map((k) => DIVIDER + k)];

// The reads and writes other than of pictures. In each vertical blank the second and the third 68000 write words where the board has what they can read back, let their chips reckon, and read those; later the
// first one does the same, sends the Z80 a byte, chooses another voltage and reads it bit by bit, and reads the 315-5296 with the controls and the switches. In the ninth it holds the others in reset until the tenth.
function busRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const run = (ends: number[], reads: number[], more: (k: number) => Write[] = () => []): [Write[][], number[]] => [
    Array.from({ length: frames }, (_, k) => [...ends.flatMap((at) => some(r, 3, at, 8, () => r(65536))), ...reckoning(r), ...more(k)]),
    [...ends.flatMap((at) => Array.from({ length: 8 }, (_, i) => at + 2 * i)), ...reckoned, ...reads],
  ];
  const each = (count: number, at: number, by = 2): number[] => Array.from({ length: count }, (_, i) => at + by * i);
  const others = [SHARED, SHARED + 0x20, SHARED + 0x40];
  const [first, firstReads] = run([SHARED, SHARED + 0xfff0], [...each(16, PORTS), ...each(10, MEASURED, 0), ...each(8, SHARED + 0x20), ...each(8, SHARED + 0x40), 0x7fffe, 0x100, 0x90000, 0x1e0000, 0x1a0000, MULTIPLIER + 0x1ff8, DIVIDER + 0x1fe0], (k) => [
    [SOUND, r(256)], [PORTS + 28, r(256)], [PORTS + 6, r(256)], [PORTS + 10, r(256)], [PORTS + 30, k % 5 === 4 ? 0xb8 : 0x98], [PORTS + 8, RUNS | (k === 8 ? 0x0c : 0) | (k >> 2) % 3], [MEASURED + 2 * (k % 4), 0],
  ]);
  const [second, secondReads] = run([others[1], FAR_SPRITES, FAR_SPRITES + 0xfff0, X_RAM + 0x6000, X_RAM + 0x7ff0], [...each(8, SHARED), 0x3fffe, 0x40000, 0x190000, 0x1f0000]);
  const [third, thirdReads] = run([others[2], TURNING, TURNING + 0x7f0, SPRITES, SPRITES + 0xff0, COLOURS, COLOURS + 0x3ff0], [...each(8, SHARED), TURNING + 0x7800, SPRITES + 0x7000, COLOURS + 0x4000, CHANGE + 0x20, ...each(8, TURNING), 0x3fffe, 0x40000, 0x1a0000]);
  const inRom = (size: number, code: Uint8Array): Uint8Array => { const rom = bytes(r, size); rom.set(code); return rom; };
  const held = Array.from({ length: frames }, () => [r(65536)]);
  const sprites = new Uint8Array(extent(setOf(all, name), 'sprites')).fill(0xff);
  return {
    name: `the bus, ${name}`, set: name, frames, held, motion: held.map((_, k): [number, number] => [k * r(9), k * r(7)]),
    storages: {
      maincpu: inRom(0x80000, main(first, firstReads, (a) => { pause(a, 60000, 'later'); })), subx: inRom(0x40000, program(X_RAM, [table(FAR_SPRITES, [0x8000])], second, secondReads)),
      suby: inRom(0x40000, program(RAM, [table(COLOURS, words(r, 8192))], third, thirdReads)), soundcpu: LISTENER, sprites,
    },
  };
}

export const Y_BOARD: BoardCheck = {
  id: 'y-board-mame',
  machine: 'sega-y-board',
  files: ['sega-y-board/sega-y-board', 'sega-16bit/picture', 'sega-16bit/mapper', 'sega-16bit/arithmetic', 'sega-16bit/sound', 'segapcm/segapcm', 'm68000/m68000', 'z80/z80', 'ym2151/ym2151', 'ym3812/ym3812', 'y8950/y8950', 'ym2203/ym2203', 'ym2612/ym2612', 'ay38910/ay38910', 'cabinet/cabinet'].map((f) => `machines/${f}.ugm`),
  ports: ['P1', 'GENERAL', 'LIMITSW', 'DSW', 'COINAGE', ...[0, 1, 2, 3, 4, 5].map((k) => `ADC.${k}`)].map((tag) => ({ tag, bits: 8 })),
  frameTicks: () => 208336,
  memory: () => [
    { storage: 'ram', bytes: 2, cpu: ':maincpu', from: RAM, to: RAM + 0x7e7f }, { storage: 'x_ram', bytes: 2, cpu: ':subx', from: X_RAM, to: X_RAM + 0x7e7f }, { storage: 'y_ram', bytes: 2, cpu: ':suby', from: RAM, to: RAM + 0x7e7f },
    { storage: 'sound.ram', bytes: 1, cpu: ':soundcpu', from: 0xf800, to: 0xffbf },
  ],
  sound: (_, right, __, of) => (of === 'FM' ? { first: 1, strobe: 'sound.fm_strobe', signals: [right ? 'sound.fm.right' : 'sound.fm.left'], mix: ([v]) => Math.trunc(Math.fround(Math.fround(v / 32768) * Math.fround(0.43)) * 32767) }
    : { first: 1, strobe: 'sound.pcm_strobe', signals: [right ? 'pcm_right' : 'pcm_left'], mix: ([v]) => (v === 32767 ? v : Math.trunc((v / 32768) * 32767)) }),
  runs: (all) => [
    pictureRun(all, 'gforce2', 1, 20), pictureRun(all, 'rchase', 2, 20), soundRun(all, 'FM', false, 3, 20), soundRun(all, 'FM', true, 4, 20), soundRun(all, 'samples', false, 5, 20), soundRun(all, 'samples', true, 6, 20),
    busRun(all, 'gforce2', 7, 20), busRun(all, 'gloc', 8, 20),
  ],
  seen: [
    { pictures: '70de948a5d4cbdcc1d802284251baa8cbac08f2d7f3c38aafffeb93b5e9e2aea', memory: '11cf3985ec9bfa655c4257695c9307774be869fdb81e58aa3eadc340f6a7923a' },
    { pictures: '8d99862f9ec013af721cf2e2a0d79400dedc57d354bddab5de51d91f97895d31', memory: '11cf3985ec9bfa655c4257695c9307774be869fdb81e58aa3eadc340f6a7923a' },
    { pictures: '677216a10e08bef468e77946e2005cb95286ad4292017e9131789dc436f0d483', memory: 'b1de2fae7f51d1bb1f47bf3e7aad8c63e21aa04ca89e14f4fd6e86a0732e452b', sound: '98b249962e84dc4f424363a39ffb48fa8ffafcfc248c2bb7ff1c343d6e9d4a97' },
    { pictures: '677216a10e08bef468e77946e2005cb95286ad4292017e9131789dc436f0d483', memory: 'b1de2fae7f51d1bb1f47bf3e7aad8c63e21aa04ca89e14f4fd6e86a0732e452b', sound: 'c6c6e39d785f7b66bbd7b7a8b907323a6708d1b586bfae22e5aeaee13d8441b3' },
    { pictures: '677216a10e08bef468e77946e2005cb95286ad4292017e9131789dc436f0d483', memory: 'b1de2fae7f51d1bb1f47bf3e7aad8c63e21aa04ca89e14f4fd6e86a0732e452b', sound: '489d1c2a1565e010a1564ae9efadbbb00891875f02b07a044b7c9b1d616f74c8' },
    { pictures: '677216a10e08bef468e77946e2005cb95286ad4292017e9131789dc436f0d483', memory: 'b1de2fae7f51d1bb1f47bf3e7aad8c63e21aa04ca89e14f4fd6e86a0732e452b', sound: '8a7d6995165b597e78a6621b84f4d31f9b6ce685bae13a9217fb8f0936783b38' },
    { pictures: '90951983216c84b4ea46115d68d9e588ad73732e139beb722c052588f90ee8ea', memory: 'be8c248c328ed4e6618515f2c4dc47b1309f2462814354b2abe01b5bc88e62c9' },
    { pictures: '8c6c908444656d8a6e92bd7e8699a4c55f8ca21f3ee8012b465ccb80ecb5c9e7', memory: '1b856517a61547f49034e13515cde59cc1a3800a1cf41a54cae31645a2f30f89' },
  ],
};

export const yBoardMame = checkOf(Y_BOARD);
