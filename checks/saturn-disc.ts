// A disc for the Saturn with UGM's own programs: its head, whose form Sega's console asks for (what each place holds: libyaul, MIT,
// its folder of ip.bin), without the program of Sega's that belongs to the check of copies, and the files. The first file is loaded
// and started.

import { discVolume, type DiscFile } from './disc-volume.ts';

export function saturnDisc(title: string, start: number, files: DiscFile[], sectorsAfter = 0): Uint8Array {
  const out = discVolume('SEGASATURN', files, sectorsAfter);
  const v = new DataView(out.buffer);
  const text = (at: number, s: string, length = s.length): void => { [...s.padEnd(length)].forEach((c, i) => { out[at + i] = c.charCodeAt(0); }); };
  text(0, 'SEGA SEGASATURN UGM', 32);
  text(0x20, 'T-0000    V1.000');
  text(0x30, '20261229CD-1/1  ');
  text(0x40, 'JTUBKAEL', 16);
  text(0x50, 'J', 16);
  text(0x60, title, 112);
  v.setUint32(0xe0, 0x1000);
  v.setUint32(0xf0, start);
  // Where a disc's own program begins: MOV.L @(4,PC),R0; JMP @R0; NOP; NOP; the address.
  [0xd001, 0x402b, 0x0009, 0x0009].forEach((w, i) => v.setUint16(0xe00 + 2 * i, w));
  v.setUint32(0xe08, start);
  return out;
}
