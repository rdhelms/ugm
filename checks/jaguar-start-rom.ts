// UGM's own start-up ROM for the Atari Jaguar (machines/jaguar), under UGM's licence, for a person who has none of Atari's, and
// UGM's own tables for the memory of 4 KiB in Jerry that Atari filled with eight waves. Both are written from what Atari's
// manual says that they are for, and hold nothing of Atari's.
//
// The start-up program sets the memory's clocks, the picture's times for the console's standard, an empty list of objects and
// a black picture, and starts the cartridge at the address that its long at 800404 states. It reads nothing else of the
// cartridge, compares nothing, decrypts nothing, and leaves no sign that a check had passed: it knows nothing of any copy
// protection.
//
// The waves are UGM's by formula, after the manual's one line about each, so a game's sound that is made from them
// differs from the console's. The person can supply Atari's instead.

import { abs, imm, ind, Asm68k } from './asm68k.ts';

const LIST = 0x1000;
const STACK = 0x200000;

// The picture's times, in the chip's units: HP, HBB, HBE, HDB1, HDB2, HDE, VP, VBB, VBE, VDB, VDE. A line has 2 * (HP + 1) clocks of
// 26.59 MHz: 63.6 microseconds for NTSC and 64 for PAL; the positions across have in bit 10 the line's half, and those down
// count half lines.
const ACROSS = [0x2e, 0x30, 0x32, 0x38, 0x3a, 0x3c];
const DOWN = [0x3e, 0x40, 0x42, 0x46, 0x48];
const NTSC = [844, 0x6b1, 125, 125, 125, 0x6b1, 523, 500, 24, 24, 500];
const PAL = [850, 0x711, 158, 158, 158, 0x711, 623, 600, 34, 34, 600];

export function startRom(): Uint8Array {
  const a = new Asm68k(0xe00000);
  a.dcl(STACK, 'start').label('start');
  a.move('w', imm(0x1865), abs(0xf00000)); // the cartridge 32 bits wide, the RAM at its fastest, 6 clocks for a peripheral
  a.move('l', imm(0), abs(0xf02114)).move('l', imm(0), abs(0xf1a114)); // both processors stand still
  a.move('w', imm(0x1f00), abs(0xf000e0)).move('w', imm(0x3f00), abs(0xf10020)); // no interrupts
  a.move('l', imm(0), abs(LIST)).move('l', imm(4), abs(LIST + 4)); // the stop
  a.move('w', imm(LIST), abs(0xf00020)).move('w', imm(0), abs(0xf00022));
  a.btst(4, abs(0xf14003)).b('eq', 'pal');
  for (const [name, times] of [['ntsc', NTSC], ['pal', PAL]] as const) {
    a.label(name);
    [...ACROSS, ...DOWN].forEach((at, k) => a.move('w', imm(times[k]), abs(0xf00000 + at)));
    if (name === 'ntsc') a.b('ra', 'set');
  }
  a.label('set').move('l', imm(0), abs(0xf0002a)).move('w', imm(0), abs(0xf00058)).move('w', imm(0x06c1), abs(0xf00028));
  a.lea(abs(0x800404), 0).move('l', ind(0), { mode: 1, reg: 0, ext: () => [] }).jmp(ind(0));
  return a.bytes();
}

// Eight waves of 128 long words, each a signed number of 16 bits: a triangle, a sine, a sine whose loudness swells once, a sine
// with its second harmonic, a sine that rises from 1 to 16 periods, a triangle with noise, a spike, and noise.
export function waves(): Uint8Array {
  let s = 0x2545f491;
  const noise = (): number => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return s / 2 ** 31; };
  const sine = (turns: number): number => Math.sin(2 * Math.PI * turns);
  const triangle = (t: number): number => (t < 0.25 ? 4 * t : t < 0.75 ? 2 - 4 * t : 4 * t - 4);
  const shapes: ((t: number, k: number) => number)[] = [
    triangle, sine, (t) => sine(8 * t) * (1 - Math.cos(2 * Math.PI * t)) / 2, (t) => (sine(t) + sine(2 * t)) / 1.7602,
    (t) => sine(t + 7.5 * t * t), (t) => 0.75 * triangle(t) + 0.25 * noise(), (_, k) => (k === 0 ? 1 : 0), noise,
  ];
  const out = new Uint8Array(4096);
  const view = new DataView(out.buffer);
  shapes.forEach((shape, n) => { for (let k = 0; k < 128; k++) view.setInt32(512 * n + 4 * k, Math.round(32767 * shape(k / 128, k))); });
  return out;
}
