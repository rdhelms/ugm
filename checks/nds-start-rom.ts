// UGM's own start-up program for the Nintendo DS (machines/nds), under UGM's licence, in the place of the programs of
// Nintendo's that the console starts from, and the console's settings, which Nintendo's keep in a flash memory. It holds nothing of Nintendo's.
//
// Both processors start in it. The ARM9 sets its fast memories up, reads the cartridge's header, loads the program for
// itself that the header names, and gives the cartridge to the ARM7, which loads its own; then both leave in the memory
// what a program finds there on a console (the header, the cartridge's number, the settings), and start the two programs.
//
// It knows nothing of any copy protection. A cartridge file whose first part for the ARM9 is still encrypted, as it is
// on Nintendo's cartridges, does not start: what decrypts it is in the console's own ROM. Most files that people have
// hold that part decrypted.
//
// The 16 KiB: at 0 the ARM9's part, which it sees at FFFF4000; at 1000h the ARM7's, which it sees at 5000; at 3000h the
// first 512 bytes of the flash memory, and at 3200h its last.

import { assembleArm } from './arm-asm.ts';

// Reads r2 bytes of the cartridge from r0 to r1; r11 holds 04000000. The bus gives blocks of 512 bytes; what of the
// last one is too much goes nowhere.
const READ = `
read:
      ADD r10, r11, #$100
      MOV r3, #$8000
      STRH r3, [r10, #$A0]
      ADD r9, r11, #$100000
read_block:
      CMP r2, #0
      BXLE lr
      ; The command 00, the address with its highest byte first, 000000.
      MOV r3, r0, LSR #24
      MOV r3, r3, LSL #8
      MOV r4, r0, LSR #16
      AND r4, r4, #$FF
      ORR r3, r3, r4, LSL #16
      MOV r4, r0, LSR #8
      AND r4, r4, #$FF
      ORR r3, r3, r4, LSL #24
      STR r3, [r10, #$A8]
      AND r3, r0, #$FF
      STR r3, [r10, #$AC]
      MOV r3, #$A1000000
      STR r3, [r10, #$A4]
read_word:
      LDR r3, [r10, #$A4]
      TST r3, #$800000
      BEQ read_more
      LDR r4, [r9, #$10]
      CMP r2, #0
      STRGT r4, [r1], #4
      SUB r2, r2, #4
read_more:
      TST r3, #$80000000
      BNE read_word
      ADD r0, r0, #$200
      B read_block
`;

const NINE = `
      MOV r11, #$4000000
      LDR r0, =$0300000A              ; its fast memories: 16 KiB for data at 03000000, 32 KiB from 0 on for instructions
      .word $EE090F11
      MOV r0, #$20
      .word $EE090F31
      LDR r0, =$00052078
      .word $EE010F10
      MOV r0, #3                      ; the shared work memory is the ARM7's
      STRB r0, [r11, #$247]
      LDR r0, =$820F                  ; the picture's parts are on
      STR r0, [r11, #$304]
      MOV r0, #$6000                  ; the cartridge is the ARM9's
      STR r0, [r11, #$204]

      MOV r0, #0
      LDR r1, =$027FFE00
      MOV r2, #$170
      BL read
      LDR r8, =$027FFE00
      LDR r0, [r8, #$20]
      LDR r1, [r8, #$28]
      LDR r2, [r8, #$2C]
      BL read

      MOV r0, #$E800                  ; and now the ARM7's
      ORR r0, r0, #$80
      STR r0, [r11, #$204]
      MOV r0, #$100
      STR r0, [r11, #$180]
nine_waits:
      LDR r0, [r11, #$180]
      AND r0, r0, #15
      CMP r0, #1
      BNE nine_waits

      MOV r0, #1
      STRB r0, [r11, #$300]
      LDR r0, =$03003F80
      MOV r1, #$D2
      MSR CPSR, r1
      MOV sp, r0
      MOV r1, #$D3
      MSR CPSR, r1
      ADD sp, r0, #$40
      MOV r1, #$DF
      MSR CPSR, r1
      LDR sp, =$03002F7C
      LDR lr, [r8, #$24]
      MOV r0, #0
      STR r0, [r11, #$180]
      B go
      .pool
${READ}
go:
      MOV r12, lr
      MOV r0, #0
      MOV r1, #0
      MOV r2, #0
      MOV r3, #0
      MOV r4, #0
      MOV r5, #0
      MOV r6, #0
      MOV r7, #0
      MOV r8, #0
      MOV r9, #0
      MOV r10, #0
      MOV r11, #0
      BX lr
      .pool
`;

const SEVEN = `
      MOV r11, #$4000000
      MOV r0, #1
      STR r0, [r11, #$304]
seven_waits:
      LDR r0, [r11, #$180]
      AND r0, r0, #15
      CMP r0, #1
      BNE seven_waits
      LDR r8, =$027FFE00
      LDR r0, [r8, #$30]
      LDR r1, [r8, #$38]
      LDR r2, [r8, #$3C]
      BL read

      ; The cartridge's number, by the command 90.
      MOV r0, #$90
      STR r0, [r10, #$A8]
      MOV r0, #0
      STR r0, [r10, #$AC]
      MOV r0, #$A7000000
      STR r0, [r10, #$A4]
number:
      LDR r0, [r10, #$A4]
      TST r0, #$800000
      BEQ number
      LDR r0, [r9, #$10]
      LDR r7, =$027FF800
      STR r0, [r7]
      STR r0, [r7, #4]
      LDR r6, =$027FFC00
      STR r0, [r6]
      STR r0, [r6, #4]
      LDR r1, =$15E                   ; the header's checksum and that of the ARM9's first part
      LDRH r0, [r8, r1]
      STRH r0, [r7, #8]
      STRH r0, [r6, #8]
      LDRH r0, [r8, #$6C]
      STRH r0, [r7, #10]
      STRH r0, [r6, #10]
      LDR r0, =$5835                  ; the checksum of the ROM that programs expect
      STRH r0, [r7, #$50]
      STRH r0, [r6, #$10]
      MOV r0, #7
      STR r0, [r7, #$80]
      MOV r0, #6
      STR r0, [r7, #$84]
      MOV r0, #1                      ; started from the cartridge
      STRH r0, [r6, #$40]
      ; The settings: 70h bytes.
      ADD r1, r6, #$80
      LDR r2, =$7200                  ; 3200h of this program
      MOV r3, #$70
settings:
      LDR r0, [r2], #4
      STR r0, [r1], #4
      SUBS r3, r3, #4
      BNE settings

      MOV r0, #$8000
      ADD r1, r11, #$100
      STRH r0, [r1, #$34]
      MOV r0, #$200
      ADD r1, r11, #$500
      STR r0, [r1, #4]
      MOV r0, #1
      STRB r0, [r11, #$300]
      LDR r0, =$0380FF80
      MOV r1, #$D2
      MSR CPSR, r1
      MOV sp, r0
      MOV r1, #$D3
      MSR CPSR, r1
      ADD sp, r0, #$40
      MOV r1, #$DF
      MSR CPSR, r1
      LDR sp, =$0380FD80
      LDR lr, [r8, #$34]
      MOV r0, #$100
      STR r0, [r11, #$180]
seven_waits_again:
      LDR r0, [r11, #$180]
      TST r0, #15
      BNE seven_waits_again
      STR r0, [r11, #$180]
      B go
      .pool
${READ}
go:
      MOV r12, lr
      MOV r0, #0
      MOV r1, #0
      MOV r2, #0
      MOV r3, #0
      MOV r4, #0
      MOV r5, #0
      MOV r6, #0
      MOV r7, #0
      MOV r8, #0
      MOV r9, #0
      MOV r10, #0
      MOV r11, #0
      BX lr
      .pool
`;

// CRC-16 as the console computes it: polynomial A001h, the lowest bit first.
export function crc16(bytes: Uint8Array, from = 0xffff): number {
  let crc = from;
  for (const b of bytes) {
    crc ^= b;
    for (let k = 0; k < 8; k++) crc = crc & 1 ? (crc >> 1) ^ 0xa001 : crc >> 1;
  }
  return crc;
}

// The first 512 bytes of the flash memory: where the settings are, and the wireless network's part, which says nothing.
function firstPart(): Uint8Array {
  const out = new Uint8Array(512);
  out.set([0x55, 0x47, 0x4d, 0x20], 8); // "UGM "
  out[0x1d] = 0xff; // a Nintendo DS
  const at = 0x3fe00 >> 3;
  out.set([at & 0xff, at >> 8], 0x20);
  out.set([0x38, 0x01], 0x2c); // the length of the wireless network's part
  out.set([0x00, 0x09, 0xbf, 0x00, 0x00, 0x01], 0x36); // its address
  out.set([0xfe, 0x3f], 0x3c); // the channels that it may use
  const crc = crc16(out.subarray(0x2c, 0x2c + 0x138), 0);
  out.set([crc & 0xff, crc >> 8], 0x2a);
  return out;
}

// The settings, 256 bytes: who the console belongs to, its language, and how the stylus's places read.
function settings(count: number): Uint8Array {
  const out = new Uint8Array(256).fill(0xff);
  const v = new DataView(out.buffer);
  out.fill(0, 0, 0x70);
  v.setUint16(0, 5, true);
  out.set([11, 1, 1], 2); // a colour, a birthday
  const text = (at: number, words: string, length: number): void => {
    for (let k = 0; k < words.length; k++) v.setUint16(at + 2 * k, words.charCodeAt(k), true);
    v.setUint16(length, words.length, true);
  };
  text(6, 'Player', 0x1a);
  text(0x1c, 'Hello', 0x50);
  // Pixel x reads as 16 x + 8: the pixels 32 and 224 across, 32 and 160 down, which the settings count from 1.
  for (const [at, x, y] of [[0x58, 32, 32], [0x5e, 224, 160]]) {
    v.setUint16(at, 16 * x + 8, true);
    v.setUint16(at + 2, 16 * y + 8, true);
    out.set([x + 1, y + 1], at + 4);
  }
  v.setUint16(0x64, 0xfc01, true); // English; the settings have been made
  v.setUint16(0x70, count, true);
  v.setUint16(0x72, crc16(out.subarray(0, 0x70)), true);
  return out;
}

export function startRom(): Uint8Array {
  const out = new Uint8Array(0x4000);
  out.set(assembleArm(NINE, 0xffff4000, 0x1000), 0);
  out.set(assembleArm(SEVEN, 0x5000, 0x1000), 0x1000);
  out.set(firstPart(), 0x3000);
  out.set(settings(0), 0x3200);
  out.set(settings(1), 0x3300);
  return out;
}
