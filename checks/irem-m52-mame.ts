// Irem's boards of 1982 and 1983 (machines/irem-m52) against MAME's own drivers for them, as checks/mame-board.ts compares a
// board: programs of UGM's own for the Z80 and the MC6803, with pictures and colours from random bytes. The sound itself is not
// compared, because MAME's comes out of a model of the board's transistors; its chips have checks of their own.

import { assembleZ80 } from './z80asm.ts';
import { SILENT, soundBoardProgram } from './irem-m62-mame.ts';
import { random } from './m68k-blanks.ts';
import { checkOf, extent, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import type { GameSet, Sets } from '../web/sets.ts';

const boardOf = (set: GameSet): number => Number(/BOARD = (\d)/.exec(set.root)?.[1] ?? 0);
const z80 = (source: string): Uint8Array => assembleZ80(new Map([['p.asm', source]]), 'p.asm').memory;
const bytes = (r: (below: number) => number, count: number, below = 256): Uint8Array => Uint8Array.from({ length: count }, () => r(below));

// `start` once, and `turn` at the start of every vertical blank, with HL at the next of the random bytes. Traverse USA's
// interrupt lasts until the vertical blank ends, so the program lets none come for that long after a turn.
const program = (start: string, turn: string): Uint8Array => z80(`
        org 0
        di
        im 1
        ld sp, 0xe7f8
        jp start
        org 0x38
        push af
        ld a, 1
        ld (0xe000), a
        pop af
        ret
start   ld a, 1
        ld (0xd001), a
${start}
        ld hl, 0x400
        xor a
        ld (0xe000), a
        ei
wait    ld a, (0xe000)
        or a
        jr z, wait
        xor a
        ld (0xe000), a
${turn}
        ld bc, 250
after   dec bc
        ld a, b
        or c
        jr nz, after
        ei
        jp wait
`).slice(0, 0x400);

const next = (then: string): string => `        ld a, (hl)\n        inc hl\n${then}`;
const to = (address: number): string => next(`        ld (${address}), a\n`);
// `count` bytes to a random place of the `length` bytes from `at` on.
const copy = (at: number, length: number, count: number): string => `
${next(`        and ${(length - 1) >> 8}\n        add a, ${at >> 8}\n        ld d, a\n`)}
${next(`        and ${0x100 - count}\n        ld e, a\n`)}
        ld bc, ${count}
        ldir
`;

// What the picture's program of each board does, and how many random bytes a turn takes.
const PICTURES: { start: string; turn: string; takes: number }[] = [
  { start: '        out (0), a\n', turn: [0, 0x40, 0x60, 0x80, 0xa0, 0xc0].map((p) => next(`        out (${p}), a\n`)).join('') + copy(0xc800, 0x100, 32) + copy(0x8000, 0x800, 64), takes: 106 },
  {
    start: '',
    turn: `${copy(0xc800, 0x100, 32)}${copy(0x8000, 0x800, 64)}${copy(0x9000, 0x100, 64)}
${next('        and 0xe0\n        ld e, a\n')}
        ld d, 0x91
        ld b, 32
lean    ld a, (hl)
        inc hl
        add a, a
        sbc a, a
        ld (de), a
        inc de
        djnz lean
`,
    takes: 199,
  },
  {
    start: `        ld (0xa800), a
        ld (0xe7fe), sp
        ld sp, 0xa000
        ld de, 0x5ac3
        ld b, 128
panel
${'        push de\n'.repeat(16)}
        djnz panel
        ld sp, (0xe7fe)
`,
    turn: `${[0xa000, 0xa200, 0xa400].map(to).join('')}${next(`        and 3
        cp 1
        ld a, 0
        adc a, a
        ld (0xa800), a
`)}${copy(0xc800, 0x100, 32)}${copy(0x8000, 0x1000, 64)}${copy(0x9000, 0x1000, 64)}`,
    takes: 170,
  },
  { start: '', turn: to(0x9000) + to(0xa000) + copy(0xc800, 0x200, 64) + copy(0x8000, 0x1000, 64), takes: 134 },
];

function promsOf(board: number, r: (below: number) => number): Uint8Array {
  const proms = bytes(r, 0x520);
  proms.set(bytes(r, 0x100, board === 0 ? 32 : 256), 0x220);
  return proms;
}

// The picture: in each vertical blank the program writes the scroll, whether the picture is upside down, 8 or 16 sprites, 64 bytes of
// tiles, and what else the board draws from. All from random bytes.
function pictureRun(all: Sets, name: string, seed: number): BoardRun {
  const set = setOf(all, name);
  const board = boardOf(set);
  const r = random(seed);
  const { start, turn, takes } = PICTURES[board];
  const maincpu = bytes(r, extent(set, 'maincpu'));
  maincpu.set(program(start, next('        rrca\n        rrca\n        and 1\n        ld (0xd001), a\n') + turn), 0);
  return {
    name: `pictures, ${name}`, set: name, frames: Math.min(110, Math.floor((maincpu.length - 0x400) / (takes + 1))), held: [],
    storages: { maincpu, soundcpu: SILENT.slice(0x8000), tiles: bytes(r, 0x6000), sprites: bytes(r, 0xc000), scenery: bytes(r, 0x3000), proms: promsOf(board, r) },
  };
}

// The bus: in each vertical blank the program reads the five input ports, writes and reads what else the board has to read, and gives the
// sound board an order, first with bit 7 = 0 and then with 1. It keeps all that it reads. MAME gives Tropical Angel's board another
// frame than UGM, so the sound board's processor only waits there.
function busRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const set = setOf(all, name);
  const board = boardOf(set);
  const r = random(seed);
  const keep = '        ld (de), a\n        inc de\n';
  const maincpu = bytes(r, extent(set, 'maincpu'));
  maincpu.set(program('        ld a, 0x80\n        ld (0xd000), a\n        ld (0xa800), a\n        ld de, 0xe100\n', `
${[0, 1, 2, 3, 4].map((p) => `        ld a, (${0xd000 + p})\n${keep}`).join('')}
${board === 0 ? `${next('        out (0x40), a\n')}        ld a, (0x8800)\n${keep}` : ''}
${board === 1 ? `${to(0x9123)}        ld a, (0x9123)\n${keep}` : ''}
${board === 2 ? `${to(0xc834)}        ld a, (0xc834)\n${keep}${to(0xa400)}        ld a, (0xa400)\n${keep}` : ''}
        ld a, (hl)
        and 0x7f
        ld (0xd000), a
        ld b, 200
later   djnz later
        ld a, (hl)
        or 0x80
        ld (0xd000), a
        inc hl
`), 0);
  const held = Array.from({ length: frames }, (_, k) => [0, 1].map(() => (k === 0 ? 0 : r(65536) & 0xbfff))); // MAME stretches the service button's signal
  const sound = board === 1 ? SILENT : soundBoardProgram(board === 2 ? 0x2000 : 0x1000);
  return { name: `the bus, ${name}`, set: name, storages: { maincpu, soundcpu: board === 2 ? sound : sound.slice(0x8000), proms: promsOf(board, r) }, frames, held };
}

const NAMES = ['mpatrol', 'troangel', '10yard', 'travrusa'];

export const IREM_M52: BoardCheck = {
  id: 'irem-m52-mame',
  machine: 'irem-m52',
  files: ['irem-m52/irem-m52', 'irem-m62/irem-sound', 'z80/z80', 'm6800/m6800', 'm6800/m6803', 'ay38910/ay38910', 'msm5205/msm5205', 'cabinet/cabinet'].map((f) => `machines/${f}.ugm`),
  ports: [{ tag: 'IN0', or: ['SYSTEM'], bits: 8 }, { tag: 'IN1', or: ['P1'], bits: 8 }, { tag: 'IN2', or: ['P2'], bits: 8 }, { tag: 'DSW1', bits: 8 }, { tag: 'DSW2', bits: 8 }],
  frameTicks: () => 282 * 192,
  memory: () => [{ storage: 'ram', bytes: 1, cpu: ':maincpu', from: 0xe000, to: 0xe7ef }, { storage: 'sounds.cpu.ram', bytes: 1, cpu: ':irem_audio:iremsound', from: 0x80, to: 0xdf }],
  runs: (all) => [...NAMES.map((name, k) => pictureRun(all, name, 61 + k)), ...NAMES.map((name, k) => busRun(all, name, 71 + k, 60))],
  seen: [
    { pictures: '4c1b849f3912555c003aab41c58a317fa9026ad1480a552207a82e79cde955b8', memory: '8378cf66af72b7b288185379a7bb28c562587780d9491a94b3b6d8df5a77d3dd' },
    { pictures: '681567b815a332b935bbdd2a86bb3c4146bd192ffc234aeda37d5f685d9ba6d6', memory: '8378cf66af72b7b288185379a7bb28c562587780d9491a94b3b6d8df5a77d3dd' },
    { pictures: '3eee9f92e5443a56036d9fa5d8ddedf02cf25c1b9610405296e5950a816115f3', memory: '8378cf66af72b7b288185379a7bb28c562587780d9491a94b3b6d8df5a77d3dd' },
    { pictures: '828ca943dcfdd8f6195e50a06a0337ac08a7fa060faedb40c45200a54c4d8d60', memory: '8378cf66af72b7b288185379a7bb28c562587780d9491a94b3b6d8df5a77d3dd' },
    { pictures: '3dc69eaeae048621951255a619558ece1fd62dbca454510435eeca0821c134bd', memory: 'df097f5bf1ae568152ef7fea80b67665758344171c0cd76d54e319775ea8b218' },
    { pictures: '94cd7ad76ab7092b58aee3efd1129f5a7d7ca6041116e024cfea145174903b3c', memory: '47bc989b5bba0790d47288ce1a98ad5dde2e3b073641b6e8cbc09a89cf6a3160' },
    { pictures: '173695ed50a7d7fb68cf3163ae3030cac4508c33595ab1bb6402a400ddcc6b4a', memory: 'ba7b4e0ff53e6a7622da214d2da3796f5cf0ebff9fe2cc29f18a612d1e6a221b' },
    { pictures: '391c1bb6557a06b4aacc6fd750b19c7795c8585858c2c24046f04ff7e1167cc9', memory: 'fae74a7d68b2a1f3809c4986059deeeac4b5d1927e57656e523f48f108d6e903' },
  ],
};
export const iremM52Mame = checkOf(IREM_M52);
