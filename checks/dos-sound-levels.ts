// UGM's own program for DOS that turns up the Sound Blaster 16, SBLEVELS.COM, under UGM's licence (MIT or Apache 2.0), as
// the program that Creative's installation put in AUTOEXEC.BAT did. The card's mixer (the CT1745, machines/sb16) begins with
// its master at -14 dB, with the DSP's sound and the music another 14 dB below it, and with the CD-ROM drive's 62 dB
// below: this writes 0 dB to registers 30h to 37h, the left and right levels of the master and of those three. It is
// 8086 code.

import { Asm } from './asm86.ts';

const MIXER = 0x224;
const FIRST = 0x30, END = 0x38, LOUDEST = 0xF8;

export function soundLevels(): Uint8Array {
  const a = new Asm(0x100);
  a.mov('dx', MIXER).mov('ax', LOUDEST << 8 | FIRST);
  a.label('next').out('dx', 'al').inc('dx').xchg('al', 'ah').out('dx', 'al').dec('dx').xchg('al', 'ah');
  a.inc('al').cmp('al', END).j('jne', 'next').int(0x20);
  return a.build();
}
