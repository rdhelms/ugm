// UGM's own start-up program for the Atari Lynx, in the place of Atari's ROM, under UGM's licence. It starts programs
// in the format of the Lynx's development tools (.o files, which begin with a jump over their header, 80 08, and have
// BS93 at their sixth byte): it reads the program from the cartridge connector, 256 bytes to a page, starts the display,
// and runs it. It does not start the cartridges that were sold: their first program is enciphered, and only Atari's ROM
// deciphers it. With no program it shows a red screen.

import { assemble65816 } from './asm65816.ts';

const SOURCE = `
dest  = $00                        ; where the next byte goes
count = $02                        ; the bytes that are left
page  = $04
head  = $06                        ; the header: 80 08, the load address and the size, high byte first, BS93

      .a8
      .i8
      .org $fe00
reset:
      SEI
      CLD
      LDX #$ff
      TXS
      LDA #$02                     ; the line of the cartridge's address is an output; the console stays on
      STA $fd8a
      STA $fd87
      JSR select
      LDX #0
header:
      LDA $fcb2
      STA head,X
      INX
      CPX #10
      BNE header
      LDX #3
known:
      LDA head+6,X
      CMP magic,X
      BNE none
      DEX
      BPL known

      LDA head+3
      STA dest
      TAY
      LDA head+2
      STA dest+1
      CPY #0                       ; the RTS at the end goes there
      BNE low
      DEC A
low:  PHA
      DEY
      PHY
      SEC                          ; the size counts the header
      LDA head+5
      SBC #10
      STA count
      LDA head+4
      SBC #0
      STA count+1

      LDY #10
copy: LDA $fcb2
      STA (dest)
      INC dest
      BNE same
      INC dest+1
same: LDA count
      BNE less
      DEC count+1
less: DEC count
      LDA count
      ORA count+1
      BEQ done
      INY
      BNE copy
      INC page
      JSR select
      BRA copy

done: LDX #15
clear:
      STZ dest,X
      DEX
      BPL clear
      JSR display
      RTS

none: JSR display
      LDA #$0f
      STA $fdb0
stop: BRA stop

; Black pens, and lines of 159 microseconds, 105 of them in a picture.
display:
      LDX #31
pens: STZ $fda0,X
      DEX
      BPL pens
      LDA #158
      STA $fd00
      LDA #$18
      STA $fd01
      LDA #104
      STA $fd08
      LDA #$1f
      STA $fd09
      LDA #41
      STA $fd93
      LDA #$0d
      STA $fd92
      RTS

; The page goes to the cartridge a bit at a time, the highest first.
select:
      LDA page
      LDX #8
bit:  ASL A
      PHA
      LDA #0
      ROL A
      ASL A
      STA $fd8b
      LDA #3
      STA $fd87
      LDA #2
      STA $fd87
      PLA
      DEX
      BNE bit
      RTS

magic: .byte $42, $53, $39, $33
back: RTI

      .org $fffa
      .word back, reset, back
`;

// The 512 bytes.
export function lynxBoot(): Uint8Array {
  const rom = new Uint8Array(512);
  for (const [at, b] of assemble65816(SOURCE).bytes) rom[at - 0xfe00] = b;
  return rom;
}

// A program in the format of the Lynx's development tools, from its source, which begins at .org 0200.
export function program(source: string): Uint8Array {
  const { bytes } = assemble65816(`      .a8\n      .i8\n${source}`);
  const size = Math.max(...bytes.keys()) + 1 - 0x200 + 10;
  const file = new Uint8Array(size);
  file.set([0x80, 0x08, 0x02, 0x00, size >> 8, size & 0xff, 0x42, 0x53, 0x39, 0x33]);
  for (const [at, b] of bytes) file[at - 0x200 + 10] = b;
  return file;
}
