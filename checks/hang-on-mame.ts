// Sega's boards of Hang-On and of Space Harrier (machines/hang-on-board) against MAME's own driver for them, as checks/mame-board.ts compares a board:
// programs of UGM's own for the two 68000s, the Z80 and Space Harrier's 8751, with tiles, sprites and roads that UGM makes.

import { abs, Asm68k, imm } from './asm68k.ts';
import { assemble8051 } from './asm8051.ts';
import { checkOf, extent, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import { blanksProgram, random, type Words, type Write } from './m68k-blanks.ts';
import { bytes, LISTENER_2203, oldRoad, oldSprite, pause, roadRom, sampleRows, some, soundWriter, spritesRom, table, textWord, tilesRom, words, type Row } from './sega-16bit.ts';
import { SILENT } from './taito-sound.ts';
import type { Sets } from '../web/sets.ts';

// Where the first 68000 of each has what; `ticks` says how many of its cycles go into one of Hang-On's.
// Of Space Harrier's tiles' RAM only the lower half is written: MAME has room for the tiles of no more, and stops with a fault of its own.
type Place = { set: string; harrier: 0 | 1; ticks: number; ram: number; tiles: number; tileWords: number; text: number; sprites: number; spriteWords: number; colours: number; subRam: number; ports: number; switches: number; morePorts: number; measured: number; nothing: number[] };
const HANGON: Place = {
  set: 'hangon', harrier: 0, ticks: 1, ram: 0x20c000, tiles: 0x400000, tileWords: 0x2000, text: 0x410000, sprites: 0x600000, spriteWords: 0x400, colours: 0xa00000, subRam: 0xc7c000, ports: 0xe00000, switches: 0xe01000, morePorts: 0xe03000, measured: 0xe03020,
  nothing: [0x208000, 0x210000, 0x100, 0x3fffe, 0xc00100, 0xc3fffe, 0xc40000, 0xc69000, 0xe01000 + 0x1c0fc0], // some ROM too, and the switches at another address
};
const SHARRIER: Place = {
  set: 'sharrier', harrier: 1, ticks: 10 / 6.2937, ram: 0x40000, tiles: 0x100000, tileWords: 0x2000, text: 0x108000, sprites: 0x130000, spriteWords: 0x800, colours: 0x110000, subRam: 0x124000, ports: 0x140000, switches: 0x140010, morePorts: 0x140020, measured: 0x140030,
  nothing: [0x44000, 0x50000, 0x100, 0x3fffe, 0x109000, 0x111000, 0x120000, 0x128000, 0x131000, 0x200100, 0xc67ffe, 0xc69000, 0xc78000, 0x14ffd0],
};
const ROAD = 0xc68000;
const placeOf = (set: string): Place => (set === 'hangon' ? HANGON : SHARRIER);

// The program of Space Harrier's 8751: in each vertical blank it interrupts the 68000, whose picture waits for that. With `moves` it then counts the blanks in the 68000's RAM, reads and writes a byte
// of each memory, and writes one that is lost.
const own = (moves: boolean): Uint8Array => assemble8051(`
        AJMP start
.org $03
        AJMP blank
start:  MOV SP, #$40
        MOV P1, #$07
        SETB IT0
        SETB EX0
        SETB EA
here:   SJMP here
blank:  MOV P1, #$03
        MOV P1, #$07
${moves ? `        INC R7
        MOV R0, #$10
        MOV P1, #$67            ; the switches
        MOV DPTR, #$10
        ACALL copy
        MOV P1, #$07            ; the ROM
        MOV DPTR, #$1fe
        ACALL copy
        MOV P1, #$1f
        ACALL copy
        MOV P1, #$47            ; the tiles and the characters
        MOV DPTR, #$3ffd
        ACALL turn
        MOV DPTR, #$8f02
        ACALL turn
        MOV P1, #$4f            ; the colours
        MOV DPTR, #$0ffc
        ACALL turn
        MOV P1, #$57            ; the second 68000's RAM
        MOV DPTR, #$5000
        ACALL turn
        MOV P1, #$5f            ; the sprites
        MOV DPTR, #$0ffe
        ACALL turn
        MOV P1, #$27
        MOV DPTR, #$384         ; is lost
        MOV A, R7
        MOVX @DPTR, A
        INC DPTR
        MOVX @DPTR, A
` : ''}        RETI
turn:   MOVX A, @DPTR
        ADD A, #$35
        MOVX @DPTR, A
copy:   MOVX A, @DPTR           ; to 40800 + R0
        PUSH P1
        PUSH DPL
        PUSH DPH
        MOV P1, #$27
        MOV DPL, R0
        MOV DPH, #$08
        MOVX @DPTR, A
        INC R0
        POP DPH
        POP DPL
        POP P1
        RET
`, 0x1000);

// Before all else: the picture and the sound on, and the second 68000's interrupt off.
const begin = (at: Place, a: Asm68k): void => {
  a.move('w', imm(0xa0), abs(at.ports + 6)).move('w', imm(0x70), abs(at.ports + 2)).move('w', imm(7), abs(at.ports + 4)).move('w', imm(0x89), abs(at.morePorts + 6)).move('w', imm(0x40), abs(at.morePorts));
};

const main = (at: Place, first: Words[], blanks: Write[][], reads: number[] = [], enter: (a: Asm68k) => void = () => {}): Uint8Array =>
  blanksProgram({ ram: at.ram, stack: at.ram + 0x3f00, level: 4 }, first, blanks, reads, { start: (a) => begin(at, a), enter: (a) => { pause(a, 1500 * at.ticks, 'beam'); enter(a); }, code: () => {}, data: () => {} }); // the board draws the picture a line after the interrupt

// The second 68000 does nothing.
const still = (): Uint8Array => { const a = new Asm68k(0); a.dcl(0x7ff00, 'start').label('start').stop(0x2700).b('ra', 'start'); return a.bytes(); };

const of = (at: Place): string => (at.harrier ? ", Space Harrier's board" : '');

function pictureRun(all: Sets, at: Place, seed: number, frames: number, turned = false): BoardRun {
  const r = random(seed);
  const set = setOf(all, at.set);
  const one = (): number[] => oldSprite(r, at.harrier);
  const listed = at.spriteWords / 8 - 3;
  const lamps = (): number => 0x30 | (r(2) << 6) | (turned ? 0x80 : 0);
  const first: Words[] = [
    table(at.colours, Array(2048).fill(0)), table(at.ports + 2, [lamps()]), table(at.sprites, [...Array.from({ length: listed }, one).flat(), 0xffff, 0, 0, 0, 0, 0, 0, 0]),
    table(at.tiles, words(r, at.tileWords)), table(at.text, Array.from({ length: 2048 }, (_, i) => textWord(r, i))), table(ROAD, oldRoad(r)), table(at.colours, words(r, 2048)),
  ];
  const blanks = Array.from({ length: frames }, (): Write[] => [
    ...some(r, 12, at.text + 0xe80, 0xc0, (i) => textWord(r, 0x740 + i)), ...some(r, 4, at.text, 2048, (i) => textWord(r, i)), ...some(r, 4, at.colours, 2048, () => r(65536)), ...some(r, 16, ROAD, 1024, () => r(65536)),
    ...Array.from({ length: 8 }, () => { const n = at.sprites + 16 * r(listed - 1); return one().map((w, i): Write => [n + 2 * i, w]); }).flat(), [at.ports + 4, 1 | (r(4) << 1)], [at.ports + 2, lamps()],
  ]);
  return {
    name: `pictures${turned ? ' turned half round' : ''}${of(at)}`, set: at.set, frames, held: [],
    storages: {
      maincpu: main(at, first, blanks), subcpu: still(), ...(at.harrier ? { own: own(false) } : {}), soundcpu: SILENT, tiles: tilesRom(r, extent(set, 'tiles')), sprites: spritesRom(r, extent(set, 'sprites')), road: roadRom(r, extent(set, 'road')),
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

function soundRun(all: Sets, at: Place, part: 'FM' | 'samples', right: boolean, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const rows = part === 'samples' ? sampleRows(r, 0xe000, () => r(256)) : ym2203Rows(r);
  return {
    name: `the ${part === 'FM' ? "YM2203's voices" : 'samples'}, ${right ? 'right' : 'left'}${of(at)}`, set: at.set, frames, held: [],
    storages: { maincpu: main(at, [], []), subcpu: still(), ...(at.harrier ? { own: own(false) } : {}), soundcpu: soundWriter(rows, 7, 36), pcm: bytes(r, extent(setOf(all, at.set), 'pcm')) },
    sound: { of: part, ...(part === 'samples' ? { rate: 62500, samples: Math.floor(62500 * frames * 0.0166) } : { rate: 1000000, samples: Math.floor((1000000 / 18) * frames * 0.0166), every: 18, at: 9 }), ...(right ? { right } : {}) },
  };
}

// The reads and writes other than of pictures. In each vertical blank the first 68000 writes words where the board has what it can read back, sends the Z80 a byte, starts the ADC0804 on another
// voltage, interrupts the second, and reads those, the controls and the switches; the second changes words of its RAM and of the road's; in the ninth the first holds the second in reset for a while.
function busRun(all: Sets, at: Place, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const ends = [at.tiles, at.tiles + 2 * at.tileWords - 0x20, at.text, at.text + 0xfe0, at.colours, at.colours + 0xfe0, at.sprites, at.sprites + 2 * at.spriteWords - 0x20, at.subRam, at.subRam + 0x20, ROAD, ROAD + 0xfe0];
  const blanks = Array.from({ length: frames }, (_, k): Write[] => [
    [at.morePorts, (k === 9 ? 0x60 : 0) | (k % 4) << 2], [at.measured, 0], ...ends.flatMap((end) => some(r, 3, end, 8, () => r(65536))), [at.ports, r(256)], [at.morePorts, 0x40 | (k % 4) << 2],
  ]);
  const read = (from: number, count: number): number[] => Array.from({ length: count }, (_, i) => from + 2 * i);
  const reads = [
    at.measured, ...read(at.switches, 4), ...read(at.ports, 2), ...read(at.morePorts, 3), ...ends.flatMap((end) => read(end, 4)), ...at.nothing, at.measured,
  ];
  const second = new Asm68k(0);
  second.dcl(0x7ff00, 'start'); for (let v = 2; v < 64; v++) second.dcl(v === 28 ? 'asked' : 'stuck');
  second.label('stuck').b('ra', 'stuck').label('start').addq('w', 1, abs(0x7c100)).label('wait').stop(0x2000).b('ra', 'wait').label('asked').addq('w', 1, abs(0x7c102));
  pause(second, 25000, 'later').move('w', abs(0x7c000), abs(0x7c020)).move('w', abs(0x7c022), abs(0x7c002)).move('w', abs(0x7c000), abs(0x68004)).move('w', abs(0x68ffe), abs(0x7c024)).move('w', abs(0x3fffe), abs(0x7c026)).move('b', abs(0x7c023), abs(0x68003)).rte();
  const subcpu = bytes(r, 0x40000);
  subcpu.set(second.bytes());
  const maincpu = bytes(r, 0x40000);
  maincpu.set(main(at, [table(at.colours, words(r, 2048))], blanks, reads));
  const held = Array.from({ length: frames }, () => [r(65536)]);
  return { name: `the bus${of(at)}`, set: at.set, frames, held, motion: held.map((_, k): [number, number] => [k * r(9), 0]), storages: { maincpu, subcpu, soundcpu: LISTENER_2203, ...(at.harrier ? { own: own(true) } : {}), sprites: new Uint8Array(extent(setOf(all, at.set), 'sprites')).fill(0xff) } };
}

const f = Math.fround;

export const HANG_ON: BoardCheck = {
  id: 'hang-on-mame',
  machine: 'hang-on-board',
  files: ['hang-on-board/hang-on-board', 'sega-16bit/picture', 'sega-16bit/mapper', 'sega-16bit/sound', 'segapcm/segapcm', 'm68000/m68000', 'z80/z80', 'ym2203/ym2203', 'ym2612/ym2612', 'ay38910/ay38910', 'ym2151/ym2151', 'ym3812/ym3812', 'y8950/y8950', 'i8255/i8255', 'cabinet/cabinet', 'i8051/i8051', 'sega-16bit/own'].map((name) => `machines/${name}.ugm`),
  ports: ['SERVICE', 'UNKNOWN', 'COINAGE', 'DSW', 'ADC0', 'ADC1', 'ADC2'].map((tag) => ({ tag, bits: 8 })),
  frameTicks: (root) => (root === 'space_harrier' ? 166520 : 104802),
  memory: (set) => [{ storage: 'board.ram', bytes: 2, cpu: ':maincpu', from: placeOf(set.name).ram, to: placeOf(set.name).ram + 0x3e7f }, { storage: 'board.sub_ram', bytes: 2, cpu: ':subcpu', from: 0x7c000, to: 0x7fe7f }, { storage: 'board.sound.ram', bytes: 1, cpu: ':soundcpu', from: 0xc000, to: 0xc7bf }],
  sound: (_, right, __, of) => (of === 'FM' ? { first: 1, strobe: 'board.sound.fm_strobe', signals: ['board.sound.chip.fm'], mix: ([v]) => Math.trunc(f(f(v / 32768) * f(0.37)) * 32767) }
    : { first: 2, strobe: 'board.sound.pcm_strobe', signals: [right ? 'pcm_right' : 'pcm_left'], mix: ([v]) => (v === 32767 ? v : Math.trunc((v / 32768) * 32767)) }),
  runs: (all) => [
    pictureRun(all, HANGON, 1, 20), pictureRun(all, HANGON, 2, 20, true), soundRun(all, HANGON, 'FM', false, 3, 20), soundRun(all, HANGON, 'samples', false, 4, 20), soundRun(all, HANGON, 'samples', true, 5, 20), busRun(all, HANGON, 6, 20),
    pictureRun(all, SHARRIER, 7, 20), pictureRun(all, SHARRIER, 8, 20, true), soundRun(all, SHARRIER, 'FM', false, 9, 20), soundRun(all, SHARRIER, 'samples', false, 10, 20), busRun(all, SHARRIER, 11, 20),
  ],
  seen: [
    { pictures: '97154893a6db93c7b25d2c92ee313c17080876f5dcf9dc46f086d07b0526eb00', memory: '0d853cd8fb3c19506d4421167e333f28099aa9aeb2375dcbe234fb3f50f59a28' },
    { pictures: '32476b786b96313f8c9490226b5452de86205f7a5847621f2d929b528a81af0a', memory: '0d853cd8fb3c19506d4421167e333f28099aa9aeb2375dcbe234fb3f50f59a28' },
    { pictures: '677216a10e08bef468e77946e2005cb95286ad4292017e9131789dc436f0d483', memory: 'db3c02493e74dcb44dfecee4e069123cfe52a3fe500e27e1415476f50ead71cc', sound: '94cc9770acf32737d2aecbd7b2623d53f46fdcd23442f5211d0910633bf71b06' },
    { pictures: '677216a10e08bef468e77946e2005cb95286ad4292017e9131789dc436f0d483', memory: 'db3c02493e74dcb44dfecee4e069123cfe52a3fe500e27e1415476f50ead71cc', sound: '0d3b856fa6a51febe0b4df658831fb8927679ec7d6ef2301410e2079f68a9714' },
    { pictures: '677216a10e08bef468e77946e2005cb95286ad4292017e9131789dc436f0d483', memory: 'db3c02493e74dcb44dfecee4e069123cfe52a3fe500e27e1415476f50ead71cc', sound: 'c72e4873ac56d0452d49d3788a93c5d1c291eccb8af987cf311caa0ded07b134' },
    { pictures: '50eeefcb1a572794333227b20c557889471a4c8f7a4a3faad677310eebd4c87b', memory: 'b0287ae784c19c96dab280b2e631bca5c517e0df4733f46e14dd5fab9d5d54f8' },
    { pictures: '54eb68b6d7d2d17cfad08b204935a5275c6f55c555c1499eaa40daa0baf6bc88', memory: 'd43147e2be0e4d7a51400573d43bc542946139319c9fd423f59bcae4fb38d262' },
    { pictures: 'd0a5b97104a5cd996d5dc9174c3966c2b72d62e130dae06d37268c3f346dcff3', memory: 'd43147e2be0e4d7a51400573d43bc542946139319c9fd423f59bcae4fb38d262' },
    { pictures: '677216a10e08bef468e77946e2005cb95286ad4292017e9131789dc436f0d483', memory: '1a264f2a08ff05ba88e73d922273f6773e9a020d4ab228010d4e02f35a42e2af', sound: '41a83644dc57b0d3d9a94c39a544d44d2c4c21c01e32ada0ea2718322051797b' },
    { pictures: '677216a10e08bef468e77946e2005cb95286ad4292017e9131789dc436f0d483', memory: '1a264f2a08ff05ba88e73d922273f6773e9a020d4ab228010d4e02f35a42e2af', sound: '2bd38890096a6472e3816e944d9d6512809a138815cee5f294a870e7cb7e083a' },
    { pictures: '36d797c32f5678194c4463b223e841c3a425f6cf2022bc85b000fcc7c6e4d7eb', memory: '31fad4f8fc75fb42e8ac0345f268bebfda6549fa3aabaf2c00e99c7e3289939b' },
  ],
};

export const hangOnMame = checkOf(HANG_ON);
