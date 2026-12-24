// UGM's own ROMs for the Apple II (machines/apple2), under UGM's licence, which start disks without any of Apple's:
//
// - the disk's (diskRom), 256 bytes for slot 6. It reads sector 0 of track 0 to 0x0800, with as many of the sectors after it as that
//   sector's first byte says, and jumps to 0x0801. What a disk's own loader may use of it is as "Beneath Apple DOS" (Worth
//   and Lechner, 1981, chapter 8) tells: 0xC65C reads the sector that 0x3D numbers, of the track that 0x41 does, to where 0x26
//   and 0x27 point, and leaves the track in 0x40; X and 0x2B hold 0x60, and the table that decodes a disk's bytes is at 0x02D6 + the byte.
// - the computer's (computerRom), 16 KB from 0xC000 on: the start from the disk, and the routines for text, low resolution, the
//   keyboard, sound and moves that the "Apple II Reference Manual" (Apple, 1979, appendix B) lists, at the addresses and with the
//   effects that it gives. An address that has none returns at once. There is no BASIC, no machine-language monitor, and
//   nothing for 80 columns; a disk that starts BASIC is told so on the screen.
// - the characters (plusCharacters, eCharacters), whose dots are those of Bedstead's glyphs (CC0-1.0, see
//   machines/apple2/about.json), as machines/saa5050 has them, with 7 lines for a letter and one below; the signs that teletext
//   lacks, and g, j, p, q and y, are UGM's.
//
// None of it is made from Apple's ROMs or their listings.

import { assemble, image } from '../test/asm6502.ts';
import type { Session } from '../src/host.ts';

export const APPLE2_FILES = ['machines/apple2/apple2.ugm', 'machines/disk-ii/disk-ii.ugm', 'machines/mos6502/mos6502.ugm'];
// The numbers of some keys in the input `keys` (APPLE_KEYMAP).
export const KEY = { escape: 0, y: 19, a: 27, return: 38, space: 49, left: 51, shift: 56, control: 57, capitals: 58, open: 59, solid: 60, reset: 61 };

const DISK = `
.org $C600
        LDX #$20                ; these eight bytes tell that this is a disk's ROM
        LDY #$00
        LDX #$03
        STX $3C
        LDX #$16                ; the table: the codes have two 1s side by side in bits 0 to 6, and at most one pair of 0s
code:   TXA
        ASL A
        STA $3C
        TXA
        BIT $3C
        BEQ next
        ORA $3C
        EOR #$FF
        AND #$7E
        STA $3C
        SEC
        SBC #1
        AND $3C
        BNE next
        TYA
        STA $0356,X
        INY
next:   INX
        BPL code
        JMP home
header: LDX #3                  ; the volume, the track and the sector to 0x3C, 0x3B and 0x3A, each in two bytes
pair:   JSR byte
        SEC
        ROL A
        STA $2C
        JSR byte
        AND $2C
        STA $39,X
        DEX
        BNE pair
        EOR $3D
        BNE sector
        LDA $3B
        STA $40
        EOR $41
        BNE sector
        DEC $2D
        BNE seek
byte:   LDA $C0EC
        BPL byte
        RTS
.org $C65C
sector: LDA #0                  ; bit 7 is 1 once the sector's header has passed
        STA $2D
seek:   JSR byte
mark:   CMP #$D5
        BNE seek
        JSR byte
        CMP #$AA
        BNE mark
        JSR byte
        CMP #$96
        BEQ header
        ASL $2D
        BCC sector
        EOR #$AD
        BNE sector
        LDX #$55
low:    LDY $C0EC
        BPL low
        EOR $02D6,Y
        STA $0300,X
        DEX
        BPL low
        LDY #0
high:   LDX $C0EC
        BPL high
        EOR $02D6,X
        STA ($26),Y
        INY
        BNE high
check:  LDX $C0EC
        BPL check
        EOR $02D6,X
        BNE sector
again:  LDX #$55
join:   LDA ($26),Y
        LSR $0300,X
        ROL A
        LSR $0300,X
        ROL A
        STA ($26),Y
        INY
        BEQ done
        DEX
        BPL join
        BMI again
done:   INC $27
        INC $3D
        LDX #$60
        LDA $3D
        CMP $0800
        BCC sector
        JMP $0801
home:   LDA $C0EE               ; reading, drive 1, its motor on
        LDA $C0EC
        LDA $C0EA
        LDA $C0E9
        LDX #$60
        STX $2B
        LDY #79                 ; 80 half tracks outwards, 20 ms each, end at track 0
out:    TYA
        AND #3
        ASL A
        TAX
        LDA $C0E1,X
        LDA #86
        JSR $FCA8
        LDA $C0E0,X
        DEY
        BPL out
        STX $41                 ; X is 0
        STX $3D
        STX $26
        LDA #$08
        STA $27
        JMP sector
`;

export const diskRom = (): Uint8Array => image(assemble(DISK), 0xC600, 0xC700, 0);

// The start of the 40 characters of each line of text, by its number.
const ROW = Array.from({ length: 24 }, (_, r) => 0x400 + (r & 7) * 0x80 + (r >> 3) * 40);

// The 24 lines of 40 characters that the memory for text holds, without the spaces at their ends.
export function screenText(s: Session): string[] {
  const ram = s.machine.memSlot('ram');
  const sign = (code: number): string => String.fromCharCode((code & 0x60) === 0 ? (code & 0x1f) + 0x40 : code & 0x7f);
  return ROW.map((at) => Array.from({ length: 40 }, (_, k) => sign(Number(s.machine.memValue(ram, at + k)))).join('').trimEnd());
}

const COMPUTER = `
left = $20
width = $21
top = $22
bottom = $23
column = $24
row = $25
lores = $26
base = $28
from = $2A
right = $2C
under = $2D
mask = $2E
colour = $30
inverse = $32
prompt = $33
output = $36
input = $38
a1 = $3C
a2 = $3E
a4 = $42
random = $4E
line = $0200

; Whatever has no address of its own. At 0xE000 and 0xE003 a disk starts the BASIC that a computer's ROM has there.
.org $E000
        JMP basic
        JMP basic
basic:  JSR $FC58
        LDX #0
basic1: LDA needs,X
        BEQ basic2
        JSR $FDED
        INX
        BNE basic1
basic2: JMP basic2
needs:  .byte ${[...'THIS DISK NEEDS THE BASIC OF APPLE\'S ROM'].map((c) => c.charCodeAt(0) | 0x80).join(', ')}, 0
blank:  STY under
        LDY #39
blank1: LDA #0
        STA colour
        PHA
        STY $2F
        JSR down
        LDY $2F
        PLA
        DEY
        BPL blank1
        RTS
setcol: AND #$0F
        STA colour
        ASL A
        ASL A
        ASL A
        ASL A
        ORA colour
        STA colour
        RTS
dots:   STX lores               ; the line of text whose bytes hold two rows of dots
        TAX
        LDA rowhigh,X
        STA lores+1
        LDA rowlow,X
        LDX lores
        STA lores
        RTS
place:  LSR A
        PHP
        JSR dots
        LDA #$0F
        PLP
        BCC place1
        LDA #$F0
place1: STA mask
        RTS
plot:   PHA                     ; the dot at row A, column Y
        JSR place
        LDA (lores),Y
        EOR colour
        AND mask
        EOR (lores),Y
        STA (lores),Y
        PLA
        RTS
across: JSR plot                ; from column Y to the one in 0x2C
        CPY right
        BCS across1
        INY
        BCC across
across1: RTS
down:   JSR plot                ; from row A to the one in 0x2D
        CMP under
        BCS across1
        ADC #1
        BCC down
dot:    LSR A                   ; the colour of the dot at row A, column Y
        PHP
        JSR dots
        LDA (lores),Y
        PLP
        BCC dot1
        LSR A
        LSR A
        LSR A
        LSR A
dot1:   AND #$0F
        RTS

reset:  CLD
        JSR $FE84
        JSR $FB2F
        JSR $FE93
        JSR $FE89
        BIT $C010
        LDA $03F3
        EOR #$A5
        CMP $03F4
        BNE cold
        JMP ($03F2)
cold:   JSR $FC58
        LDX #0
title:  LDA words,X
        BEQ titled
        JSR $FDED
        INX
        BNE title
titled: JMP $C600
irq:    STA $45
        PLA
        PHA
        AND #$10
        BNE break
        JMP ($03FE)
break:  PLP
        PLA
        STA $3A
        PLA
        STA $3B
        JMP ($03F0)
words:  .byte ${[...'UGM: PUT IN A DISK THAT STARTS BY ITSELF'].map((c) => c.charCodeAt(0) | 0x80).join(', ')}, 0
rowlow: .byte ${ROW.map((a) => a & 255).join(', ')}
rowhigh: .byte ${ROW.map((a) => a >> 8).join(', ')}

window1: STA top
        LDA #0
        STA left
        LDA #40
        STA width
        LDA #24
        STA bottom
        LDA #23
        JMP $FB5B
lineof: JSR $FBC1
        CLC
        LDA base
        ADC left
        STA base
        RTS
shown:  CMP #$A0
        BCS advance0
        TAY
        BPL advance0
        CMP #$8D
        BEQ return
        CMP #$8A
        BEQ feed
        CMP #$88
        BEQ back
        JMP $FBD9
advance0: LDY column
        STA (base),Y
advance: INC column
        LDA column
        CMP width
        BCS return
        RTS
return: LDA #0
        STA column
feed:   INC row
        LDA row
        CMP bottom
        BCC lineof
        DEC row
        JMP scroll
back:   DEC column
        BPL back1
        LDA width
        STA column
        DEC column
up:     LDA top
        CMP row
        BCS back1
        DEC row
        JMP $FC22
back1:  RTS
scroll: LDA top
        PHA
        JSR lineof
scroll1: LDA base
        STA from
        LDA base+1
        STA from+1
        PLA
        CLC
        ADC #1
        CMP bottom
        BCS scroll3
        PHA
        JSR lineof
        LDY width
scroll2: DEY
        LDA (base),Y
        STA (from),Y
        TYA
        BNE scroll2
        BEQ scroll1
scroll3: LDY #0
        JSR $FC9E
        JMP $FC22
homed:  LDA top
        STA row
        LDA #0
        STA column
clearon: LDY column             ; from the cursor to the end of the window
        LDA row
clear1: PHA
        JSR lineof
        JSR $FC9E
        LDY #0
        PLA
        CLC
        ADC #1
        CMP bottom
        BCC clear1
        JMP $FC22

key:    INC random
        BNE key1
        INC random+1
key1:   BIT $C000
        BPL key
        STA (base),Y
        LDA $C000
        BIT $C010
        RTS
digit:  AND #$0F
        ORA #$B0
        CMP #$BA
        BCC digit1
        ADC #6
digit1: JMP $FDED
screen: CMP #$A0
        BCC screen1
        AND inverse
screen1: STY $35
        PHA
        JSR shown
        PLA
        LDY $35
        RTS
wait:   ADC #0
        CLC
wait1:  PHA
wait2:  ADC #1
        BNE wait2
        PLA
        ADC #0
        BNE wait1
        RTS
getline: LDX #0
typed:  JSR $FD35
        CMP #$88
        BNE typed1
        TXA
        BEQ getline1
        DEX
        LDA #$88
        JSR $FDED
        JMP typed
typed1: CMP #$95
        BNE typed2
        LDA (base),Y
typed2: STA line,X
        CMP #$8D
        BEQ typed3
        JSR $FDED
        INX
        BNE typed
getline1: JMP $FD67
typed3: JSR $FC9C
        JMP $FD8E

.org $F800                      ; the dots of low resolution
        JMP plot
.org $F819
        JMP across
.org $F828
        JMP down
.org $F832
        LDY #47
        BNE $F838
.org $F836
        LDY #39
        JMP blank
.org $F847
        JMP dots
.org $F85F
        LDA colour
        CLC
        ADC #3
.org $F864
        JMP setcol
.org $F871
        JMP dot
.org $F940                      ; numbers
        TYA
        JSR $FDDA
        TXA
        JMP $FDDA
.org $F948
        LDX #3
.org $F94A
blanks: LDA #$A0
        JSR $FDED
        DEX
        BNE blanks
        RTS

.org $FA40
        JMP irq
.org $FA62
        JMP reset
.org $FB1E                      ; paddle X in Y, in turns of 11 cycles
        LDA $C070
        LDY #$FF
turn:   INY
        BEQ turned
        LDA $C064,X
        BMI turn
        RTS
turned: DEY
        RTS
.org $FB2F
        LDA #0
        STA $48
        LDA $C056
        LDA $C054
.org $FB39
        LDA $C051
        LDA #0
        BEQ window
.org $FB40
        LDA $C050
        LDA $C053
        JSR $F836
        LDA #20
.org $FB4B
window: JMP window1
.org $FB5B
        STA row
        JMP $FC22
.org $FBB3
        .byte MODEL_1
.org $FBC0
        .byte $EA
.org $FBC1                      ; the start of line A of the text
        STX base                ; X stays, and so does 0x2B, which holds the disk's slot
        TAX
        LDA rowhigh,X
        STA base+1
        LDA rowlow,X
        LDX base
        STA base
        RTS
.org $FBD9
        CMP #$87
        BNE heard
.org $FBDD
        LDA #$40
        JSR $FCA8
        LDY #192                ; a tenth of a second of about 1000 Hz
beep:   LDA #12
        JSR $FCA8
        LDA $C030
        DEY
        BNE beep
heard:  RTS
.org $FBF4
        JMP advance
.org $FBFD
        JMP shown
.org $FC10
        JMP back
.org $FC1A
        JMP up
.org $FC22
        LDA row
.org $FC24
        JMP lineof
.org $FC42
        JMP clearon
.org $FC58
        JMP homed
.org $FC62
        JMP return
.org $FC66
        JMP feed
.org $FC70
        JMP scroll
.org $FC9C
        LDY column
.org $FC9E
        LDA #$A0
wipe:   STA (base),Y
        INY
        CPY width
        BCC wipe
        RTS
.org $FCA8                      ; (26 + 27 A + 5 A * A) / 2 cycles, and 5
        EOR #$FF
        SEC
        JMP wait
.org $FCB4                      ; the next of A1 (and of A4): C = 1 once A1 has reached A2
        INC a4
        BNE next1
        INC a4+1
.org $FCBA
next1:  LDA a1
        CMP a2
        LDA a1+1
        SBC a2+1
        INC a1
        BNE next2
        INC a1+1
next2:  RTS
.org $FD0C
        LDY column
        LDA (base),Y
        PHA
        AND #$3F
        ORA #$40
        STA (base),Y
        PLA
        JMP (input)
.org $FD1B
        JMP key
.org $FD35
        JMP $FD0C
.org $FD67
        JSR $FD8E
.org $FD6A
        LDA prompt
        JSR $FDED
.org $FD6F
        JMP getline
.org $FD8E
        LDA #$8D
        BNE $FDED
.org $FDDA
        PHA
        LSR A
        LSR A
        LSR A
        LSR A
        JSR $FDE3
        PLA
.org $FDE3
        JMP digit
.org $FDED
        JMP (output)
.org $FDF0
        JMP screen
.org $FE2C                      ; A1 to A2 goes to A4 on
        LDY #0
move:   LDA (a1),Y
        STA (a4),Y
        JSR $FCB4
        BCC move
        RTS
.org $FE80
        LDY #$3F
        BNE signs
.org $FE84
        LDY #$FF
signs:  STY inverse
        RTS
.org $FE89
        LDA #$1B
        STA input
        LDA #$FD
        STA input+1
        RTS
.org $FE93
        LDA #$F0
        STA output
        LDA #$FD
        STA output+1
        RTS
.org $FF2D
        LDA #$C5                ; ERR, and the bell
        JSR $FDED
        LDA #$D2
        JSR $FDED
        JSR $FDED
.org $FF3A
        LDA #$87
        JMP $FDED
.org $FF3F
        LDA $48
        PHA
        LDA $45
        LDX $46
        LDY $47
        PLP
        RTS
.org $FF4A
        STA $45
        STX $46
        STY $47
        PHP
        PLA
        STA $48
        TSX
        STX $49
        CLD
        RTS
.org $FF59
        JMP $FA62
.org $FF65                      ; where the monitor would be
        CLD
        JSR $FF3A
stay:   JMP stay
.org $FFFA
        .word $03FB, $FA62, $FA40
`;

// The computer's ROM: the II Plus (0) or the IIe (1), which programs tell apart by the byte at 0xFBB3.
function computerRom(model: number): Uint8Array {
  return image(assemble(COMPUTER.replace('MODEL_1', model === 1 ? '$06' : '$EA')), 0xc000, 0x10000, 0x60);
}
export const plusRom = (): Uint8Array => computerRom(0);
export const eRom = (): Uint8Array => computerRom(1);

// The characters 32 to 127: 8 lines each, bit 4 the leftmost of 5 dots.
const GLYPHS = [
  '000000000000000004040404040004000a0a0a00000000000a0a1f0a1f0a0a000e15140e05150e0018190204081303000814140815120d000404080000000000',
  '0204080808040200080402020204080004150e040e1504000004041f0404000000000000000404080000000e0000000000000000000004000001020408100000',
  '040a1111110a0400040c040404040e000e11010608101f001f01020601110e0002060a121f0202001f101e0101110e000608101e11110e001f01020408080800',
  '0e11110e11110e000e11110f01020c0000000400000004000000040000040408020408100804020000001f001f00000008040201020408000e11020404000400',
  '0e11171517100e00040a11111f1111001e11111e11111e000e11101010110e001e11111111111e001f10101e10101f001f10101e101010000e11101013110f00',
  '1111111f111111000e04040404040e000101010101110e0011121418141211001010101010101f00111b15151111110011111915131111000e11111111110e00',
  '1e11111e101010000e11111115120d001e11111e141211000e11100e01110e001f040404040404001111111111110e001111110a0a0404001111111515150a00',
  '11110a040a11110011110a04040404001f01020408101f000e08080808080e0000100804020100000e02020202020e00040a110000000000000000000000001f',
  '080402000000000000000e010f110f0010101e1111111e0000000f1010100f0001010f1111110f0000000e111f100e000204040e0404040000000f11110f010e',
  '10101e111111110004000c0404040e000200060202020a040808090a0c0a09000c04040404040e0000001a151515150000001e111111110000000e1111110e00',
  '00001e11111e101000000f11110f010100000b0c0808080000000f100e011e0004040e04040402000000111111110f00000011110a0a04000000111115150a00',
  '0000110a040a110000001111110f010e00001f0204081f000304040804040300040404040404040018040402040418000000081502000000150a150a150a1500',
].join('');
export const glyph = (c: number, line: number): number => parseInt(GLYPHS.substr((c - 32) * 16 + line * 2, 2), 16);
const capital = (c: number): number => (c & 0x3f) < 0x20 ? (c & 0x3f) | 0x40 : c & 0x3f;

// The II Plus's character ROM: the 64 signs four times over; bit 6 is the leftmost dot, 1 lit, with a blank one on each side.
export function plusCharacters(): Uint8Array {
  return Uint8Array.from({ length: 4096 }, (_, n) => glyph(capital((n >> 3) & 63), n & 7) << 1);
}
// The IIe's: 0x00-0x3F the signs in black on white, 0x40-0x7F capitals and small letters so, 0x80-0xFF the same as white on
// black; bit 0 is the leftmost dot, 0 lit.
export function eCharacters(): Uint8Array {
  return Uint8Array.from({ length: 4096 }, (_, n) => {
    const code = (n >> 3) & 255;
    const c = (code & 0x40) !== 0 ? (code & 0x3f) + 0x40 : capital(code);
    const g = glyph(c, n & 7);
    let dots = 0;
    for (let k = 0; k < 5; k++) if ((g >> (4 - k)) & 1) dots |= 2 << k;
    return code < 128 ? dots : dots ^ 0x7f;
  });
}
