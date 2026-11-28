// Test programs for machines/nes, written for this project. Each builds an iNES file in memory at test time.

import { assemble, image, ines } from './asm6502.ts';

// CHR for a test: tile n (n = 0..3) has every pixel of value n.
export function solidTiles(): Uint8Array {
  const chr = new Uint8Array(8192);
  for (let tile = 0; tile < 4; tile++) {
    for (let row = 0; row < 8; row++) {
      chr[tile * 16 + row] = tile & 1 ? 0xff : 0x00;
      chr[tile * 16 + 8 + row] = tile & 2 ? 0xff : 0x00;
    }
  }
  return chr;
}

const COMMON = `
PPUCTRL = $2000
PPUMASK = $2001
PPUSTATUS = $2002
OAMADDR = $2003
PPUSCROLL = $2005
PPUADDR = $2006
PPUDATA = $2007
OAMDMA = $4014
JOY1 = $4016
`;

// The picture program. The background columns of tiles cycle through tiles 0..3 (tile = column & 3) with
// background palette 0 = $0F $16 $2A $12, scrolled by (scrollX, scrollY); sprite 0 (tile 1, sprite palette 0
// colour 1 = $30) is at X = 50, Y = 99 (drawn on lines 100..107), and sprites 1..9 (tile 0, transparent) share
// line 150. With NMI enabled, the NMI handler counts NMIs in $11 and reads controller 1 into $13. The main loop
// waits for sprite 0 hit and sets $12 to 1, then waits for the sprite overflow flag and sets $14 to 1.
export const picture = (scrollX = 0, scrollY = 0) => `
${COMMON}
nmis = $11
hit = $12
pad = $13
  .org $8000
reset:
  SEI
  CLD
  LDX #$FF
  TXS
  LDA #0
  STA PPUCTRL
  STA PPUMASK
wait1:
  BIT PPUSTATUS
  BPL wait1
wait2:
  BIT PPUSTATUS
  BPL wait2
  ; palette
  LDA #$3F
  STA PPUADDR
  LDA #$00
  STA PPUADDR
  LDX #0
palette:
  LDA colours,X
  STA PPUDATA
  INX
  CPX #32
  BNE palette
  ; nametable 0: tile = column & 3; attributes 0
  LDA #$20
  STA PPUADDR
  LDA #$00
  STA PPUADDR
  LDY #0
row:
  LDX #0
column:
  TXA
  AND #3
  STA PPUDATA
  INX
  CPX #32
  BNE column
  INY
  CPY #30
  BNE row
  LDA #0
  LDX #64
attributes:
  STA PPUDATA
  DEX
  BNE attributes
  ; OAM: sprite 0 from page 2, the others hidden below the picture
  LDX #0
  LDA #$FF
hide:
  STA $0200,X
  INX
  BNE hide
  LDA #99
  STA $0200
  LDA #1
  STA $0201
  LDA #0
  STA $0202
  LDA #50
  STA $0203
  LDX #4
crowd:
  LDA #149
  STA $0200,X
  LDA #0
  STA $0201,X
  STA $0202,X
  LDA #200
  STA $0203,X
  INX
  INX
  INX
  INX
  CPX #40
  BNE crowd
  LDA #0
  STA OAMADDR
  LDA #2
  STA OAMDMA
  ; scroll; show everything; NMI on
  LDA #${scrollX}
  STA PPUSCROLL
  LDA #${scrollY}
  STA PPUSCROLL
  LDA #%00011110
  STA PPUMASK
  LDA #%10000000
  STA PPUCTRL
wait_hit:
  BIT PPUSTATUS
  BVC wait_hit
  LDA #1
  STA hit
wait_overflow:
  LDA PPUSTATUS
  AND #$20
  BEQ wait_overflow
  LDA #1
  STA $14
forever:
  JMP forever

nmi:
  PHA
  TXA
  PHA
  INC nmis
  LDA #1
  STA JOY1
  LDA #0
  STA JOY1
  LDX #8
read_pad:
  LDA JOY1
  LSR A
  ROR pad
  DEX
  BNE read_pad
  PLA
  TAX
  PLA
  RTI

irq:
  RTI

colours:
  .byte $0F, $16, $2A, $12, $0F, $00, $00, $00, $0F, $00, $00, $00, $0F, $00, $00, $00
  .byte $0F, $30, $00, $00, $0F, $00, $00, $00, $0F, $00, $00, $00, $0F, $00, $00, $00

  .org $FFFA
  .word nmi, reset, irq
`;

// The register program (rendering stays off). Results, by address:
//   $20..$22  three $2007 reads from $2000: the stale buffer, then $11, $22
//   $23       a $2007 read of palette entry $3F01, which returns at once ($2C)
//   $24       OAM byte 2 after writing $FF ($E3: bits 4..2 do not exist)
//   $25       $2020 read back after writes with the increment of 32 ($66)
//   $26       a read of $2300 written after a $2002 read reset the write toggle ($77)
//   $27       a read of $2400, which mirrors $2000 when the header says horizontal mirroring ($55, written last)
//   $28       $2002 after the reads: bit 7 is clear once read
export const REGISTERS = `
${COMMON}
  .org $8000
reset:
  SEI
  CLD
  LDX #$FF
  TXS
wait1:
  BIT PPUSTATUS
  BPL wait1
wait2:
  BIT PPUSTATUS
  BPL wait2
  LDA #$20
  STA PPUADDR
  LDA #$00
  STA PPUADDR
  LDA #$11
  STA PPUDATA
  LDA #$22
  STA PPUDATA
  LDA #$20
  STA PPUADDR
  LDA #$00
  STA PPUADDR
  LDA PPUDATA
  STA $20
  LDA PPUDATA
  STA $21
  LDA PPUDATA
  STA $22
  LDA #$3F
  STA PPUADDR
  LDA #$01
  STA PPUADDR
  LDA #$2C
  STA PPUDATA
  LDA #$3F
  STA PPUADDR
  LDA #$01
  STA PPUADDR
  LDA PPUDATA
  STA $23
  LDA #2
  STA OAMADDR
  LDA #$FF
  STA $2004
  LDA #2
  STA OAMADDR
  LDA $2004
  STA $24
  LDA #%00000100
  STA PPUCTRL
  LDA #$20
  STA PPUADDR
  LDA #$00
  STA PPUADDR
  LDA #$55
  STA PPUDATA
  LDA #$66
  STA PPUDATA
  LDA #0
  STA PPUCTRL
  LDA #$20
  STA PPUADDR
  LDA #$20
  STA PPUADDR
  LDA PPUDATA
  LDA PPUDATA
  STA $25
  LDA #$21
  STA PPUADDR
  LDA PPUSTATUS
  LDA #$23
  STA PPUADDR
  LDA #$00
  STA PPUADDR
  LDA #$77
  STA PPUDATA
  LDA #$23
  STA PPUADDR
  LDA #$00
  STA PPUADDR
  LDA PPUDATA
  LDA PPUDATA
  STA $26
  LDA #$24
  STA PPUADDR
  LDA #$00
  STA PPUADDR
  LDA PPUDATA
  LDA PPUDATA
  STA $27
  LDA PPUSTATUS
  STA $28
  LDA #1
  STA $10
forever:
  JMP forever
nmi:
irq:
  RTI
  .org $FFFA
  .word nmi, reset, irq
`;

// An NROM file holding `source` assembled at $8000..$FFFF, with the CHR of solidTiles().
export function nrom(source: string): Uint8Array {
  return ines(image(assemble(source), 0x8000, 0x10000), solidTiles());
}
