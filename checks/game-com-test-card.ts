// UGM's own program for the Game.com (machines/game-com) in place of the ROM in its chip, UGM's own pattern in place of
// the console's ROM, UGM's own cartridge, and the check that the machine shows what they mean and sounds as they mean.
//
// The cartridge draws stripes, and has the chip copy blocks: from the console's ROM and from the cartridge, whole and
// with holes, mirrored, from one half of the display's memory to the other and back, and to the saved memory and back.
// Then it tries both timers and the memories, and shows four rows of 16 lamps: the columns where the pen is felt, the
// rows, the keys, and last the seconds in the clock's register and as its interrupts count them (3 lamps each), and in
// the lamps 8 to 11 the trials. Up and Down choose the shades, Left shows the other half of the display's memory, Right
// turns the display off. A, B and C each sound a channel, and D the direct output.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { assembleSm8500 } from './sm8500-asm.ts';

export const GAME_COM_FILES = ['machines/game-com/game-com.ugm', 'machines/sm8521/sm8521.ugm', 'machines/sm8521/sm8500.ugm'];
const FRAME = 600 * 167;
const [WIDTH, HEIGHT] = [200, 160];
const CLOCK = 5529600; // ticks in a second

// The blocks that are copied, by the registers of the copier in their order from 0035 on, and its control. In the chip's
// words x is along a byte's four dots, which on this console is down the display, and y is across.
type Block = { x: number; y: number; width: number; height: number; toX: number; toY: number; shades: number; bank: number; pages: number; control: number };
const block = (x: number, y: number, width: number, height: number, toX: number, toY: number, shades: number, bank: number, pages: number, control: number): Block =>
  ({ x, y, width, height, toX, toY, shades, bank, pages, control });
const BLOCKS: readonly Block[] = [
  block(5, 9, 47, 39, 4, 40, 0xe4, 3, 0, 0x83),       // the console's ROM to the display
  block(5, 9, 31, 23, 100, 4, 0x1b, 3, 0, 0x82),      // the same over the stripes, but for the dots that are 0
  block(100, 20, 60, 50, 2, 90, 0xe4, 0x11, 0, 0x83), // the cartridge to the display
  block(40, 60, 30, 35, 5, 150, 0xe4, 3, 0, 0x9b),    // to the left and upwards
  block(3, 38, 55, 45, 17, 7, 0xe4, 0, 2, 0x81),      // the display's first half to its second
  block(17, 7, 55, 45, 67, 41, 0x39, 0, 1, 0x81),     // and back
  block(1, 91, 40, 30, 2, 3, 0xe4, 0, 0, 0x87),       // the display to the saved memory
  block(2, 3, 40, 30, 60, 150, 0x93, 0, 0, 0x85),     // and back
];
// The dots of the console's ROM, from C000 on, and of the cartridge, from 4000 on.
const kernelDot = (x: number, y: number): number => ((x + 2 * y) >> 3) & 3;
const cartridgeDot = (x: number, y: number): number => ((x * y) >> 5) & 3;
const pattern = (dot: (x: number, y: number) => number): number[] => Array.from({ length: 16384 }, (_, k) =>
  [0, 1, 2, 3].reduce((byte, n) => (byte << 2) | dot(4 * (k & 63) + n, k >> 6), 0));

const LAMPS = { column: 64, row: 128 };
const PERIODS = [195, 391, 99];
const LEVELS = [31, 20, 16];
const TONES = [(k: number) => k >> 1, (k: number) => (k < 16 ? 7 : 8)]; // the 32 steps, as numbers of 4 bits
const wave = (tone: (k: number) => number): string => Array.from({ length: 16 }, (_, k) => tone(2 * k) | tone(2 * k + 1) << 4).join(', ');

// Its interrupts go on at 2004 and every 4 bytes from there.
const START = `
        DEFW ${Array.from({ length: 16 }, (_, k) => 0x2004 + 4 * k).join(', ')}
        MOV 0x19,#0x40
        MOVW 0x1C,#0x0400
        MOV 0x17,#0x40
        MOV 0x25,#0x20
        MOV 0x26,#0x21
        MOV 0x27,#0x22
        MOV 0x28,#0x23
        MOV r0,@0x2000
        CMP r0,#0xFF
none:   BR Z,none
        JMP 0x2000
`;
const counts = (register: number): string => `\n        INC ${register}\n        IRET\n        NOP`;
const nothing = '\n        IRET\n        DEFS 3';
const PROGRAM = `
        JMP start
        NOP
; Copier, timer 0, -, outside, serial, -, -, display, -, timer 1, -, clock, -, port, watchdog, NMI.
${[0x84, 0x80, 0, 0, 0, 0, 0, 0x81, 0, 0x82, 0, 0x83, 0, 0, 0, 0].map((r) => (r ? counts(r) : nothing)).join('')}

start:  CLR 0x81
        CLR 0x85
        MOVW RR8,#0xA000
        MOVW RR10,#${32 * 40}
        MOV r0,#0x1B
stripe: MOV (RR8)+,r0
        DECW RR10
        BR NZ,stripe
        MOVW RR10,#${16384 - 32 * 40}
        CLR r0
empty:  MOV (RR8)+,r0
        DECW RR10
        BR NZ,empty

        MOV 0x30,#0x80
        MOV 0x10,#0x81
        MOV 0x11,#0
        EI
        MOVW RR8,#blocks
        MOV r3,#${BLOCKS.length}
copy:   MOV r1,#0x35
        MOV r2,#9
field:  MOV r0,(RR8)+
        MOV (r1)+,r0
        DBNZ r2,field
        MOV r0,(RR8)+
        MOV 0x34,r0
wait:   HALT
        BBS 0x34,#7,wait
        DBNZ r3,copy

; In a frame of 100,200 clocks the timers ask every 9 x 512 and every 11 x 1,024.
        CALL frame
        MOV 0x51,#9
        MOV 0x53,#11
        MOV 0x50,#0x81
        MOV 0x52,#0x82
        CLR 0x80
        CLR 0x82
        MOV 0x10,#0xC1
        MOV 0x11,#0x50
        CALL frame
        CLR 0x50
        CLR 0x52
        MOV r0,0x80
        SUB r0,#20
        CMP r0,#3
        BR NC,second
        BSET 0x85,#0
second: MOV r0,0x82
        SUB r0,#8
        CMP r0,#2
        BR NC,saved
        BSET 0x85,#1
saved:  MOV r0,#0x5A
        MOVW RR8,#0xFFF0
        MOV @5(RR8),r0
        COM r0
        MOV -(RR8),r0
        CMP r0,@0xFFEF
        BR NZ,drawn
        COM r0
        CMP r0,@0xFFF5
        BR NZ,drawn
        BSET 0x85,#2
drawn:  MOV r0,@0xA000
        CMP r0,#0
        BR NZ,sounds
        BSET 0x85,#3

sounds: MOV r1,#0x60
        MOV r2,#32
        MOVW RR8,#waves
step:   MOV r0,(RR8)+
        MOV (r1)+,r0
        DBNZ r2,step
        MOV 0x42,#${LEVELS[0]}
        MOV 0x44,#${LEVELS[1]}
        MOV 0x4A,#${LEVELS[2]}
        MOVW 0x46,#${PERIODS[0]}
        MOVW 0x48,#${PERIODS[1]}
        MOVW 0x4C,#${PERIODS[2]}
        MOV 0x4E,#0x40
        CLR 0x83
        MOV 0x54,#0x80

loop:   CALL frame
        MOV 0x15,#0xFF
        MOV 0x16,#0x7F
        MOV r3,0x14
        MOV r2,0x15
        COM r3
        COM r2
        AND r2,#3
        MOV 0x16,#0xFF
        BBS 0x14,#1,no_d
        BSET r2,#2
no_d:   BBS 0x14,#0,no_power
        BSET r2,#3
no_power: MOV 0x86,r3
        MOV 0x87,r2
        MOVW RR8,#lamps2
        CALL lamps

; One line after another is low.
        MOVW RR10,#0xFFFB
        MOVW RR12,#0
        MOVW RR14,#0
        MOV r7,#13
line:   MOV 0x15,r11
        MOV 0x16,r10
        MOV r5,0x14
        MOV r4,0x15
        COM r5
        COM r4
        AND r4,#3
        ORW RR14,RR4
        CMPW RR4,#0
        CLRC
        BR Z,unfelt
        SETC
unfelt: RRC r12
        RRC r13
        SETC
        RLC r11
        RLC r10
        DBNZ r7,line
        MOV r7,#3
shift:  SRL r12
        RRC r13
        DBNZ r7,shift
        MOVW RR2,RR12
        MOVW RR8,#lamps0
        CALL lamps
        MOVW RR2,RR14
        MOVW RR8,#lamps1
        CALL lamps

        MOV r3,0x83
        AND r3,#7
        SLL r3
        SLL r3
        SLL r3
        MOV r0,0x54
        AND r0,#7
        OR r3,r0
        MOV r2,0x85
        MOVW RR8,#lamps3
        CALL lamps

        XOR 0x4E,#0x80
        MOV r0,#0x80
        BBC 0x86,#7,no_a
        BSET r0,#0
no_a:   BBC 0x87,#0,no_b
        BSET r0,#1
no_b:   BBC 0x87,#1,no_c
        BSET r0,#2
no_c:   BBC 0x87,#2,sound
        MOV r0,#0x88
sound:  MOV 0x40,r0
        MOV r0,0x86
        AND r0,#7
        SWAP r0
        BBS 0x86,#3,shades
        BSET r0,#7
shades: MOV 0x30,r0
        JMP loop

; Until the display's next interrupt.
frame:  MOV r0,0x81
still:  HALT
        CMP r0,0x81
        BR Z,still
        RET

; 16 lamps from RR8 on, lit for a bit of RR2 that is 1, bit 0 first.
lamps:  MOV r1,#16
        MOVW RR6,#0x3FFC
lamp:   MOVW RR4,#0x300C
        SRL r2
        RRC r3
        BR NC,dark
        MOVW RR4,RR6
dark:   MOVW (RR8),RR6
        ADDW RR8,#40
        MOV r0,#4
middle: MOVW (RR8),RR4
        ADDW RR8,#40
        DBNZ r0,middle
        MOVW (RR8),RR6
        ADDW RR8,#120
        DBNZ r1,lamp
        RET

blocks:
${BLOCKS.map((b) => `        DEFB ${[b.x, b.y, b.width, b.height, b.toX, b.toY, b.shades, b.bank, b.pages, b.control].join(', ')}`).join('\n')}
waves:  DEFB ${wave(TONES[0])}
        DEFB ${wave(TONES[1])}
`;

export function gameComInternal(): Uint8Array {
  return assembleSm8500(START, 4096, 0x1000).memory;
}
export function gameComKernel(): Uint8Array {
  const out = new Uint8Array(262144);
  out.set(pattern(kernelDot), 0xc000);
  return out;
}
export function gameComCartridge(): Uint8Array {
  const rows = [0, 1, 2, 3].map((n) => `lamps${n}`);
  const source = rows.reduce((text, name, n) => text.replaceAll(`#${name}\n`, `#${0xa000 + 40 * (LAMPS.column + 1) + (LAMPS.row + 8 * n) / 4}\n`), PROGRAM);
  const out = new Uint8Array(32768);
  out.set(assembleSm8500(source, 8192, 0x2000).memory);
  out.set(pattern(cartridgeDot), 0x4000);
  return out;
}

// This file's own account of the display's memory: the two halves, each of 200 columns of 160 dots.
function drawn(): number[][][] {
  const empty = (): number[][] => Array.from({ length: 204 }, () => new Array<number>(160).fill(0));
  const halves = [empty(), empty()];
  for (let y = 0; y < 32; y++) for (let x = 0; x < 160; x++) halves[0][y][x] = x & 3;
  const saved = Array.from({ length: 128 }, () => new Array<number>(256).fill(0));
  for (const b of BLOCKS) {
    const way = (b.control >> 1) & 3;
    const from = (x: number, y: number): number => (way === 1 ? (b.bank < 16 ? kernelDot : cartridgeDot)(x, y) : way === 2 ? saved[y][x] : halves[b.pages & 1][y][x]);
    const to = way === 3 ? saved : halves[b.pages >> 1];
    for (let j = 0; j <= b.height; j++) for (let i = 0; i <= b.width; i++) {
      const dot = from(b.control & 8 ? b.x - i : b.x + i, b.control & 16 ? b.y - j : b.y + j);
      if (dot !== 0 || b.control & 1) to[b.toY + j][b.toX + i] = (b.shades >> (2 * dot)) & 3;
    }
  }
  return halves;
}
const COLOURS = [0x000000, 0x0f4f2f, 0x6f8f4f, 0x8fcf8f, 0xdfff8f];
const SHADES = [[4, 3, 2, 0], [4, 3, 1, 0], [4, 3, 1, 0], [4, 2, 1, 0]];
type Shown = { columns?: number; rows?: number; keys?: number; seconds?: number; shades?: number; second?: boolean; off?: boolean };

const TRIALS = 0x0f00;
const KEYS = ['Up', 'Down', 'Left', 'Right', 'Menu', 'Pause', 'Sound', 'A', 'B', 'C', 'D', 'Power'];

export const gameComTestCard: Check = {
  id: 'game-com-test-card',
  machine: 'game-com',
  async run(env: CheckEnv): Promise<CheckResult> {
    const files = await Promise.all(GAME_COM_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const items: ItemResult[] = [];
    const judge = (id: string, failures: string[]): void => { items.push({ id, passed: failures.length === 0 ? 1 : 0, total: 1, failures: failures.slice(0, 3) }); };
    const s = new Session(elaborate(files, 'game_com'), wasm);
    s.load('internal', gameComInternal());
    s.load('kernel', gameComKernel());
    s.load('cartridge', gameComCartridge());
    s.run(FRAME * 16);
    const halves = drawn();
    const differ = (shown: Shown, masks = [0, 1, 2, 3]): string[] => {
      const { rgba } = s.run(FRAME * 4).frames.at(-1)!;
      const lit = [shown.columns ?? 0, shown.rows ?? 0, shown.keys ?? 0, TRIALS | (shown.seconds ?? 0) * 9];
      const out: string[] = [];
      for (let row = 0; row < HEIGHT; row++) for (let column = 0; column < WIDTH; column++) {
        const [x, y] = [column - LAMPS.column, row - LAMPS.row];
        let dot = halves[shown.second ? 1 : 0][column][row];
        if (!shown.second && x >= 0 && x < 128 && y >= 0) {
          if (!masks.includes(y >> 3)) continue;
          const [i, j] = [x & 7, y & 7];
          const edge = i === 1 || i === 6 || j === 1 || j === 6;
          if (i > 0 && i < 7) dot = j === 0 || j === 7 ? 0 : edge || (lit[y >> 3] >> (x >> 3)) & 1 ? 3 : 0;
        }
        const at = 4 * (row * WIDTH + column);
        const is = rgba[at] << 16 | rgba[at + 1] << 8 | rgba[at + 2];
        const means = COLOURS[shown.off ? 4 : SHADES[shown.shades ?? 0][dot]];
        if (is !== means) out.push(`(${column}, ${row}) is ${is.toString(16)}, not ${means.toString(16)}`);
      }
      return out;
    };
    judge('the picture, with the lamps of the trials', differ({}));
    KEYS.forEach((name, k) => {
      s.setInput('keys', 1n << BigInt(k));
      judge(`the key ${name}`, differ({ keys: 1 << k, shades: k < 2 ? 1 << k : 0, second: k === 2, off: k === 3 }, [0, 1, 2]));
    });
    s.setInput('keys', 3n);
    judge('the keys Up and Down, and the third set of shades', differ({ keys: 3, shades: 3 }, [0, 1, 2]));
    s.setInput('keys', 0n);
    const wrong: string[] = [];
    for (let k = 0; k < 26; k++) {
      const [column, row] = [k >> 1, (7 * k) % 10];
      s.setInput('pen_x', BigInt(16 * column + (column === 12 ? 7 : 15) * (k & 1)));
      s.setInput('pen_y', BigInt(16 * row + 15 * (k & 1)));
      s.setInput('pen', 1n);
      wrong.push(...differ({ columns: 1 << column, rows: 1 << row }, [0, 1, 2]));
    }
    s.setInput('pen', 0n);
    judge('the pen in 26 places', [...wrong, ...differ({}, [0, 1, 2])]);

    const heard = (key: number): number[] => {
      s.setInput('keys', key === 0 ? 0n : 1n << BigInt(key));
      s.run(FRAME * 3);
      return Array.from(s.run(CLOCK / 4).audio[0].channels[0], (v) => Number(v) >> 8);
    };
    judge('silence', heard(0).some((v) => v !== 0) ? ['it sounds'] : []);
    [7, 8].forEach((key, n) => {
      const samples = heard(key);
      const steps = Array.from({ length: 32 }, (_, k) => ((TONES[n](k) ^ 8) - 8) * LEVELS[n] >> 1);
      const waves = samples.filter((v, k) => k > 0 && samples[k - 1] < 0 && v >= 0).length;
      const means = CLOCK / 2 / (32 * (PERIODS[n] + 1)) / 4;
      judge(`the key ${KEYS[key]}, with a tone of ${Math.round(4 * means)} waves a second`, [
        ...(Math.abs(waves - means) > 1 ? [`${waves} waves in a quarter of a second`] : []),
        ...([...new Set(samples)].sort().join() !== [...new Set(steps)].sort().join() ? ['other steps'] : []),
      ]);
    });
    const noise = heard(9);
    const changes = noise.filter((v, k) => k > 0 && noise[k - 1] !== v).length / noise.length;
    judge('the key C, with noise of two levels', [
      ...([...new Set(noise)].sort().join() !== [-8 * LEVELS[2] >> 1, 7 * LEVELS[2] >> 1].sort().join() ? ['other levels'] : []),
      ...(changes < 0.25 || changes > 0.35 ? [`it changes in ${changes} of the samples`] : []),
    ]);
    const direct = heard(10);
    const each = direct.filter((v, k) => k > 0 && direct[k - 1] !== v).length;
    judge('the key D, with the direct output that changes once in each frame', [
      ...([...new Set(direct)].sort().join() !== '-64,64' ? ['other levels'] : []), ...(Math.abs(each - CLOCK / 4 / FRAME) > 1 ? [`${each} changes`] : []),
    ]);
    s.setInput('keys', 0n);
    const seconds = Math.floor(s.tick / CLOCK);
    s.run(CLOCK * (seconds + 1) - s.tick + CLOCK / 2 + FRAME);
    judge('the clock, in its register and by its interrupts', differ({ seconds: (seconds + 1) & 7 }));
    return { check: this.id, unit: 'part', items };
  },
};
