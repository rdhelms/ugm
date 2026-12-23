// UGM's own start-up ROM for the Amiga 500 (machines/amiga500), in place of Commodore's Kickstart: it starts the
// machine, reads the boot block of the disk in drive DF0 through the disk controller, and runs it as Kickstart does,
// in user mode with the exec library's base in A6 and a disk request in A1. It offers only what a boot block needs to
// load a program that then takes the machine over: DoIO's reads and motor command for the disk, OpenLibrary, which
// always gives one graphics library, its OpenFont, which always gives UGM's own font, Supervisor, and AllocMem, which
// gives memory that is never freed. Every other function of the two libraries returns at once. Interfaces: the Amiga ROM Kernel Reference Manual (exec.library,
// trackdisk.device, graphics.library), and the Amiga Hardware Reference Manual for the disk controller and the format
// of a track (appendix C). No part of it derives from Commodore's ROM.

import { Asm68k, abs, d, disp, imm, ind, post, pre, type Ea } from './asm68k.ts';

const ORIGIN = 0xfc0000;
const SIZE = 0x40000;
// Where it keeps its own state: the slow RAM, which leaves the chip RAM but for the track's buffer to the program.
const EXEC = 0xc01000; // the exec library's base; the vectors of its functions lie below it
const GFX = 0xc02000;
const REQUEST = 0xc03000;
const HEAP = 0xc03100; // the address of the next free memory
const TRACK_NOW = 0xc03104; // the track that `sectors` holds (cylinder * 2 + side), or -1
const CYLINDER = 0xc03106; // the cylinder where the drive's heads are
const FOUND = 0xc03108; // the sectors found, a bit each
const SECTORS = 0xc04000; // the 11 sectors of a track
const USER_STACK = 0xc0a000;
const SUPER_STACK = 0xc0c000;
const HEAP_START = 0xc10000;
const RAW = 0x1000; // the track as the disk controller gives it
const RAW_WORDS = 0x1b00; // a turn of the disk and more than one sector
const BOOT = 0x6000;

// UGM's own font: for each character from space to underscore, 3 columns of 5 rows, a bit each from the top left. The
// lower case has the forms of the upper case. In the ROM it is a picture of 192 characters side by side.
const GLYPHS =
  '000024825a005f7d3cf252a52aab2400149144940aa805d0001401c0000212a4' +
  '7b6f2c9773e772cf5bc979cf79ef72927bef7bcf0410041415110e3844547282' +
  '7be72bed6bae39236b6e79a779a4396b5bed7497126a5bad49275fed6b6d2b6a' +
  '6ba42b596bb5388e74925b6f5b525bfd5aad5a9272a73493488964962a000007';
const FONT_ROWS = 0xfcf000;
const FONT_WIDTH = 192;

const at = (register: number): Ea => abs(0xdff000 + register);
const CIAA_PRA = abs(0xbfe001);
const CIAA_DDRA = abs(0xbfe201);
const CIAB_PRB = abs(0xbfd100);
const CIAB_DDRB = abs(0xbfd300);

// With `disk`, the ROM holds that ADF's first DISK_IN_ROM bytes (whose others must be 0) and reads them in place of the
// drive's disk, so that a program starts within a few frames of the machine's power-on.
export const DISK_IN_ROM = 0x30000;
const ROM_DISK = 0xfd0000;

export function amigaBootRom(disk?: Uint8Array): Uint8Array {
  const a = new Asm68k(ORIGIN);
  // The reset exception reads the stack pointer and the program counter here, where the overlay shows the ROM at 0.
  a.dcl(SUPER_STACK, 'start');
  a.label('start')
    .move('w', imm(0x7fff), at(0x9a)).move('w', imm(0x7fff), at(0x9c)).move('w', imm(0x7fff), at(0x96)).move('w', imm(0x7fff), at(0x9e))
    .move('b', imm(3), CIAA_DDRA).move('b', imm(0), CIAA_PRA)
    .move('b', imm(0xff), CIAB_PRB).move('b', imm(0xff), CIAB_DDRB)
    .move('w', imm(0x0200), at(0x100)).move('w', imm(0x0444), at(0x180));
  // The registers that programs expect the graphics library to have set: the display window and the bit planes' slots of
  // a PAL screen of low resolution, and the priorities.
  for (const [register, value] of [[0x8e, 0x2c81], [0x90, 0x2cc1], [0x92, 0x38], [0x94, 0xd0], [0x102, 0], [0x104, 0x24], [0x108, 0], [0x10a, 0]]) a.move('w', imm(value), at(register));
  // Every exception but the interrupts returns at once; an interrupt's requests are cleared.
  a.lea(abs(8), 0).move('w', imm(253), d(0)).label('vector').move('l', imm('ignore'), post(0)).db('f', 0, 'vector');
  a.lea(abs(0x64), 0).moveq(6, 0).label('autovector').move('l', imm('interrupt'), post(0)).db('f', 0, 'autovector');
  // The libraries: every function returns at once but those that are set after.
  for (const base of [EXEC, GFX]) {
    a.lea(abs(base), 0).move('w', imm(169), d(0))
      .label(`entry${base}`).move('l', imm('nothing'), pre(0)).move('w', imm(0x4ef9), pre(0)).db('f', 0, `entry${base}`);
    a.lea(abs(base), 0).move('w', imm(255), d(0)).label(`clear${base}`).clr('l', post(0)).db('f', 0, `clear${base}`);
  }
  for (const [offset, name] of [[30, 'supervisor'], [198, 'alloc'], [408, 'open'], [456, 'doio'], [552, 'open']] as [number, string][]) a.move('l', imm(name), abs(EXEC - offset + 2));
  a.move('l', imm('font'), abs(GFX - 72 + 2));
  a.move('l', imm(EXEC), abs(4)).move('l', imm(HEAP_START), abs(HEAP)).move('w', imm(0xffff), abs(TRACK_NOW)).clr('w', abs(CYLINDER));
  a.move('l', imm('copper_end'), abs(GFX + 0x26)).move('l', imm('copper_end'), abs(GFX + 0x32));

  // The drive: selected with its motor on, then its heads moved out to cylinder 0.
  a.move('b', imm(0x7f), CIAB_PRB).move('b', imm(0x77), CIAB_PRB);
  a.label('home').btst(4, CIAA_PRA).b('eq', 'homed').moveq(0x77, 1).b('sr', 'step').b('ra', 'home');
  a.label('homed');

  // The boot block: its request, and the jump into it in user mode.
  a.lea(abs(REQUEST), 1).moveq(31, 0).label('request').clr('l', post(1)).db('f', 0, 'request');
  a.lea(abs(REQUEST), 1).move('w', imm(2), disp(0x1c, 1)).move('l', imm(1024), disp(0x24, 1)).move('l', imm(BOOT), disp(0x28, 1));
  a.lea(abs(EXEC), 6).jsr(disp(-456, 6));
  a.lea(abs(USER_STACK), 0).dcw(0x4e60); // MOVE A0,USP
  a.lea(abs(REQUEST), 1).move('w', imm(0xc020), at(0x9a)).moveToSr(imm(0)).jsr(abs(BOOT + 12));
  a.label('stay').b('ra', 'stay');

  a.label('ignore').rte();
  a.label('interrupt').move('l', d(0), pre(7)).move('w', at(0x1e), d(0)).and('w', imm(0x3fff), 0).move('w', d(0), at(0x9c)).move('w', d(0), at(0x9c))
    .move('l', post(7), d(0)).rte();
  a.label('nothing').moveq(0, 0).rts();
  a.label('open').move('l', imm(GFX), d(0)).rts();
  a.label('font').move('l', imm('text_font'), d(0)).rts();
  a.label('text_font').dcl(0, 0, 0, 0, 0).dcw(8, 0, 8, 6, 1, 0, 0x207f).dcl(FONT_ROWS).dcw(FONT_WIDTH).dcl(0, 0, 0);
  // Supervisor: runs the function at A5 in supervisor mode; the function ends with RTE. An instruction that only a
  // supervisor may execute raises the exception by which the mode changes.
  a.label('supervisor').move('l', imm('privileged'), abs(0x20)).label('change').dcw(0x007c, 0x2000).rts(); // ORI #2000,SR
  a.label('privileged').move('l', imm('ignore'), abs(0x20)).move('l', imm('returned'), disp(2, 7)).jmp(ind(5));
  a.label('returned').rts();
  a.label('alloc').move('l', abs(HEAP), pre(7)).addq('l', 7, d(0)).andi('l', 0xfffffff8, d(0)).add('l', abs(HEAP), 0).move('l', d(0), abs(HEAP)).move('l', post(7), d(0)).rts();
  a.label('copper_end').dcl(0xfffffffe);

  // A step of the heads, D1 being the byte that selects the drive, its motor and the direction; 4 ms and more.
  a.label('step').move('b', d(1), CIAB_PRB).move('l', d(1), d(0)).andi('b', 0xfe, d(0)).move('b', d(0), CIAB_PRB).move('b', d(1), CIAB_PRB)
    .move('w', imm(3000), d(0)).label('settle').db('f', 0, 'settle').rts();

  // DoIO: A1's command (2 reads whole sectors: length at 24, memory at 28, offset on the disk at 2C); other commands do nothing.
  a.label('doio').dcw(0x48e7, 0x7ffe); // MOVEM.L D1-D7/A0-A6,-(SP)
  a.cmpi('w', 2, disp(0x1c, 1)).b('ne', 'done');
  a.move('l', disp(0x24, 1), d(2)).dcw(0x2469, 0x0028).move('l', disp(0x2c, 1), d(3)); // MOVEA.L 28(A1),A2
  if (disk) a.lea(abs(ROM_DISK), 0).adda(d(3), 0).label('word').move('w', post(0), post(2)).subq('l', 2, d(2)).b('ne', 'word').b('ra', 'done');
  a.label('next').tst('l', d(2)).b('eq', 'done');
  a.move('l', d(3), d(4)).dcw(0x88fc, 5632); // DIVU #5632,D4: the track, and the offset in it
  a.cmp('w', abs(TRACK_NOW), 4).b('eq', 'have').move('w', d(4), abs(TRACK_NOW)).b('sr', 'read');
  a.label('have').move('l', d(3), d(4)).dcw(0x88fc, 5632).swap(4).andi('l', 0xffff, d(4));
  a.lea(abs(SECTORS), 0).adda(d(4), 0).move('l', ind(0), post(2)).addq('l', 4, d(3)).subq('l', 4, d(2)).b('ra', 'next');
  a.label('done').clr('b', disp(0x1f, 1)).dcw(0x4cdf, 0x7ffe).moveq(0, 0).rts(); // MOVEM.L (SP)+,D1-D7/A0-A6

  // Reads the track D4: the heads to its cylinder, its side, the raw track, and its sectors.
  a.label('read').move('w', d(4), d(5)).lsr('w', 1, 5);
  a.label('seek').cmp('w', abs(CYLINDER), 5).b('eq', 'there').b('cs', 'outward');
  a.moveq(0x75, 1).b('sr', 'step').addq('w', 1, abs(CYLINDER)).b('ra', 'seek');
  a.label('outward').moveq(0x77, 1).b('sr', 'step').subq('w', 1, abs(CYLINDER)).b('ra', 'seek');
  a.label('there').moveq(0x77, 1).btst(0, d(4)).b('eq', 'side').moveq(0x73, 1).label('side').move('b', d(1), CIAB_PRB);
  a.label('ready').btst(5, CIAA_PRA).b('ne', 'ready');
  a.label('again').move('w', imm(0x4489), at(0x7e)).move('w', imm(0x7f00), at(0x9e)).move('w', imm(0x9500), at(0x9e)).move('w', imm(0x8210), at(0x96));
  a.move('w', imm(0x4000), at(0x24)).move('l', imm(RAW), at(0x20)).move('w', imm(2), at(0x9c));
  a.move('w', imm(0x8000 | RAW_WORDS), at(0x24)).move('w', imm(0x8000 | RAW_WORDS), at(0x24));
  a.label('wait').move('w', at(0x1e), d(0)).btst(1, d(0)).b('eq', 'wait').move('w', imm(2), at(0x9c)).move('w', imm(0x4000), at(0x24)).move('w', imm(0x0010), at(0x96));
  // The sectors: after the sync words, 4 bytes that say which it is, 24 bytes, and the data, each long first its odd
  // bits, then its even bits.
  a.clr('w', abs(FOUND)).lea(abs(RAW), 0);
  a.label('scan').dcw(0xb1fc).dcl(RAW + 2 * RAW_WORDS - 1088).b('cc', 'scanned'); // CMPA.L #end,A0
  a.cmpi('w', 0x4489, post(0)).b('ne', 'scan').cmpi('w', 0x4489, ind(0)).b('eq', 'scan');
  a.move('l', ind(0), d(0)).move('l', disp(4, 0), d(1)).b('sr', 'join').lsr('w', 8, 0).move('w', d(0), d(6)).andi('l', 0xff, d(6));
  a.cmpi('w', 11, d(6)).b('cc', 'scan').move('w', abs(FOUND), d(0)).dcw(0x0dc0).move('w', d(0), abs(FOUND)); // BSET D6,D0
  a.lsl('l', 8, 6).lsl('l', 1, 6).lea(abs(SECTORS), 3).adda(d(6), 3).lea(disp(56, 0), 0).move('w', imm(127), d(7));
  a.label('data').move('l', disp(512, 0), d(1)).move('l', post(0), d(0)).b('sr', 'join').move('l', d(0), post(3)).db('f', 7, 'data');
  a.b('ra', 'scan');
  a.label('scanned').cmpi('w', 0x7ff, abs(FOUND)).b('ne', 'again').rts();
  a.label('join').andi('l', 0x55555555, d(0)).andi('l', 0x55555555, d(1)).add('l', d(0), 0).or('l', d(1), 0).rts();

  const code = a.bytes();
  const rom = new Uint8Array(SIZE).fill(0xff);
  rom.set(code);
  for (let row = 0; row < 8; row++) for (let i = 0; i < FONT_WIDTH; i++) {
    const glyph = i < 96 ? parseInt(GLYPHS.substr((i < 64 ? i : i - 32) * 4, 4), 16) : 0;
    rom[FONT_ROWS - ORIGIN + row * FONT_WIDTH + i] = row < 5 ? ((glyph >> (12 - row * 3)) & 7) << 4 : 0;
  }
  if (disk) {
    if (disk.subarray(DISK_IN_ROM).some((b) => b !== 0)) throw new Error('the disk holds more than the ROM has room for');
    rom.set(disk.subarray(0, DISK_IN_ROM), ROM_DISK - ORIGIN);
  }
  return rom;
}
