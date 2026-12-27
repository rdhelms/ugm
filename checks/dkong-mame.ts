// Nintendo's boards of Donkey Kong and Donkey Kong Junior (machines/dkong-board) against MAME's own driver for them, as checks/mame-board.ts compares a board: programs of UGM's own for the Z80 and
// the sound processor, with pictures, colours and maps from random bytes. checks/dkong-sound-mame.ts compares the sounds.

import { BOARDS } from './arcade-boards.ts';
import { assemble8048 } from './asm8048.ts';
import { assembleZ80 } from './z80asm.ts';
import { random } from './m68k-blanks.ts';
import { checkOf, extent, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import type { GameSet, Sets } from '../web/sets.ts';

type Random = (below: number) => number;
const isJunior = (set: GameSet): boolean => set.root.includes('JR = 1');

// The Z80 does `turn` in the NMI at the start of every vertical blank, with HL at the next of the random bytes and DE at the next free place of the RAM. Before, it does `first`.
const program = (first: string, turn: string): Uint8Array => assembleZ80(new Map([['p.asm', `
        org 0
        di
        ld sp, 0x6be0
        jp begin
        org 0x66
        ld a, (0x7d00)
${turn}
        xor a
        ld (0x7d84), a
        inc a
        ld (0x7d84), a
        retn
begin
${first}
        ld a, 1
        ld (0x7d84), a
stay    jp stay
`]]), 'p.asm').memory.slice(0, 0x800);

const next = (then: string): string => `        ld a, (hl)\n        inc hl\n${then}`;
const put = (at: number, value: number): string => `        ld a, ${value}\n        ld (${at}), a\n`;

// Has the 8257 copy `count` bytes, as the games do.
const copy = (from: number, to: number, count: number, mode = 0x53): string => [
  [0x7d85, 0], [0x7808, mode], [0x7800, from & 255], [0x7800, from >> 8], [0x7801, (count - 1) & 255], [0x7801, 0x40 | ((count - 1) >> 8)],
  [0x7802, to & 255], [0x7802, to >> 8], [0x7803, (count - 1) & 255], [0x7803, 0x80 | ((count - 1) >> 8)], [0x7d85, 1], [0x7d85, 0],
].map(([at, value]) => put(at, value)).join('');

// Parts of 16 bytes: some all 0, some all 1, some of one byte here and there, the others random.
function patterns(r: Random, count: number): Uint8Array {
  const out = new Uint8Array(count);
  for (let i = 0; i < count; i += 16) {
    const how = r(8), one = r(256);
    for (let k = 0; k < 16; k++) out[i + k] = how < 3 ? 0 : how < 4 ? 255 : how < 6 ? (r(2) ? one : 0) : r(256);
  }
  return out;
}
const bytes = (r: Random, count: number): Uint8Array => Uint8Array.from({ length: count }, () => r(256));

// A sound processor that does nothing.
const SILENT = assemble8048('here:   JMP here\n', 0x1000);

// The picture: in each vertical blank the 8257 copies 96 sprites, and the program writes the registers, 64 tiles, and 64 bytes of the next sprites.
function pictureRun(all: Sets, name: string, seed: number): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const maincpu = bytes(r, extent(set, 'maincpu'));
  const registers = [...(isJunior(set) ? [0x7c80] : []), 0x7d82, 0x7d83, 0x7d86, 0x7d87];
  maincpu.set(program(`
        ld hl, 0x800
`, `${copy(0x6900, 0x7000, 0x180)}
${registers.map((at) => next(`        ld (${at}), a\n`)).join('')}
${next('        and 3\n        add a, 0x74\n        ld d, a\n')}
${next('        and 0xc0\n        ld e, a\n')}
        ld bc, 64
        ldir
        ld d, 0x69
${next('        and 0xc0\n        ld e, a\n')}
        ld bc, 64
        ldir
`), 0);
  return { name: `pictures, ${name}`, set: name, frames: 110, held: [], storages: { maincpu, soundcpu: SILENT, ...Object.fromEntries(['tiles', 'sprites'].map((x) => [x, patterns(r, extent(set, x))])), proms: bytes(r, extent(set, 'proms')).map((v) => v & 15) } }; // PROMs of 4 bits
}

// What the sound processor is told: at each interrupt it adds what it reads to the 32 bytes from 20 on, each turned left before: the order, its port 2, T0 and T1, and on Donkey Kong's board a byte of the tunes. Bit 4 of
// its port 2 is then bit 0 of the order, which the Z80 reads.
const listener = (junior: boolean): string => `
        MOV R0, #$20
loop:   JNI told
        JMP loop
told:   MOV A, #$ff
        OUTL P2, A
        MOVX A, @R0
        MOV R4, A
        CALL keep
        IN A, P2
        CALL keep
        CLR A
        JNT0 first
        ORL A, #1
first:  JNT1 second
        ORL A, #2
second: CALL keep
${junior ? '' : `        MOV A, R4
        ANL A, #7
        ORL A, #$30
        OUTL P2, A
        MOV A, R0
        SWAP A
        MOV R1, A
        MOVX A, @R1
        CALL keep
`}        MOV A, R4
        CPL A
        ANL A, #1
        SWAP A
        ORL A, #$ef
        OUTL P2, A
done:   JNI done
        JMP loop
keep:   XCH A, @R0
        RL A
        XRL A, @R0
        MOV @R0, A
        INC R0
        MOV A, R0
        ORL A, #$20
        ANL A, #$3f
        MOV R0, A
        RET
`;

// The bus: in each vertical blank the program reads the controls, gives the sound processor an order and signals, writes all the 8257's registers and reads them again, and has it copy 32 bytes in the RAM.
function busRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const junior = isJunior(set);
  const keep = '        ld (de), a\n        inc de\n';
  const maincpu = bytes(r, extent(set, 'maincpu'));
  const registers = Array.from({ length: 16 }, (_, k) => 0x7800 + (k >> 1));
  const read = (at: number): string => `        ld a, (${at})\n${keep}`;
  maincpu.set(program(`
        ld hl, 0x800
        ld de, 0x6000
        ld bc, 0x800
        ldir
        ld hl, 0x800
        ld de, 0x6000
`, `${[0x7c00, 0x7c80, 0x7d00, 0x7d80].map(read).join('')}
${[0x7c00, 0x7d03, 0x7d04, 0x7d05, 0x7d06, ...(junior ? [0x7c81] : [])].map((at) => next(`        ld (${at}), a\n`)).join('')}
${put(0x7d80, 1)}
        ld b, 0
told    djnz told
${put(0x7d80, 0)}
${put(0x7808, 0x40)}
${registers.map((at) => next(`        ld (${at}), a\n`)).join('')}
${registers.map(read).join('')}
        bit 0, e
        jr nz, fill
${copy(0x6800, 0x6820, 32)}
        jr copied
fill
${copy(0x6810, 0x6840, 32, 0x43)}
copied
${read(0x7808)}
${read(0x7808)}
        ld a, l
        ld (0x6810), a
`), 0);
  const held = Array.from({ length: frames }, (_, i) => [0, 1].map(() => (i === 0 ? 0 : r(65536) & 0xbfff))); // MAME stretches the service button's signal
  const soundcpu = bytes(r, extent(set, 'soundcpu'));
  soundcpu.set(assemble8048(listener(junior), 0x100));
  if (!junior) for (const at of [0, 0x1000]) soundcpu.copyWithin(at + 0x800, at, at + 0x800); // its ROMs have 2 KiB
  return { name: `the bus, ${name}`, set: name, storages: { maincpu, soundcpu }, frames, held };
}

const NAMES = ['dkong', 'dkongjr'];

export const DKONG: BoardCheck = {
  id: 'dkong-mame',
  machine: 'dkong-board',
  files: ['dkong-board/dkong-board', 'sound-circuit/sound-circuit', 'i8257/i8257', 'i8048/i8048', 'z80/z80', 'cabinet/cabinet'].map((f) => `machines/${f}.ugm`),
  ports: BOARDS.find((b) => b.machine === 'dkong-board')!.ports,
  frameTicks: () => 50688,
  memory: () => [{ storage: 'ram', bytes: 1, cpu: ':maincpu', from: 0x6000, to: 0x6bcf }, { storage: 'sound_cpu.ram', at: 0x20, bytes: 1, cpu: ':soundcpu', space: 'data', from: 0x20, to: 0x3f }],
  runs: (all) => [...NAMES.map((name, k) => pictureRun(all, name, 191 + k)), ...NAMES.map((name, k) => busRun(all, name, 195 + k, 60))],
  seen: [
    { pictures: '3d7f24c8792b8d6cac50e89e216b2ed889a4a2c9d311ae8f31b4c9443cc99dea', memory: 'c688cffdafdaa7d0add8ffefa7171854b347e5cafc9bcd92124ce8805b45333d' },
    { pictures: '782868fddf48c11e29d79c8a056ee1691d2232174bfc6362013e69dc0875a59c', memory: 'c88a997709417e754fc2df2d75d187b757bd8c25664e3211ef290202b54a6462' },
    { pictures: '9d7fff07db9003d741aa36c2c4b7095e2697ca9f3bc900f29475a38f54217bf6', memory: '17d1d737ac15330144ad1f9525c9d619948ac114fd1dde3f11c31acfd8d9a4a2' },
    { pictures: '9d7fff07db9003d741aa36c2c4b7095e2697ca9f3bc900f29475a38f54217bf6', memory: '38a386324873b27fb95abe33b08f654ce444c6d8511b4ccdcdd31d9867cb9f26' },
  ],
};

export const dkongMame = checkOf(DKONG);
