// Konami's boards of Teenage Mutant Ninja Turtles, M.I.A. and Cue Brick (machines/konami-tmnt) against MAME's own driver for them, as checks/mame-board.ts compares a board: programs of
// UGM's own for the 68000 and the Z80, with sprites, tiles, colours and sounds that UGM makes.

import { abs, an, type Asm68k, d, imm, ind, post } from './asm68k.ts';
import { checkOf, extent, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import { blanksProgram, random, type Words, type Write } from './m68k-blanks.ts';
import { pause, type Row } from './nemesis-mame.ts';
import { assembleZ80 } from './z80asm.ts';
import type { GameSet, Sets } from '../web/sets.ts';

const z80 = (source: string): Uint8Array => assembleZ80(new Map([['p.asm', source]]), 'p.asm').memory.slice(0, 0x8000);

const RAM = 0x60000, COLOURS = 0x80000, SWITCHES = 0xa0000, ORDER = 0xa0008, BEFORE = 0xc0000, TILES = 0x100000, OPM = 0xc0000, REGISTERS = 0x140000, SPRITES = 0x140400;
// The address of a byte of the 052109's memory, on whose boards one address line has no wire. A byte of its second 8 KiB is an odd one, which only the write of a byte reaches.
const tile = (at: number): number => TILES + ((at & 0x1800) << 2) + ((at & 0x7ff) << 1) + (at >> 13);
const high = (at: number, value: number): Write => [tile(at), (value << 8) | (~value & 0xff)];

type Program = { first?: Words[]; numbers?: number[]; bytes?: Write[][]; reads?: number[]; byteReads?: number[]; palette?: number[]; timer?: boolean };

// In each vertical blank it first lets the interrupt fall and allows it again, then writes the next of `bytes`, a byte each, and puts a quarter of `palette` into the colours in each of the first four; then it does what `blanks` says.
function program(blanks: Write[][], { first = [], numbers, bytes = [], reads = [], byteReads = [], palette = [], timer = false }: Program): Uint8Array {
  const list = (a: Asm68k, name: string, entries: Write[][]): void => { a.label(name); for (const b of entries) { a.dcw(b.length); for (const [at, v] of b) a.dcl(at).dcw(v); } a.dcw(0); };
  return blanksProgram({ ram: RAM, stack: RAM + 0x1000, level: 5, ...(timer ? { counted: 6 } : {}) }, first, blanks, reads, {
    before: (a) => {
      a.lea(abs(COLOURS), 1).move('w', imm(0x7ff), d(0)).label('black').clr('w', post(1)).db('f', 0, 'black');
      a.move('l', imm('bytes'), abs(RAM + 0x20)).move('l', imm('palette'), abs(RAM + 0x24)).move('l', imm(COLOURS), abs(RAM + 0x28)).move('l', imm(RAM + 0x3000), abs(RAM + 0x2c));
      if (numbers) for (let half = 0; half < 2; half++) {
        a.lea(abs(`numbers${half}`), 0).lea(abs(TILES + 1 + half * 0x2000), 1).move('w', imm(0x7ff + half * 0x800), d(0)).label(`number${half}`).move('b', post(0), ind(1)).addq('l', 2, an(1)).db('f', 0, `number${half}`);
      }
    },
    enter: (a) => {
      a.move('w', imm(0), abs(SWITCHES)).move('w', imm(0x20), abs(SWITCHES));
      a.move('l', abs(RAM + 0x20), an(0)).move('w', post(0), d(0)).b('eq', 'coloured').subq('w', 1, d(0));
      a.label('byte').move('l', post(0), an(1)).move('w', post(0), d(1)).move('b', d(1), ind(1)).db('f', 0, 'byte').move('l', an(0), abs(RAM + 0x20)).label('coloured');
      if (byteReads.length) {
        a.lea(abs('byte_reads'), 0).move('l', abs(RAM + 0x2c), an(2)).move('w', imm(byteReads.length - 1), d(0));
        a.label('read_byte').move('l', post(0), an(1)).move('b', ind(1), post(2)).db('f', 0, 'read_byte').move('l', an(2), abs(RAM + 0x2c));
      }
      if (palette.length) {
        a.move('l', abs(RAM + 0x24), an(0)).move('l', abs(RAM + 0x28), an(1)).cmpi('l', COLOURS + 0x1000, abs(RAM + 0x28)).b('eq', 'done_colours').move('w', imm(0x1ff), d(0));
        a.label('colour').move('w', post(0), post(1)).db('f', 0, 'colour').move('l', an(0), abs(RAM + 0x24)).move('l', an(1), abs(RAM + 0x28)).label('done_colours');
      }
    },
    count: (a) => a.move('b', imm(0x15), abs(OPM + 2)),
    code: () => {},
    data: (a) => {
      list(a, 'bytes', bytes);
      a.label('palette').dcw(...palette);
      const pairs = (x: number[]): number[] => x.flatMap((v, i) => (i % 2 ? [] : [(v << 8) | x[i + 1]]));
      if (numbers) a.label('numbers0').dcw(...pairs(numbers.slice(0, 0x800))).label('numbers1').dcw(...pairs(numbers.slice(0x800)));
      a.label('byte_reads').dcl(...byteReads);
    },
  });
}

const words = (n: number, make: (i: number) => number): number[] => Array.from({ length: n }, (_, i) => make(i));

const SILENT = z80('        org 0\n        di\nhere    jr here\n');

const EIGHT = [0x11, 0x101, 0x1001, 0x10001];
// A ROM of rows of 8 pixels, some of them empty and some of one colour. (`apart`: the four bits of a pixel are in four bytes.)
export function pictureRom(length: number, r: (n: number) => number, tileRows: number): Uint8Array {
  const out = new Uint8Array(length);
  for (let at = 0; at < length;) {
    const how = r(5), one = EIGHT[r(4)] * r(16);
    for (let i = 0; i < tileRows && at < length; i++, at += 4) for (let k = 0; k < 4; k++) out[at + k] = how === 0 ? 0 : how === 1 ? one & 0xff : how === 2 ? r(256) & r(256) & r(256) : r(256);
  }
  return out;
}

// Pictures: tiles, sprites, scrolls of each kind, shadows, and the picture turned around, others of each after each picture.
function picture(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const sprite = (): number[] => {
    const down = r(4) === 0 ? r(512) : 20 + r(220), across = r(4) === 0 ? r(512) : 80 + r(340);
    const zoom = (): number => (r(2) === 0 ? 0 : r(64) << 2) | r(2) << 1;
    return [(r(8) === 0 ? 0 : 0x80) | r(128), r(256), r(256), r(256), zoom() | down >> 8, down & 255, zoom() | across >> 8, across & 255];
  };
  const pair = (b: number[]): number[] => b.flatMap((v, i) => (i % 2 ? [] : [(v << 8) | b[i + 1]]));
  const first: Words[] = [
    { at: TILES, words: words(0x800, () => r(65536)) }, { at: TILES + 0x2000, words: words(0x1000, () => r(65536)) },
    { at: SPRITES, words: words(128, () => 0).flatMap(() => pair(sprite())) }, { at: tile(0x1800), words: words(0x400, () => r(65536)) },
    ...[high(0x1c00, r(2) * 0x40), high(0x1c80, 0), high(0x1d00, 0), high(0x1d80, r(256)), high(0x1f00, r(256)), high(0x1e80, 6)].map(([at, w]): Words => ({ at, words: [w] })),
    { at: REGISTERS, words: [0, 0, 0, 0] }, { at: SWITCHES, words: [0x20] },
  ];
  const numbers = words(0x1800, () => r(256));
  // How each layer scrolls: as a whole, by the line, by 8 lines and by the column, in turn.
  const MODES = [0x00, 0x03, 0x02, 0x04, 0x18, 0x10, 0x20, 0x1b, 0x12, 0x24, 0x01, 0x07];
  const blanks = Array.from({ length: frames }, (_, k): Write[] => {
    const turned = k % 8 >= 6 ? 1 : 0;
    const flip = r(4) * 2;
    return [
      // MAME makes the tiles anew when bits 2..1 of 1E80 change, and not when 1C00 does.
      high(0x1c80, MODES[k % MODES.length]), high(0x1c00, r(2) * 0x40), high(0x1e80, flip ^ 2 | turned), high(0x1e80, flip | turned), high(r(2) ? 0x1d80 : 0x1f00, r(256)), high(0x180c, r(256)), high(0x1a00, r(256)), high(0x1a01, r(256)),
      [REGISTERS, turned << 11 | [0, 0, 0, 1, 2, 4, 3][r(7)]], [BEFORE, r(2) << 2],
      ...Array.from({ length: 6 }, (): Write[] => { const n = r(128); return pair(sprite()).map((w, i): Write => [SPRITES + 8 * n + 2 * i, w]); }).flat(),
      ...Array.from({ length: 12 }, (): Write => high(r(0x1800), r(256))),
    ];
  });
  const bytes = Array.from({ length: frames }, (): Write[] => [[tile(0x380c), r(256)], [tile(0x3a00), r(256)], [tile(0x3a01), r(256)], ...Array.from({ length: 12 }, (): Write => [tile(0x2000 + r(0x1800)), r(256)])]);
  const own = set.root === 'cue_brick' || set.root === 'konami_mia' ? blanks.map((b) => b.filter(([at]) => at !== BEFORE)) : blanks;
  const maincpu = Uint8Array.from({ length: extent(set, 'maincpu') }, () => r(256)); // so that no two ROMs are alike
  maincpu.set(program(own, { first, numbers, bytes, palette: words(0x800, () => r(256)) }));
  return {
    name: `pictures, ${name}`, set: name, frames, held: [],
    storages: {
      maincpu, ...(extent(set, 'soundcpu') ? { soundcpu: SILENT } : {}), tiles: pictureRom(extent(set, 'tiles'), r, 8), sprites: pictureRom(extent(set, 'sprites'), r, 32),
      ...(extent(set, 'prom') ? { prom: Uint8Array.from({ length: 512 }, () => r(256)) } : {}),
    },
  };
}

// The Z80 keeps each order that an interrupt tells it of, and what it reads at 9000 and F000; from 8100 on.
const ORDERS = z80(`
        org 0
        di
        ld sp, 0x8080
        ld hl, 0x8100
        xor a
        ld (0x9000), a
        im 1
        ei
here    halt
        jr here
        org 038h
        push af
        ld a, (0A000h)
        ld (hl), a
        inc hl
        and 0F9h
        ld (0x9000), a
        ld a, (0x9000)
        ld (hl), a
        inc hl
        ld a, (0xF000)
        ld (hl), a
        inc hl
        pop af
        ei
        ret
`);

// The boards' reads and writes other than pictures: in each vertical blank the 68000 writes to every memory, gives the Z80 an order, and reads the memories, the ROMs through the chips in every second one, and the
// controls, which change with every frame.
function busRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const cue = set.root === 'cue_brick';
  // Of BOARD 2 no colour that is shown, because MAME draws some of its tiles as the ones that a read of the ROM would give while the ROM is read.
  const shades = COLOURS + (cue ? 0xc00 : 0);
  // The chips' answers for a ROM's bytes take the address's lower bits, and the numbers put before them the rest.
  const places = [RAM + 0x3f00, ...(set.root === 'konami_tmnt' ? [] : [0x40000, 0x43ff0]), shades, COLOURS + 0xff0, ...[0, 0x7f0, 0x800, 0x1000, 0x1780].map(tile), SPRITES, SPRITES + 0x3f0, ...(cue ? [0xb0000, 0xb03f0] : [])];
  const blanks = Array.from({ length: frames }, (_, k): Write[] => [
    ...places.map((at): Write => [at + 2 * r(8), r(65536)]),
    high(0x1e00, r(256)), high(0x1d80, r(256)), high(0x1f00, r(256)),
    [REGISTERS, (k % 2) << 13 | r(256)], [REGISTERS + 2, r(65536)], [REGISTERS + 4, r(65536)],
    ...(cue ? [[0xb0400, r(32) << 8] as Write, [0xc0000, 0x1400], [0xc0002, 0]] as Write[] : [[ORDER, r(256)], [SWITCHES, 0x28 | (k % 2) << 7], [SWITCHES, 0x20 | (k % 2) << 7]] as Write[]),
  ]);
  if (cue) blanks.forEach((b, k) => b.push([SWITCHES, 0x20 | (k % 2) << 7]));
  const bytes = Array.from({ length: frames }, (): Write[] => Array.from({ length: 6 }, (): Write => [[tile(0x2000 + r(16)), tile(0x3780 + r(16)), SPRITES + r(16), shades + 1 + 2 * r(8), RAM + 0x3f00 + r(16)][r(5)], r(256)]));
  const ports = [0, 2, 4, ...(set.root === 'konami_tmnt' ? [6, 0x14] : []), 0x10, 0x12, 0x18].map((at) => SWITCHES + at);
  const reads = [...ports, ...places.flatMap((at) => [at, at + 2, at + 6, at + 14]), REGISTERS, SPRITES + 0x5a, REGISTERS + 4, REGISTERS + 6, SPRITES + 0x2a4, REGISTERS + 6];
  const byteReads = [tile(0x2000), tile(0x2001), tile(0x2003), tile(0x3781), SPRITES + 1, SPRITES + 3, SPRITES + 0x10, REGISTERS + 5, REGISTERS + 6, shades + 3];
  const maincpu = Uint8Array.from({ length: extent(set, 'maincpu') }, () => r(256));
  maincpu.set(program(blanks, { first: [{ at: SWITCHES, words: [0x20] }], bytes, reads, byteReads }));
  return {
    name: `the bus, ${name}`, set: name, frames,
    held: Array.from({ length: frames }, (_, k) => Array.from({ length: 4 }, () => (k === 0 ? 0 : r(65536) & 0x9fff))),
    storages: {
      maincpu, ...(cue ? {} : { soundcpu: ORDERS }), tiles: Uint8Array.from({ length: extent(set, 'tiles') }, () => r(256)), sprites: Uint8Array.from({ length: extent(set, 'sprites') }, () => r(256)),
      ...(extent(set, 'prom') ? { prom: Uint8Array.from({ length: 512 }, () => r(256)) } : {}),
    },
  };
}

// Z80 instructions that take exactly so many cycles, in few bytes; they change C.
let loops = 0;
const idle = (cycles: number): string => {
  const rounds = Math.floor((cycles - 42) / 54), name = `idle${loops++}`;
  return rounds < 1 ? pause(cycles) : `        ld c, ${rounds}\n${name}    ex (sp), hl\n        ex (sp), hl\n        dec c\n        jr nz, ${name}\n` + pause(cycles - 2 - 54 * rounds);
};

// A Z80 program that writes a table's bytes: each of `rows` is an address, a value, and how many units of time to wait before the next, so that every write falls at the same point between two of the chip's samples. A unit
// is so many cycles, and the first row is `late` cycles later than it could be. `stack`: where the board has RAM; `begins`: what the program does before, up to its place 66, where an interrupt that cannot be masked returns.
export function player(rows: Row[], unit: number, late: number, stack = 0x8080, begins = ''): Uint8Array {
  const out = z80(`
        org 0
        di
        ld sp, ${stack}
${begins && `${begins}
        jr begin
        org 066h
        retn
begin`}
        ld hl, 0x300
${idle(late)}next    ld e, (hl)
        inc hl
        ld d, (hl)
        inc hl
        ld a, (hl)
        inc hl
        ld (de), a
        ld b, (hl)
        inc hl
${idle((unit > 128 ? unit : 2 * unit) - 64)}wait
${idle(unit - 13)}        djnz wait
        jp next
`);
  if (out.slice(0x300).some((x) => x)) throw new Error('the program reaches into its table');
  if (0x300 + 4 * rows.length > out.length) throw new Error('more rows than the ROM holds');
  rows.forEach(([a, value, wait], k) => out.set([a & 0xff, a >> 8, value, wait], 0x300 + 4 * k));
  return out;
}

const PARTS = {
  YM2151: { rate: 55930, unit: 128, late: 100 },
  '007232': { rate: 27965, unit: 128, late: 100 },
  uPD7759: { rate: 160000, unit: 962, late: 18 }, // 43 of its samples
  song: { rate: 20000, unit: 7875, late: 90 },    // 44
};
type Part = keyof typeof PARTS;

// A chip of a board, at random, while the others are silent.
function soundRun(all: Sets, name: string, part: Part, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const { rate, unit, late } = PARTS[part];
  // MAME's recording has the first 20 ms twice or not at all, so nothing is heard in them.
  const rows: Row[] = [[0x8000, 0, Math.ceil((3579545 * 0.026) / unit)]];
  const limit = Math.floor((frames * 0.0165 * 3579545) / unit);
  const length = (): number => rows.reduce((n, [, , wait]) => n + wait + 1, 0);
  const storages: Record<string, Uint8Array> = {};
  if (part === 'YM2151') {
    const write = (register: number, value: number, wait = 1): void => { rows.push([0xc000, register, 1], [0xc001, value, wait]); };
    for (let c = 0; c < 8; c++) { write(0x20 + c, r(4) * 0x40 | r(64)); write(0x28 + c, r(128)); write(0x30 + c, r(256)); }
    for (let o = 0; o < 32; o++) { write(0x40 + o, r(128)); write(0x60 + o, 24 + r(60)); write(0x80 + o, 0x10 + r(16) + r(4) * 64); write(0xa0 + o, r(32)); write(0xc0 + o, r(32)); write(0xe0 + o, r(256)); }
    while (length() < limit) write(8, (r(3) === 0 ? 0 : r(16) << 3) | r(8), 1 + r(40));
  } else if (part === '007232') {
    // MAME leaves out a sample of the second voice where the first one ends, so in the first half only the first plays, and in the second it begins again at its end.
    storages.samples = Uint8Array.from({ length: extent(set, 'samples') }, () => (r(700) === 0 ? 128 : 0) | r(128));
    const voice = (k: number, loops: number): void => {
      // The highest speed only for the first: a voice that is already playing goes on over all that MAME finds missing at once, however much, and the described one over 33 samples at most.
      const speed = length() < 1000 ? 0xfff : (r(4) === 0 ? 0xf00 + r(256) : r(4096)) & 0xf7f;
      const at = r(8) === 0 ? 0x1ff80 + r(100) : r(0x1ff00);
      [speed & 0xff, speed >> 8, at & 0xff, (at >> 8) & 0xff, at >> 16].forEach((x, i) => rows.push([0xb000 + 6 * k + i, x, 1]));
      rows.push([0xb00d, loops, 1], [0xb00c, r(256), 1], [0xb005 + 6 * k, r(256), 1 + r(60)]);
    };
    while (length() < limit / 2) voice(0, r(2));
    while (length() < limit) voice(r(2), 1 | r(2) << 1);
  } else if (part === 'uPD7759') {
    // Samples of random blocks of every kind, and one more than there are, each after a reset, which ends the one before in its midst or finds it at its end: after a sample's end MAME plays the next one too early without.
    const speech = Uint8Array.from({ length: extent(set, 'speech') }, () => r(256));
    const LAST = 23;
    speech[0] = LAST;
    for (let n = 0, at = 0x40; n <= LAST; n++) {
      speech.set([at >> 9, (at >> 1) & 255], 5 + 2 * n);
      at++;
      for (let blocks = 1 + r(6); blocks > 0; blocks--) {
        const kind = r(5), speed = 5 + r(9); // MAME plays a byte's second nibble late where the rate is higher than with 5
        if (kind === 0) speech[at++] = 1 + r(4);
        else if (kind === 1) speech[at++] = 0xc0 | r(4);
        if (kind === 2) { speech[at] = 0x40 | speed; at += 129; } else { const nibbles = r(256); speech.set([0x80 | speed, nibbles], at); at += 2 + (nibbles >> 1) + 1; }
      }
      speech[at++] = 0;
      at += at & 1;
    }
    storages.speech = speech;
    rows.push([0x9000, 2, 1]);
    while (length() < limit) {
      rows.push([0x9000, 0, 1], [0x9000, 2, 1], [0xd000, r(12) === 0 ? LAST + 1 + r(200) : r(LAST + 1), 1], [0xe000, 1, 1], [0xe000, 0, 1 + r(60)]);
    }
  } else {
    storages.song = Uint8Array.from({ length: extent(set, 'song') }, () => r(256));
    // MAME silences all that it has not yet made when the song is stopped, so that happens only at the beginning of its 20 ms, of which 11 are 100 units.
    while (length() < limit) {
      rows.push([0x9000, 4, 1 + r(20)], [0x9000, 4, 1 + r(12)]);
      rows.at(-1)![2] += 99 - ((length() + 99) % 100);
      rows.push([0x9000, 0, 1 + r(20)]);
    }
  }
  const maincpu = Uint8Array.from({ length: extent(set, 'maincpu') }, () => r(256));
  maincpu.set(program([], {}));
  return {
    name: `the ${part}, ${name}`, set: name, storages: { maincpu, soundcpu: player(rows, unit, late), ...storages }, frames, held: [],
    sound: { of: part, rate, samples: Math.floor(rate * frames * 0.016) - 4, skip: 4 },
  };
}

// Cue Brick's YM2151 interrupts the 68000 from a timer, 121 times a second; how often is kept in every frame.
function timerRun(all: Sets, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const maincpu = Uint8Array.from({ length: extent(setOf(all, 'cuebrick'), 'maincpu') }, () => r(256));
  const write = (register: number, value: number): Words[] => [{ at: OPM, words: [register << 8] }, { at: OPM + 2, words: [value << 8] }];
  maincpu.set(program(Array.from({ length: frames }, (): Write[] => [[RAM + 0x18, 0]]), { reads: [RAM + 0x10], first: [{ at: SWITCHES, words: [0x20] }, ...write(0x10, 0x8c), ...write(0x11, 0), ...write(0x14, 0x15)], timer: true }));
  return { name: 'the YM2151\'s interrupt, cuebrick', set: 'cuebrick', storages: { maincpu }, frames, held: [] };
}

// MAME's sample from the board's signals: each chip's as a share of 1, times how loud the board makes it.
function soundOf(set: GameSet, of: Part): ReturnType<NonNullable<BoardCheck['sound']>> {
  const f = Math.fround;
  const whole = (v: number): number => Math.trunc(Math.max(-1, Math.min(1, v)) * 32767);
  if (of === 'YM2151') return { first: 1, strobe: 'board.opm.step', signals: ['board.opm.left', 'board.opm.right'], mix: ([l, r]) => whole(f(f(l / 32768) + f(r / 32768))) };
  if (of === 'uPD7759') return { first: 0, strobe: 'board.voice.strobe', signals: ['board.voice.level'], mix: ([v]) => whole(f(f(v / 256) * f(0.6))) };
  if (of === 'song') return { first: 1, strobe: 'board.sings_strobe', signals: ['board.song_level'], mix: ([v]) => whole(f(f(v / 32768) * f(0.5))) };
  const loud = f(set.root === 'konami_tmnt' ? 0.33 : 0.2);
  let volumes = 0xff; // when the chip made the sample, a step before it is heard
  return { first: 0, strobe: 'board.player_strobe', signals: ['board.player.level_a', 'board.player.level_b', 'board.player.port'], mix: ([a, b, port]) => {
    const part = (v: number, volume: number): number => f(f((v * 34 * (volume & 15)) / 32768) * loud);
    const now = whole(f(part(a, volumes >> 4) + part(b, volumes)));
    volumes = port;
    return now;
  } };
}

export const KONAMI_TMNT: BoardCheck = {
  id: 'konami-tmnt-mame',
  machine: 'konami-tmnt',
  files: ['konami-tmnt/konami-tmnt', 'k052109/k052109', 'k051960/k051960', 'm68000/m68000', 'z80/z80', 'ym2151/ym2151', 'ym3812/ym3812', 'k007232/k007232', 'upd7759/upd7759', 'cabinet/cabinet'].map((f) => `machines/${f}.ugm`),
  ports: ['COINS', 'P1', 'P2', 'P3', 'DSW1', 'DSW2', 'P4', 'DSW3'].map((tag) => ({ tag, bits: 8 })),
  frameTicks: () => 133334,
  drawnLate: (set) => set.root === 'cue_brick',
  memory: (set) => [
    { storage: 'board.ram', at: 0x5000, bytes: 2, cpu: ':maincpu', from: RAM + 0x1000, to: RAM + 0x3fff },
    ...(set.root === 'cue_brick' ? [] : [{ storage: 'board.sound_ram', bytes: 1 as const, cpu: ':audiocpu', from: 0x8000, to: 0x87ff }]),
  ],
  sound: (_rate, _right, set, of) => soundOf(set, of as Part),
  runs: (all) => [
    ...['tmnt', 'mia', 'cuebrick'].map((name, k) => picture(all, name, 1 + k, 40)),
    ...['tmnt', 'mia', 'cuebrick'].map((name, k) => busRun(all, name, 11 + k, 40)),
    timerRun(all, 21, 40), soundRun(all, 'tmnt', 'YM2151', 31, 60), soundRun(all, 'tmnt', '007232', 32, 60), soundRun(all, 'mia', '007232', 33, 60), soundRun(all, 'tmnt', 'uPD7759', 34, 60), soundRun(all, 'tmnt', 'song', 35, 60),
  ],
  seen: [
    { pictures: 'f30dcacc5dd65c44c6326987cef5ae77ac46f27f0005c89a37b45d098bd95174', memory: '90b446c6472fde83a94e15bcef5e4b2ea20522db2c242448f6a825bb2a3f42b1' },
    { pictures: '041776fbc31e2586e4fb3ec9273cae1c4ec02f827e30e82d91465cc1c4053ea7', memory: '90b446c6472fde83a94e15bcef5e4b2ea20522db2c242448f6a825bb2a3f42b1' },
    { pictures: 'a878d81b2496681948c898544252fcff2311e10e79f27f7d7c51405aa71099c3', memory: 'f3cc103136423a57975750907ebc1d367e2985ac6338976d4d5a439f50323f4a' },
    { pictures: '35455eb79867b7cdc3e3eb0b6c6db872e17498e5d59c30e84bf1f856a9090df9', memory: 'a27bcf210e78cc1370d41b0445719a6f21b8e14fe207102af428718d08f1dbe4' },
    { pictures: '259ecf4fe6ec92a86221cccf92ad32d143213b70b7fbcb170105478c08c93ca5', memory: '6c3135fc386bac4197f860073ffac23e256f1644a36beb942154075647639d42' },
    { pictures: 'e4ee8d4dbdfaa60ce77d1bc79dd61ecd286c5640b08e5078f701789d44767d58', memory: 'b4ec71de8838a48b4c5d9c038ebbbaa1cf8d181ea037e0dc57fad9ab3e991b97' },
    { pictures: 'e4ee8d4dbdfaa60ce77d1bc79dd61ecd286c5640b08e5078f701789d44767d58', memory: '7e252a08c1a4746e99a985a8bcc80506d3f02ca4524b6d86112056c844f42212' },
    { pictures: '377911fbca3b690f717c8f3a1c53df98f751214434f060ea72bb57c9a0b8b1b2', memory: '90b446c6472fde83a94e15bcef5e4b2ea20522db2c242448f6a825bb2a3f42b1', sound: '8fae89c886f4cc237202f84c6fe5b0579b89c84207a131ec224413dd44a18a3c' },
    { pictures: '377911fbca3b690f717c8f3a1c53df98f751214434f060ea72bb57c9a0b8b1b2', memory: 'a956cc6393dad8c4026e76f63c2d118a56ac17bc3c5458cfbf8e5ea46c3e7c85', sound: 'd07049fa74864851adfe6c4a413b84aa63a31177f4c8473b69cd718c37d4585c' },
    { pictures: 'b9c2e16aec989fdc5f7433b6313098e7f8cd000ded96dab88e70b1af428c1383', memory: '90b446c6472fde83a94e15bcef5e4b2ea20522db2c242448f6a825bb2a3f42b1', sound: '1ab0f7fe2ff73873f5e6323d757d7df0bd605f9c3902efa19e3dd80c85b8ddbf' },
    { pictures: '377911fbca3b690f717c8f3a1c53df98f751214434f060ea72bb57c9a0b8b1b2', memory: '90b446c6472fde83a94e15bcef5e4b2ea20522db2c242448f6a825bb2a3f42b1', sound: '27ffc87a7db7f9339f488a016762cfca12e9139bff6f2119f997fa825c5bbf2d' },
    { pictures: '377911fbca3b690f717c8f3a1c53df98f751214434f060ea72bb57c9a0b8b1b2', memory: 'f612af97dfa44536566ef5056cfbdd6282ddd440b1e152590630d22ab5c96476', sound: '210bca0ff7f1b2204b7d73e507c863f3598c2aafe0496e1cd0cbf3e924006a15' },
  ],
};

export const konamiTmntMame = checkOf(KONAMI_TMNT);
