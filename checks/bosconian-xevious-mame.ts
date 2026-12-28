// Namco's boards of Bosconian and Xevious (machines/galaga-board) against MAME's own driver for them, as checks/mame-board.ts compares a board and as checks/galaga-mame.ts does it for Galaga's and Dig Dug's: programs of
// UGM's own for the three Z80s and for the helper chips, with pictures, colours and maps from random bytes. checks/galaga-sound-mame.ts compares the sounds.

import { byBlanks, bytes, from, GALAGA, give, HALTED, helper, over, patterns, put, READER, some, START, WAIT, type Random } from './galaga-mame.ts';
import { random } from './m68k-blanks.ts';
import { checkOf, extent, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import type { GameSet, Sets } from '../web/sets.ts';

const isXevious = (set: GameSet): boolean => set.root === 'xevious';
const STACK = 0x7ff0;
// Where a program keeps the number of the frame.
const COUNT = 0x7f00;
const every8 = (text: string): string => `
        ld a, (${COUNT})
        inc a
        ld (${COUNT}), a
        and 7
        jr nz, tiles
${text}
tiles
`;
const next = (at: number): string => `        ld a, (hl)\n        inc hl\n        ld (${at}), a\n`;

// The colours of Bosconian's stars as MAME shows them. Its bosco.cpp puts them into its list of colours after the 512 of the tiles and sprites and the 4 of the dots, but its starfield_05xx.cpp takes a star's from right after the 512,
// so that MAME shows the colour four before the star's own, and in place of the first four the dots'. The description gives a star its own. Here every colour in the PROM but the last, black, has bit 0, which no star's has.
const TWO = [0, 71, 151, 222], THREE = [0, 33, 71, 104, 151, 184, 222, 255];
function starsInMame(proms: Uint8Array): Map<number, number> {
  const star = (c: number): number => TWO[c & 3] << 16 | TWO[(c >> 2) & 3] << 8 | TWO[c >> 4];
  const dot = (c: number): number => { const b = proms[31 - c]; return THREE[b & 7] << 16 | THREE[(b >> 3) & 7] << 8 | TWO[b >> 6]; };
  return new Map(Array.from({ length: 64 }, (_, c) => [star(c), c < 4 ? dot(c) : star(c - 4)]));
}

// The pictures of the storages from gfx1 on, and what is in the PROMs from 0020 or 0300 on, where the colours of the tiles and the sprites begin.
function pictures(r: Random, set: GameSet, alone: boolean): Record<string, Uint8Array> {
  const proms = bytes(r, extent(set, 'proms'));
  if (isXevious(set)) {
    for (let i = 0x500; i < 0x700; i++) proms[i] &= 0xf7; // there are 128 colours
    return { proms, gfx1: patterns(r, 0x1000), gfx2: patterns(r, 0x2000), gfx3: patterns(r, 0x7000), gfx4: bytes(r, 0x4000) };
  }
  for (let i = 0; i < 0x20; i++) proms[i] = i === 31 ? 0 : proms[i] | 1;
  for (let i = 0x20; i < proms.length; i++) if (alone || r(3) === 0) proms[i] = 15; // which is not drawn
  return { proms, gfx1: patterns(r, 0x1000), gfx2: patterns(r, 0x1000), gfx3: bytes(r, 0x100) };
}

// The picture, or on Bosconian's board its stars and dots alone: in each vertical blank the first Z80 writes 128 bytes of the tiles, and in every eighth what moves the layers and the stars, and the picture's outputs; the second
// writes the sprites' and the dots' bytes.
function pictureRun(all: Sets, name: string, seed: number, alone = false): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const xevious = isXevious(set);
  const maincpu = over(r, byBlanks(0, `${START}${put(COUNT, 7)}`, `
${every8(xevious ? [0xd000, 0xd010, 0xd020, 0xd030, 0xd070].map((at) => `
        ld a, (hl)
        inc hl
        and 1
        ld e, a
        ld d, 0
        ld ix, ${at}
        add ix, de
        ld a, (hl)
        inc hl
        ld (ix+0), a
`).join('') : `${[0x9810, 0x9820, 0x9830].map(next).join('')}
        ld de, 0x9870
        ld bc, 8
        ldir
        ld (0x9840), a
`)}
${some(xevious ? 0xb000 : 0x8000, xevious ? 32 : 16, 64)}
${some(xevious ? 0xb000 : 0x8000, xevious ? 32 : 16, 64)}
`, undefined, STACK));
  const sub = over(r, byBlanks(1, '', xevious ? [0x8780, 0x9780, 0xa780].map((page) => some(page, 1, 32) + some(page, 1, 16)).join('') : `
        ld bc, 150          ; until the first Z80 has written, which may write there too
wait    dec bc
        ld a, b
        or c
        jr nz, wait
${[0x83d0, 0x83d0, 0x8bd0, 0x8bd0].map((page) => some(page, 1, 16)).join('') /* the sprites' or the dots' */}
        ld de, 0x9800
        ld bc, 16
        ldir
`, undefined, STACK));
  const shown = pictures(r, set, alone);
  return { name: `${alone ? 'stars and dots' : 'pictures'}, ${name}`, set: name, frames: 110, held: [], storages: { maincpu, sub, sub2: HALTED, ...shown }, ...(xevious ? {} : { recoloured: starsInMame(shown.proms) }) };
}

// The map of the land: each Z80 asks for as many places as it can in each vertical blank, one after the other.
function landRun(all: Sets, name: string, seed: number): BoardRun {
  const r = random(seed);
  const asks = (to: number): string => `
        ld b, 32
        ld de, (${COUNT})
ask     ld a, (hl)
        inc hl
        ld (0xf000), a
        ld a, (hl)
        inc hl
        ld (0xf001), a
        ld a, (0xf000)
        ld (de), a
        inc e
        ld a, (0xf001)
        ld (de), a
        inc de
        res 3, d
        set ${to}, d
        djnz ask
        ld (${COUNT}), de
`;
  const maincpu = over(r, byBlanks(0, `${START}${put(COUNT, 0)}${put(COUNT + 1, 0xb0)}`, asks(4), undefined, STACK));
  return { name: `the map of the land, ${name}`, set: name, frames: 40, held: [], storages: { maincpu, sub: HALTED, sub2: HALTED, gfx4: bytes(r, 0x4000) } };
}

// The 50XX's stand-in gives the two half bytes of its order, the sum of the orders so far, and whether the Z80 reads. The sum is kept as the 51XX's stand-in does it (checks/galaga-mame.ts).
const ADDER = new Uint8Array(2048);
ADDER.set(helper([0x58, 0x81, 0x12, 0x0e, 0x1d], [give([0x12], from(0)), give(from(2), [0x81, 0x0d]), give([0x81, 0x0d], [0x12]), give(from(0), from(2))]));

// The bus: in each vertical blank the first Z80 has its 06XX write to and read from the 51XX and the 50XX, and on Bosconian's board the second its own the other 50XX; the second also reads the DIP switches, the third counts its
// NMIs. The first Z80 keeps what it reads from 7900 on, the second from 7A00 on, the third at 7B00.
const orderly = (at: number, keep: number, orders: [control: number, count: number][]): { begin: string; turn: string; nmi: string; after: string } => ({
  begin: `${put(at + 0x100, 0x10)}${put(keep + 0x83, keep >> 8)}${put(keep + 0x82, 0)}`,
  turn: `
        ld a, (${at + 0x100})
        ld (${keep + 0xff}), a
        xor a
        ld (${keep + 0x81}), a
        call order
`,
  nmi: `
        push af
        push de
        ld a, (${at + 0x100})
        bit 4, a
        jr nz, reads
        ld a, (${keep + 0x82})
        ld (${at}), a
        jr done
reads   ld de, (${keep + 0x82})
        ld a, (${at})
        ld (de), a
        ld a, e
        inc a
        and 0x7f
        ld e, a
        ld (${keep + 0x82}), de
done    ld a, (${keep + 0x80})
        dec a
        ld (${keep + 0x80}), a
        call z, order
        pop de
        pop af
        retn
`,
  after: `
order   push hl
        ld a, (${keep + 0x81})
        ld e, a
        inc a
        ld (${keep + 0x81}), a
        ld d, 0
        ld hl, counts
        add hl, de
        ld a, (hl)
        ld (${keep + 0x80}), a
        ld hl, controls
        add hl, de
        ld a, (hl)
        ld (${at + 0x100}), a
        pop hl
        ret
controls db ${orders.map(([c]) => c).join(', ')}
counts  db ${orders.map(([, n]) => n).join(', ')}
`,
});
function busRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const one = orderly(0x7000, 0x7900, [[0xa1, 3], [0x71, 4], [0x84, 5], [0x94, 4], [0x10, 0]]);
  const other = orderly(0x9000, 0x7a00, [[0x41, 3], [0x51, 4], [0x10, 0]]);
  const maincpu = over(r, `${byBlanks(0, `${one.begin}${WAIT}${START}`, one.turn, one.nmi, STACK)}${one.after}`);
  const switches = `
        ld ix, 0x7b80
        ld b, 8
        ld de, 0x6800
pins    ld a, (de)
        inc de
        ld (ix+0), a
        inc ixl
        djnz pins
`;
  const sub = over(r, isXevious(set) ? byBlanks(1, '', switches, undefined, STACK) : `${byBlanks(1, `${other.begin}${put(0x9877, 1)}`, switches + other.turn, other.nmi, STACK)}${other.after}`);
  const sub2 = over(r, `
        org 0
        di
        ld sp, ${STACK - 0x100}
stay    jr stay
        org 0x66
        ld a, (0x7b00)
        inc a
        ld (0x7b00), a
        ld a, (0x7900)
        ld (0x7b01), a
        retn
`);
  const held = Array.from({ length: frames }, (_, i) => [0, 1].map(() => (i === 0 ? 0 : r(65536) & 0xbfff))); // MAME stretches the service button's signal
  return { name: `the bus, ${name}`, set: name, storages: { maincpu, sub, sub2, n51xx: READER, n50xx: ADDER }, frames, held };
}

export const BOSCONIAN_XEVIOUS: BoardCheck = {
  ...GALAGA,
  id: 'bosconian-xevious-mame',
  files: [...GALAGA.files, 'machines/galaga-board/bosconian.ugm', 'machines/galaga-board/xevious.ugm'],
  memory: (set) => (isXevious(set) ? [[0x7800, 0x87ff], [0x9000, 0x97ff], [0xa000, 0xa7ff], [0xb000, 0xcfff]] : [[0x7800, 0x8fff]])
    .map(([start, to], k) => ({ storage: 'board.ram', at: [0, 0x1000, 0x1800, 0x2000][k], bytes: 1, cpu: ':maincpu', from: start, to })),
  runs: (all) => [
    pictureRun(all, 'bosco', 731), pictureRun(all, 'bosco', 732, true), pictureRun(all, 'xevious', 733), landRun(all, 'xevious', 734), busRun(all, 'bosco', 735, 60), busRun(all, 'xevious', 736, 60),
  ],
  seen: [
    { pictures: '1e550212afba6b2430e9b050f1ae2df0f854cde3a111caf330a10e2f9c9d4f84', memory: '7fb48e55ace16568ee9c926dd13dd84e9899c35d6b208ea7969127495bff813f' },
    { pictures: 'fb052adba10480de5199460290bbac7a2c10694e0677ef7fa8bb12327bc16d2b', memory: '3f0234cc955201590eda38685d01b847158239e817a0f3af3f006a1fc05ec69c' },
    { pictures: '768d8c2e49a7b98f2896a48fa67f0552e857fc59ad0459457c4f358aae187493', memory: '6c134cd898c20c0523baaf818440af1f9417de3657354bb0ed44936d4350f676' },
    { pictures: '4845f5b0aeaf0473275506754fac525ec7a4f1d788f9cd7a0604f4a51d744cf8', memory: '925d1d4da4241b81fa615a29683bd22fc2d4b1e9073b06917e97fae12dad6773' },
    { pictures: 'ee8eb0720bd43b3de9f3a8e92bede1ebe97aa2a0c96dc6f504df93d2b51056a5', memory: 'cccc18e99d2d7c8633eb6ec135fcb06c9d6bf980d2025e68f90dacd81738995f' },
    { pictures: 'ee8eb0720bd43b3de9f3a8e92bede1ebe97aa2a0c96dc6f504df93d2b51056a5', memory: '7e744f47100f7a24bf265161522393874cf56a373fe2a3c8c4832ba897b9f0ab' },
  ],
};

export const bosconianXeviousMame = checkOf(BOSCONIAN_XEVIOUS);
