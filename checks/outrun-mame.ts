// Sega's boards of Out Run and Super Hang-On (machines/outrun-board) against MAME's own driver for them, as checks/mame-board.ts compares a board:
// programs of UGM's own for the two 68000s and the Z80, with tiles, sprites and roads that UGM makes.

import { abs, Asm68k, imm } from './asm68k.ts';
import { checkOf, extent, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import { blanksProgram, random, type Words, type Write } from './m68k-blanks.ts';
import { bytes, LISTENER, newRoad, newSprite, pause, put, roadRom, sampleRows, some, soundWriter, spritesRom, table, textWord, tilesRom, words, type Random } from './sega-16bit.ts';
import { SILENT, ym2151Rows } from './taito-sound.ts';
import type { Sets } from '../web/sets.ts';

// Where the programs let the mapper put what the first 68000 meets: each region's size and place.
const MAP = [[2, 0x00], [1, 0x10], [0, 0x12], [0, 0x13], [0, 0x14], [3, 0x20], [0, 0xfd], [0, 0xfd]];
const RAM = 0x060000, TILES = 0x100000, TEXT = 0x110000, COLOURS = 0x120000, SPRITES = 0x130000, OUTSIDE = 0x140000, SUB_RAM = 0x260000, ROAD = 0x280000, ROAD_CONTROL = 0x290000, MAPPER = 0xfe0000;

const isSuper = (name: string): boolean => name.startsWith('shangon');

// Before all else: the map, the picture and the sound on.
function begin(a: Asm68k, name: string): void {
  MAP.forEach(([size, at], k) => a.move('w', imm(size), abs(MAPPER + 0x20 + 4 * k)).move('w', imm(at), abs(MAPPER + 0x22 + 4 * k)));
  if (isSuper(name)) a.move('w', imm(0x20), abs(OUTSIDE)).move('w', imm(1), abs(OUTSIDE + 0x20));
  else a.move('w', imm(0x90), abs(OUTSIDE + 6)).move('w', imm(0x21), abs(OUTSIDE + 4)).move('w', imm(0x80), abs(OUTSIDE + 0x20));
}

const main = (name: string, first: Words[], blanks: Write[][], reads: number[] = [], code: (a: Asm68k) => void = () => {}): Uint8Array =>
  blanksProgram({ ram: RAM, stack: RAM + 0x7f00, level: 4, counted: 2 }, first, blanks, reads, {
    start: (a) => begin(a, name),
    enter: (a) => { pause(a, 1500, 'beam'); }, // the board draws the picture a line after the interrupt
    code: (a) => { code(a); a.stop(0x2300); }, // MAME gives the interrupts of a picture's lines from the first vertical blank on
    data: () => {},
  });

// The second 68000 does nothing.
const still = (): Uint8Array => { const a = new Asm68k(0); a.dcl(0x67f00, 'start').label('start').stop(0x2700).b('ra', 'start'); return a.bytes(); };

const TURN = 0x70; // Out Run's sprites change over
const change = (list: number[]): Write[] => [[OUTSIDE + TURN, 0], ...put(SPRITES, list)];

function pictureRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const one = (): number[] => newSprite(r, false);
  const list = (): number[] => [...Array.from({ length: 255 }, one).flat(), 0xffff, 0, 0, 0, 0, 0, 0, 0];
  const first: Words[] = [
    table(COLOURS, words(r, 4096)), table(TILES, words(r, 0x8000)), table(TEXT, Array.from({ length: 2048 }, (_, i) => textWord(r, i))),
    table(SPRITES, list()), table(OUTSIDE + TURN, [0]), table(SPRITES, list()), table(ROAD, newRoad(r)), table(ROAD_CONTROL, [1]),
  ];
  const code = (a: Asm68k): void => {
    const road = newRoad(r);
    a.tst('w', abs(ROAD_CONTROL)).lea(abs('road'), 0).lea(abs(ROAD), 1).move('w', imm(2047), { mode: 0, reg: 0, ext: () => [] }).label('roads').move('w', { mode: 3, reg: 0, ext: () => [] }, { mode: 3, reg: 1, ext: () => [] }).db('f', 0, 'roads');
    a.b('ra', 'after').label('road').dcw(...road).label('after');
  };
  const blanks = Array.from({ length: frames }, (_, k): Write[] => [
    ...some(r, 8, TEXT + 0xe80, 0xc0, (i) => textWord(r, 0x740 + i)), ...some(r, 4, TEXT, 2048, (i) => textWord(r, i)), ...some(r, 4, COLOURS, 4096, () => r(65536)),
    ...some(r, 16, ROAD, 2048, () => r(65536)), [ROAD_CONTROL, k % 4], ...change(one()), ...Array.from({ length: 8 }, () => put(SPRITES + 16 * (1 + r(254)), one())).flat(),
  ]);
  return {
    name: `pictures, ${name}`, set: name, frames, held: [],
    storages: {
      maincpu: main(name, first, blanks, [], code), subcpu: still(), soundcpu: SILENT,
      tiles: tilesRom(r, extent(set, 'tiles')), sprites: spritesRom(r, extent(set, 'sprites')), road: roadRom(r, extent(set, 'road')),
    },
  };
}

// The YM2151's voices, or the sample player's channels, at random.
function soundRun(all: Sets, name: string, part: 'FM' | 'samples', right: boolean, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const fm = part === 'FM', rate = fm ? 62500 : 31250;
  return {
    name: `${fm ? 'the YM2151' : 'the samples'}, ${right ? 'right' : 'left'}, ${name}`, set: name, frames, held: [],
    storages: { maincpu: main(name, [], []), subcpu: still(), soundcpu: soundWriter(fm ? ym2151Rows(r) : sampleRows(r, 0xf000, () => r(256)), 10), pcm: bytes(r, extent(set, 'pcm')) },
    sound: { of: part, rate, samples: Math.floor(rate * frames * 0.0166), ...(right ? { right } : {}) },
  };
}

// The reads and writes other than of pictures. In each vertical blank the first 68000 writes words where the board has what it can read back, sends the Z80 a byte, starts the ADC0804 on another
// voltage, and reads those, the controls and the switches; the second changes words of its RAM and of the road's in its own time after it; in the ninth the first resets the second.
function busRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const over = isSuper(name);
  const adc = OUTSIDE + (over ? 0x3020 : 0x30), switches = OUTSIDE + (over ? 0x1000 : 0x10);
  const blanks = Array.from({ length: frames }, (_, k): Write[] => [
    ...(over ? [[OUTSIDE, 0x20 | (k & 3) << 6], [adc, 0]] : [[OUTSIDE + 4, 0x21 | (k % 5) << 2], [OUTSIDE + 2, r(16)], [adc, 0]]) as Write[],
    ...[TILES, TILES + 0xffe0, TEXT, TEXT + 0xfe0, COLOURS, COLOURS + 0x1fe0, SPRITES, SPRITES + 0xfe0, SUB_RAM, SUB_RAM + 0x20, ROAD, ROAD + 0xfe0].flatMap((at) => some(r, 3, at, 8, () => r(65536))),
    ...(k % 3 === 0 ? [[OUTSIDE + (over ? 0x20 : TURN), 1]] as Write[] : []), [MAPPER + 6, r(256)],
  ]);
  const read = (at: number, count: number): number[] => Array.from({ length: count }, (_, i) => at + 2 * i);
  const reads = [
    adc, ...read(switches, 4), ...(over ? [] : read(OUTSIDE, 3)), ...[TILES, TILES + 0xffe0, TEXT, TEXT + 0xfe0, COLOURS, COLOURS + 0x1fe0, SPRITES, SPRITES + 0xfe0, SUB_RAM, SUB_RAM + 0x20, ROAD, ROAD + 0xfe0].flatMap((at) => read(at, 4)),
    ROAD_CONTROL, ...read(ROAD, 4), 0x200000, 0x25fffe, 0x100, adc,
  ];
  const second = new Asm68k(0);
  second.dcl(0x67f00, 'start'); for (let v = 2; v < 64; v++) second.dcl(v === 28 ? 'blank' : 'stuck');
  second.label('stuck').b('ra', 'stuck').label('start').addq('w', 1, abs(0x60100)).label('wait').stop(0x2000).b('ra', 'wait').label('blank').addq('w', 1, abs(0x60102));
  pause(second, 25000, 'later').move('w', abs(0x60000), abs(0x60020)).move('w', abs(0x60022), abs(0x60002)).move('w', abs(0x60000), abs(0x80004)).move('w', abs(0x80ffe), abs(0x60024)).move('w', abs(0x5fffe), abs(0x60026)).move('b', abs(0x60023), abs(0x80003)).rte();
  const subcpu = bytes(r, 0x60000);
  subcpu.set(second.bytes());
  const maincpu = blanksProgram({ ram: RAM, stack: RAM + 0x7f00, level: 4, counted: 2 }, [table(COLOURS, words(r, 4096))], blanks, reads, {
    start: (a) => begin(a, name),
    enter: (a) => { pause(a, 1500, 'beam'); a.addq('w', 1, abs(RAM + 0x20)).cmpi('w', 9, abs(RAM + 0x20)).b('ne', 'goes').dcw(0x4e70).label('goes'); },
    code: (a) => { a.stop(0x2300); }, data: () => {},
  });
  // Out Run's wheel stays where it is, because its gear lever, which MAME turns over at each press, is not one of the axes that this check follows.
  const held = Array.from({ length: frames }, () => [r(65536) & (over ? 0xffff : 0xf000)]);
  return { name: `the bus, ${name}`, set: name, frames, held, ...(over ? { motion: held.map((_, k): [number, number] => [k * r(9), 0]) } : {}), storages: { maincpu, subcpu, soundcpu: LISTENER } };
}

export const OUTRUN: BoardCheck = {
  id: 'outrun-mame',
  machine: 'outrun-board',
  files: ['outrun-board/outrun-board', 'sega-16bit/picture', 'sega-16bit/mapper', 'sega-16bit/sound', 'segapcm/segapcm', 'm68000/m68000', 'z80/z80', 'ym2151/ym2151', 'ym3812/ym3812', 'y8950/y8950', 'i8255/i8255', 'cabinet/cabinet'].map((f) => `machines/${f}.ugm`),
  ports: ['SERVICE', 'UNKNOWN', 'COINAGE', 'DSW', 'ADC.0', 'ADC.1', 'ADC.2'].map((tag) => ({ tag, bits: 8 })),
  frameTicks: () => 166520,
  memory: () => [{ storage: 'ram', bytes: 2, cpu: ':maincpu', from: RAM, to: RAM + 0x7e7f }, { storage: 'sub_ram', bytes: 2, cpu: ':subcpu', from: 0x60000, to: 0x67e7f }, { storage: 'sound.ram', bytes: 1, cpu: ':soundcpu', from: 0xf800, to: 0xffbf }],
  sound: (_, right, __, of) => (of === 'FM' ? { first: 2, strobe: 'sound.fm_strobe', signals: [right ? 'sound.fm.right' : 'sound.fm.left'], mix: ([v]) => Math.trunc(Math.fround(Math.fround(v / 32768) * Math.fround(0.43)) * 32767) }
    : { first: 2, strobe: 'sound.pcm_strobe', signals: [right ? 'pcm_right' : 'pcm_left'], mix: ([v]) => (v === 32767 ? v : Math.trunc((v / 32768) * 32767)) }),
  runs: (all) => [pictureRun(all, 'outrun', 1, 20), pictureRun(all, 'shangon', 2, 20), soundRun(all, 'outrun', 'FM', false, 3, 20), soundRun(all, 'shangon', 'FM', true, 4, 20), soundRun(all, 'outrun', 'samples', false, 5, 20), soundRun(all, 'shangon', 'samples', true, 6, 20), busRun(all, 'outrun', 7, 20), busRun(all, 'shangon', 8, 20)],
  seen: [
    { pictures: '8a1d793c61d429e730e1469a15e2b7d53d8273b11dd0a32f5026b0e25ce107a4', memory: 'c34810900c7aa4098b542ad0a74f8cda7058b1fcdb7e01f4bed47b876949d196' },
    { pictures: '157158e928f04122694477f55ec59af85e71b3bca8970d1f03e7497873715698', memory: 'd38680716f9bf5d3efe6ece31dec5286ca4b7ae7bcd9d18932ca844f92b2e136' },
    { pictures: '677216a10e08bef468e77946e2005cb95286ad4292017e9131789dc436f0d483', memory: 'f460ca01df94016a4833a09cbb5532747e67576b2f8430dfc34172e0abbb4c0f', sound: '54ba5892addc8cc4761bc784f45a0e2f129ddeb1632631bffafc714204389b27' },
    { pictures: '677216a10e08bef468e77946e2005cb95286ad4292017e9131789dc436f0d483', memory: '72ceb4b13685a3f6ca55a1918db0026652b6ee832e496757dbbf12866eb4d01e', sound: '15384eb86a5bb6b4486e517ec43f72304479da2fd2c73890b12491293c2fcee0' },
    { pictures: '677216a10e08bef468e77946e2005cb95286ad4292017e9131789dc436f0d483', memory: 'f460ca01df94016a4833a09cbb5532747e67576b2f8430dfc34172e0abbb4c0f', sound: '0700c9a4c11b9cfebba5e4cdbe6b9394f746cff876d1139d5bf9703ee6f00683' },
    { pictures: '677216a10e08bef468e77946e2005cb95286ad4292017e9131789dc436f0d483', memory: '72ceb4b13685a3f6ca55a1918db0026652b6ee832e496757dbbf12866eb4d01e', sound: '59a634d37820d6990546d34950adeb777853fdd6f3325b18e7fb6875314e1f41' },
    { pictures: '0636207dcd0ddf72e4cee7c482264fef1f839818707853d884838de989425d06', memory: '5f5c9bbc777ef93a2200492de730edb184bacc8fc62dd8bd184e048e227dfe85' },
    { pictures: '99b491397cffe204747b2a8ec18f05cd0367b383bb4a495e7f623d58d4ae05b0', memory: '5972be301d298b93bf3209be8637ae932b3eb5b2e0b75fcbb25c35bceae8544e' },
  ],
};

export const outrunMame = checkOf(OUTRUN);
