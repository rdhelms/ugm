// Universal's boards of 1981 and 1982 (machines/lady-bug) against MAME's own drivers for them, as checks/mame-board.ts compares a board: programs of
// UGM's own for the Z80, with pictures, colours, maps, tones and noise from random bytes.

import { BOARDS } from './arcade-boards.ts';
import { assembleZ80 } from './z80asm.ts';
import { random } from './m68k-blanks.ts';
import { checkOf, extent, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import type { GameSet, Sets } from '../web/sets.ts';

type Random = (below: number) => number;
const z80 = (source: string): Uint8Array => assembleZ80(new Map([['p.asm', source]]), 'p.asm').memory;

// What the programs know of each board: where its RAM, the picture's memories and registers, the controls and the sound chips are.
type Known = { ram: number; memories: [at: number, length: number][]; registers: number[]; controls: number[]; sound: number[] };
const LADY_BUG: Known = { ram: 0x6000, memories: [[0xd000, 0x400], [0xd400, 0x400], [0x7000, 0x400]], registers: [0xa000], controls: [0x9000, 0x9001, 0x9002, 0x9003, 0xe000], sound: [0xb000, 0xc000] };
const MR_DO: Known = { ram: 0xe000, memories: [[0x8000, 0x800], [0x8800, 0x800], [0x9000, 0x100]], registers: [0x9800, 0xf000, 0xf800], controls: [0xa000, 0xa001, 0xa002, 0xa003], sound: [0x9801, 0x9802] };
const isMrDo = (set: GameSet): boolean => set.root.includes('BOARD = 1');
const knownOf = (set: GameSet): Known => (isMrDo(set) ? MR_DO : LADY_BUG);

// The ROM's bytes, of which one in 16 is 0, for the sprite that ends a row of Lady Bug's.
const bytes = (r: Random, count: number): Uint8Array => Uint8Array.from({ length: count }, () => (r(16) ? r(256) : 0));

// The program does `turn` in every vertical blank, with HL at the next of the random bytes and DE at the next free place of the RAM. On Mr. Do!'s
// board the interrupt tells it of the blank, on Lady Bug's bit 7 of the second controls; there an interrupt and an NMI are coins, each of which it counts.
const program = (set: GameSet, turn: string): Uint8Array => {
  const { ram } = knownOf(set);
  const count = (at: number) => `        push af\n        ld a, (${ram + at})\n        inc a\n        ld (${ram + at}), a\n        pop af\n`;
  return z80(`
        org 0
        di
        im 1
        ld sp, ${ram + 0xffe}
        jp begin
        org 0x38
${count(0)}        ei
        ret
        org 0x66
${count(1)}        retn
begin   ld hl, 0x400
        ld de, ${ram + 0x100}
        ei
wait
${isMrDo(set) ? `        ld a, (${ram})\n        or a\n        jr z, wait\n        xor a\n        ld (${ram}), a\n` : '        ld a, (0x9001)\n        rla\n        jr c, wait\nshown   ld a, (0x9001)\n        rla\n        jr nc, shown\n'}
${turn}
        jp wait
`).slice(0, 0x400);
};

// The picture ROMs, in parts of 32 bytes: some all 0, some all 1, some of one byte here and there, the others random.
function pictures(r: Random, count: number): Uint8Array {
  const out = new Uint8Array(count);
  for (let i = 0; i < count; i += 32) {
    const how = r(8), one = r(256);
    for (let k = 0; k < 32; k++) out[i + k] = how < 3 ? 0 : how < 4 ? 255 : how < 6 ? (r(2) ? one : 0) : r(256);
  }
  return out;
}

// The picture: in each vertical blank the program writes the registers, of which one turns the tiles around, and copies 64 bytes to each of the memories.
function pictureRun(all: Sets, name: string, seed: number): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const { memories, registers } = knownOf(set);
  const next = (then: string): string => `        ld a, (hl)\n        inc hl\n${then}`;
  const maincpu = bytes(r, extent(set, 'maincpu'));
  maincpu.set(program(set, registers.map((at, k) => next(`${k ? '' : '        and 1\n'}        ld (${at}), a\n`)).join('') + memories.map(([at, length]) => `
${next(`        and ${(length - 1) >> 8}\n        add a, ${at >> 8}\n        ld d, a\n`)}
${next('        and 0xc0\n        ld e, a\n')}
        ld bc, 64
        ldir
`).join('')), 0);
  return { name: `pictures, ${name}`, set: name, frames: 110, held: [], storages: { maincpu, ...Object.fromEntries(['tiles', 'sprites'].map((x) => [x, pictures(r, extent(set, x))])), proms: bytes(r, extent(set, 'proms')) } };
}

// The bus: in each vertical blank the program reads the controls, and writes and reads the memories. On Mr. Do!'s board it gives the PAL five bytes, one after the
// other of all 256, and keeps its answers.
function busRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const { ram, memories, controls } = knownOf(set);
  const keep = '        ld (de), a\n        inc de\n';
  const maincpu = bytes(r, extent(set, 'maincpu'));
  maincpu.set(program(set, `
${controls.map((at) => `        ld a, (${at})\n${keep}`).join('')}
${memories.slice(0, 2).map(([at, length]) => at + r(length)).map((at) => `        ld a, (hl)\n        inc hl\n        ld (${at}), a\n        ld a, (${at ^ 1})\n${keep}        ld a, (${at})\n${keep}`).join('')}
${isMrDo(set) ? `        ld a, (0x9803)\n${keep}        ld a, (${ram + 2})\n        ld c, a\n${`        ld a, c\n        ld (${0x8800 + r(0x800)}), a\n        inc c\n        ld a, (0x9803)\n${keep}`.repeat(5)}        ld a, c\n        ld (${ram + 2}), a\n` : ''}
`), 0);
  const held = Array.from({ length: frames }, (_, i) => [0, 1].map(() => (i === 0 ? 0 : r(65536) & 0xbfff))); // MAME stretches the service button's signal
  return { name: `the bus, ${name}`, set: name, storages: { maincpu }, frames, held };
}

// The sound: tones and noise of random periods and volumes. The program writes a table's bytes to the SN76489s: each row is an address, a value, and how many
// times 32 cycles to wait before the next. All takes a multiple of 32 cycles, so that each write falls at the same point between two samples.
// It turns them off, and then brings them to one state: until their first writes MAME's have the period 0, UGM's 1024. When the program writes the period 1
// between the 7168th step and the 8192nd, both change each output in the same steps from then on.
function soundRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const { sound: chips } = knownOf(set);
  const rows: [address: number, value: number, wait: number][] = [];
  const every = (values: number[], wait: number): void => { for (const at of chips) for (const v of values) rows.push([at, v, 1]); rows.at(-1)![2] = wait; };
  every([0x9f, 0xbf, 0xdf, 0xff], 130);
  every([0x81, 0xa1, 0xc1, 0xe3], 250);
  every([0x9f], 250);
  every([0xe4], 1);
  while (rows.length < 0x6e0) {
    rows.push([chips[r(2)], 0x80 | r(128), 1]);
    if (r(2)) rows.push([rows.at(-1)![0], r(64), 1 + r(200)]);
  }
  const rom = z80(`
        org 0
        di
        ld bc, 4614
quiet   dec bc
        ld a, b
        or c
        jp nz, quiet
        ld b, 0
        ld hl, 0x400
        ld a, 0
        nop
        nop
        nop
next    ld e, (hl)
        inc hl
        ld d, (hl)
        inc hl
        ld a, (hl)
        inc hl
        ld (de), a
        ld c, (hl)
        inc hl
        ld a, 0
        nop
        nop
        nop
        nop
        nop
wait    dec bc
        ld a, b
        or c
        nop
        nop
        jp nz, wait
        jp next
`);
  const maincpu = new Uint8Array(0x2000);
  maincpu.set(rom.slice(0, 0x100));
  rows.forEach(([at, value, wait], i) => maincpu.set([at & 0xff, at >> 8, value, wait], 0x400 + 4 * i));
  const rate = isMrDo(set) ? 128125 : 125000;
  return { name: `the sound, ${name}`, set: name, storages: { maincpu }, frames, held: [], sound: { rate, samples: Math.floor(rate * frames * 0.016), skip: 1 } };
}

const NAMES = ['ladybug', 'snapjack', 'cavenger', 'mrdot'];

export const LADY_BUG_BOARD: BoardCheck = {
  id: 'lady-bug-mame',
  machine: 'lady-bug',
  files: ['lady-bug/lady-bug', 'z80/z80', 'sn76489/sn76489', 'cabinet/cabinet'].map((f) => `machines/${f}.ugm`),
  ports: BOARDS.find((b) => b.machine === 'lady-bug')!.ports,
  frameTicks: () => 68500, // more than the longest
  memory: (set) => [{ storage: 'ram', bytes: 1, cpu: ':maincpu', from: knownOf(set).ram, to: knownOf(set).ram + 0xfef }],
  // MAME has a sample of the SN76489s for each two cycles, and gives the mean of 16.
  // At Mr. Do!'s rate, of which 1/50 s is not a whole number of samples, it has one more silent sample at the beginning.
  sound: (_, __, set) => {
    let count = 0;
    let sums = [0, 0];
    return {
      first: isMrDo(set) ? -1 : 0, each: 2, strobe: 'tone1.clock', signals: ['tone1.level', 'tone2.level'],
      mix: (all) => {
        if (count >= 16 * 3500) all.forEach((v, i) => { sums[i] += v / 32768; });
        if (count++ % 16 !== 15) return null;
        const parts = sums.map((n) => Math.fround(n / 16) * Math.fround(0.5));
        sums = [0, 0];
        return Math.trunc(parts.reduce((n, v) => Math.fround(n + Math.fround(v)), 0) * 32767);
      },
    };
  },
  runs: (all) => [...NAMES.map((name, k) => pictureRun(all, name, 161 + k)), ...NAMES.map((name, k) => busRun(all, name, 171 + k, 60)), soundRun(all, 'ladybug', 181, 40), soundRun(all, 'mrdot', 182, 40)],
  seen: [
    { pictures: '30b9f4a02bf7f88bb0371a121af3471e5e90c24f0c5738a3b11159f3ce06b8ea', memory: '9d4e9038bfe86a9c97688e56ccd91c848bbef20d631a7cce970645162bd478ef' },
    { pictures: '60e039fc2d81bdfacb1b63b5171b62e3f36e87c08eea472fe1720d94c584ac2d', memory: '9d4e9038bfe86a9c97688e56ccd91c848bbef20d631a7cce970645162bd478ef' },
    { pictures: '93bc782d9215a81407d1f3536db5d0cf2794f11ae9dce527fe01eb2f90898b94', memory: '9d4e9038bfe86a9c97688e56ccd91c848bbef20d631a7cce970645162bd478ef' },
    { pictures: 'a0053de7f017e65c7becf3150a06025ac3fa55246abb245c190351959fb61a53', memory: '9d4e9038bfe86a9c97688e56ccd91c848bbef20d631a7cce970645162bd478ef' },
    { pictures: '598ddbfa658eaf70a2e0c50fa12f914c28a4496bbb150a21d6d77d73b0d8c55d', memory: '3546098977e6965ef48c5593a7b216a7338ca8fd2b759ff68f48194046cc48ac' },
    { pictures: '598ddbfa658eaf70a2e0c50fa12f914c28a4496bbb150a21d6d77d73b0d8c55d', memory: 'fcb349199d32118cc83fba77663ef3bae415ac19ec575b06e22fb8e4dffae5cc' },
    { pictures: '598ddbfa658eaf70a2e0c50fa12f914c28a4496bbb150a21d6d77d73b0d8c55d', memory: '4bf82029c5ab8d2a4898cbf64bad4a8fdbff933bffcb80fb008e619611b30761' },
    { pictures: '788ae0147bdf979a6575938ca2d7d4403788588f7be2010f03776c968fd1ab49', memory: 'ef8fd4893ee708124f1d34b0eedba3ffc12b0b9b8cfa323f3cb99ccde768e573' },
    { pictures: 'aeef9eec335e3b38deb6b37aaeca1def7f402b18712b60eb8a26312af35b3d47', memory: '9d4e9038bfe86a9c97688e56ccd91c848bbef20d631a7cce970645162bd478ef', sound: 'bd08e489fe72176e691cb8d5b5ef687b63e5db822e851f5a413fda4e380744d8' },
    { pictures: '41c76c437440973716c485e1d9d969c2cca93ba85fe3146a6d4a775b8b336782', memory: '9d4e9038bfe86a9c97688e56ccd91c848bbef20d631a7cce970645162bd478ef', sound: 'e3ac19fa4ae6504730e57fae012e7a9c47134319a29b7408a9e2116b09033344' },
  ],
};

export const ladyBugMame = checkOf(LADY_BUG_BOARD);
