// Toaplan's and Raizing's boards with a GP9001 (machines/toaplan2) against MAME's own driver for them, as checks/mame-board.ts compares a board: programs of
// UGM's own for the 68000 and the Z80, with tiles, sprites, text, colours and samples that UGM makes. The programs find the board's parts
// where the set's own memory map has them.

import { abs, an, type Asm68k, d, imm, ind, post } from './asm68k.ts';
import { assembleZ80 } from './z80asm.ts';
import { checkOf, extent, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import { blanksProgram, random, type Words, type Write } from './m68k-blanks.ts';
import { CONTROLS, type GameSet, type Sets } from '../web/sets.ts';

const stored = (all: Sets, set: GameSet, storage: string): number[] => all.data[set.data.find((i) => all.data[i][0] === storage)!][1];

// Where the set's memory map has what, by the numbers of toaplan2.ugm: the first byte address of a kind of page, and the address at which a read or a write
// reaches a part; 0: nowhere.
function mapOf(all: Sets, name: string) {
  const set = setOf(all, name);
  const pages = stored(all, set, 'pages'), parts = stored(all, set, 'parts'), board = stored(all, set, 'board');
  const at = (kind: number): number => Math.max(0, pages.indexOf(kind)) << 14;
  const part = (number: number, written: 0 | 1): number => {
    const k = parts.findIndex((p, i) => p === number && (i & 1) === written);
    return k < 0 ? 0 : at(16 + (k >> 8)) + (k & 0xfe);
  };
  const turned = at(8) !== 0, video = at(7) || at(8), small = at(3);
  const ram = at(2) || small;
  return {
    set, part, turned, small: small !== 0, ram, own: small || ram + 0x8000, palette: at(4), text: at(5), font: at(6), shared: at(9), soundRom: at(10), level: board[1], soundLevel: board[2], flags: board[0],
    place: video + (turned ? 12 : 0), data: video + (turned ? 8 : 4), select: video + (turned ? 4 : 8), register: video + (turned ? 0 : 12),
    inputs: [1, 2, 3, 4, 5, 6, 7, 8].map((k) => part(k, 0)).filter((a) => a !== 0), megahertz: set.root === 'toaplan2_opl' ? 10 : 16,
  };
}
type Map68 = ReturnType<typeof mapOf>;

// The program, which in the interrupt first ends it and then waits until the picture is drawn, 10 lines later.
type More = { before?: (a: Asm68k) => void; enter?: (a: Asm68k) => void; code: (a: Asm68k) => void; data: (a: Asm68k) => void };
const program = (m: Map68, first: Words[], blanks: Write[][], reads: number[] = [], more: More = { code: () => {}, data: () => {} }): Uint8Array =>
  blanksProgram({ ram: m.own, stack: m.own + 0xff0, level: m.level }, first, blanks, reads, {
    ...more,
    enter: (a) => {
      a.move('w', imm(15), abs(m.select)).move('w', imm(0), abs(m.register));
      a.move('w', imm(Math.ceil((680 * m.megahertz) / 10)), d(0)).label('drawn').db('f', 0, 'drawn');
      more.enter?.(a);
    },
  });

const z80 = (source: string, bytes = 0x8000): Uint8Array => assembleZ80(new Map([['p.asm', source]]), 'p.asm').memory.slice(0, bytes);
const SILENT = z80('        org 0\n        di\nhere    jr here\n');

// Parts of 8 x 8 pixels, in the ROM's two halves: transparent, with few colours, or any.
function parts(r: (below: number) => number, bytes: number): Uint8Array {
  const out = new Uint8Array(bytes), half = bytes / 2;
  for (let i = 0; i < half; i += 16) {
    const how = r(8);
    if (how < 3) continue;
    for (let k = 0; k < 16; k++) { out[i + k] = r(256); out[half + i + k] = how < 5 ? out[i + k] & r(256) : r(256); }
  }
  return out;
}

// The picture: tiles, sprites, text and colours at random, and in each frame random registers, some new tiles, sprites, colours, characters and numbers of
// parts. The colours come last, so that no picture shows how far the program is.
function pictureRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const m = mapOf(all, name);
  const any = (count: number): number[] => Array.from({ length: count }, () => r(65536));
  const copied = m.part(10, 1), fontCopied = m.part(9, 1);
  const count = extent(m.set, 'gfx') / 32;
  const tile = (): number[] => [r(65536), r(65536)];
  const sprite = (): number[] => {
    const most = r(12) === 0 ? 16 : r(3) === 0 ? 6 : 2;
    const first = r(count);
    const from = r(4) === 0;
    const place = (shown: number): number => ((r(6) === 0 ? r(512) : from ? (r(33) - 16) & 511 : (r(shown + 60) - 30 - (shown === 320 ? 0x1cc : 0x1ef)) & 511) << 7) | (r(8) << 4) | r(most);
    return [(r(5) === 0 ? 0 : 0x8000) | (from ? 0x4000 : 0) | (r(4) << 12) | (r(16) << 8) | (r(64) << 2) | ((first >> 16) & 3), first & 0xffff, place(320), place(240)];
  };
  const line = (): number => (r(8) === 0 ? r(65536) & 0x7fff : r(256));
  const text = { characters: Array.from({ length: 4096 }, () => (r(3) === 0 ? r(65536) : r(16) << 10)), lines: Array.from({ length: 256 }, line), moves: any(256) };
  text.lines[0] |= 0x8000;
  const font = Array.from({ length: 16384 }, (_, i) => (i < 16 ? 0 : r(3) === 0 ? 0 : r(65536))); // character 0 is empty
  const video = [...Array.from({ length: 3072 }, tile).flat(), ...Array.from({ length: 256 }, sprite).flat()];
  // MAME starts with colours of its own.
  const first: Words[] = [copied ? { at: copied, words: [0] } : { at: m.palette, words: new Array(2048).fill(0) }, { at: m.place, words: [0] }, { at: m.data, words: video, stays: true }];
  if (copied) {
    first.push({ at: m.ram, words: font }, { at: fontCopied, words: [0] }, { at: m.ram, words: text.characters }, { at: m.ram + 0x3000, words: [...text.lines, ...text.moves] }, { at: m.ram + 0x2000, words: any(2048) });
  } else {
    if (m.text) first.push({ at: m.text, words: text.characters }, { at: m.text + 0x2000, words: text.lines }, { at: m.text + 0x3000, words: text.moves });
    if (m.font) first.push({ at: m.font, words: Array.from({ length: 32768 }, (_, i) => (r(256) << 8) | ((font[i >> 1] >> (i & 1 ? 0 : 8)) & 255)) });
    first.push({ at: m.palette, words: any(2048) });
  }
  const at = copied ? { text: m.ram, lines: m.ram + 0x3000, moves: m.ram + 0x3200, palette: m.ram + 0x2000 } : { text: m.text, lines: m.text + 0x2000, moves: m.text + 0x3000, palette: m.palette };
  const quiet = 8;
  const blanks = Array.from({ length: frames }, (_, k): Write[] => {
    if (k < quiet) return [[m.own + 0x20, 0]];
    const put = (place: number, words: number[]): Write[] => [[m.place, place], ...words.map((w): Write => [m.data, w])];
    const banks = Array.from({ length: 8 }, (_, n) => m.part(1 + n, 1)).filter((a) => a !== 0);
    return [
      ...Array.from({ length: 8 }, (_, n): Write[] => [[m.select, n | (r(4) === 0 ? 0x80 : 0)], [m.register, r(65536)]]).flat(),
      ...Array.from({ length: 6 }, () => put(2 * r(3072), tile())).flat(), ...Array.from({ length: 6 }, () => put(0x1800 + 4 * r(256) + 1024 * r(2), sprite())).flat(),
      ...(k === quiet ? banks.map((a, n): Write => [a, n]) : banks.length && r(3) === 0 ? [[banks[r(8)], r(16)] as Write] : []),
      ...(at.text ? [
        ...Array.from({ length: 6 }, (): Write => [at.text + 2 * r(2048), r(65536)]), ...Array.from({ length: 6 }, (): Write => [at.lines + 2 * (1 + r(239)), line()]),
        ...Array.from({ length: 6 }, (): Write => [at.moves + 2 * r(256), r(65536)]), [at.lines, (r(3) === 0 ? 0 : 0x8000) | r(256)] as Write,
      ] : []),
      ...(m.font ? Array.from({ length: 6 }, (): Write => [m.font + 2 * (64 + r(32704)), r(65536)]) : []),
      ...Array.from({ length: 4 }, (): Write => [at.palette + 2 * r(2048), r(65536)]), ...(copied ? [[copied, 0] as Write] : []),
    ];
  });
  const roms: Record<string, Uint8Array> = { gfx: parts(r, extent(m.set, 'gfx')) };
  if (extent(m.set, 'text')) roms.text = Uint8Array.from({ length: 32768 }, (_, i) => (font[i >> 1] >> (i & 1 ? 0 : 8)) & 255);
  if (extent(m.set, 'audiocpu')) roms.audiocpu = SILENT;
  return { name: `pictures, ${name}`, set: name, storages: { maincpu: program(m, first, blanks), ...roms }, frames, held: [] };
}

// Writes to a sound chip: each row an address or a port, a value and how long to wait before the next, in samples of the chip, of which `rate` are made in a
// second. Every write falls about halfway between two samples, where a few cycles more or less make no difference; the first comes after 26 ms, by when MAME plays.
type Row = [at: number, value: number, samples: number];
const START = 0.026;

// By the 68000, which reads the word at `status` all the while, and keeps, for each row, every bit that was 1 in one of them.
function sounding(m: Map68, rows: Row[], rate: number, status: number): Uint8Array {
  const sample = (m.megahertz * 1e6) / rate;
  const table: number[] = [];
  let t = 240; // cycles from power-on, about
  for (const [at, value, samples] of [[m.own, 0, START * rate] as Row, ...rows]) {
    const to = (Math.round(t / sample + samples) + 0.5) * sample;
    const n = Math.max(0, Math.round((to - t - 80) / 22));
    table.push(at >>> 16, at & 0xffff, value, n);
    t += 80 + 22 * n;
  }
  return program(m, [], [], [], {
    code: (a) => {
      a.lea(abs('rows'), 0).lea(abs(m.own + 0x1000), 2).lea(abs(status), 3).moveq(0, 3).move('w', imm(rows.length), d(4));
      a.label('row').move('l', post(0), an(1)).move('w', post(0), ind(1)).move('w', post(0), d(0));
      a.label('listen').move('w', ind(3), d(2)).or('w', d(2), 3).db('f', 0, 'listen');
      a.move('w', d(3), post(2)).moveq(0, 3).db('f', 4, 'row');
      a.label('ever').move('w', ind(3), d(2)).b('ra', 'ever');
    },
    data: (a) => { a.label('rows').dcw(...table); },
  });
}

// By the Z80, by its ports or by the bytes from E000 on; it reads the port `listens` all the while.
const ROWS = 0x1900;
function z80Sounding(rows: Row[], hertz: number, rate: number, ports: boolean, aim = 0.5, listens?: number): Uint8Array {
  const out = z80(`
        org 0
        di
        ld hl, 0x200
        ld d, 0xe0
next    ld ${ports ? 'c' : 'e'}, (hl)
        inc hl
        ld a, (hl)
        inc hl
        ${ports ? 'out (c), a' : 'ld (de), a'}
        ld a, (hl)
        inc hl
short   dec a
        jr nz, short
        ld c, (hl)
        inc hl
        ld b, (hl)
        inc hl
wait    dec bc
        ${listens === undefined ? 'nop' : `in a, (${listens})`}
        ld a, b
        or c
        jr nz, wait
        jr next
`);
  const each = hertz / rate, row = ports ? 79 : 74, step = listens === undefined ? 30 : 37; // a row takes so many cycles, and 16 and `step` more for each step of its two waits
  let t = 40, at = 0x200;
  for (const [port, value, samples] of [[0x20, 0, START * rate] as Row, ...rows]) {
    let to = Math.round(t / each + samples) + aim;
    while (samples > 0 && to * each - t - row < 16 + step) to++;
    const left = to * each - t - row;
    const waits = Array.from({ length: 40 }, (_, k) => [k + 1, Math.max(1, Math.round((left - 16 * (k + 1)) / step))]);
    const [short, long] = waits.reduce((a, b) => (Math.abs(left - 16 * b[0] - step * b[1]) < Math.abs(left - 16 * a[0] - step * a[1]) ? b : a));
    t += row + 16 * short + step * long;
    if (at + 5 <= out.length) out.set([port, value, short, long & 0xff, long >> 8], at);
    at += 5;
  }
  return out;
}

// The clock of the set's YM2151, and of its MSM6295, and their gains in MAME.
const said = (set: GameSet, name: string, otherwise: number): number => Number(new RegExp(`\\b${name} = (\\d+)`).exec(set.root)?.[1] ?? otherwise);
const fmClock = (set: GameSet): number => said(set, 'FM', set.root === 'raizing_two' ? 4000000 : 3375000);
const speechClock = (set: GameSet): number => said(set, 'SPEECH', { toaplan2: 4000000, raizing: 1000000, raizing_two: 3200000 }[/^\w+/.exec(set.root)![0]]!);
const gains = (set: GameSet): { fm: number; speech: number } =>
  ({ snowbro2: { fm: 0.5, speech: 0.5 }, truxton2: { fm: 1, speech: 1 }, bgaregga: { fm: 0.35, speech: 0.7 }, batrider: { fm: 0.25, speech: 0.5 } })[set.name] ?? { fm: 0.68, speech: 1 };
const Z80S: Record<string, number> = { toaplan2_opl: 3375000, raizing: 4000000, raizing_two: 16000000 / 3, raizing_ymz: 16000000 / 3 };
const z80Clock = (set: GameSet): number => Z80S[/^\w+/.exec(set.root)![0]] ?? 0;

// Programs that make the rows' sound, on the processor that the board has for it.
function player(m: Map68, rows: Row[], rate: number, at: { by68000: [number, number]; memory: number; port: number }, listens?: number): Record<string, Uint8Array> {
  const hertz = z80Clock(m.set);
  if (hertz === 0) return { maincpu: sounding(m, rows.map(([k, v, w]) => [at.by68000[k], v, w]), rate, at.by68000[1]) };
  const ports = m.set.root.startsWith('raizing_');
  return { maincpu: program(m, [], []), audiocpu: z80Sounding(rows.map(([k, v, w]) => [(ports ? at.port : at.memory) + k, v, w]), hertz, rate, ports, 0.5, listens) };
}

// The FM chip: its voices keyed at random with random tones.
function fmRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const m = mapOf(all, name);
  const opl = m.set.root === 'toaplan2_opl';
  const rows: Row[] = [];
  const write = (at: number, value: number, wait = 1): void => { rows.push([0, at, 1], [1, value, wait]); };
  const most = Math.min(ROWS - 40, 60 * frames);
  if (opl) {
    write(0x01, 0x20); // lets it have its four waveforms
    for (const o of [0, 1, 2, 3, 4, 5, 8, 9, 10, 11, 12, 13, 16, 17, 18, 19, 20, 21]) { write(0x20 + o, r(256)); write(0x40 + o, r(4) * 64 + r(32)); write(0x60 + o, r(256)); write(0x80 + o, r(256)); write(0xe0 + o, r(4)); }
    for (let c = 0; c < 9; c++) { write(0xa0 + c, r(256)); write(0xc0 + c, r(16)); }
    while (rows.length < most) write(0xb0 + r(9), r(64), 1 + r(60));
  } else {
    for (let c = 0; c < 8; c++) {
      write(0x20 + c, 0xc0 | r(64)); write(0x28 + c, 0x30 + r(48)); write(0x30 + c, r(64) * 4); write(0x38 + c, r(8) * 16 + r(4));
      for (let o = c; o < 32; o += 8) { write(0x40 + o, r(128)); write(0x60 + o, r(48)); write(0x80 + o, 0x10 + r(16) + r(4) * 64); write(0xa0 + o, r(32)); write(0xc0 + o, r(256)); write(0xe0 + o, r(256)); }
    }
    while (rows.length < most) { write(0x08, r(8) | (r(16) << 3), 1 + r(60)); if (r(3) === 0) write(0x28 + r(8), 0x30 + r(48), 1 + r(20)); }
  }
  const rate = opl ? 46875 : fmClock(m.set) / 64;
  const every = Number.isInteger(rate) ? 1 : 8;
  return {
    name: `the ${opl ? 'YM3812' : 'YM2151'}, ${name}`, set: name, frames, held: [],
    storages: player(m, rows, rate, { by68000: [m.part(64, 1), m.part(65, 1)], memory: 0, port: 0x80 }),
    sound: { of: opl ? 'opl' : 'fm', rate: rate * every, samples: Math.floor(rate * frames * 0.0167), ...(every > 1 ? { every, at: 4 } : {}) },
  };
}

// Phrases for an MSM6295: the table of a part of its ROM that it reaches, which is random otherwise.
function phrases(r: (below: number) => number, at: Uint8Array, from: number): void {
  for (let n = 0; n < 128; n++) {
    const first = 1024 + r(250000), last = first + (r(8) === 0 ? 0 : 20 + r(1200));
    at.set([first >> 16, (first >> 8) & 0xff, first & 0xff, last >> 16, (last >> 8) & 0xff, last & 0xff], from + 8 * n);
  }
}

// An MSM6295: phrases at random places, lengths and volumes on its four voices, silenced now and then, with other parts of the ROM.
function speechRun(all: Sets, name: string, chip: 1 | 2, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const m = mapOf(all, name);
  const clock = speechClock(m.set), cycles = m.set.root.startsWith('toaplan2') || chip === 2 ? 165 : 132;
  const rate = Math.floor(clock / cycles);
  const rom = Uint8Array.from({ length: extent(m.set, `oki${chip}`) }, () => r(256));
  for (let part = 0; part < rom.length; part += 0x10000) phrases(r, rom, part);
  const garegga = m.set.root.includes('TABLES'), two = m.set.root === 'raizing_two';
  const rows: Row[] = [];
  const half = m.part(67, 1);
  while (rows.length < Math.min(ROWS, frames * 40)) {
    if (r(6) === 0 && (garegga || two || half)) rows.push([0, 0, -0.5], [1 + r(3), r(256), 1]); // MAME makes the samples before a new part of the ROM only when something is written to the chip
    if (r(6) === 0) rows.push([0, r(16) << 3, 1 + r(20)]);
    else rows.push([0, 0x80 | r(128), 1], [0, (r(16) << 4) | r(10), 1 + r(20)]);
  }
  const own = (rate + clock / cycles) / 2;
  const storages: Record<string, Uint8Array> = z80Clock(m.set) === 0 ? { maincpu: sounding(m, rows.map(([k, v, w]) => [k === 0 ? m.part(66, 1) : half, v, w]), own, m.part(66, 0)) }
    : { maincpu: program(m, [], []), audiocpu: z80Sounding(rows.map(([k, v, w]) => [k === 0 ? (two ? (chip === 1 ? 0x82 : 0x84) : 4) : k - 1 + (two ? (chip === 1 ? 0xc0 : 0xc4) : 6), v, w]), z80Clock(m.set), own, two, two ? 0.2 : 0.3) };
  return {
    name: `${two ? `MSM6295 ${chip}` : 'the MSM6295'}, ${name}`, set: name, frames, held: [], storages: { ...storages, [`oki${chip}`]: rom },
    sound: { of: two ? `speech${chip}` : 'speech', rate, samples: Math.floor(rate * frames * 0.0167) },
  };
}

// The YMZ280B: phrases at random places, speeds, levels and sides, stored in each of the three ways, with loops and without, and silenced now and then.
// MAME makes the samples of a phrase that ends otherwise when it makes many at once, so the Z80 reads the chip's status before each.
function ymzRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const m = mapOf(all, name);
  const bytes = extent(m.set, 'ymz');
  const rows: Row[] = [];
  const write = (register: number, value: number, samples = 2): void => { rows.push([0, register, 2], [1, value, samples]); };
  write(0xfe, 0xff); write(0xff, 0x90);
  while (rows.length < Math.min(ROWS - 40, 60 * frames)) {
    const v = r(8), how = 1 + r(3), long = 4 + r(2000) * how, start = r(bytes - 3 * long), loop = start + r(long), end = loop + 1 + r(long);
    write(4 * v + 1, how << 5);
    write(4 * v, r(256)); write(4 * v + 2, r(256)); write(4 * v + 3, r(16));
    [start, loop, end, end + r(long)].forEach((at, k) => { for (const [high, shift] of [[0x20, 16], [0x40, 8], [0x60, 0]]) write(high + 4 * v + k, (at >> shift) & 255); });
    write(4 * v + 1, 0x80 | (how << 5) | (r(3) === 0 ? 0x10 : 0) | r(2), 2 + r(200));
    if (r(2) === 0) write(4 * r(8) + [0, 2, 3][r(3)], r(256), 2 + r(100));
    if (r(5) === 0) write(4 * r(8) + 1, 0, 2 + r(50));
  }
  const rate = 88200;
  return {
    name: `the YMZ280B, ${name}`, set: name, frames, held: [], storages: { ...player(m, rows, rate, { by68000: [0, 0], memory: 0, port: 0x80 }, 0x81), ymz: Uint8Array.from({ length: bytes }, () => r(256)) },
    sound: { of: 'ymz', rate, samples: Math.floor(rate * frames * 0.0167) },
  };
}

const COIN = 1 << CONTROLS.indexOf('coin');

// Everything that the 68000 can read besides pictures: random words and bytes, into and out of each kind of memory that the set's memory map has, the GP9001's,
// its ROM and the Z80's, the inputs while random ones are held, the place of the beam, the EEPROM, and what the Z80 answers, which logs what it is told.
function busRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const m = mapOf(all, name);
  const rows: number[] = [];
  const op = (kind: number, at: number, value = 0): void => { rows.push(kind, at >>> 16, at & 0xffff, value); };
  const put = (at: number, value: number): void => op(1, at, value), get = (at: number): void => op(2, at), putByte = (at: number, value: number): void => op(4, at, value);
  const wait = (microseconds: number): void => op(8, 0, Math.ceil((microseconds * m.megahertz) / 10)), getByte = (at: number): void => op(16, at);

  const memories: [at: number, bytes: number][] = [
    [m.ram, m.small ? 0 : 0x8000], [m.palette, (m.flags & 4) !== 0 ? 0x1800 : 0x1000], [m.text, 0x4000], [m.font, 0x10000], [m.shared, z80Clock(m.set) === 3375000 ? 0x1000 : 0x4000],
  ];
  for (const [at, bytes] of memories.filter(([start, count]) => start && count)) {
    for (let k = 0; k < 12; k++) {
      const here = at + (r(bytes) & ~1), odd = at === m.shared ? 1 : r(2);
      put(here, r(65536)); get(here); putByte(here + odd, r(256)); get(here); getByte(here + r(2));
    }
  }
  for (const [at, bytes] of [[0, extent(m.set, 'maincpu')], ...(m.soundRom ? [[m.soundRom, extent(m.set, 'audiocpu') * 2]] : [])]) for (let k = 0; k < 6; k++) { get(at + (r(bytes) & ~1)); getByte(at + r(bytes)); }
  // The GP9001's memory: words and halves of them, each of which moves the place on, and its places by halves too.
  for (let k = 0; k < 24; k++) {
    const place = k < 4 ? [0x1bfe, 0x17fe, 0x1fff, 0xfffe][k] : r(8192);
    put(m.place, place); for (let j = 0; j < 3; j++) put(m.data, r(65536));
    putByte(m.data + r(2), r(256));
    put(m.place, r(65536)); putByte(m.place, place >> 8); putByte(m.place + 1, place & 255);
    for (let j = 0; j < 5; j++) get(m.data);
    getByte(m.data + r(2)); get(m.data); get(m.place); get(m.select);
  }

  // The EEPROM: what it holds at first, bytes erased and written while it may be and while it may not, all of them, and what it says while it is busy.
  const eeprom = m.part(76, 1), out = m.part(76, 0);
  if (eeprom) {
    const pins = (cs: number, clk: number, di: number): void => put(eeprom, cs | (di << 2) | (clk << 3));
    const send = (value: number, bits: number): void => { for (let k = bits - 1; k >= 0; k--) { const b = (value >> k) & 1; pins(1, 0, b); pins(1, 1, b); } };
    const start = (what: number, at: number): void => { pins(0, 0, 0); pins(1, 0, 0); get(out); send(0x800 | (what << 9) | at, 12); };
    const read = (at: number): void => { start(2, at); get(out); for (let k = 0; k < 8; k++) { pins(1, 0, 0); pins(1, 1, 0); get(out); } };
    const done = (microseconds: number): void => { pins(0, 0, 0); pins(1, 0, 0); get(out); wait(microseconds * 0.8); get(out); wait(microseconds * 0.4); get(out); };
    const write = (at: number, byte: number): void => { start(1, at); send(byte, 8); done(1750); };
    read(r(512)); write(5, r(256)); read(5);
    start(0, 0x180);
    for (const at of [5, 9, 511]) { write(at, r(256)); read(at); }
    start(3, 9); done(1000); read(9);
    start(0, 0x080); send(r(256), 8); done(8000); read(5); read(9); read(r(512));
    start(0, 0x100); done(8000); read(511);
    write(1, r(256)); start(0, 0); write(1, r(256)); read(1);
    put(eeprom, 0x10); get(out); put(eeprom, 0); get(out);
  }

  // What the Z80 is told, half by half, and what it says in answer; and that the 68000 may have its bus.
  const [tell, tell2, answer, answer2, over, leave, left] = [m.part(70, 1), m.part(71, 1), m.part(72, 0), m.part(73, 0), m.part(74, 1), m.part(75, 1), m.part(75, 0)];
  if (leave) { get(left); put(leave, 1); get(left); put(leave, 0xfe); get(left); }
  const blanks = Array.from({ length: frames - 4 }, (): Write[] => [
    [(m.text ? m.text + 0x3300 : m.ram + (m.small ? 0x40 : 0x100)) + 2 * r(16), r(65536)], ...(tell ? [[tell, r(65536)] as Write] : []), ...(tell2 && r(2) === 0 ? [[tell2, r(65536)] as Write] : []),
    ...(m.shared ? [[m.shared + 0x20 + 2 * r(16), r(65536)] as Write] : []),
  ]);
  const reads = [...m.inputs, ...(m.shared ? Array.from({ length: 16 }, (_, k) => m.shared + 2 * k) : []), m.register];
  const maincpu = Uint8Array.from({ length: extent(m.set, 'maincpu') }, () => r(256));
  const beam = m.part(32, 0);
  maincpu.set(blanksProgram({ ram: m.own, stack: m.own + 0xff0, level: m.level, ...(over ? { counted: m.soundLevel, falls: { [m.soundLevel]: over } } : {}) }, [], blanks, reads, {
    code: (a) => {
      a.lea(abs('rows'), 0).lea(abs(m.own + 0x1000), 2);
      a.label('op').move('w', post(0), d(0)).b('eq', 'over').move('l', post(0), an(1)).move('w', post(0), d(1));
      a.btst(0, d(0)).b('eq', 'op2').move('w', d(1), ind(1)).b('ra', 'op');
      a.label('op2').btst(1, d(0)).b('eq', 'op4').move('w', ind(1), post(2)).b('ra', 'op');
      a.label('op4').btst(2, d(0)).b('eq', 'op8').move('b', d(1), ind(1)).b('ra', 'op');
      a.label('op8').btst(3, d(0)).b('eq', 'op16').label('while').db('f', 1, 'while').b('ra', 'op');
      a.label('op16').moveq(0, 2).move('b', ind(1), d(2)).move('w', d(2), post(2)).b('ra', 'op');
      a.label('over').move('l', an(2), abs(m.own + 4));
    },
    enter: (a) => {
      a.move('w', imm(15), abs(m.select)).move('w', imm(0), abs(m.register));
      // From here on the place of the beam, every few lines, once round the frame's end; and the bit of the GP9001 that says so.
      if (beam) {
        a.move('l', abs(m.own + 4), an(2)).move('w', imm(5), d(1));
        a.label('again').move('w', abs(beam), post(2)).move('w', abs(m.register), post(2)).move('w', imm(330), d(0)).label('lines').db('f', 0, 'lines').db('f', 1, 'again');
        a.move('l', an(2), abs(m.own + 4));
      }
      // What the Z80 said to what it was told a frame ago.
      if (answer) a.move('l', abs(m.own + 4), an(2)).move('w', abs(answer), post(2)).move('w', abs(answer2), post(2)).move('l', an(2), abs(m.own + 4));
    },
    data: (a) => { a.label('rows').dcw(...rows, 0); },
  }));
  const storages: Record<string, Uint8Array> = { maincpu };
  if (extent(m.set, 'audiocpu')) {
    storages.audiocpu = Uint8Array.from({ length: extent(m.set, 'audiocpu') }, () => r(256));
    storages.audiocpu.set(z80(soundProgram(m.set)).slice(0, 0x200));
  }
  return { name: `the bus, ${name}`, set: name, frames, held: Array.from({ length: frames }, (_, k) => [0, 1].map(() => (k < 8 ? 0 : (r(65536) & ~COIN) | (k < 14 ? COIN : 0)))), storages };
}

// What the Z80 does in a run of the bus: it copies bytes of its ROM's banks and its chips' states into its RAM, and logs there and answers what it is told.
function soundProgram(set: GameSet): string {
  if (set.root === 'toaplan2_opl' || !set.root.startsWith('raizing_')) {
    const at = set.root === 'toaplan2_opl' ? 0x8000 : 0xc000, garegga = set.root.includes('TABLES');
    return `
        org 0
        di
        ld sp, ${at + 0x7f0}
        im 1
        jr start
        ds 0x38 - $
        push af
        push hl
        ld a, (0xe01d)
        ld c, a
        ld a, (0xe01c)
        ld (0xe00c), a
        ld hl, ${at + 1}
        add a, (hl)
        add a, c
        ld (hl), a
        ld a, (0xe01d)
        inc hl
        add a, (hl)
        ld (hl), a
        pop hl
        pop af
        ei
        ret
start   ld a, (0x7ffe)
        ld (${at + 3}), a
${garegga ? [0, 3, 9, 7].map((b, k) => `        ld a, ${b}\n        ld (0xe00a), a\n        ld a, (0x8123)\n        ld (${at + 4 + k}), a\n`).join('') : ''}${at === 0xc000 ? `        ld a, (0x9123)\n        ld (${at + 8}), a\n` : ''}        ld a, (0xe000)
        ld (${at + 9}), a
        ld a, (0xe001)
        ld (${at + 10}), a
        ld a, (0xe004)
        ld (${at + 11}), a
${garegga ? '        ei\n' : ''}loop    ld hl, ${at + 0x10}
        ld b, 16
        xor a
sum     add a, (hl)
        inc hl
        djnz sum
        ld (${at}), a
        jr loop
`;
  }
  const two = set.root === 'raizing_two';
  return `
        org 0
        di
        ld sp, 0xd000
        im 1
        ld hl, 0xc000
        jr start
        ds 0x38 - $
        push af
        ld a, (0xc102)
        inc a
        ld (0xc102), a
        pop af
        ei
        ret
        ds 0x66 - $
        push af
        in a, (0x48)
        ld (hl), a
        inc l
        out (0x40), a
        in a, (0x4a)
        ld (hl), a
        inc l
        out (0x42), a
        out (0x46), a
        rrca
        jr c, once
        out (0x44), a
once    pop af
        retn
start   ld de, 0xc110
${two ? Array.from({ length: 16 }, (_, b) => `        ld a, ${b}\n        out (0x88), a\n        ld a, (0x8123)\n        ld (de), a\n        inc de\n`).join('') : '        ld a, (0xb123)\n        ld (de), a\n        inc de\n'}        in a, (0x81)
        ld (de), a
        inc de
${two ? '        in a, (0x82)\n        ld (de), a\n        inc de\n        in a, (0x84)\n        ld (de), a\n' : ''}        ei
here    jr here
`;
}

const PARENTS = ['truxton2', 'pipibibs', 'snowbro2', 'sstriker', 'kingdmgp', 'bgaregga', 'batrider', 'bbakraid'];
const FILES = ['toaplan2/toaplan2', 'gp9001/gp9001', 'm68000/m68000', 'z80/z80', 'ym2151/ym2151', 'ym3812/ym3812', 'okim6295/okim6295', 'ymz280b/ymz280b', 'eeprom93c46/eeprom93c46', 'cabinet/cabinet'];

// What MAME writes for a signal of which 1 is full.
const sample = (v: number): number => Math.trunc(Math.min(1, Math.max(-1, Math.fround(v))) * 32767);

export const TOAPLAN2: BoardCheck = {
  id: 'toaplan2-mame',
  machine: 'toaplan2',
  files: FILES.map((f) => `machines/${f}.ugm`),
  ports: [{ tag: 'IN1', or: ['IN'], bits: 16 }, { tag: 'IN2', or: ['SYS-DSW'], bits: 16 }, { tag: 'SYS', or: ['DSW'], bits: 16 }, ...['DSWA', 'DSWB', 'JMPR', 'IN3', 'IN4'].map((tag) => ({ tag, bits: 16 }))],
  frameTicks: (root) => 16768 * (root === 'toaplan2_opl' ? 10 : 16),
  memory: (set, all) => {
    const m = mapOf(all, set.name);
    const log = { storage: 'board.ram', at: (m.own & 0xffff) + 0x1000, bytes: 2 as const, cpu: ':maincpu', from: m.own + 0x1000, to: m.own + (m.small ? 0x2fff : 0x7fff) };
    return m.set.root.startsWith('raizing_') ? [log, { storage: 'sound.ram', bytes: 1, cpu: ':audiocpu', from: 0xc000, to: 0xc1ff }] : [log];
  },
  sound: (rate, _right, set, of) => (of === 'fm' ? { first: rate === 62500 ? 2 : 0, strobe: 'fm.strobe', signals: ['fm.fm.left', 'fm.fm.right'], mix: ([l, x]) => sample(((l + x) / 32768) * gains(set).fm) }
    : of === 'opl' ? { first: 1, strobe: 'strobe', signals: ['fm.level'], mix: ([v]) => sample(v / 32768) }
    : of === 'ymz' ? { first: 0, strobe: 'strobe', signals: ['ymz.left', 'ymz.right'], mix: ([l, x]) => sample((l + x) / 2 ** 23) }
    : { first: 0, strobe: `${of}.strobe`, signals: [`${of}.oki.level`], mix: ([v]) => sample((v / 2048) * gains(set).speech) }),
  runs: (all) => [
    ...PARENTS.map((name, k) => pictureRun(all, name, 1 + k, 30)),
    ...PARENTS.map((name, k) => busRun(all, name, 20 + k, 24)),
    ...['truxton2', 'pipibibs', 'snowbro2', 'sstriker', 'bgaregga', 'batrider'].map((name, k) => fmRun(all, name, 40 + k, 40)),
    speechRun(all, 'truxton2', 1, 50, 40), speechRun(all, 'snowbro2', 1, 51, 40), speechRun(all, 'sstriker', 1, 52, 40), speechRun(all, 'bgaregga', 1, 53, 40), speechRun(all, 'batrider', 1, 54, 24),
    speechRun(all, 'batrider', 2, 55, 24), ymzRun(all, 'bbakraid', 57, 40),
  ],
  seen: [
    { pictures: 'a5683f6074a8dce8ad96b3263c19d85deeed44afad9be1af124753e92e559c38', memory: '18619b678a5c207a971a0aa931604f48162e307c57ecdec450d5f095fe9f32c7' },
    { pictures: '743bfb4c1c8bd0e52bc6ec0278a50637f2bbebffa211ab37ff85f4b0ad39f1ef', memory: '9f1dcbc35c350d6027f98be0f5c8b43b42ca52b7604459c0c42be3aa88913d47' },
    { pictures: '7ffacc6a8f7244ea65d34e87cde706ab83ebe7e186495c7dde40aefd0d686d5a', memory: '18619b678a5c207a971a0aa931604f48162e307c57ecdec450d5f095fe9f32c7' },
    { pictures: '6b8c298f97b36973b0510b7ae4fbf0bb33ee2bafe03f5ddab279b1505357c1cc', memory: '18619b678a5c207a971a0aa931604f48162e307c57ecdec450d5f095fe9f32c7' },
    { pictures: 'f94af590f6c8dd394737984ba1174212aed627f50a290e3f6183f2a0f760227e', memory: '18619b678a5c207a971a0aa931604f48162e307c57ecdec450d5f095fe9f32c7' },
    { pictures: '06ef7109aa8f1a67cb8153b27d7c3b4ad7338a48c39f87b7c3c9adfd5c75d68c', memory: '18619b678a5c207a971a0aa931604f48162e307c57ecdec450d5f095fe9f32c7' },
    { pictures: '12f94b3070ac248921173a16761ac44f69d4a384117abf5844b02301d1ba1f6d', memory: '0fd40a533e9e90acd9423a66d45cde9bbc99c2c09d2d085f07cba5ff20628b79' },
    { pictures: '75de29f9f1494ff75639267363e78fc74a89fe735455247087d885bc13fc7659', memory: '0fd40a533e9e90acd9423a66d45cde9bbc99c2c09d2d085f07cba5ff20628b79' },
    { pictures: '41c76c437440973716c485e1d9d969c2cca93ba85fe3146a6d4a775b8b336782', memory: '0224ab7141783042d1869b7d92a3dcaeb9f4fba5f2e020adcf9e0820b6e4cf64' },
    { pictures: '41c76c437440973716c485e1d9d969c2cca93ba85fe3146a6d4a775b8b336782', memory: 'f5ab942a4c3ba5037d2ab8e734ceedfc87ba08f4995945d7553d6c56108e0609' },
    { pictures: '41c76c437440973716c485e1d9d969c2cca93ba85fe3146a6d4a775b8b336782', memory: '6829bde7f26ae10926386990f91ea405a51ba8a4f2a088593c4b4a0263f787c5' },
    { pictures: '41c76c437440973716c485e1d9d969c2cca93ba85fe3146a6d4a775b8b336782', memory: '342c21da429fc0a343f6f161a54be6736c3f3e10fd688ad911516f64fc621c0b' },
    { pictures: '41c76c437440973716c485e1d9d969c2cca93ba85fe3146a6d4a775b8b336782', memory: '34d3b53d5d5ca4c3189d79bca8870e49d3a2780bd7d5a65eeb531aafe662047f' },
    { pictures: '41c76c437440973716c485e1d9d969c2cca93ba85fe3146a6d4a775b8b336782', memory: '2178d5183e0315b0f20d69bcd96156420b0568b5f0e5c33a5737b9b350c9f870' },
    { pictures: '41c76c437440973716c485e1d9d969c2cca93ba85fe3146a6d4a775b8b336782', memory: '75f57fa1bf57518ba10fa29b71b86fc2ccc6592f01c5fea7a120dc4263d1d53c' },
    { pictures: '41c76c437440973716c485e1d9d969c2cca93ba85fe3146a6d4a775b8b336782', memory: 'cb414a43ceda7948ec6c3d01307dbaa48a4e0510a79590024e63ce3cd1228c39' },
    { pictures: '86e0b44db6903280534062590dc72b612ce43ff7aff5d7d1a160913971b6d994', memory: 'ad7381c798557025eec4bcbd79d8453224b679dab365987a70a2efb32daecff7', sound: 'c1af8e1347c1fc5959c6322846a9ba9e6569d99110d1657a8cd656833fcb003d' },
    { pictures: '86e0b44db6903280534062590dc72b612ce43ff7aff5d7d1a160913971b6d994', memory: '9f1dcbc35c350d6027f98be0f5c8b43b42ca52b7604459c0c42be3aa88913d47', sound: '5eed67d7a0bd77ae990fc303b42e45c3abf86ad17982a39e0e96434ae65f89c5' },
    { pictures: '86e0b44db6903280534062590dc72b612ce43ff7aff5d7d1a160913971b6d994', memory: 'ad7381c798557025eec4bcbd79d8453224b679dab365987a70a2efb32daecff7', sound: '7b64da840899e3b69837b0a8273a70cc35ea1b663b39b436f344ef84b51dd774' },
    { pictures: '86e0b44db6903280534062590dc72b612ce43ff7aff5d7d1a160913971b6d994', memory: '18619b678a5c207a971a0aa931604f48162e307c57ecdec450d5f095fe9f32c7', sound: '708d5b0ad7e4410ca3eaa53a40732c2b906300cb87c8b7df1e94f89827cd602b' },
    { pictures: '86e0b44db6903280534062590dc72b612ce43ff7aff5d7d1a160913971b6d994', memory: '18619b678a5c207a971a0aa931604f48162e307c57ecdec450d5f095fe9f32c7', sound: 'ecf44929c83ab12ed5ebf916481749c5b47727d273dfac316c63d13afee92e13' },
    { pictures: '86e0b44db6903280534062590dc72b612ce43ff7aff5d7d1a160913971b6d994', memory: '0fd40a533e9e90acd9423a66d45cde9bbc99c2c09d2d085f07cba5ff20628b79', sound: '222b63459e8cb7c720d3785b0bc0c76823bad51f154d1bfb3e3f356d99cdea4e' },
    { pictures: '86e0b44db6903280534062590dc72b612ce43ff7aff5d7d1a160913971b6d994', memory: '8feb3e049cbcc378f1d5e43fc524bca1d1ba6067be5b6d8f725b3a10576b9cc2', sound: 'a009ec2eabe4def5f4040674a8cac13a8f704f0c04c35b9587c66925b9aa4fef' },
    { pictures: '86e0b44db6903280534062590dc72b612ce43ff7aff5d7d1a160913971b6d994', memory: '13f65a345ce98801ef17fc07ffd2c2c7e86f368bf9a09c539acd3b441ef30a6b', sound: '6173817025e498e34cb59b7dd2fdb8448aea08385719608546ddf9936268cc3f' },
    { pictures: '86e0b44db6903280534062590dc72b612ce43ff7aff5d7d1a160913971b6d994', memory: '18619b678a5c207a971a0aa931604f48162e307c57ecdec450d5f095fe9f32c7', sound: 'ac5d93df873c85c42e424fb68f368add82bfdf7715aa711ade97d8a9aabc010b' },
    { pictures: '86e0b44db6903280534062590dc72b612ce43ff7aff5d7d1a160913971b6d994', memory: '18619b678a5c207a971a0aa931604f48162e307c57ecdec450d5f095fe9f32c7', sound: '0e340cf6499f692fb9405346db82cf0dc4337e6c3c32a5321c7260b241057f2c' },
    { pictures: '41c76c437440973716c485e1d9d969c2cca93ba85fe3146a6d4a775b8b336782', memory: '0fd40a533e9e90acd9423a66d45cde9bbc99c2c09d2d085f07cba5ff20628b79', sound: '588031192a17d34beee10f74bb9faa3454d969f40e26d4865e53ca2d913123bb' },
    { pictures: '41c76c437440973716c485e1d9d969c2cca93ba85fe3146a6d4a775b8b336782', memory: '0fd40a533e9e90acd9423a66d45cde9bbc99c2c09d2d085f07cba5ff20628b79', sound: '5bc0d2c4e2e96cab61ef8ef0258544fc2257710880faf49aea93af676d6e9232' },
    { pictures: '86e0b44db6903280534062590dc72b612ce43ff7aff5d7d1a160913971b6d994', memory: '0fd40a533e9e90acd9423a66d45cde9bbc99c2c09d2d085f07cba5ff20628b79', sound: '9f801b9331182aa2e18ea691e7d7955557f6cb4f521df4469dafa28c730dfe7d' },
  ],
};

export const toaplan2Mame = checkOf(TOAPLAN2);
