// UGM's test card for the Odyssey² and the Videopac (machines/odyssey2, root odyssey2): the program in the place of the
// console's BIOS, which this file assembles (checks/asm8048.ts), and a cartridge, all under UGM's licence, so that it
// runs with no other file; the characters are the machine's own drawings. The picture has 16 bars, the 8 colours of the
// background dark and then bright, each 12 lines high, which the program changes while the beam is between two lines;
// the grid over them; two lines of text; four sprites; a lamp for each of the ten lines of the two joysticks; the
// character of the key that is held; and the character that the cartridge names.
//
// The check runs the card from power-on on the WebAssembly tier (src/wasm.ts), for both televisions, and judges:
// - the picture: every half dot, as this file's own drawing of the same things gives it, by the places and sizes that
//   machines/i8244/i8244.ugm states, in the colours of machines/odyssey2/odyssey2.ugm's table;
// - each direction and the button of both joysticks, held alone: its lamp is lit, and no other;
// - each of the 46 keys, held alone: its character is shown, or, for Clear and Enter, the characters that this file says;
// - the tone, within 1 Hz of the lines of a second / (4 * 8);
// - a cartridge of 2,048, 4,096 and 8,192 bytes: the byte that each bank gives.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { assemble8048 } from './asm8048.ts';

export const ODYSSEY2_FILES = ['odyssey2/odyssey2.ugm', 'odyssey2/characters.ugm', 'i8048/i8048.ugm', 'i8244/i8244.ugm'].map((f) => `machines/${f}`);
const [WIDE, HIGH] = [366, 243];
const [TOP, BAR] = [24, 12]; // the first bar's line, and a bar's lines
const SAMPLES = [7, 8]; // of the sound in a line, for each television
const GRID = 2; // the grid's colour, green
const [OFF, ON] = [0, 7]; // a lamp's colours
const BLOCK = 47;
const NOTHING = 12; // the empty character
const CODES = '0123456789:$ ?LP+WERTUIOQSDFGHJKAZXCVBM.-x/=YN';
const KEYS = Array.from({ length: 48 }, (_, k) => k).filter((k) => k !== 10 && k !== 11);
const shownFor = (key: number): number => (key < 46 ? key : key + 2); // Clear: 10; Enter: the ball

// As they are, of double size, and moved by half a dot in every line or by a dot in every second.
const SPRITES = [
  { x: 20, y: 96, look: 0, colour: 1, shape: [0x18, 0x3c, 0x7e, 0xdb, 0xff, 0x24, 0x5a, 0xa5] },
  { x: 45, y: 96, look: 4, colour: 2, shape: [0x3c, 0x42, 0x81, 0xa5, 0x81, 0x99, 0x42, 0x3c] },
  { x: 75, y: 96, look: 1, colour: 5, shape: [0x01, 0x03, 0x07, 0x0f, 0x1f, 0x3f, 0x7f, 0xff] },
  { x: 100, y: 96, look: 6, colour: 6, shape: [0xff, 0x81, 0x81, 0x81, 0x81, 0x81, 0x81, 0xff] },
];
type Letter = { at: number; x: number; y: number; code: number; colour: number };
const LETTERS: Letter[] = [];
// What each register of the 8244 starts with, by its address.
const REGISTERS = ((): number[] => {
  const r = Array.from({ length: 0xf0 }, () => 0);
  // The chip adds half the line to the place in its ROM.
  const letter = (at: number, x: number, y: number, code: number, colour: number, place = 0): void => {
    const start = (8 * code - (y >> 1)) & 0x1ff;
    [r[at], r[at + 1], r[at + 2], r[at + 3]] = [y, x, start & 0xff, (start >> 8) | (colour << 1)];
    LETTERS.push({ at, x: x + 16 * place, y, code, colour });
  };
  // The four characters of a group are 16 dots apart, so two groups 8 dots apart are eight characters in a row.
  const line = (group: number, y: number, text: string, colour: number): void => [...text].forEach((c, k) => {
    letter(0x40 + 16 * (group + (k & 1)) + 4 * (k >> 1), 50 + 8 * (k & 1), y, CODES.indexOf(c), colour, k >> 1);
  });
  line(0, 32, 'UGM TEST', 7);
  line(2, 56, 'ODYSSEY2', 3);
  for (let k = 0; k < 10; k++) letter(0x10 + 4 * k, 20 + 10 * (k % 5) + (k >= 5 ? 74 : 0), 178, BLOCK, OFF);
  letter(0x38, 70, 202, NOTHING, 2);
  letter(0x3c, 90, 202, NOTHING, 6);
  SPRITES.forEach((s, n) => { [r[4 * n], r[4 * n + 1], r[4 * n + 2]] = [s.y, s.x, s.look | (s.colour << 3)]; });
  SPRITES.forEach((s, n) => s.shape.forEach((b, k) => { r[0x80 + 8 * n + k] = b; }));
  for (let i = 0; i < 9; i++) r[0xc0 + i] = 0b10010010; // the horizontal lines 1, 4 and 7
  for (let i = 0; i < 10; i++) r[0xe0 + i] = i === 0 || i === 9 ? 0xff : 0x18; // the vertical ones
  for (let i = 0; i < 9; i++) r[0xd0 + i] = 1;
  [r[0xa7], r[0xa8], r[0xa9]] = [0xf0, 0xf0, 0xf0];
  r[0xa3] = GRID;
  r[0xaa] = 0xa8; // the sound on, going round, at a quarter of the lines, 8 of 15 loud
  for (let k = 0; k < 16; k++) r[0xb0 + k] = r[0xa0 + k]; // the same registers again
  return r;
})();
const COLOURS = [
  0x000000, 0x790000, 0x006d07, 0x77670b, 0x1a37be, 0x94309f, 0x2aaabe, 0xcecece, 0x676767, 0xc75151, 0x56c469, 0xc6b86a, 0x5c80f6, 0xdc84e8, 0x77e6eb, 0xffffff,
];
const CONTROL = 0x2a; // objects and grid on, and A4 tells the line

const PROGRAM = `
        JMP start
        .org $10
start:  MOV A, #$B7             ; the 8244 alone
        OUTL P1, A
        MOV R0, #$A0            ; everything off
        CLR A
        MOVX @R0, A
        MOV R0, #0
fill:   MOV A, R0
        CALL table
        MOVX @R0, A
        INC R0
        MOV A, R0
        XRL A, #$F0
        JNZ fill
        CALL $400               ; the cartridge gives a character in A
        MOV R1, #$3E
        CALL letter

frame:  JNI ended               ; the picture has ended
        JMP frame
ended:  MOV R0, #$A1
        MOVX A, @R0
        MOV R0, #$A0            ; what follows is not to be seen
        MOV A, #$08
        MOVX @R0, A
        MOV R0, #$A3
        MOV A, #${GRID}
        MOVX @R0, A
        ORL P1, #$88            ; dark, and the 8244 shut
        MOV R2, #0              ; the right joystick, then the left
        MOV R1, #$13
sticks: MOV A, R2
        ORL A, #$F0
        OUTL P2, A
        ANL P1, #$FB            ; the joysticks and keys open
        INS A, BUS
        ORL P1, #$04
        MOV R3, A
        ANL P1, #$F7
        MOV R4, #5
lamp:   MOV A, R3
        RRC A
        MOV R3, A
        MOV A, #${LETTERS[16].code * 8 - (178 >> 1) >> 8 & 1}
        JC dark
        ORL A, #${ON << 1}
dark:   MOVX @R1, A
        INC R1
        INC R1
        INC R1
        INC R1
        DJNZ R4, lamp
        ORL P1, #$08
        INC R2
        MOV A, R2
        XRL A, #2
        JNZ sticks

        MOV R2, #5              ; the keys, a row after another
        ANL P1, #$FB
rows:   MOV A, R2
        ORL A, #$F0
        OUTL P2, A
        IN A, P2
        JB4 none
        CPL A
        SWAP A                  ; bits 7 to 5 to bits 2 to 0
        RR A
        ANL A, #7
        MOV R3, A
        MOV A, R2
        RL A
        RL A
        RL A
        ORL A, R3
        MOV R3, A
        ADD A, #-46             ; Clear and Enter show the characters 48 and 49
        MOV A, R3
        JNC found
        ADD A, #2
        JMP found
none:   MOV A, R2               ; a row before
        DEC R2
        JNZ rows
        MOV A, #${NOTHING}
found:  ORL P1, #$04
        ANL P1, #$F7
        MOV R1, #$3A
        CALL letter
        JMP bars

; The character A to the one whose third register is R1, on line 202.
letter: RL A
        RL A
        RL A
        MOV R3, A
        ANL A, #1               ; the ninth bit of 8 times the character
        MOV R4, A
        MOV A, R3
        ANL A, #$F8
        ADD A, #-101
        MOVX @R1, A
        JC same                 ; no borrow
        MOV A, R4
        XRL A, #1
        MOV R4, A
same:   MOV A, R1
        ADD A, #-$3B            ; the carry: the cartridge's character, at $3E
        MOV A, #${2 << 1}
        JNC paint
        MOV A, #${6 << 1}
paint:  ORL A, R4
        INC R1
        MOVX @R1, A
        RET

        .org $100
bars:   MOV R0, #$A0
        MOV A, #${CONTROL}
        MOVX @R0, A
        MOV R0, #$A4
        MOV R2, #0              ; the bar
top:    JT1 top
        MOVX A, @R0             ; the line; the last before the first bar
        XRL A, #${TOP - 1}
top2:   JNT1 top2
        JNZ top
        MOV R0, #$A3
bar:    MOV R5, #${BAR - 1}
more:   JT1 more
more2:  JNT1 more2
        DJNZ R5, more
        INC R2
        MOV A, R2
        CALL colour
last:   JT1 last
soon:   JNT1 soon
        MOVX @R0, A             ; between two lines
        MOV A, R2
        XRL A, #16
        JNZ next
        JMP frame
next:   MOV A, R2
        XRL A, #8
        JNZ bar
lit:    JT1 lit                 ; the first bright bar begins with a dark line, and then port 1 makes it bright
        MOV A, #$37
lit2:   JNT1 lit2
        OUTL P1, A
        MOV R5, #${BAR - 2}
        JMP more
colour: ANL A, #7
        ADD A, #colours & 255
        MOVP A, @A
        RET
colours: .byte ${Array.from({ length: 8 }, (_, c) => GRID | ((c & 1) << 5) | ((c & 2) << 3) | ((c & 4) << 1)).join(', ')}

        .org $200
        .byte ${REGISTERS.join(', ')}
table:  MOVP A, @A
        RET
`;

// The program in the place of the BIOS.
export const odyssey2Bios = (): Uint8Array => assemble8048(PROGRAM, 1024);

// The card's cartridge, which names the arrow.
const FROM_CARTRIDGE = 54;
export function odyssey2Cartridge(): Uint8Array {
  const out = new Uint8Array(2048);
  out.set(assemble8048(`MOV A, #${FROM_CARTRIDGE}\n RET`, 3));
  return out;
}

// The picture that the card means, as the number of each half dot's colour in the machine's table.
type Shown = { lit: number; key: number }; // the lamps that are lit, a bit each, and the character of the key
function drawing(patterns: Uint8Array, { lit, key }: Shown): Uint8Array {
  const out = new Uint8Array(WIDE * HIGH);
  const bright = (y: number): number => (y > TOP + 8 * BAR ? 8 : 0);
  for (let y = 0; y < HIGH; y++) {
    const bar = Math.floor((y - TOP) / BAR);
    out.fill((bar < 0 || bar > 15 ? 0 : bar & 7) | bright(y), y * WIDE, (y + 1) * WIDE);
  }
  const box = (x: number, y: number, wide: number, high: number, c: (y: number) => number): void => {
    for (let v = y; v < y + high; v++) for (let h = x; h < x + wide; h++) if (v < HIGH && h < WIDE) out[v * WIDE + h] = c(v);
  };
  const grid = (y: number): number => GRID | bright(y);
  for (let i = 0; i < 9; i++) for (let row = 0; row < 9; row++) {
    if ((row < 8 ? REGISTERS[0xc0 + i] >> row : REGISTERS[0xd0 + i]) & 1) box(26 + 32 * i, TOP + 24 * row, 36, 3, grid);
  }
  for (let i = 0; i < 10; i++) for (let row = 0; row < 8; row++) if ((REGISTERS[0xe0 + i] >> row) & 1) box(26 + 32 * i, TOP + 24 * row, 4, 24, grid);
  LETTERS.forEach((l, n) => {
    const code = l.at === 0x38 ? key : l.at === 0x3c ? FROM_CARTRIDGE : l.code;
    const colour = l.code === BLOCK ? ((lit >> (n - 16)) & 1 ? ON : OFF) : l.colour;
    for (let row = 0; row < 7; row++) for (let k = 0; k < 8; k++) {
      if ((patterns[8 * code + row] << k) & 0x80) box(2 * l.x + 10 + 2 * k, l.y + 2 * row, 2, 2, () => 8 | colour);
    }
  });
  for (const s of [...SPRITES].reverse()) {
    const size = s.look & 4 ? 2 : 1;
    s.shape.forEach((bits, row) => {
      const moved = s.look & 2 ? 1 - (row & 1) : s.look & 1;
      for (let k = 0; k < 8; k++) if ((bits >> k) & 1) box(2 * s.x + 10 + size * (moved + 2 * k), s.y + 2 * size * row, 2 * size, 2 * size, () => 8 | s.colour);
    });
  }
  return out;
}

// For the banks: a program that calls the start of each part of a cartridge that each bank shows, and keeps what it
// gives in A; the parts of 1,024 bytes of the cartridge give their number.
const BANKS = `
        MOV R0, #0
        MOV R2, #0
bank:   MOV A, R2
        ORL A, #$AC             ; the RAM open
        OUTL P1, A
        SEL MB0
        CALL $400
        MOVX @R0, A
        INC R0
        SEL MB1
        CALL $000
        MOVX @R0, A
        INC R0
        CALL $400
        MOVX @R0, A
        INC R0
        SEL MB0
        INC R2
        MOV A, R2
        XRL A, #4
        JNZ bank
stay:   JMP stay
`;
const parts = (count: number): Uint8Array => {
  const out = new Uint8Array(1024 * count);
  for (let k = 0; k < count; k++) out.set([0x23, k + 1, 0x83], 1024 * k); // MOV A, #k + 1; RET
  return out;
};

export const odyssey2TestCard: Check = {
  id: 'odyssey2-test-card',
  machine: 'odyssey2',
  async run(env: CheckEnv): Promise<CheckResult> {
    const files = await Promise.all(ODYSSEY2_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const items: ItemResult[] = [];
    const judge = (id: string, failures: string[]): void => { items.push({ id, passed: failures.length === 0 ? 1 : 0, total: 1, failures }); };
    for (const pal of [0, 1]) {
      const name = pal ? 'Videopac' : 'Odyssey²';
      const frame = pal ? 456 * 313 : 455 * 263;
      const lines = pal ? 7093790 / 456 : 78750000 / 11 / 455;
      const design = elaborate(files, `odyssey2(PAL = ${pal})`);
      const s = new Session(design, wasm);
      s.load('bios', odyssey2Bios());
      s.load('cartridge', odyssey2Cartridge());
      const patterns = new Uint32Array(512);
      s.machine.copyMemory(s.machine.memSlot('characters'), patterns);
      const press = (right: number, left: number, key: number | null): Uint8ClampedArray | Uint8Array => {
        s.setInput('right_stick', BigInt(right));
        s.setInput('left_stick', BigInt(left));
        s.setInput('keys', key === null ? 0n : 1n << BigInt(key));
        return s.run(3 * frame).frames.at(-1)!.rgba;
      };
      const differ = (id: string, rgba: Uint8ClampedArray | Uint8Array, shown: Shown): void => {
        const wanted = drawing(Uint8Array.from(patterns), shown);
        const failures: string[] = [];
        for (let k = 0; k < wanted.length; k++) {
          const got = COLOURS.indexOf((rgba[4 * k] << 16) | (rgba[4 * k + 1] << 8) | rgba[4 * k + 2]);
          if (got !== wanted[k]) failures.push(`(${k % WIDE}, ${Math.floor(k / WIDE)}) has colour ${got}, not ${wanted[k]}`);
        }
        judge(`${name}: ${id}`, failures.slice(0, 3));
      };
      s.run(8 * frame);
      differ('the picture', press(0, 0, null), { lit: 0, key: NOTHING });
      ['up', 'right', 'down', 'left', 'the button'].forEach((what, k) => {
        differ(`the right joystick, ${what}`, press(1 << k, 0, null), { lit: 1 << k, key: NOTHING });
        differ(`the left joystick, ${what}`, press(0, 1 << k, null), { lit: 32 << k, key: NOTHING });
      });
      for (const key of KEYS) differ(`the key ${CODES[key] ?? (key === 46 ? 'Clear' : 'Enter')}`, press(0, 0, key), { lit: 0, key: shownFor(key) });
      const samples = s.run(60 * frame).audio[0].channels[0];
      const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
      const rises = [...samples.keys()].filter((i) => i > 0 && samples[i - 1] < mean && samples[i] >= mean);
      const hertz = ((rises.length - 1) * lines * SAMPLES[pal]) / (rises.at(-1)! - rises[0]);
      judge(`${name}: the tone`, Math.abs(hertz - lines / 32) <= 1 ? [] : [`${hertz.toFixed(2)} Hz, not ${(lines / 32).toFixed(2)}`]);
    }
    for (const count of [2, 4, 8]) {
      const s = new Session(elaborate(files, 'odyssey2'), wasm);
      s.load('bios', assemble8048(BANKS, 1024));
      s.load('cartridge', parts(count));
      s.run(20000);
      const ram = new Uint32Array(128);
      s.machine.copyMemory(s.machine.memSlot('ram'), ram);
      const wanted = [0, 1, 2, 3].flatMap((bank) => { const low = (2 * bank) % count + 1; return [low, low + 1, low + 1]; });
      const got = [...ram.subarray(0, 12)];
      judge(`a cartridge of ${1024 * count} bytes`, got.join() === wanted.join() ? [] : [`its parts are ${got.join()}, not ${wanted.join()}`]);
    }
    return { check: 'odyssey2-test-card', unit: 'part of the test card', items };
  },
};
