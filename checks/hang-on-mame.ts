// Sega's board of Hang-On (machines/hang-on-board) against MAME's own driver for it, as checks/mame-board.ts compares a board:
// programs of UGM's own for the two 68000s and the Z80, with tiles, sprites and roads that UGM makes.

import { abs, Asm68k, imm } from './asm68k.ts';
import { checkOf, extent, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import { blanksProgram, random, type Words, type Write } from './m68k-blanks.ts';
import { bytes, LISTENER_2203, oldRoad, oldSprite, pause, roadRom, sampleRows, some, soundWriter, spritesRom, table, textWord, tilesRom, words, type Row } from './sega-16bit.ts';
import { SILENT } from './taito-sound.ts';
import type { Sets } from '../web/sets.ts';

const RAM = 0x20c000, TILES = 0x400000, TEXT = 0x410000, SPRITES = 0x600000, COLOURS = 0xa00000, ROAD = 0xc68000, SUB_RAM = 0xc7c000, PORTS = 0xe00000, SWITCHES = 0xe01000, MORE_PORTS = 0xe03000, MEASURED = 0xe03020;

// Before all else: the picture and the sound on, and the second 68000's interrupt off.
const begin = (a: Asm68k): void => {
  a.move('w', imm(0xa0), abs(PORTS + 6)).move('w', imm(0x70), abs(PORTS + 2)).move('w', imm(7), abs(PORTS + 4)).move('w', imm(0x89), abs(MORE_PORTS + 6)).move('w', imm(0x40), abs(MORE_PORTS));
};

const main = (first: Words[], blanks: Write[][], reads: number[] = [], enter: (a: Asm68k) => void = () => {}): Uint8Array =>
  blanksProgram({ ram: RAM, stack: RAM + 0x3f00, level: 4 }, first, blanks, reads, { start: begin, enter: (a) => { pause(a, 1500, 'beam'); enter(a); }, code: () => {}, data: () => {} }); // the board draws the picture a line after the interrupt

// The second 68000 does nothing.
const still = (): Uint8Array => { const a = new Asm68k(0); a.dcl(0x7ff00, 'start').label('start').stop(0x2700).b('ra', 'start'); return a.bytes(); };

function pictureRun(all: Sets, seed: number, frames: number, turned = false): BoardRun {
  const r = random(seed);
  const set = setOf(all, 'hangon');
  const one = (): number[] => oldSprite(r, 0);
  const lamps = (): number => 0x30 | (r(2) << 6) | (turned ? 0x80 : 0);
  const first: Words[] = [
    table(COLOURS, Array(2048).fill(0)), table(PORTS + 2, [lamps()]), table(SPRITES, [...Array.from({ length: 125 }, one).flat(), 0xffff, 0, 0, 0, 0, 0, 0, 0]),
    table(TILES, words(r, 0x2000)), table(TEXT, Array.from({ length: 2048 }, (_, i) => textWord(r, i))), table(ROAD, oldRoad(r)), table(COLOURS, words(r, 2048)),
  ];
  const blanks = Array.from({ length: frames }, (): Write[] => [
    ...some(r, 12, TEXT + 0xe80, 0xc0, (i) => textWord(r, 0x740 + i)), ...some(r, 4, TEXT, 2048, (i) => textWord(r, i)), ...some(r, 4, COLOURS, 2048, () => r(65536)), ...some(r, 16, ROAD, 1024, () => r(65536)),
    ...Array.from({ length: 8 }, () => { const n = SPRITES + 16 * r(124); return one().map((w, i): Write => [n + 2 * i, w]); }).flat(), [PORTS + 4, 1 | (r(4) << 1)], [PORTS + 2, lamps()],
  ]);
  return {
    name: `pictures${turned ? ' turned half round' : ''}`, set: 'hangon', frames, held: [],
    storages: {
      maincpu: main(first, blanks), subcpu: still(), soundcpu: SILENT, tiles: tilesRom(r, extent(set, 'tiles')), sprites: spritesRom(r, extent(set, 'sprites')), road: roadRom(r, extent(set, 'road')),
      zoom: bytes(r, extent(set, 'zoom')),
    },
  };
}

// The YM2203's voices at random. Its square waves are checked by checks/ym2203-ymfm.ts.
function ym2203Rows(r: (below: number) => number): Row[] {
  const rows: Row[] = [];
  const write = (register: number, value: number, wait = 1): void => { rows.push([0xd000, register, 1], [0xd001, value, wait]); };
  write(7, 0x3f);
  for (let c = 0; c < 3; c++) {
    for (let o = c; o < c + 16; o += 4) { write(0x30 + o, r(128)); write(0x40 + o, r(40)); write(0x50 + o, 0x10 + r(16) + r(4) * 64); write(0x60 + o, r(32)); write(0x70 + o, r(32)); write(0x80 + o, r(256)); }
    write(0xa4 + c, r(64)); write(0xa0 + c, r(256)); write(0xb0 + c, r(64));
  }
  while (rows.length < 1200) write(0x28, (r(3) === 0 ? 0 : r(16) << 4) | r(3), 1 + r(8));
  return rows;
}

function soundRun(all: Sets, part: 'FM' | 'samples', right: boolean, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const rows = part === 'samples' ? sampleRows(r, 0xe000, () => r(256)) : ym2203Rows(r);
  return {
    name: `the ${part === 'FM' ? "YM2203's voices" : 'samples'}, ${right ? 'right' : 'left'}`, set: 'hangon', frames, held: [],
    storages: { maincpu: main([], []), subcpu: still(), soundcpu: soundWriter(rows, 7, 36), pcm: bytes(r, extent(setOf(all, 'hangon'), 'pcm')) },
    sound: { of: part, ...(part === 'samples' ? { rate: 62500, samples: Math.floor(62500 * frames * 0.0166) } : { rate: 1000000, samples: Math.floor((1000000 / 18) * frames * 0.0166), every: 18, at: 9 }), ...(right ? { right } : {}) },
  };
}

// The reads and writes other than of pictures. In each vertical blank the first 68000 writes words where the board has what it can read back, sends the Z80 a byte, starts the ADC0804 on another
// voltage, interrupts the second, and reads those, the controls and the switches; the second changes words of its RAM and of the road's; in the ninth the first holds the second in reset for a while.
function busRun(all: Sets, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const ends = [TILES, TILES + 0x3fe0, TEXT, TEXT + 0xfe0, COLOURS, COLOURS + 0xfe0, SPRITES, SPRITES + 0x7e0, SUB_RAM, SUB_RAM + 0x20, ROAD, ROAD + 0xfe0];
  const blanks = Array.from({ length: frames }, (_, k): Write[] => [
    [MORE_PORTS, (k === 9 ? 0x60 : 0) | (k % 4) << 2], [MEASURED, 0], ...ends.flatMap((at) => some(r, 3, at, 8, () => r(65536))), [PORTS, r(256)], [MORE_PORTS, 0x40 | (k % 4) << 2],
  ]);
  const read = (at: number, count: number): number[] => Array.from({ length: count }, (_, i) => at + 2 * i);
  const reads = [
    MEASURED, ...read(SWITCHES, 4), ...read(PORTS, 2), ...read(MORE_PORTS, 3), ...ends.flatMap((at) => read(at, 4)), 0x208000, 0x210000, 0x100, 0x3fffe, 0xc00100, 0xc3fffe, 0xc40000, 0xc69000, SWITCHES + 0x1c0fc0, MEASURED,
  ];
  const second = new Asm68k(0);
  second.dcl(0x7ff00, 'start'); for (let v = 2; v < 64; v++) second.dcl(v === 28 ? 'asked' : 'stuck');
  second.label('stuck').b('ra', 'stuck').label('start').addq('w', 1, abs(0x7c100)).label('wait').stop(0x2000).b('ra', 'wait').label('asked').addq('w', 1, abs(0x7c102));
  pause(second, 25000, 'later').move('w', abs(0x7c000), abs(0x7c020)).move('w', abs(0x7c022), abs(0x7c002)).move('w', abs(0x7c000), abs(0x68004)).move('w', abs(0x68ffe), abs(0x7c024)).move('w', abs(0x3fffe), abs(0x7c026)).move('b', abs(0x7c023), abs(0x68003)).rte();
  const subcpu = bytes(r, 0x40000);
  subcpu.set(second.bytes());
  const maincpu = bytes(r, 0x40000);
  maincpu.set(main([table(COLOURS, words(r, 2048))], blanks, reads));
  const held = Array.from({ length: frames }, () => [r(65536)]);
  return { name: 'the bus', set: 'hangon', frames, held, motion: held.map((_, k): [number, number] => [k * r(9), 0]), storages: { maincpu, subcpu, soundcpu: LISTENER_2203, sprites: new Uint8Array(extent(setOf(all, 'hangon'), 'sprites')).fill(0xff) } };
}

const f = Math.fround;

export const HANG_ON: BoardCheck = {
  id: 'hang-on-mame',
  machine: 'hang-on-board',
  files: ['hang-on-board/hang-on-board', 'sega-16bit/picture', 'sega-16bit/mapper', 'sega-16bit/sound', 'segapcm/segapcm', 'm68000/m68000', 'z80/z80', 'ym2203/ym2203', 'ym2612/ym2612', 'ay38910/ay38910', 'ym2151/ym2151', 'ym3812/ym3812', 'y8950/y8950', 'i8255/i8255', 'cabinet/cabinet'].map((name) => `machines/${name}.ugm`),
  ports: ['SERVICE', 'UNKNOWN', 'COINAGE', 'DSW', 'ADC0', 'ADC1', 'ADC2'].map((tag) => ({ tag, bits: 8 })),
  frameTicks: () => 104802,
  memory: () => [{ storage: 'board.ram', bytes: 2, cpu: ':maincpu', from: RAM, to: RAM + 0x3e7f }, { storage: 'board.sub_ram', bytes: 2, cpu: ':subcpu', from: 0x7c000, to: 0x7fe7f }, { storage: 'board.sound.ram', bytes: 1, cpu: ':soundcpu', from: 0xc000, to: 0xc7bf }],
  sound: (_, right, __, of) => (of === 'FM' ? { first: 1, strobe: 'board.sound.fm_strobe', signals: ['board.sound.chip.fm'], mix: ([v]) => Math.trunc(f(f(v / 32768) * f(0.37)) * 32767) }
    : { first: 2, strobe: 'board.sound.pcm_strobe', signals: [right ? 'pcm_right' : 'pcm_left'], mix: ([v]) => (v === 32767 ? v : Math.trunc((v / 32768) * 32767)) }),
  runs: (all) => [pictureRun(all, 1, 20), pictureRun(all, 2, 20, true), soundRun(all, 'FM', false, 3, 20), soundRun(all, 'samples', false, 4, 20), soundRun(all, 'samples', true, 5, 20), busRun(all, 6, 20)],
  seen: [
    { pictures: '97154893a6db93c7b25d2c92ee313c17080876f5dcf9dc46f086d07b0526eb00', memory: '0d853cd8fb3c19506d4421167e333f28099aa9aeb2375dcbe234fb3f50f59a28' },
    { pictures: '32476b786b96313f8c9490226b5452de86205f7a5847621f2d929b528a81af0a', memory: '0d853cd8fb3c19506d4421167e333f28099aa9aeb2375dcbe234fb3f50f59a28' },
    { pictures: '677216a10e08bef468e77946e2005cb95286ad4292017e9131789dc436f0d483', memory: 'db3c02493e74dcb44dfecee4e069123cfe52a3fe500e27e1415476f50ead71cc', sound: '94cc9770acf32737d2aecbd7b2623d53f46fdcd23442f5211d0910633bf71b06' },
    { pictures: '677216a10e08bef468e77946e2005cb95286ad4292017e9131789dc436f0d483', memory: 'db3c02493e74dcb44dfecee4e069123cfe52a3fe500e27e1415476f50ead71cc', sound: '0d3b856fa6a51febe0b4df658831fb8927679ec7d6ef2301410e2079f68a9714' },
    { pictures: '677216a10e08bef468e77946e2005cb95286ad4292017e9131789dc436f0d483', memory: 'db3c02493e74dcb44dfecee4e069123cfe52a3fe500e27e1415476f50ead71cc', sound: 'c72e4873ac56d0452d49d3788a93c5d1c291eccb8af987cf311caa0ded07b134' },
    { pictures: '50eeefcb1a572794333227b20c557889471a4c8f7a4a3faad677310eebd4c87b', memory: 'b0287ae784c19c96dab280b2e631bca5c517e0df4733f46e14dd5fab9d5d54f8' },
  ],
};

export const hangOnMame = checkOf(HANG_ON);
