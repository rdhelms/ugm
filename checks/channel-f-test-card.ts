// UGM's own programs for the Fairchild Channel F (machines/channel-f) in place of the console's two ROMs, UGM's own
// cartridge, and the check that the machine shows what they mean and sounds as they mean.
//
// The first ROM looks for a cartridge, the second has the routine that writes a dot. The cartridge tries whether the ROM
// keeps what it holds, whether its timer interrupts when it should, and what memory it has itself. Then it shows the
// sixteen pairs of dot and background, lines that turn, and below them 24 boxes, whose middles fill: those of the left
// and the right hand controller while they are moved, those of the four buttons, of which the first three sound the
// three tones, and one each for the trials, for 2 KiB of memory, and for 1,024 bits at the ports 24 and 25 or 20 and 21.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { assembleF8 } from './f8-asm.ts';

export const CHANNEL_F_FILES = ['machines/channel-f/channel_f.ugm', 'machines/f8/f8.ugm'];
const FRAME = 264 * 448;
const [WIDTH, HEIGHT] = [104, 256];
const TICKS = 78750000 / 11; // in a second
const BOXES = [{ column: 12, row: 50 }, { column: 62, row: 50 }, { column: 12, row: 57 }];

// The dot routine: r0 the column, r1 the row, r2 the dot in its bits 7 and 6, r3 the tone in its bits 7 and 6. The ports'
// pins are the complements of what is stored. The write bit goes up and down, and then the beam goes back once.
const START = `
        DI
        CLR
        OUTS 0
        OUTS 1
        OUTS 4
        OUTS 5
        DCI 0x0800
        LM
        CI 0x55
        BNZ none
        JMP 0x0802
none:   BR none
`;
const DOT = `
        LR A,2
        COM
        OUTS 1
        LR A,0
        COM
        OUTS 4
        LR A,1
        COM
        NI 0x3F
        AS 3
        OUTS 5
        LI 0x60
        OUTS 0
        LI 0x40
        OUTS 0
        LIS 6
        LR 4,A
wait:   DS 4
        BNZ wait
        POP
        ORG 0x07FF
        DEFB 0xC3
`;
// The trial of 1,024 bits at two ports: r4 the second port, r5 the first, with two bits of the address; what is stored is
// one bit of their sum.
const bits = (port: number, lamp: number): string => {
  const pass = (name: string, each: string): string => `
        CLR
        LR 4,A
        LR 5,A
${name}: LR A,4
        OUT ${port + 1}
        SR 1
        AS 4
        AS 5
        SL 1
        SL 1
        NI 8
        LR 6,A
${each}
        LR A,5
        AI 2
        NI 6
        LR 5,A
        BNZ ${name}
        LR A,4
        INC
        LR 4,A
        BNZ ${name}`;
  return `${pass(`w${port}`, `        AS 5\n        INC\n        OUT ${port}`)}
${pass(`r${port}`, `        LR A,5\n        OUT ${port}\n        IN ${port}\n        NI 0x80\n        SR 4\n        XS 6\n        BNZ n${port}`)}
        LR A,7
        OI ${lamp}
        LR 7,A
n${port}:`;
};
const CARTRIDGE = `
        ORG 0x0800
        DEFB 0x55, 0x2B
        CLR
        LR 3,A
        LR 7,A
        DCI 0x07FF
        ST
        DCI 0x07FF
        LM
        CI 0xC3
        BZ kept
        JMP memory
; 100 counts of 31 clocks, while a loop of 26 clocks runs.
kept:   LI 0x09
        OUTS 12
        CLR
        OUTS 13
        LR 4,A
        LI 0xC4
        OUTS 15
        LIS 3
        OUTS 14
        EI
count:  LR A,4
        INC
        LR 4,A
        BR count

        ORG 0x0900
        CLR
        OUTS 14
        LR A,4
        AI -114
        CI 8
        BNC memory
        LI 0x10
        LR 7,A

; The memory from 2800 to 2FFF: r4 and r5 count its bytes, and their sum is stored.
memory: DCI 0x2800
        CLR
        LR 4,A
        LIS 8
        LR 5,A
store:  LR A,4
        AS 5
        ST
        LR A,4
        INC
        LR 4,A
        BNZ store
        DS 5
        BNZ store
        DCI 0x2800
        LIS 8
        LR 5,A
look:   LR A,4
        AS 5
        CM
        BNZ small
        LR A,4
        INC
        LR 4,A
        BNZ look
        DS 5
        BNZ look
        LR A,7
        OI 0x20
        LR 7,A
small:
${bits(0x24, 0x40)}
${bits(0x20, 0x80)}

; All dots: in the rows 0 to 15 bit 3 and 4 of the column, down to row 47 those of the product of column and row (r6), then 0.
; The background is bit 2 and 3 of the row, and from row 48 on gray.
        CLR
        LR 1,A
row:    CLR
        LR 0,A
        LR 6,A
dot:    LR A,1
        AI -48
        BM high
        CLR
        BR have
high:   LR A,1
        AI -16
        LR A,0
        BM take
        LR A,6
take:   SL 1
        SL 1
        SL 1
have:   NI 0xC0
        LR 2,A
        LR A,0
        CI 125
        BNZ next
        LR A,1
        AI -48
        CLR
        BP back
        LR A,1
        SL 4
        SL 1
        BR back
next:   CI 126
        BNZ draw
        LR A,1
        AI -48
        LI 0x80
        BP back
        LR A,1
        SL 4
back:   NI 0x80
        LR 2,A
draw:   PI 0x0400
        LR A,6
        AS 1
        LR 6,A
        LR A,0
        INC
        LR 0,A
        BP dot
        LR A,1
        INC
        LR 1,A
        CI 64
        BNZ row

        LI 0x40
        LR 2,A
${BOXES.map(({ column, row }) => `
        LI ${column}
        LR 0,A
        LI ${row}
        LR 1,A
        PI edges`).join('')}

; Once and again the hand controllers and the buttons.
loop:   CLR
        OUTS 0
        OUTS 1
        OUTS 4
        INS 4
        COM
        LR 5,A
        INS 1
        COM
        LR 6,A
        INS 0
        COM
        NI 15
        AS 7
        LR 10,A
        NI 7
        CI 4
        BNZ low
        LIS 3
low:    SL 4
        SL 1
        SL 1
        LR 3,A
${BOXES.map(({ column, row }, k) => `
        LI ${column + 1}
        LR 0,A
        LI ${row + 1}
        LR 1,A
        LR A,${[5, 6, 10][k]}
        LR 8,A
        PI middles`).join('')}
        JMP loop

; Eight boxes of 4 x 4 dots, 6 apart.
edges:  LR K,P
        LIS 8
        LR 9,A
box:    LIS 4
        LR 8,A
line:   PI 0x0400
        LR A,0
        INC
        LR 0,A
        PI 0x0400
        LR A,0
        INC
        LR 0,A
        PI 0x0400
        LR A,0
        INC
        LR 0,A
        PI 0x0400
        LR A,0
        AI -3
        LR 0,A
        LR A,1
        INC
        LR 1,A
        DS 8
        BNZ line
        LR A,1
        AI -4
        LR 1,A
        LR A,0
        AI 6
        LR 0,A
        DS 9
        BNZ box
        PK

; The middles of eight boxes, red for a bit of r8 that is 1, bit 0 first.
middles: LR K,P
        LIS 8
        LR 9,A
middle: LR A,8
        SL 4
        SL 1
        SL 1
        SL 1
        LR 2,A
        LR A,8
        SR 1
        LR 8,A
        PI 0x0400
        LR A,0
        INC
        LR 0,A
        PI 0x0400
        LR A,1
        INC
        LR 1,A
        PI 0x0400
        DS 0
        PI 0x0400
        DS 1
        LR A,0
        AI 6
        LR 0,A
        DS 9
        BNZ middle
        PK
`;

export function channelFProgram1(): Uint8Array {
  return assembleF8(START, 1024).memory;
}
export function channelFProgram2(): Uint8Array {
  return assembleF8(DOT, 1024, 0x0400).memory;
}
export function channelFCartridge(): Uint8Array {
  return assembleF8(CARTRIDGE, 2048, 0x0800).memory;
}

// This file's own account of the picture: the colours by name, and of each dot its colour and background.
const COLOURS: Record<string, number> = { black: 0x000000, white: 0xffffff, gray: 0x8d8d8d, 'light green': 0x3ec925, 'light blue': 0x8c71ff, red: 0x832000, green: 0x007000, blue: 0x00006f };
const BACKGROUNDS = ['black', 'light blue', 'gray', 'light green']; // by bit 0: dot 125, bit 1: dot 126
const DOTS = ['', 'blue', 'red', 'green'];
const filled = (held: number[]) => (column: number, row: number): number => {
  if (row < 48) return ((row < 16 ? column : column * row) >> 3) & 3;
  for (const [k, box] of BOXES.entries()) {
    const [x, y] = [column - box.column, row - box.row];
    if (x < 0 || y < 0 || y > 3 || x >= 48 || x % 6 > 3) continue;
    const middle = x % 6 % 3 !== 0 && y % 3 !== 0;
    return !middle ? 1 : (held[k] >> Math.floor(x / 6)) & 1 ? 2 : 0;
  }
  return 0;
};
function meant(held: number[], x: number, y: number): string {
  const before = y === 0 ? 1 : (y - 1) >> 2; // the row of the line before; after the last line it is 65, of which 1 is left
  const back = BACKGROUNDS[before < 48 ? (before >> 2) & 3 : 2];
  const dot = filled(held)(x + 6, y >> 2);
  return dot === 0 ? back : back === 'black' ? 'white' : DOTS[dot];
}

export const channelFTestCard: Check = {
  id: 'channel-f-test-card',
  machine: 'channel-f',
  async run(env: CheckEnv): Promise<CheckResult> {
    const files = await Promise.all(CHANNEL_F_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const items: ItemResult[] = [];
    const judge = (id: string, failures: string[]): void => { items.push({ id, passed: failures.length === 0 ? 1 : 0, total: 1, failures: failures.slice(0, 3) }); };
    const began = (memory: number): Session => {
      const s = new Session(elaborate(files, `channel_f(MEMORY = ${memory})`), wasm);
      s.load('program1', channelFProgram1());
      s.load('program2', channelFProgram2());
      s.load('cartridge', channelFCartridge());
      s.run(FRAME * 180);
      return s;
    };
    const differ = (s: Session, held: number[]): string[] => {
      const { rgba } = s.run(FRAME * 5).frames.at(-1)!;
      const out: string[] = [];
      for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) {
        const at = 4 * (y * WIDTH + x);
        const [is, name] = [rgba[at] << 16 | rgba[at + 1] << 8 | rgba[at + 2], meant(held, x, y)];
        if (is !== COLOURS[name]) out.push(`(${x}, ${y}) is ${is.toString(16)}, not ${name}`);
      }
      return out;
    };
    const s = began(0);
    judge('the picture, with the lamp that the trials hold, and none for the cartridge\'s memory', differ(s, [0, 0, 0x10]));
    judge('silence', s.run(FRAME * 5).audio[0].channels[0].some((v) => Number(v) !== 0) ? ['it sounds'] : []);
    for (const [side, name] of ['left', 'right'].entries()) {
      const wrong: string[] = [];
      for (let bit = 0; bit < 8; bit++) {
        s.setInput(`${name}_hand`, 1n << BigInt(bit));
        wrong.push(...differ(s, [side === 0 ? 1 << bit : 0, side === 1 ? 1 << bit : 0, 0x10]).map((d) => `${bit}: ${d}`));
      }
      s.setInput(`${name}_hand`, 0n);
      judge(`the eight ways to move the ${name} hand controller`, [...wrong, ...differ(s, [0, 0, 0x10])]);
    }
    // The bursts of the third tone: twice in each picture, in the rows 40 to 47 and 56 to 63.
    for (const [bit, name, rises] of [[0, 'Time', TICKS / (16 * 448)], [1, 'Mode', TICKS / (32 * 448)], [2, 'Hold', 2 * TICKS / FRAME], [3, 'Start', 0]] as const) {
      s.setInput('buttons', 1n << BigInt(bit));
      const wrong: string[] = [];
      const samples = Array.from(s.run(FRAME * 9).audio[0].channels[0], Number);
      const heard = samples.filter((v, k) => k > 0 && samples[k - 1] === 0 && v !== 0).length;
      const loud = (from: number, to: number): number => Math.max(...samples.slice(Math.floor(from * samples.length), Math.floor(to * samples.length)));
      // The tone begins within 3 pictures; until then it is silent.
      if (heard < rises * 5 * FRAME / TICKS || heard > rises * 9.2 * FRAME / TICKS) wrong.push(`${heard} waves`);
      if (rises > 0 && loud(0.8, 1) > loud(0, 0.4) / 20) wrong.push('it stays loud');
      wrong.push(...differ(s, [0, 0, 0x10 | 1 << bit]));
      s.setInput('buttons', 0n);
      judge(`the button ${name}, ${rises > 0 ? `with a tone of ${Math.round(rises)} waves a second that fades` : 'in silence'}`, [...wrong, ...differ(s, [0, 0, 0x10])]);
    }
    s.setInput('buttons', 16n);
    s.run(FRAME * 2);
    s.setInput('left_hand', 1n);
    judge('Reset held: the programs stand still', differ(s, [0, 0, 0x10]));
    s.setInput('left_hand', 0n);
    s.setInput('buttons', 0n);
    s.run(FRAME * 180);
    judge('after Reset, the picture again', differ(s, [0, 0, 0x10]));
    judge('a cartridge with 2 KiB of memory', differ(began(1), [0, 0, 0x30]));
    judge('a cartridge with 1,024 bits at the ports 24 and 25', differ(began(2), [0, 0, 0x50]));
    judge('a cartridge with 1,024 bits at the ports 20 and 21', differ(began(3), [0, 0, 0x90]));
    return { check: this.id, unit: 'part', items };
  },
};
