// The consoles that must run at full speed, with the programs that their speed checks run, written for this project:
// each keeps the processor busy and the picture processor drawing, as a game does.

import { nrom, picture } from './nes-programs.ts';

// The Game Boy and Game Boy Color program: a 32 KiB ROM-only cartridge that sets the background's scroll from the line
// being drawn, in a loop: at 0x100, jp 0x150; at 0x150, loop: ldh a, (LY); ldh (SCX), a; inc a; ldh (SCY), a;
// jr loop. With `color`, its header (0x143 = 0x80) chooses the Game Boy Color's colour mode.
export function gameBoyProgram(color: boolean): Uint8Array {
  const rom = new Uint8Array(0x8000);
  rom.set([0x00, 0xc3, 0x50, 0x01], 0x100);
  if (color) rom[0x143] = 0x80;
  rom.set([0xf0, 0x44, 0xe0, 0x43, 0x3c, 0xe0, 0x42, 0x18, 0xf7], 0x150);
  return rom;
}

// The Master System program: a 32 KiB cartridge that sets the VDP to mode 4 with the picture on (registers 0, 1, 2, 5,
// 6, 7 and 10 by OTIR from a table at 0x20), then sets the background's horizontal scroll from the V counter, in a loop:
// di; ld sp, 0xdff0; ld hl, 0x20; ld b, 14; ld c, 0xbf; otir; loop: in a, (0x7e); out (0xbf), a; ld a, 0x88;
// out (0xbf), a; jr loop. The sprite table is all 0, so the VDP looks at all 64 sprites on each line.
export function masterSystemProgram(): Uint8Array {
  const rom = new Uint8Array(0x8000);
  rom.set([0xf3, 0x31, 0xf0, 0xdf, 0x21, 0x20, 0x00, 0x06, 0x0e, 0x0e, 0xbf, 0xed, 0xb3, 0xdb, 0x7e, 0xd3, 0xbf, 0x3e, 0x88, 0xd3, 0xbf, 0x18, 0xf6], 0);
  rom.set([0x04, 0x80, 0x40, 0x81, 0xff, 0x82, 0xff, 0x85, 0xfb, 0x86, 0x00, 0x87, 0xff, 0x8a], 0x20);
  return rom;
}

// The ColecoVision program, of this project's own, in place of the console's BIOS (which the person supplies, so a
// speed check cannot use it): it sets the VDP to graphics II with the picture on and 16 x 16 sprites (registers 0..7
// by OTIR from a table at 0x20), then writes an incrementing byte into VRAM from 0x0000 in a loop, so that the
// pattern, colour and sprite tables keep changing: di; ld sp, 0x6400; ld hl, 0x20; ld b, 16; ld c, 0xa1; otir;
// xor a; out (0xa1), a; ld a, 0x40; out (0xa1), a; loop: inc a; out (0xa0), a; jr loop.
export function colecoVisionProgram(): Uint8Array {
  const rom = new Uint8Array(0x2000);
  rom.set([0xf3, 0x31, 0x00, 0x64, 0x21, 0x20, 0x00, 0x06, 0x10, 0x0e, 0xa1, 0xed, 0xb3, 0xaf, 0xd3, 0xa1, 0x3e, 0x40, 0xd3, 0xa1, 0x3c, 0xd3, 0xa0, 0x18, 0xfb], 0);
  rom.set([0x02, 0x80, 0xc2, 0x81, 0x0e, 0x82, 0xff, 0x83, 0x03, 0x84, 0x36, 0x85, 0x07, 0x86, 0x14, 0x87], 0x20);
  return rom;
}

// The MSX program, of this project's own, in place of the firmware (so that the speed check needs no file from
// elsewhere): the ColecoVision's program, in a main ROM of 32 KiB, with the VDP's ports at 0x98 and 0x99 (its stack
// pointer names no RAM; the program uses no stack).
export function msxProgram(): Uint8Array {
  const rom = new Uint8Array(0x8000);
  rom.set(colecoVisionProgram());
  for (const at of [0x0a, 0x0f, 0x13]) rom[at] = 0x99;
  rom[0x16] = 0x98;
  return rom;
}

// A console: the root and directory of its description, the ticks of one of its frames, the program its speed checks
// load, and the media storage they load it into (`storage`, its cartridge when absent).
export type Console = { root: string; dir: string; frame: number; program: () => Uint8Array; storage?: string };

export const CONSOLES: Console[] = [
  { root: 'nes', dir: 'nes', frame: 341 * 262, program: () => nrom(picture(11, 5)) },
  { root: 'dmg', dir: 'dmg', frame: 70224, program: () => gameBoyProgram(false) },
  { root: 'cgb', dir: 'cgb', frame: 70224, program: () => gameBoyProgram(true) },
  { root: 'master_system', dir: 'master-system', frame: 59736, program: masterSystemProgram },
  { root: 'colecovision', dir: 'colecovision', frame: 59736, program: colecoVisionProgram, storage: 'bios' },
  { root: 'msx', dir: 'msx', frame: 59736, program: msxProgram, storage: 'firmware' },
];

// The least speed, as a fraction of real time, that a speed check accepts on the machine that runs it, measured in
// processor time. Each console must run at full speed (1) on a phone-class processor; the checks catch a fall in
// speed, and report the speed they measured. The machines that run them differ: CI's runners measured the NES at 44%
// of real time in the browser where a 2.3 GHz Xeon measured 108%, so a check accepts a quarter of real time.
export const LEAST_SPEED = 0.25;
