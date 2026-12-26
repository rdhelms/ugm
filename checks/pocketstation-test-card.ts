// UGM's test card for Sony's PocketStation (machines/pocketstation): a memory card that this file makes, under UGM's
// licence, with one program of two blocks, which lie apart on the card. It runs with UGM's own start-up ROM
// (checks/pocketstation-kernel.ts), whose chooser starts it. The program tries the console and keeps in RAM what it
// found; then it shows a lamp for each button that is held and sounds a tone.
//
// The check runs both from power-on on the WebAssembly tier (src/wasm.ts) and compares, part by part, what the program
// found, what the display shows and what the loudspeaker plays with what Martin Korth's psx-spx, chapter
// "Pocketstation" (https://psx-spx.consoledev.net/pocketstation/), says. No console was compared.

import { assembleArm } from './arm-asm.ts';
import { kernel } from './pocketstation-kernel.ts';
import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';

export const POCKETSTATION_FILES = ['machines/pocketstation/pocketstation.ugm', 'machines/arm7tdmi/arm7tdmi.ugm', 'machines/arm7tdmi/thumb.ugm', 'machines/arm7tdmi/multiplier.ugm'];

const CLOCK = 7995392; // ticks in a second
const BLOCK = 8192;
const FIRST = 3; // the program's two blocks on the card
const SECOND = 9;
const LAST_WORD = 0x5ca1ab1e; // the program's last word
const TONE = 142; // timer 1's reload while the tone sounds: a clock of 3 997 696 / 32 Hz, turning over at each (142 + 1)

const PROGRAM = `
R = $600                ; where the program keeps what it found
.org $2000200
 MOV r12, #R
 LDR r1, =$2003FFC      ; 0: the file's last word, in its second block
 LDR r0, [r1]
 STR r0, [r12]
 SWI $16                ; 1: its number
 STR r0, [r12, #4]
 SWI $0D                ; 2, 3: the date and the time
 STR r0, [r12, #8]
 SWI $0E
 STR r0, [r12, #12]

; 4: a byte of the flash memory: what was read from RAM, and the instruction after the next.
 LDR r1, =$11223344
 MOV r2, #$500
 STR r1, [r2]
 MOV r3, #$8000000
 LDR r1, [r2]
 LDRB r0, [r3, #1]
 MOV r4, r4
 MOV r5, r5
 STR r0, [r12, #16]

; 6, 7: writes of the flash memory that nothing unlocked, and through SWI 3.
 LDR r1, =${FIRST} * $2000 + $1F00 + $8000000
 LDR r2, =$1234
 STRH r2, [r1]
 LDR r0, [r1]
 STR r0, [r12, #24]
 MOV r1, #$400
 MOV r2, #0
pattern: ADD r3, r2, #$A0
 STRB r3, [r1, r2]
 ADD r2, r2, #1
 CMP r2, #128
 BNE pattern
 LDR r0, =$3E80 >> 7
 SWI 3
 STR r0, [r12, #28]

; 8 to 10: PrepareExecute of a block that begins no file, of this one, and of none.
 MOV r0, #1
 MOV r1, #${SECOND}
 MOV r2, #0
 SWI 8
 STR r0, [r12, #32]
 MOV r0, #1
 MOV r1, #0
 LDR r2, =$33
 SWI 8
 STR r0, [r12, #36]
 MOV r0, #1
 MOV r1, #${FIRST}
 MOV r2, #0
 SWI 8
 STR r0, [r12, #40]

; 11 to 14: timer 2 at the speeds 5 to 8, over 64 of the paused clock's 4096ths of a second.
 LDR r4, =$B800000
 MOV r0, #1
 STR r0, [r4]
 MOV r5, #5
speeds: MOV r0, r5
 SWI 4
 LDR r1, =$A800020
 LDR r0, =$FFFF
 STR r0, [r1]
 STR r0, [r1, #4]
 LDR r2, =$A000000
 MOV r3, #$200
 STR r3, [r2, #$10]
edge: LDR r0, [r2]
 TST r0, r3
 BEQ edge
 MOV r0, #4
 STR r0, [r1, #8]
 MOV r6, #64
edges: STR r3, [r2, #$10]
late: LDR r0, [r2]
 TST r0, r3
 BEQ late
 SUBS r6, r6, #1
 BNE edges
 LDR r0, [r1, #4]
 MOV r6, #0
 STR r6, [r1, #8]
 LDR r6, =$FFFF
 SUB r0, r6, r0
 ADD r6, r12, #24
 STR r0, [r6, r5, LSL #2]
 ADD r5, r5, #1
 CMP r5, #9
 BNE speeds
 MOV r0, #7
 SWI 4
 STR r0, [r12, #60]     ; 15: the speed before

; 16 to 19: the end of a century, by the clock's own second, and the end of a leap year's February.
 LDR r0, =$19991231
 LDR r1, =$06235959
 SWI $0C
 LDR r2, =$A000000
 MOV r3, #$200
 STR r3, [r2, #$10]
 STR r3, [r2, #8]
 BL second
 SWI $0D
 STR r0, [r12, #64]
 SWI $0E
 STR r0, [r12, #68]
 LDR r0, =$20240228
 LDR r1, =$04235959
 SWI $0C
 BL second
 SWI $0D
 STR r0, [r12, #72]
 SWI $0E
 STR r0, [r12, #76]
 STR r3, [r2, #12]

; 20, 21: a hundred of timer 2's fast interrupts; the count of the clocks between them.
 MOV r0, #2
 LDR r1, =fast
 SWI 1
 MOV r0, #0
 MOV r1, #$580
 STR r0, [r1]
 LDR r1, =$A800020
 LDR r0, =999
 STR r0, [r1]
 STR r0, [r1, #4]
 LDR r0, =$2000
 STR r0, [r2, #$10]
 STR r0, [r2, #8]
 LDR r4, =$A800000
 LDR r0, =$FFFF
 STR r0, [r4]
 STR r0, [r4, #4]
 MOV r0, #5
 STR r0, [r4, #8]
 MOV r0, #4
 STR r0, [r1, #8]
 MOV r3, #$580
hundred: LDR r0, [r3]
 CMP r0, #100
 BCC hundred
 LDR r5, [r4, #4]
 MOV r6, #0
 STR r6, [r1, #8]
 STR r6, [r4, #8]
 LDR r6, =$FFFF
 SUB r5, r6, r5
 STR r0, [r12, #80]
 STR r5, [r12, #84]

; 22: the clock stops until the fire button. 23: what the program does after it.
 MOV r0, #1
 STR r0, [r2, #8]
 STR r0, [r12, #88]
 LDR r1, =$B000004
 STR r0, [r1]

 STR r0, [r12, #92]
 MOV r0, #1
 STR r0, [r2, #12]

; The tone, and a lamp for each button.
 LDR r1, =$D000100
 LDR r3, =field
 MOV r4, #32
draw: LDR r0, [r3], #4
 STR r0, [r1], #4
 SUBS r4, r4, #1
 BNE draw
 MOV r0, #1
 LDR r1, =wave
 SWI 1
 LDR r1, =$A800010
 LDR r0, =${TONE}
 STR r0, [r1]
 STR r0, [r1, #4]
 MOV r0, #5
 STR r0, [r1, #8]
 MOV r0, #$100
 STR r0, [r2, #8]
 LDR r1, =$D800000
 MOV r0, #$20
 STR r0, [r1, #8]
 MOV r0, #1
 STR r0, [r1, #$10]
lamps: LDR r5, [r2, #4]
 LDR r1, =$D000100
 LDR r3, =places
 MOV r4, #5
lamp: LDRH r6, [r3], #2     ; the address of its second row, and its column
 LDRH r7, [r3], #2
 MOVS r5, r5, LSR #1
 MOVCS r8, #$FF
 MOVCC r8, #$81
 MOV r9, #$FF
 MOV r9, r9, LSL r7
 LDR r10, [r1, r6]
 BIC r10, r10, r9
 ORR r10, r10, r8, LSL r7
 MOV r9, #6
rows: STR r10, [r1, r6]
 ADD r6, r6, #4
 SUBS r9, r9, #1
 BNE rows
 SUBS r4, r4, #1
 BNE lamp
 LDR r5, [r2, #4]       ; left and right together go back to the chooser
 AND r5, r5, #6
 CMP r5, #6
 BNE lamps
 MOV r0, #1
 MOV r1, #0
 LDR r2, =$30 + ${FIRST}
 SWI 8
 MOV r0, #0
 SWI 9
stay: B stay
 .pool

second: MOV r5, #$580
 STR r3, [r2, #$10]
hold: LDR r0, [r2, #4]       ; until the clock's line has fallen and risen
 TST r0, r3
 BNE hold
rise: LDR r0, [r2, #4]
 TST r0, r3
 BEQ rise
 MOV r0, #16
rest: SUBS r0, r0, #1
 BNE rest
 BX lr

fast: MOV r0, #$580
 LDR r1, [r0]
 ADD r1, r1, #1
 STR r1, [r0]
 LDR r0, =$A000010
 MOV r1, #$2000
 STR r1, [r0]
 BX lr
wave: LDR r0, =$A000010
 MOV r1, #$100
 STR r1, [r0]
 LDR r0, =$584
 LDR r1, [r0]
 RSB r1, r1, #0
 CMP r1, #0
 LDREQ r1, =$4000
 STR r1, [r0]
 LDR r0, =$D800014
 STR r1, [r0]
 BX lr
 .pool
places: .half 100, 12, 36, 21, 36, 3, 68, 12, 4, 12
field:
`;

const LAMPS = [[24, 12], [8, 21], [8, 3], [16, 12], [0, 12]]; // of bits 0 to 4 (fire, right, left, down, up): the first row of each, and its column

// The rows of the display, bit 0 the leftmost dot, while the buttons `keys` are held.
function field(keys: number): number[] {
  const rows: number[] = Array.from({ length: 32 }, (_, y) => (y % 31 === 0 ? 0xffffffff : 0x80000001));
  LAMPS.forEach(([row, column], k) => {
    const frame = [0, 7].map((e) => row + e);
    for (let y = row; y < row + 8; y++) {
      rows[y] = (rows[y] & ~(0xff << column)) | ((frame.includes(y) || (keys >> k) & 1 ? 0xff : 0x81) << column);
    }
  });
  return rows.map((r) => r >>> 0);
}
const ICONS = [0, 1].map((n) => Array.from({ length: 32 }, (_, y) => (y < 4 || y > 27 ? 0 : (n === 0 ? 0x0ff00ff0 : 0x00ffff00))));

function words(out: Uint8Array, at: number, values: readonly number[]): void {
  values.forEach((v, k) => { for (let b = 0; b < 4; b++) out[at + 4 * k + b] = v >>> (8 * b); });
}

// The program's file: its title, a picture in colour (blank), the file's own picture, the list of the program's
// pictures, and the program.
export function pocketstationProgram(): Uint8Array {
  const source = PROGRAM + field(0).map((r) => ` .word ${r}`).join('\n');
  const out = assembleArm(source, 0x2000000, 2 * BLOCK);
  const ascii = (at: number, t: string): void => { for (let k = 0; k < t.length; k++) out[at + k] = t.charCodeAt(k); };
  ascii(0, 'SC');
  out[2] = 0x11;
  out[3] = 2;
  ascii(4, 'UGM TEST CARD');
  out[0x50] = 1;
  ascii(0x52, 'MCX0');
  out[0x56] = 1;
  words(out, 0x5c, [0x2000200]);
  words(out, 0x100, ICONS[0]);
  words(out, 0x180, [2 | (15 << 16), 0x2003c00]); // two pictures, each for half a second
  words(out, 0x3c00, ICONS.flat());
  words(out, 0x3ffc, [LAST_WORD]);
  return out;
}

// A memory card with one file, whose blocks lie at the numbers `at`.
function cardWith(file: Uint8Array, at: readonly number[], name: string): Uint8Array {
  const out = new Uint8Array(16 * BLOCK);
  const frame = (n: number, bytes: readonly number[]): void => {
    out.set(bytes, 128 * n);
    out[128 * n + 127] = bytes.reduce((a, b) => a ^ b, 0);
  };
  frame(0, [0x4d, 0x43]);
  for (let n = 1; n < 16; n++) {
    const k = at.indexOf(n);
    const next = k < 0 || k === at.length - 1 ? [0xff, 0xff] : [at[k + 1] - 1, 0];
    const bytes = k < 0 ? 0 : at.length * BLOCK;
    frame(n, [k < 0 ? 0xa0 : k === 0 ? 0x51 : k === at.length - 1 ? 0x53 : 0x52, 0, 0, 0,
      ...(k === 0 ? [bytes & 255, (bytes >> 8) & 255, bytes >> 16, 0] : [0, 0, 0, 0]), ...next, ...(k === 0 ? [...name].map((c) => c.charCodeAt(0)) : [])]);
  }
  for (let n = 16; n < 36; n++) frame(n, [255, 255, 255, 255, 0, 0, 0, 0, 255, 255]);
  at.forEach((n, k) => out.set(file.subarray(k * BLOCK, (k + 1) * BLOCK), n * BLOCK));
  return out;
}

export const testCard = (): Uint8Array => cardWith(pocketstationProgram(), [FIRST, SECOND], 'BUGMTSP00000CARD');

// The first block of a memory card whose fifteen others hold one file, for a program's file that comes without a card.
export const cardOfOneFile = (): Uint8Array => cardWith(new Uint8Array(15 * BLOCK), Array.from({ length: 15 }, (_, k) => k + 1), 'BUGMFILP00000ONE').subarray(0, BLOCK);

const PALETTE = [0xc2cbb4, 0x262c22];

export const pocketstationTestCard: Check = {
  id: 'pocketstation-test-card',
  machine: 'pocketstation',
  async run(env: CheckEnv): Promise<CheckResult> {
    const design = elaborate(await Promise.all(POCKETSTATION_FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'pocketstation');
    const s = new Session(design, wasm);
    const { machine } = s;
    s.load('bios', kernel());
    s.load('card', testCard());
    s.setInput('now', 1772323198n); // 28 February 2026, 23:59:58
    const items: ItemResult[] = [];
    const part = (id: string, wrong: string): void => {
      items.push({ id, passed: wrong === '' ? 1 : 0, total: 1, failures: wrong === '' ? [] : [wrong] });
    };
    const shows = (rows: readonly number[]): string => {
      const frame = s.run(CLOCK / 4).frames.at(-1);
      if (!frame) return 'no picture';
      for (let k = 0; k < 1024; k++) {
        const got = (frame.rgba[4 * k] << 16) | (frame.rgba[4 * k + 1] << 8) | frame.rgba[4 * k + 2];
        if (got !== PALETTE[(rows[k >> 5] >>> (k & 31)) & 1]) return `another dot at ${k & 31}, ${k >> 5}`;
      }
      return '';
    };
    const press = (keys: number, seconds: number): void => {
      s.setInput('keys', BigInt(keys));
      s.run(Math.floor(CLOCK * seconds));
      s.setInput('keys', 0n);
    };
    const word = (a: number): number => Number(machine.memValue(machine.memSlot('ram'), a >> 2));
    const found = (k: number): number => word(0x600 + 4 * k);
    const same = (k: number, expected: number): string => (found(k) === expected ? '' : `$${found(k).toString(16)}, not $${expected.toString(16)}`);
    const near = (k: number, expected: number, by: number): string => (Math.abs(found(k) - expected) <= by ? '' : `${found(k)}, not ${expected}`);
    const first = (...all: string[]): string => all.find((w) => w !== '') ?? '';

    s.run(CLOCK / 8);
    part("the chooser: the program's two pictures in turn, half a second each", first(shows(ICONS[0]), (s.run(CLOCK / 4), shows(ICONS[1]))));
    press(1, 0.1);
    s.run(6 * CLOCK);
    part("the file's two blocks at one place, though they lie apart", same(0, LAST_WORD));
    part("the running file's number", same(1, FIRST));
    // The second that the console began with ends when its clock does so for the first time, half a second after the start.
    part("the date and the time of the console's start", first(same(2, 0x20260228), same(3, 0x07235959)));
    const mixed = (0xe1a05005 | (0x11223344 & 0xffffffd0)) >>> 0; // MOV r5, r5
    part('a byte read from the flash memory: of the bus and not of the memory', same(4, (mixed >>> 8) & 255));
    const card = Uint8Array.from({ length: 128 }, (_, k) => Number((machine.memValue(machine.memSlot('card'), (SECOND * BLOCK + 0x1e80 + k) >> 2) >> BigInt(8 * (k & 3))) & 255n));
    part('the flash memory without the three writes that unlock it', same(6, 0));
    part('FlashWriteVirtual: 128 bytes in the second block', first(same(7, 0), card.every((v, k) => v === ((k + 0xa0) & 255)) ? '' : `other bytes: ${card.slice(0, 8).join()}`));
    part('PrepareExecute: not of a block that begins no file, of the chooser, and of this file', first(same(8, FIRST), same(9, 0), same(10, FIRST)));
    [1015808, 1998848, 3997696, 7995392].forEach((hz, k) => part(`the processor's clock at speed ${k + 5}: ${hz} Hz`, near(11 + k, hz / 2 / 64, 60)));
    part('SetCpuSpeed gives the speed before', same(15, 8));
    part('SetBcdDateTime, and the end of a year and of a century', first(same(16, 0x20000101), same(17, 0x07000000)));
    part("the end of a leap year's February the 28th", first(same(18, 0x20240229), same(19, 0x05000000)));
    part("timer 2's fast interrupts: 100, each after 1000 of its counts", first(same(20, 100), near(21, 100 * 1000 / 16, 8)));
    part('CLK_STOP: the processor stands still', first(same(22, 1), same(23, 0)));
    press(1, 0.1);
    s.run(CLOCK / 4);
    part('CLK_STOP: the fire button wakes it', same(23, 1));
    let wrong = shows(field(0));
    for (let k = 0; k < 5 && wrong === ''; k++) {
      s.setInput('keys', 1n << BigInt(k));
      s.run(CLOCK / 8);
      wrong = shows(field(1 << k));
    }
    s.setInput('keys', 0n);
    part('a lamp for each of the five buttons', wrong);
    const heard = s.run(CLOCK).audio.find((x) => x.name === 'speaker')!.channels[0];
    let rises = 0;
    for (let k = 1; k < heard.length; k++) if (heard[k - 1] <= 0 && heard[k] > 0) rises++;
    const hz = 3997696 / 32 / (TONE + 1) / 2;
    part(`the tone: ${hz.toFixed(1)} Hz`, Math.abs(rises - hz) <= 1 ? '' : `${rises} Hz`);
    press(6, 0.1);
    part('DoExecute goes back to the chooser', ICONS.some((icon) => shows(icon) === '') ? '' : 'another picture');
    return { check: this.id, unit: 'part', items };
  },
};
