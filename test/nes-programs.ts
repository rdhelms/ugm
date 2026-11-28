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
// background palette 0 = $0F $16 $2A $12; sprite 0 (tile 1, sprite palette 0 colour 1 = $30) is at X = 50,
// Y = 99 (drawn on lines 100..107). With NMI enabled, the NMI handler counts NMIs in $11 and reads controller 1
// into $13. The main loop waits for sprite 0 hit and then sets $12 to 1.
export const PICTURE = `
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
  LDA #0
  STA OAMADDR
  LDA #2
  STA OAMDMA
  ; scroll 0, 0; show everything; NMI on
  LDA #0
  STA PPUSCROLL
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

// An NROM file holding `source` assembled at $8000..$FFFF, with the CHR of solidTiles().
export function nrom(source: string): Uint8Array {
  return ines(image(assemble(source), 0x8000, 0x10000), solidTiles());
}
