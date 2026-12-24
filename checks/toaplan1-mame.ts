// Toaplan's boards (machines/toaplan1) against MAME's own driver for them, as checks/mame-board.ts compares a board:
// programs of UGM's own for the 68000 and the Z80, with tiles, tables and palettes that UGM makes. The programs find the
// board's chips where the set's own memory map has them, and change the video state only in the vertical blank, where MAME's
// way of drawing (each picture at once, at its end) and the board's (each line at its start) draw the same pictures.

import { abs, an, type Asm68k, d, disp, imm, ind, post } from './asm68k.ts';
import { assembleZ80 } from './z80asm.ts';
import { checkOf, extent, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import { blanksProgram, random, type Words, type Write } from './m68k-blanks.ts';
import type { GameSet, Sets } from '../web/sets.ts';

const LINE = (450 * 10) / 7; // ticks

const stored = (all: Sets, set: GameSet, storage: string): number[] => all.data[set.data.find((i) => all.data[i][0] === storage)!][1];

// Where the set's memory map has what: the first byte address of each kind of page, by the numbers of toaplan1.ugm.
function mapOf(all: Sets, set: GameSet) {
  const pages = stored(all, set, 'pages');
  const at = (kind: number): number => Math.max(0, pages.indexOf(kind)) << 14; // 0: the map has none
  return {
    ram: at(2), ramBytes: pages.filter((k) => k === 2).length << 14, sprites: at(3), tileChip: at(4), interrupt: at(5), palettes: at(6), shared: at(7), spriteChip: at(8), offsets: at(9),
    reset: at(10) || at(9) + 8, rally: at(3) !== 0, byInstruction: (stored(all, set, 'board')[2] & 4) !== 0,
  };
}
type Map68 = ReturnType<typeof mapOf>;
const program = (m: Map68, first: Words[], blanks: Write[][], reads?: number[], more?: Parameters<typeof blanksProgram>[4]): Uint8Array =>
  blanksProgram({ ram: m.ram, stack: m.ram + 0x3ff0, level: 4 }, first, blanks, reads, more);

const z80 = (source: string): Uint8Array => assembleZ80(new Map([['p.asm', source]]), 'p.asm').memory.slice(0, 0x8000);
const SILENT = z80('        org 0\n        di\nhere    jr here\n');

// The picture: tables of tiles, sprites, sizes and palettes at random, and in each vertical blank random scrolls, sprites
// and turns.
function pictureRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const m = mapOf(all, set);
  // 8 pixels of a tile: transparent, one colour in part, or any; `planes` are the places of the bytes of their bits.
  const pixels = (bytes: number, planes: (i: number) => number[], step: number): Uint8Array => {
    const out = new Uint8Array(bytes);
    for (let i = 0; i < bytes / 4; i += step) {
      const how = r(8), part = r(256);
      for (const at of planes(i)) out[at] = how < 3 ? 0 : how < 5 ? part & (r(2) * 0xff) : r(256);
    }
    return out;
  };
  const tiles = (bytes: number): Uint8Array => pixels(bytes, (i) => [2 * i, 2 * i + 1, 2 * i + bytes / 2, 2 * i + 1 + bytes / 2], 1);
  const gfx1 = tiles(extent(set, 'gfx1'));
  const bytes2 = extent(set, 'gfx2');
  const gfx2 = m.rally ? pixels(bytes2, (i) => [i, i + bytes2 / 4, i + bytes2 / 2, i + (3 * bytes2) / 4], 1) : tiles(bytes2);

  // A sprite's four words: near the picture's edges as often as within it.
  const place = (size: number): number => (r(4) === 0 ? r(65536) : (r(size) << 7) | r(128));
  const sprite = (): number[] => (m.rally ? [r(65536), r(65536), place(368), place(272)] : [r(65536) & (r(5) === 0 ? 0xffff : 0x7fff), r(65536), place(320), place(256)]);
  const count = m.rally ? 512 : 256;
  const sprites = Array.from({ length: count }, sprite).flat();
  // One table of tiles, of which each layer's begins a little further on.
  const table = Array.from({ length: 5200 }, () => [r(65536) & (r(3) === 0 ? 0x0fff : 0xffff), r(65536) & (r(8) === 0 ? 0xffff : 0x7fff)]).flat();
  const black = new Array<number>(1024).fill(0);
  const first: Words[] = [
    { at: m.palettes, words: black }, { at: m.palettes + 0x2000, words: black },
    ...(m.rally ? [{ at: m.sprites, words: sprites }] : [
      { at: m.spriteChip + 2, words: [0] }, { at: m.spriteChip + 4, words: sprites, stays: true },
      { at: m.spriteChip + 2, words: [0] }, { at: m.spriteChip + 6, words: Array.from({ length: 64 }, (_, i) => (i < 40 ? 0x11 * (1 + r(3)) + r(2) * 0x100 : r(65536))), stays: true },
    ]),
    { at: m.interrupt + 2, words: [1] },
  ];
  const more = {
    code: (a: Asm68k) => {
      a.moveq(0, 0).lea(abs(m.tileChip + 2), 1);
      for (let k = 0; k < 4; k++) {
        a.lea(abs('table'), 0).adda(imm(k * 4 * 301), 0).move('w', imm(4095), d(1));
        a.label(`tile${k}`).move('w', d(0), ind(1)).move('l', post(0), disp(2, 1)).addq('w', 1, d(0)).db('f', 1, `tile${k}`);
      }
      // All is black until here; then the colours, each half in a vertical blank of its own.
      a.lea(abs('colours'), 0);
      for (const k of [0, 1]) {
        a.lea(abs(m.palettes + 0x2000 * k), 1).move('w', imm(511), d(0));
        a.label(`shown${k}`).btst(0, abs(m.interrupt + 1)).b('ne', `shown${k}`).label(`blank${k}`).btst(0, abs(m.interrupt + 1)).b('eq', `blank${k}`);
        a.label(`colour${k}`).move('l', post(0), post(1)).db('f', 0, `colour${k}`);
      }
    },
    data: (a: Asm68k) => { a.label('table').dcw(...table).label('colours').dcw(...Array.from({ length: 2048 }, () => r(65536))); },
  };
  const blanks = Array.from({ length: frames - 10 }, (_, k): Write[] => {
    const turn: Write[] = k % 4 !== 3 ? [] : [[m.tileChip, r(2)], ...(m.rally ? [] : [[m.offsets + 6, r(2) << 15] as Write])];
    const some = Array.from({ length: 12 }, (): Write[] => {
      const n = r(count);
      return m.rally ? sprite().map((w, i): Write => [m.sprites + 8 * n + 2 * i, w]) : [[m.spriteChip + 2, 4 * n], ...sprite().map((w): Write => [m.spriteChip + 4, w])];
    }).flat();
    return [...Array.from({ length: 8 }, (_, i): Write => [m.tileChip + 0x10 + 2 * i, r(65536)]), ...(r(4) === 0 ? [[m.offsets, r(512)], [m.offsets + 2, r(512)]] as Write[] : []), ...turn, ...some];
  });
  return { name: `pictures, ${name}`, set: name, storages: { maincpu: program(m, first, blanks, [], more), gfx1, gfx2, audiocpu: SILENT }, frames, held: [] };
}

// A Z80 program that writes a table's bytes to the YM3812: each row of `rows` is its a0, a value, and how many units of
// time to wait before the next. A unit is 360 cycles, 5 of the chip's samples, so that every write falls at the same point
// between two samples, away from both.
function writer(port: number, rows: [a0: number, value: number, wait: number][]): Uint8Array {
  const out = z80(`
        org 0
        di
        ld sp, 0x87f0
        ld hl, 0x1000
${'        nop\n'.repeat(8)}next    ld a, (hl)
        add a, ${port}
        ld c, a
        inc hl
        ld a, (hl)
        inc hl
        out (c), a
        ld c, (hl)
        inc hl
        ld b, (hl)
        inc hl
        nop
        nop
wait    dec bc
        ld a, b
        or c
        nop
        jr nz, wait
        jr next
`);
  rows.forEach(([a0, value, wait], k) => { const n = (360 * wait - 90) / 30; out.set([a0, value, n & 0xff, n >> 8], 0x1000 + 4 * k); }); // a row takes 90 + 30 n cycles
  return out;
}

const fmPort = (all: Sets, name: string): number => stored(all, setOf(all, name), 'ports').indexOf(7);

// The YM3812: its nine channels keyed at random with random tones, and then its rhythm instruments.
function fmRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const m = mapOf(all, setOf(all, name));
  const rows: [number, number, number][] = [];
  const write = (at: number, value: number, wait = 1): void => { rows.push([0, at, 1], [1, value, wait]); };
  const OPERATORS = [0, 1, 2, 3, 4, 5, 8, 9, 10, 11, 12, 13, 16, 17, 18, 19, 20, 21];
  write(0x01, 0x20);
  for (const o of OPERATORS) { write(0x20 + o, r(256)); write(0x40 + o, r(4) * 64 + r(24)); write(0x60 + o, 0x40 + r(192)); write(0x80 + o, r(256)); write(0xe0 + o, r(4)); }
  for (let c = 0; c < 9; c++) { write(0xa0 + c, r(256)); write(0xc0 + c, r(16)); }
  while (rows.length < 0x1b00) {
    if (rows.length > 0xd00 && r(4) === 0) write(0xbd, 0x20 | r(256), 1 + r(12));
    else write(0xb0 + r(9), r(4) === 0 ? r(32) : 0x20 | (r(6) + 1) << 2 | r(4), 1 + r(12));
  }
  return { name: `the YM3812, ${name}`, set: name, storages: { maincpu: program(m, [], []), audiocpu: writer(fmPort(all, name), rows) }, frames, held: [], sound: { rate: 48611, samples: Math.floor(48611 * frames * 0.016) } };
}

// The board's reads and writes other than pictures: in each vertical blank the 68000 writes words to the chips' registers
// and tables and to the RAM that it shares with the Z80, and reads them, the vertical blank and addresses at which there is
// nothing, and now and then resets the Z80 and the YM3812. The Z80 counts the resets, copies its ports and the 68000's words
// to the shared RAM well after the 68000 has read what it copied before (MAME runs the two processors in turns), and keeps
// time by the YM3812's timer. The end of the shared RAM is the Z80's stack, which the check does not compare.
function busRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const m = mapOf(all, set);
  const blanks = Array.from({ length: frames }, (_, k): Write[] => [
    [m.shared + 0x200, k + 1], [m.shared + 0x202 + 2 * r(100), r(65536)], [m.tileChip + 2, r(8) === 0 ? r(65536) : r(0x4000)], [m.tileChip + 4, r(65536)], [m.tileChip + 6, r(65536)],
    [m.tileChip + 0x10 + 2 * r(8), r(65536)], [m.palettes + 2 * r(1024), r(65536)], [m.palettes + 0x2000 + 2 * r(4), r(65536)],
    ...(m.rally ? [[m.sprites + 2 * r(8), r(65536)] as Write] : [[m.spriteChip + 2, r(65536)], [m.spriteChip + 4, r(65536)], [m.spriteChip + 6, r(65536)], [m.spriteChip + 4, r(65536)]] as Write[]),
    ...(k % 10 === 9 && !m.byInstruction ? [[m.reset, k % 20 === 9 ? 1 : 0] as Write] : []),
  ]);
  const chips = m.rally ? [0, 2, 4, 6, 8, 10, 12, 14].map((i) => m.sprites + i) : [0, 2, 4, 6].map((i) => m.spriteChip + i);
  const reads = [
    m.interrupt, m.interrupt + 2, ...chips, ...[2, 4, 6, 16, 18, 20, 22, 24, 26, 28, 30].map((i) => m.tileChip + i), ...[0, 2, 4, 6, 0x2000, 0x2002, 0x2004, 0x2006].map((i) => m.palettes + i),
    m.shared, m.shared + 0x200, m.shared + 0x206, ...Array.from({ length: 9 }, (_, i) => m.shared + 0x40 + 2 * i), m.offsets, m.palettes + 0x1000, 0xf00000,
  ];
  const inputs = [1, 2, 3, 4, 5, 6].map((k) => stored(all, set, 'ports').indexOf(k)).filter((p) => p >= 0);
  const fm = fmPort(all, name);
  const sound = z80(`
        org 0
        di
        ld sp, 0x87f0
        im 1
        jp start
        org 0x38
        push af
        ld a, (0x8010)
        inc a
        ld (0x8010), a
        in a, (${fm})
        ld (0x8011), a
        ld a, 4
        out (${fm}), a
        ld a, 0x80
        out (${fm + 1}), a
        pop af
        ei
        reti
start   ld b, 0
        ld hl, 0x8012
        inc (hl)
        in a, (${fm})
        ld (0x8013), a
        ld a, 2
        out (${fm}), a
        ld a, 0x60
        out (${fm + 1}), a
        ld a, 4
        out (${fm}), a
        ld a, 1
        out (${fm + 1}), a
        ei
look    ld a, (0x8100)
        cp b
        jr z, look
        ld b, a
        ld de, 700
rest    dec de
        ld a, d
        or e
        jr nz, rest
        ld a, b
        ld (0x8020), a
${inputs.map((p, i) => `        in a, (${p})\n        ld (${0x8021 + i}), a\n`).join('')}        in a, (0x07)
        ld (0x8027), a
        ld a, (0x8800)
        ld (0x8028), a
        jr look
`);
  // Boards that are reset by the RESET instruction: in the program's idle time, once each 10 frames.
  const more = { code: (a: Asm68k) => {
    if (m.byInstruction) a.label('idle').stop(0x2000).addq('w', 1, abs(m.ram + 12)).cmpi('w', 10, abs(m.ram + 12)).b('ne', 'idle').move('w', imm(0), abs(m.ram + 12)).dcw(0x4e70).b('ra', 'idle');
  }, data: () => {} };
  return { name: `the bus, ${name}`, set: name, storages: { maincpu: program(m, [{ at: m.ram + 12, words: [0] }, { at: m.interrupt + 2, words: [1] }], blanks, reads, more), audiocpu: sound }, frames, held: Array.from({ length: frames }, () => [0, 1].map(() => r(16384))) };
}

export const TOAPLAN1: BoardCheck = {
  id: 'toaplan1-mame',
  machine: 'toaplan1',
  files: ['toaplan1/toaplan1', 'm68000/m68000', 'z80/z80', 'ym3812/ym3812', 'cabinet/cabinet'].map((f) => `machines/${f}.ugm`),
  ports: ['P1', 'P2', 'SYSTEM', 'DSWA', 'DSWB', 'TJUMP'].map((tag) => ({ tag, bits: 8 })),
  frameTicks: () => Math.ceil(282 * LINE) + 1, // the longer of the two
  memory: (set, all) => {
    const m = mapOf(all, set);
    return [{ storage: 'ram', bytes: 2, cpu: ':maincpu', from: m.ram, to: m.ram + m.ramBytes - 1 }, { storage: 'shared', bytes: 1, cpu: ':audiocpu', from: 0x8000, to: 0x87bf }];
  },
  sound: () => ({ first: 1, strobe: 'strobe', signals: ['fm.level'], mix: ([v]) => Math.trunc((v / 32768) * 32767) }),
  runs: (all) => [
    pictureRun(all, 'truxton', 1, 40), pictureRun(all, 'hellfire', 2, 40), pictureRun(all, 'zerowing', 3, 40), pictureRun(all, 'outzone', 4, 40), pictureRun(all, 'outzonecv', 5, 40), pictureRun(all, 'rallybik', 6, 40),
    fmRun(all, 'truxton', 7, 40),
    busRun(all, 'truxton', 8, 40), busRun(all, 'hellfire1', 9, 40), busRun(all, 'zerowing1', 10, 40), busRun(all, 'outzone', 11, 40), busRun(all, 'outzonecv', 12, 40), busRun(all, 'rallybik', 13, 40),
  ],
  seen: [
    { pictures: '271d51aae3d5ea48360757324e5af8af7f76d1f71fc8402647f54018ecb6701e', memory: 'e955747c2b19fdadebc4804eb7e2f6b6e7411fab54a228ce13ff717ac1d6624a' },
    { pictures: '326d6daca84640d861c91bb1ad770d0e7f6f5d831ac96c9f71d24cf50029dadb', memory: 'c8b0a3b44cad957ed9221b3f016ef5eeb907a0697202df739bba8f4f4453099c' },
    { pictures: 'e32efa4f6b57ac7e218fb88fc4b226c40ea9bafebf7ed786bc2d2b74ae8f6244', memory: '4e2ffb301065653b502e641b22074003bee64a9aa752c2c47819cdde842913f9' },
    { pictures: '9e850b70fa5c387371698879686c0f2cc5eb1657e374a4e2c910dd26d7981e74', memory: 'bba79f1880fe39979064a44dbc25b89b915d1890b07c6b00b99f6eef6a6e7481' },
    { pictures: '5eb1a017346035a7c79a1d317f4119fff86de646f11d8c4f967342c5174f7860', memory: '9ffe0c4f5403511bef5a2aeb44ee922c941f54f7e9020b635ef477ec022dac32' },
    { pictures: '01697f37fde587309fd7ed22cdae862f7b41502aa4aca409c2cb81b3ee7cbe51', memory: 'b4a5616d5ad1686f67aed43a985e43497372105e6027215b4ac15a4c29dec818' },
    { pictures: '86e0b44db6903280534062590dc72b612ce43ff7aff5d7d1a160913971b6d994', memory: '7c032d209774b74a49935cddc83a8d4b47aad9c6c831186ecc75621b59bc0620', sound: 'fbcea27b15bee550b7cad5be4c58b9064684ee09f1115b0f55a3bb2e159e081a' },
    { pictures: '86e0b44db6903280534062590dc72b612ce43ff7aff5d7d1a160913971b6d994', memory: '7e0803242fddcfe269057de9ff9a758238cd630bdcd7fd79f02cd64a90febf7d' },
    { pictures: '86e0b44db6903280534062590dc72b612ce43ff7aff5d7d1a160913971b6d994', memory: 'f4494f71884053e9e452756e78952c794d852a42383d28d7488f2ee720e58f54' },
    { pictures: '86e0b44db6903280534062590dc72b612ce43ff7aff5d7d1a160913971b6d994', memory: 'd6f8b4574407a9a563aa464f62ad53b942d22d589dbcaf92cb491ecb92f3a553' },
    { pictures: '86e0b44db6903280534062590dc72b612ce43ff7aff5d7d1a160913971b6d994', memory: 'c01ad2306163f5c720d5a9870172b5196af95a4d04952073be5309f75e4c5c6e' },
    { pictures: '86e0b44db6903280534062590dc72b612ce43ff7aff5d7d1a160913971b6d994', memory: '20ce7fa4308d2b99a2a99b52a7d0c9c15b90e7e2e41f4d62356b418428bd8f97' },
    { pictures: '86e0b44db6903280534062590dc72b612ce43ff7aff5d7d1a160913971b6d994', memory: '9fbbc0c83c2f58113c44652301c30357b4d91c53fd4182187d0b84a150322354' },
  ],
};

export const toaplan1Mame = checkOf(TOAPLAN1);
