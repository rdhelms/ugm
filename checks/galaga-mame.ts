// Namco's boards of Galaga and Dig Dug (machines/galaga-board) against MAME's own driver for them, as checks/mame-board.ts compares a board: programs of UGM's own for the three Z80s and for the helper chips, with
// pictures, colours and maps from random bytes. checks/galaga-sound-mame.ts compares the sounds.

import { BOARDS } from './arcade-boards.ts';
import { assembleZ80 } from './z80asm.ts';
import { random } from './m68k-blanks.ts';
import { checkOf, extent, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import type { GameSet, Sets } from '../web/sets.ts';

export type Random = (below: number) => number;
const isDigDug = (set: GameSet): boolean => set.root === 'dig_dug';
export const bytes = (r: Random, count: number): Uint8Array => Uint8Array.from({ length: count }, () => r(256));

const Z80 = (text: string): Uint8Array => assembleZ80(new Map([['p.asm', text]]), 'p.asm').memory;
// A Z80's program over random bytes, which begin at 0800.
export const over = (r: Random, text: string, count = 0x4000): Uint8Array => {
  const out = bytes(r, count);
  const code = Z80(text);
  out.fill(0, 0, 0x800);
  out.set(code.subarray(0, 0x800));
  return out;
};
export const put = (at: number, value: number): string => `        ld a, ${value}\n        ld (${at}), a\n`;

// The stack of each Z80 begins at `stack`, the second's 128 bytes below the first's. Does `turn` in the interrupt at the start of every vertical blank, with HL at the next of the random bytes; before, it does `first`. `which` is 0 for the first Z80 and 1 for the second, `nmi` what an NMI does.
export const byBlanks = (which: number, first: string, turn: string, nmi = '        retn\n', stack = 0x8b80): string => `
        org 0
        di
        im 1
        ld sp, ${stack - 0x80 * which}
        jp begin
        org 0x38
        jp blank
        org 0x66
${nmi}
        org 0x100
blank   xor a
        ld (${0x6820 + which}), a
        ld (0x6830), a
${turn}
        ld a, h
        and 0x37
        or 8
        ld h, a
        ld a, 1
        ld (${0x6820 + which}), a
        ei
        ret
begin
${first}
        ld hl, 0x800
${put(0x6820 + which, 1)}
        ei
stay    jr stay
`;
export const START = put(0x6823, 1);
// A frame and a quarter: MAME's vertical blank at power-on has no end that the 51XX's timer would see.
export const WAIT = '        ld bc, 2500\nwait    dec bc\n        ld a, b\n        or c\n        jr nz, wait\n';
export const HALTED = Z80('        org 0\n        di\nstay    jr stay\n');

// Copies `count` random bytes to a place in `page` on, which the next random byte chooses among those that many bytes apart.
export const some = (page: number, across: number, count: number): string => `
        ld a, (hl)
        inc hl
        and ${across - 1}
        add a, ${page >> 8}
        ld d, a
        ld a, (hl)
        inc hl
        and ${256 - count}
        or ${page & 255}
        ld e, a
        ld bc, ${count}
        ldir
`;

// Pictures of lines of which some are empty.
export function patterns(r: Random, count: number): Uint8Array {
  const out = new Uint8Array(count);
  for (let i = 0; i < count; i += 16) {
    const how = r(8), one = r(256);
    for (let k = 0; k < 16; k++) out[i + k] = how < 3 ? 0 : how < 4 ? 255 : how < 6 ? (r(2) ? one : 0) : r(256);
  }
  return out;
}

// The picture, or its stars alone: in each vertical blank the first Z80 writes 128 bytes of the tiles, and in every eighth the picture's outputs, and the second Z80 writes 48 bytes of each of the sprites' three places.
function pictureRun(all: Sets, name: string, seed: number, stars = false): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const maincpu = over(r, byBlanks(0, `${START}        ld a, 7\n        ld (0x8800), a\n`, `
        ld a, (0x8800)
        inc a
        ld (0x8800), a
        and 7
        jr nz, tiles
        ld b, 8
        ld de, 0xa000
outputs ld a, (hl)
        inc hl
        ld (de), a
        inc de
        djnz outputs
tiles
${some(0x8000, 8, 64)}
${some(0x8000, 8, 64)}
`));
  const sub = over(r, byBlanks(1, '', [0x8b80, 0x9380, 0x9b80].map((page) => some(page, 1, 32) + some(page, 1, 16)).join('')));
  const proms = bytes(r, extent(set, 'proms'));
  for (let i = 0x20; i < proms.length; i++) if (stars || r(3) === 0) proms[i] = 15; // which is not drawn
  return {
    name: `${stars ? 'stars' : 'pictures'}, ${name}`, set: name, frames: 110, held: [],
    storages: {
      maincpu, sub, sub2: HALTED, proms, ...Object.fromEntries(['gfx1', 'gfx2', ...(isDigDug(set) ? ['gfx3'] : [])].map((x) => [x, patterns(r, extent(set, x))])),
      ...(isDigDug(set) ? { gfx4: bytes(r, extent(set, 'gfx4')) } : {}),
    },
  };
}

// The program of a helper chip: at each selection it does what its table says for the next of four turns. `turns` has at most 26 bytes each, which jump nowhere.
const JUMP = (at: number): number[] => [0x68 | (at >> 8), at & 255];
export const helper = (each: number[], turns: number[][]): Uint8Array => {
  const out = new Uint8Array(1024);
  const place = (at: number, code: number[]): void => out.set(code, at);
  place(0, JUMP(0x10));
  place(2, JUMP(0x20));
  place(0x10, [0x3e, 0x44, ...JUMP(0x12)]); // EN: the line, and the timer counts the falls of its line
  // The turn's number is at 0:0 of the RAM. LXI 0, LYI 0, then `each`, then L, a table by A.
  place(0x20, [...each, 0x58, 0x80, 0x0d, 0x3d, 2]);
  turns.forEach((turn, k) => {
    place(0x80 + 4 * k, JUMP(0x100 + 32 * k));
    // The turn's end: the next one's number, and RTI, which gives A, X and Y as they are.
    place(0x100 + 32 * k, [...turn, 0x58, 0x80, 0x90 | ((k + 1) & 3), 0x1d, 0x3c]);
  });
  return out;
};
// Gives the Z80 two half bytes, each what an instruction has put into A.
export const give = (low: number[], high: number[]): number[] => [...low, 0x23, 0x01, ...high, 0x21, 0x01];
export const from = (port: number): number[] => [0x80 | port, 0x13]; // LYI, INR

// The 51XX's stand-in gives the eight half bytes of the controls, the timer, and the sum of what it has been written; at each selection it adds K, whose bit 3 says whether the Z80 reads.
export const READER = helper([0x58, 0x81, 0x12, 0x0e, 0x1d], [
  give(from(0), from(1)), give(from(2), from(3)), give([0x16], [0x15]), give([0x81, 0x0d], [0x12]),
]);
const MODES = helper([], [give(from(0), from(1)), give(from(2), from(3)), give([0x12], [0x12]), give([0x95], [0x9a])]);

// The bus: in each vertical blank the first Z80 has the 06XX write 3 bytes to the 51XX and read 4, and on Dig Dug read 4 from the 53XX, all in its NMI; the second reads the DIP switches or, on Dig Dug, does what the random
// bytes say with the ER2055; the third counts its NMIs. The first Z80 keeps what it reads from 9000 on, the second from 9100 on, the third at 9200.
function busRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const dug = isDigDug(set);
  // An order: its control byte, how many bytes. 9300: what is left of the order's bytes; 9301: the next order's number; 9302, 9303: where the bytes go next.
  const orders = [[0xa1, 3], [0x71, 4], ...(dug ? [[0xd2, 4]] : []), [0x10, 0]];
  const maincpu = over(r, `${byBlanks(0, `${put(0x7100, 0x10)}${WAIT}${START}${put(0x9303, 0x90)}${put(0x9302, 0)}`, `
${dug ? [5, 6, 7].map((k) => `        ld a, (hl)\n        inc hl\n        ld (${0x6820 + k}), a\n`).join('') : ''}
        ld a, (0x7100)
        ld (0x90ff), a
        xor a
        ld (0x9301), a
        call order
`, `
        push af
        push de
        ld a, (0x7100)
        bit 4, a
        jr nz, reads
        ld a, (0x9302)
        ld (0x7000), a
        jr done
reads   ld de, (0x9302)
        ld a, (0x7000)
        ld (de), a
        ld a, e
        inc a
        and 0x7f
        ld e, a
        ld (0x9302), de
done    ld a, (0x9300)
        dec a
        ld (0x9300), a
        call z, order
        pop de
        pop af
        retn
`)}
order   push hl
        ld a, (0x9301)
        ld e, a
        inc a
        ld (0x9301), a
        ld d, 0
        ld hl, counts
        add hl, de
        ld a, (hl)
        ld (0x9300), a
        ld hl, controls
        add hl, de
        ld a, (hl)
        ld (0x7100), a
        pop hl
        ret
controls db ${orders.map(([c]) => c).join(', ')}
counts  db ${orders.map(([, n]) => n).join(', ')}
`);
  const sub = over(r, byBlanks(1, '        ld ix, 0x9100\n', dug ? `
        ld b, 8
pins    ld a, (hl)
        inc hl
        ld (0xb840), a
        ld a, (hl)
        inc hl
        and 7
        add a, 0x20
        ld e, a
        ld d, 0xb8
        ld a, (hl)
        inc hl
        ld (de), a
        ld a, (hl)
        inc hl
        ld (0xb840), a
        ld a, (0xb800)
        ld (ix+0), a
        inc ixl
        djnz pins
` : `
        ld b, 8
        ld de, 0x6800
pins    ld a, (de)
        inc de
        ld (ix+0), a
        inc ixl
        djnz pins
`));
  const sub2 = over(r, `
        org 0
        di
        ld sp, 0x8a80
stay    jr stay
        org 0x66
        ld a, (0x9200)
        inc a
        ld (0x9200), a
        ld a, (0x8000)
        ld (0x9201), a
        retn
`);
  const held = Array.from({ length: frames }, (_, i) => [0, 1].map(() => (i === 0 ? 0 : r(65536) & 0xbfff))); // MAME stretches the service button's signal
  return { name: `the bus, ${name}`, set: name, storages: { maincpu, sub, sub2, n51xx: READER, ...(dug ? { n53xx: MODES } : {}) }, frames, held };
}

const NAMES = ['galaga', 'digdug'];

export const GALAGA: BoardCheck = {
  id: 'galaga-mame',
  machine: 'galaga-board',
  files: ['galaga-board/galaga-board', 'galaga-board/shared', 'namco-06xx/namco-06xx', 'mb88xx/mb88xx', 'namco-wsg/namco-wsg', 'er2055/er2055', 'sound-circuit/sound-circuit', 'z80/z80', 'cabinet/cabinet'].map((f) => `machines/${f}.ugm`),
  ports: BOARDS.find((b) => b.machine === 'galaga-board')!.ports,
  frameTicks: () => 50688,
  memory: () => [{ storage: 'board.ram', bytes: 1, cpu: ':maincpu', from: 0x8000, to: 0x87ff }, { storage: 'board.ram', at: 0xb80, bytes: 1, cpu: ':sub', from: 0x8b80, to: 0x8bff }, { storage: 'board.ram', at: 0xc00, bytes: 1, cpu: ':sub2', from: 0x9000, to: 0x93ff }],
  runs: (all) => [...NAMES.map((name, k) => pictureRun(all, name, 211 + k)), pictureRun(all, 'galaga', 213, true), ...NAMES.map((name, k) => busRun(all, name, 215 + k, 60))],
  seen: [
    { pictures: 'd4d3758a497563b7ecf32baa75fb73a40f52c46d052085edd884459696e1e22f', memory: 'd65a5cbdd75a7eedc434c76cc634035f56d4b8f1072e92cc1af7147785878781' },
    { pictures: '07d19318651ab4be0dc6066add992892496dec39561afd2301655a8245c43f05', memory: 'fe57795d8fddfe2ee376fcb16ebc22c1b7a0c5fb70127422026a3658869bb627' },
    { pictures: 'c2598b0c3a8a402e8da95498a18132d879f5f49751de09a1a3d88b08aa4e194d', memory: 'a97c7bb841693819ad4ca6b154c15430627ee765663fd55d108ad8ff0c8f503f' },
    { pictures: 'ee8eb0720bd43b3de9f3a8e92bede1ebe97aa2a0c96dc6f504df93d2b51056a5', memory: '64888a90e0356f6324c7e6cb6d3f857f5427a334188c063319ceded08adb5da5' },
    { pictures: 'ee8eb0720bd43b3de9f3a8e92bede1ebe97aa2a0c96dc6f504df93d2b51056a5', memory: 'c231cadde86413d22627e152eefe93b2ff890e24a2a1006849e75372c96d53b2' },
  ],
};

export const galagaMame = checkOf(GALAGA);
