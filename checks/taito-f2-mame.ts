// Taito's F2 boards (machines/taito-f2) against MAME's own driver for them, as checks/mame-board.ts compares a board:
// programs of UGM's own for the 68000 and the Z80, with tiles, tables and palettes that UGM makes. The programs find the
// board's chips where the set's own memory map has them. The YM2610 itself is checked by checks/ym2610-ymfm.ts; here are its
// parts as the board mixes them.

import { abs, type Asm68k, d, disp, imm, ind, post } from './asm68k.ts';
import { assembleZ80 } from './z80asm.ts';
import { checkOf, extent, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import { blanksProgram, random, type Words, type Write } from './m68k-blanks.ts';
import type { GameSet, Sets } from '../web/sets.ts';

const stored = (all: Sets, set: GameSet, storage: string): number[] => all.data[set.data.find((i) => all.data[i][0] === storage)!][1];

// Where the set's memory map has what: the first byte address of each kind of page, by the numbers of taito-f2.ugm; 0: nowhere.
function mapOf(all: Sets, name: string) {
  const set = setOf(all, name);
  const pages = stored(all, set, 'pages'), inputs = stored(all, set, 'inputs'), board = stored(all, set, 'board');
  const at = (kind: number): number => Math.max(0, pages.indexOf(kind)) << 14;
  return {
    set, board, ram: at(2), sprites: at(3), tiles: at(4), registers: at(5), palette: at(6), paletteChip: at(7), sound: at(8) || at(9), order: at(10) || at(11), banks: at(12), pairs: at(13), more: at(14),
    extra: at(15), turned: at(16), te7750: at(17),
    inputs: inputs.flatMap((what, i) => (what === 0 ? [] : [(pages.indexOf(32 + (i >> 3)) << 14) + 2 * (i & 7)])),
    coins: inputs.flatMap((what, i) => (what === 9 || what === 10 ? [(pages.indexOf(32 + (i >> 3)) << 14) + 2 * (i & 7)] : [])),
  };
}
type Map68 = ReturnType<typeof mapOf>;

const program = (m: Map68, first: Words[], blanks: Write[][], reads: number[] = [], more: { code: (a: Asm68k) => void; data: (a: Asm68k) => void } = { code: () => {}, data: () => {} }): Uint8Array =>
  blanksProgram({ ram: m.ram, stack: m.ram + 0xfff0, level: 5, counted: 6 }, [{ at: m.ram + 0x10, words: [0] }, ...first], blanks, reads, {
    before: (a) => { // all is black at first
      a.moveq(0, 1).moveq(0, 2).lea(abs(m.palette || m.paletteChip), 1).move('w', imm(4095), d(0)).label('black');
      if (m.palette) a.move('w', d(2), post(1)); else a.move('w', d(1), ind(1)).move('w', d(2), disp(2, 1)).addq('w', 2, d(1));
      a.db('f', 0, 'black');
    },
    ...more,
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

// The picture: tables of tiles, characters, sprites and colours at random, and in each vertical blank random registers and some
// new sprites.
function pictureRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const m = mapOf(all, name);
  const any = (count: number): number[] => Array.from({ length: count }, () => r(65536));

  // A sprite's words; `big` is how many more of a large one follow.
  let big = 0;
  const sprite = (): number[] => {
    if (r(60) === 0) return [r(65536), r(65536), r(65536), 0x8000 | r(4096), r(65536), (r(5) === 0 ? 0x1000 : 0) | (r(4) === 0 ? 0x2000 : 0) | r(2), r(65536), r(65536)];
    const goesOn = big > 0 ? --big > 0 : r(12) === 0 && (big = 1 + r(8)) > 0;
    const joined = big > 0 || goesOn ? [0x1000, 0x7000, 0xf000, 0xd000, 0x3000][r(5)] : r(10) === 0 ? r(16) << 12 : 0;
    const from = [0, 0, 0, 0, 0, 4, 4, 8, 0xc, r(3) === 0 ? 0xa : 5][r(10)];
    const place = (size: number): number => (from === 0xa || from === 5 ? r(64) - 32 : r(4) === 0 ? r(4096) : r(size)) & 0xfff;
    return [
      goesOn || r(2) === 0 ? r(0x2000) : 0, r(2) === 0 ? 0 : r(3) === 0 ? r(65536) : r(128) * 0x101, (from << 12) | place(420), place(260),
      r(256) | (r(4) << 8) | (r(4) === 0 ? 0x400 : 0) | (goesOn ? 0x800 : 0) | joined, r(65536), r(65536), r(65536),
    ];
  };
  const sprites = Array.from({ length: 2048 }, sprite).flat();
  sprites.splice(0, 8, 0, 0, 0, 0x8000, 0, 0, 0, 0); // the first shows those after it
  const moved = Array.from({ length: 512 }, () => (r(3) === 0 ? r(65536) : r(8)));
  const scn = [...any(0x3000), ...pixels(r, 0x1000, 2).reduce<number[]>((w, b, i) => { if (i % 2) w[w.length - 1] |= b; else w.push(b << 8); return w; }, []), ...any(0x800), ...any(0x2000), ...moved, ...moved.map((x) => x ^ r(4)), ...any(0xc00)];
  scn.push(...Array.from({ length: 0x1000 }, () => (r(3) === 0 ? r(65536) : r(8))));

  const colours = any(4096);
  const first: Words[] = [
    { at: m.sprites, words: sprites.slice(0, 8192) }, { at: m.sprites + 0x8000, words: sprites.slice(8192) }, { at: m.tiles, words: scn.slice(0, 0x8000) },
    ...(m.more ? [{ at: m.more, words: any(2048) }] : []), ...(m.turned ? [{ at: m.turned, words: any(4096) }] : []),
  ];
  const more = {
    code: (a: Asm68k) => {
      // The colours, in two halves, each after an interrupt.
      a.lea(abs('colours'), 0);
      if (m.palette) a.lea(abs(m.palette), 1); else a.lea(abs(m.paletteChip), 1).moveq(0, 1);
      for (const k of [0, 1]) {
        a.stop(0x2000).move('w', imm(2047), d(0)).label(`colour${k}`);
        if (m.palette) a.move('w', post(0), post(1)); else a.move('w', d(1), ind(1)).move('w', post(0), disp(2, 1)).addq('w', 2, d(1));
        a.db('f', 0, `colour${k}`);
      }
    },
    data: (a: Asm68k) => { a.label('colours').dcw(...colours); },
  };
  const grd = (m.board[6] & 8) === 0;
  const blanks = Array.from({ length: frames - 5 }, (): Write[] => {
    const near = (one: number, by: number): number => (one + r(2 * by) - by) & 0xffff;
    const straight = r(3) === 0;
    return [
      ...Array.from({ length: 6 }, (_, i): Write => [m.registers + 2 * i, r(65536)]), [m.registers + 12, (r(3) === 0 ? r(8) : 0) | (r(2) << 3) | (r(8) === 0 ? 0x10 : 0)], [m.registers + 14, r(4) === 0 ? 1 : 0],
      ...Array.from({ length: 8 }, (): Write => [m.tiles + 2 * [r(0x8000), 0x6000 + r(0x400), 0x7000 + r(64)][r(3)], r(65536)]),
      ...(m.order ? Array.from({ length: 10 }, (_, i): Write => [m.order + 2 * i, i === 0 ? r(4) * 0x4040 : r(256) * 0x101]) : []),
      ...(m.banks && r(3) === 0 ? [2, 3, 4, 5, 6, 7].map((i): Write => [m.banks + 2 * i, r(32)]) : []), ...(m.pairs && r(3) === 0 ? [[m.pairs, r(65536)] as Write] : []),
      ...(m.turned ? [r(256), r(65536), straight ? (grd ? 0x800 : 0x1000) : near(grd ? 0x800 : 0x1000, 0x500), straight ? 0 : near(0, 0x800), r(256), r(65536), straight ? 0 : near(0, 0x400), straight ? 0x1000 : near(0x1000, 0x500)]
        .map((w, i): Write => [m.turned + 0x2000 + 2 * i, w]) : []),
      ...Array.from({ length: 12 }, () => { const n = 1 + r(2047); return sprite().map((w, i): Write => [m.sprites + (n >> 10) * 0x8000 + (n & 0x3ff) * 16 + 2 * i, w]); }).flat(),
    ];
  });
  const roms = ['tiles', 'sprites', 'sprites_hi', 'turned'].filter((x) => extent(m.set, x) > 0).map((x): [string, Uint8Array] => [x, pixels(r, extent(m.set, x), x === 'sprites' ? 8 : 4)]);
  return { name: `pictures, ${name}`, set: name, storages: { maincpu: program(m, first, blanks, [], more), audiocpu: SILENT, ...Object.fromEntries(roms) }, frames, held: [] };
}

// A Z80 program that writes a table's bytes to the YM2610: each row of `rows` is its a1 and a0, a value, and how many units of
// time to wait before the next. A unit is 720 cycles, 10 of the chip's samples, so that every write falls at the same point
// between two samples, away from both.
function writer(rows: [a: number, value: number, wait: number][]): Uint8Array {
  const out = z80(`
        org 0
        di
        ld sp, 0xdff0
        ld hl, 0x1000
        ld d, 0xe0
${'        nop\n'.repeat(8)}next    ld e, (hl)
        inc hl
        ld a, (hl)
        inc hl
        ld (de), a
        ld c, (hl)
        inc hl
        ld b, (hl)
        inc hl
${'        nop\n'.repeat(6)}wait    dec bc
        ld a, b
        or c
        nop
        jr nz, wait
        jr next
`);
  rows.forEach(([at, value, wait], k) => { const n = (720 * wait - 90) / 30; out.set([at, value, n & 0xff, n >> 8], 0x1000 + 4 * k); }); // a row takes 90 + 30 n cycles
  return out;
}

// The YM2610's FM channels keyed at random with random tones, or its sampled sound, random bytes at random places and rates.
// MAME gives each of its samples 9 times, the first of them mixed with the one before.
function soundRun(all: Sets, name: string, part: 'FM' | 'ADPCM', right: boolean, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const m = mapOf(all, name);
  const rows: [number, number, number][] = [];
  const write = (at: number, value: number, wait = 1): void => { rows.push([at >> 8 << 1, at & 0xff, 1], [(at >> 8 << 1) | 1, value, wait]); };
  if (part === 'FM') {
    for (const c of [1, 2, 0x101, 0x102]) {
      for (let o = c; o < c + 16; o += 4) { write(0x30 + o, r(128)); write(0x40 + o, r(40)); write(0x50 + o, 0x10 + r(16) + r(4) * 64); write(0x60 + o, r(32)); write(0x70 + o, r(32)); write(0x80 + o, r(256)); }
      write(0xa4 + c, r(64)); write(0xa0 + c, r(256)); write(0xb0 + c, r(64)); write(0xb4 + c, r(4) === 0 ? r(256) : 0xc0 | r(64));
    }
    while (rows.length < 400) write(0x28, (r(3) === 0 ? 0 : r(16) << 4) | [1, 2, 5, 6][r(4)], 1 + r(12));
  } else {
    write(0x101, 0x30 + r(16));
    while (rows.length < 400) {
      if (r(4) === 0) {
        const first = r(400);
        write(0x10, 0x01); write(0x11, r(3) === 0 ? r(4) << 6 : 0xc0); write(0x12, first & 255); write(0x13, first >> 8); write(0x14, (first + r(8)) & 255); write(0x15, first >> 8);
        write(0x19, r(256)); write(0x1a, r(256)); write(0x1b, r(256)); write(0x10, 0x80 | (r(2) << 4), 1 + r(20));
      } else {
        const c = r(6), first = r(400);
        write(0x108 + c, (r(4) << 6) | r(32)); write(0x110 + c, first & 255); write(0x118 + c, first >> 8); write(0x120 + c, (first + r(4)) & 255); write(0x128 + c, first >> 8);
        write(0x100, (r(6) === 0 ? 0x80 : 0) | (1 << c), 1 + r(12));
      }
    }
  }
  const bytes = (storage: string): Uint8Array => pixels(r, extent(m.set, storage), 64).map((x) => x ^ 0x08);
  return {
    name: `the YM2610's ${part}, ${right ? 'right' : 'left'}, ${name}`, set: name,
    storages: { maincpu: program(m, [], []), audiocpu: writer(rows), adpcma: bytes('adpcma'), ...(extent(m.set, 'adpcmb') ? { adpcmb: bytes('adpcmb') } : {}) }, frames, held: [],
    sound: { rate: 500000, samples: Math.floor(500000 * frames * 0.016 / 9), every: 9, at: 4, ...(right ? { right } : {}) },
  };
}

// The board's reads and writes other than pictures: in each vertical blank the 68000 writes words to the chips' registers and
// tables, gives the Z80 four nibbles, and reads the chips, the inputs, the four nibbles that the Z80 gave it since the last one, and
// addresses at which there is nothing (it leaves the coins' locks open, which MAME closes and the board does not); and now and then it resets the Z80. The Z80 answers well after the 68000 has read (MAME runs the two
// processors in turns), copies bytes of its ROM's banks and the YM2610's registers to its RAM, and counts that chip's timer's interrupts.
function busRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const m = mapOf(all, name);
  const [mode, nibble] = [m.sound, m.sound + 2];
  const blanks = Array.from({ length: frames }, (_, k): Write[] => [
    [m.sprites + 2 * r(8), r(65536)], [m.sprites + 0xfff0, r(65536)], [m.tiles + 2 * r(8), r(65536)], [m.tiles + 0xfff0, r(65536)], ...Array.from({ length: 8 }, (_, i): Write => [m.registers + 2 * i, r(65536)]),
    ...(m.palette ? [[m.palette + 2 * r(8), r(65536)], [m.palette + 0x1ff0, r(65536)]] as Write[] : [[m.paletteChip, 2 * (r(8) || 4095)], [m.paletteChip + 2, r(65536)], [m.paletteChip, 2 * r(8)]] as Write[]),
    ...(m.turned ? [[m.turned + 2 * r(8), r(65536)] as Write] : []), ...m.coins.map((at): Write => [at, 0x0303 | r(65536)]), ...(m.te7750 ? [[m.te7750 + 14, 0x0f00 | r(65536)] as Write, ...Array.from({ length: 6 }, (): Write => { const n = r(16); return [m.te7750 + 2 * n, r(65536) | (n === 7 ? 0x0f00 : 0)]; })] : []),
    ...(k % 10 === 8 ? [[mode, 0x404], [nibble, 0x101]] as Write[] : k % 10 === 9 ? [[mode, 0x404], [nibble, 0]] as Write[] : [[mode, 0], ...[0, 1, 2, 3].map((): Write => [nibble, r(16) * 0x101]), [mode, 0]] as Write[]),
  ]);
  const some = (at: number, count: number): number[] => (at ? Array.from({ length: count }, (_, i) => at + 2 * i) : []);
  const reads = [
    nibble, nibble, nibble, nibble, nibble, mode, ...some(m.sprites, 8), m.sprites + 0xfff0, ...some(m.tiles, 8), m.tiles + 0xfff0, ...some(m.registers, 9), ...some(m.palette, 8), ...some(m.paletteChip, 3),
    ...some(m.turned, 8), ...m.inputs, ...some(m.te7750, 16), ...(m.order ? [m.order] : []), ...(m.extra ? [m.extra + 0x1234, m.extra + 0x7fffe] : []), 0x20, 0xf00000,
  ];
  const sound = z80(`
        org 0
        di
        ld sp, 0xdff0
        im 1
        jp start
        org 0x38
        push af
        ld a, (0xc010)
        inc a
        ld (0xc010), a
        ld a, (0xe000)
        and 0x7f
        ld (0xc011), a
        ld a, 0x27
        ld (0xe000), a
        ld a, 0x15
        ld (0xe001), a
        pop af
        ei
        reti
        org 0x66
        push af
        ld a, 1
        ld (0xc012), a
        pop af
        retn
start   ld hl, 0xc013
        inc (hl)
        ld ix, 0xc100
        xor a
        ld (0xc012), a
        ld a, 0x24
        ld (0xe000), a
        ld a, 0x40
        ld (0xe001), a
        ld a, 0x27
        ld (0xe000), a
        ld a, 0x15
        ld (0xe001), a
        ld a, 5
        ld (0xe200), a
        ld (0xe201), a
        ld a, 6
        ld (0xe200), a
        ld (0xe201), a
        ei
look    ld a, (0xc012)
        or a
        jr z, look
        ld de, 900
rest    dec de
        ld a, d
        or e
        jr nz, rest
        ld (0xc012), a
        ld (0xe200), a
        ld b, 4
        ld hl, 0xc020
take    ld a, (0xe201)
        ld (hl), a
        inc hl
        djnz take
        ld a, (0xe201)
        ld (hl), a
        xor a
        ld (0xe200), a
        ld b, 4
        ld hl, 0xc020
give    ld a, (hl)
        add a, b
        ld (0xe201), a
        inc hl
        djnz give
        ld a, (0xc021)
        ld (0xf200), a
        ld a, (0x4567)
        ld (ix+0), a
        ld a, (0x7ffe)
        ld (ix+1), a
        ld a, (0xe202)
        ld (ix+2), a
        ld a, (0xe100)
        ld (ix+3), a
        xor a
        ld (0xe000), a
        ld a, (0xc022)
        ld (0xe001), a
        ld a, (0xe001)
        ld (ix+4), a
        ld bc, 5
        add ix, bc
        jr look
`);
  const audiocpu = Uint8Array.from({ length: extent(m.set, 'audiocpu') }, () => r(256));
  audiocpu.set(sound.subarray(0, 0x200));
  const extra = Uint8Array.from({ length: extent(m.set, 'extra') }, () => r(256));
  return {
    name: `the bus, ${name}`, set: name, storages: { maincpu: program(m, [], blanks, reads), audiocpu, ...(extra.length ? { extra } : {}) }, frames,
    held: Array.from({ length: frames }, () => [0, 1, 2, 3].map(() => r(65536))),
  };
}

const PICTURES = ['finalb', 'dondokod', 'qtorimon', 'liquidk', 'ssi', 'gunfront', 'growl', 'koshien', 'yuyugogo', 'ninjak', 'solfigtr', 'qzquest', 'pulirula', 'qzchikyu', 'dinorex', 'qcrayon'];
const BUSES = ['finalb', 'dondokod', 'qtorimon', 'liquidk', 'quizhq', 'ssi', 'gunfront', 'growl', 'koshien', 'yuyugogo', 'ninjak', 'solfigtr', 'qzquest', 'pulirula', 'qzchikyu', 'dinorex', 'qjinsei', 'qcrayon', 'qcrayon2'];

export const TAITO_F2: BoardCheck = {
  id: 'taito-f2-mame',
  machine: 'taito-f2',
  files: ['taito-f2/taito-f2', 'm68000/m68000', 'z80/z80', 'ym2610/ym2610', 'ym2612/ym2612', 'y8950/y8950', 'ym3812/ym3812', 'ay38910/ay38910', 'cabinet/cabinet'].map((f) => `machines/${f}.ugm`),
  ports: [...['DSWA', 'DSWB', 'IN0', 'IN1', 'IN2'].map((tag) => ({ tag, bits: 8 })), { tag: 'IN3', bits: 16 }, { tag: 'IN4', bits: 8 }],
  frameTicks: () => 200000,
  memory: (set, all) => {
    const { ram } = mapOf(all, set.name);
    return [{ storage: 'ram', bytes: 2, cpu: ':maincpu', from: ram, to: ram + 0xff7f }, { storage: 'sound_ram', bytes: 1, cpu: ':audiocpu', from: 0xc000, to: 0xdfbf }];
  },
  sound: (_, right) => ({ first: 0, strobe: 'ym.strobe', signals: [right ? 'ym.right' : 'ym.left'], mix: ([v]) => Math.trunc((v / 32768) * 32767) }),
  runs: (all) => [
    ...PICTURES.map((name, k) => pictureRun(all, name, k + 1, 30)),
    soundRun(all, 'growl', 'FM', false, 31, 30), soundRun(all, 'liquidk', 'FM', true, 32, 30), soundRun(all, 'growl', 'ADPCM', false, 33, 30), soundRun(all, 'liquidk', 'ADPCM', true, 34, 30),
    ...BUSES.map((name, k) => busRun(all, name, k + 41, 30)),
  ],
  seen: [
    { pictures: '1035a6a823132624f5b87e305d3ee797aed6c569c6917c1e0de8bc2fa8324454', memory: '2180a92b42d559e782e3c298cc340f526f679b3102fb58c12bd39966b4730e5b' },
    { pictures: '271d62d1a07ec088d75a25b91820d19fa97eb3dfb340725213f4fbaa6e37e698', memory: 'c3629f7d4fcb27565ec70a5764c376b5853c05c8d62f9503bdfb6d0e2c931716' },
    { pictures: 'c660403703895beb75c7d4e5769716465604596d873a0ee2329441c00ab6758d', memory: '2180a92b42d559e782e3c298cc340f526f679b3102fb58c12bd39966b4730e5b' },
    { pictures: 'c5267c5f82b04ea22c4936ad55cff894c02b6c508e81eac4b74cf235271b5150', memory: 'a3ba7bcd8033acff5939a00d9f797d0a7ae16ee0a6ee526c90ce807420f69cb3' },
    { pictures: '0bcaacbf80f1a46e8db544cf241f0c4eed9f920a36675a58afe55f81147afbd0', memory: 'ff43307490c4b75259814bf6b8e210d3a74f691ae5a65769f69e7ae32502a2b3' },
    { pictures: '4f9a1fa8d90c700529887995a61893eddf1a86bc755120201eb1ce887551de66', memory: 'a3ba7bcd8033acff5939a00d9f797d0a7ae16ee0a6ee526c90ce807420f69cb3' },
    { pictures: '19902444a4fec54d75de777d94d22e1ee5081e59430b88fdbbf05cf966b3d544', memory: 'c16d36ad5ee1eeba5cd0b161cb7c8caf3b8ac46d956cacb4bddeda519ae1ffbd' },
    { pictures: 'd9c94618946d4e31c49f02ca069c67e626378b62d37cb471d56a38208abc39ef', memory: 'f04290db8ed902c7ceb20bc8beb82efda06c985971d4829fe7149215e5683ee0' },
    { pictures: '99ade845c7aae25f550bde3d5df7f441a198b748e1f2319f00909595b4e67b16', memory: '7c6ff5f7ca89e93bdf88f3e5e5b8ed81a6c74b73a94440430b2e9e32078f0e01' },
    { pictures: '0ad62a34d386a5cf1e3dc645cc052cbcc8c27cbcbc875e56509b99acff8e232a', memory: '23c2b95caf9e8ba0b40ef201704744f215f04cf441fdc243a819f783bcbbc2d0' },
    { pictures: 'be545afa22081bc61c41fe4f9cdb6dfc65e0ba70990d3e1f04cd6b80292bdd0d', memory: '8ddd581ea1bada66cfd4779e5445d3b3c5368b57910c2994d8744814d87427e7' },
    { pictures: '79f1b5e42c56ae99a0fcebec6735f9ef48e6893de74bf4ee2ee6c8fcff221924', memory: '09acf6f4df42bd53d06a8f6e211b67301dd00394e2b339f206de45d407ed9195' },
    { pictures: 'bf4ef396c63189fe1e1cc682a5b254fd45f9c6734cfde50a9df1ca8635f8da94', memory: '2cc1c0295a7c32c1d2f0787adac8cbaf8229ba7d1c6c479dc7c8445a77d8852d' },
    { pictures: 'da0e63ef66590cc844a764d2a0e7b4ec3acfabecbcdcfe3b421457eb7e3d2b38', memory: '09acf6f4df42bd53d06a8f6e211b67301dd00394e2b339f206de45d407ed9195' },
    { pictures: '1b5966af1cbe05d5e4d64aa22dc5edb675769c64a5f2df49b1f061aef2d73042', memory: '44a148facdab4d9d28bf42f9ec4a474e06f575c31c676d36b70236a51230653c' },
    { pictures: 'e5e8e7755604790500c2d7db191d6a74edae98580e23222242537077c4a6c1df', memory: 'b4e00840ea2d0ed940fbf6c1b16c410b0580ca2bdee59c6db35582f34ebda4c8' },
    { pictures: 'f4f1320b113799455c41a52af619b3e14bc6332d8b2dd646910bd290201ab054', memory: '446b2394ea0ffeccf87e6538330d73ee0e55654e56b656906b3da901d06535a2', sound: '466346df2e40272436214e2c6026617689d6a2b2bab7fe9f8db10d5573949484' },
    { pictures: 'f4f1320b113799455c41a52af619b3e14bc6332d8b2dd646910bd290201ab054', memory: '446b2394ea0ffeccf87e6538330d73ee0e55654e56b656906b3da901d06535a2', sound: 'd573c9526d30f375d1c33838fa96ec7e4caced2c1fa4a55892f24709697a9100' },
    { pictures: 'f4f1320b113799455c41a52af619b3e14bc6332d8b2dd646910bd290201ab054', memory: '446b2394ea0ffeccf87e6538330d73ee0e55654e56b656906b3da901d06535a2', sound: '9cf08e24dcd9c6d007e3adf6d96a89d123b5346779d5cc8ca6f5fd90f2128602' },
    { pictures: 'f4f1320b113799455c41a52af619b3e14bc6332d8b2dd646910bd290201ab054', memory: '446b2394ea0ffeccf87e6538330d73ee0e55654e56b656906b3da901d06535a2', sound: '5a4d2f0da32a34c1e139d4baa356e54a55a693f11c4d9d32692764cf7046edd3' },
    { pictures: 'f4f1320b113799455c41a52af619b3e14bc6332d8b2dd646910bd290201ab054', memory: '65c3bae201988a5fb8ad728ff1e20cb1b2123c2f3dbdca72885abf0888b3ecc4' },
    { pictures: 'ec1d7fd66bb05569309553eaa528761f9cbfdbdff9b57ff5a94e530fb3636c81', memory: 'e719746a7f19d3b46d028c7a8458486ce067fef925e0327de6be02e214236cf2' },
    { pictures: 'd37f7ed16289de97b6084a2315d4b4c01a81fac08e781ce838a3dc134ff1b1e5', memory: 'ccfe4c2c30e6454237a9854da966025e9d82ed441d72a1eed9c5c8d4295911c2' },
    { pictures: '29a5b9b2dedb37b33882d82e2639f69539983936f953d89feee9a7537cbe13d3', memory: 'f8b80daafe6e2ec0a7d193462d7a129b3e2427998346fe805501c798c92c5320' },
    { pictures: '4551bf852313d78fa0d514862ec38b4decc4b5552c84a39c13b1dfa5a61e2313', memory: 'efad3ae46a4ed3ed89cdcd5f93a8a212542766e2f327de0c0d39590b9e7d22b0' },
    { pictures: '99d7afd0763833f8567b99d43ee62da7c4bd21a16bbacdc6188e8b1528a81e9e', memory: 'f12628911d50ccdc0cd79fa83e0c831e254d96a184a4b3f7d2ebde89dbac0d44' },
    { pictures: 'f4f1320b113799455c41a52af619b3e14bc6332d8b2dd646910bd290201ab054', memory: '8d7d2ac99682987b89509add16a206d8d7e15817e9f75c5810004e726d9aa518' },
    { pictures: '0d1409cf3965d2f27e18351de40077d6b3774aa7a493f7455276142852ea731d', memory: '25e3089f2e15753b0981a1ddba3ade176ba8a40ef47b9ca9e154c6f385283aa5' },
    { pictures: '9d4da36b40b202e4f4f99ceb8214dd12b6fc46e9179de30c87b9f1ff6cd7900a', memory: '4926da3d2c8adb129b1ba35ffc4c869c5598872177c3c13088af210d00cb45fe' },
    { pictures: '573cee163bdcdfdaa42e2da4407fb2df80a54af25f997147fe983e455d3af644', memory: '13f8f932cffeac6c6f5287b344623b387e4d6fd33c397466e63f1ffc333f581c' },
    { pictures: 'd30f3318ad218cf0bca6ddc01a1443406963fb6f244bc10da4d41dd95413e762', memory: 'c5c670b0232987ce532ec865b98c2f20895bd03705ab2b1ff11b3a6199389faf' },
    { pictures: '054c96ff0feaeb2a5ff1b7711e7418aae924760503a29b0a6a2c474516ec05ad', memory: 'a1046f229565a0a27a0b8f0ae122a8fb9559e1ff6f4b81eb784073c870bb796d' },
    { pictures: 'bb7de850e624b6620b282a26bc2aa4eb4feb0ef86cb64f59172d34aed65c31b7', memory: '6d1658db81112bfd330ff3afbe2f88ca0d5e0cc579e057109ca30516b4f9da01' },
    { pictures: '9019c17a421b540b643deb3abf2b52407c2132c55f18833674b6d716bd4525e6', memory: 'f01dfe2a3185f6de295dac7efff0cebfbe006796a842282957039f157547f509' },
    { pictures: 'ec354162ef7c063fece7eeb5516d63570e399226e3bb7ce435a40e3b122c8d15', memory: '73f25811521287322e17011aaffe5cd462d87a9f72708a347cdde9daa0bc8b72' },
    { pictures: 'f6a780303cff36278b1a3442e298af3ba57a2a9e87c3c0d4877278704257544d', memory: '905c75eb41e320bf97c4a6a05f862044c71d1057c382993b210faab12630b80f' },
    { pictures: 'c81a9f07c3325c9ff3eec1a75dadd71063da7b06c7a411e3bf3ab66b6f643f83', memory: '83771b0a9c4bccc9a97f97fa6e22eba5a569c34cd9469eecb3fc0346091d3f51' },
    { pictures: 'aced41c694856dd37ce8d2e49892af2d76bfcbbb85024c183f0155bf75e5499e', memory: '6e7e55dbdc14ed0c7b4686a14be1dd26ae0b055326c025116238e6774fe943f1' },
    { pictures: 'aa2dda2597580a4a22bece636a6aa5f25f8f2f8a91d7199255d5ab684ef0b6ac', memory: 'cb8b339d2c99ac0889e8a54f79ee004a474c09c6cfcb6ec43265c630bf8ae5b8' },
  ],
};

export const taitoF2Mame = checkOf(TAITO_F2);
