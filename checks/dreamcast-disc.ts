// A disc for the Dreamcast with UGM's own programs, as the files that people keep a GD-ROM in: a list of its tracks (.gdi) and a file for
// each. Its head has the form that Sega's console asks for (what each place holds: KallistiOS, BSD-3-Clause, its utils/makeip),
// without the programs of Sega's that belong to the check of a disc's originality. The first file is the program.

import { discVolume, SECTOR, type DiscFile } from './disc-volume.ts';

const DENSE = 45000;

export function dreamcastDisc(title: string, files: DiscFile[], sound: Uint8Array = new Uint8Array(4 * 75 * 2352)): Map<string, Uint8Array> {
  const out = discVolume('SEGAKATANA', files, 0, DENSE);
  const text = (at: number, s: string, length: number): void => { [...s.padEnd(length)].forEach((c, i) => { out[at + i] = c.charCodeAt(0); }); };
  text(0, 'SEGA SEGAKATANA', 16);
  text(0x10, 'UGM', 16);
  text(0x20, '0000 GD-ROM1/1', 16);
  text(0x30, 'JUE', 8);
  text(0x38, '0799A10', 8);
  text(0x40, 'T00000', 10);
  text(0x4a, 'V1.000', 6);
  text(0x50, '20261229', 16);
  text(0x60, files[0].name, 16);
  text(0x70, 'UGM', 16);
  text(0x80, title, 128);
  // Where a disc's own program begins: MOV.L @(4,PC),R0; JMP @R0; NOP; NOP; 8C010000. (UGM's start-up program goes there by itself.)
  out.set([0x01, 0xd0, 0x2b, 0x40, 0x09, 0x00, 0x09, 0x00, 0x00, 0x00, 0x01, 0x8c], 0x300);
  const low = discVolume('UGM', [{ name: 'README.TXT', data: new TextEncoder().encode('This is a disc for the Dreamcast.\r\n') }]);
  const second = Math.max(600, low.length / SECTOR + 150);
  const list = [3, `1 0 4 2048 track01.bin 0`, `2 ${second} 0 2352 track02.raw 0`, `3 ${DENSE} 4 2048 track03.bin 0`, ''].join('\r\n');
  return new Map([['disc.gdi', new TextEncoder().encode(list)], ['track01.bin', low], ['track02.raw', sound], ['track03.bin', out]]);
}
