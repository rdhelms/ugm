// Gridlee's board (machines/gridlee) against MAME's own driver for it, as checks/mame-board.ts compares a board: programs of UGM's own for the MC6809E,
// whose pictures, sprites, colours, tones and places come from random bytes in their ROM.

import { assemble6809 } from './asm6809.ts';
import { random } from './m68k-blanks.ts';
import { checkOf, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import type { Sets } from '../web/sets.ts';

type Random = (below: number) => number;
const bytes = (r: Random, count: number): Uint8Array => Uint8Array.from({ length: count }, () => r(256));

// The ROM from A000 on: `source` at its addresses, and random bytes elsewhere.
function game(r: Random, source: string): Uint8Array {
  const rom = bytes(r, 0x6000);
  for (const [a, b] of assemble6809(source)) rom[a - 0xa000] = b;
  return rom;
}

// The picture: the first group of colours is black, and shown while the program fills the picture's RAM. Then at each of the interrupts it chooses a group for the
// lines from there on, and at the one of line 256 it also turns the picture around or not, draws 40 bytes somewhere, and moves 24 of the sprites.
function pictureRun(seed: number): BoardRun {
  const r = random(seed);
  const maincpu = game(r, `
        .org $f000
start:  ORCC #$50
        LDS #$07f0
        CLR $9070
        CLR $9200
        LDX #$a000
        LDU #$0800
fill:   LDD ,X++
        STD ,U++
        CMPX #$eff0
        BLO same
        LDX #$a003
same:   CMPU #$8000
        BNE fill
        LDX #$a000
        STX <$f0
        ANDCC #$af
wait:   BRA wait
fast:   PSHS A,B,X
        LDX <$f0
        LDA ,X+
        STA $9200
        STX <$f0
        PULS A,B,X
        RTI
irq:    LDX <$f0
        LDA ,X+
        ORA #1
        STA $9200
        LDA $9700
        BPL kept
        LDA ,X+
        STA $9070
        LDD ,X++
        ANDA #$7f
        ORA #8
        TFR D,U
        LDY #20
        CMPU #$7f00
        BLO draws
        LDU #$7000
draws:  LDD ,X++
        STD ,U++
        LEAY -1,Y
        BNE draws
        LDU #0
moves:  LDD ,X++
        STD ,U++
        CMPU #$60
        BNE moves
        CMPX #$ec00
        BLO kept
        LDX #$a001
kept:   STX <$f0
        RTI
        .org $fff0
        .word start, start, start, fast, irq, start, start, start
`);
  const proms = bytes(r, 0x1800).map((b, i) => (i % 2048 < 32 ? 0 : b & 15));
  return { name: `pictures ${seed}`, set: 'gridlee', storages: { maincpu, gfx1: bytes(r, 0x4000).map((b) => (r(3) ? b : 0)), proms }, frames: 60, held: [] };
}

// The bus: at each interrupt the program keeps how often, in eights, it went round its loop since the last; and at the one of line 256 the controls, the switches, what it wrote to and read from the battery's RAM and the picture's, and what is where nothing is.
function busRun(seed: number, frames: number): BoardRun {
  const r = random(seed);
  const keep = '        STA ,U+\n';
  const maincpu = game(r, `
        .org $f000
start:  ORCC #$50
        LDS #$07f0
        LDU #$0100
        LDX #$a000
        LDY #0
        ANDCC #$af
wait:   LEAY 1,Y
        BRA wait
fast:   LDA #$55
        STA ,U+
        RTI
irq:    TFR Y,D
        LSRA
        RORB
        LSRA
        RORB
        LSRA
        RORB
        STB ,U+
        LDA $9700
        BPL done
${[0x9500, 0x9501, 0x9502, 0x9503, 0x9600, 0x9700, 0x9300, 0x8800].map((a) => `        LDA ${a}\n${keep}`).join('')}
        LDB ,X+
        CLRA
        ADDD #$9c00
        TFR D,Y
        LDA ,X+
        STA ,Y
        LDA ,Y
${keep}        LDD ,X++
        ANDA #$3f
        ADDD #$1000
        TFR D,Y
        LDA ,X+
        STA ,Y
        LDA 1,Y
${keep}        LDA ,Y
${keep}done:   LDY #0
        STY 6,S
        STX 4,S
        STU 8,S
        RTI
        .org $fff0
        .word start, start, start, fast, irq, start, start, start
`);
  const held = Array.from({ length: frames }, (_, k) => [0, 1].map(() => (k === 0 ? 0 : r(65536) & 0xbff0))); // the trackballs lie still, and MAME stretches the service button's signal
  return { name: 'the bus', set: 'gridlee', storages: { maincpu, gfx1: new Uint8Array(0x4000), proms: new Uint8Array(0x1800) }, frames, held };
}

// The random numbers, read at uneven times.
function randomRun(seed: number): BoardRun {
  const r = random(seed);
  const maincpu = game(r, `
        .org $f000
start:  ORCC #$50
        LDX #$a000
        LDU #$0100
next:   LDB ,X+
again:  NOP
        DECB
        BNE again
        LDA $9820
        STA ,U+
        CMPU #$0700
        BNE next
done:   BRA done
        .org $fff0
        .word start, start, start, start, start, start, start, start
`);
  return { name: 'the random numbers', set: 'gridlee', storages: { maincpu, gfx1: new Uint8Array(0x4000), proms: new Uint8Array(0x1800) }, frames: 80, held: [] };
}

// The tone: every few milliseconds another frequency and loudness, always at the same place of a sample.
function soundRun(seed: number, frames: number): BoardRun {
  const r = random(seed);
  const maincpu = game(r, `
        .org $f000
start:  ORCC #$50
        LDX #$a000
        NOP
        NOP
next:   LDD ,X++
        STA $9838
        STB $9839
        LDY #704
wait:   LEAY -1,Y
        BNE wait
        BRN next
        BRA next
        .org $fff0
        .word start, start, start, start, start, start, start, start
`);
  return { name: 'the tone', set: 'gridlee', storages: { maincpu, gfx1: new Uint8Array(0x4000), proms: new Uint8Array(0x1800) }, frames, held: [], sound: { rate: 62500, samples: 40000, skip: 1300, steps: { zero: 0, size: 64 } } };
}

export const GRIDLEE: BoardCheck = {
  id: 'gridlee-mame',
  machine: 'gridlee',
  files: ['gridlee/gridlee', 'm6809/m6809', 'cabinet/cabinet'].map((f) => `machines/${f}.ugm`),
  ports: ['TRACK0_Y', 'TRACK0_X', 'TRACK1_Y', 'TRACK1_X', 'IN0', 'IN1', 'DSW', 'IN2'].map((tag) => ({ tag, bits: 8 })),
  frameTicks: () => 264 * 80,
  memory: () => [{ storage: 'ram', bytes: 1, cpu: ':maincpu', from: 0, to: 0x7bf }],
  // After its first 20 ms, in which MAME gives one sample twice, its samples are the ones that the board has 16 microseconds later.
  sound: () => ({ first: 1, strobe: 'strobe', signals: ['sound'], mix: ([v]) => v }),
  runs: () => [pictureRun(1), pictureRun(2), busRun(3, 60), randomRun(5), soundRun(4, 45)],
  seen: [
    { pictures: 'b73c01214372031e3041e73925d4850cdf63cf603d3be02549bcbe6fe6b4123d', memory: 'e7f6ee14b7cdaf2091e14e93550894d33206e15622734621db577d3965979361' },
    { pictures: '050dace9ffd68055db6dbc7d3803645bcef02f15f0857a490acc93eeec8d3a1b', memory: '0033db982ada32c6d6b4a8f7e4e46c01fcbe772c5efbf978329bd829517c5d1a' },
    { pictures: 'bbd99c7069e5ce69c6947c9a47d435b3a7570711c122bb0d920f425ed245052a', memory: '82988979f070e816dc785a2e06d87f1a441e88be736925645edeba036261f504' },
    { pictures: 'defe5059e4a7b5c797a007fa8428d93cf7586359b5d78c6c9c1a4a8586ea7a2a', memory: '9660f7e53dfc6556fe9b22a3fe5d3281f69c8eeadb2a619f0d39f1444a2bce65' },
    { pictures: '788ae0147bdf979a6575938ca2d7d4403788588f7be2010f03776c968fd1ab49', memory: '5b4a97decc57a48382234b6f23e27a26357ea1855d3c052ff4db94e6f91e37ee', sound: '4a39cecc2af16360c7cea3ad80b05eaf375e77056e61a0b7ed913aedebe5fb47' },
  ],
};

export const gridleeMame = checkOf(GRIDLEE);
