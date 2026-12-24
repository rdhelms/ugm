// A program of several disks for the Atari 8-bit computers, made here: the first disk starts it, and from then on it reads
// sector 10 of whatever disk the drive holds, whose first byte is the disk's number. Each time that it finds another number,
// it shows it as the background's colour, adds 1 to the first byte of sector 11, and writes that sector.

import { assemble, image } from './asm6502.ts';

const SIZE = 16 + 720 * 128;
const at = (sector: number): number => 16 + (sector - 1) * 128;

const call = (command: number, buffer: number, sector: number): string => ` LDA #1
 STA $0301
 LDA #${command}
 STA $0302
 LDA #<${buffer}
 STA $0304
 LDA #>${buffer}
 STA $0305
 LDA #${sector}
 STA $030A
 LDA #0
 STA $030B
 JSR $E453
 BPL ok${command}_${sector}
 JMP poll
ok${command}_${sector}:
`;

export function numberedDisk(number: number): Uint8Array {
  const disk = new Uint8Array(SIZE);
  disk.set([0x96, 0x02, 0x80, 0x16, 0x80]);
  disk.set(image(assemble(`.org $0700
 .byte 0, 2
 .word $0700, poll
poll: ${call(0x52, 0x3000, 10)}
 LDA $3000
 CMP $3200
 BEQ poll
 LDA $3000
 ASL A
 ASL A
 ASL A
 ASL A
 ORA #8
 STA $02C6
 STA $D018
 STA $02C8
 STA $D01A
 ${call(0x52, 0x3100, 11)}
 INC $3100
 ${call(0x50, 0x3100, 11)}
 LDA $3000
 STA $3200
 JMP poll`), 0x700, 0x800, 0), at(1));
  disk[at(10)] = number;
  return disk;
}

export const timesFound = (disk: Uint8Array): number => disk[at(11)];
