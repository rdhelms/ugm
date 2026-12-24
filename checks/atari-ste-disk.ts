// UGM's own disk for what the Atari STE (machines/atari-st) has and the ST has not, a .ST file that this file assembles
// (asm68k.ts), under UGM's licence. atari-st-raster.ts's boot sector loads one program. It fills the screen and the
// blitter's source with words that a generator gives, does 60 blits whose registers a generator of this file gives, into
// the screen's lower part, and from then on repeats a picture of 50 Hz:
// - lines 1 to 100: timer B sets, at the end of each line, by how many pixels the next is scrolled, how many words it leaves
//   out after it, and at every seventh line the address that the picture goes on from;
// - from line 110: from a point that the picture's address counter gives, blits that share the bus with the processor or
//   keep it, from words of colour to colour 0 or from RAM to RAM, while and after which the processor changes colour 0;
// - below: what the 60 blits left.
// The 16 colours use all 12 bits. Interfaces: machines/atari-st. checks/atari-st-hatari.ts compares its picture with
// Hatari's.

import { Asm68k, abs, d, imm, ind, post, type Ea } from './asm68k.ts';
import { diskThatRuns, PROGRAM } from './atari-st-raster.ts';

const SCREEN = 0x60000;
const SOURCE = 0x50000; // 32 KiB
const COLOR0 = abs(0xffff8240);
const BLITTER = 0xffff8a00;
const CONTROL = abs(BLITTER + 0x3c);
const BLITS = 60;
const mfp = (register: number): Ea => abs(0xfffffa00 + register);

// The words of the blitter's registers from 20 to 3D: the source's steps and address, the three masks, the destination's
// steps and address, the words of a line, the lines, what is mixed and how, and the control and the shift.
type Blit = {
  step: [across: number, down: number]; from: number | string; masks: [number, number, number]; onward: [number, number]; to: number;
  words: number; lines: number; mix: number; control: number;
};
const put = (a: Asm68k, b: Blit): Asm68k => a.dcw(...b.step).dcl(b.from).dcw(...b.masks, ...b.onward).dcl(b.to).dcw(b.words, b.lines, b.mix, b.control);

function blits(): Blit[] {
  let x = 0x9e3779b9; // xorshift32
  const upTo = (n: number): number => {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    return x % n;
  };
  const step = (): number => (upTo(9) - 4) * 2;
  const mask = (): number => [0xffff, 0xffff, upTo(65536), 0][upTo(4)];
  return Array.from({ length: BLITS }, () => ({
    step: [step(), step()], from: SOURCE + 0x1000 + upTo(2048) * 2, masks: [mask(), mask(), mask()],
    onward: [step(), step()], to: SCREEN + 0x6000 + upTo(0xc00) * 2, words: 1 + upTo(12), lines: 1 + upTo(12),
    mix: upTo(4) << 8 | upTo(16),
    control: (upTo(16) | upTo(2) << 5 | upTo(2) << 6) << 8 | upTo(16) | upTo(4) << 6,
  }));
}

const HOLD = 0xc0; // the control that starts a blit that keeps the bus, and one that shares it
const SHARE = 0x80;
const toColour = (words: number): Blit =>
  ({ step: [2, 2], from: 'colours', masks: [0xffff, 0xffff, 0xffff], onward: [0, 0], to: 0xffff8240, words, lines: 1, mix: 0x203, control: 0 });
const inRam = (words: number, lines: number, mix = 0x203): Blit =>
  ({ step: [2, 2], from: SOURCE, masks: [0x0ff0, 0xffff, 0x0ff0], onward: [2, 2], to: 0x70000, words, lines, mix, control: 0 });

function program(): Uint8Array {
  const a = new Asm68k(PROGRAM);
  a.moveToSr(imm(0x2700));
  for (const register of [0x07, 0x09, 0x13, 0x15, 0x19, 0x1b, 0x1d]) a.clr('b', mfp(register)); // no interrupts, no timers
  a.move('b', imm(0x40), mfp(0x17)); // vectors from 100, each interrupt over as it is acknowledged
  a.move('l', imm('level4'), abs(0x70)).move('l', imm('timer_b'), abs(0x120));

  a.move('b', imm(SCREEN >> 16), abs(0xffff8201)).clr('b', abs(0xffff8203)).move('b', imm(2), abs(0xffff820d));
  a.clr('b', abs(0xffff8260)).move('b', imm(2), abs(0xffff820a));
  a.lea(abs('palette'), 0).lea(COLOR0, 1).moveq(15, 0);
  a.label('colour').move('w', post(0), post(1)).db('f', 0, 'colour');
  // SOURCE and SCREEN: 128 KiB, of which the lines that the blits of each picture are seen in are empty.
  a.move('l', imm(0x12345), d(0)).lea(abs(SOURCE), 0).move('w', imm(0x7fff), d(1));
  a.label('fill').move('l', d(0), d(2)).lsl('l', 5, 0).add('l', d(2), 0).addi('l', 0x3619, d(0));
  a.move('l', d(0), d(3)).swap(3).move('l', d(3), post(0)).db('f', 1, 'fill');
  a.lea(abs(SCREEN + 0x4b00), 0).move('w', imm(0x5ff), d(1)).label('empty').clr('l', post(0)).db('f', 1, 'empty');

  // The 60 blits.
  a.lea(abs(SOURCE), 0).lea(abs(BLITTER), 1).moveq(15, 1);
  a.label('pattern').move('w', post(0), post(1)).db('f', 1, 'pattern');
  a.lea(abs('blits'), 0).move('w', imm(BLITS - 1), d(7));
  a.label('blit').lea(abs(BLITTER + 0x20), 1).moveq(14, 1);
  a.label('register').move('w', post(0), post(1)).db('f', 1, 'register');
  a.bset(7, CONTROL);
  a.label('copies').tst('b', CONTROL).b('mi', 'copies').db('f', 7, 'blit');

  // The second level 4 from here on is at a picture's end: the first may have waited since before the program began.
  a.clr('w', abs('begun')).moveToSr(imm(0x2300));
  a.label('wait').cmpi('w', 2, abs('begun')).b('ne', 'wait');

  a.label('picture').moveToSr(imm(0x2700));
  a.clr('b', mfp(0x1b)).clr('b', mfp(0x07)).clr('b', mfp(0x0b)).moveq(0, 7).lea(abs(0xffff8265), 5).lea(abs('table'), 6);
  a.move('b', imm(1), mfp(0x21)).move('b', imm(1), mfp(0x13)).move('b', imm(1), mfp(0x07)).move('b', imm(8), mfp(0x1b));
  a.moveToSr(imm(0x2300));
  a.label('scrolled').stop(0x2300).cmpi('w', 100, d(7)).b('ne', 'scrolled');
  a.moveToSr(imm(0x2700)).clr('b', mfp(0x1b)).clr('b', mfp(0x07));
  a.lea(COLOR0, 2).lea(CONTROL, 3).move('w', imm(0x070), d(5)).move('w', imm(0x707), d(6)).moveq(0, 0);
  const shown: Blit[] = [];
  const share = (b: Blit, start: number, then: () => void = () => {}): void => {
    const name = `shown${shown.length}`;
    shown.push(b);
    a.lea(abs(name), 1).lea(abs(BLITTER + 0x20), 0).moveq(14, 1);
    a.label(`${name}set`).move('w', post(1), post(0)).db('f', 1, `${name}set`);
    a.lea(abs(BLITTER + 0x20), 0).b('sr', 'sync');
    for (let k = 0; k < shown.length % 5; k++) a.nop();
    a.move('w', imm(0xf8f), ind(2)).move('b', imm(start), ind(3));
    then();
    a.clr('w', ind(2)).label(`${name}on`).tst('b', ind(3)).b('mi', `${name}on`).move('w', d(5), ind(2)).nop().nop().nop().clr('w', ind(2));
  };
  const colours = (count: number): void => { for (let k = 0; k < count; k++) a.move('w', d(k & 1 ? 6 : 5), ind(2)).nop(); };
  share(toColour(40), HOLD);
  share(toColour(40), SHARE, () => colours(8));
  share(inRam(9, 9), HOLD, () => colours(4));
  share(inRam(200, 1), SHARE, () => colours(30));
  share(inRam(60, 2, 0x207), SHARE, () => { for (let k = 0; k < 8; k++) a.dcw(0xc0c0, 0xe1b8); colours(8); }); // MULU D0,D0 and ROL.L D0,D0
  share(inRam(100, 1), SHARE, () => { a.label('again').dcw(0x4ad3).b('mi', 'again'); colours(3); }); // TAS (A3): starts it again

  a.clr('w', abs('begun')).moveToSr(imm(0x2300));
  a.label('rest').stop(0x2300).tst('w', abs('begun')).b('eq', 'rest').b('ra', 'picture');

  // The address counter's low byte rises by 2 every 4 cycles in a line's visible part. Its first change after a time
  // without one gives the place, and a shift by it makes up for what the loop is late.
  a.label('sync').lea(abs(0xffff8209), 0).label('same').move('b', ind(0), d(0)).dcw(0xb010).b('ne', 'same'); // CMP.B (A0),D0
  a.label('still').moveq(0, 1).move('b', ind(0), d(1)).dcw(0xb200).b('eq', 'still'); // CMP.B D0,D1
  a.dcw(0x9200).moveq(48, 2).sub('w', d(1), 2).dcw(0xe56a).rts(); // SUB.B D0,D1; LSL.W D2,D2
  a.label('level4').addq('w', 1, abs('begun')).rte();
  a.label('timer_b').move('b', post(6), ind(5)).move('b', post(6), abs(0xffff820f));
  a.move('b', post(6), d(1)).b('eq', 'goes_on').move('b', d(1), abs(0xffff8209)).label('goes_on').addq('w', 1, d(7)).rte();
  a.label('begun').dcw(0);
  a.label('palette').dcw(0x000, 0xf00, 0x0f0, 0xff0, 0x00f, 0xf0f, 0x0ff, 0x555, 0x888, 0x9aa, 0x3a3, 0x77b, 0xc37, 0x737, 0x3fe, 0xfff);
  a.label('blits');
  for (const b of blits()) put(a, b);
  shown.forEach((b, k) => put(a.label(`shown${k}`), b));
  a.label('table').dcb(Array.from({ length: 100 }, (_, k) => k === 99 ? [0, 0, 0] : [k * 5 & 15, k % 7 === 5 ? 4 : k % 7 === 3 ? k & 31 : 0, k % 7 === 6 ? k * 38 & 254 : 0]).flat());
  a.label('colours');
  for (let k = 0; k < 40; k++) a.dcw([0xf00, 0x0f0, 0x00f, 0xfff, 0xaaa, 0xff0, 0x0ff][k % 7]);
  return a.bytes();
}

export const steDisk = (): Uint8Array => diskThatRuns(program());
