// Sega's X Board (machines/sega-x-board) against MAME's own driver for it, as checks/mame-board.ts compares a board:
// programs of UGM's own for the two 68000s and the Z80, with tiles, sprites and roads that UGM makes.

import { abs, Asm68k, imm } from './asm68k.ts';
import { checkOf, extent, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import { blanksProgram, random, type Words, type Write } from './m68k-blanks.ts';
import { bytes, LISTENER, newRoad, newSprite, pause, put, roadRom, sampleRows, some, soundWriter, spritesRom, table, textWord, tilesRom, words, type Random } from './sega-16bit.ts';
import { SILENT, ym2151Rows } from './taito-sound.ts';
import type { Sets } from '../web/sets.ts';

const RAM = 0x080000, MORE_RAM = 0x0a0000, TILES = 0x0c0000, TEXT = 0x0d0000, MULTIPLIER = 0x0e0000, DIVIDER = 0x0e4000, COMPARER = 0x0e8000, SPRITES = 0x100000, CHANGE = 0x110000, COLOURS = 0x120000,
  MEASURED = 0x130000, PORTS = 0x140000, MORE_PORTS = 0x150000, SUB_RAM = 0x280000, ROAD = 0x2ec000, ROAD_CONTROL = 0x2ee000, SECOND = 0x200000;

// Before all else: the picture and the sound on.
const begin = (a: Asm68k): void => { a.move('w', imm(0x0f), abs(PORTS + 12)).move('w', imm(0x21), abs(PORTS + 4)).move('w', imm(0x80), abs(PORTS + 6)); };

const main = (first: Words[], blanks: Write[][], reads: number[] = [], code: (a: Asm68k) => void = () => {}): Uint8Array => {
  const program = blanksProgram({ ram: RAM, stack: RAM + 0x3f00, level: 4, counted: 2, fallsRead: { 2: COMPARER + 0x12 } }, first, blanks, reads, {
    start: begin, enter: (a) => { pause(a, 1500, 'beam'); }, data: () => {}, // the board draws the picture a line after the interrupt
    code: (a) => { code(a); a.stop(0x2300); }, // MAME gives no interrupt before the first vertical blank
  });
  program.copyWithin(4 * 30, 4 * 28, 4 * 29); // where the comparer interrupts too, the level is 6
  return program;
};

// The second 68000 does nothing.
const still = (): Uint8Array => { const a = new Asm68k(0); a.dcl(0x83f00, 'start').label('start').stop(0x2700).b('ra', 'start'); return a.bytes(); };

const change = (list: number[]): Write[] => [[CHANGE, 0], ...put(SPRITES, list)];

function pictureRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const one = (): number[] => newSprite(r, true);
  const list = (): number[] => [...Array.from({ length: 255 }, one).flat(), 0xffff, 0, 0, 0, 0, 0, 0, 0];
  const first: Words[] = [
    table(COLOURS, words(r, 8192)), table(TILES, words(r, 0x8000)), table(TEXT, Array.from({ length: 2048 }, (_, i) => textWord(r, i))),
    table(SPRITES, list()), table(CHANGE, [0]), table(SPRITES, list()), table(ROAD, newRoad(r)), table(ROAD_CONTROL, [1]),
  ];
  const code = (a: Asm68k): void => {
    const road = newRoad(r);
    a.tst('w', abs(ROAD_CONTROL)).lea(abs('road'), 0).lea(abs(ROAD), 1).move('w', imm(2047), { mode: 0, reg: 0, ext: () => [] }).label('roads').move('w', { mode: 3, reg: 0, ext: () => [] }, { mode: 3, reg: 1, ext: () => [] }).db('f', 0, 'roads');
    a.b('ra', 'after').label('road').dcw(...road).label('after');
  };
  const blanks = Array.from({ length: frames }, (_, k): Write[] => [
    ...some(r, 8, TEXT + 0xe80, 0xc0, (i) => textWord(r, 0x740 + i)), ...some(r, 4, TEXT, 2048, (i) => textWord(r, i)), ...some(r, 4, COLOURS, 8192, () => r(65536)),
    ...some(r, 16, ROAD, 2048, () => r(65536)), [ROAD_CONTROL, k % 8], ...change(one()), ...Array.from({ length: 8 }, () => put(SPRITES + 16 * (1 + r(254)), one())).flat(),
  ]);
  return {
    name: `pictures, ${name}`, set: name, frames, held: [],
    storages: { maincpu: main(first, blanks, [], code), subcpu: still(), soundcpu: SILENT, tiles: tilesRom(r, extent(set, 'tiles')), sprites: spritesRom(r, extent(set, 'sprites')), road: roadRom(r, extent(set, 'road')) },
  };
}

// The YM2151's voices, or the sample player's channels, at random.
function soundRun(all: Sets, part: 'FM' | 'samples', right: boolean, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const fm = part === 'FM', rate = fm ? 62500 : 31250;
  return {
    name: `${fm ? 'the YM2151' : 'the samples'}, ${right ? 'right' : 'left'}`, set: 'aburner2', frames, held: [],
    storages: { maincpu: main([], []), subcpu: still(), soundcpu: soundWriter(fm ? ym2151Rows(r) : sampleRows(r, 0xf000, () => r(256)), 10), pcm: bytes(r, extent(setOf(all, 'aburner2'), 'pcm')) },
    sound: { of: part, rate, samples: Math.floor(rate * frames * 0.0166), ...(right ? { right } : {}) },
  };
}

// What the chips that reckon are given: factors, dividends and divisors of both kinds, and bounds with values.
const reckoning = (r: Random, multiplier: number, divider: number, comparer: number): Write[] => [
  [multiplier, r(65536)], [multiplier + 2, r(65536)],
  [divider, r(3) === 0 ? r(65536) : r(4) === 0 ? 0xffff : r(8)], [divider + 2, r(65536)], [divider + (r(2) === 0 ? 0x14 : 0x1c), r(12) === 0 ? 0 : r(65536)],
  [comparer, 0x8000 | r(0x7000)], [comparer + 2, r(0x7fff)], ...(r(4) === 0 ? [[comparer + 8, 0]] as Write[] : []), ...Array.from({ length: 1 + r(4) }, (): Write => [comparer + 4 + 8 * r(2), r(65536)]),
];
const reckoned = (multiplier: number, divider: number, comparer: number): number[] => [...[0, 2, 4, 6].map((k) => multiplier + k), ...[0, 2, 4, 6, 8, 10, 12].map((k) => divider + k), ...[0, 2, 4, 6, 8, 10, 12, 14].map((k) => comparer + k)];

// The reads and writes other than of pictures. In each vertical blank the first 68000 writes words where the board has what it can read back, lets both 68000s' chips reckon, sends the Z80 a byte, starts
// the ADC0804 on another voltage, sets the counter of lines, which interrupts it, and reads those, the controls and the switches; the second changes words of its RAM and of the road's, and lets its chips
// reckon, in its own time after it; in the ninth the first resets the second.
function busRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const ends = [MORE_RAM, MORE_RAM + 0x3fe0, TILES, TILES + 0xffe0, TEXT, TEXT + 0xfe0, COLOURS, COLOURS + 0x3fe0, SPRITES, SPRITES + 0xfe0, SUB_RAM, SUB_RAM + 0x20, SUB_RAM + 0x20000, ROAD, ROAD + 0xfe0];
  const chips = [MULTIPLIER, DIVIDER, COMPARER] as const, others = [0x2e0000, 0x2e4000, 0x2e8000] as const;
  const blanks = Array.from({ length: frames }, (_, k): Write[] => [
    [PORTS + 4, 0x21 | (k % 8) << 2], [MEASURED, 0], ...ends.flatMap((at) => some(r, 3, at, 8, () => r(65536))), ...reckoning(r, ...chips), ...reckoning(r, ...others),
    ...(k % 3 === 0 ? [[CHANGE, 1]] as Write[] : []), [COMPARER + 0x16, r(256)], ...(k === 0 || k > 33 ? [[COMPARER + 0x10, 0x1000 - 20 - r(200)], [COMPARER + 0x14, 1]] as Write[] : []),
  ]);
  const read = (at: number, count: number): number[] => Array.from({ length: count }, (_, i) => at + 2 * i);
  const reads = [
    MEASURED, ...read(PORTS, 5), ...read(MORE_PORTS, 6), ...ends.flatMap((at) => read(at, 4)), ...reckoned(...chips), ...reckoned(...others), ROAD_CONTROL, ...read(ROAD, 4), 0x3f8020, 0x3fc000, RAM + 0x4020,
    0x7fffe, SECOND + 0x7fffe, 0x100, 0x160000, 0x2f0000, 0x300000, MEASURED,
  ];
  const second = new Asm68k(0);
  second.dcl(0x83f00, 'start'); for (let v = 2; v < 64; v++) second.dcl(v === 28 ? 'blank' : 'stuck');
  second.label('stuck').b('ra', 'stuck').label('start').addq('w', 1, abs(0x80100)).label('wait').stop(0x2000).b('ra', 'wait').label('blank').addq('w', 1, abs(0x80102));
  pause(second, 40000, 'later').move('w', abs(0x80000), abs(0x80020)).move('w', abs(0x80022), abs(0x80002)).move('w', abs(0x80000), abs(0xec004)).move('w', abs(0xecffe), abs(0x80024)).move('w', abs(0x7fffc), abs(0x80026)).move('b', abs(0x80023), abs(0xec003));
  for (const [at, word] of reckoning(r, 0xe0000, 0xe4000, 0xe8000)) second.move('w', imm(word), abs(at));
  second.move('w', abs(0x80020), abs(0xe0000)).move('w', abs(0x80002), abs(0xe4014)).move('w', abs(0x80004), abs(0xe8004));
  reckoned(0xe0000, 0xe4000, 0xe8000).forEach((at, k) => second.move('w', abs(at), abs(0x81000 + 2 * k)));
  second.rte();
  const subcpu = bytes(r, 0x80000), maincpu = bytes(r, 0x80000);
  subcpu.set(second.bytes());
  const program = blanksProgram({ ram: RAM, stack: RAM + 0x3f00, level: 4, counted: 2, fallsRead: { 2: COMPARER + 0x12 } }, [table(COLOURS, words(r, 8192))], blanks, reads, {
    start: begin, code: (a) => { a.stop(0x2300); }, data: () => {},
    enter: (a) => { pause(a, 1500, 'beam'); a.addq('w', 1, abs(RAM + 0x20)).cmpi('w', 9, abs(RAM + 0x20)).b('ne', 'goes').dcw(0x4e70).label('goes'); },
  });
  program.copyWithin(4 * 30, 4 * 28, 4 * 29);
  maincpu.set(program);
  const held = Array.from({ length: frames }, () => [r(65536)]);
  return {
    name: `the bus, ${name}`, set: name, frames, held, motion: held.map((_, k): [number, number] => [k * r(9), k * r(7)]), storages: { maincpu, subcpu, soundcpu: LISTENER },
  };
}

export const X_BOARD: BoardCheck = {
  id: 'x-board-mame',
  machine: 'sega-x-board',
  files: ['sega-x-board/sega-x-board', 'sega-16bit/picture', 'sega-16bit/mapper', 'sega-16bit/arithmetic', 'sega-16bit/sound', 'segapcm/segapcm', 'm68000/m68000', 'z80/z80', 'ym2151/ym2151', 'ym3812/ym3812', 'y8950/y8950', 'ym2203/ym2203', 'ym2612/ym2612', 'ay38910/ay38910', 'cabinet/cabinet'].map((f) => `machines/${f}.ugm`),
  ports: ['IO1PORTA', 'IO1PORTB', 'IO1PORTC', 'IO1PORTD', 'ADC0', 'ADC1', 'ADC2'].map((tag) => ({ tag: `mainpcb:${tag}`, bits: 8 })),
  frameTicks: () => 209602,
  memory: () => [
    { storage: 'ram', bytes: 2, cpu: ':mainpcb:maincpu', from: RAM, to: RAM + 0x3e7f }, { storage: 'sub_ram', bytes: 2, cpu: ':mainpcb:subcpu', from: 0x80000, to: 0x83e7f },
    { storage: 'sound.ram', bytes: 1, cpu: ':mainpcb:soundcpu', from: 0xf800, to: 0xffbf },
  ],
  sound: (_, right, __, of) => (of === 'FM' ? { first: 2, strobe: 'sound.fm_strobe', signals: [right ? 'sound.fm.right' : 'sound.fm.left'], mix: ([v]) => Math.trunc(Math.fround(Math.fround(v / 32768) * Math.fround(0.43)) * 32767) }
    : { first: 2, strobe: 'sound.pcm_strobe', signals: [right ? 'pcm_right' : 'pcm_left'], mix: ([v]) => (v === 32767 ? v : Math.trunc((v / 32768) * 32767)) }),
  runs: (all) => [
    pictureRun(all, 'aburner2', 1, 20), pictureRun(all, 'thndrbld1', 2, 20), soundRun(all, 'FM', false, 3, 20), soundRun(all, 'FM', true, 4, 20), soundRun(all, 'samples', false, 5, 20), soundRun(all, 'samples', true, 6, 20),
    busRun(all, 'aburner2', 7, 45), busRun(all, 'thndrbld1', 8, 20),
  ],
  seen: [
    { pictures: '79ea470d019ed198a53e8a7147e26ff31890597e2f77a42c78e5639c5f68f432', memory: 'bf910af6d80834807a5e219a1ab94e1dcf287fbcea523285275cd5121c96d1fb' },
    { pictures: 'bdf0d10fb52f574efcf4334d122aa0be835638a1bbf1de56a368a75b24ea4a4d', memory: 'bf910af6d80834807a5e219a1ab94e1dcf287fbcea523285275cd5121c96d1fb' },
    { pictures: '677216a10e08bef468e77946e2005cb95286ad4292017e9131789dc436f0d483', memory: 'c5590c7737c51a65ddb2f668fb9aa4aff2da18533dcc16d0db3b1d7334b2f3f3', sound: '53ddb12fce9e322f37009b25a7cf423d990451be0646b2300b1f9c1a4371615e' },
    { pictures: '677216a10e08bef468e77946e2005cb95286ad4292017e9131789dc436f0d483', memory: 'c5590c7737c51a65ddb2f668fb9aa4aff2da18533dcc16d0db3b1d7334b2f3f3', sound: '15384eb86a5bb6b4486e517ec43f72304479da2fd2c73890b12491293c2fcee0' },
    { pictures: '677216a10e08bef468e77946e2005cb95286ad4292017e9131789dc436f0d483', memory: 'c5590c7737c51a65ddb2f668fb9aa4aff2da18533dcc16d0db3b1d7334b2f3f3', sound: 'e2374956df78c3c6760c6e9b493155cfcbbefad09a52356f41a3a42c11948bc4' },
    { pictures: '677216a10e08bef468e77946e2005cb95286ad4292017e9131789dc436f0d483', memory: 'c5590c7737c51a65ddb2f668fb9aa4aff2da18533dcc16d0db3b1d7334b2f3f3', sound: 'a4de748a50861d845531bbd019cd4aa4ac8d9ad04423e509f0df3d10e11225c4' },
    { pictures: 'be5816812357b5bba589294b8a5524c40cfedcac3884f84d8f06cb6f6ebfd0ff', memory: 'a0694ff78336998c7913669a71add1aa8e2626f01a3e63ba08e2e3e23f6daf07' },
    { pictures: '6d62e040b95845ae40e246a01a590f6caadcdd19fd13b950db5ce4ea70ae4d4f', memory: '3df7895a69526ee02ed58f94b8bffcf71ddc9279d9992abaa9cbffe1230ade3e' },
  ],
};

export const xBoardMame = checkOf(X_BOARD);
