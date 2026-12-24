// Bally Midway's MCR boards (machines/mcr) against MAME's own driver for them, as checks/mame-board.ts compares a board: programs of
// UGM's own for the Z80, the sound board's Z80 and the Turbo Cheap Squeak's 6809, with pictures, colours and tones from random bytes.

import { assemble6809 } from './asm6809.ts';
import { random } from './m68k-blanks.ts';
import { checkOf, extent, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import { assembleZ80 } from './z80asm.ts';
import { CONTROL, type GameSet, type Sets } from '../web/sets.ts';

const cpuOf = (set: GameSet): number => Number(/CPU = (\d)/.exec(set.root)?.[1] ?? 1);
export const z80 = (source: string): Uint8Array => assembleZ80(new Map([['p.asm', source]]), 'p.asm').memory;
export const bytes = (r: (below: number) => number, count: number): Uint8Array => Uint8Array.from({ length: count }, () => r(256));

export type Range = [at: number, length: number];
// Where each of the boards with the Z80 has its RAM, sprites, tiles, and the colours that it cannot read; and the bits of an address that its smaller memories leave out.
const PLACES: { ram: Range; sprites: Range; tiles: Range; colours: Range[]; mirrors: { ram: number; sprites: number; tiles: number } }[] = [
  { ram: [0x7000, 0x800], sprites: [0xf000, 0x200], tiles: [0xfc00, 0x400], colours: [[0xf400, 32], [0xf800, 32]], mirrors: { ram: 0x800, sprites: 0x200, tiles: 0 } },
  { ram: [0xc000, 0x800], sprites: [0xe000, 0x200], tiles: [0xe800, 0x800], colours: [], mirrors: { ram: 0x1800, sprites: 0x1600, tiles: 0x1000 } },
  { ram: [0xc000, 0x800], sprites: [0xe000, 0x200], tiles: [0xe800, 0x800], colours: [], mirrors: { ram: 0x1800, sprites: 0x1600, tiles: 0x1000 } },
  { ram: [0xe000, 0x800], sprites: [0xe800, 0x200], tiles: [0xf000, 0x800], colours: [[0xf800, 0x80]], mirrors: { ram: 0, sprites: 0x200, tiles: 0 } },
];

// `start` once, and `turn` at each interrupt but the first, with HL at the next of the random bytes. The interrupt is that of the timer's channel 3
// at the start of each picture, or, with `halves`, after the first that of channel 2 at the start of each half: MAME leaves out the one within the first picture.
// The port `watchdog` keeps the board from being reset.
export const program = (ram: number, start: string, turn: string, halves = false, watchdog = 0xe0): Uint8Array => z80(`
        org 0
        di
        im 2
        ld sp, ${ram + 0x7fe}
        jp begin
        org 0x10
        dw taken, taken, taken, taken
taken   ei
        reti
begin   ld a, 0
        ld i, a
        ld a, 0x10
        out (0xf0), a
${start}
        ld a, 0xd5
        out (0xf3), a
        ld a, 1
        out (0xf3), a
        ld hl, 0x600
        ei
        halt
${halves ? `        di
        ld a, 0x57
        out (0xf3), a
        ld a, 1
        out (0xf3), a
        ld a, 0xd5
        out (0xf2), a
        ld a, 1
        out (0xf2), a
        ei
` : ''}wait    halt
        out (${watchdog}), a
${turn}
        jp wait
`).slice(0, 0x600);

export const next = (then: string): string => `        ld a, (hl)\n        inc hl\n${then}`;
export const to = (address: number): string => next(`        ld (${address}), a\n`);
export const out = (port: number, mask = 0xff): string => next(`${mask === 0xff ? '' : `        and ${mask}\n`}        out (${port}), a\n`);
export const fill = ([at, length]: Range, from: number): string => `        ld hl, ${from}\n        ld de, ${at}\n        ld bc, ${length}\n        ldir\n`;
// 64 bytes to a random place of the memory.
export const copy = ([at, length]: Range): string => `
${next(`        and ${(length - 1) >> 8}\n        add a, ${at >> 8}\n        ld d, a\n`)}
${next('        and 0xc0\n        ld e, a\n')}
        ld bc, 64
        ldir
`;

// The picture ROMs: of the 8 x 8 pictures some are empty, some of one colour here and there, some random.
export function pictures(r: (below: number) => number, count: number): Uint8Array {
  const all = new Uint8Array(count);
  for (let i = 0; i < count; i += 16) {
    const how = r(8), one = r(256);
    if (how >= 3) for (let k = 0; k < 16; k++) all[i + k] = how < 6 ? (r(2) ? one : 0) : r(256);
  }
  return all;
}

// The picture: the memories are filled from the ROM; then at the start of each the program turns it around now and then, and writes the colours and 64 bytes of the others.
function pictureRun(all: Sets, name: string, seed: number): BoardRun {
  const set = setOf(all, name);
  const p = PLACES[cpuOf(set)];
  const r = random(seed);
  const maincpu = bytes(r, extent(set, 'maincpu'));
  const start = [p.sprites, p.tiles, ...p.colours].map((x) => fill(x, 0x600 + r(0x4000))).join('');
  const colours: Range[] = p.colours.length ? p.colours : [[p.tiles[0] + 0x780, 0x80]];
  const turn = `${next('        ld b, a\n')}${next('        and b\n        and 0x40\n        out (0), a\n')}${copy(p.sprites)}${copy(p.tiles)}${colours.map(([at, length]) => `        ld de, ${at}\n        ld bc, ${length}\n        ldir\n`).join('')}`;
  maincpu.set(program(p.ram[0], start, turn), 0);
  const roms = Object.fromEntries(['tiles', 'sprites'].map((x) => [x, pictures(r, extent(set, x))]));
  return { name: `pictures, ${name}`, set: name, frames: 40, held: [], storages: { maincpu, ...roms } };
}

// The sound board's program keeps each new byte of the first latch with the other three and what a register of each AY-3-8910 gives after it is written,
// gives their sum as its status, and counts its interrupts, whose counter it sets back.
export const SOUND_BUS = `
        org 0
        di
        im 1
        ld sp, 0x83fe
        jp begin
        org 0x38
        push af
        ld a, (0x8001)
        inc a
        ld (0x8001), a
        and 3
        jr nz, over
        ld a, (0xe123)
over    pop af
        ei
        ret
begin   ld hl, 0x8010
        ei
seek    ld a, (0x9000)
        ld b, a
        ld a, (0x8002)
        cp b
        jr z, seek
        ld a, b
        ld (0x8002), a
        ld c, 0
${[1, 2, 3].map((k) => `        ld a, (${0x9000 + k + 4 * k})\n        ld (hl), a\n        inc hl\n        add a, c\n        ld c, a\n`).join('')}
${[0xa000, 0xb000].map((at) => `        ld a, (0x9001)\n        and 7\n        ld (${at}), a\n        ld a, (0x9002)\n        ld (${at + 0x12}), a\n        ld a, (${at + 0x101})\n        ld (hl), a\n        inc hl\n`).join('')}
        ld a, c
        ld (0xc456), a
        ld a, (0xf00f)
        ld (hl), a
        inc hl
        jr seek
`;
// As much of the Turbo Cheap Squeak's: it keeps the four bits that come with each edge that it asked for, and gives back samples.
export const SQUEAK_BUS = `
        .org $e000
start:  LDS #$07fe
        LDX #$0000
        STX $07fa
        LDA #$ff
        STA $4000
        LDA #$f0
        STA $4001
        LDA #$07
        STA $4002
        LDA #$04
        STA $4003
        ANDCC #$ef
wait:   INC $07f8
        BRA wait
order:  LDX $07fa
        LDA $4000
        STA ,X+
        LDA $4001
        STA ,X+
        STA $5554
        COMA
        STA $7ffd
        LDA $4001
        STA ,X+
        STX $07fa
        RTI
        .org $fff8
        .word order, 0, 0, start
`;

const squeaks = (set: GameSet): boolean => set.loads.some((l) => l[1] === 'squeak');

// The controls that turn the cabinet's axes, for each player: in MAME a dial stays where it is.
export function turners(all: Sets, set: GameSet): number[] {
  const out = [0, 0, 0, 0];
  const turns = set.data.map((i) => all.data[i]).find(([storage]) => storage === 'turns')![1];
  for (let k = 0; k < 48; k += 12) for (const w of turns.slice(k, k + 2)) if ((w & CONTROL.none) === 0) out[(w >> 4) & 3] |= 1 << (w & 15);
  return out;
}

// The bus: at each half the program reads the ports, at any of their numbers, a timer that counts the clock and one that counts that one's zeros, writes and reads each memory,
// at any of its addresses, and gives the sound board four bytes; later it reads the status that comes of them.
function busRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const set = setOf(all, name);
  const p = PLACES[cpuOf(set)];
  const r = random(seed);
  const keep = '        ld (de), a\n        inc de\n';
  const maincpu = bytes(r, extent(set, 'maincpu'));
  const squeak = squeaks(set);
  const some = ([at, length]: Range, mirrors: number): number => (at + r(length)) | (r(65536) & mirrors);
  const memories = [some(p.sprites, p.mirrors.sprites), some(p.tiles, p.mirrors.tiles), some([p.ram[0] + 0x700, 0x80], p.mirrors.ram)];
  const start = `
        ld a, 0x07
        out (0xf0), a
        ld a, 0x64
        out (0xf0), a
        ld a, 0x57
        out (0xf1), a
        ld a, 0
        out (0xf1), a
        ld de, ${p.ram[0] + 0x10}
`;
  const turn = `
${out(0, 0x40)}${squeak ? `${next('        ld b, a\n        or 1\n        out (4), a\n')}        ld c, 100\nlate    dec c\n        jr nz, late\n        ld a, b\n        and 0xfe\n        out (4), a\n` : out(4)}
${[0, 1, 2, 3, 4].map((k) => `        in a, (${k + 8 * r(4)})\n${keep}`).join('')}
        in a, (0xf0)
${keep}        in a, (0xf1)
${keep}
${memories.map((at) => `${to(at)}        ld a, (${at ^ 1})\n${keep}        ld a, (${at})\n${keep}`).join('')}
${squeak ? '' : `${[0x1d, 0x1e, 0x1f].map((q) => out(q)).join('')}        ld a, e\n        out (0x1c), a\n        ld b, 0\nlater   djnz later\nlast    djnz last\n        in a, (0x17)\n${keep}`}
`;
  maincpu.set(program(p.ram[0], start, turn, true), 0);
  const ssio = new Uint8Array(0x4000);
  ssio.set(z80(SOUND_BUS).slice(0, 0x200));
  const rom = new Uint8Array(0x8000);
  for (const [at, b] of assemble6809(SQUEAK_BUS)) rom[at - 0x8000] = b;
  const free = turners(all, set).map((x) => 0xbfff & ~x); // MAME stretches the service button's signal
  const held = Array.from({ length: frames }, (_, k) => free.map((mask) => (k === 0 ? 0 : r(65536) & mask)));
  return { name: `the bus, ${name}`, set: name, storages: { maincpu, ...(squeak ? { squeak: rom } : { ssio }) }, frames, held };
}

// The sound: random tones and noise on one loudspeaker's AY-3-8910, each channel at the loudness that the PROM, of random bytes, gives for a number that
// the program writes first, because MAME changes a loudness only every 20 ms, and then for the time before too: the first 100 samples are left out. The program writes a table's bytes: each row is a register, a value, and how many
// times 32 cycles to wait before the next, so that each write falls at the same point between two samples. The runs begin after 26 ms of silence: MAME's recording
// gives one sample twice 20 ms after power-on.
export function soundRun(all: Sets, name: string, seed: number, frames: number, right: boolean, ram = PLACES[cpuOf(setOf(all, name))].ram[0], watchdog = 0xe0): BoardRun {
  const r = random(seed);
  const rows: [register: number, value: number, wait: number][] = [];
  for (let k = 0; k < 14; k++) rows.push([k, k === 7 ? 0xc0 | r(64) : k >= 8 && k < 11 ? r(16) : k === 13 ? 0 : k < 6 && k % 2 ? r(4) : r(256), 1]);
  while (rows.length < 0xc00) {
    const k = r(11);
    rows.push([k, k === 7 ? 0xc0 | r(64) : k >= 8 ? r(16) : k < 6 && k % 2 ? r(4) : r(256), 1 + r(120)]);
  }
  const at = right ? 0xb000 : 0xa000;
  const ports = [0xa000, 0xb000].flatMap((chip) => [[7, 0xc0], [14, r(256)], [15, r(128)]].map(([k, v]) => `        ld a, ${k}\n        ld (${chip}), a\n        ld a, ${v}\n        ld (${chip + 2}), a\n`)).join('');
  const rom = z80(`
        org 0
        di
${ports}
        ld bc, 2160
quiet   dec bc
        ld a, b
        or c
        jp nz, quiet
        ld hl, 0x400
        jp next
        org 0x80
next    ld a, (hl)
        inc hl
        ld (${at}), a
        ld a, (hl)
        inc hl
        ld (${at + 2}), a
        ld b, 0
        ld c, (hl)
        inc hl
        ld a, 0
        ld a, 0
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
  const ssio = new Uint8Array(0x4000);
  ssio.set(rom.slice(0, 0x100));
  rows.forEach((row, i) => ssio.set(row, 0x400 + 3 * i));
  const set = setOf(all, name);
  const maincpu = new Uint8Array(extent(set, 'maincpu'));
  maincpu.set(program(ram, '', '', false, watchdog));
  return { name: `the sound, ${right ? 'right' : 'left'}, ${name}`, set: name, storages: { maincpu, ssio, proms: bytes(r, 32) }, frames, held: [], sound: { rate: 125000, samples: Math.floor((125000 * frames) / 30) - 100, skip: 100, ...(right ? { right: true } : {}) } };
}

// The volume of a channel of an AY-3-8910 at each of its 16 levels as MAME computes it for these boards, by the description's volume for it.
const RESISTANCES = [15950, 15350, 15090, 14760, 14275, 13620, 12890, 11370, 10600, 8590, 7190, 5985, 4820, 3945, 3017, 2345];
const VOLUMES = [0, 148, 193, 252, 343, 476, 639, 1040, 1283, 2101, 2909, 3863, 5161, 6539, 8656, 10922];
const share = RESISTANCES.map((ohms, level) => { const up = 1 / ohms + (level ? 1 / 800000 : 0); return up / (up + 1 / 8000000 + 1 / 1000); });
const LEVELS = new Map(VOLUMES.map((v, level) => [v, Math.fround(((share[level] - share[0]) / (share[15] - share[0]) - 0.25) * 0.5)]));

// MAME's samples of the AY-3-8910s are eight times as many as these, of which its recording takes the mean of each sixteen.
export const heard: NonNullable<BoardCheck['sound']> = (_, right) => {
  const psg = right ? 'sound.psg2' : 'sound.psg1';
  let before: number[] | null = null;
  return {
    first: 0, strobe: 'sound.strobe', signals: [...['out_a', 'out_b', 'out_c'].map((o) => `${psg}.${o}`), right ? 'sound.right_loud' : 'sound.left_loud'],
    mix: ([a, b, c, loud]) => {
      const gains = [0, 7, 14].map((k) => Math.fround(((loud >> k) & 127) / 100));
      const now = [a, b, c].map((v) => LEVELS.get(v)!);
      if (!before) { before = now; return null; }
      const parts = now.map((v, k) => Math.fround(Math.fround(Math.fround((v + before![k]) / 2) * gains[k]) * Math.fround(0.33)));
      before = null;
      return Math.trunc(parts.reduce((n, v) => Math.fround(n + v), 0) * 32767);
    },
  };
};

const PICTURES = ['solarfox', 'kick', 'kickc', 'tron', 'domino', 'twotiger', 'journey', 'tapper', 'dotron', 'demoderb'];
const BUSES = ['solarfox', 'kickc', 'tron', 'wacko', 'twotiger', 'kroozr', 'journey', 'timber', 'dotron', 'demoderb'];

export const MCR: BoardCheck = {
  id: 'mcr-mame',
  machine: 'mcr',
  files: ['mcr/mcr', 'z80/z80', 'z80ctc/z80ctc', 'midway-ssio/midway-ssio', 'ay38910/ay38910', 'turbo-cheap-squeak/turbo-cheap-squeak', 'm6809/m6809', 'mos6520/mos6520', 'cabinet/cabinet'].map((f) => `machines/${f}.ugm`),
  ports: [
    ...['ssio:IP0', 'ssio:IP1', 'ssio:IP2', 'ssio:IP3', 'ssio:IP4'].map((tag) => ({ tag, bits: 8 })),
    { tag: 'ssio:IP1.ALT', or: ['ssio:IP1.ALT1', 'DIAL', 'DIAL2'], bits: 8 }, { tag: 'ssio:IP2.ALT', or: ['ssio:IP2.ALT1'], bits: 8 },
    { tag: 'ssio:IP1.ALT2', bits: 8 }, { tag: 'ssio:IP2.ALT2', bits: 8 },
  ],
  frameTicks: (root) => (/CPU = 3/.test(root) ? 166667 : 83200),
  memory: (set) => {
    const { ram: [at] } = PLACES[cpuOf(set)];
    return [{ storage: 'ram', bytes: 1, cpu: ':maincpu', from: at, to: at + 0x7ef },
      squeaks(set) ? { storage: 'speech.sound_ram', bytes: 1, cpu: ':tcs:cpu', from: 0, to: 0x7ef } : { storage: 'sound.sound_ram', bytes: 1, cpu: ':ssio:cpu', from: 0x8000, to: 0x83ef }];
  },
  sound: heard,
  runs: (all) => [...PICTURES.map((name, k) => pictureRun(all, name, 201 + k)), ...BUSES.map((name, k) => busRun(all, name, 221 + k, 30)),
    soundRun(all, 'tron', 241, 20, false), soundRun(all, 'tapper', 242, 20, true)],
  seen: [
    { pictures: 'e03b8d09ba0c9ea9cb8d4b4e305908dca9ec3dffa83bf7339d8fd96f5e77c96a', memory: '2a5b9ad88e1e3383247174bb2af46cb003de82930fc7983f610f567388b256dd' },
    { pictures: '329e09f606449dfb7a802a8e42c20294bcab3d67c115e54b5b2128cc5554f705', memory: '2a5b9ad88e1e3383247174bb2af46cb003de82930fc7983f610f567388b256dd' },
    { pictures: '732a215f7c33bd0d0679d453ac2284e3643450f289548abb211498fff7ffd1d9', memory: '2a5b9ad88e1e3383247174bb2af46cb003de82930fc7983f610f567388b256dd' },
    { pictures: '81d4271077ccc11aee1db73a737efda821f3de52a71177490d7e628091eabb82', memory: '2a5b9ad88e1e3383247174bb2af46cb003de82930fc7983f610f567388b256dd' },
    { pictures: '2b70da48ab70095b22b855ea46a26891f6b90c09bb0b950b526cbbbeb906745e', memory: '2a5b9ad88e1e3383247174bb2af46cb003de82930fc7983f610f567388b256dd' },
    { pictures: 'd7cd795f42e48de87f4330aa730e1c08d26a072656ff47863e03a28e327e89fe', memory: '2a5b9ad88e1e3383247174bb2af46cb003de82930fc7983f610f567388b256dd' },
    { pictures: '60bc225e4fcc64e372ee4e2f4ac626062350b64536fd07b75d87b7e7ed7634dd', memory: '2a5b9ad88e1e3383247174bb2af46cb003de82930fc7983f610f567388b256dd' },
    { pictures: 'ca6451dce926a18fd837a209f892408d02e61f37b3d9b52e171664f470b6c18a', memory: '2a5b9ad88e1e3383247174bb2af46cb003de82930fc7983f610f567388b256dd' },
    { pictures: 'ddecfd8e7fb1adc2f687ac2148f534ead5ca67eec2cf1588bad2276b6a397a0b', memory: '2a5b9ad88e1e3383247174bb2af46cb003de82930fc7983f610f567388b256dd' },
    { pictures: '9e12615de31ab96012f362d2dd1c1b1a9230d087f2eac991f17d63f043bb5d1c', memory: '9c0635a3fac78d98351039bc8cdc75f639543e75023f423fae2e64b81b1f7dd9' },
    { pictures: '6167227817a9d5fc278374597d0cf57b1edefdeb77dfde4190645c4044547376', memory: 'a5fc91845904cd296fbc1bd224e826edf257742841490ee7cc1adcbe9ca1a263' },
    { pictures: '6167227817a9d5fc278374597d0cf57b1edefdeb77dfde4190645c4044547376', memory: '4feec640102c2be1ad14cf721369098e63aac9ec6cdc22e70fb3aaf14daf313d' },
    { pictures: '6167227817a9d5fc278374597d0cf57b1edefdeb77dfde4190645c4044547376', memory: '61558d3036f50f34ff389797e03d2fcd2c1c46ab49d4fd6532a21c0022e191f7' },
    { pictures: '6167227817a9d5fc278374597d0cf57b1edefdeb77dfde4190645c4044547376', memory: '9eb7bb2048b014eaf1249ee9257a50146ba3f7a6a3f0b984355bc4b5e026f137' },
    { pictures: '6167227817a9d5fc278374597d0cf57b1edefdeb77dfde4190645c4044547376', memory: 'e82da16fdf2511ae371a8dd373ad534c27945e85e2ce8795febd4e51acbc6fe2' },
    { pictures: '6167227817a9d5fc278374597d0cf57b1edefdeb77dfde4190645c4044547376', memory: '9ceea6fde9b5d379b513d4db5ed18804773bbbf075b382a9de3cb9e37cc2672e' },
    { pictures: '6167227817a9d5fc278374597d0cf57b1edefdeb77dfde4190645c4044547376', memory: '105129c44badf93c9c405fa28cf6be6f9747fce74eb04be73b71773ac0552502' },
    { pictures: '6167227817a9d5fc278374597d0cf57b1edefdeb77dfde4190645c4044547376', memory: 'cff506a6965451865b396dcc672347db552d57ce2bd030d2310ea5c2277cfd50' },
    { pictures: '6167227817a9d5fc278374597d0cf57b1edefdeb77dfde4190645c4044547376', memory: '9ddbe387061eb1039ec5be897d3a580363881813107edd6a14ea7092b583a329' },
    { pictures: '6167227817a9d5fc278374597d0cf57b1edefdeb77dfde4190645c4044547376', memory: '832ddc9baeff612ef92b6a02dc76cfe16501de9e6cb390d79da3d0ca17d5bf57' },
    { pictures: 'defe5059e4a7b5c797a007fa8428d93cf7586359b5d78c6c9c1a4a8586ea7a2a', memory: '2a5b9ad88e1e3383247174bb2af46cb003de82930fc7983f610f567388b256dd', sound: 'd0952f5f7bc5e502a3208355232ca5c7f8874663acb4f435c02f0f2c016d8772' },
    { pictures: 'defe5059e4a7b5c797a007fa8428d93cf7586359b5d78c6c9c1a4a8586ea7a2a', memory: '2a5b9ad88e1e3383247174bb2af46cb003de82930fc7983f610f567388b256dd', sound: 'f96feb2c9a3cf5bcca23a953160951537411672c55fd2e6b4795508b8f6a9d52' },
  ],
};

export const mcrMame = checkOf(MCR);
