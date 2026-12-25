// UGM's test card for Sega's Visual Memory Unit (machines/vmu): a memory card that this file makes, under UGM's licence,
// formatted as the Dreamcast formats one, with one game. It runs with UGM's own start-up ROM (checks/vmu-rom.ts), which
// starts the game. The game tries the console and keeps in RAM what it found, sleeps until a key is held, and then shows
// a lamp for each key that is held and sounds a tone; its Mode key leaves it for the start-up ROM's clock.
//
// The check runs both from power-on on the WebAssembly tier (src/wasm.ts) and compares, part by part, what the game
// found, what the display shows and what the buzzer plays with what Marcus Comstedt's pages (http://mc.pp.se/dc/vms/)
// say. No console was compared.

import { assembleLC86 } from './lc86-asm.ts';
import { dotsOf, rom } from './vmu-rom.ts';
import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';

export const VMU_FILES = ['machines/vmu/vmu.ugm', 'machines/lc8670/lc8670.ugm'];

const SECOND = 1000000; // ticks
const BLOCK = 512;
const BLOCKS = 6; // of the game
const CYCLES = 32768 / 6; // of the processor in a second, with the crystal
const PATTERN = 0x35; // the first of the 128 bytes that the game writes, each one more than the one before it
const SPARE = 0xb00; // where, behind the program
const REACHED = 0xa5;

// The timers' trials: T0CNT or T1CNT, the registers that it sets first, and the cycles that each half takes from one
// overflow to the next, 0 for one that is not judged. Each lasts from one interrupt of the base timer to the next.
type Trial = { name: string; control: string; run: number; set: Record<string, number>; low: number; high: number };
const TRIALS: Trial[] = [
  { name: 'timer 0, the lower half of 8 bits', control: 'T0CNT', run: 0x45, set: { T0PRR: 255, T0LR: 256 - 200 }, low: 200, high: 0 },
  { name: 'timer 0, both halves of 8 bits, with the prescaler', control: 'T0CNT', run: 0xc5, set: { T0PRR: 246, T0LR: 256 - 30, T0HR: 256 - 27 }, low: 300, high: 270 },
  { name: 'timer 0, 16 bits', control: 'T0CNT', run: 0xe5, set: { T0PRR: 255, T0LR: (65536 - 1200) & 255, T0HR: (65536 - 1200) >> 8 }, low: 0, high: 1200 },
  { name: 'timer 1, both halves of 8 bits', control: 'T1CNT', run: 0xc5, set: { T1LR: 256 - 200, T1HR: 256 - 240 }, low: 200, high: 240 },
  { name: 'timer 1, 16 bits', control: 'T1CNT', run: 0xe4, set: { T1LR: 256 - 100, T1HR: 256 - 7 }, low: 0, high: 700 },
];
const DATES = [ // year, month, day, hour, minute, second; the date half a second later
  [[1999, 12, 31, 23, 59, 59], [2000, 1, 1, 0, 0, 0]],
  [[2000, 2, 28, 23, 59, 59], [2000, 2, 29, 0, 0, 0]],
  [[2001, 2, 28, 23, 59, 59], [2001, 3, 1, 0, 0, 0]],
];

// Of keys 0 to 7 (up, down, left, right, A, B, Mode, Sleep): the lamp's column and row, in cells of 8 dots.
const LAMPS = [[1, 0], [1, 2], [0, 1], [2, 1], [5, 2], [4, 3], [4, 0], [5, 0]];
const PLACES = LAMPS.map(([column, row]) => `${row >> 1}, ${0x80 + (row & 1) * 0x40 + column}`).join(', ');

const PROGRAM = `
LOWS = $10              ; in RAM bank 1: the interrupts so far of the timers' lower and upper halves, by timer
HIGHS = $12
BASES = $14             ; and of the base timer and the keys
KEYS = $15
ORDER = $16             ; where the next interrupt of a timer writes its number, from 20 on, or $10 for nowhere
HELD = $17
INDEX = $18
MIDDLE = $19
LINES = $1A
FOUND = $40             ; what the game found

.org 0
 jmpf main
.org $03
 reti
.org $0B
 reti
.org $13
 jmp timer_0_low
.org $1B
 jmp base
.org $23
 jmp timer_0_high
.org $2B
 jmp timer_1
.org $33
 reti
.org $3B
 reti
.org $43
 reti
.org $4B
 mov #0, P3INT
 inc KEYS
 reti

.org $100
 not1 EXT, 0
 jmpf $100
 ret
.org $110
 not1 EXT, 0
 jmpf $110
 ret
.org $120
 not1 EXT, 0
 jmpf $120
 ret
.org $130
base:
 push IE
 clr1 IE, 7
 not1 EXT, 0
 jmpf base
 inc BASES
 pop IE
 reti
.org $1F0
 not1 EXT, 0
 jmpf $1F0

.org $480
timer_0_low:
 clr1 T0CNT, 1
 inc LOWS
 push ACC
 mov #1, ACC
 br log
timer_0_high:
 clr1 T0CNT, 3
 inc HIGHS
 push ACC
 mov #2, ACC
 br log
timer_1:
 push ACC
 bn T1CNT, 1, timer_1_high
 clr1 T1CNT, 1
 inc LOWS+1
timer_1_high:
 bn T1CNT, 3, timer_1_seen
 clr1 T1CNT, 3
 inc HIGHS+1
timer_1_seen:
 mov #3, ACC
log:
 bp ORDER, 4, log_full
 push $00
 push ACC
 ld ORDER
 st $00
 pop ACC
 st @r0
 inc ORDER
 pop $00
log_full:
 pop ACC
 reti

; Sleeps until the base timer's next interrupt.
next_base:
 ld BASES
asleep:
 set1 PCON, 0
 be BASES, asleep
 ret

main:
 mov #$10, ORDER
 mov #0, LOWS
 mov #0, LOWS+1
 mov #0, HIGHS
 mov #0, HIGHS+1
 mov #0, BASES
 mov #0, KEYS
 ld SP                  ; 0 to 3: registers when a game starts
 st FOUND
 ld PSW
 st FOUND+1
 ld OCR
 st FOUND+2
 ld XBNK
 st FOUND+3
 mov #$80, IE
 call next_base
${TRIALS.map((t, k) => `
${Object.entries(t.set).map(([name, v]) => ` mov #${v}, ${name}`).join('\n')}
 mov #0, LOWS+${t.control === 'T0CNT' ? 0 : 1}
 mov #0, HIGHS+${t.control === 'T0CNT' ? 0 : 1}
 call next_base
 mov #${t.run}, ${t.control}
 call next_base
 mov #0, ${t.control}
 ld LOWS+${t.control === 'T0CNT' ? 0 : 1}
 st FOUND+${4 + 2 * k}
 ld HIGHS+${t.control === 'T0CNT' ? 0 : 1}
 st FOUND+${5 + 2 * k}`).join('\n')}

; Three interrupts wait: timer 1's has the high level, and of two of one level the lower vector's comes first.
 clr1 IE, 7
 mov #$20, ORDER
 mov #8, IP
 mov #$0F, T0CNT
 mov #3, T1CNT
 set1 IE, 7
 nop
 nop
 nop
 nop
 nop
 nop
 mov #0, IP
 mov #$10, ORDER

; Writes of the flash memory through the start-up ROM: in the game's blocks, and behind them.
 call fill
 mov #0, $7C
 mov #0, $7D
 mov #>${SPARE}, $7E
 mov #<${SPARE}, $7F
 call $100
 st FOUND+14
 call $110
 st FOUND+15
 inc $C0
 call $110
 st FOUND+16
 mov #0, $C0
 call $120
 ld $C0
 st FOUND+17
 mov #>${BLOCKS * BLOCK}, $7E
 call $100
 st FOUND+18

; One that nothing unlocked.
 mov #>${SPARE}, TRH
 mov #<${SPARE}, TRL
 mov #0, ACC
 stf
 ldf
 st FOUND+19

; The work RAM, whose address moves on, over its end.
 mov #$FF, VSEL
 mov #1, VRMAD2
 mov #$FE, VRMAD1
 mov #$11, VTRBF
 mov #$22, VTRBF
 mov #$33, VTRBF
 mov #1, VRMAD2
 mov #$FE, VRMAD1
 ld VTRBF
 st FOUND+20
 ld VTRBF
 st FOUND+21
 ld VTRBF
 st FOUND+22

; Dates.
${DATES.map(([[year, month, day, hour, minute, second]], k) => ` call next_base
 clr1 PSW, 1
 mov #${year >> 8}, $17
 mov #${year & 255}, $18
 mov #${month}, $19
 mov #${day}, $1A
 mov #${hour}, $1B
 mov #${minute}, $1C
 mov #${second}, $1D
 mov #1, $1E
 mov #${year % 4 === 0 ? 1 : 0}, $1F
 set1 PSW, 1
 call next_base
 clr1 PSW, 1
${[0x17, 0x18, 0x19, 0x1a, 0x1b, 0x1c, 0x1d].map((v) => ` push ${v}`).join('\n')}
 set1 PSW, 1
${[6, 5, 4, 3, 2, 1, 0].map((n) => ` pop FOUND+${23 + 7 * k + n}`).join('\n')}`).join('\n')}

; Sleeps until a key is held; the base timer sleeps too.
 call next_base
 mov #5, P3INT
 mov #2, PCON
 ld BASES
 st B
 ld KEYS
 st FOUND+45
 mov #${REACHED}, FOUND+46
 call next_base
 ld BASES
 sub B
 st FOUND+44

 mov #${256 - 12}, T1LR
 mov #${256 - 6}, T1LC
 mov #0, P1
 mov #$50, T1CNT
lamps:
 mov #<places, TRL
 mov #>places, TRH
 ld P3
 xor #$FF
 st HELD
 bp HELD, 6, leave
 mov #0, INDEX
lamp:
 ld INDEX
 ldc
 st XBNK
 inc INDEX
 ld INDEX
 ldc
 st $02
 inc INDEX
 mov #$81, MIDDLE
 bn HELD, 0, not_held
 mov #$FF, MIDDLE
not_held:
 ld HELD
 ror
 st HELD
 mov #$FF, @r2
 mov #4, LINES
two_rows:
 ld $02
 add #6
 st $02
 dbnz LINES, middle_rows
 mov #$FF, @r2
 ld INDEX
 bne #16, lamp
 br lamps
middle_rows:
 ld MIDDLE
 st @r2
 ld $02
 add #10
 st $02
 ld MIDDLE
 st @r2
 br two_rows
leave:
 jmp $1F0

fill:
 mov #$80, $00
 mov #${PATTERN}, ACC
fill_byte:
 st @r0
 inc ACC
 inc $00
 push ACC
 ld $00
 bz filled
 pop ACC
 br fill_byte
filled:
 pop ACC
 ret
places:
 .byte ${PLACES}
`;

const ascii = (t: string, length: number, rest = 0): number[] => Array.from({ length }, (_, k) => (k < t.length ? t.charCodeAt(k) : rest));

// The game's file: the program, with the header of a file at 200.
export function vmuGame(): Uint8Array {
  const { bytes } = assembleLC86(PROGRAM, BLOCKS * BLOCK);
  bytes.set([...ascii('UGM TEST CARD', 16, 32), ...ascii('UGM TEST CARD', 32, 32), ...ascii('UGM', 16), 1], 0x200);
  bytes.set([0xff, 0xff, 0, 0xf0], 0x260); // the icon's colours: white and black
  for (let y = 4; y < 28; y++) bytes.fill(0x11, 0x280 + 16 * y + 2, 0x280 + 16 * y + 14);
  return bytes;
}

// A formatted memory card with one game.
export function testCard(): Uint8Array {
  const out = new Uint8Array(256 * BLOCK);
  const word = (at: number, v: number): void => { out.set([v & 255, v >> 8], at); };
  out.set(vmuGame(), 0);
  const root = 255 * BLOCK;
  out.fill(0x55, root, root + 16);
  [254, 1, 253, 13, 0, 200].forEach((v, k) => { word(root + 0x46 + 2 * k, v); });
  const next = (n: number): number => (n < BLOCKS - 1 ? n + 1 : n === BLOCKS - 1 || n === 241 || n >= 254 ? 0xfffa : n > 241 ? n - 1 : 0xfffc);
  for (let n = 0; n < 256; n++) word(254 * BLOCK + 2 * n, next(n));
  const entry = 253 * BLOCK;
  out.set([0xcc, 0, 0, 0, ...ascii('UGM_TEST.VMS', 12)], entry);
  word(entry + 0x18, BLOCKS);
  word(entry + 0x1a, 1);
  return out;
}

// The display's dots, 1 for a dark one, with the lamps of `keys`.
function lamps(keys: number): Uint8Array {
  const out = new Uint8Array(48 * 32);
  LAMPS.forEach(([column, row], k) => {
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      out[(8 * row + y) * 48 + 8 * column + x] = Number(y % 7 === 0 || x % 7 === 0 || ((keys >> k) & 1) === 1);
    }
  });
  return out;
}

const LIGHT = 0x8a9294;
const DARK = 0x5c5358;

export const vmuTestCard: Check = {
  id: 'vmu-test-card',
  machine: 'vmu',
  async run(env: CheckEnv): Promise<CheckResult> {
    const files = await Promise.all(VMU_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const s = new Session(elaborate(files, 'vmu'), wasm);
    const m = s.machine;
    s.load('bios', rom());
    s.load('flash', testCard());
    const items: ItemResult[] = [];
    const item = (id: string, saw: string, wants: string): void => {
      items.push({ id, passed: Number(saw === wants), total: 1, failures: saw === wants ? [] : [`saw ${saw}, not ${wants}`] });
    };
    // The dots of the picture's last frame in `ticks`: of the display, or of the row of signs.
    const show = (ticks: number, signs = false): string => {
      const f = s.run(ticks).frames.at(-1);
      if (f === undefined) return 'no picture';
      let out = '';
      for (let n = signs ? 48 * 33 : 0; n < (signs ? 48 * 41 : 48 * 32); n++) {
        const v = (f.rgba[4 * n] << 16) | (f.rgba[4 * n + 1] << 8) | f.rgba[4 * n + 2];
        out += v === DARK ? '1' : v === LIGHT ? '0' : '?';
      }
      return out;
    };
    s.run(11 * SECOND);
    s.setInput('keys', 1n << 4n);
    s.run(SECOND / 4);
    s.setInput('keys', 0n);
    s.run(SECOND);
    const ram = new Uint32Array(512);
    m.copyMemory(m.memSlot('cpu.ram'), ram);
    const found = Array.from({ length: 47 }, (_, k) => Number(ram[0x140 + k]));
    const list = (at: number, n: number): string => found.slice(at, at + n).join(' ');
    item('the game reaches its end', String(found[46]), String(REACHED));
    item('the stack, RAM bank 1, the clock and the display\'s bank when a game starts', `${found[0]} ${found[1] & 2} ${found[2] & 0xb3} ${found[3] & 3}`, `${0x7f} 2 ${0xa3} 2`);
    const count = (cycles: number): number => (cycles === 0 ? 0 : Math.floor(CYCLES / 2 / cycles));
    TRIALS.forEach((t, k) => { item(t.name, `${t.low && found[4 + 2 * k]} ${t.high && found[5 + 2 * k]}`, `${count(t.low)} ${count(t.high)}`); });
    item('the order of three interrupts', [0x120, 0x121, 0x122].map((n) => ram[n]).join(' '), '3 1 2');
    item('the start-up ROM writes in the game\'s blocks', String(found[14]), '0');
    item('and finds that all is as written, or not', `${found[15]} ${Number(found[16] !== 0)}`, '0 1');
    item('and reads it', String(found[17]), String(PATTERN + 0x40));
    item('and refuses to write behind them', String(found[18]), '255');
    item('the flash memory keeps what it has when nothing unlocked it', String(found[19]), String(PATTERN));
    item('the work RAM\'s address moves on', list(20, 3), '17 34 51');
    DATES.forEach(([from, to], k) => { item(`half a second after ${from.join(' ')}`, list(23 + 7 * k, 7), [to[0] >> 8, to[0] & 255, ...to.slice(1)].join(' ')); });
    item('a key ends the sleep, in which the base timer stands', list(44, 2), '1 1');
    for (const k of [0, 1, 2, 3, 4, 5, 7]) {
      s.setInput('keys', 1n << BigInt(k));
      s.run(SECOND / 2);
      item(`the lamp of key ${k}`, show(SECOND / 20), lamps(1 << k).join(''));
    }
    s.setInput('keys', 0n);
    s.run(SECOND / 2);
    item('all lamps off', show(SECOND / 20), lamps(0).join(''));
    const signs = show(SECOND / 20, true);
    const lit = [0, 1, 2, 3].map((n) => Number([...signs].some((dot, k) => dot === '1' && Math.floor((k % 48) / 12) === n)));
    item('the sign of a game', lit.join(' '), '0 1 0 0');
    const heard = s.run(SECOND).audio[0].channels[0];
    let turns = 0;
    const middle = heard.reduce((a, b) => a + b, 0) / heard.length;
    for (let k = 1; k < heard.length; k++) if (heard[k - 1] < middle && heard[k] >= middle) turns++;
    item('the tone', String(Math.abs(turns - CYCLES / 12) < 1.5), 'true');
    s.setInput('keys', 1n << 6n);
    s.run(SECOND / 4);
    s.setInput('keys', 0n);
    s.run(SECOND / 4);
    item('the start-up ROM\'s clock', show(SECOND / 20), dotsOf(['00:00', '', 'A FOR', ' GAME']).join(''));
    return { check: 'vmu-test-card', unit: 'part', items };
  },
};
