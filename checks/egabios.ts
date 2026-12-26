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
//
// SVGA (svgaBios): the VGA BIOS for the Cirrus Logic CL-GD5422 (machines/vga, CL_GD5422), with the VESA BIOS
// Extension 1.2 (VESA Super VGA Standard VS911022, as Appendix E1 of Cirrus Logic's CL-GD542X Technical Reference
// Manual reproduces it) for two modes of 256 colours in packed pixels: VESA mode 100h (640 x 400, the CL-GD542X's mode
// 5Eh) and 101h (640 x 480, its mode 5Fh). Every mode set first unlocks the extension registers (SR6 = 12h) and clears
// them (SR7, GR9-GRBh, CR1Ah, CR1Bh to 0); modes 5Eh and 5Fh then set SR7 = 01h (packed pixels) and CR1B = 02h (the
// extended address wrap), with the CRT controller in byte mode and an offset of 50h (640 bytes a line). Their timing is
// that of IBM's modes 13h (400 lines, 70 frames a second) and 12h (480 lines, 60), at 25.175 MHz with 8 dots a character.
// A mode set clears the mode's picture (all of it, through the window) unless bit 7 of AL (AH = 00h) or bit 15 of BX
// (4F02h) is set, loads the DAC as for mode 13h, and sets the data area: the mode, 80 columns, rows of 16 lines.
//   AH = 00h  modes 5Eh and 5Fh as well.
//   AX = 4F00h  the VgaInfoBlock (256 bytes) at ES:DI: 'VESA', version 1.2, the OEM string, capabilities 0 (the DAC 6
//             bits wide, fixed), the mode list (100h, 101h, FFFFh), 16 blocks of 64 KiB.
//   AX = 4F01h  the ModeInfoBlock (256 bytes, the unused ones 0) of mode CX (100h or 101h) at ES:DI: attributes 1Bh (in
//             the hardware, extended information, colour, graphics; no BIOS output functions), window A readable and
//             writable at A000h, 64 KiB, its granularity 4 KiB, no window B, the window function's address, 640 bytes a
//             line, 640 x 400 or 480, characters 8 x 16, 1 plane, 8 bits a pixel, 1 bank, the packed-pixel model, and
//             the further whole pictures that 1 MiB holds (3, 2).
//   AX = 4F02h  mode BX: 100h or 101h, or a VGA mode below 100h (as AH = 00h sets it).
//   AX = 4F03h  BX the mode: 100h or 101h in those modes, else the VGA mode.
//   AX = 4F05h  window A (BL = 0): BH = 0 puts it at DX units of 4 KiB (GR9), BH = 1 returns that in DX. The same
//             function is called far at the ModeInfoBlock's WinFuncPtr (AX and DX then not kept).
//   AX = 4F06h  in modes 5Eh and 5Fh: BL = 0 sets a line's length to CX pixels (16 to 4,088), rounded up to 8 (the
//             offset, CR13h and CR1B bit 4); BL = 1 returns it: BX its bytes, CX its pixels, DX the lines that 1 MiB
//             holds.
//   AX = 4F07h  in modes 5Eh and 5Fh: BL = 0 (or 80h) shows pixel CX of line DX at the picture's top left, to the
//             4-pixel unit of the start address (CR0Ch, CR0Dh, CR1B bits 0 and 2); BL = 1 returns CX and DX of it.
//   AX = 4F08h  BH = 6: the DAC is 6 bits wide and cannot be switched.
//   AX = 4F04h and the other functions of AH = 4Fh fail (AX = 014Fh).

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

export function svgaBios(): Uint8Array {
  return videoBios(true, true);
}

// The CL-GD5422's packed-pixel modes (svgaBios): mode number, VESA number, lines, rows of text less 1, and their VGA
// registers (as VGA_TABLES): IBM's modes 13h (400 lines) and 12h (480 lines) shown once a line, with SR4 = 0Eh
// (chain 4), 640 bytes a line (CR13h = 50h) in byte mode (CR14h = 00h, CR17h = E3h), and 8-bit colour (AR10h = 41h,
// GR5 = 40h) at A0000h-AFFFFh (GR6 = 05h).
export const SVGA_MODES = [
  { mode: 0x5E, vesa: 0x100, lines: 400, rows: 24, table: [
    0x01, 0x0F, 0x00, 0x0E, 0x63,
    0x5F, 0x4F, 0x50, 0x82, 0x54, 0x80, 0xBF, 0x1F, 0x00, 0x40, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x9C, 0x8E, 0x8F, 0x50,
    0x00, 0x96, 0xB9, 0xE3, 0xFF,
    ...Array.from({ length: 16 }, (_, i) => i), 0x41, 0x00, 0x0F, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x40, 0x05, 0x0F, 0xFF,
  ] },
  { mode: 0x5F, vesa: 0x101, lines: 480, rows: 29, table: [
    0x01, 0x0F, 0x00, 0x0E, 0xE3,
    0x5F, 0x4F, 0x50, 0x82, 0x54, 0x80, 0x0B, 0x3E, 0x00, 0x40, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xEA, 0x8C, 0xDF, 0x50,
    0x00, 0xE7, 0x04, 0xE3, 0xFF,
    ...Array.from({ length: 16 }, (_, i) => i), 0x41, 0x00, 0x0F, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x40, 0x05, 0x0F, 0xFF,
  ] },
];
const MIB = 1 << 20;

// A ModeInfoBlock's first 31 bytes (VBE 1.2), the window function's segment left 0 (the ROM's own is put there).
function modeInfo(lines: number): number[] {
  const w = (v: number) => [v & 0xFF, v >> 8];
  return [...w(0x1B), 0x07, 0x00, ...w(4), ...w(64), ...w(0xA000), ...w(0), ...w(0), ...w(0), ...w(640), ...w(640), ...w(lines),
    8, 16, 1, 8, 1, 4, 0, Math.floor(MIB / (640 * lines)) - 1, 1];
}

// The VESA BIOS Extension's functions (AH = 4Fh) for the CL-GD5422's packed-pixel modes; the header says what each does.
function vbeServices(a: Asm): void {
  const bda = (at: number) => mem('', at);
  a.label('vbe');
  a.cmp('al', 0x00).j('jne', 'vbe_n0').jmp('vbe0').label('vbe_n0');
  a.cmp('al', 0x01).j('jne', 'vbe_n1').jmp('vbe1').label('vbe_n1');
  a.cmp('al', 0x02).j('jne', 'vbe_n2').jmp('vbe2').label('vbe_n2');
  a.cmp('al', 0x03).j('jne', 'vbe_n3').jmp('vbe3').label('vbe_n3');
  a.cmp('al', 0x05).j('jne', 'vbe_n5').jmp('vbe5').label('vbe_n5');
  a.cmp('al', 0x06).j('jne', 'vbe_n6').jmp('vbe6').label('vbe_n6');
  a.cmp('al', 0x07).j('jne', 'vbe_n7').jmp('vbe7').label('vbe_n7');
  a.cmp('al', 0x08).j('jne', 'vbe_fail').jmp('vbe8');
  a.label('vbe_fail');
  a.mov('ax', 0x014F);
  a.iret();
  a.label('vbe_ok');
  a.mov('ax', 0x004F);
  a.iret();

  // Clears CX bytes at ES:DI, then copies CX' bytes from CS:SI there (DI kept).
  a.label('vbe_fill');
  a.push('ax').push('cx').push('di').push('ds');
  a.push('cx').mov('cx', 256).xor('ax', 'ax').cld().rep().stosb().pop('cx');
  a.pop('ds').pop('di').push('di').push('ds');
  a.push('cs').pop('ds').rep().movsb();
  a.pop('ds').pop('di').pop('cx').pop('ax');
  a.ret();

  // 4F00h: the VgaInfoBlock.
  a.label('vbe0');
  a.push('cx').push('si');
  a.db(0xBE).dwLabel('v_info'); // MOV SI, offset v_info
  a.mov('cx', 20).call('vbe_fill');
  a.mov(mem('di', 8, 'es'), 'cs');
  a.mov(mem('di', 16, 'es'), 'cs');
  a.pop('si').pop('cx');
  a.jmp('vbe_ok');

  // 4F01h: the ModeInfoBlock of mode CX.
  a.label('vbe1');
  a.push('cx').push('si');
  for (const m of SVGA_MODES) {
    a.db(0xBE).dwLabel(`v_mi${m.mode}`);
    a.cmp('cx', m.vesa).j('je', 'vbe1_found');
  }
  a.pop('si').pop('cx').jmp('vbe_fail');
  a.label('vbe1_found');
  a.mov('cx', 31).call('vbe_fill');
  a.db(0xB8).dwLabel('v_window').mov(mem('di', 0x0C, 'es'), 'ax'); // MOV AX, offset v_window
  a.mov(mem('di', 0x0E, 'es'), 'cs');
  a.pop('si').pop('cx');
  a.jmp('vbe_ok');

  // 4F02h: mode BX.
  a.label('vbe2');
  a.push('bx').push('ax');
  a.mov('al', 'bh').and('al', 0x80).mov('ah', 'al'); // AH: the "don't clear" bit, as AL's bit 7
  a.and('bh', 0x7F);
  a.cmp('bh', 0).j('jne', 'vbe2_vesa');
  a.mov('al', 'bl').and('al', 0x7F).or('al', 'ah').mov('ah', 0).int(0x10);
  a.pop('ax').pop('bx').jmp('vbe_ok');
  a.label('vbe2_vesa');
  for (const m of SVGA_MODES) {
    a.cmp('bx', m.vesa).j('jne', `vbe2_not${m.mode}`);
    a.mov('al', m.mode).or('al', 'ah').mov('ah', 0).int(0x10);
    a.pop('ax').pop('bx').jmp('vbe_ok');
    a.label(`vbe2_not${m.mode}`);
  }
  a.pop('ax').pop('bx').jmp('vbe_fail');

  // 4F03h: the mode.
  a.label('vbe3');
  a.push('ds').xor('bx', 'bx').mov('ds', 'bx').mov('bl', bda(0x449)).pop('ds');
  for (const m of SVGA_MODES) a.cmp('bl', m.mode).j('jne', `vbe3_not${m.mode}`).mov('bx', m.vesa).label(`vbe3_not${m.mode}`);
  a.jmp('vbe_ok');

  // 4F05h: window A. v_window is its far entry.
  a.label('vbe5');
  a.cmp('bl', 0).j('jne', 'vbe5_fail').cmp('bh', 1).j('ja', 'vbe5_fail');
  a.push('ax').call('v_win').pop('ax').jmp('vbe_ok');
  a.label('vbe5_fail').jmp('vbe_fail');
  a.label('v_window');
  a.call('v_win').retf();
  a.label('v_win'); // BH = 0: GR9 = DL; BH = 1: DX = GR9. AX not kept.
  a.cmp('bh', 1).j('je', 'v_win_get');
  a.push('dx').mov('ah', 'dl').mov('al', 0x09).mov('dx', 0x3CE).out('dx', 'ax').pop('dx').ret();
  a.label('v_win_get');
  a.mov('dx', 0x3CE).mov('al', 0x09).out('dx', 'al').inc('dx').in('al', 'dx').mov('dl', 'al').mov('dh', 0).ret();

  // In modes 5Eh and 5Fh only: carry clear, else set.
  a.label('v_svga');
  a.push('ds').push('ax').xor('ax', 'ax').mov('ds', 'ax').mov('al', bda(0x449));
  a.cmp('al', 0x5E).j('je', 'v_svga_yes').cmp('al', 0x5F).j('je', 'v_svga_yes');
  a.pop('ax').pop('ds').stc().ret();
  a.label('v_svga_yes').pop('ax').pop('ds').clc().ret();

  // BX: a line's bytes, from the offset (CR13h and CR1B bit 4) times 8.
  a.label('v_pitch');
  a.push('ax').push('dx');
  a.mov('dx', 0x3D4).mov('al', 0x1B).out('dx', 'al').inc('dx').in('al', 'dx').mov('bh', 'al').shr('bh').shr('bh').shr('bh').shr('bh').and('bh', 1);
  a.dec('dx').mov('al', 0x13).out('dx', 'al').inc('dx').in('al', 'dx').mov('bl', 'al');
  a.shl('bx').shl('bx').shl('bx');
  a.pop('dx').pop('ax').ret();

  // 4F06h: a line's length.
  a.label('vbe6');
  a.call('v_svga').j('jnc', 'vbe6_mode').jmp('vbe_fail').label('vbe6_mode');
  a.cmp('bl', 1).j('je', 'vbe6_get');
  a.cmp('bl', 0).j('je', 'vbe6_set').jmp('vbe_fail');
  a.label('vbe6_set');
  a.cmp('cx', 16).j('jb', 'vbe6_bad').cmp('cx', 4088).j('jbe', 'vbe6_fits').label('vbe6_bad').jmp('vbe_fail').label('vbe6_fits');
  a.push('ax').push('cx').push('dx');
  a.add('cx', 7).shr('cx').shr('cx').shr('cx'); // the offset, of 9 bits
  a.mov('dx', 0x3D4).mov('al', 0x13).mov('ah', 'cl').out('dx', 'ax');
  a.mov('al', 0x1B).out('dx', 'al').inc('dx').in('al', 'dx').and('al', 0xEF);
  a.and('ch', 1).shl('ch').shl('ch').shl('ch').shl('ch').or('al', 'ch').out('dx', 'al');
  a.pop('dx').pop('cx').pop('ax');
  a.label('vbe6_get');
  a.call('v_pitch').mov('cx', 'bx');
  a.push('ax').mov('dx', MIB >> 16).xor('ax', 'ax').div('bx').mov('dx', 'ax').pop('ax');
  a.jmp('vbe_ok');

  // 4F07h: the picture's start.
  a.label('vbe7');
  a.call('v_svga').j('jnc', 'vbe7_mode').jmp('vbe_fail').label('vbe7_mode');
  a.cmp('bl', 1).j('je', 'vbe7_get');
  a.cmp('bl', 0).j('je', 'vbe7_set').cmp('bl', 0x80).j('je', 'vbe7_set').jmp('vbe_fail');
  a.label('vbe7_set');
  a.push('ax').push('bx').push('cx').push('dx');
  a.call('v_pitch').mov('ax', 'dx').mul('bx').add('ax', 'cx').alu('adc', 'dx', 0); // DX:AX: the pixel's byte
  a.shr('dx').rcr('ax').shr('dx').rcr('ax'); // in units of 4 bytes
  a.mov('bx', 'ax').mov('cl', 'dl');
  a.mov('dx', 0x3D4).mov('al', 0x0C).mov('ah', 'bh').out('dx', 'ax').mov('al', 0x0D).mov('ah', 'bl').out('dx', 'ax');
  a.mov('al', 0x1B).out('dx', 'al').inc('dx').in('al', 'dx').and('al', 0xFA);
  a.mov('ch', 'cl').and('ch', 1).or('al', 'ch'); // bit 16
  a.and('cl', 2).shl('cl').or('al', 'cl').out('dx', 'al'); // bit 17
  a.pop('dx').pop('cx').pop('bx').pop('ax');
  a.jmp('vbe_ok');
  a.label('vbe7_get');
  a.push('ax').push('bx');
  a.mov('dx', 0x3D4).mov('al', 0x1B).out('dx', 'al').inc('dx').in('al', 'dx');
  a.mov('cl', 'al').and('cl', 1).mov('ch', 'al').and('ch', 4).shr('ch').or('cl', 'ch').mov('ch', 0).push('cx'); // bits 17..16
  a.dec('dx').mov('al', 0x0C).out('dx', 'al').inc('dx').in('al', 'dx').mov('bh', 'al');
  a.dec('dx').mov('al', 0x0D).out('dx', 'al').inc('dx').in('al', 'dx').mov('bl', 'al');
  a.pop('dx').mov('ax', 'bx'); // DX:AX: the start address
  a.shl('ax').rcl('dx').shl('ax').rcl('dx'); // in bytes
  a.call('v_pitch').div('bx').mov('cx', 'dx').mov('dx', 'ax');
  a.pop('bx').pop('ax').mov('bh', 0);
  a.jmp('vbe_ok');

  // 4F08h: the DAC's width.
  a.label('vbe8');
  a.cmp('bl', 1).j('ja', 'vbe8_fail').mov('bh', 6).jmp('vbe_ok');
  a.label('vbe8_fail').jmp('vbe_fail');

  // The packed-pixel modes' sets: SI the table of mode BL, then SR7, CR1B, the picture cleared unless AL bit 7 is set.
  a.label('msvga');
  a.push('ax');
  a.call('program');
  a.mov('dx', 0x3C4).mov('ax', 0x0107).out('dx', 'ax');
  a.mov('dx', 0x3D4).mov('ax', 0x021B).out('dx', 'ax');
  a.call('dac256');
  a.pop('ax');
  a.test('al', 0x80).j('jnz', 'ms_kept');
  a.mov('ax', 0xA000).mov('es', 'ax');
  a.mov('dx', 0x3CE).xor('bh', 'bh'); // BH: the window's place, in 4 KiB
  a.label('ms_bank');
  a.mov('al', 0x09).mov('ah', 'bh').out('dx', 'ax');
  a.xor('di', 'di').xor('ax', 'ax').mov('cx', 0x8000).cld().rep().stosw();
  a.add('bh', 0x10).cmp('bh', 'bl').j('jb', 'ms_bank');
  a.mov('ax', 0x0009).out('dx', 'ax');
  a.label('ms_kept');
  a.ret();
}


// VGA: the text modes' services, which the VGA BIOS gives itself (the system BIOS's own are not used). The data area
// (0040:xxxx): 49h the mode, 4Ah the columns, 4Ch a page's bytes, 4Eh the active page's start, 50h-5Fh each page's
// cursor (column, row), 60h the cursor's shape (end, start), 62h the active page, 63h the CRT controller's port, 65h
// the mode control register's value, 66h the palette's, 84h the rows less one, 85h the character's height.
//   AH = 01h  the cursor's shape from CH (start) and CL (end): the data area, CRT controller registers 0Ah and 0Bh.
//   AH = 02h  page BH's cursor to row DH, column DL; the CRT controller's (registers 0Eh, 0Fh) when BH is active.
//   AH = 03h  page BH's cursor in DX, the shape in CX.
//   AH = 05h  page AL active: the data area, the start address (CRT controller registers 0Ch, 0Dh; in modes 0Dh and up,
//             whose memory the CRT controller counts in bytes, the page's offset, else half of it), the cursor.
//   AH = 0Fh  AL the mode, AH the columns, BH the active page.
//   In the text modes only (others go on as before):
//   AH = 06h, 07h  the window CH,CL-DH,DL of the active page scrolled up or down AL rows (0: cleared), one row at a
//             time, the rows left filled with spaces of attribute BH.
//   AH = 08h  page BH's character and attribute at its cursor in AL, AH.
//   AH = 09h, 0Ah  AL written CX times from page BH's cursor, with attribute BL (09h) or the attributes there (0Ah);
//             the cursor does not move.
//   AH = 0Eh  AL written at the active page's cursor, keeping the attribute there, and the cursor moved on: 07h
//             (bell) writes nothing; 08h moves it back a column (not past the first); 0Dh to the first column; 0Ah
//             down a row; after the last column, to the first of the next row; below the last row, the page scrolls up
//             a row, filling it with the attribute at the cursor.
//   AH = 13h  the string at ES:BP, CX characters (AL bit 1: each followed by its attribute; otherwise attribute BL),
//             written from row DH, column DL of page BH as AH = 09h then AH = 0Eh write each (control characters by
//             AH = 0Eh alone); the cursor stays after it with AL bit 0 set, and goes back otherwise.
function textServices(a: Asm): void {
  const bda = (at: number) => mem('', at);
  const pushAll = (): void => { a.push('ax').push('bx').push('cx').push('dx').push('si').push('di').push('bp').push('ds').push('es'); };
  const popAll = (): void => { a.pop('es').pop('ds').pop('bp').pop('di').pop('si').pop('dx').pop('cx').pop('bx').pop('ax'); };

  // The data area of a mode set of 00h-06h (the text modes and CGA's graphics modes): BL the mode. The columns are 40
  // in modes 00h, 01h, 04h and 05h, else 80; a page is 800h bytes in modes 00h and 01h, 1000h in 02h and 03h, 4000h
  // in the graphics modes.
  a.label('textdata');
  a.push('ax').push('cx').push('di').push('ds').push('es');
  a.xor('ax', 'ax').mov('ds', 'ax').mov('es', 'ax');
  a.mov(bda(0x449), 'bl');
  a.mov(word(bda(0x44A)), 80).mov(word(bda(0x44C)), 0x1000);
  a.cmp('bl', 1).j('ja', 'td_80');
  a.mov(word(bda(0x44A)), 40).mov(word(bda(0x44C)), 0x0800);
  a.label('td_80');
  a.cmp('bl', 4).j('jb', 'td_text');
  a.mov(word(bda(0x44C)), 0x4000);
  a.cmp('bl', 6).j('je', 'td_text');
  a.mov(word(bda(0x44A)), 40);
  a.label('td_text');
  a.mov('di', 0x44E).mov('cx', 9).cld().rep().stosw(); // 4Eh, and the 8 cursors
  a.mov(word(bda(0x460)), 0x0607).mov(byte(bda(0x462)), 0).mov(word(bda(0x463)), 0x3D4);
  // The mode control register's value of modes 00h-03h: 2Ch, 28h, 2Dh, 29h.
  a.mov('al', 0x2C).cmp('bl', 1).j('jne', 'td_m1').mov('al', 0x28).label('td_m1');
  a.cmp('bl', 2).j('jne', 'td_m2').mov('al', 0x2D).label('td_m2');
  a.cmp('bl', 3).j('jne', 'td_m3').mov('al', 0x29).label('td_m3');
  // And of modes 04h-06h: 2Ah, 2Eh, 1Eh; the palette register's, 30h, and 3Fh in mode 06h.
  a.cmp('bl', 4).j('jne', 'td_m4').mov('al', 0x2A).label('td_m4');
  a.cmp('bl', 5).j('jne', 'td_m5').mov('al', 0x2E).label('td_m5');
  a.cmp('bl', 6).j('jne', 'td_m6').mov('al', 0x1E).label('td_m6');
  a.mov(bda(0x465), 'al').mov(byte(bda(0x466)), 0x30);
  a.cmp('bl', 6).j('jne', 'td_p6').mov(byte(bda(0x466)), 0x3F).label('td_p6');
  a.mov(byte(bda(0x484)), 24).mov(word(bda(0x485)), 8);
  a.pop('es').pop('ds').pop('di').pop('cx').pop('ax');
  a.ret();

  // Syncs the CRT controller's cursor with the active page's (DS = 0).
  a.label('tsync');
  a.push('ax').push('bx').push('cx').push('dx');
  a.mov('bl', bda(0x462)).mov('bh', 0).shl('bx').mov('dx', mem('bx', 0x450));
  a.mov('cl', 'dl').mov('al', 'dh').mov('ah', 0).mul(word(bda(0x44A)));
  a.add('al', 'cl').alu('adc', 'ah', 0);
  a.mov('bx', bda(0x44E)).shr('bx').add('ax', 'bx');
  a.mov('bx', 'ax').mov('dx', 0x3D4).mov('al', 0x0E).mov('ah', 'bh').out('dx', 'ax').mov('al', 0x0F).mov('ah', 'bl').out('dx', 'ax');
  a.pop('dx').pop('cx').pop('bx').pop('ax');
  a.ret();

  // DI: the address in B800h (ES) of page BL's row DH, column DL (DS = 0).
  a.label('taddr');
  a.push('ax').push('cx').push('dx');
  a.mov('al', 'dh').mov('ah', 0).mul(word(bda(0x44A)));
  a.pop('dx').push('dx');
  a.add('al', 'dl').alu('adc', 'ah', 0).shl('ax').mov('di', 'ax');
  a.mov('al', 'bl').mov('ah', 0).mul(word(bda(0x44C))).add('di', 'ax');
  a.mov('ax', 0xB800).mov('es', 'ax');
  a.pop('dx').pop('cx').pop('ax');
  a.ret();

  a.label('tgetmode');
  a.push('ds').xor('bx', 'bx').mov('ds', 'bx');
  a.mov('al', bda(0x449)).mov('ah', bda(0x44A)).mov('bh', bda(0x462));
  a.pop('ds');
  a.iret();

  a.label('tshape');
  a.push('ds').push('ax').push('dx').xor('ax', 'ax').mov('ds', 'ax');
  a.mov(bda(0x460), 'cx');
  a.mov('dx', 0x3D4).mov('al', 0x0A).mov('ah', 'ch').out('dx', 'ax').mov('al', 0x0B).mov('ah', 'cl').out('dx', 'ax');
  a.pop('dx').pop('ax').pop('ds');
  a.iret();

  a.label('tsetpos');
  a.push('ds').push('ax').push('bx').xor('ax', 'ax').mov('ds', 'ax');
  a.mov('bl', 'bh').mov('bh', 0).shl('bx').mov(mem('bx', 0x450), 'dx');
  a.call('tsync');
  a.pop('bx').pop('ax').pop('ds');
  a.iret();

  a.label('tgetpos');
  a.push('ds').push('ax').push('bx').xor('ax', 'ax').mov('ds', 'ax');
  a.mov('bl', 'bh').mov('bh', 0).shl('bx').mov('dx', mem('bx', 0x450)).mov('cx', bda(0x460));
  a.pop('bx').pop('ax').pop('ds');
  a.iret();

  a.label('tpage');
  a.push('ds').push('ax').push('bx').push('dx');
  a.xor('bx', 'bx').mov('ds', 'bx');
  a.mov(bda(0x462), 'al').mov('ah', 0).mul(word(bda(0x44C))).mov(bda(0x44E), 'ax');
  a.cmp(byte(bda(0x449)), 7).j('ja', 'tpage_bytes').shr('ax');
  a.label('tpage_bytes');
  a.mov('bx', 'ax').mov('dx', 0x3D4).mov('al', 0x0C).mov('ah', 'bh').out('dx', 'ax').mov('al', 0x0D).mov('ah', 'bl').out('dx', 'ax');
  a.call('tsync');
  a.pop('dx').pop('bx').pop('ax').pop('ds');
  a.iret();

  a.label('tread');
  a.push('ds').push('es').push('bx').push('dx').push('di');
  a.xor('ax', 'ax').mov('ds', 'ax');
  a.mov('bl', 'bh').mov('bh', 0).mov('di', 'bx').shl('di').mov('dx', mem('di', 0x450));
  a.call('taddr').mov('ax', mem('di', 0, 'es'));
  a.pop('di').pop('dx').pop('bx').pop('es').pop('ds');
  a.iret();

  a.label('twrite');
  pushAll();
  a.push('ax').xor('ax', 'ax').mov('ds', 'ax').pop('ax');
  a.push('bx').mov('bl', 'bh').mov('bh', 0).mov('di', 'bx').shl('di').mov('dx', mem('di', 0x450)).pop('bx');
  a.push('bx').mov('bl', 'bh').call('taddr').pop('bx');
  a.j('jcxz', 'tw_done');
  a.label('tw_loop');
  a.mov(mem('di', 0, 'es'), 'al');
  a.cmp('ah', 0x0A).j('je', 'tw_next');
  a.mov(mem('di', 1, 'es'), 'bl');
  a.label('tw_next');
  a.add('di', 2).j('loop', 'tw_loop');
  a.label('tw_done');
  popAll();
  a.iret();

  // Fills BL words at ES:DI with spaces of attribute BH; DI and CX kept.
  a.label('tfill');
  a.push('ax').push('cx').push('di');
  a.mov('al', 0x20).mov('ah', 'bh').mov('cl', 'bl').mov('ch', 0).cld().rep().stosw();
  a.pop('di').pop('cx').pop('ax');
  a.ret();

  a.label('tscroll');
  pushAll();
  a.xor('si', 'si').mov('ds', 'si');
  a.mov('bp', bda(0x44A)).shl('bp'); // BP: a row's bytes
  a.mov('di', bda(0x44E));
  a.mov('bl', 'dl').sub('bl', 'cl').inc('bl'); // BL: the window's width
  a.sub('dh', 'ch').inc('dh'); // DH: its height
  a.push('ax').mov('al', 'cl').mov('ah', 0).shl('ax').add('di', 'ax').pop('ax');
  a.mov('dl', 'ch');
  a.label('ts_top').or('dl', 'dl').j('jz', 'ts_topok').add('di', 'bp').dec('dl').jmp('ts_top').label('ts_topok');
  a.mov('si', 0xB800).mov('ds', 'si').mov('es', 'si');
  a.cmp('al', 0).j('je', 'ts_clear').cmp('al', 'dh').j('jae', 'ts_clear');
  a.label('ts_one');
  a.push('ax').push('di');
  a.mov('cl', 'dh').mov('ch', 0).dec('cx'); // the rows that move
  a.cmp('ah', 0x06).j('jne', 'ts_down');
  a.label('ts_uploop');
  a.j('jcxz', 'ts_upfill');
  a.push('cx').push('di').mov('si', 'di').add('si', 'bp').mov('cl', 'bl').mov('ch', 0).cld().rep().movsw().pop('di').pop('cx');
  a.add('di', 'bp').dec('cx').jmp('ts_uploop');
  a.label('ts_upfill');
  a.call('tfill').jmp('ts_next');
  a.label('ts_down');
  a.push('cx');
  a.label('ts_bottom').j('jcxz', 'ts_atbottom').add('di', 'bp').dec('cx').jmp('ts_bottom').label('ts_atbottom');
  a.pop('cx');
  a.label('ts_dnloop');
  a.j('jcxz', 'ts_dnfill');
  a.push('cx').push('di').mov('si', 'di').sub('si', 'bp').mov('cl', 'bl').mov('ch', 0).cld().rep().movsw().pop('di').pop('cx');
  a.sub('di', 'bp').dec('cx').jmp('ts_dnloop');
  a.label('ts_dnfill');
  a.call('tfill');
  a.label('ts_next');
  a.pop('di').pop('ax').dec('al').j('jz', 'ts_done').jmp('ts_one');
  a.label('ts_clear');
  a.mov('cl', 'dh').mov('ch', 0);
  a.label('ts_cloop').call('tfill').add('di', 'bp').j('loop', 'ts_cloop');
  a.label('ts_done');
  popAll();
  a.iret();

  a.label('ttty');
  pushAll();
  a.push('ax').xor('ax', 'ax').mov('ds', 'ax').pop('ax');
  a.mov('bl', bda(0x462)).mov('bh', 0).mov('si', 'bx').shl('si').mov('dx', mem('si', 0x450));
  a.cmp('al', 0x07).j('jne', 'tt_not7').jmp('tt_done').label('tt_not7');
  a.cmp('al', 0x08).j('jne', 'tt_not8');
  a.or('dl', 'dl').j('jz', 'tt_set8').dec('dl').label('tt_set8').jmp('tt_set');
  a.label('tt_not8');
  a.cmp('al', 0x0D).j('jne', 'tt_notd').mov('dl', 0).jmp('tt_set').label('tt_notd');
  a.cmp('al', 0x0A).j('je', 'tt_lf');
  a.call('taddr').mov(mem('di', 0, 'es'), 'al');
  a.inc('dl').cmp('dl', bda(0x44A)).j('jb', 'tt_set');
  a.mov('dl', 0);
  a.label('tt_lf');
  a.cmp('dh', bda(0x484)).j('jae', 'tt_scroll').inc('dh').jmp('tt_set');
  a.label('tt_scroll');
  a.call('taddr').mov('bh', mem('di', 1, 'es'));
  a.push('dx').mov('ax', 0x0601).xor('cx', 'cx').mov('dh', bda(0x484)).mov('dl', bda(0x44A)).dec('dl').int(0x10).pop('dx');
  a.label('tt_set');
  a.mov(mem('si', 0x450), 'dx');
  a.call('tsync');
  a.label('tt_done');
  popAll();
  a.iret();

  a.label('tstring');
  pushAll(); // the call's AX at SP + 16
  a.push('cx').push('dx').mov('ah', 0x03).int(0x10).mov('si', 'dx').pop('dx').pop('cx');
  a.push('si'); // page BH's cursor before the string; the call's AX now at SP + 18
  a.mov('ah', 0x02).int(0x10);
  a.j('jcxz', 'tsr_end');
  a.label('tsr_loop');
  a.mov('al', mem('bp', 0, 'es')).inc('bp');
  a.mov('si', 'sp').mov('ah', mem('si', 18, 'ss'));
  a.test('ah', 0x02).j('jz', 'tsr_attr').mov('bl', mem('bp', 0, 'es')).inc('bp').label('tsr_attr');
  a.cmp('al', 0x0D).j('je', 'tsr_tty').cmp('al', 0x0A).j('je', 'tsr_tty').cmp('al', 0x08).j('je', 'tsr_tty').cmp('al', 0x07).j('je', 'tsr_tty');
  a.push('cx').mov('cx', 1).mov('ah', 0x09).int(0x10).pop('cx');
  a.label('tsr_tty');
  a.mov('ah', 0x0E).int(0x10);
  a.j('loop', 'tsr_loop');
  a.label('tsr_end');
  a.pop('dx');
  a.mov('si', 'sp').test(byte(mem('si', 16, 'ss')), 0x01).j('jnz', 'tsr_keep');
  a.mov('ah', 0x02).int(0x10);
  a.label('tsr_keep');
  popAll();
  a.iret();
}

function videoBios(vga: boolean, cirrus = false): Uint8Array {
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
  if (cirrus) {
    a.cmp('ah', 0x4F).j('jne', 'v_not4f').jmp('vbe').label('v_not4f');
    // AH = 00h of the packed-pixel modes: their sets (below), with the registers kept as the other mode sets keep them.
    a.cmp('ah', 0x00).j('jne', 'v_notsvga');
    a.push('ax').and('al', 0x7F);
    for (const m of SVGA_MODES) a.cmp('al', m.mode).j('jne', `v_not${m.mode}`).pop('ax').jmp(`v_set${m.mode}`).label(`v_not${m.mode}`);
    a.pop('ax');
    a.label('v_notsvga');
  }
  if (vga) {
    a.cmp('ah', 0x0F).j('jne', 'v_not0f').jmp('tgetmode').label('v_not0f');
    a.cmp('ah', 0x01).j('jne', 'v_not01').jmp('tshape').label('v_not01');
    a.cmp('ah', 0x02).j('jne', 'v_not02').jmp('tsetpos').label('v_not02');
    a.cmp('ah', 0x03).j('jne', 'v_not03').jmp('tgetpos').label('v_not03');
    a.cmp('ah', 0x05).j('jne', 'v_not05').jmp('tpage').label('v_not05');
    // The rest of these in the text modes (00h to 03h) only.
    a.push('ds').push('ax').xor('ax', 'ax').mov('ds', 'ax').cmp(byte(mem('', 0x449)), 3).pop('ax').pop('ds').j('ja', 'v_graphic');
    a.cmp('ah', 0x06).j('jne', 'v_t06').jmp('tscroll').label('v_t06');
    a.cmp('ah', 0x07).j('jne', 'v_t07').jmp('tscroll').label('v_t07');
    a.cmp('ah', 0x08).j('jne', 'v_t08').jmp('tread').label('v_t08');
    a.cmp('ah', 0x09).j('jne', 'v_t09').jmp('twrite').label('v_t09');
    a.cmp('ah', 0x0A).j('jne', 'v_t0a').jmp('twrite').label('v_t0a');
    a.cmp('ah', 0x0E).j('jne', 'v_t0e').jmp('ttty').label('v_t0e');
    a.cmp('ah', 0x13).j('jne', 'v_t13').jmp('tstring').label('v_t13');
    a.label('v_graphic');
  }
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
  // Register 10h (mode control) keeps all but its bit 3. The VGA's is read back at 3C1h; the EGA's cannot be read, and
  // in the modes this BIOS sets, all of it but bit 3 is bit 0, which is 1 in the graphics modes.
  a.shl('bl').shl('bl').shl('bl').and('bl', 8);
  a.mov('al', 0x10).out('dx', 'al');
  if (vga) {
    a.inc('dx').in('al', 'dx').and('al', 0xF7).or('al', 'bl').dec('dx');
  } else {
    a.push('ds').xor('ax', 'ax').mov('ds', 'ax').mov('ah', mem('', 0x449)).pop('ds');
    a.mov('al', 'bl').cmp('ah', 4).j('jb', 'pal3out').or('al', 1);
    a.label('pal3out');
  }
  a.out('dx', 'al');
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
  if (vga) a.call('textdata');
  else a.int(0x42); // the system BIOS sets its text mode: the data area, the cursor, the screen's characters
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

  // CGA's graphics modes 4 to 6: the system BIOS sets the mode (the data area and the cursor, and what its own pixel
  // services keep; the VGA BIOS then sets the data area itself, for a system BIOS that has no video services), then
  // the card's registers (and the VGA's DAC), and the memory at B8000h is cleared.
  a.label('mcga');
  a.int(0x42);
  if (vga) a.call('textdata');
  a.db(0xBE).dwLabel('t_mode06');
  a.cmp('bl', 0x06).j('je', 'mcga2');
  a.db(0xBE).dwLabel('t_mode04');
  a.label('mcga2');
  a.call('program');
  if (vga) a.call('dac64');
  a.mov('ax', 0xB800).mov('es', 'ax').xor('di', 'di').xor('ax', 'ax').mov('cx', 0x2000).cld().rep().stosw();
  a.jmp('mdone');

  if (cirrus) {
    for (const m of SVGA_MODES) {
      a.label(`v_set${m.mode}`);
      a.push('ax').push('bx').push('cx').push('dx').push('si').push('di').push('ds').push('es');
      a.db(0xBE).dwLabel(`t_svga${m.mode}`);
      a.mov('bl', Math.ceil((640 * m.lines) / 65536) * 0x10); // the window's places to clear, in 4 KiB
      a.call('msvga');
      a.xor('ax', 'ax').mov('ds', 'ax');
      a.mov(byte(mem('', 0x449)), m.mode).mov(word(mem('', 0x44A)), 80).mov(word(mem('', 0x44C)), 0).mov(word(mem('', 0x44E)), 0);
      a.mov('di', 0x450).push('ds').pop('es').mov('cx', 8).rep().stosw();
      a.mov(byte(mem('', 0x462)), 0).mov(word(mem('', 0x463)), 0x3D4).mov(byte(mem('', 0x484)), m.rows).mov(word(mem('', 0x485)), 16);
      a.jmp('mdone');
    }
  }
  // Writes the 59 bytes of the table at CS:SI to the registers.
  a.label('program');
  a.push('ds').push('cs').pop('ds');
  // CL-GD5422: the extension registers unlocked, and SR7, GR9-GRBh, CR1Ah and CR1Bh cleared.
  if (cirrus) {
    a.mov('dx', 0x3C4).mov('ax', 0x1206).out('dx', 'ax').mov('ax', 0x0007).out('dx', 'ax');
    a.mov('dx', 0x3CE).mov('ax', 0x0009).out('dx', 'ax').mov('ax', 0x000A).out('dx', 'ax').mov('ax', 0x000B).out('dx', 'ax');
    a.mov('dx', 0x3D4).mov('ax', 0x001A).out('dx', 'ax').mov('ax', 0x001B).out('dx', 'ax');
  }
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

  if (vga) textServices(a);
  if (cirrus) vbeServices(a);

  for (const [name, t] of Object.entries(vga ? VGA_TABLES : TABLES)) {
    if (t.length !== (vga ? 60 : 59)) throw new Error(`table ${name} has ${t.length} bytes`);
    a.label(`t_${name}`).db(...t);
  }
  if (vga) a.label('d_dac64').db(...DAC64).label('d_dac256').db(...DAC256);
  if (cirrus) {
    for (const m of SVGA_MODES) a.label(`t_svga${m.mode}`).db(...m.table).label(`v_mi${m.mode}`).db(...modeInfo(m.lines));
    const text = (t: string) => [...t].map((c) => c.charCodeAt(0));
    a.label('v_info').db(...text('VESA'), 0x02, 0x01).dwLabel('v_oem').db(0, 0, 0, 0, 0, 0).dwLabel('v_modes').db(0, 0, 16, 0);
    a.label('v_oem').db(...text('UGM VGA BIOS for the Cirrus Logic CL-GD5422'), 0);
    a.label('v_modes').db(...SVGA_MODES.flatMap((m) => [m.vesa & 0xFF, m.vesa >> 8]), 0xFF, 0xFF);
  }

  // 16 KiB (EGA) or 32 KiB (VGA), with the last byte making the sum of every byte 0 (mod 256), as the system BIOS
  // checks.
  const code = a.build();
  const rom = new Uint8Array(vga ? 32768 : 16384);
  rom.set(code);
  const sum = rom.reduce((s, b) => (s + b) & 0xFF, 0);
  rom[rom.length - 1] = (256 - sum) & 0xFF;
  return rom;
}
