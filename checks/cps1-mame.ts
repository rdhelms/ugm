// The CPS-1 board (machines/cps1) against MAME's own driver for it, as checks/mame-board.ts compares a board: programs
// of UGM's own for the 68000 and the Z80, with tiles, tables and palettes that UGM makes.
//
// The programs change the video state only in the vertical blank, where MAME's way of drawing (each picture at once, at its
// end) and the board's (each line at its start) draw the same pictures. They read no register of the CPS-B at offset 0 that
// the chip does not have, which MAME takes for each of those that its tables leave out.

import { abs, an, Asm68k, d, imm, post } from './asm68k.ts';
import { assembleZ80 } from './z80asm.ts';
import { checkOf, extent, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import type { Sets } from '../web/sets.ts';

// xorshift32, so that every host makes the same numbers.
function random(seed: number): (below: number) => number {
  let x = seed >>> 0 || 1;
  return (below) => {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    return x % below;
  };
}

type Words = { at: number; words: number[] }; // to be put into memory at an address

// A program that puts `first` into memory with interrupts off, and then in each vertical blank the next of `blanks`: its
// words, one after another, and then the words that it reads at `reads` into the RAM from FF1000 on, on from the last.
function program(first: Words[], blanks: [address: number, word: number][][], reads: number[] = []): Uint8Array {
  const a = new Asm68k(0);
  a.dcl(0xffff00, 'start');
  for (let v = 2; v < 64; v++) a.dcl(v === 26 ? 'blank' : 'stuck');
  a.label('stuck').b('ra', 'stuck');
  a.label('start').moveToSr(imm(0x2700));
  a.move('l', imm('blanks'), abs(0xff0000)).move('l', imm(0xff1000), abs(0xff0004));
  first.forEach((w, k) => {
    a.lea(abs(`first${k}`), 0).lea(abs(w.at), 1).move('w', imm(w.words.length - 1), d(0));
    a.label(`copy${k}`).move('w', post(0), post(1)).db('f', 0, `copy${k}`);
  });
  a.label('wait').stop(0x2000).b('ra', 'wait');
  a.label('blank').push();
  a.move('l', abs(0xff0000), an(0)).move('w', post(0), d(0)).b('eq', 'done').subq('w', 1, d(0));
  a.label('next').move('l', post(0), an(1)).move('w', post(0), post(1)).db('f', 0, 'next');
  a.move('l', an(0), abs(0xff0000));
  if (reads.length > 0) {
    a.lea(abs('reads'), 0).move('l', abs(0xff0004), an(2)).move('w', imm(reads.length - 1), d(0));
    a.label('read').move('l', post(0), an(1)).move('w', post(1), post(2)).db('f', 0, 'read');
    a.move('l', an(2), abs(0xff0004));
  }
  a.label('done').pop().rte();
  a.label('reads').dcl(...reads);
  a.label('blanks');
  for (const b of [[[0xff0008, 0] as [number, number]], ...blanks]) { a.dcw(b.length); for (const [at, word] of b) a.dcl(at).dcw(word); }
  a.dcw(0);
  first.forEach((w, k) => a.label(`first${k}`).dcw(...w.words));
  return a.bytes();
}

const z80 = (source: string): Uint8Array => assembleZ80(new Map([['p.asm', source]]), 'p.asm').memory.slice(0, 0x8000);
const SILENT = z80('        org 0\n        di\nhere    jr here\n');

const CPS_B = 0x800100;
const reg = (at: number): number => 0x800100 + at; // of the CPS-A
const custom = (all: Sets, set: string): number[] => [...all.data[setOf(all, set).data.find((i) => all.data[i][0] === 'custom')!][1]];
const mapper = (all: Sets, set: string): Uint8Array => all.data[setOf(all, set).data.find((i) => all.data[i][0] === 'mapper')!][1];

// The picture: tables of tiles, sprites, row scroll and palettes at random, and in each vertical blank random registers.
function pictureRun(all: Sets, set: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const gfx = new Uint8Array(extent(setOf(all, set), 'gfx'));
  for (let i = 0; i < gfx.length; i += 4) { // 8 pixels: transparent, one colour in part, or any
    const how = r(8);
    for (let k = 0; k < 4; k++) gfx[i + k] = how < 3 ? 0xff : how < 5 ? gfx[i] | (r(2) * 0xff) : r(256);
  }
  const map = mapper(all, set), c = custom(all, set);
  const blocks = [0, 1, 2, 3].map((k) => Array.from({ length: 128 }, (_, i) => i).filter((i) => map[128 * k + i] !== 0xff));
  // A tile's number that the B-board's logic finds, but one in 16 any.
  const tile = (kind: number): number => {
    const shift = [1, 0, 1, 3][kind];
    const n = blocks[kind][r(blocks[kind].length)] * 1024 + r(1024);
    return r(16) === 0 ? r(65536) : (n >> shift) & 0xffff;
  };
  const table = (kind: number): number[] => Array.from({ length: 8192 }, (_, i) => (i % 2 === 0 ? tile(kind) : r(65536)));
  const sprites = (count: number): number[] => {
    const out: number[] = [];
    for (let s = 0; s < 256; s++) {
      const size = r(12);
      const number = tile(0);
      const nearEnd = map[(number * 2) >> 10] !== 0xff && (map[(number * 2) >> 10] * 1024 + (number * 2) % 1024 + 512) * 64 > gfx.length; // MAME goes on from the first tile past the last
      const blocksWide = nearEnd || size < 8 ? 0 : size < 11 ? r(4) * 256 + r(4) * 4096 : r(15) * 256 + r(16) * 4096;
      out.push(r(65536), r(65536), number, s === count ? 0xff00 + r(256) : r(256) + blocksWide);
    }
    return out;
  };
  const first: Words[] = [
    { at: 0x900000, words: table(1) }, { at: 0x904000, words: table(2) }, { at: 0x908000, words: table(3) },
    { at: 0x90c000, words: [256, 40, 0, 90, 10, 200, 25, 60].flatMap(sprites) },
    { at: 0x910000, words: Array.from({ length: 2048 }, () => (r(3) === 0 ? r(65536) : r(8))) },
    { at: 0x914000, words: Array.from({ length: 6144 }, () => r(65536)) },
  ];
  const near = (at: number): number => at / 256 + r(2) * 0x4000 + r(64); // the base's low bits and those above the video RAM do not count
  const blanks = Array.from({ length: frames - 8 }, (): [number, number][] => {
    const order = r(4) === 0 ? r(256) : [0b11100100, 0b11010010, 0b00100111, 0b01001110, 0b10000111, 0b01110010][r(6)];
    const enable = [14, 15, 16, 17, 18].reduce((m, k) => (r(5) === 0 ? m : m | c[k]), 0);
    const b = (k: number, word: number): [number, number][] => (c[k] === 0xff ? [] : [[CPS_B + c[0] + c[k], word]]);
    return [
      ...b(8, (order << 6) | (enable & 0x3f) | (r(4) << 14)), ...[9, 10, 11, 12].flatMap((k) => b(k, r(3) === 0 ? 0 : r(65536))), ...b(13, r(3) === 0 ? r(64) : 0x3f),
      [reg(0x00), near(0xc000 + 0x800 * r(8)) & ~0x3f | r(8)], [reg(0x02), 0x9000 + r(0x40)], [reg(0x04), 0x9040 + r(0x40)], [reg(0x06), 0x9080 + r(0x40)],
      [reg(0x08), 0x9100 + r(2) * 8], [reg(0x0a), 0x9140 + r(8) * 4 + r(4)],
      ...[0x0c, 0x0e, 0x10, 0x12, 0x14, 0x16, 0x18, 0x1a, 0x1c, 0x1e, 0x20].map((at): [number, number] => [reg(at), r(65536)]),
      [reg(0x22), (r(4) === 0 ? r(16) : 0x0e + r(2)) | (map[512] === 0xff && r(4) === 0 ? 0x8000 : 0)],
    ];
  });
  return { name: `pictures, ${set}`, set, storages: { maincpu: program(first, blanks), gfx, audiocpu: SILENT }, frames, held: [] };
}

// A Z80 program that writes a table's bytes: each row of `rows` is an address F0xx, a value, and how many units of time
// to wait before the next. The first write comes 64 + 4 * `lead` cycles after power-on, and each row takes `unit` cycles times its
// wait: a whole number of a sound chip's samples, so that every write falls at the same point between two samples,
// away from both (MAME's own time of a write strays by a few cycles). The rows follow the program in the ROM.
function writer(unit: number, lead: number, rows: [at: number, value: number, wait: number][]): Uint8Array {
  const out = z80(`
        org 0
        di
        ld sp, 0xd7f0
        ld hl, 0x1000
        ld d, 0xf0
${'        nop\n'.repeat(lead)}next    ld e, (hl)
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
  rows.forEach(([at, value, wait], k) => { const n = (unit * wait - 90) / 30; out.set([at & 0xff, value, n & 0xff, n >> 8], 0x1000 + 4 * k); }); // a row takes 90 + 30 n cycles
  return out;
}
const ROWS = 0x1c00;

const AT_REST = program([], []);

// The YM2151: 2 or 3 voices keyed at random with random tones.
function fmRun(all: Sets, set: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const rows: [number, number, number][] = [];
  const write = (at: number, value: number, wait = 1) => { rows.push([0, at, 1], [1, value, wait]); };
  for (let c = 0; c < 8; c++) {
    write(0x20 + c, 0xc0 >> (r(4) === 0 ? 1 : 0) | r(64));
    write(0x28 + c, 0x30 + r(48)); write(0x30 + c, r(64) * 4); write(0x38 + c, r(8) * 16 + r(4));
    for (let s = c; s < 32; s += 8) {
      write(0x40 + s, r(128)); write(0x60 + s, r(48)); write(0x80 + s, 0x10 + r(16) + r(4) * 64);
      write(0xa0 + s, r(32)); write(0xc0 + s, r(256)); write(0xe0 + s, r(256));
    }
  }
  while (rows.length < ROWS - 4) { write(0x08, r(8) | (r(16) << 3), 1 + r(60)); if (r(3) === 0) write(0x28 + r(8), 0x30 + r(48), 1 + r(20)); }
  return { name: `the YM2151, ${set}`, set, storages: { maincpu: AT_REST, audiocpu: writer(960, 8, rows) }, frames, held: [], sound: { rate: 55930, samples: 55930 * frames * 0.016 | 0 } };
}

// The MSM6295: phrases at random places, lengths and volumes on its four voices, silenced and at either pin 7.
function speechRun(all: Sets, set: string, seed: number, frames: number, pin7: 0 | 1): BoardRun {
  const r = random(seed);
  const oki = Uint8Array.from({ length: 262144 }, () => r(256));
  for (let n = 1; n < 128; n++) {
    const first = 1024 + r(200000), last = first + (r(8) === 0 ? 0 : 20 + r(1200));
    oki.set([first >> 16, (first >> 8) & 0xff, first & 0xff, last >> 16, (last >> 8) & 0xff, last & 0xff], 8 * n);
  }
  const rows: [number, number, number][] = [];
  const rate = pin7 ? 7575 : 6060;
  if (!pin7) rows.push([6, 0, 20]); // MAME brings its stream to the new rate at its next update, up to 20 ms on
  while (rows.length < 2000) {
    if (r(6) === 0) rows.push([2, r(16) << 3, 1 + r(20)]);
    else rows.push([2, 0x80 | r(128), 1], [2, (r(16) << 4) | r(10), 1 + r(20)]);
  }
  return { name: `the MSM6295, pin 7 ${pin7 ? 'high' : 'low'}, ${set}`, set, storages: { maincpu: AT_REST, audiocpu: writer(pin7 ? 1890 : 9450, 60, rows), oki }, frames, held: [], sound: { rate, samples: rate * frames * 0.016 | 0 } };
}

// The board's reads and writes other than pictures: in each vertical blank the 68000 writes words to the CPS-B's
// registers and the two bytes for the Z80, and reads the inputs, the switches, every register of the CPS-B, the video
// RAM and addresses at which there is nothing, as the players' controls change. The Z80 records each byte that it is
// given, with what it then reads elsewhere.
function busRun(all: Sets, set: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const c = custom(all, set);
  const b = CPS_B + c[0];
  const blanks = Array.from({ length: frames }, (_, k): [number, number][] => [
    [b + 0x00, r(65536)], [b + 0x02, r(65536)], [b + 0x08, r(65536)], [0x900000 + 2 * r(0x18000), r(65536)], [0x900010, r(65536)],
    [0x800188 + 2 * r(4), r(65536)], [0x800180 + 2 * r(4), (r(256) << 8) | ((k + 1) & 0xff)],
  ]);
  const reads = [0x800000, 0x800002, 0x800006, 0x800018, 0x80001a, 0x80001c, 0x80001e, 0x800010, 0x800020, 0x800100, 0x900010, 0x92fffe, 0x930000, 0xa00000, 0xf00000, 0x400000,
    ...Array.from({ length: 31 }, (_, i) => b + 2 + 2 * i)];
  const z = z80(`
        org 0
        di
        ld sp, 0xd7f0
        ld hl, 0xd000
        ld b, 0
look    ld a, (0xf008)
        cp b
        jr z, look
        ld b, a
        ld (hl), a
        inc hl
        ld a, (0xf00a)
        ld (hl), a
        inc hl
        ld a, b
        ld (0xf004), a
        ld a, (0x8001)
        ld (hl), a
        inc hl
        ld a, (0xbffe)
        ld (hl), a
        inc hl
        ld a, (0xc000)
        ld (hl), a
        inc hl
        ld a, (0xd800)
        ld (hl), a
        inc hl
        ld a, (0xf002)
        ld (hl), a
        inc hl
        in a, (0x10)
        ld (hl), a
        inc hl
        jr look
`);
  const sound = Uint8Array.from({ length: 98304 }, () => r(256));
  sound.set(z.subarray(0, 0x100));
  return { name: `the bus, ${set}`, set, storages: { maincpu: program([], blanks, reads), audiocpu: sound }, frames, held: Array.from({ length: frames }, () => [0, 1, 2].map(() => r(16384))) };
}

const picture = (root: string): number => (root.includes('12000000') ? 12000000 : 10000000);

export const CPS1: BoardCheck = {
  id: 'cps1-mame',
  machine: 'cps1',
  files: ['cps1/cps1', 'm68000/m68000', 'z80/z80', 'ym2151/ym2151', 'ym3812/ym3812', 'okim6295/okim6295', 'cabinet/cabinet'].map((f) => `machines/${f}.ugm`),
  ports: [...['IN0', 'DSWA', 'DSWB', 'DSWC'].map((tag) => ({ tag, bits: 8 })), { tag: 'IN1', bits: 16 }, { tag: 'IN2', bits: 16 }],
  frameTicks: (root) => (262 * picture(root)) / 15625,
  memory: [{ storage: 'ram', bytes: 2, cpu: ':maincpu', from: 0xff0000, to: 0xffffff }, { storage: 'sound_ram', bytes: 1, cpu: ':audiocpu', from: 0xd000, to: 0xd7ff }],
  sound: (rate) => (rate < 10000
    ? { first: 0, strobe: 'adpcm.strobe', signals: ['adpcm.level'], mix: ([v]) => Math.trunc((v / 2048) * 0.3 * 32767) }
    : { first: 1, strobe: 'ym.step', signals: ['ym.left', 'ym.right'], mix: ([l, x]) => Math.trunc(((l + x) / 32768) * 0.35 * 32767) }),
  runs: (all) => [
    pictureRun(all, 'sf2', 1, 40), pictureRun(all, 'sf2ce', 2, 40), pictureRun(all, 'strider', 3, 40), pictureRun(all, 'mercs', 4, 40),
    pictureRun(all, 'daimakai', 12, 40), pictureRun(all, 'megaman', 13, 40),
    fmRun(all, 'sf2', 5, 30), speechRun(all, 'sf2', 6, 30, 1), speechRun(all, 'sf2', 7, 30, 0),
    busRun(all, 'sf2', 8, 40), busRun(all, 'sf2ce', 9, 40), busRun(all, 'sf2ee', 10, 40), busRun(all, 'mercs', 11, 40),
  ],
  seen: [
    { pictures: '73c9cf65dbc4f83898602d93a96eb3358395329b415922239b691f5418caa8b3', memory: '37af6f76e40f0b99b937f20dd41ac2701cada9ab52e13b82f59e610c86cde6e1' },
    { pictures: 'cd856fa0d619b025109352be64b9735e5de61fc17093940af8514ca89453a019', memory: '37af6f76e40f0b99b937f20dd41ac2701cada9ab52e13b82f59e610c86cde6e1' },
    { pictures: 'e2327f6646e706f73cde7d0e6bd64c5f20b46f5f648326fd9c08667097eb3f14', memory: '37af6f76e40f0b99b937f20dd41ac2701cada9ab52e13b82f59e610c86cde6e1' },
    { pictures: '6575a5c3f2135a34b7fc95679239f9f494fcad1e1b035f80c72430aace19e4e6', memory: '37af6f76e40f0b99b937f20dd41ac2701cada9ab52e13b82f59e610c86cde6e1' },
    { pictures: '9623f9a6afd4e05a8afdb3ff386c6e578826e8084fc3394f15ed482149318389', memory: '37af6f76e40f0b99b937f20dd41ac2701cada9ab52e13b82f59e610c86cde6e1' },
    { pictures: '03def080cea8bded4b1d5f3dd66bd2a009f81b266f64862a508f8eef4136af07', memory: '37af6f76e40f0b99b937f20dd41ac2701cada9ab52e13b82f59e610c86cde6e1' },
    { pictures: '4845f5b0aeaf0473275506754fac525ec7a4f1d788f9cd7a0604f4a51d744cf8', memory: 'c263c39f293964b4e97a9f8dd1b96d07cba8a23ca9651e1ebd8993c6311c1d74', sound: '4c16b7245524ebe5f3b14646f0e77a0abe60c647d4646e393e79e6a9b564c841' },
    { pictures: '4845f5b0aeaf0473275506754fac525ec7a4f1d788f9cd7a0604f4a51d744cf8', memory: 'c263c39f293964b4e97a9f8dd1b96d07cba8a23ca9651e1ebd8993c6311c1d74', sound: '29f0ec9c10a7c9fd9c9cfd8d7e35c2592c96640f393eab1243465ee22e115637' },
    { pictures: '4845f5b0aeaf0473275506754fac525ec7a4f1d788f9cd7a0604f4a51d744cf8', memory: 'c263c39f293964b4e97a9f8dd1b96d07cba8a23ca9651e1ebd8993c6311c1d74', sound: '399f6fe7298f6fa86a1b2ff55082b7ba32e494830d7f84d7a2d95d44705159a5' },
    { pictures: '9d7fff07db9003d741aa36c2c4b7095e2697ca9f3bc900f29475a38f54217bf6', memory: 'debd477eb0d49270356be5ba36eda6c1effb8df55123f75953dc9a54022ebd4c' },
    { pictures: '9d7fff07db9003d741aa36c2c4b7095e2697ca9f3bc900f29475a38f54217bf6', memory: '0c4831a315167de0e4e6a16698db876de2ae6b06f0110430376a90d2efdcc96f' },
    { pictures: '9d7fff07db9003d741aa36c2c4b7095e2697ca9f3bc900f29475a38f54217bf6', memory: 'ab158e8f4f31b8f5ea71b8a67071346d1ac27f1d51504b65bcc1e189e1ac33a1' },
    { pictures: '9d7fff07db9003d741aa36c2c4b7095e2697ca9f3bc900f29475a38f54217bf6', memory: '86b73458ef81d9426fabcdb01d56ca23c3ff88db69c90a83b1539b962c9deb22' },
  ],
};

export const cps1Mame = checkOf(CPS1);
