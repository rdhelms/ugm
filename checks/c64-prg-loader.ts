// UGM's loader cartridge for the Commodore 64 (machines/c64, root c64 with CART = 4), under UGM's licence: the first
// 8 KiB bank of a cartridge whose banks are chosen by writes of I/O 1 (c64_cartridge, kind 4), which runs a program
// file (.prg) that the setup places in the banks after it. The program file starts at the cartridge's offset 8192
// (bank 1) and runs on through the banks; its length in bytes, the two bytes of its load address included, is at the
// cartridge's offsets 9 and 10 (LENGTH_AT), least significant byte first.
//
// The KERNAL starts the cartridge by its CBM80 signature. The loader then does what the KERNAL's own start does
// (IOINIT, RAMTAS, RESTOR, CINT), points the KERNAL's CHRIN vector (IBASIN, $0324) at itself, and starts BASIC (its cold
// start, through $A000). At BASIC's first CHRIN, at the READY prompt, the loader:
// - puts back the CHRIN vector, and copies two routines into the cassette buffer ($033C), which run there, out of the
//   cartridge's way: one reads the program's load address, its first two bytes, from bank 1;
// - puts in the keyboard buffer RUN and RETURN when the program loads at $0801 (BASIC's start), else SYS, the load
//   address in decimal, and RETURN;
// - runs the other routine, which copies the program's other bytes, bank by bank, to its load address, turns the
//   cartridge off (a write of $80 to I/O 1), sets BASIC's end of program (VARTAB, $2D) and the KERNAL's end of load
//   ($AE) to the address after the program's last byte, as the KERNAL's LOAD leaves them, sets the top of BASIC's
//   memory (MEMSIZ, $37) and the KERNAL's (MEMSIZ, $0283) to $A000, which the cartridge had held at $8000, and goes on
//   with BASIC's CHRIN, with the X and Y that it was called with, which takes the line from the keyboard buffer.

import { assemble, image } from '../test/asm6502.ts';

export const LENGTH_AT = 9;
export const PROGRAM_AT = 8192;

export function prgLoader(): Uint8Array {
  // The routines that run from the cassette buffer: `read` reads the load address from bank 1 and returns with bank 0
  // chosen again; `copy` copies the program.
  const ram = assemble(`
.org $033C
read: LDA #1
 STA $DE00
 LDA $8000
 STA $AE
 LDA $8001
 STA $AF
 LDA #0
 STA $DE00
 RTS
copy: SEI
 LDA #1
 STA $02
 STA $DE00
 LDA #$02
 STA $FB
 LDA #$80
 STA $FC
 LDY #0
 LDA $FD
 ORA $FE
 BEQ finish
loop: LDA ($FB),Y
 STA ($AE),Y
 INC $AE
 BNE c1
 INC $AF
c1: INC $FB
 BNE c2
 INC $FC
 LDA $FC
 CMP #$A0
 BNE c2
 LDA #$80
 STA $FC
 INC $02
 LDA $02
 STA $DE00
c2: LDA $FD
 BNE c3
 DEC $FE
c3: DEC $FD
 LDA $FD
 ORA $FE
 BNE loop
finish: LDA #$80
 STA $DE00
 LDA $AE
 STA $2D
 LDA $AF
 STA $2E
 LDA #$00
 STA $37
 STA $0283
 LDA #$A0
 STA $38
 STA $0284
 LDX $0336
 LDY $0337
 CLI
 JMP ($0324)
`);
  const routine = image(ram, 0x033c, Math.max(...ram.bytes.keys()) + 1);
  if (routine.length > 0x03fc - 0x033c) throw new Error(`the routines have ${routine.length} bytes, more than the cassette buffer's 192`);
  const a = assemble(`
IBASIN = $0324
SAVED = $0334
KEYD = $0277
NDX = $C6
READ = $033C
COPY = $033C + ${ram.labels.get('copy')! - 0x033c}
.org $8000
 .word cold, cold
 .byte $C3, $C2, $CD, $38, $30
length: .word 0
cold: SEI
 LDX #$FF
 TXS
 CLD
 JSR $FF84
 JSR $FF87
 JSR $FF8A
 JSR $FF81
 LDA IBASIN
 STA SAVED
 LDA IBASIN+1
 STA SAVED+1
 LDA #<hook
 STA IBASIN
 LDA #>hook
 STA IBASIN+1
 CLI
 JMP ($A000)
hook: SEI
 STX $0336
 STY $0337
 LDA SAVED
 STA IBASIN
 LDA SAVED+1
 STA IBASIN+1
 LDX #0
place: LDA routine,X
 STA $033C,X
 INX
 CPX #${routine.length}
 BNE place
 JSR READ
; The command: RUN, or SYS and the load address in decimal (its digits by repeated subtraction of 10000, 1000, 100,
; 10 and 1, without leading zeros).
 LDX #0
 LDA $AE
 CMP #$01
 BNE sys
 LDA $AF
 CMP #$08
 BNE sys
run: LDA run_text,X
 STA KEYD,X
 INX
 CPX #4
 BNE run
 BEQ command_done
sys: LDA #$53
 STA KEYD
 LDA #$59
 STA KEYD+1
 LDA #$53
 STA KEYD+2
 LDX #3
 LDA $AE
 STA $FB
 LDA $AF
 STA $FC
 LDY #0
digit: LDA #0
 STA $FF
sub: LDA $FB
 SEC
 SBC tens_lo,Y
 PHA
 LDA $FC
 SBC tens_hi,Y
 BCC no
 STA $FC
 PLA
 STA $FB
 INC $FF
 JMP sub
no: PLA
 LDA $FF
 BNE emit
 CPX #4
 BCC skip
emit: ORA #$30
 STA KEYD,X
 INX
skip: INY
 CPY #5
 BNE digit
 LDA #13
 STA KEYD,X
 INX
command_done: STX NDX
; The count: the length less the two bytes of the load address.
 LDA length
 SEC
 SBC #2
 STA $FD
 LDA length+1
 SBC #0
 STA $FE
 JMP COPY
run_text: .byte $52, $55, $4E, 13
tens_lo: .byte <10000, <1000, <100, <10, <1
tens_hi: .byte >10000, >1000, >100, >10, >1
routine: .byte ${[...routine].join(', ')}
`);
  return image(a, 0x8000, 0xa000, 0xff);
}
