// UGM's program disk for the Atari 8-bit computers (machines/atari8bit), under UGM's licence: the start of a disk image
// (.atr) that starts the computer and runs a program file (.xex), which the setup places after it. The image's sectors
// 1 to BOOT_SECTORS hold the loader, which the computer's start-up ROM reads and calls; the program file starts at
// sector BOOT_SECTORS + 1. Its length in bytes is at LENGTH_AT, 3 bytes, least significant byte first.
//
// A program file is a list of parts: $FF $FF (which the first must have), the address of the part's first byte and of
// its last, and its bytes. After each part the loader calls the address at INITAD ($02E2), when the part has set one, and
// after the last it goes to the address at RUNAD ($02E0), or, when no part has set it, to the first part's first byte.
//
// The loader turns BASIC and the screen's DMA off and reads the disk with the serial port itself, at the faster rate that
// machines/atari8bit/siodisk.ugm describes: two times 7 cycles a bit, AUDF3 = AUDF4 = 0. A command that gets no answer is sent again:
// the drive then listens at the other rate. Its variables are in its own memory, $0700 to $097F, so that a program can
// have the whole of page 0 from $80 on.

import { assemble, image } from '../test/asm6502.ts';

const BOOT_SECTORS = 5;
const HEADER = 16;
export const LENGTH_AT = HEADER + 9;
export const PROGRAM_AT = HEADER + BOOT_SECTORS * 128;
export const DISK_BYTES = 737296; // the size of machines/atari8bit/siodisk.ugm's image

export function programDisk(): Uint8Array {
  const a = assemble(`
RUNAD = $02E0
INITAD = $02E2
BUFFER = $0400
.org $0700
 .byte 0, ${BOOT_SECTORS}
 .word $0700, start
start: JMP begin
length: .byte 0, 0, 0
left: .byte 0, 0, 0
end: .byte 0, 0
sector: .byte 0, 0
index: .byte 0
sum: .byte 0
byte: .byte 0
first: .byte 0, 0
begin: LDA $D301
 ORA #2
 STA $D301
 LDA #0
 STA $022F
 STA RUNAD
 STA RUNAD+1
 STA first
 STA first+1
 LDA length
 STA left
 LDA length+1
 STA left+1
 LDA length+2
 STA left+2
 LDA #${BOOT_SECTORS}
 STA sector
 LDA #0
 STA sector+1
 LDA #$80
 STA index
part: JSR get
 BCS over
 STA store+1
 JSR get
 BCS over
 STA store+2
 AND store+1
 CMP #$FF
 BEQ part
 JSR get
 STA end
 JSR get
 STA end+1
 LDA first
 ORA first+1
 BNE known
 LDA store+1
 STA first
 LDA store+2
 STA first+1
known: LDA #<nothing
 STA INITAD
 LDA #>nothing
 STA INITAD+1
fill: JSR get
 BCS over
store: STA $FFFF
 LDA store+1
 CMP end
 BNE more
 LDA store+2
 CMP end+1
 BEQ filled
more: INC store+1
 BNE fill
 INC store+2
 JMP fill
filled: LDA INITAD
 CMP #<nothing
 BNE init
 LDA INITAD+1
 CMP #>nothing
 BEQ part
init: JSR ready
 JSR call
 LDA #0
 STA $022F
 JMP part
call: JMP (INITAD)
nothing: RTS
over: JSR ready
 LDA RUNAD
 ORA RUNAD+1
 BEQ from_first
 JMP (RUNAD)
from_first: JMP (first)
; The computer as its start-up ROM leaves it: the screen's DMA is on, and has been for a frame.
ready: LDA #$22
 STA $022F
 LDX #2
frame: LDA $14
same: CMP $14
 BEQ same
 DEX
 BNE frame
 RTS
; The program's next byte, or carry when there is none.
get: LDA left
 ORA left+1
 ORA left+2
 SEC
 BEQ got
 LDA left
 BNE low
 LDA left+1
 BNE middle
 DEC left+2
middle: DEC left+1
low: DEC left
 LDX index
 BPL have
 INC sector
 BNE read_it
 INC sector+1
read_it: JSR read
 LDX #0
have: LDA BUFFER,X
 INX
 STX index
 CLC
got: RTS
; Reads the sector: the command frame, then "A", "C", 128 bytes and their checksum.
read: SEI
 LDA #0
 STA $D40E
 STA $D400
 STA $D204
 STA $D206
 STA $D205
 LDA #$A0
 STA $D207
 LDA #$28
 STA $D208
again: LDA #$23
 STA $D20F
 STA $D209
 LDA #$34
 STA $D303
 LDX #0
 STX sum
pause: DEX
 BNE pause
 LDX #0
send: LDA command,X
 CPX #2
 BNE s1
 LDA sector
s1: CPX #3
 BNE s2
 LDA sector+1
s2: CPX #4
 BNE s3
 LDA sum
s3: PHA
 CLC
 ADC sum
 ADC #0
 STA sum
 LDA #0
 STA $D20E
 LDA #$10
 STA $D20E
 PLA
 STA $D20D
sent: LDA $D20E
 AND #$10
 BNE sent
 INX
 CPX #5
 BNE send
empty: LDA $D20E
 AND #8
 BNE empty
 LDA #$13
 STA $D20F
 LDA #$3C
 STA $D303
 STA $D20A
 JSR take
 BCS retry
 CMP #$41
 BNE retry
 JSR take
 BCS retry
 CMP #$43
 BNE retry
 LDX #0
 STX sum
data: JSR take
 BCS retry
 STA BUFFER,X
 CLC
 ADC sum
 ADC #0
 STA sum
 INX
 BPL data
 JSR take
 BCS retry
 CMP sum
 BNE retry
 LDA #$C0
 STA $10
 STA $D20E
 LDA #$40
 STA $D40E
 CLI
 RTS
retry: JMP again
command: .byte $31, $52
; A byte from the serial port, or carry when none comes in about 10 ms.
take: LDA #0
 STA $D20E
 LDA #$20
 STA $D20E
 STA byte
 LDY #0
wait: LDA $D20E
 AND #$20
 BEQ here
 INY
 BNE wait
 DEC byte
 BNE wait
 SEC
 RTS
here: LDA $D20D
 CLC
 RTS
`);
  const code = image(a, 0x700, Math.max(...a.bytes.keys()) + 1);
  if (code.length > BOOT_SECTORS * 128) throw new Error(`the loader has ${code.length} bytes, more than ${BOOT_SECTORS} sectors hold`);
  const out = new Uint8Array(PROGRAM_AT);
  const paragraphs = (DISK_BYTES - HEADER) / 16;
  out.set([0x96, 0x02, paragraphs & 255, (paragraphs >> 8) & 255, 128, 0, paragraphs >> 16]);
  out.set(code, HEADER);
  return out;
}

// A disk that holds `program`, as the setup makes it.
export function diskOf(program: Uint8Array): Uint8Array {
  const out = new Uint8Array(PROGRAM_AT + Math.ceil(program.length / 128) * 128);
  out.set(programDisk());
  out.set(program, PROGRAM_AT);
  for (let i = 0; i < 3; i++) out[LENGTH_AT + i] = (program.length >> (8 * i)) & 255;
  return out;
}
