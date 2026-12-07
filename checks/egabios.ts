// UGM's EGA BIOS and VGA BIOS: option ROMs of this project's own (MIT or Apache-2.0, as all of UGM's code) for the
// Enhanced Graphics Adapter (machines/ega) at 200 lines and for the Video Graphics Array (machines/vga), which a
// person may use in place of IBM's. The VGA BIOS is the EGA BIOS with what the VGA adds (below, "VGA:").
//
// At start-up (the system BIOS calls C000:0003) it moves the system BIOS's INT 10h to INT 42h, as EGA BIOSes do,
// puts its own INT 10h in its place, and sets mode 3. Its INT 10h:
//   AH = 00h  modes 0Dh (320 x 200, 16 colours), 0Eh (640 x 200, 16 colours) and 10h (640 x 350, 16 of 64 colours,
//             for the Enhanced Color Display; 43 rows of 8 x 8 characters) it sets itself: the registers, the planes
//             cleared, and the BIOS data area. For the text modes 00h-03h it lets the system BIOS set the mode
//             (the data area, the cursor and the screen's text), then sets the EGA's registers and loads the
//             system BIOS's 8 x 8 font (F000:FA6E, characters 0 to 127) into plane 2. CGA's graphics modes 4 and 5
//             (320 x 200, 4 colours) and 6 (640 x 200, 2 colours) it sets as it sets the text modes, then clears their
//             memory at B8000h. Other modes go to INT 42h.
//   AH = 10h  AL = 00h sets palette register BL to BH; 01h the border (register 11h) to BH; 02h the 16 registers
//             and the border from ES:DX; 03h blinking (BL = 1) or intensity (BL = 0).
//   AH = 12h  BL = 10h returns the EGA's information: BH = 0 (colour), BL = 3 (256 KiB), CH = 0, CL = the switches.
//   other     INT 42h, the system BIOS.
// The mode tables are the register values of IBM's EGA for those modes, with the Color Display's timing at 200 lines
// and the Enhanced Color Display's at 350.
//
//   AH = 06h  in modes 0Dh, 0Eh and 10h: scrolls the window CH,CL-DH,DL up AL rows (0: clears it), filling with colour BH;
//             in other modes INT 42h.
//   AH = 09h, 0Ah  in modes 0Dh, 0Eh and 10h: AL drawn CX times at page 0's cursor in colour BL (bit 7: XOR), from the
//             system BIOS's 8 x 8 font; in other modes INT 42h.
//
// VGA: its mode tables are the register values of IBM's VGA for those modes, except that the text modes are its
// 200-line form (8 x 8 characters, each line shown twice), which the system BIOS's font fills; each mode set holds the
// sequencer in reset while it programs the registers, and clears the CRT controller's write protection first. It adds
// the modes 12h (640 x 480, 16 colours; 60 rows of 8 x 8 characters) and 13h (320 x 200, 256 colours), sets mode 10h
// at the VGA's 70 frames a second, and loads the DAC: for mode 13h, entries 0 to 15 with the 16 colours of the Color
// Display, 16 to 31 with a ramp of greys from black to white, and the rest black; for the others, entries 0 to 63 with
// the EGA's 64 colours (bits 0, 1, 2 blue, green and red at two thirds, bits 3, 4, 5 at one third), which the palette
// registers 00h-05h, 14h, 07h, 38h-3Fh make the Color Display's 16. Modes 0Dh, 0Eh, 10h, 12h and 13h clear all four
// planes; text modes clear the text to grey spaces.
//   AH = 0Ch, 0Dh  in mode 13h: writes pixel CX, DX in colour AL, or reads it into AL; in other modes INT 42h.
//   AH = 10h  AL = 10h sets DAC entry BX to DH, CH, CL (red, green, blue); 12h CX entries from BX, from ES:DX;
//             15h reads entry BX into DH, CH, CL; 17h CX entries from BX into ES:DX.
//   AH = 1Ah  AL = 00h returns AL = 1Ah, BL = 08h (VGA, analog colour display), BH = 00h; AL = 01h AL = 1Ah.
//   AH = 06h, 09h, 0Ah  in mode 12h as well.
// Not yet: writing and reading pixels (AH = 0Ch, 0Dh) and teletype (AH = 0Eh) in the planar modes, the 350-line text
// modes and mode 0Fh, the character generator functions (AH = 11h), the other subfunctions of AH = 10h and 12h, and
// the VGA's other modes (7, 0Fh and 11h).

import { Asm, byte, mem, word } from './asm86.ts';

const SWITCHES = 0x09;

// Per mode: the sequencer's registers 1 to 4, the miscellaneous output, the CRT controller's 25 registers, the
// attribute controller's 20, and the graphics controller's 9: 59 bytes.
const PALETTE = [0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x10, 0x11, 0x12, 0x13, 0x14, 0x15, 0x16, 0x17];
export const TABLES: Record<string, number[]> = {
  text40: [
    0x0B, 0x03, 0x00, 0x03, 0x23,
    0x37, 0x27, 0x2D, 0x37, 0x31, 0x15, 0x04, 0x11, 0x00, 0x07, 0x06, 0x07, 0x00, 0x00, 0x00, 0x00, 0xE1, 0x24, 0xC7, 0x14,
    0x08, 0xE0, 0xF0, 0xA3, 0xFF,
    ...PALETTE, 0x08, 0x00, 0x0F, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x10, 0x0E, 0x00, 0xFF,
  ],
  text80: [
    0x01, 0x03, 0x00, 0x03, 0x23,
    0x70, 0x4F, 0x5C, 0x2F, 0x5F, 0x07, 0x04, 0x11, 0x00, 0x07, 0x06, 0x07, 0x00, 0x00, 0x00, 0x00, 0xE1, 0x24, 0xC7, 0x28,
    0x08, 0xE0, 0xF0, 0xA3, 0xFF,
    ...PALETTE, 0x08, 0x00, 0x0F, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x10, 0x0E, 0x00, 0xFF,
  ],
  mode0d: [
    0x0B, 0x0F, 0x00, 0x06, 0x23,
    0x37, 0x27, 0x2D, 0x37, 0x30, 0x14, 0x04, 0x11, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xE1, 0x24, 0xC7, 0x14,
    0x00, 0xE0, 0xF0, 0xE3, 0xFF,
    ...PALETTE, 0x01, 0x00, 0x0F, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x05, 0x0F, 0xFF,
  ],
  mode0e: [
    0x01, 0x0F, 0x00, 0x06, 0x23,
    0x70, 0x4F, 0x59, 0x2D, 0x5E, 0x06, 0x04, 0x11, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xE0, 0x23, 0xC7, 0x28,
    0x00, 0xDF, 0xEF, 0xE3, 0xFF,
    ...PALETTE, 0x01, 0x00, 0x0F, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x05, 0x0F, 0xFF,
  ],
  mode10: [
    0x01, 0x0F, 0x00, 0x06, 0xA7,
    0x5B, 0x4F, 0x53, 0x37, 0x52, 0x00, 0x6C, 0x1F, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x5E, 0x2B, 0x5D, 0x28,
    0x0F, 0x5F, 0x0A, 0xE3, 0xFF,
    0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x14, 0x07, 0x38, 0x39, 0x3A, 0x3B, 0x3C, 0x3D, 0x3E, 0x3F, 0x01, 0x00, 0x0F, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x05, 0x0F, 0xFF,
  ],
  mode04: [
    0x0B, 0x03, 0x00, 0x02, 0x23,
    0x37, 0x27, 0x2D, 0x37, 0x30, 0x14, 0x04, 0x11, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xE1, 0x24, 0xC7, 0x14,
    0x00, 0xE0, 0xF0, 0xA2, 0xFF,
    0x00, 0x13, 0x15, 0x17, 0x02, 0x04, 0x06, 0x07, 0x10, 0x11, 0x12, 0x13, 0x14, 0x15, 0x16, 0x17, 0x01, 0x00, 0x03, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x30, 0x0F, 0x00, 0xFF,
  ],
  mode06: [
    0x01, 0x01, 0x00, 0x06, 0x23,
    0x70, 0x4F, 0x59, 0x2D, 0x5E, 0x06, 0x04, 0x11, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xE0, 0x23, 0xC7, 0x28,
    0x00, 0xDF, 0xEF, 0xC2, 0xFF,
    0x00, ...Array.from({ length: 15 }, () => 0x17), 0x01, 0x00, 0x01, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x0D, 0x00, 0xFF,
  ],
};

// VGA: per mode, the sequencer's registers 1 to 4, the miscellaneous output, the CRT controller's 25 registers, the
// attribute controller's 21, and the graphics controller's 9: 60 bytes.
const VGA_PALETTE = [0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x14, 0x07, 0x38, 0x39, 0x3A, 0x3B, 0x3C, 0x3D, 0x3E, 0x3F];
export const VGA_TABLES: Record<string, number[]> = {
  text40: [
    0x09, 0x03, 0x00, 0x02, 0x63,
    0x2D, 0x27, 0x28, 0x90, 0x2B, 0xA0, 0xBF, 0x1F, 0x00, 0xC7, 0x06, 0x07, 0x00, 0x00, 0x00, 0x00, 0x9C, 0x8E, 0x8F, 0x14,
    0x1F, 0x96, 0xB9, 0xA3, 0xFF,
    ...VGA_PALETTE, 0x08, 0x00, 0x0F, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x10, 0x0E, 0x00, 0xFF,
  ],
  text80: [
    0x01, 0x03, 0x00, 0x02, 0x63,
    0x5F, 0x4F, 0x50, 0x82, 0x55, 0x81, 0xBF, 0x1F, 0x00, 0xC7, 0x06, 0x07, 0x00, 0x00, 0x00, 0x00, 0x9C, 0x8E, 0x8F, 0x28,
    0x1F, 0x96, 0xB9, 0xA3, 0xFF,
    ...VGA_PALETTE, 0x08, 0x00, 0x0F, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x10, 0x0E, 0x00, 0xFF,
  ],
  mode0d: [
    0x09, 0x0F, 0x00, 0x06, 0x63,
    0x2D, 0x27, 0x28, 0x90, 0x2B, 0x80, 0xBF, 0x1F, 0x00, 0xC0, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x9C, 0x8E, 0x8F, 0x14,
    0x00, 0x96, 0xB9, 0xE3, 0xFF,
    ...VGA_PALETTE, 0x01, 0x00, 0x0F, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x05, 0x0F, 0xFF,
  ],
  mode0e: [
    0x01, 0x0F, 0x00, 0x06, 0x63,
    0x5F, 0x4F, 0x50, 0x82, 0x54, 0x80, 0xBF, 0x1F, 0x00, 0xC0, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x9C, 0x8E, 0x8F, 0x28,
    0x00, 0x96, 0xB9, 0xE3, 0xFF,
    ...VGA_PALETTE, 0x01, 0x00, 0x0F, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x05, 0x0F, 0xFF,
  ],
  mode10: [
    0x01, 0x0F, 0x00, 0x06, 0xA3,
    0x5F, 0x4F, 0x50, 0x82, 0x54, 0x80, 0xBF, 0x1F, 0x00, 0x40, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x83, 0x85, 0x5D, 0x28,
    0x0F, 0x63, 0xBA, 0xE3, 0xFF,
    ...VGA_PALETTE, 0x01, 0x00, 0x0F, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x05, 0x0F, 0xFF,
  ],
  mode12: [
    0x01, 0x0F, 0x00, 0x06, 0xE3,
    0x5F, 0x4F, 0x50, 0x82, 0x54, 0x80, 0x0B, 0x3E, 0x00, 0x40, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xEA, 0x8C, 0xDF, 0x28,
    0x00, 0xE7, 0x04, 0xE3, 0xFF,
    ...VGA_PALETTE, 0x01, 0x00, 0x0F, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x05, 0x0F, 0xFF,
  ],
  mode13: [
    0x01, 0x0F, 0x00, 0x0E, 0x63,
    0x5F, 0x4F, 0x50, 0x82, 0x54, 0x80, 0xBF, 0x1F, 0x00, 0x41, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x9C, 0x8E, 0x8F, 0x28,
    0x40, 0x96, 0xB9, 0xA3, 0xFF,
    ...Array.from({ length: 16 }, (_, i) => i), 0x41, 0x00, 0x0F, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x40, 0x05, 0x0F, 0xFF,
  ],
  mode04: [
    0x09, 0x03, 0x00, 0x02, 0x63,
    0x2D, 0x27, 0x28, 0x90, 0x2B, 0x80, 0xBF, 0x1F, 0x00, 0xC1, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x9C, 0x8E, 0x8F, 0x14,
    0x00, 0x96, 0xB9, 0xA2, 0xFF,
    0x00, 0x13, 0x15, 0x17, 0x02, 0x04, 0x06, 0x07, 0x10, 0x11, 0x12, 0x13, 0x14, 0x15, 0x16, 0x17, 0x01, 0x00, 0x03, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x30, 0x0F, 0x00, 0xFF,
  ],
  mode06: [
    0x01, 0x01, 0x00, 0x06, 0x63,
    0x5F, 0x4F, 0x50, 0x82, 0x54, 0x80, 0xBF, 0x1F, 0x00, 0xC1, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x9C, 0x8E, 0x8F, 0x28,
    0x00, 0x96, 0xB9, 0xC2, 0xFF,
    0x00, ...Array.from({ length: 15 }, () => 0x17), 0x01, 0x00, 0x01, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x0D, 0x00, 0xFF,
  ],
};

// The DAC's entries: the EGA's 64 colours, and mode 13h's 256 (6 bits each of red, green, blue).
const third = (bit: number, big: number, small: number) => ((bit >> big) & 1) * 0x2A + ((bit >> small) & 1) * 0x15;
const DAC64 = Array.from({ length: 64 }, (_, i) => [third(i, 2, 5), third(i, 1, 4), third(i, 0, 3)]).flat();
const CGA16 = Array.from({ length: 16 }, (_, i) => {
  const hi = (i >> 3) * 0x15;
  return [((i >> 2) & 1) * 0x2A + hi, i === 6 ? 0x15 : ((i >> 1) & 1) * 0x2A + hi, (i & 1) * 0x2A + hi];
}).flat();
const DAC256 = [...CGA16, ...Array.from({ length: 16 }, (_, i) => { const v = Math.round((i * 63) / 15); return [v, v, v]; }).flat(), ...new Array(224 * 3).fill(0)];

export function egaBios(): Uint8Array {
  return videoBios(false);
}

export function vgaBios(): Uint8Array {
  return videoBios(true);
}

function videoBios(vga: boolean): Uint8Array {
  const a = new Asm();
  // The option ROM's header: its signature, its length in 512-byte blocks, and its entry.
  a.db(0x55, 0xAA, vga ? 0x40 : 0x20);
  a.jmp('init');

  // ----- start-up -----
  a.label('init');
  a.push('ds').push('ax');
  a.xor('ax', 'ax').mov('ds', 'ax');
  a.cli();
  a.mov('ax', mem('', 0x40)).mov(mem('', 0x108), 'ax');
  a.mov('ax', mem('', 0x42)).mov(mem('', 0x10A), 'ax');
  a.db(0xB8).dwLabel('int10'); // MOV AX, offset int10
  a.mov(mem('', 0x40), 'ax');
  a.mov(mem('', 0x42), 'cs');
  a.sti();
  a.mov(byte(mem('', 0x487)), 0x60); // EGA information: 256 KiB, this adapter active
  a.mov(byte(mem('', 0x488)), SWITCHES);
  a.mov('ax', 0x0003).int(0x10);
  a.pop('ax').pop('ds');
  a.retf();

  // ----- INT 10h -----
  a.label('int10');
  a.cmp('ah', 0x00).j('jne', 'not00').jmp('setmode');
  a.label('not00');
  a.cmp('ah', 0x10).j('jne', 'not10').jmp('palette');
  a.label('not10');
  a.cmp('ah', 0x06).j('jne', 'not06').jmp('gscroll');
  a.label('not06');
  a.cmp('ah', 0x09).j('jne', 'not09').jmp('gchar');
  a.label('not09');
  a.cmp('ah', 0x0A).j('jne', 'not0a').jmp('gchar');
  a.label('not0a');
  if (vga) {
    a.cmp('ah', 0x1A).j('jne', 'not1a').jmp('dcc');
    a.label('not1a');
    a.cmp('ah', 0x0C).j('jne', 'not0c').jmp('pixel');
    a.label('not0c');
    a.cmp('ah', 0x0D).j('jne', 'not0d').jmp('pixel');
    a.label('not0d');
  }
  a.cmp('ah', 0x12).j('je', 'info');
  a.label('chain');
  a.int(0x42);
  a.iret();

  a.label('info');
  a.cmp('bl', 0x10).j('jne', 'chain');
  a.mov('bh', 0).mov('bl', 3).mov('cx', SWITCHES);
  a.iret();

  if (vga) {
    // AH = 1Ah: the display combination.
    a.label('dcc');
    a.cmp('al', 0x01).j('ja', 'chain').j('je', 'dcc1');
    a.mov('bx', 0x0008);
    a.label('dcc1');
    a.mov('al', 0x1A);
    a.iret();

    // AH = 0Ch, 0Dh: a pixel of mode 13h.
    a.label('pixel');
    a.push('ds').push('ax').xor('ax', 'ax').mov('ds', 'ax').mov('al', mem('', 0x449));
    a.cmp('al', 0x13).j('je', 'px_ok');
    a.pop('ax').pop('ds').jmp('chain');
    a.label('px_ok');
    a.pop('ax').pop('ds');
    a.push('es').push('di').push('dx').push('ax');
    a.mov('ax', 320).mul('dx').add('ax', 'cx').mov('di', 'ax');
    a.mov('ax', 0xA000).mov('es', 'ax');
    a.pop('ax');
    a.cmp('ah', 0x0C).j('jne', 'px_read');
    a.mov(mem('di', 0, 'es'), 'al').jmp('px_done');
    a.label('px_read');
    a.mov('al', mem('di', 0, 'es'));
    a.label('px_done');
    a.pop('dx').pop('di').pop('es');
    a.iret();

    // AH = 10h, AL = 10h-17h: the DAC.
    a.label('dac');
    a.push('ax').push('bx').push('cx').push('dx').push('di');
    a.cmp('al', 0x10).j('jne', 'dac12');
    a.push('dx').mov('dx', 0x3C8).mov('al', 'bl').out('dx', 'al').inc('dx').pop('ax');
    a.mov('al', 'ah').out('dx', 'al').mov('al', 'ch').out('dx', 'al').mov('al', 'cl').out('dx', 'al');
    a.jmp('dacdone');
    a.label('dac12');
    a.cmp('al', 0x12).j('jne', 'dac15');
    a.mov('di', 'dx').mov('dx', 0x3C8).mov('al', 'bl').out('dx', 'al').inc('dx');
    a.j('jcxz', 'dacdone');
    a.label('d12loop');
    a.mov('al', mem('di', 0, 'es')).out('dx', 'al').mov('al', mem('di', 1, 'es')).out('dx', 'al').mov('al', mem('di', 2, 'es')).out('dx', 'al');
    a.add('di', 3).j('loop', 'd12loop');
    a.jmp('dacdone');
    a.label('dac15');
    a.cmp('al', 0x15).j('jne', 'dac17');
    a.mov('dx', 0x3C7).mov('al', 'bl').out('dx', 'al').mov('dx', 0x3C9);
    a.in('al', 'dx').mov('bh', 'al').in('al', 'dx').mov('ch', 'al').in('al', 'dx').mov('cl', 'al');
    a.mov('di', 'sp');
    a.mov(mem('di', 4, 'ss'), 'cx'); // the CX that is popped
    a.mov(byte(mem('di', 3, 'ss')), 'bh'); // the DH that is popped
    a.jmp('dacdone');
    a.label('dac17');
    a.cmp('al', 0x17).j('jne', 'dacdone');
    a.mov('di', 'dx').mov('dx', 0x3C7).mov('al', 'bl').out('dx', 'al').mov('dx', 0x3C9);
    a.j('jcxz', 'dacdone');
    a.label('d17loop');
    a.in('al', 'dx').mov(mem('di', 0, 'es'), 'al').in('al', 'dx').mov(mem('di', 1, 'es'), 'al').in('al', 'dx').mov(mem('di', 2, 'es'), 'al');
    a.add('di', 3).j('loop', 'd17loop');
    a.label('dacdone');
    a.pop('di').pop('dx').pop('cx').pop('bx').pop('ax');
    a.iret();
  }

  // AH = 10h: the attribute controller's registers. DX = 3DAh resets its index/data order.
  a.label('palette');
  if (vga) a.cmp('al', 0x10).j('jb', 'pal_attr').jmp('dac');
  if (vga) a.label('pal_attr');
  a.push('ax').push('bx').push('cx').push('dx').push('si');
  a.mov('si', 'dx');
  a.mov('ah', 'al');
  a.mov('dx', 0x3DA).in('al', 'dx').mov('dx', 0x3C0);
  a.cmp('ah', 0x00).j('jne', 'pal1');
  a.mov('al', 'bl').out('dx', 'al').mov('al', 'bh').out('dx', 'al').jmp('paldone');
  a.label('pal1');
  a.cmp('ah', 0x01).j('jne', 'pal2');
  a.mov('al', 0x11).out('dx', 'al').mov('al', 'bh').out('dx', 'al').jmp('paldone');
  a.label('pal2');
  a.cmp('ah', 0x02).j('jne', 'pal3');
  // ES:SI: 16 palette registers, then the border.
  a.mov('cl', 0);
  a.label('p2loop');
  a.mov('al', 'cl').cmp('al', 16).j('jne', 'p2index').mov('al', 0x11);
  a.label('p2index');
  a.out('dx', 'al').mov('al', mem('si', 0, 'es')).inc('si').out('dx', 'al');
  a.inc('cl').cmp('cl', 17).j('jne', 'p2loop');
  a.jmp('paldone');
  a.label('pal3');
  a.cmp('ah', 0x03).j('jne', 'paldone');
  a.mov('al', 0x10).out('dx', 'al').mov('al', 'bl').and('al', 1).shl('al').shl('al').shl('al').out('dx', 'al');
  a.label('paldone');
  a.mov('al', 0x20).out('dx', 'al');
  a.pop('si').pop('dx').pop('cx').pop('bx').pop('ax');
  a.iret();

  // ----- AH = 09h, 0Ah: characters in modes 0Dh and 0Eh -----
  // AL the character, BL its colour (bit 7: XOR it onto the screen), CX how many, from the cursor of page 0. Each row
  // of the glyph is written in write mode 2 with the glyph as the bit mask, then (without XOR) colour 0 with the
  // rest. The font: the system BIOS's at F000:FA6E for characters 0..127, INT 1Fh's table for 128..255.
  a.label('gchar');
  a.push('ds').push('ax').xor('ax', 'ax').mov('ds', 'ax').mov('al', mem('', 0x449));
  a.cmp('al', 0x0D).j('je', 'gc_ok').cmp('al', 0x0E).j('je', 'gc_ok').cmp('al', 0x10).j('je', 'gc_ok');
  if (vga) a.cmp('al', 0x12).j('je', 'gc_ok');
  a.pop('ax').pop('ds').jmp('chain');
  a.label('gc_ok');
  a.pop('ax').pop('ds');
  a.push('bp').push('es').push('ds').push('di').push('si').push('dx').push('cx').push('bx').push('ax');
  a.xor('si', 'si').mov('ds', 'si');
  a.mov('bp', mem('', 0x44A)); // columns: bytes a line
  a.mov('dx', mem('', 0x450)); // DL the column, DH the row
  a.mov('al', 'dh').mov('ah', 0).shl('ax').shl('ax').shl('ax');
  a.push('dx').mul('bp').pop('dx');
  a.mov('di', 'ax').mov('al', 'dl').mov('ah', 0).add('di', 'ax');
  a.pop('ax').push('ax');
  a.mov('ah', 0).mov('si', 'ax').shl('si').shl('si').shl('si');
  a.cmp('al', 0x80).j('jae', 'gc_high');
  a.mov('ax', 0xF000).mov('ds', 'ax').add('si', 0xFA6E).jmp('gc_font');
  a.label('gc_high');
  a.add('si', mem('', 0x7C)).sub('si', 0x400).mov('ax', mem('', 0x7E)).mov('ds', 'ax');
  a.label('gc_font');
  a.mov('ax', 0xA000).mov('es', 'ax');
  a.mov('dx', 0x3CE).mov('ax', 0x0205).out('dx', 'ax');
  a.test('bl', 0x80).j('jz', 'gc_char');
  a.mov('ax', 0x1803).out('dx', 'ax');
  a.label('gc_char');
  a.push('si').push('di').mov('bh', 8);
  a.label('gc_row');
  a.mov('ah', mem('si')).mov('al', 8).out('dx', 'ax');
  a.mov('al', mem('di', 0, 'es')).mov(mem('di', 0, 'es'), 'bl');
  a.test('bl', 0x80).j('jnz', 'gc_next');
  a.mov('ah', mem('si')).xor('ah', 0xFF).mov('al', 8).out('dx', 'ax');
  a.mov('al', mem('di', 0, 'es')).mov(byte(mem('di', 0, 'es')), 0);
  a.label('gc_next');
  a.inc('si').add('di', 'bp').dec('bh').j('jnz', 'gc_row');
  a.pop('di').pop('si').inc('di');
  a.j('loop', 'gc_char');
  a.mov('ax', 0x0005).out('dx', 'ax').mov('ax', 0xFF08).out('dx', 'ax').mov('ax', 0x0003).out('dx', 'ax');
  a.pop('ax').pop('bx').pop('cx').pop('dx').pop('si').pop('di').pop('ds').pop('es').pop('bp');
  a.iret();

  // ----- AH = 06h: scroll a window up in modes 0Dh and 0Eh -----
  // AL rows (0: clear it), BH the colour of the rows it leaves, CH, CL its top left row and column, DH, DL its bottom
  // right. Rows move in write mode 1 (through the latches); the rows it leaves are filled in write mode 2.
  a.label('gscroll');
  a.push('ds').push('ax').xor('ax', 'ax').mov('ds', 'ax').mov('al', mem('', 0x449));
  a.cmp('al', 0x0D).j('je', 'gs_ok').cmp('al', 0x0E).j('je', 'gs_ok').cmp('al', 0x10).j('je', 'gs_ok');
  if (vga) a.cmp('al', 0x12).j('je', 'gs_ok');
  a.pop('ax').pop('ds').jmp('chain');
  a.label('gs_ok');
  a.pop('ax').pop('ds');
  a.push('bp').push('es').push('ds').push('di').push('si').push('dx').push('cx').push('bx').push('ax');
  a.xor('ax', 'ax').mov('ds', 'ax').mov('bp', mem('', 0x44A));
  a.mov('ax', 0xA000).mov('es', 'ax').mov('ds', 'ax');
  a.pop('ax').push('ax');
  a.mov('bl', 'dl').sub('bl', 'cl').inc('bl'); // BL: the width in bytes
  a.sub('dh', 'ch').inc('dh'); // DH: the height in rows
  a.cmp('al', 0).j('je', 'gs_all').cmp('al', 'dh').j('jb', 'gs_some');
  a.label('gs_all');
  a.mov('al', 'dh');
  a.label('gs_some');
  a.push('ax');
  // DI: the window's top left; SI: the row AL rows below it.
  a.push('ax').push('dx');
  a.mov('al', 'ch').mov('ah', 0).shl('ax').shl('ax').shl('ax').mul('bp');
  a.mov('di', 'ax').mov('al', 'cl').mov('ah', 0).add('di', 'ax');
  a.pop('dx').pop('ax');
  a.mov('ah', 0).shl('ax').shl('ax').shl('ax').push('dx').mul('bp').pop('dx');
  a.mov('si', 'di').add('si', 'ax');
  a.pop('ax').push('ax');
  a.mov('ch', 0).mov('cl', 'dh').sub('cl', 'al').shl('cx').shl('cx').shl('cx'); // lines to move
  a.push('dx').mov('dx', 0x3CE).mov('ax', 0x0105).out('dx', 'ax').pop('dx');
  a.j('jcxz', 'gs_clear');
  a.label('gs_copy');
  a.push('cx').push('si').push('di').mov('cl', 'bl').mov('ch', 0).cld().rep().movsb().pop('di').pop('si').pop('cx');
  a.add('si', 'bp').add('di', 'bp').j('loop', 'gs_copy');
  a.label('gs_clear');
  a.pop('ax');
  a.mov('ah', 0).shl('ax').shl('ax').shl('ax').mov('cx', 'ax'); // lines to fill
  a.mov('dx', 0x3CE).mov('ax', 0x0205).out('dx', 'ax').mov('ax', 0xFF08).out('dx', 'ax');
  a.j('jcxz', 'gs_done');
  a.label('gs_fill');
  a.push('cx').push('di').mov('cl', 'bl').mov('ch', 0).mov('al', 'bh').rep().stosb().pop('di').pop('cx');
  a.add('di', 'bp').j('loop', 'gs_fill');
  a.label('gs_done');
  a.mov('ax', 0x0005).out('dx', 'ax');
  a.pop('ax').pop('bx').pop('cx').pop('dx').pop('si').pop('di').pop('ds').pop('es').pop('bp');
  a.iret();

  // ----- AH = 00h: set a mode -----
  a.label('setmode');
  a.push('ax').push('bx').push('cx').push('dx').push('si').push('di').push('ds').push('es');
  a.mov('bl', 'al').and('bl', 0x7F);
  a.cmp('bl', 0x0D).j('je', 'm0d');
  a.cmp('bl', 0x0E).j('jne', 'not_0e').jmp('m0e').label('not_0e');
  a.cmp('bl', 0x10).j('je', 'm10');
  if (vga) a.cmp('bl', 0x12).j('je', 'm12').cmp('bl', 0x13).j('je', 'm13');
  a.cmp('bl', 0x03).j('jbe', 'mtext');
  a.cmp('bl', 0x06).j('ja', 'not_cga').jmp('mcga').label('not_cga');
  // Not a mode of this ROM's: the system BIOS's.
  a.pop('es').pop('ds').pop('di').pop('si').pop('dx').pop('cx').pop('bx').pop('ax');
  a.jmp('chain');

  a.label('mtext');
  a.int(0x42); // the system BIOS sets its text mode: the data area, the cursor, the screen's characters
  a.db(0xBE).dwLabel('t_text80'); // MOV SI, offset table
  a.cmp('bl', 0x01).j('ja', 'mtext2');
  a.db(0xBE).dwLabel('t_text40');
  a.label('mtext2');
  a.call('program');
  a.call('loadfont');
  if (vga) {
    a.call('dac64');
    // The text: grey spaces.
    a.mov('ax', 0xB800).mov('es', 'ax').xor('di', 'di').mov('ax', 0x0720).mov('cx', 0x4000).cld().rep().stosw();
  }
  a.jmp('mdone');

  a.label('m0d');
  a.db(0xBE).dwLabel('t_mode0d');
  a.mov('cx', 40).mov('dx', 0x2000);
  a.jmp('mgraph');
  if (vga) {
    a.label('m12');
    a.db(0xBE).dwLabel('t_mode12');
    a.mov('cx', 80).mov('dx', 0x9600);
    a.jmp('mgraph');
    a.label('m13');
    a.db(0xBE).dwLabel('t_mode13');
    a.mov('cx', 40).mov('dx', 0xFA00);
    a.jmp('mgraph');
  }
  a.label('m10');
  a.db(0xBE).dwLabel('t_mode10');
  a.mov('cx', 80).mov('dx', 0x8000);
  a.jmp('mgraph');
  a.label('m0e');
  a.db(0xBE).dwLabel('t_mode0e');
  a.mov('cx', 80).mov('dx', 0x4000);
  a.label('mgraph');
  a.push('cx').push('dx');
  if (vga) {
    // Clear the four planes, then the mode's registers and the DAC.
    a.mov('dx', 0x3C4).mov('ax', 0x0F02).out('dx', 'ax').mov('ax', 0x0604).out('dx', 'ax');
    a.mov('dx', 0x3CE).mov('ax', 0x0001).out('dx', 'ax').mov('ax', 0x0003).out('dx', 'ax').mov('ax', 0x0005).out('dx', 'ax');
    a.mov('ax', 0x0506).out('dx', 'ax').mov('ax', 0xFF08).out('dx', 'ax');
    a.mov('ax', 0xA000).mov('es', 'ax').xor('di', 'di').xor('ax', 'ax').mov('cx', 0x8000).cld().rep().stosw();
    a.call('program');
    a.cmp('bl', 0x13).j('jne', 'mg_dac64');
    a.call('dac256').jmp('mg_bda');
    a.label('mg_dac64');
    a.call('dac64');
    a.label('mg_bda');
  } else {
    a.call('program');
    // Clear the planes: every plane enabled, write mode 0, the bit mask FFh.
    a.mov('ax', 0xA000).mov('es', 'ax').xor('di', 'di').xor('ax', 'ax').mov('cx', 0x8000).cld().rep().stosw();
  }
  // The BIOS data area.
  a.xor('ax', 'ax').mov('ds', 'ax');
  a.pop('dx').pop('cx');
  a.mov(mem('', 0x449), 'bl');
  a.mov(mem('', 0x44A), 'cx');
  a.mov(mem('', 0x44C), 'dx');
  a.mov(word(mem('', 0x44E)), 0);
  a.mov('di', 0x450).push('ds').pop('es').xor('ax', 'ax').mov('cx', 8).rep().stosw();
  a.mov(byte(mem('', 0x462)), 0);
  a.mov(word(mem('', 0x463)), 0x3D4);
  a.mov(byte(mem('', 0x484)), 24);
  a.cmp('bl', 0x10).j('jne', 'm_rows10');
  a.mov(byte(mem('', 0x484)), 42);
  a.label('m_rows10');
  if (vga) a.cmp('bl', 0x12).j('jne', 'm_rows').mov(byte(mem('', 0x484)), 59);
  a.label('m_rows');
  a.mov(word(mem('', 0x485)), 8);
  a.label('mdone');
  // The display on.
  a.mov('dx', 0x3DA).in('al', 'dx').mov('dx', 0x3C0).mov('al', 0x20).out('dx', 'al');
  a.pop('es').pop('ds').pop('di').pop('si').pop('dx').pop('cx').pop('bx').pop('ax');
  a.iret();

  // CGA's graphics modes 4 to 6: the system BIOS sets the mode (the data area and the cursor), then the card's
  // registers (and the VGA's DAC), and the memory at B8000h is cleared.
  a.label('mcga');
  a.int(0x42);
  a.db(0xBE).dwLabel('t_mode06');
  a.cmp('bl', 0x06).j('je', 'mcga2');
  a.db(0xBE).dwLabel('t_mode04');
  a.label('mcga2');
  a.call('program');
  if (vga) a.call('dac64');
  a.mov('ax', 0xB800).mov('es', 'ax').xor('di', 'di').xor('ax', 'ax').mov('cx', 0x2000).cld().rep().stosw();
  a.jmp('mdone');

  // Writes the 59 bytes of the table at CS:SI to the registers.
  a.label('program');
  a.push('ds').push('cs').pop('ds');
  // VGA: the sequencer held in reset, and the CRT controller's registers 0 to 7 unprotected.
  if (vga) a.mov('dx', 0x3C4).mov('ax', 0x0100).out('dx', 'ax').mov('dx', 0x3D4).mov('ax', 0x0011).out('dx', 'ax');
  // Sequencer 1..4.
  a.mov('dx', 0x3C4).mov('ah', 1);
  a.label('pseq');
  a.mov('al', 'ah').out('dx', 'al').inc('dx').lodsb().out('dx', 'al').dec('dx').inc('ah').cmp('ah', 5).j('jne', 'pseq');
  // Miscellaneous output.
  a.mov('dx', 0x3C2).lodsb().out('dx', 'al');
  // CRT controller 0..24.
  a.mov('dx', 0x3D4).mov('ah', 0);
  a.label('pcrtc');
  a.mov('al', 'ah').out('dx', 'al').inc('dx').lodsb().out('dx', 'al').dec('dx').inc('ah').cmp('ah', 25).j('jne', 'pcrtc');
  // Attribute controller 0..19 (the display stays off until the index's bit 5 is set).
  a.mov('dx', 0x3DA).in('al', 'dx').mov('dx', 0x3C0).mov('ah', 0);
  a.label('pattr');
  a.mov('al', 'ah').out('dx', 'al').lodsb().out('dx', 'al').inc('ah').cmp('ah', vga ? 21 : 20).j('jne', 'pattr');
  // Graphics controller 0..8.
  a.mov('dx', 0x3CE).mov('ah', 0);
  a.label('pgc');
  a.mov('al', 'ah').out('dx', 'al').inc('dx').lodsb().out('dx', 'al').dec('dx').inc('ah').cmp('ah', 9).j('jne', 'pgc');
  if (vga) a.mov('dx', 0x3C4).mov('ax', 0x0300).out('dx', 'ax'); // the sequencer running
  a.pop('ds');
  a.ret();

  if (vga) {
    // Sets the pixel mask to FFh and loads the DAC from entry 0 with the table at CS:SI, CX bytes.
    a.label('dac64');
    a.db(0xBE).dwLabel('d_dac64');
    a.mov('cx', DAC64.length).jmp('dacload');
    a.label('dac256');
    a.db(0xBE).dwLabel('d_dac256');
    a.mov('cx', DAC256.length);
    a.label('dacload');
    a.push('ds').push('cs').pop('ds');
    a.mov('dx', 0x3C6).mov('al', 0xFF).out('dx', 'al'); // the pixel mask: every bit
    a.mov('dx', 0x3C8).xor('al', 'al').out('dx', 'al').inc('dx').cld();
    a.label('dl_loop');
    a.lodsb().out('dx', 'al').j('loop', 'dl_loop');
    a.pop('ds');
    a.ret();
  }

  // Loads the system BIOS's 8 x 8 font (characters 0..127) into plane 2, 32 bytes a character, and puts the text
  // registers back.
  a.label('loadfont');
  a.mov('dx', 0x3C4).mov('ax', 0x0402).out('dx', 'ax'); // map mask: plane 2
  a.mov('ax', 0x0604).out('dx', 'ax'); // memory mode: no odd/even
  a.mov('dx', 0x3CE).mov('ax', 0x0005).out('dx', 'ax'); // write mode 0
  a.mov('ax', 0x0406).out('dx', 'ax'); // A0000h, 64 KiB
  a.mov('ax', 0xA000).mov('es', 'ax').mov('ax', 0xF000).mov('ds', 'ax').mov('si', 0xFA6E).xor('di', 'di').cld();
  a.mov('bx', 128);
  a.label('lfchar');
  a.mov('cx', 8).rep().movsb().add('di', 24).dec('bx').j('jnz', 'lfchar');
  a.mov('dx', 0x3C4).mov('ax', 0x0302).out('dx', 'ax').mov('ax', 0x0304).out('dx', 'ax');
  a.mov('dx', 0x3CE).mov('ax', 0x1005).out('dx', 'ax').mov('ax', 0x0E06).out('dx', 'ax');
  a.ret();

  for (const [name, t] of Object.entries(vga ? VGA_TABLES : TABLES)) {
    if (t.length !== (vga ? 60 : 59)) throw new Error(`table ${name} has ${t.length} bytes`);
    a.label(`t_${name}`).db(...t);
  }
  if (vga) a.label('d_dac64').db(...DAC64).label('d_dac256').db(...DAC256);

  // 16 KiB (EGA) or 32 KiB (VGA), with the last byte making the sum of every byte 0 (mod 256), as the system BIOS
  // checks.
  const code = a.build();
  const rom = new Uint8Array(vga ? 32768 : 16384);
  rom.set(code);
  const sum = rom.reduce((s, b) => (s + b) & 0xFF, 0);
  rom[rom.length - 1] = (256 - sum) & 0xFF;
  return rom;
}
