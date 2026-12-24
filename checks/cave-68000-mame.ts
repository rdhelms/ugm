// Cave's 68000 boards (machines/cave-68000) against MAME's own driver for them, as checks/mame-board.ts compares a board: programs of UGM's
// own for the 68000 and the Z80, with sprites, tiles, colours and samples that UGM makes. The programs find the board's
// chips where the set's own memory map has them.

import { abs, an, type Asm68k, d, imm, ind, post } from './asm68k.ts';
import { assembleZ80 } from './z80asm.ts';
import { checkOf, extent, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import { blanksProgram, random, type Words, type Write } from './m68k-blanks.ts';
import { CONTROLS, type GameSet, type Sets } from '../web/sets.ts';

const stored = (all: Sets, set: GameSet, storage: string): number[] => all.data[set.data.find((i) => all.data[i][0] === storage)!][1];

// Where the set's memory map has what: the first byte address of each kind of page, by the numbers of cave-68000.ugm; 0: nowhere.
function mapOf(all: Sets, name: string) {
  const set = setOf(all, name);
  const pages = stored(all, set, 'pages'), board = stored(all, set, 'board');
  const at = (kind: number): number => Math.max(0, pages.findIndex((p) => (p & 127) === kind)) << 14;
  const sprites = at(3);
  const layers = [0, 1, 2].filter((k) => (board[8 + 4 * k] & 3) !== 3).map((k) => {
    const small = at(7 + k);
    return { k, small: small !== 0, tiles: at(4 + k), characters: small || at(4 + k) + 0x4000, registers: at(10 + k) };
  });
  return {
    set, board, pages, sprites, layers, video: at(13), palette: at(14) || at(15) || at(16),
    colours: at(14) ? pages.filter((p) => (p & 127) === 14).length * 0x2000 : at(15) ? 0x800 : 0x2000,
    ram: at(2) || sprites + 0x8000, banks: at(2) && (board[0] & 32) === 0 ? 4 : 2, before: board[6] + 256 * board[7],
    inputs: at(17) + 2 * board[23], eeprom: board[22] === 255 ? at(18) : at(17) + 2 * board[22], sound: at(19), megahertz: set.root.startsWith('cave_medal') ? 14 : 16,
  };
}
type Map68 = ReturnType<typeof mapOf>;

const delay = (a: Asm68k, name: string, cycles: number): Asm68k => a.move('w', imm(Math.ceil(cycles / 10)), d(0)).label(name).db('f', 0, name);

// In the interrupt before the end of a frame the program lets the picture be drawn first, where little time is left before that.
const program = (m: Map68, first: Words[], blanks: Write[][], reads: number[] = [], more: { before?: (a: Asm68k) => void; code: (a: Asm68k) => void; data: (a: Asm68k) => void } = { code: () => {}, data: () => {} }): Uint8Array =>
  blanksProgram({ ram: m.ram, stack: m.ram + 0x7ff0, level: m.board[25] }, first, blanks, reads, {
    ...more,
    enter: (a) => {
      a.move('w', abs(m.video + 4), d(1)).move('w', abs(m.video + 6), d(0)).btst(0, d(1)).b('ne', 'done');
      if (m.before < 1000) delay(a, 'drawn', (m.before + 50) * m.megahertz);
    },
  });

const z80 = (source: string): Uint8Array => assembleZ80(new Map([['p.asm', source]]), 'p.asm').memory.slice(0, 0x8000);
const SILENT = z80('        org 0\n        di\nhere    jr here\n');

// Tiles or sprites: each group of bytes transparent, with one byte in part, or any.
function pixels(r: (below: number) => number, bytes: number, group: number): Uint8Array {
  const out = new Uint8Array(bytes);
  for (let i = 0; i < bytes; i += group) {
    const how = r(8), one = r(256);
    if (how >= 3) for (let k = 0; k < group; k++) out[i + k] = how < 5 ? one * r(2) : r(256);
  }
  return out;
}

const HALF = 8192; // words that the 68000 copies in a part of a frame

// The picture: sprites, tiles, lines and colours at random, and in each frame random registers, some new sprites and some new tiles. The program
// hides the layers while it fills them, and copies sprites and colours between one interrupt and the next, away from the end of the frame.
function pictureRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const m = mapOf(all, name);
  const any = (count: number): number[] => Array.from({ length: count }, () => r(65536));
  const plain = (m.board[0] & 1) === 1;

  const own = extent(m.set, 'sprites') * ((m.board[0] & 2) === 0 ? 2 : 1); // pixels

  // The sprites of banks 1 and 3 have their places in 64ths of a pixel.
  const sprite = (bank: number): number[] => {
    const most = r(12) === 0 ? 32 : r(3) === 0 ? 8 : 3;
    const w = r(most), h = r(most), size = (w << 8) | h;
    const place = (shown: number): number => (r(3) === 0 ? r(65536) : (r(shown + 40) - 20) * (bank & 1 && !plain ? 64 : 1) + (bank & 1 && !plain ? r(64) : 0)) & 0xffff;
    const zoom = (): number => [0x100, 0x100, 0x100, 0x80 + r(0x100), r(0x300), r(0x300), r(30) === 0 ? r(65536) : r(0x120), 0x100][r(8)];
    // Its pixels end where the ROM does at the latest: MAME reads past it.
    const code = (r(Math.floor((own - 256 * w * h) / 256)) | (r(0x40000) & ~((1 << (m.board[3] - 8)) - 1))) >>> 0;
    const what = [(r(64) << 8) | (r(64) << 2) | (code >> 16) & 3, code & 0xffff], where = [place(320), place(240)];
    return plain ? [...what, ...where, size, r(65536), r(65536), r(65536)] : [...where, ...what, zoom(), zoom(), size, r(65536)];
  };
  const sprites = Array.from({ length: m.banks }, (_, b) => Array.from({ length: 1024 }, () => sprite(b)).flat());
  const colours = any(m.colours);
  const chunks: Words[] = sprites.map((words, b) => ({ at: m.sprites + b * 0x4000, words }));
  for (let i = 0; i < m.colours; i += HALF) chunks.push({ at: m.palette + 2 * i, words: colours.slice(i, i + HALF) });
  const lines = (): number[] => Array.from({ length: 512 }, () => [r(3) === 0 ? r(65536) : r(8), r(3) === 0 ? r(65536) : r(8)]).flat();
  const first: Words[] = m.layers.flatMap((l): Words[] => [
    ...(l.small ? [] : [{ at: l.tiles, words: [...any(2048), ...lines()] }]), { at: l.characters, words: any(8192) },
  ]);
  const more = {
    before: (a: Asm68k) => {
      for (const l of m.layers) a.move('w', imm(0x10), abs(l.registers + 4));
    },
    code: (a: Asm68k) => {
      chunks.forEach((w, k) => {
        a.stop(0x2000);
        delay(a, `later${k}`, (m.before === 17376 ? 100 : m.before + 100) * m.megahertz);
        a.lea(abs(`chunk${k}`), 0).lea(abs(w.at), 1).move('w', imm(w.words.length - 1), d(0)).label(`put${k}`).move('w', post(0), post(1)).db('f', 0, `put${k}`);
      });
    },
    data: (a: Asm68k) => chunks.forEach((w, k) => a.label(`chunk${k}`).dcw(...w.words)),
  };
  const quiet = 14;
  const blanks = Array.from({ length: frames }, (_, k): Write[] => {
    if (k < quiet) return [[m.ram + 0x20, 0]];
    const bank = r(m.banks);
    const turns = (): number => (r(4) === 0 ? 0x8000 : 0) | r(512);
    return [
      [m.video, turns()], [m.video + 2, turns()], [m.video + 8, bank], [m.video + 10, bank & 1 ? [0x1000, 0x2000, 0x3000][r(3)] : r(0x1000)],
      ...m.layers.flatMap((l): Write[] => [
        [l.registers, r(65536) & (r(3) === 0 ? 0xffff : 0xbfff) | (r(4) === 0 ? 0 : 0x8000)], [l.registers + 2, r(65536) & (r(3) === 0 ? 0xffff : 0xbfff) | (r(4) === 0 ? 0 : 0x8000)], [l.registers + 4, r(4) | (r(5) === 0 ? 0x10 : 0)],
        ...Array.from({ length: 6 }, (): Write => [l.characters + 2 * r(8192), r(65536)]), ...(l.small ? [] : Array.from({ length: 6 }, (): Write => [l.tiles + 2 * r(4096), r(65536)])),
      ]),
      ...Array.from({ length: 6 }, () => { const b = r(m.banks), n = r(1024); return sprite(b).map((w, i): Write => [m.sprites + b * 0x4000 + 16 * n + 2 * i, w]); }).flat(),
      ...Array.from({ length: 4 }, (): Write => [m.palette + 2 * r(m.colours), r(65536)]),
    ];
  });
  const storages = { maincpu: program(m, first, blanks, [], more), sprites: pixels(r, extent(m.set, 'sprites'), 8), tiles: pixels(r, extent(m.set, 'tiles'), 8) };
  return { name: `pictures, ${name}`, set: name, storages: { ...storages, ...(extent(m.set, 'audiocpu') ? { audiocpu: SILENT } : {}) }, frames, held: [] };
}

// Writes to a sound chip by the 68000: each row an address, a word and how long to wait before the next, in samples of the chip, of which `rate` are made
// in a second. The program reads the word at `status` all the while, and keeps, for each row, every bit that was 1 in one of them. Every write falls about halfway between two samples,
// where a few cycles more or less make no difference; the first comes after 26 ms, by when MAME plays.
type Row = [at: number, value: number, samples: number];
const FIRST_WRITE = 240; // cycles from power-on, about
function sounding(m: Map68, rows: Row[], rate: number, status: number): Uint8Array {
  const sample = (m.megahertz * 1e6) / rate;
  const table: number[] = [];
  let t = FIRST_WRITE;
  for (const [at, value, samples] of [[m.ram, 0, 0.026 * rate] as Row, ...rows]) {
    const to = (Math.round(t / sample + samples) + 0.5) * sample;
    const n = Math.max(0, Math.round((to - t - 80) / 22));
    table.push(at >>> 16, at & 0xffff, value, n);
    t += 80 + 22 * n;
  }
  return program(m, [], [], [], {
    code: (a) => {
      a.lea(abs('rows'), 0).lea(abs(m.ram + 0x1000), 2).lea(abs(status), 3).moveq(0, 3).move('w', imm(rows.length), d(4));
      a.label('row').move('l', post(0), an(1)).move('w', post(0), ind(1)).move('w', post(0), d(0));
      a.label('listen').move('w', ind(3), d(2)).or('w', d(2), 3).db('f', 0, 'listen');
      a.move('w', d(3), post(2)).moveq(0, 3).db('f', 4, 'row');
      a.label('ever').move('w', ind(3), d(2)).b('ra', 'ever');
    },
    data: (a) => { a.label('rows').dcw(...table); },
  });
}

// The YMZ280B: phrases at random places, speeds, levels and sides, stored in each of the three ways, with loops and without, and silenced now and then.
function ymzRun(all: Sets, name: string, seed: number, frames: number, rate: number): BoardRun {
  const r = random(seed);
  const m = mapOf(all, name);
  const bytes = extent(m.set, 'ymz');
  const rows: Row[] = [];
  const write = (register: number, value: number, samples = 2): void => { rows.push([m.sound, register, 1], [m.sound + 2, value, samples]); };
  write(0xfe, 0xff); write(0xff, 0x90);
  while (rows.length < 40 * frames) {
    const v = r(8), how = 1 + r(3), long = 4 + r(2000) * how, start = r(bytes - 3 * long), loop = start + r(long), end = loop + 1 + r(long);
    write(4 * v + 1, how << 5);
    write(4 * v, r(256)); write(4 * v + 2, r(256)); write(4 * v + 3, r(16));
    [start, loop, end, end + r(long)].forEach((at, k) => { for (const [high, shift] of [[0x20, 16], [0x40, 8], [0x60, 0]]) write(high + 4 * v + k, (at >> shift) & 255, 1); });
    write(4 * v + 1, 0x80 | (how << 5) | (r(3) === 0 ? 0x10 : 0) | r(2), 1 + r(200));
    if (r(2) === 0) write(4 * r(8) + [0, 2, 3][r(3)], r(256), 1 + r(100));
    if (r(5) === 0) write(4 * r(8) + 1, 0, 1 + r(50));
  }
  const ymz = Uint8Array.from({ length: bytes }, () => r(256));
  return {
    name: `the YMZ280B, ${name}`, set: name, storages: { maincpu: sounding(m, rows, rate, m.sound + 2), ymz }, frames, held: [],
    sound: { rate, samples: Math.floor(rate * frames * 0.0173) },
  };
}

// Phrases for an MSM6295: the table of a part of its ROM that it reaches, which is random otherwise.
function phrases(r: (below: number) => number, at: Uint8Array, from: number, count: number): void {
  for (let n = 0; n < count; n++) {
    const first = 1024 + r(250000), last = first + (r(8) === 0 ? 0 : 20 + r(1200));
    at.set([first >> 16, (first >> 8) & 0xff, first & 0xff, last >> 16, (last >> 8) & 0xff, last & 0xff], from + 8 * n);
  }
}

// An MSM6295 that the 68000 plays: phrases at random places, lengths and volumes on its four voices, silenced now and then; DonPachi's chooses other parts
// of the ROM too.
function speechRun(all: Sets, name: string, chip: 1 | 2, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const m = mapOf(all, name);
  const nmk112 = name === 'donpachi';
  const at = chip === 1 ? m.sound : m.sound + (nmk112 ? 0x10 : 0x100000);
  const rate = Math.floor(speechClock(m.set, chip) / 132);
  const of = nmk112 ? 'oki2' : `oki${chip}`;
  const rom = Uint8Array.from({ length: extent(m.set, of) }, () => r(256));
  for (let page = 0; page < rom.length; page += 0x10000) phrases(r, rom, page, 128);
  const roms = { [of]: rom, ...(nmk112 ? { oki1: rom.slice(0x100000) } : {}) }; // one file is in both of DonPachi's, from 256 KiB of the first on
  const rows: Row[] = [];
  while (rows.length < frames * 20) {
    if (nmk112 && r(4) === 0) rows.push([m.sound + 0x20 + 2 * (4 * (chip - 1) + r(4)), r(256), 1]);
    if (r(6) === 0) rows.push([at, r(16) << 3, 1 + r(20)]);
    else rows.push([at, 0x80 | r(128), 1], [at, (r(16) << 4) | r(10), 1 + r(20)]);
  }
  return {
    name: `the ${chip === 1 ? 'first' : 'second'} MSM6295, ${name}`, set: name, storages: { maincpu: sounding(m, rows, rate, at), ...roms }, frames, held: [],
    sound: { of: `oki${chip}`, rate, samples: Math.floor(rate * frames * 0.0173) },
  };
}

// The clock of an MSM6295, and its gain in MAME.
function speechClock(set: GameSet, chip: 1 | 2): number {
  const said = new RegExp(`SOUND${chip} = (\\d+)`).exec(set.root);
  return said ? Number(said[1]) : set.root.startsWith('cave_z80_ssg') ? 2000000 : set.root.startsWith('cave_z80') ? 2112000 : set.root.startsWith('cave_adpcm') ? 1055000 * chip : chip === 1 ? 1000000 : 1055000;
}
const speechGain = (set: GameSet, chip: 1 | 2): number => (set.root.startsWith('cave_adpcm') && chip === 1 ? 1.6 : set.root.includes('OKI_GAIN = 128') ? 0.5 : 1);

// The same by the Z80, whose rows are a port and a byte: the program runs from the first 16 KiB of `audiocpu` into the second, which it chooses first.
function z80Sounding(rows: Row[], megahertz: number, rate: number, aim = 0.5): Uint8Array {
  const out = z80(`
        org 0
        di
        ld sp, 0xfff0
        ld a, 1
        out (0), a
        ld hl, 0x200
next    ld c, (hl)
        inc hl
        ld a, (hl)
        inc hl
        out (c), a
        ld c, (hl)
        inc hl
        ld b, (hl)
        inc hl
wait    dec bc
        ld a, b
        or c
        nop
        jr nz, wait
        jr next
`);
  const each = (megahertz * 1e6) / rate;
  let t = 79, at = 0x200;
  for (const [port, value, samples] of [[0x20, 0, 0.026 * rate] as Row, ...rows]) {
    const n = Math.max(1, Math.round(((Math.round(t / each + samples) + aim) * each - t - 71) / 30)); // a row takes 71 + 30 n cycles
    t += 71 + 30 * n;
    if (at + 4 <= out.length) out.set([port, value, n & 0xff, n >> 8], at);
    at += 4;
  }
  return out;
}
const ROWS = 0x1f00;

// The FM chip of a board with a Z80: its voices keyed at random with random tones.
function fmRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const m = mapOf(all, name);
  const opn = name === 'hotdogst';
  const rows: Row[] = [];
  const write = (at: number, value: number, wait = 1): void => { rows.push([0x50, at, 1], [0x51, value, wait]); };
  if (opn) {
    for (let c = 0; c < 3; c++) {
      for (let o = c; o < c + 16; o += 4) { write(0x30 + o, r(128)); write(0x40 + o, r(40)); write(0x50 + o, 0x10 + r(16) + r(4) * 64); write(0x60 + o, r(32)); write(0x70 + o, r(32)); write(0x80 + o, r(256)); }
      write(0xa4 + c, r(64)); write(0xa0 + c, r(256)); write(0xb0 + c, r(64));
    }
    while (rows.length < ROWS) write(0x28, (r(3) === 0 ? 0 : r(16) << 4) | r(3), 1 + r(120));
  } else {
    for (let c = 0; c < 8; c++) {
      write(0x20 + c, 0xc0 | r(64)); write(0x28 + c, 0x30 + r(48)); write(0x30 + c, r(64) * 4); write(0x38 + c, r(8) * 16 + r(4));
      for (let o = c; o < 32; o += 8) { write(0x40 + o, r(128)); write(0x60 + o, r(48)); write(0x80 + o, 0x10 + r(16) + r(4) * 64); write(0xa0 + o, r(32)); write(0xc0 + o, r(256)); write(0xe0 + o, r(256)); }
    }
    while (rows.length < ROWS - 4) { write(0x08, r(8) | (r(16) << 3), 1 + r(60)); if (r(3) === 0) write(0x28 + r(8), 0x30 + r(48), 1 + r(20)); }
  }
  const megahertz = opn ? 4 : 8, rate = opn ? 4000000 / 72 : 62500;
  const samples = Math.floor(rate * frames * 0.0173);
  return {
    name: `the ${opn ? 'YM2203' : 'YM2151'}, ${name}`, set: name, frames, held: [], storages: { maincpu: program(m, [], []), audiocpu: z80Sounding(rows, megahertz, rate) },
    sound: opn ? { of: 'fm', rate: 1000000, samples, every: 18, at: 9 } : { of: 'fm', rate, samples },
  };
}

// An MSM6295 that a Z80 plays, with other parts of the ROM.
function z80SpeechRun(all: Sets, name: string, chip: 1 | 2, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const m = mapOf(all, name);
  const rate = Math.floor(speechClock(m.set, chip) / 132);
  const rom = Uint8Array.from({ length: extent(m.set, `oki${chip}`) }, () => r(256));
  for (let part = 0; part < rom.length; part += 0x20000) phrases(r, rom, part, 128);
  const port = chip === 1 ? 0x60 : 0x80, bank = chip === 1 ? 0x70 : name === 'agallet' ? 0xc0 : 0x90;
  const rows: Row[] = [];
  while (rows.length < frames * 40) {
    if (r(6) === 0) rows.push([port, 0, -0.5], [bank, r(256), 1]); // MAME makes the samples before a new part of the ROM only when something is written to the chip
    if (r(6) === 0) rows.push([port, r(16) << 3, 1 + r(20)]);
    else rows.push([port, 0x80 | r(128), 1], [port, (r(16) << 4) | r(10), 1 + r(20)]);
  }
  return {
    name: `the ${chip === 1 ? 'first' : 'second'} MSM6295, ${name}`, set: name, frames, held: [],
    storages: { maincpu: program(m, [], []), audiocpu: z80Sounding(rows, name === 'hotdogst' ? 4 : 8, (rate + speechClock(m.set, chip) / 132) / 2, 0.3), [`oki${chip}`]: rom },
    sound: { of: `oki${chip}`, rate, samples: Math.floor(rate * frames * 0.0173) },
  };
}

// Where the RAM of the set's Z80 is. The board's own answers at both.
const z80Ram = (set: GameSet): number => (set.root.includes('TURN = 3') ? 0xc000 : 0xe000);

const COIN = 1 << CONTROLS.indexOf('coin');

// Everything that a board's 68000 can read, besides what makes the sound: random words and bytes, into and out of each kind of memory that the set's memory map has, its ROM, the inputs
// while random ones are held, the EEPROM, the causes of the interrupts, the hoppers of the medal games, and the answers of a Z80 that logs the commands.
function busRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const m = mapOf(all, name);
  const rows: number[] = [];
  const op = (kind: number, at: number, value = 0): void => { rows.push(kind, at >>> 16, at & 0xffff, value); };
  const put = (at: number, value: number): void => op(1, at, value), get = (at: number): void => op(2, at), putByte = (at: number, value: number): void => op(4, at, value);
  const wait = (microseconds: number): void => op(8, 0, Math.ceil((microseconds * m.megahertz) / 10)), getByte = (at: number): void => op(16, at);
  const lamps = m.pages.findIndex((p) => (p & 127) === 20) << 14;

  // The memories, by pages that follow each other and are of one kind.
  for (let from = 0, to; from < 1024; from = to) {
    const kind = m.pages[from] & 127;
    for (to = from + 1; to < 1024 && m.pages[to] === m.pages[from] && to - from < 4;) to++;
    if (kind === 0 || kind === 18 || kind === 19 || kind === 20) continue;
    const bytes = (to - from) << 14, start = from << 14;
    if (kind === 1) { for (let k = 0; k < 3; k++) { get(start + (r(bytes) & ~1)); getByte(start + r(bytes)); } continue; }
    if (kind === 17) { for (let k = 0; k < 6; k++) { get(m.inputs + 2 * (k % 3)); getByte(m.inputs + (k % 6)); } continue; }
    const small = kind === 13 ? 16 : kind >= 10 && kind <= 12 ? 6 : kind >= 32 && kind < 64 ? 2 : kind === 15 ? 0x1000 : bytes;
    const free = (at: number): boolean => at < m.ram || at >= m.ram + 0x8000;
    for (let k = 0; k < 5; k++) {
      const at = start + (kind === 22 ? 0xc00 + (r(0x400) & ~1) : r(small) & ~1);
      if (!free(at)) continue;
      put(at, r(65536)); if (kind !== 13) get(at);
      putByte(at + r(2), r(256)); if (kind !== 13) { get(at); getByte(at + r(2)); }
      if (kind === 3) { put(at, 0); }
    }
    if (kind === 13) for (let k = 0; k < 8; k++) { put(start + 2 * k, 0); if (k < 4) get(start + 2 * k); }
  }

  // The EEPROM: what it holds at first, words erased and written while it may be and while it may not, all of them, and what it says while it is busy.
  if (m.eeprom) {
    const first = m.board[21] & 15, out = m.inputs + 2 * (m.board[20] >> 4);
    const pins = (cs: number, clk: number, di: number): void => put(m.eeprom, (cs | (clk << 1) | (di << 2)) << first);
    const send = (value: number, bits: number): void => { for (let k = bits - 1; k >= 0; k--) { const b = (value >> k) & 1; pins(1, 0, b); pins(1, 1, b); } };
    const start = (command: number): void => { pins(0, 0, 0); pins(1, 0, 0); get(out); send(0x100 | command, 9); };
    const read = (at: number, bits = 16): void => { start(0x80 | at); get(out); for (let k = 0; k < bits; k++) { pins(1, 0, 0); pins(1, 1, 0); get(out); } };
    const done = (microseconds: number): void => { pins(0, 0, 0); pins(1, 0, 0); get(out); wait(microseconds * 0.8); get(out); wait(microseconds * 0.4); get(out); };
    const write = (at: number, word: number): void => { start(0x40 | at); send(word, 16); done(1750); };
    read(r(64)); write(5, r(65536)); read(5);
    start(0x30);
    for (const at of [5, 9, 63]) { write(at, r(65536)); read(at); }
    if (m.set.root.startsWith('cave_medal')) read(62, 40); // the next words follow
    start(0xc0 | 9); done(1000); read(9);
    start(0x10); send(r(65536), 16); done(8000); read(5); read(9); read(r(64));
    start(0x20); done(8000); read(63);
    write(1, r(65536)); start(0x00); write(1, r(65536)); read(1);
    if (m.board[21] & 128) { pins(0, 0, 0); put(m.eeprom, 0x100 | (1 << first)); get(out); }
    put(m.eeprom, 0xfeff & ~(7 << first)); // and the coins are not locked
  }

  const coin = m.set.root.startsWith('cave_medal') || m.board[25] === 2 ? 10 : 6; // frames: MAME lets go of a coin after so many
  // At last a phrase of the YMZ280B ends, and only its interrupt waits when the 68000 lets itself be interrupted. MAME raises it when the chip is next written.
  const ymz = /^cave(\(|$)/.test(m.set.root) && (m.pages[m.sound >> 14] & 128) === 0; // some games' 68000 cannot read it, and so not end its interrupt
  if (ymz) {
    const sound = (register: number, value: number): void => { put(m.sound, register); put(m.sound + 2, value); };
    sound(0xfe, 0xff); sound(0xff, 0x90); sound(0x00, 0xff); sound(0x63, 0x40); sound(0x01, 0xa0); wait(20000); sound(0x1e, 0); wait(100);
    get(m.video); get(m.video + 4); get(m.video + 6);
  }

  const button = (n: number): number => 1 << CONTROLS.indexOf(`button ${n}`);
  // Not held: a switch that MAME turns over each time, and two buttons that it reads from a port of another name.
  const leaves = name === 'jumbogod' ? ~(1 << CONTROLS.indexOf('service')) : name === 'paccarn' ? ~(button(3) | button(4)) : ~0;
  const answers = (m.board[0] & 16) !== 0, z80s = m.set.root.startsWith('cave_z80');
  const blanks = Array.from({ length: frames - 4 }, (): Write[] => [
    [m.palette + 2 * r(m.colours), r(65536)],
    ...(m.board[24] === 1 ? [[lamps, r(65536)] as Write] : []),
    ...(z80s && r(2) === 0 ? [[m.video + 0x6e, r(65536)] as Write] : []),
  ]);
  const reads = [0, 2, 4].map((at) => m.inputs + at).concat(m.video, m.video + 2, ...(answers ? [0x6c, 0x6e, 0x6c, 0x6e, 0x6c, 0x6e].map((at) => m.video + at) : []));
  const maincpu = Uint8Array.from({ length: extent(m.set, 'maincpu') }, () => r(256));
  maincpu.set(blanksProgram({ ram: m.ram, stack: m.ram + 0x7ff0, level: m.board[25] }, [], blanks, reads, {
    code: (a) => {
      a.lea(abs('rows'), 0).lea(abs(m.ram + 0x1000), 2);
      a.label('op').move('w', post(0), d(0)).b('eq', 'over').move('l', post(0), an(1)).move('w', post(0), d(1));
      a.btst(0, d(0)).b('eq', 'op2').move('w', d(1), ind(1)).b('ra', 'op');
      a.label('op2').btst(1, d(0)).b('eq', 'op4').move('w', ind(1), post(2)).b('ra', 'op');
      a.label('op4').btst(2, d(0)).b('eq', 'op8').move('b', d(1), ind(1)).b('ra', 'op');
      a.label('op8').btst(3, d(0)).b('eq', 'op16').label('while').db('f', 1, 'while').b('ra', 'op');
      a.label('op16').moveq(0, 2).move('b', ind(1), d(2)).move('w', d(2), post(2)).b('ra', 'op');
      a.label('over').move('l', an(2), abs(m.ram + 4));
    },
    enter: (a) => {
      a.move('l', abs(m.ram + 4), an(2)).move('w', abs(m.video), post(2)).move('w', abs(m.video + 2), post(2)).move('w', abs(m.video + 4), d(1)).move('w', d(1), post(2)).move('w', abs(m.video + 6), post(2));
      if (ymz) a.move('w', abs(m.sound + 2), post(2));
      a.move('l', an(2), abs(m.ram + 4)).btst(0, d(1)).b('ne', 'done');
    },
    data: (a) => { a.label('rows').dcw(...rows, 0); },
  }));
  const storages: Record<string, Uint8Array> = { maincpu };
  if (z80s) {
    const answer = m.set.root.includes('FM_GAIN') ? '' : '        out (0x10), a\n';
    storages.audiocpu = Uint8Array.from({ length: extent(m.set, 'audiocpu') }, () => r(256));
    storages.audiocpu.set(z80(`
        org 0
        di
        ld sp, ${z80Ram(m.set) + 0x1ff0}
        ld hl, ${z80Ram(m.set)}
        ld b, 0
        jr banks
        ds 0x66 - $
        push af
        in a, (0x30)
        ld (hl), a
        inc hl
${answer}        in a, (0x40)
        ld (hl), a
        inc hl
        rrca
        jr c, once
${answer}once    pop af
        retn
banks   ld a, b
        out (0), a
        ld a, (0x4567)
        ld (hl), a
        inc hl
        ld a, (0x7ffe)
        ld (hl), a
        inc hl
        inc b
        ld a, b
        cp ${m.board[26] + 1}
        jr nz, banks
${m.set.root.startsWith('cave_z80_ssg') ? '        ld a, 5\n        out (0x50), a\n        ld a, 0x17\n        out (0x51), a\n' : ''}        in a, (0x51)
        ld (hl), a
        inc hl
${m.set.root.includes('FM_GAIN') ? '' : '        in a, (0x60)\n        ld (hl), a\n        inc hl\n'}here    jr here
`).slice(0, 0x100));
  }
  return { name: `the bus, ${name}`, set: name, frames, held: Array.from({ length: frames }, (_, k) => [0, 1].map(() => (k < 8 ? 0 : (r(65536) & ~COIN | (k - 8 < coin ? COIN : 0)) & leaves))), storages };
}

const PARENTS = ['jumbogod', 'donpachi', 'metmqstr', 'agallet', 'hotdogst', 'pacslot', 'paceight', 'paccarn', 'tekkencw', 'tekkenbs', 'ddonpach', 'dfeveron', 'feversos', 'esprade', 'uopoko', 'guwange', 'gaia', 'korokoro', 'crusherm', 'tjumpman', 'theroes'];
const FILES = ['cave-68000/cave-68000', 'm68000/m68000', 'cabinet/cabinet', 'eeprom93c46/eeprom93c46', 'ymz280b/ymz280b', 'okim6295/okim6295', 'z80/z80', 'ym2151/ym2151', 'ym2203/ym2203', 'ym2612/ym2612', 'ay38910/ay38910', 'ym3812/ym3812'];

// What MAME writes for a signal of which 1 is full.
const sample = (v: number): number => Math.trunc(Math.min(1, Math.max(-1, Math.fround(v))) * 32767);

export const CAVE_68000: BoardCheck = {
  id: 'cave-68000-mame',
  machine: 'cave-68000',
  files: FILES.map((f) => `machines/${f}.ugm`),
  ports: ['IN0', 'IN1', 'DSW'].map((tag) => ({ tag, bits: 16 })),
  frameTicks: (root) => 17376 * (root.startsWith('cave_medal') ? 14 : 16),
  memory: (set, all) => {
    const m = mapOf(all, set.name);
    const z80s = set.root.startsWith('cave_z80') ? [{ storage: 'ram', bytes: 1 as const, cpu: ':audiocpu', from: z80Ram(set), to: z80Ram(set) + 0x1fbf }] : [];
    return [...z80s, m.ram === m.sprites + 0x8000 ? { storage: 'board.sprite_ram', at: 0x9000, bytes: 2, cpu: ':maincpu', from: m.ram + 0x1000, to: m.ram + 0x5fff }
      : { storage: 'board.ram', at: 0x1000, bytes: 2, cpu: ':maincpu', from: m.ram + 0x1000, to: m.ram + 0x5fff }];
  },
  sound: (rate, _right, set, of) => (of?.startsWith('oki')
    ? { first: rate === 16000 ? 1 : 0, strobe: `${of}.strobe`, signals: [`${of}.level`], mix: ([v]) => sample((v / 2048) * speechGain(set, of === 'oki1' ? 1 : 2)) }
    : of === 'fm' ? (set.root.startsWith('cave_z80_ssg') ? { first: 1, strobe: 'fm.strobe', signals: ['fm.fm'], mix: ([v]) => sample((v / 32768) * 0.8) }
      : { first: 2, strobe: 'fm.step', signals: ['fm.left', 'fm.right'], mix: ([l, x]) => sample(((l + x) / 32768) * (set.root.includes('FM_GAIN') ? 0.6 : 0.3)) })
    : { first: 0, strobe: 'strobe', signals: ['ymz.left', 'ymz.right'], mix: ([l, x]) => sample((l + x) / 2 ** 23) }),
  runs: (all) => [
    pictureRun(all, 'donpachi', 1, 34), pictureRun(all, 'ddonpach', 2, 34), pictureRun(all, 'feversos', 3, 34), pictureRun(all, 'esprade', 4, 34), pictureRun(all, 'guwange', 5, 34),
    pictureRun(all, 'uopoko', 6, 34), pictureRun(all, 'gaia', 7, 34), pictureRun(all, 'korokoro', 8, 34), pictureRun(all, 'crusherm', 9, 34), pictureRun(all, 'hotdogst', 10, 34),
    pictureRun(all, 'metmqstr', 11, 34), pictureRun(all, 'agallet', 12, 34), pictureRun(all, 'tekkencw', 13, 34), pictureRun(all, 'tjumpman', 14, 34),
    ymzRun(all, 'esprade', 21, 40, 88200), ymzRun(all, 'gaia', 22, 40, 83333),
    speechRun(all, 'donpachi', 1, 23, 50), speechRun(all, 'donpachi', 2, 24, 50), speechRun(all, 'tekkenbs', 1, 25, 40), speechRun(all, 'jumbogod', 2, 26, 40),
    fmRun(all, 'metmqstr', 27, 40), fmRun(all, 'agallet', 28, 40), fmRun(all, 'hotdogst', 29, 40),
    z80SpeechRun(all, 'metmqstr', 1, 30, 40), z80SpeechRun(all, 'metmqstr', 2, 31, 40), z80SpeechRun(all, 'agallet', 1, 32, 40), z80SpeechRun(all, 'agallet', 2, 33, 40), z80SpeechRun(all, 'hotdogst', 1, 34, 40),
    ...PARENTS.map((name, k) => busRun(all, name, 40 + k, 24)),
  ],
  seen: [
    { pictures: '7aa63057ff18b2866d23a7af7aa6fdf644762492e49c01de813e2a31fd524f64', memory: 'cc61635da46b2c9974335ea37e0b5fd660a5c8a42a89b271fa7ec2ac4b8b26f6' },
    { pictures: '6a47c0fa7fc0497fc9b11478a3271b97555ed3a06e61d8a077682e0c0f1f486b', memory: 'cc61635da46b2c9974335ea37e0b5fd660a5c8a42a89b271fa7ec2ac4b8b26f6' },
    { pictures: '119e6775b29db11ed62277d26e8716a10626bf604c3dbce79e466a0374cce2d6', memory: 'cc61635da46b2c9974335ea37e0b5fd660a5c8a42a89b271fa7ec2ac4b8b26f6' },
    { pictures: 'c2c734c50c6e00bd863d6891de9d2cba56495949be1137680e14933bcea41562', memory: 'cc61635da46b2c9974335ea37e0b5fd660a5c8a42a89b271fa7ec2ac4b8b26f6' },
    { pictures: '746c5685d31c62d2a8949c08db1fda308fa73e3481d5757348f4e37f514d144b', memory: 'cc61635da46b2c9974335ea37e0b5fd660a5c8a42a89b271fa7ec2ac4b8b26f6' },
    { pictures: '1de2bd48365ff02f354c7a2671c043886fa244510db833ddc7ab77db48c513ff', memory: 'cc61635da46b2c9974335ea37e0b5fd660a5c8a42a89b271fa7ec2ac4b8b26f6' },
    { pictures: 'bfdf77669fae3b0bfbce9ee583b3a21d141893c375e87b2fb989afc79003dea6', memory: 'cc61635da46b2c9974335ea37e0b5fd660a5c8a42a89b271fa7ec2ac4b8b26f6' },
    { pictures: '5b7ab50b87876c29cbb1b952847a403e6c6fd854704b03ffeb2dcd46fb214195', memory: 'cc61635da46b2c9974335ea37e0b5fd660a5c8a42a89b271fa7ec2ac4b8b26f6' },
    { pictures: 'c48bed373c12fedcf1c2794fd28f4674e4aac37edae876f731cd2a7b6bd8a4ba', memory: 'cc61635da46b2c9974335ea37e0b5fd660a5c8a42a89b271fa7ec2ac4b8b26f6' },
    { pictures: '7d2823b97138810b84a3a5a91a033f02aa62748eb9985c7d8cf3ff9bcaae5ab5', memory: '519de7bbc34a0292410757baf74bb911f173ae35038ee1f07afb300efd298942' },
    { pictures: 'cb75d72974e2891a4ea4568f45581a0e62ff57cae5f0ace4a3358544c0a0cb06', memory: '519de7bbc34a0292410757baf74bb911f173ae35038ee1f07afb300efd298942' },
    { pictures: 'd39c5ec92cccc9e93df7dff86579efd258069fcb987801ee3b9ab74403ed0800', memory: '519de7bbc34a0292410757baf74bb911f173ae35038ee1f07afb300efd298942' },
    { pictures: '96b2ff969932a96c68b68b490ae25a240afeea9f210f59d67760eac51f657da9', memory: 'cc61635da46b2c9974335ea37e0b5fd660a5c8a42a89b271fa7ec2ac4b8b26f6' },
    { pictures: 'd57d0913e05f42bdbb5557e1b44f681eb36fad369bbdbe76cf9c044be49559cb', memory: 'cc61635da46b2c9974335ea37e0b5fd660a5c8a42a89b271fa7ec2ac4b8b26f6' },
    { pictures: '86e0b44db6903280534062590dc72b612ce43ff7aff5d7d1a160913971b6d994', memory: '54eac4f4e03e459c047c09c749a4aac8a16b91d6a151af15238f6d61093b7f34', sound: 'a501ff9c3a2f774e8480312e5a376db7347668514d03d6d335ed55d1f634ce14' },
    { pictures: 'c99a1a0e9ed0f1649cfebdb24f179d37a279ffc2d7255c54ed386714abea49ee', memory: '9ee0b3fcaa6a442690edfa750d1773a8be3638119a982164a2ec1bfe5c03477d', sound: '4c2de9cb4a0520026cc7407d7e107d9570ee4cd0861c3c1ea29c33ae28092829' },
    { pictures: '0fd8b21957b9fc18deecd6df16553d585c3c90b448a2521981c6cee407e89f0d', memory: '0e9d76262c204463de4f4cd410dd0395905e45f622fc7d70c1ce2cdc91e363c9', sound: '5a05e3256ba260356cb5b1af0e55a69d8445e330c30521443dcba8bb9a80d5df' },
    { pictures: '0fd8b21957b9fc18deecd6df16553d585c3c90b448a2521981c6cee407e89f0d', memory: '253beb036eb70fa881f97175b9969e256072009db319497ca2d96c1498222f28', sound: '7a7c83a74ba22e130a8597ff38a85322dd327190944eaff8021b44ce44ecbd03' },
    { pictures: '86e0b44db6903280534062590dc72b612ce43ff7aff5d7d1a160913971b6d994', memory: 'fcc91d7d5f7f8df512b3a86288f7d433c3f977a22398eb8bb412d1297b70ec6c', sound: 'aaf22231ed30dd3b5bcddfe1aaddc435cae6be4393280587649484a8210998ca' },
    { pictures: '86e0b44db6903280534062590dc72b612ce43ff7aff5d7d1a160913971b6d994', memory: '67a01f7107d2364d96649effea7eea5f1929f3e27b86f82f0aa5175c170c4026', sound: '86385612b57baf0c93d971ee46fbb4f9bb558753ea0b44dc1010c8a94332d288' },
    { pictures: 'bbd99c7069e5ce69c6947c9a47d435b3a7570711c122bb0d920f425ed245052a', memory: '519de7bbc34a0292410757baf74bb911f173ae35038ee1f07afb300efd298942', sound: '7876507a6eb8b87feb140068fb84002c1a4aa61e09c14f4250c7607139781004' },
    { pictures: '86e0b44db6903280534062590dc72b612ce43ff7aff5d7d1a160913971b6d994', memory: '519de7bbc34a0292410757baf74bb911f173ae35038ee1f07afb300efd298942', sound: '750102eec8e848469e182ca6611c2b1227c5fdaac4b193dc742e2d43ac3d67b5' },
    { pictures: 'bbd99c7069e5ce69c6947c9a47d435b3a7570711c122bb0d920f425ed245052a', memory: '519de7bbc34a0292410757baf74bb911f173ae35038ee1f07afb300efd298942', sound: 'e71d265495999469e0a1c098671b0f0aba719f96e55df38fc637632909323bd1' },
    { pictures: 'bbd99c7069e5ce69c6947c9a47d435b3a7570711c122bb0d920f425ed245052a', memory: '519de7bbc34a0292410757baf74bb911f173ae35038ee1f07afb300efd298942', sound: 'b9e7309e8c687b78c4ebd8d588f6e00a580bd0664c0fb8eb599a26eade9566c6' },
    { pictures: 'bbd99c7069e5ce69c6947c9a47d435b3a7570711c122bb0d920f425ed245052a', memory: '519de7bbc34a0292410757baf74bb911f173ae35038ee1f07afb300efd298942', sound: 'c7922c6d6a6b60390b2ec0180346a43ce5f6d859aa7215310d23639c0d28e47c' },
    { pictures: '86e0b44db6903280534062590dc72b612ce43ff7aff5d7d1a160913971b6d994', memory: '519de7bbc34a0292410757baf74bb911f173ae35038ee1f07afb300efd298942', sound: 'eba7db88091c9d03ca71b5e1c250971df58bdeab63edd3fa4dbc7cdc0e57a050' },
    { pictures: '86e0b44db6903280534062590dc72b612ce43ff7aff5d7d1a160913971b6d994', memory: '519de7bbc34a0292410757baf74bb911f173ae35038ee1f07afb300efd298942', sound: '4d96303311115b4015a5e3f2c38d4d3c89a1f3869b92533f7299b796c8779be7' },
    { pictures: 'bbd99c7069e5ce69c6947c9a47d435b3a7570711c122bb0d920f425ed245052a', memory: '519de7bbc34a0292410757baf74bb911f173ae35038ee1f07afb300efd298942', sound: '8ab724a45665b11849b33f9ef00dba4d9ee3b5d5dcd811f9b3fb10af6463ffbb' },
    { pictures: '41c76c437440973716c485e1d9d969c2cca93ba85fe3146a6d4a775b8b336782', memory: 'bba418541bfd5e4de1bffd04141e4755ce794ac8c11022ac1d0001c275b8a7ad' },
    { pictures: '41c76c437440973716c485e1d9d969c2cca93ba85fe3146a6d4a775b8b336782', memory: '7b2e3e07c81224dd7138f9cbad85a2ff2a094ff57b3535c531204fde2c282d7a' },
    { pictures: '221dac1318bbf1f02ca0621b646e038c553c7475a04d3a17e911388f0cabd4f2', memory: '9d4cadc2777d3a1658a8d14208fb6b0dabc081626b36cffe8518c2080a439e5c' },
    { pictures: '41c76c437440973716c485e1d9d969c2cca93ba85fe3146a6d4a775b8b336782', memory: '2de0e5f374e39948437b82f6f65578835357891d82a8d406528a0685bb470ba5' },
    { pictures: '221dac1318bbf1f02ca0621b646e038c553c7475a04d3a17e911388f0cabd4f2', memory: '288cb5e6e225a161bd9c30242f30f04afca23bcae545e84f55345593d01580db' },
    { pictures: '41c76c437440973716c485e1d9d969c2cca93ba85fe3146a6d4a775b8b336782', memory: '3cbe0a636a7b415829bf6172f55ff0350d8d9be530061f3ddd33205ad4bca53d' },
    { pictures: '41c76c437440973716c485e1d9d969c2cca93ba85fe3146a6d4a775b8b336782', memory: 'c24a7eb088c02895f916a7540fc8c4b3ab407ce4271ed343309179f2872f411e' },
    { pictures: '41c76c437440973716c485e1d9d969c2cca93ba85fe3146a6d4a775b8b336782', memory: 'a5cab526cdf5072147facfa1834b053cd92ba730455771bb38b5d0a9adf0a3fd' },
    { pictures: '41c76c437440973716c485e1d9d969c2cca93ba85fe3146a6d4a775b8b336782', memory: 'a35e8eaf4268b158635cd56958394ce226f530f3ec9800e08e324f32cfcdf146' },
    { pictures: '41c76c437440973716c485e1d9d969c2cca93ba85fe3146a6d4a775b8b336782', memory: 'e160ad25bf2d65869ab65ac961edcbb9bc3614c99186504aa3e0263e77b96570' },
    { pictures: '41c76c437440973716c485e1d9d969c2cca93ba85fe3146a6d4a775b8b336782', memory: '13c17675ea6e10779159b79fb33088125d612722f5fb7576957a6efb4147ff05' },
    { pictures: '41c76c437440973716c485e1d9d969c2cca93ba85fe3146a6d4a775b8b336782', memory: '91f01b60c6e9ed0230932ce68322086dfe90afa2de97c142492ee9bc6863dddf' },
    { pictures: '41c76c437440973716c485e1d9d969c2cca93ba85fe3146a6d4a775b8b336782', memory: '6c1d74d283dd1fdefe4ac84904066accb4586eb0af03b0028282d6f78d2a0228' },
    { pictures: '41c76c437440973716c485e1d9d969c2cca93ba85fe3146a6d4a775b8b336782', memory: 'ff485bf207e913e636ea30c68764553cd4973578e5ebfb291ecded7e810758d1' },
    { pictures: '41c76c437440973716c485e1d9d969c2cca93ba85fe3146a6d4a775b8b336782', memory: 'cfb1ba3185c7adb044d60019d732cea00ff11c288a9824e8cc9a7f44e581e12f' },
    { pictures: '41c76c437440973716c485e1d9d969c2cca93ba85fe3146a6d4a775b8b336782', memory: 'dd70489e6caed014bc57e0b1ece20ddc72ce005f69d6452e9804580893619366' },
    { pictures: '6171b571f4e158b5ce3dab0e9c565caea7d77906b0dfe0b782c744a741b6c596', memory: '682d2be898ea78134ddba6485a47a5a93774060843062d24a70f2dc23b6a52ad' },
    { pictures: '110bac2454589f19b1d46509f05b37f3d31541c18d5d41bc18d7dd9ab2efcef1', memory: '292cd145ce14955d4ce8ae3eb24fecec527d31f2eb1546ce69e45f569c5a8446' },
    { pictures: '110bac2454589f19b1d46509f05b37f3d31541c18d5d41bc18d7dd9ab2efcef1', memory: 'f40af793b4f2fc8fc6756621e6cd68f095d13e4add884613083b8ac3a1a30b96' },
    { pictures: '41c76c437440973716c485e1d9d969c2cca93ba85fe3146a6d4a775b8b336782', memory: '3a7b563341f0f992afab8d7f1e36c8fcfb33cc2eeaaa47abf3a6338522d5e119' },
    { pictures: '6171b571f4e158b5ce3dab0e9c565caea7d77906b0dfe0b782c744a741b6c596', memory: '6fc06177533191283f0e6670c50ed2d31586606d1047645f1eacb62fa9ae97f1' },
  ],
};

export const cave68000Mame = checkOf(CAVE_68000);
