// UGM's own cartridge for the V.Smile (machines/vsmile), and the check that the whole console shows and hears what veesem's (ISC) does with it at
// VEESEM_REVISION (checks/unsp-veesem.ts): the pictures, while a person uses the controller, and the bytes that the controller says.
//
// As it starts, the cartridge tries the console: its memory, copies, products, a timer, the lines of the picture and the console's own ROM, and
// shows the number of the first trial that fails, or 00. Then it shows the 512 darker and brighter colours, moves a tile with the stick, lights a square for each
// coloured button, on the controller too, plays a tone for each, lists the last bytes from the controller, and lets the picture get dark while Help is held. It does
// not let the controller speak before its 100th picture.
//
// test/vsmile.test.ts compiles veesem's console at that revision (fetched at test time, never stored here) with test/vsmile-oracle.cpp, and
// requires that it gives exactly VEESEM_SAW. veesem does not show the darkening, so that the check leaves Help alone.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { wasm } from '../src/wasm.ts';
import { FONT } from './neo-geo-pocket-rom.ts';
import { assembleUnsp } from './unsp-asm.ts';

export const VSMILE_FILES = ['machines/vsmile/vsmile.ugm', 'machines/vsmile/controller.ugm', 'machines/spg200/spg200.ugm', 'machines/unsp/unsp.ugm'];
const WORDS = 0x10000; // of which the chip shows none below 4000
const LETTERS = 0x4000; // the tiles of 8 x 8 dots of 2 bits, one for each character's code
const SHAPES = 0x5000;  // the tiles of 32 x 32 dots of 8 bits: 1 with 256 colours in squares, and of 4 bits
const TEXT = 0x6000;
const WAVE = 0x7000;
const MAP = 0x0000;     // of the letters, in the chip's memory
const BACK = 0x0800;

const reversed = (v: number): number => (v & 255) << 8 | v >> 8;
// Rows of dots as the picture reads them: the highest bits of the lower byte are the first dot.
const packed = (dots: number[], bits: number): number[] => {
  const out: number[] = [];
  for (let k = 0; k < dots.length; k += 16 / bits) out.push(reversed(dots.slice(k, k + 16 / bits).reduce((w, d) => w << bits | d, 0)));
  return out;
};
const letters = Array.from({ length: 128 }, (_, c) => Array.from({ length: 8 }, (_, y) => {
  const row = c < 32 || c > 126 ? 0 : parseInt(FONT.slice(2 * (8 * (c - 32) + y), 2 * (8 * (c - 32) + y) + 2), 16);
  return packed(Array.from({ length: 8 }, (_, x) => row >> 7 - x & 1), 2)[0]!;
})).flat();
const colours = packed(Array.from({ length: 1024 }, (_, k) => (k >> 6 & 15) << 4 | k >> 1 & 15), 8);
const ball = (edge: number) => packed(Array.from({ length: 1024 }, (_, k) => {
  const far = Math.hypot((k & 31) - 15.5, (k >> 5) - 15.5);
  return far > edge ? 0 : far > edge - 3 ? 1 : 2;
}), 4);
const text = (lines: Record<number, string>): number[] => Array.from({ length: 30 * 64 }, (_, k) => lines[k >> 6]?.padEnd(64).charCodeAt(k & 63) ?? 0);
const SCREEN = text({ 2: '   V.SMILE   UGM', 4: '   TRIALS', 6: '   PICTURES', 8: '   CONTROLLER', 10: '', 12: '' });
const wave = [...Array.from({ length: 64 }, (_, k) => Math.round(32768 + 24000 * Math.sin(k * Math.PI / 32))), 0xffff];
const phase = (hz: number): number => Math.round(hz * 64 / 281250 * 0x80000);
const TONES = [262, 330, 392, 523].map(phase);

const put = (address: number, v: number | string): string => `  r1 = ${v}\n  [${address}] = r1\n`;
const trial = (n: number, body: string): string => `${body.replaceAll('failed', `failed${n}`)}
  jmp passed${n}
failed${n}:
  r4 = ${n}
  goto card
passed${n}:`;
const copy = (from: number, to: number, n: number): string => put(0x3e00, from) + put(0x3e01, 0) + put(0x3e03, to) + put(0x3e02, n);

// In the chip's memory, from 2000 on: the pictures so far, the controller's last byte's place, its bytes, the trial, the stick's way, the coloured buttons and the others.
const [PICTURES, PLACE, BYTES, TRIAL, ACROSS, DOWN, HELD, OTHERS, SPOKEN] = [0x2000, 0x2001, 0x2010, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007];
const program = `
  at 0x8000
  sp = 0x27ff
${trial(1, `
; Trial 1: the chip's memory.
  r2 = 0
one:
  r1 = r2
  r1 ^= 0x5a5a
  [r2++] = r1
  cmp r2, 0x2700
  jne one
  r2 = 0
one2:
  r1 = [r2]
  r1 ^= r2
  cmp r1, 0x5a5a
  jne failed
  r2 += 1
  cmp r2, 0x2700
  jne one2`)}
${trial(2, `
; Trial 2: a copy of the letters, and its end.
${copy(LETTERS + 0x100, 0x1000, 0x200)}
  r2 = 0x1000
  r3 = ${LETTERS + 0x100}
two:
  r1 = [r2++]
  cmp r1, [r3++]
  jne failed
  cmp r2, 0x1200
  jne two
  cmp r1, [0x11ff]
  jne failed`)}
${trial(3, `
; Trial 3: a product with signs, and shifts.
  r1 = -300
  r2 = 1234
  .dw 0xf30a ; r1 times r2, with signs, to r4 and r3
  cmp r3, ${-300 * 1234 & 0xffff}
  jne failed
  cmp r4, ${(-300 * 1234 >> 16) & 0xffff}
  jne failed
  r1 = 0x1234
  r1 = r1 lsr 4
  cmp r1, 0x123
  jne failed`)}
${trial(4, `
; Trial 4: timer A counts 16 ticks of 2048 Hz in about 2 lines of 15,734 Hz each.
${put(0x3d13, 0x05)}${put(0x3d10, 0)}${put(0x3d12, 0xfff0)}${put(0x3d11, 0)}${put(0x3d15, 0)}${put(0x3d14, 1)}
four:
  r1 = [0x3d1c]
  cmp r1, 200
  jne four
  r1 = [0x3d12]
  [0x2100] = r1
four2:
  r1 = [0x3d1c]
  cmp r1, 230
  jne four2
  r1 = [0x3d12]
  r1 -= [0x2100]
  r1 &= 0x000f
  cmp r1, 3
  jb failed
  cmp r1, 5
  ja failed`)}
${trial(5, `
; Trial 5: the console's own ROM, at the last enable.
${put(0x3d23, 0xa8)}
  sr = 0xfc00
  r2 = 0xffc1
  r1 = D:[r2]
  [0x2101] = r1
${put(0x3d23, 0x28)}
  r1 = [0x2101]
  cmp r1, 0x31
  jne failed`)}
  r4 = 0
card:
  [${TRIAL}] = r4
  r2 = ${PICTURES}
  r1 = 0
clear:
  [r2++] = r1
  cmp r2, 0x2100
  je cleared
  cmp r2, ${TRIAL}
  jne clear
  r2 += 1
  jmp clear
cleared:
${copy(TEXT, MAP, SCREEN.length)}
; The colours: 0 to 15 for the letters, five times 16 for the ball and the squares, and from 16 on each with its own number.
  r2 = 0x2b00
  r1 = 0
colour:
  r3 = r1 lsl 4
  r3 = r3 lsl 3
  r3 ^= r1
  r3 &= 0x7fff
  [r2++] = r3
  r1 += 1
  cmp r1, 256
  jne colour
${put(0x2b00, 0)}${put(0x2b01, 0x7fff)}${put(0x2b02, 0x7c00)}
${[0x03e0, 0x001f, 0x7fe0, 0x7c00, 0x7c1f].map((c, k) => put(0x2b10 + 16 * k, 0x8000) + put(0x2b11 + 16 * k, 0x4210) + put(0x2b12 + 16 * k, c)).join('')}
; The layer of colours, one tile of 32 x 32 again and again, and in front the letters.
${put(BACK, 1)}${put(0x2816, 0)}${put(0x2817, 0)}${put(0x2818, 0x00a3)}${put(0x2819, 0x000e)}${put(0x281a, BACK)}${put(0x2821, SHAPES - 0x200 >> 6)}
${put(0x2810, 0)}${put(0x2811, 0)}${put(0x2812, 0x1000)}${put(0x2813, 0x000a)}${put(0x2814, MAP)}${put(0x2820, LETTERS >> 6)}
; The ball that the stick moves, and four squares.
${put(0x2822, SHAPES + 0x200 - 0x100 >> 6)}${put(0x2842, 1)}
${put(0x2c00, 1)}${put(0x2c01, 0)}${put(0x2c02, 0)}${put(0x2c03, 0x25a1)}
${[0, 1, 2, 3].map((k) => put(0x2c04 + 4 * k, 2) + put(0x2c05 + 4 * k, -100 + 60 * k) + put(0x2c06 + 4 * k, -90) + put(0x2c07 + 4 * k, 0x20a1 | k + 1 << 8)).join('')}
; Four voices of the same wave, which end nowhere.
${put(0x3401, 0x7f)}${put(0x3415, 0xffff)}${put(0x340d, 0x80)}
${TONES.map((v, k) => put(0x3000 + 16 * k, WAVE) + put(0x3001 + 16 * k, 0x6000) + put(0x3002 + 16 * k, WAVE) + put(0x3003 + 16 * k, 0x407f) + put(0x3005 + 16 * k, 0) + put(0x3200 + 16 * k, v >> 16) + put(0x3204 + 16 * k, v)).join('')}
${put(0x3400, 0x000f)}
; The serial port at 4800 baud, and the pins by which the controllers may speak.
${put(0x3d33, 0xa0)}${put(0x3d34, 0xfe)}${put(0x3d30, 0xc1)}
${put(0x3d0c, 0)}${put(0x3d0e, 0xffff)}${put(0x3d0d, 0x0300)}
; The interrupts at the picture's end and of the serial port.
${put(0x2863, 7)}${put(0x2862, 1)}${put(0x3d22, 0xffff)}${put(0x3d21, 0x0100)}
  int irq

loop:
  r1 = [${PICTURES}]
loop2:
  cmp r1, [${PICTURES}]
  je loop2
  cmp r1, 100
  jne later
${put(0x3d0c, 0x0100)}
later:
  call numbers
  call sticks
  call buttons
  goto loop

; Four hexadecimal digits of r1 to the map at r2.
digits:
  push r1, r4
  r2 += 4
  r3 = 4
digits2:
  r4 = r1
  r4 &= 15
  r4 += 48
  cmp r4, 58
  jb digits3
  r4 += 7
digits3:
  r2 -= 1
  [r2] = r4
  r1 = r1 lsr 4
  r3 -= 1
  jne digits2
  pop r1, r4
  retf

numbers:
  r1 = [${TRIAL}]
  r2 = ${MAP + 4 * 64 + 16}
  call digits
  r1 = [${PICTURES}]
  r2 = ${MAP + 6 * 64 + 16}
  call digits
  r3 = ${BYTES}
  r2 = ${MAP + 10 * 64 + 3}
numbers2:
  r1 = [r3++]
  call digits
  r2 += 5
  cmp r3, ${BYTES + 7}
  jne numbers2
  r2 = ${MAP + 12 * 64 + 3}
numbers3:
  r1 = [r3++]
  call digits
  r2 += 5
  cmp r3, ${BYTES + 14}
  jne numbers3
  retf

; The ball goes by as many dots as the stick is far, and stays on the screen.
sticks:
  r1 = [${ACROSS}]
  r1 += [0x2c01]
  r1 &= 0x1ff
  [0x2c01] = r1
  r1 = [${DOWN}]
  r1 += [0x2c02]
  r1 &= 0x1ff
  [0x2c02] = r1
  retf

buttons:
  r3 = [${HELD}]
  r2 = 0
buttons2:
  r1 = r3
  r1 &= 1
  r4 = r2 lsl 4
  r4 += 0x3005
  cmp r1, 0
  je quiet
  r1 = 0x60
quiet:
  [r4] = r1
  r4 = r2 lsl 2
  r4 += 0x2c04
  cmp r1, 0
  je dark
  r1 = 2
dark:
  [r4] = r1
  r3 = r3 lsr 1
  r2 += 1
  cmp r2, 4
  jne buttons2
  r1 = 0
  cmp r1, [${OTHERS}]
  je bright
  r1 = [${OTHERS}]
  cmp r1, 3
  je dim
bright:
  r1 = 0
  jmp lit
dim:
  r1 = 0x60
lit:
  [0x2830] = r1
; The controller's lights are the coloured buttons.
  r1 = [${HELD}]
  cmp r1, [${SPOKEN}]
  je told
  r2 = [0x3d31]
  test r2, 0x40
  jne told
  [${SPOKEN}] = r1
  r1 |= 0x60
  [0x3d35] = r1
told:
  retf

picture:
  push r1, r4
  r1 = 7
  [0x2863] = r1
  r1 = [${PICTURES}]
  r1 += 1
  [${PICTURES}] = r1
  pop r1, r4
  reti

; A byte from the controller: kept, and what it says of the stick and the buttons.
serial:
  push r1, r4
  r1 = 3
  [0x3d31] = r1
  r1 = [0x3d36]
  r2 = [${PLACE}]
  r3 = r2
  r3 += ${BYTES}
  [r3] = r1
  r2 += 1
  cmp r2, 14
  jne serial2
  r2 = 0
serial2:
  [${PLACE}] = r2
  r2 = r1
  r2 &= 15
  r1 &= 0xf0
  cmp r1, 0x90
  je coloured
  cmp r1, 0xa0
  je other
  cmp r1, 0xc0
  je across
  cmp r1, 0x80
  jne served
  call way
  [${DOWN}] = r2
  jmp served
across:
  call way
  [${ACROSS}] = r2
  jmp served
coloured:
  [${HELD}] = r2
  jmp served
other:
  [${OTHERS}] = r2
served:
  pop r1, r4
  reti
; 0; 3 to 7 is 1 to 5; B to F is -1 to -5.
way:
  cmp r2, 0
  je way3
  cmp r2, 8
  jae way2
  r2 -= 2
  retf
way2:
  r1 = 10
  r1 -= r2
  r2 = r1
way3:
  retf

  at ${LETTERS}
`;
// The parts of the ROM below the program are laid beside it.
const layout: [number, number[]][] = [[LETTERS, letters], [SHAPES, [...colours, ...ball(15.5), ...packed(Array.from({ length: 1024 }, (_, k) => ((k & 31) < 2 || (k & 31) > 29 || k < 64 || k > 959 ? 1 : 2)), 4)]], [TEXT, SCREEN], [WAVE, wave]];

export function vsmileWords(): Uint16Array {
  const out = assembleUnsp(`${program.replace(/\n  at \S+\n$/, '\n')}
  at 0xfff5
  .dw 0x8000, 0x8000, 0x8000, picture, picture, picture, serial, picture, picture, picture, picture
`, WORDS);
  for (const [at, list] of layout) out.set(list, at);
  return out;
}
export const vsmileCartridge = (): Uint8Array => new Uint8Array(vsmileWords().buffer);

// What a game needs of the console's own ROM, in place of VTech's: words that say that there is no opening to be shown.
export function vsmileSystemWords(): Uint16Array {
  const out = new Uint16Array(0x100000);
  for (let a = 0xfffc1; a < 0xfffdd; a += 2) out[a] = 0x31;
  return out;
}
export const vsmileSystemRom = (): Uint8Array => new Uint8Array(vsmileSystemWords().buffer);

// The parts of the run: pictures, and what the person holds meanwhile: the stick across and up, from -5 to 5, the coloured buttons and the others.
export const RUN: readonly [pictures: number, across: number, up: number, colours: number, others: number][] = [
  [110, 0, 0, 0, 0], [12, 5, 0, 0, 0], [9, -2, 3, 1, 0], [9, -2, 3, 9, 1], [12, 0, -4, 6, 2], [7, 4, 1, 0, 8], [30, 0, 0, 0, 0],
];
export const CONSOLES = ['vsmile', 'vsmile(PAL = 1)'];

// What veesem gives for each console: for each part of the run the sum of its pictures, and last the sum of the memory.
export const VEESEM_SAW: readonly string[][] = [
  ['346439d5', '29f0de1b', '81db0878', '6189b2c7', '7d55a1d', '2b7ae7bb', '1e7204e', '4966025d'],
  ['346439d5', '29f0de1b', '81db0878', '6189b2c7', '7d55a1d', '2b7ae7bb', '1e7204e', '55065c0a'],
];

export async function resultsOf(env: Pick<CheckEnv, 'text'>, console: string): Promise<string[]> {
  const files = await Promise.all(VSMILE_FILES.map(async (file) => ({ file, text: await env.text(file) })));
  const m = wasm(elaborate(files, console));
  const fill = (name: string, words: Uint16Array): void => {
    const all = new Uint32Array(name === 'chip.rom' ? 0x400000 : 0x100000);
    all.set(words);
    m.writeMemory(m.memSlot(name), all);
  };
  fill('chip.rom', vsmileWords());
  fill('chip.system_rom', vsmileSystemWords());
  const dots = new Uint32Array(320 * 240);
  const out: string[] = [];
  const sum = (from: number, list: Uint32Array): number => list.reduce((h, v) => Math.imul(h ^ v, 0x01000193), from);
  // A step of the stick is 24 of the 127 that it goes to each side.
  const pushed = (v: number): bigint => BigInt((v * 24 + Math.sign(v)) & 255);
  for (const [pictures, across, up, colours, others] of RUN) {
    m.setInput('left_x', pushed(across));
    m.setInput('left_y', pushed(-up));
    m.setInput('left_keys', BigInt(others << 8 | colours << 4));
    let total = 0x811c9dc5, left = pictures;
    while (left > 0) {
      m.run(10_000_000, [m.signalSlot('chip.frame')], () => {
        m.copyMemory(m.memSlot('chip.picture'), dots);
        total = sum(total, dots);
        return --left === 0;
      });
    }
    out.push((total >>> 0).toString(16));
  }
  const ram = new Uint32Array(0x4000);
  m.copyMemory(m.memSlot('chip.ram'), ram);
  return [...out, (sum(0x811c9dc5, ram.subarray(0, 0x2700)) >>> 0).toString(16)];
}

export const vsmileTestCard: Check = {
  id: 'vsmile-test-card',
  machine: 'vsmile',
  async run(env: CheckEnv): Promise<CheckResult> {
    const items: ItemResult[] = [];
    for (const [k, console] of CONSOLES.entries()) {
      const got = await resultsOf(env, console);
      const same = got.map((v, n) => v === VEESEM_SAW[k]?.[n]);
      items.push({
        id: k === 0 ? '60 pictures a second' : '50 pictures a second', passed: same.filter(Boolean).length, total: RUN.length + 1,
        failures: same.flatMap((ok, n) => (ok ? [] : [n === RUN.length ? 'the memory at the end differs from veesem\'s' : `the pictures of part ${n + 1} of the run differ from veesem's`])),
      });
    }
    return { check: this.id, unit: 'picture rate', items };
  },
};
