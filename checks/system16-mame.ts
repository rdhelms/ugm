// Sega's System 16A and 16B (machines/sega-system16) against MAME's own drivers for them, as checks/mame-board.ts compares a board:
// programs of UGM's own for the 68000, the Z80 and the uPD7751, with tiles, sprites and samples that UGM makes.

import { assemble8048 } from './asm8048.ts';
import { assemble8051 } from './asm8051.ts';
import { abs, Asm68k, imm } from './asm68k.ts';
import { checkOf, extent, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import { blanksProgram, random, type Words, type Write } from './m68k-blanks.ts';
import { bytes, oldSprite, pause, some, soundWriter, spritesRom, table, textWord, tilesRom, words, type Random, type Row } from './sega-16bit.ts';
import { SILENT, ym2151Rows } from './taito-sound.ts';
import { assembleZ80 } from './z80asm.ts';
import type { Sets } from '../web/sets.ts';

const z80 = (source: string): Uint8Array => assembleZ80(new Map([['p.asm', source]]), 'p.asm').memory.slice(0, 0x8000);

// Where the board has its things: System 16A's, and where the programs let System 16B's mapper put them.
type Places = { ram: number; tiles: number; tileWords: number; text: number; colours: number; sprites: number; controls: number };
const A: Places = { ram: 0xc70000, tiles: 0x400000, tileWords: 0x4000, text: 0x410000, colours: 0x840000, sprites: 0x440000, controls: 0xc41000 };
const B: Places = { ram: 0x200000, tiles: 0x2a0000, tileWords: 0x8000, text: 0x2b0000, colours: 0x2c0000, sprites: 0x280000, controls: 0x2d1000 };
const MAP = [[2, 0x00], [1, 0x10], [1, 0x12], [2, 0x20], [0, 0x28], [1, 0x2a], [0, 0x2c], [0, 0x2d]];
const MAPPER = 0xfe0000, PORTS = 0xc40000, OUTSIDE = 0x2d0000, SECOND = 0x100000, THIRD = 0x120000;

const isA = (all: Sets, name: string): boolean => setOf(all, name).root.startsWith('system16a');
const isOwn = (all: Sets, name: string): boolean => setOf(all, name).root.includes('OWN = 1');
const board = (all: Sets, name: string): string => /BOARD = (\d)/.exec(setOf(all, name).root)?.[1] ?? '2';

// Before all else: the map, the picture and the sound on.
function begin(a: Asm68k, all: Sets, name: string): void {
  if (isA(all, name)) a.move('w', imm(0xa0), abs(PORTS + 6)).move('w', imm(0x10), abs(PORTS + 2)).move('w', imm(7), abs(PORTS + 4));
  else {
    if (!isOwn(all, name)) MAP.forEach(([size, at], k) => a.move('w', imm(size), abs(MAPPER + 0x20 + 4 * k)).move('w', imm(at), abs(MAPPER + 0x22 + 4 * k)));
    a.move('w', imm(0x20), abs(OUTSIDE));
  }
}

const main = (all: Sets, name: string, first: Words[], blanks: Write[][], reads: number[] = []): Uint8Array => {
  const { ram } = isA(all, name) ? A : B;
  return blanksProgram({ ram, stack: ram + 0x3f00, level: 4 }, first, blanks, reads, { start: (a) => begin(a, all, name), enter: (a) => { pause(a, 1500, 'beam'); }, code: () => {}, data: () => {} }); // the board draws the picture a line after the interrupt
};

// `turned`: half round, all the time, because MAME shows no sprites in the first picture after it changes; that picture is black here.
function pictureRun(all: Sets, name: string, seed: number, frames: number, turned = false): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const inA = isA(all, name), at = inA ? A : B;
  const one = (): number[] => oldSprite(r, inA ? 2 : 3);
  const end = inA ? [0xffff, 0, 0, 0, 0, 0, 0, 0] : [0, 0, 0x8000, 0, 0, 0, 0, 0];
  const first: Words[] = [
    table(at.colours, Array(2048).fill(0)), table(at.sprites, [...Array.from({ length: 125 }, one).flat(), ...end]), ...(turned ? [table(inA ? PORTS + 2 : OUTSIDE, [inA ? 0x90 : 0x60])] : []),
    table(at.tiles, words(r, at.tileWords)), table(at.text, Array.from({ length: 2048 }, (_, i) => textWord(r, i))), table(at.colours, words(r, 2048)),
  ];
  const banks = ({ 2: SECOND + 0x20000, 3: SECOND + 0x2000 } as Record<string, number>)[board(all, name)];
  const blanks = Array.from({ length: frames }, (): Write[] => [
    ...some(r, 12, at.text + 0xe80, 0xc0, (i) => textWord(r, 0x740 + i)), ...some(r, 4, at.text, 2048, (i) => textWord(r, i)), ...some(r, 4, at.colours, 2048, () => r(65536)),
    ...Array.from({ length: 8 }, () => { const n = at.sprites + 16 * r(124); return one().map((w, i): Write => [n + 2 * i, w]); }).flat(),
    ...(inA ? [[PORTS + 4, 1 | (r(4) << 1)]] : banks ? [[banks + 2 * r(2), r(8)]] : []) as Write[],
  ]);
  return {
    name: `pictures${turned ? ' turned half round' : ''}, ${name}`, set: name, frames, held: [],
    storages: { maincpu: main(all, name, first, blanks), soundcpu: SILENT, tiles: tilesRom(r, extent(set, 'tiles')), sprites: spritesRom(r, extent(set, 'sprites')) },
  };
}

const OTHERS = 7 + 11 + 19 + 11 + 4 + 19 + 19 + 4 + 7 + 11 + 19 + 19 + 10 + 15 + 10;
const FIRST: Row = [2, 0, 25]; // System 16B's Z80 is a quarter faster than soundWriter's

const STILL = assemble8048('        MOV A, #$80\n        OUTL P1, A\nhere:   JMP here\n', 0x400); // the uPD7751 gives no sound

// The YM2151's voices at random.
function fmRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  return {
    name: `the YM2151, ${name}`, set: name, frames, held: [],
    storages: { maincpu: main(all, name, [], []), soundcpu: soundWriter([FIRST, ...ym2151Rows(random(seed))], 14), ...(setOf(all, name).root === 'system16a' ? { upd7751: STILL } : {}) },
    sound: { of: 'FM', rate: 62500, samples: Math.floor(62500 * frames * 0.0166), skip: 2 },
  };
}

// The uPD7751 gives samples from its ROMs, from where the Z80 says while it holds it in reset, because MAME runs the two in turns, but for a while after a start and a stop. A sample is 50 of its machine
// cycles, which are 24 of MAME's for the DAC; the first are of the time before the first start, when MAME does not hold it in reset.
// Its last sample is 255, as is what its port gives in reset, which MAME gives only from the end of the reset on.
function speechRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const rows: Row[] = [];
  for (let k = 0; k < 60; k++) rows.push([0, 0x1b, 1], [1, 0, 1], [0x80, r(256), 1], [0, 0x1b, 1], [1, 0x40 | (r(2) << 7), 21]);
  const upd7751 = assemble8048(`
        IN A, P2
        ANL A, #$70
        SWAP A
        MOV R3, A
        MOV R2, #0
        MOV R6, #48
        MOV R5, #12
first:  DJNZ R5, first
        JNI other
start:  MOV A, R2
        MOVD P4, A
        SWAP A
        MOVD P5, A
        MOV A, R3
        MOVD P6, A
        SWAP A
        MOVD P7, A
        INS A, BUS
        OUTL P1, A
        MOV A, R2
        ADD A, #$25
        MOV R2, A
        CLR A
        ADDC A, R3
        MOV R3, A
        MOV R5, #10
pause:  DJNZ R5, pause
        NOP
        NOP
        NOP
        DJNZ R6, start
        MOV A, #$ff
        OUTL P1, A
here:   JMP here
other:  MOV A, R3
        ORL A, #$38
        MOV R3, A
        JMP start
`, 0x400);
  return {
    name: `the uPD7751, ${name}`, set: name, frames, held: [],
    storages: { maincpu: main(all, name, [], []), soundcpu: soundWriter(rows, 10), upd7751, speech: bytes(r, extent(setOf(all, name), 'speech')) },
    sound: { of: 'speech', rate: 192000, samples: Math.floor(8000 * frames * 0.0166) - 250, every: 24, at: 22, skip: 250 },
  };
}

// The uPD7759 gets each byte of its samples from the Z80, out of a bank of its ROMs, when it asks for it.
function voiceRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const soundcpu = new Uint8Array(extent(setOf(all, name), 'soundcpu'));
  soundcpu.set(z80(`
        org 0
        di
        ld sp, 0xfff0
        ld ix, 0x1000
        ld bc, 5201
        jp wait
        org 0x66
        ex af, af'
        exx
        ld a, (hl)
        out (0x80), a
        inc hl
        exx
        ex af, af'
        retn
wait    dec bc
        ld a, b
        or c
        jp nz, wait
next    ld a, 0
        out (0x40), a
        ld a, (ix+0)
        out (0x40), a
        exx
        ld l, (ix+1)
        ld h, (ix+2)
        exx
        or 0x80
        out (0x40), a
        ld c, (ix+3)
        ld b, (ix+4)
        ld de, 5
        add ix, de
        jp wait
`));
  const banked = Math.min((soundcpu.length - 0x10000) >> 14, board(all, name) === '3' ? 32 : 16);
  for (let k = 0; k < 24; k++) {
    // The chip takes 16 as the number that it is to play, and the first byte is the last that there is.
    const text = [16 + r(200), r(256), r(256), r(256), r(256)];
    let lasts = 2000; // in cycles of the chip
    for (let blocks = 2 + r(4); blocks > 0; blocks--) {
      const kind = r(5), speed = 5 + r(9); // MAME plays a byte's second nibble late where the rate is higher than with 5
      if (kind === 0) { text.push(1 + r(4)); lasts += 6000; } else {
        const count = kind < 3 ? 256 : 2 * (1 + r(100));
        text.push(...(kind < 3 ? [0x40 | speed] : [0x80 | speed, count - 1]), ...bytes(r, count / 2));
        lasts += count * 4 * (speed + 1) + 100;
      }
    }
    text.push(0);
    // A turn of the program is a whole number of the chip's samples, of 31.25 of the Z80's cycles, so that every one starts at the same place in a sample: a byte, of which the chip asks for one after the last, takes 65 cycles, a round of waiting 24, and the rest OTHERS.
    let wait = Math.ceil((lasts * 7.8125 - 65 * text.length) / 24) + r(500);
    while ((24 * wait + 65 * (text.length + 1) + OTHERS) % 125 !== 0) wait++;
    const bank = (k * 7) % banked, at = Math.floor(k / banked) * 0x1000 + r(0x1000 - text.length);
    soundcpu.set(text, 0x10000 + bank * 0x4000 + at);
    const chosen = board(all, name) === '3' ? (bank & 7) | (bank & 8) << 1 | (bank & 16) >> 1 : board(all, name) === '2' ? bank : (bank & 3) | (0x3c & ~(4 << (bank >> 2)));
    soundcpu.set([0x40 | chosen, at & 255, 0x80 | (at >> 8), wait & 255, wait >> 8], 0x1000 + 5 * k);
  }
  return {
    name: `the uPD7759, ${name}`, set: name, frames, held: [], storages: { maincpu: main(all, name, [], []), soundcpu },
    sound: { of: 'voice', rate: 160000, samples: Math.floor(160000 * frames * 0.0166) },
  };
}

// The Z80 keeps each byte that it is sent, which System 16A does by an NMI and System 16B by an interrupt.
const LISTENER = z80(`
        org 0
        di
        ld sp, 0xffe0
        im 1
        jp start
        org 0x38
        call heard
        ei
        ret
        org 0x66
        call heard
        retn
start   ld hl, 0xf900
        ld (0xf802), hl
        ei
here    jr here
heard   push af
        push hl
        ld a, (0xf804)
        xor 1
        ld (0xf804), a
        jr z, port
        ld a, (0xe800)
        jr kept
port    in a, (0xc0)
kept    ld hl, (0xf802)
        ld (hl), a
        inc l
        ld (0xf802), hl
        pop hl
        pop af
        ret
`);

// The reads and writes other than of pictures. In each vertical blank the 68000 writes words where the board has what it can read back, sends the Z80 a byte, and reads those, the controls and the
// switches; on System 16B it lets the mapper write and read a word for it, and with the ROMs' board 171-5797 the chips there reckon.
function busRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const inA = isA(all, name), at = inA ? A : B;
  const wide = extent(setOf(all, name), 'maincpu');
  const ends = [at.tiles, at.tiles + 2 * at.tileWords - 0x20, at.text, at.text + 0xfe0, at.colours, at.colours + 0xfe0, at.sprites, at.sprites + 0x7e0];
  if (setOf(all, name).root.includes('RAM')) ends.push(at.ram + 0x3ff00);
  const chips = board(all, name) === '3' && !inA;
  const reckoning = (): Write[] => [
    [SECOND, r(65536)], [SECOND + 2, r(65536)],
    ...[SECOND + 0x1000, THIRD].flatMap((chip): Write[] => [[chip, 0x8000 | r(0x7000)], [chip + 2, r(0x7fff)], ...(r(4) === 0 ? [[chip + 8, 0]] as Write[] : []), ...Array.from({ length: 1 + r(4) }, (): Write => [chip + 4 + 8 * r(2), r(65536)])]),
  ];
  const blanks = Array.from({ length: frames }, (): Write[] => {
    const moved = at.tiles + 2 * r(8), other = at.text + 2 * r(8);
    return [
      ...ends.flatMap((from) => some(r, 3, from, 8, () => r(65536))),
      ...(inA ? [[PORTS, r(256)]] : [
        [MAPPER + 6, r(256)], [MAPPER, r(256)], [MAPPER + 2, r(256)], ...[16, 8, 0].map((s, k) => [MAPPER + 0x14 + 2 * k, ((moved >> 1) >> s) & 255]), [MAPPER + 0xa, 1],
        ...[16, 8, 0].map((s, k) => [MAPPER + 0xe + 2 * k, ((other >> 1) >> s) & 255]), [MAPPER + 0xa, 2],
      ]) as Write[],
      ...(chips ? reckoning() : []),
    ];
  });
  const read = (from: number, count: number): number[] => Array.from({ length: count }, (_, i) => from + 2 * i);
  const reads = [
    ...ends.flatMap((from) => read(from, 6)), ...read(at.controls, 4), ...read(at.controls + 0x1000, 2), 0x100, Math.min(wide, 0x20000) - 2, ...(inA ? [...read(PORTS, 2), 0x3fffe, 0x7c0ffe] : [MAPPER, MAPPER + 2]),
    ...(board(all, name) === '3' || inA ? [] : [SECOND, SECOND + 0xfffe]), ...(!inA && wide > [0x20000, 0x40000, 1e9][Math.min(2, +board(all, name))] ? [THIRD, THIRD + 0xfffe] : []),
    ...(chips ? [...read(SECOND, 4), ...[SECOND + 0x1000, THIRD].flatMap((chip) => [0, 1, 2, 3, 4, 5, 6, 7].map((k) => chip + 2 * k))] : []),
  ];
  const maincpu = bytes(r, wide);
  maincpu.set(main(all, name, [table(at.colours, words(r, 2048))], blanks, reads));
  return { name: `the bus, ${name}`, set: name, frames, held: Array.from({ length: frames }, () => [r(65536), r(65536)]), storages: { maincpu, soundcpu: LISTENER, sprites: new Uint8Array(extent(setOf(all, name), 'sprites')).fill(0xff) } }; // of a sprite whose lines never end MAME never stops drawing one
}

// The program of System 16B's 8751: it holds the 68000 in reset while it lays the map, and in each vertical blank it puts the switches that it sees and its count into the 68000's RAM, reads a word that
// the 68000 wrote and puts its opposite beside it, sends the Z80 its count, and interrupts the 68000.
const OWN_B = assemble8051(`
        AJMP start
.org $03
        AJMP blank
start:  MOV SP, #$40
        MOV P1, #$ff
        MOV R0, #$02
        MOV A, #3
        MOVX @R0, A
        MOV DPTR, #map
        MOV R0, #$10
lay:    CLR A
        MOVC A, @A+DPTR
        MOVX @R0, A
        INC DPTR
        INC R0
        CJNE R0, #$20, lay
        MOV R0, #$02
        CLR A
        MOVX @R0, A
        SETB IT0
        SETB EX0
        SETB EA
here:   SJMP here
blank:  INC R7
        MOV R0, #0
        MOV A, P1
        MOVX @R0, A
        INC R0
        MOV A, R7
        MOVX @R0, A
        MOV R1, #$0a
        MOV R2, #$01
        ACALL place
        MOV R0, #5
        MOV A, #1
        MOVX @R0, A
        MOV R1, #$07
        MOV R2, #$02
        ACALL place
        MOV R0, #5
        MOV A, #2
        MOVX @R0, A
        ACALL rest
        MOV R0, #0
        MOVX A, @R0
        CPL A
        MOV R3, A
        INC R0
        MOVX A, @R0
        CPL A
        MOVX @R0, A
        DEC R0
        MOV A, R3
        MOVX @R0, A
        MOV R1, #$0a
        MOV R2, #$03
        ACALL place
        MOV R0, #5
        MOV A, #1
        MOVX @R0, A
        MOV R0, #3
        MOV A, R7
        MOVX @R0, A
        MOV R0, #4
        MOV A, #3
        MOVX @R0, A
        RETI
place:  MOV A, #$10             ; the word R7 from R2 * 512 on in the 68000's RAM at 200000
        MOVX @R1, A
        INC R1
        MOV A, R2
        MOVX @R1, A
        INC R1
        MOV A, R7
        MOVX @R1, A
rest:   MOV R4, #20
wait:   DJNZ R4, wait
        RET
map:    .byte ${MAP.flat().join(', ')}
`, 0x1000);

// The program of System 16A's: in each vertical blank it reads and writes bytes of the 68000's RAM, its characters, its colours, its ROM and its switches, and interrupts it; and it counts its INT1.
const OWN_A = assemble8051(`
        AJMP start
.org $03
        AJMP blank
.org $13
        INC R6
        RETI
start:  MOV SP, #$40
        MOV R4, #100
        ACALL rest
        MOV P1, #$07
        SETB IT0
        SETB IT1
        SETB EX0
        SETB EX1
        SETB PX1
        SETB EA
here:   SJMP here
blank:  INC R7
        MOV DPL, R7
        MOV DPH, #$44
        MOVX A, @DPTR
        CPL A
        MOV DPH, #$46
        MOVX @DPTR, A
        MOV DPTR, #$9000
        MOVX A, @DPTR
        MOV R0, #$10
        ACALL keep
        MOV DPTR, #$1fe
        MOV P1, #$2f            ; the first 64 KiB of ROM
        MOVX A, @DPTR
        MOV P1, #$07
        INC R0
        ACALL keep
        MOV P1, #$0f            ; the tiles and the characters
        MOV DPTR, #$8f02
        MOVX A, @DPTR
        ADD A, R7
        MOVX @DPTR, A
        MOV DPTR, #$7ffd
        MOVX @DPTR, A
        MOV P1, #$1f            ; the colours
        MOV DPTR, #$0ffc
        MOVX A, @DPTR
        ADD A, #$55
        MOVX @DPTR, A
        MOV P1, #$07
        INC R0
        ACALL keep
        MOV A, R6
        INC R0
        ACALL keep
        MOV P1, #$03            ; level 4
        MOV R4, #33
        ACALL rest
        MOV P1, #$07
        RETI
keep:   MOV DPL, R0
        MOV DPH, #$48
        MOVX @DPTR, A
        RET
rest:   DJNZ R4, rest
        RET
`, 0x1000);

// The board's own second processor beside the 68000. The 68000 writes what that one reads, and reads what it wrote.
function ownRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const inA = isA(all, name), at = inA ? A : B, set = setOf(all, name);
  const blanks = Array.from({ length: frames }, (_, k): Write[] => [
    [at.ram + 0x404 + 2 * k, r(65536)], [at.ram + 0x406 + 2 * k, r(65536)], ...some(r, 6, at.colours, 2048, () => r(65536)), ...(inA ? [[PORTS + 2, 0x50], [PORTS + 2, 0x10 | r(2) << 6]] as Write[] : []),
  ]);
  const reads = [at.controls, at.ram + 0x202, at.ram + 0x602, at.ram + 0x604, ...(inA ? [at.controls + 2, at.controls + 4, at.controls + 6, at.ram + 0x810, at.ram + 0x812, at.text + 0xf02, at.tiles + 0x7ffc, at.colours + 0xffc] : [])];
  const maincpu = new Uint8Array(extent(set, 'maincpu'));
  maincpu.set(main(all, name, [table(at.colours, words(r, 2048))], blanks, reads));
  return { name: `the 8751, ${name}`, set: name, frames, held: Array.from({ length: frames }, () => Array.from({ length: inA ? 4 : 2 }, () => r(65536))), storages: { maincpu, soundcpu: LISTENER, own: inA ? OWN_A : OWN_B, sprites: new Uint8Array(extent(set, 'sprites')).fill(0xff) } };
}

const f = Math.fround;
const whole = (sample: number): number => Math.trunc(Math.max(-1, Math.min(1, sample)) * 32767);

export const SYSTEM16: BoardCheck = {
  id: 'system16-mame',
  machine: 'sega-system16',
  files: ['sega-system16/system16a', 'sega-system16/system16b', 'sega-16bit/picture', 'sega-16bit/mapper', 'sega-16bit/arithmetic', 'm68000/m68000', 'z80/z80', 'ym2151/ym2151', 'ym3812/ym3812', 'y8950/y8950', 'upd7759/upd7759', 'i8048/i8048', 'i8051/i8051', 'i8255/i8255', 'sega-16bit/own', 'cabinet/cabinet'].map((name) => `machines/${name}.ugm`),
  ports: ['SERVICE', 'P1', 'UNUSED', 'P2', 'DSW2', 'DSW1'].map((tag) => ({ tag, bits: 8 })),
  frameTicks: (root) => (root.startsWith('system16a') ? 166672 : 166520),
  memory: (set) => {
    const { ram } = set.root.startsWith('system16a') ? A : B;
    return [{ storage: 'board.ram', bytes: 2, cpu: ':maincpu', from: ram, to: ram + 0x3e7f }, { storage: 'board.sound_ram', bytes: 1, cpu: ':soundcpu', from: 0xf800, to: 0xffbf }];
  },
  sound: (_, __, set, of) => (of === 'FM' ? { first: 2, strobe: 'board.fm_strobe', signals: ['board.ym.left', 'board.ym.right'], mix: ([l, right]) => { const gain = f(set.root.includes('SPEAKS = 0') ? 0.5 : 0.43); return whole(f(f(f(l / 32768) * gain) + f(f(right / 32768) * gain))); } }
    : of === 'voice' ? { first: 1, each: 4, strobe: 'board.voice_cycle', signals: ['board.upd.level'], mix: ([v]) => whole(f(f(v / 256) * f(0.48))) }
    : { first: 1, each: 50, strobe: 'board.speech_strobe', signals: ['board.speaker.p1'], mix: ([v]) => whole(f((((v & 255) - 128) / 128) * f(0.4))) }),
  runs: (all) => [
    pictureRun(all, 'aliensyn', 1, 15), pictureRun(all, 'timescan', 2, 15), pictureRun(all, 'aurail', 3, 15, true), pictureRun(all, 'toryumon', 4, 15), pictureRun(all, 'shinobi', 5, 15), pictureRun(all, 'afightera', 6, 15, true),
    fmRun(all, 'aliensyn', 7, 20), fmRun(all, 'fantzone', 8, 20), fmRun(all, 'shinobi', 9, 20), speechRun(all, 'shinobi', 10, 20), speechRun(all, 'quartet2a', 11, 20), voiceRun(all, 'shinobi5', 12, 40), voiceRun(all, 'aurail', 13, 40), voiceRun(all, 'toryumon', 14, 40),
    busRun(all, 'shinobi5', 15, 20), busRun(all, 'aliensyn', 16, 20), busRun(all, 'fantzn2x', 17, 20), busRun(all, 'ultracin', 18, 20), busRun(all, 'shinobi', 19, 20),
    ownRun(all, 'altbeast', 20, 20), ownRun(all, 'goldnaxe', 21, 20), ownRun(all, 'tturfu', 22, 20), ownRun(all, 'quartet', 23, 20),
  ],
  seen: [
    { pictures: 'fdf79e13f4f622806fa42ef015a014ef44ee6a104634ad43f37796faf34fadc5', memory: '283466c38585ec5ef2c5a6b7dedaae94ee398eb2b678f429cd349d310b1c5639' },
    { pictures: '21e05f475ba9ec7bd2bf8dd7a59155feadb93d848bc561ea6e46246875c567d8', memory: '283466c38585ec5ef2c5a6b7dedaae94ee398eb2b678f429cd349d310b1c5639' },
    { pictures: '47d4f435c93840311ce8508733e8e681a2c38d13fc2b44cffd8e915d0acfde75', memory: 'c9f4b1b487b950df205bbb87e5e8628a09aac4da85b6e1864a8d3a4c38c8ecd9' },
    { pictures: '7dd6ff316b35393c127bf53edeea4acd9ba58eaaf5afb42fcb6b0cd0e984cc7f', memory: 'ce31ab727ca7249084ff4a55eddf092411c72ad2aec7a30f9f87790449a6d192' },
    { pictures: '96caea2f9bf4e58ede73e38108125f07c469b5cb3186cf7074883675cb04c5b3', memory: '454fb3a7a556e025c25f61bbd87527a868dcfb5999361c001d29fa5786c219a4' },
    { pictures: '9c75061a874815906ffad211551fc36e983ec5cad7d681c1fa040936ef361dcc', memory: '55d95d9a62d2193cea50165dca395665517293ce984d89684563cb5c70ecbf2b' },
    { pictures: '677216a10e08bef468e77946e2005cb95286ad4292017e9131789dc436f0d483', memory: 'c91203cbd062f244246717244c59b39c547eee98f6fcd5b613e3c2eb31dcfd70', sound: '63333c1b580b834c98b73b171a277f08696b6b2f85bf4adbaeaf19980c74b6c9' },
    { pictures: '677216a10e08bef468e77946e2005cb95286ad4292017e9131789dc436f0d483', memory: '5ee928d12cc9e01f0582d08bcef7e030d36826485cb77e216c3a6e01bd2c3311', sound: '618943e3aef663ab129ea6d4b6c3e14c7a06e69c4fa934a668e82cea903f016d' },
    { pictures: '677216a10e08bef468e77946e2005cb95286ad4292017e9131789dc436f0d483', memory: '5ee928d12cc9e01f0582d08bcef7e030d36826485cb77e216c3a6e01bd2c3311', sound: 'cd0b3db85f7295d13c32d3252dd866919d9989d69a8996eceabda1f85e620def' },
    { pictures: '677216a10e08bef468e77946e2005cb95286ad4292017e9131789dc436f0d483', memory: '5ee928d12cc9e01f0582d08bcef7e030d36826485cb77e216c3a6e01bd2c3311', sound: '15c81e8fff5b9a3132a22b446d56a87d7cfbc6f0211e2043558abc2982b83dfd' },
    { pictures: '677216a10e08bef468e77946e2005cb95286ad4292017e9131789dc436f0d483', memory: '5ee928d12cc9e01f0582d08bcef7e030d36826485cb77e216c3a6e01bd2c3311', sound: '4e14287d81d5b02fd9fbfa15cb284ed5d6ab6759d65a34167289938d389cebd8' },
    { pictures: 'c99a1a0e9ed0f1649cfebdb24f179d37a279ffc2d7255c54ed386714abea49ee', memory: 'c91203cbd062f244246717244c59b39c547eee98f6fcd5b613e3c2eb31dcfd70', sound: 'bd13dff15e4ae5beacc5d670757fa5fad45db87a4195834e1d715b8962535df6' },
    { pictures: 'c99a1a0e9ed0f1649cfebdb24f179d37a279ffc2d7255c54ed386714abea49ee', memory: 'c91203cbd062f244246717244c59b39c547eee98f6fcd5b613e3c2eb31dcfd70', sound: '60eb5269255ad6ee9f9c63438db80288be843f917f6c6b67c770da4a09d4d44d' },
    { pictures: 'c99a1a0e9ed0f1649cfebdb24f179d37a279ffc2d7255c54ed386714abea49ee', memory: 'c91203cbd062f244246717244c59b39c547eee98f6fcd5b613e3c2eb31dcfd70', sound: '6d8af859b5ec4dcb995455e8d1b04585404be66b2826bff46ce48bea9a378282' },
    { pictures: '16b0ee2788385638300314cc1802ef7c3c64b6075e98ab39f2514a40c45eb083', memory: '8c7faaf93783064d69f31cf074cea8b84b5ba418edc763833c7deb5a9a17ed8c' },
    { pictures: 'ddd454cd0c73e6e18ea36ca870bef7f79072d483b8465164216e561b416b7409', memory: '7d9b1c84bb2d0d444675c46d88f13108431908d293254e066bdace7a24e5ed06' },
    { pictures: '5db8ff2a3fe3a0f72efc9fd4a8e76f8b902f1881c0f8b9a1d1e6f458652d0464', memory: '46015bed8902f8a9e44b87d0013d2088db4d24ae6325a9491467ccc6409fe8c7' },
    { pictures: 'b5839a4d97eefe9f4529f4b28e26a6e614e320248ba831a6ce268634b9ec3c10', memory: 'e03d2a064b8c8bc97c5fa757c30574775a47726251f29eaad2462988f0482e1a' },
    { pictures: 'db8cd0bc64147f1c53cda246ae90030c3450cfd58f6155c1dfe5dca9805b0d64', memory: 'cbccd0dccf6a07e0a17877a7d3f8548c3d5759bb6918254ddf12fc3ed8f1b0b6' },
    { pictures: '18417769784990ef0844b0a266950a5207750b30c976a83f80d39963d60fbeac', memory: '0ebadf80c72e98df21d91bc98dd6f9f78c7c2a2d6d7c9c6623b2b4ded2a2fff5' },
    { pictures: 'fd3ccfb96d92b4e082a50ae8c8473ef4e89c75dfb4d9c84dbdb8675881b4adc0', memory: '13319aa4aca0100c4f34f320d4e1d17d4bef76a2503a183fd646d7420cafa56b' },
    { pictures: 'a832ff9ace9aa39b06e1c5abc494f8ae73fce3b421cc7f5b9b3fcf49c8256644', memory: 'c4b6d80d9332a1e44c26e00839793a7e46144aa9a6d7c4b144dee6061c5156b4' },
    { pictures: '85e84f252f5bb322c91acf39b17321a7a33b259d80cec26ce96c54b9c49322f4', memory: '00e5b07de5e832f977789fcbd256bd6e30a2da911da9c1a1900349efb33f5849' },
  ],
};

export const system16Mame = checkOf(SYSTEM16);
