// UGM's own disk for the Atari ST (machines/atari-st) that changes the border's and the background's colour while the
// picture is drawn, a .ST file that this file assembles (asm68k.ts), under UGM's licence. Its boot sector loads one
// program, which from then on repeats a picture of 50 Hz in four parts:
// - lines 0 to 79: from a point that the picture's address counter gives, a write to colour 0 every 12 cycles, in lines of
//   508 cycles for 512 of the picture, so that the writes meet the picture at each of its phases;
// - lines 80 to 95: accesses to each of the devices, with a colour after each;
// - lines 104 to 199: the interrupts, over an endless loop. Level 2 sets colour 0 at the end of each line, and the MC68901's
//   timer B, at every seventh line's end, shows two colours;
// - below: the same, with the processor stopped between interrupts.
// Interfaces: Atari's Hitchhiker's Guide to the BIOS for the boot sector, Motorola's MC68901 data sheet and
// machines/atari-st. checks/atari-st-hatari.ts compares its picture with Hatari's.

import { Asm68k, abs, d, imm, ind, post, type Ea } from './asm68k.ts';

export const PROGRAM = 0x20000;
const SCREEN = 0x70000;
const SECTORS = 8; // of the program, from the disk's second sector
const COLOR0 = abs(0xffff8240);
const mfp = (register: number): Ea => abs(0xfffffa00 + register);

// The addresses that the second part reads, or writes 0 to: the ROM, the RAM, the cartridge, the MMU, the Shifter, the DMA chip,
// the YM2149, the MC68901 and the two MC6850s.
const devices = (rom: number): [address: number, write: boolean][] => [
  [rom, false], [0x30000, false], [0x30000, true], [0xfa0000, false], [0xffff8001, false], [0xffff8207, false],
  [0xffff8260, false], [0xffff8260, true], [0xffff8609, false], [0xffff8800, false], [0xffff8800, true], [0xfffffa01, false],
  [0xfffffa25, true], [0xfffffc00, false], [0xfffffc02, false], [0xfffffc04, false], [0xfffffc06, true],
];

function program(rom: number): Uint8Array {
  const a = new Asm68k(PROGRAM);
  a.moveToSr(imm(0x2700));
  for (const register of [0x07, 0x09, 0x13, 0x15, 0x19, 0x1b, 0x1d]) a.clr('b', mfp(register)); // no interrupts, no timers
  a.move('b', imm(0x40), mfp(0x17)); // vectors from 100, each interrupt over as it is acknowledged
  a.move('l', imm('level2'), abs(0x68)).move('l', imm('level4'), abs(0x70));
  a.move('l', imm('timer_b'), abs(0x120));

  // The screen: 320 x 200 with 16 colours; line 7 of every 8 shows them all, and the others only colour 0.
  a.move('b', imm(SCREEN >> 16), abs(0xffff8201)).move('b', imm((SCREEN >> 8) & 255), abs(0xffff8203));
  a.clr('b', abs(0xffff8260)).move('b', imm(2), abs(0xffff820a));
  a.lea(abs('palette'), 0).lea(COLOR0, 1).moveq(15, 0);
  a.label('colour').move('w', post(0), post(1)).db('f', 0, 'colour');
  a.lea(abs(SCREEN), 0).moveq(24, 0);
  a.label('band').move('w', imm(7 * 40 - 1), d(1));
  a.label('empty').clr('l', post(0)).db('f', 1, 'empty');
  a.lea(abs('bars'), 1).moveq(39, 1);
  a.label('bar').move('l', post(1), post(0)).db('f', 1, 'bar');
  a.db('f', 0, 'band');

  // The second level 4 from here on is at a picture's end: the first may have waited since before the program began.
  a.clr('w', abs('begun')).moveToSr(imm(0x2300));
  a.label('wait').cmpi('w', 2, abs('begun')).b('ne', 'wait');
  a.label('picture').moveToSr(imm(0x2700));
  a.clr('b', mfp(0x19)).clr('b', mfp(0x1b)).clr('b', mfp(0x07)).clr('b', mfp(0x0b));

  // The address counter's low byte rises by 2 every 4 cycles from the first line's start, and a shift by it makes up for
  // what the loop before it is late.
  a.lea(abs(0xffff8209), 0).lea(COLOR0, 2).lea(abs('writes'), 1).moveq(0, 0).moveq(32, 1);
  a.label('first').move('b', ind(0), d(0)).b('eq', 'first');
  a.sub('w', d(0), 1).dcw(0xe369); // LSL.W D1,D1
  a.move('w', imm(79), d(2));
  a.label('line');
  for (let k = 0; k < 36; k++) a.move('w', post(1), ind(2));
  for (let k = 0; k < 13; k++) a.nop();
  a.lea(abs('writes'), 1).db('f', 2, 'line');

  // Each of the devices is read, and those that a write does not disturb are written, at 5 places of the E clock's cycle,
  // with a colour after each, so that the time that each access takes moves the colours after it.
  a.moveq(0, 0);
  for (const [address, write] of devices(rom)) {
    for (let k = 0; k < 5; k++) {
      a.move('w', imm(k & 1 ? 0x057 : 0x750), ind(2));
      if (write) a.move('b', d(0), abs(address));
      else a.move('b', abs(address), d(1));
      for (let n = 0; n < k; n++) a.nop();
    }
  }
  a.move('w', imm(0), COLOR0);

  a.moveq(0, 7);
  a.move('b', imm(7), mfp(0x21));
  a.move('b', imm(1), mfp(0x13)).move('b', imm(1), mfp(0x07));
  a.move('b', imm(8), mfp(0x1b));
  a.clr('w', abs('begun')).clr('w', abs('tint')).moveToSr(imm(0x2100));
  a.label('busy').addq('w', 1, d(7)).cmpi('w', 2000, d(7)).b('ne', 'busy');
  a.label('rest').stop(0x2100).tst('w', abs('begun')).b('eq', 'rest');
  a.b('ra', 'picture');

  a.label('level2').move('w', abs('tint'), COLOR0).addi('w', 0x011, abs('tint')).rte();
  a.label('level4').addq('w', 1, abs('begun')).rte();
  a.label('timer_b').move('w', imm(0x700), COLOR0).move('w', imm(0x770), COLOR0).rte();
  a.label('begun').dcw(0).label('tint').dcw(0);
  a.label('palette').dcw(0x000, 0x700, 0x070, 0x770, 0x007, 0x707, 0x077, 0x555, 0x333, 0x733, 0x373, 0x773, 0x337, 0x737, 0x377, 0x777);
  a.label('writes');
  for (let k = 0; k < 36; k++) a.dcw([0x700, 0x070, 0x007, 0x777, 0x000, 0x770][k % 6]);
  a.label('bars');
  for (let k = 0; k < 20; k++) for (let plane = 0; plane < 4; plane++) a.dcw(((k & 15) >> plane) & 1 ? 0xffff : 0);
  return a.bytes();
}

// The boot sector: the disk's shape (80 cylinders, 2 sides, 9 sectors of 512 bytes), code that loads the program with
// XBIOS's Floprd and starts it, and the word that makes the sum of its 256 words 0x1234, which marks it as one to run.
function bootSector(): Uint8Array {
  const a = new Asm68k(0);
  a.dcw(0x603c); // BRA.S to 3E
  a.dcb([0, 0, 0, 0, 0, 0x55, 0x47, 0x4d, 0x00, 0x02, 2, 1, 0, 2, 112, 0, 0xa0, 0x05, 0xf9, 3, 0, 9, 0, 2, 0, 0, 0, 0]);
  a.org(0x3e);
  a.move('w', imm(SECTORS), { mode: 4, reg: 7, ext: () => [] }); // the count, then the side, the cylinder and the sector
  for (const word of [0, 0, 2, 0]) a.move('w', imm(word), { mode: 4, reg: 7, ext: () => [] }); // and drive A
  a.move('l', imm(0), { mode: 4, reg: 7, ext: () => [] }).move('l', imm(PROGRAM), { mode: 4, reg: 7, ext: () => [] });
  a.move('w', imm(8), { mode: 4, reg: 7, ext: () => [] }).dcw(0x4e4e); // TRAP #14
  a.jmp(abs(PROGRAM));
  const out = new Uint8Array(512);
  out.set(a.bytes());
  let sum = 0;
  for (let k = 0; k < 510; k += 2) sum += (out[k] << 8) | out[k + 1];
  const last = (0x1234 - sum) & 0xffff;
  out[510] = last >> 8;
  out[511] = last & 255;
  return out;
}

// A disk that runs a program, assembled for the address PROGRAM, as the computer starts.
export function diskThatRuns(code: Uint8Array): Uint8Array {
  const disk = new Uint8Array(737280);
  if (code.length > SECTORS * 512) throw new Error(`the program has ${code.length} bytes`);
  disk.set(bootSector());
  disk.set(code, 512);
  return disk;
}

// `ste`: the disk is one for the STE, whose ROM is at another address.
export const rasterDisk = (ste = false): Uint8Array => diskThatRuns(program(ste ? 0xe00000 : 0xfc0000));
