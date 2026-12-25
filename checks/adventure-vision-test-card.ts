// UGM's own three programs for the Entex Adventure Vision (machines/adventure-vision), in place of the 8048's ROM, the
// COP411's and a cartridge, and the check that the machine shows and sounds what they mean.
//
// The cartridge tries, as it starts, whether the 8048's ROM and its own take turns below 1,024 as P12 says, and whether
// the four blocks of memory are four; only if so does it go on. It shows UGM's name in a frame, and a lamp for each
// button and direction, which fills while that is held. As a lamp changes, it sends the COP411 a number, and the COP411
// sounds a tone for it, a quieter one for the directions.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { assemble8048 } from './asm8048.ts';
import { assembleCOP410 } from './cop410-asm.ts';

export const ADVENTURE_VISION_FILES = ['machines/adventure-vision/adventure_vision.ugm', 'machines/i8048/i8048.ugm', 'machines/cop400/cop400.ugm'];
const TURN = 48889; // ticks from one picture to the next
const [WIDE, HIGH, SAMPLES] = [150, 40, 640];
const FIRST = 5; // the sample at which the program's first column begins
const HELD = ['button 1', 'button 2', 'button 3', 'button 4', 'up', 'down', 'left', 'right'];

const LETTERS: Record<string, string[]> = {
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'], G: ['.###.', '#...#', '#....', '#.###', '#...#', '#...#', '.###.'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'], T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'], S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  C: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'], A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'], D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'], ' ': [],
};
const lampAt = (k: number): number => 52 + 6 * k; // a lamp's first column of four, in the lines 25 to 30

function drawing(held: number): boolean[][] {
  const rows = Array.from({ length: HIGH }, (_, y) => Array.from({ length: WIDE }, (_, x) => x === 0 || y === 0 || x === WIDE - 1 || y === HIGH - 1));
  [...'UGM TEST CARD'].forEach((c, k) => LETTERS[c].forEach((row, y) => [...row].forEach((v, x) => { if (v === '#') rows[8 + y][36 + 6 * k + x] = true; })));
  for (let k = 0; k < 8; k++) for (let y = 25; y < 31; y++) for (let x = 0; x < 4; x++) {
    if (k === held || x % 3 === 0 || y === 25 || y === 30) rows[y][lampAt(k) + x] = true;
  }
  return rows;
}
// The bytes of a third of the picture: 50 columns of 5 bytes from address 6 on, each from the lowest LEDs up, 0 for lit.
const third = (part: number): number[] => {
  const rows = drawing(-1);
  return Array.from({ length: 250 }, (_, k) => {
    const [x, group] = [50 * part + Math.floor(k / 5), k % 5];
    return 255 - [0, 1, 2, 3, 4, 5, 6, 7].reduce((v, bit) => v + (rows[39 - 8 * group - bit][x] ? 1 << bit : 0), 0);
  });
};

// Of each lamp: button 3, down, up, right and left, 1 where nothing is held; and the COP411's number, 8 more for the quiet.
const LINES = [0b11001, 0b10101, 0b11110, 0b01101, 0b11011, 0b11101, 0b01111, 0b10111];
const NUMBERS = [1, 2, 3, 4, 9, 10, 11, 12];

// The lines 24 to 31 are the second byte of a column: 25 is bit 6, and 30 is bit 1.
const [FULL, HOLLOW] = [0x81, 0xbd];
const FIRMWARE = `
        .org $003
        JMP show           ; where Entex's ROM has the same
        .org $010
probe:  MOV A,#$5A
        RET
; The picture: each column 44 cycles, but 66 from the last of a block to the first of the next.
        .org $020
show:   MOV A,#$F9
        OUTL P1,A
        MOV R3,A
        MOV R4,#3
high:   JNT1 high
low:    JT1 low
        ${'NOP\n        '.repeat(5)}
block:  ${'NOP\n        '.repeat(10)}
        MOV R0,#6
        MOV R2,#50
column: ${[1, 2, 3, 4, 5].map((k) => `MOV A,#${k << 5}\n        OUTL P2,A\n        MOVX A,@R0\n        INC R0`).join('\n        ')}
        MOV A,#$10
        OUTL P2,A
        NOP
        NOP
        NOP
        DJNZ R2,column
        INC R3
        MOV A,R3
        ANL A,#$FB
        OUTL P1,A
        DJNZ R4,block
        MOV A,#0
        OUTL P2,A
        RET
`;
const CARTRIDGE = `
        JMP start
        .org $010
        MOV A,#$C3
        RET

        .org $400
start:  CALL $010
        XRL A,#$C3
        JNZ bad
        ANL P1,#$FB
        CALL $010
        XRL A,#$5A
        JNZ bad
; 1 to 4 in the four blocks, in the byte that also lets the COP411 run, or not.
        MOV R0,#5
        MOV A,#$F8
        MOV R1,#4
fill:   OUTL P1,A
        INC A
        MOVX @R0,A
        DJNZ R1,fill
        MOV A,#$F8
        MOV R1,#4
        MOV R2,A
look:   MOV A,R2
        OUTL P1,A
        MOVX A,@R0
        INC R2
        XRL A,R2
        JNZ bad
        DJNZ R1,look
        JMP paint
bad:    JMP bad

        .org $480
paint:  ${[0, 1, 2].map((k) => `MOV A,#$${(0xfd + k).toString(16)}
        OUTL P1,A
        MOV R0,#6
copy${k}:  MOV A,R0
        CALL $${1 + k}00
        MOVX @R0,A
        INC R0
        MOV A,R0
        JNZ copy${k}`).join('\n        ')}
        MOV R5,#8
; Once a picture: R6 becomes the lamp that is lit, or 8. A button is a direction with "down" too.
loop:   MOV A,#$FE
        OUTL P1,A
        IN A,P1
        RR A
        RR A
        RR A
        ANL A,#$1F
        CALL which
        MOV R6,A
        MOV R4,#0
        MOV R2,#8
        MOV R0,#${6 + 5 * (lampAt(0) - 50 + 1) + 1}
lamp:   MOV R7,#$${HOLLOW.toString(16)}
        MOV A,R4
        XRL A,R6
        JNZ dark
        MOV R7,#$${FULL.toString(16)}
dark:   MOV A,R7
        MOVX @R0,A
        MOV A,R0
        ADD A,#5
        MOV R0,A
        MOV A,R7
        MOVX @R0,A
        MOV A,R0
        ADD A,#25
        MOV R0,A
        INC R4
        DJNZ R2,lamp
        ANL P1,#$FB
        CALL $003
        MOV A,R6
        XRL A,R5
        JZ loop
        MOV A,R6
        MOV R5,A
        JMP sound

        .org $500
; The number for the COP411: a reset of at least 3 of its cycles, which are 42 of these, and the number while it waits.
sound:  MOV A,#$F8
        OUTL P1,A
        MOV A,#$C0
        OUTL P2,A
        MOV R0,#4
        MOV A,#0
        MOVX @R0,A
        MOVX A,@R0
        MOV R1,#30
reset:  DJNZ R1,reset
        MOV R0,#5
        MOVX A,@R0
        MOV A,R6
        ADD A,#numbers&$FF
        MOVP A,@A
        OUTL P2,A
        MOV R1,#250
hold:   NOP
        DJNZ R1,hold
        MOV A,#0
        OUTL P2,A
        JMP loop
numbers: .byte ${[...NUMBERS, 0].map((n) => n << 4).join(',')}
; The lamp for the five lines, as far as they are one thing held.
which:  ADD A,#lamps&$FF
        MOVP A,@A
        RET
lamps:  .byte ${Array.from({ length: 32 }, (_, lines) => (LINES.indexOf(lines) + 9) % 9).join(',')}

${[0, 1, 2].map((k) => `        .org $${1 + k}00\n        MOVP A,@A\n        RET\n        .org $${1 + k}06\n        .byte ${third(k).join(',')}`).join('\n')}
`;

// The COP411's: after its reset it waits, takes the number and sounds it, one half of a wave in 43 - 2n cycles.
const SOUNDS = `
        CLRA
wait:   AISC 1
        JP wait
        LBI 0,0
        INL
        LBI 0,9
        X 0
        CLRA
        SKE
        JP tone
idle:   JP idle
tone:   SKMBZ 3
        OBD
loop:   LBI 0,10
        CLRA
        AISC 1
        XOR
        X 0
        OMG
        LBI 0,9
        LD 0
delay:  AISC 1
        JP delay
        NOP
        JP loop
`;

export const adventureVisionFirmware = (): Uint8Array => assemble8048(FIRMWARE, 1024);
export const adventureVisionSounds = (): Uint8Array => assembleCOP410(SOUNDS);
export const adventureVisionCartridge = (): Uint8Array => assemble8048(CARTRIDGE, 4096);

// The sample at which each column begins, or ends, for the last: 4 for a column, and 6 at the end of a block.
const BEGINS = Array.from({ length: WIDE + 1 }, (_, x) => FIRST + 4 * x + 2 * Math.min(2, Math.floor(x / 50)));

export const adventureVisionTestCard: Check = {
  id: 'adventure-vision-test-card',
  machine: 'adventure-vision',
  async run(env: CheckEnv): Promise<CheckResult> {
    const files = await Promise.all(ADVENTURE_VISION_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const items: ItemResult[] = [];
    const judge = (id: string, failures: string[]): void => { items.push({ id, passed: failures.length === 0 ? 1 : 0, total: 1, failures: failures.slice(0, 3) }); };
    const s = new Session(elaborate(files, 'adventure_vision'), wasm);
    s.load('firmware', adventureVisionFirmware());
    s.load('sounds', adventureVisionSounds());
    s.load('cartridge', adventureVisionCartridge());
    s.run(4 * TURN);
    const differ = (held: number): string[] => {
      const { frames } = s.run(3 * TURN);
      if (frames.length !== 3) return [`${frames.length} pictures in 3 half turns`];
      const { rgba } = frames[2];
      const rows = drawing(held);
      const out: string[] = [];
      for (let y = 0; y < HIGH; y++) for (let at = 0; at < SAMPLES; at++) {
        const x = BEGINS.findIndex((begin, k) => at >= begin && at < BEGINS[k + 1]);
        const meant = x >= 0 && rows[y][x];
        if (rgba[4 * (y * SAMPLES + at)] > 0 !== meant) out.push(`sample ${at} (column ${x}) of line ${y} is ${meant ? 'dark' : 'lit'}`);
      }
      return out;
    };
    const heard = (): { hertz: number; peak: number } => {
      const samples = Array.from(s.run(4 * TURN).audio[0].channels[0], Number);
      const rises = samples.filter((v, k) => k > 0 && samples[k - 1] === 0 && v !== 0).length;
      return { hertz: rises / ((4 * TURN * 15) / 11e6), peak: Math.max(...samples) };
    };
    judge('the picture', differ(-1));
    judge('silence', heard().peak === 0 ? [] : ['it sounds']);
    HELD.forEach((what, k) => {
      s.setInput('pad', 1n << BigInt(k));
      const wrong = differ(k);
      const { hertz, peak } = heard();
      const meant = 1e6 / (2 * 19 * (43 - 2 * NUMBERS[k]));
      if (Math.abs(hertz - meant) > 5) wrong.push(`${hertz.toFixed(1)} Hz, not ${meant.toFixed(1)}`);
      if (peak !== (k < 4 ? 12000 : 6000)) wrong.push(`a loudness of ${peak}`);
      judge(`${what}: its lamp, and its tone`, wrong);
    });
    s.setInput('pad', 0n);
    judge('all let go: the picture and silence again', [...differ(-1), ...(heard().peak === 0 ? [] : ['it sounds'])]);
    return { check: this.id, unit: 'part', items };
  },
};
