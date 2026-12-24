// UGM's own start-up ROM for the TRS-80 Color Computer and the Dragon 32 (machines/coco), and UGM's loader cartridge for them, under
// UGM's licence, which start cartridges and machine-language programs without any of the computers' own ROMs.
//
// - The start-up ROM (cocoRom), 16 KiB at $8000, one for both computers, which it tells apart by the length of a frame. It sets the memory, the adapters, the memory controller and the text screen as
//   Color BASIC leaves them, starts a cartridge that asks for it by the port's CART line or that begins with the letters DK, and has the
//   routines that the "Color Computer Technical Reference Manual" (Tandy, 1981) gives by the addresses in $A000-$A00D: POLCAT, CHROUT, CSRDON,
//   BLKIN, BLKOUT, JOYIN and WRTLDR, with their variables. CSRDON and BLKIN read the blocks of a tape's file (.cas) from UGM's program port
//   (machines/coco/coco.ugm); BLKOUT and WRTLDR write nothing. There is no BASIC.
// - The loader (cocoLoader), a cartridge that loads a program file from the program port and starts it: a file of Disk BASIC's
//   LOADM (.bin: blocks that each give their address), of Dragon DOS (a header of 9 bytes), or a tape's (.cas). A program in BASIC
//   is told so on the screen. It uses only the routines above, so that it does the same under the computers' own ROMs.
//
// None of it is made from Microsoft's ROMs or their listings.

import { image6809 } from './asm6809.ts';

export const COCO_FILES = ['machines/coco/coco.ugm', 'machines/mc6847/mc6847.ugm', 'machines/m6809/m6809.ugm', 'machines/mos6520/mos6520.ugm'];

// The bytes of a text for the screen, ended by a 0.
const text = (words: string): string => `.byte ${[...words].map((c) => (c === '\n' ? 13 : c.charCodeAt(0))).join(',')},0`;

const VARIABLES = `
BLKTYP = $7C                    ; the block that BLKIN read: its type, its length, where to, and what went wrong
BLKLEN = $7D
CBUFAD = $7E
CSRERR = $81
DRAGON = $76                    ; not 0: the Dragon's keyboard
CURSOR = $88
ENTRY = $9D                     ; where a program starts
TIMER = $0112                   ; counts the frames
SEED = $0115                    ; the last random number
CAPS = $011A                    ; not 0: the letters are capitals
KEYBUF = $0152                  ; the rows as they were for each column, 8 bytes
POTS = $015A                    ; the joysticks: the right one's x and y, the left one's
SCREEN = $0400
PIA0 = $FF00
PIA1 = $FF20
PORT = $FF5E                    ; UGM's program port
MORE = $FF5F
`;

// Routines that programs call at the addresses at which the computers' own ROMs have them, as the published programs that do so say in
// their sources.
const PLACES: [number, string][] = [
  // the Color Computer's
  [0xa027, 'reset'], [0xa1b1, 'waitkey'], [0xa1c1, 'polcat'], [0xa282, 'chrout'], [0xa928, 'clear'], [0xa974, 'quiet'], [0xa976, 'heard'], [0xa9de, 'joyin'],
  [0xb958, 'newline'], [0xb99c, 'string'], [0xbdcc, 'number'], [0xbf1f, 'random'],
  // the Dragon's
  [0x8000, 'reset'], [0x8006, 'polcat'], [0x800c, 'chrout'], [0x8012, 'joyin'], [0x90a1, 'newline'], [0x90e5, 'string'], [0x957a, 'number'], [0x978e, 'random'],
  [0xa0ea, 'waitkey'], [0xb3b4, 'reset'], [0xba77, 'clear'], [0xbbe5, 'polcat'], [0xbd52, 'joyin'],
];

// The characters of the keys by rows and columns, without and then with SHIFT.
const codes = (dragon: boolean): string => [0, 1].map((shift) => {
  const letters = [[64 - 45 * shift, 65, 66, 67, 68, 69, 70, 71], [72, 73, 74, 75, 76, 77, 78, 79], [80, 81, 82, 83, 84, 85, 86, 87], shift ? [88, 89, 90, 0x5f, 0x5b, 0x15, 0x5d, 32] : [88, 89, 90, 0x5e, 10, 8, 9, 32]];
  const digits = shift ? [[0x12, 33, 34, 35, 36, 37, 38, 39], [40, 41, 42, 43, 60, 61, 62, 63]] : [[48, 49, 50, 51, 52, 53, 54, 55], [56, 57, 58, 59, 44, 45, 46, 47]];
  const last = [13, shift ? 0x5c : 12, 3, 0, 0, 0, 0, 0];
  return [...(dragon ? [...digits, ...letters] : [...letters, ...digits]), last].map((row) => `        .byte ${row.join(',')}`).join('\n');
}).join('\n');

const ROM = `
${VARIABLES}
${PLACES.map(([at, label]) => `.org ${at}\n        JMP ${label}`).join('\n')}
.org $A000
        .word polcat, chrout, csrdon, blkin, blkout, joyin, wrtldr
.org $A300

reset:  ORCC #$50
        CLRA
        TFR A,DP
        LDS #$7F36
        LDX #$FFC0              ; the memory controller: text at $0400, 64 KiB, the slow rate
clears: STA ,X
        LEAX 2,X
        CMPX #$FFE0
        BNE clears
        STA $FFC9
        STA $FFDD
        LDX #0
wipe:   CLR ,X+
        CMPX #SCREEN
        BNE wipe
        LDU #PIA0
        CLR 1,U                 ; adapter 0: port A reads, port B writes; an interrupt when FS falls
        CLR 3,U
        CLR ,U
        LDA #$FF
        STA 2,U
        LDD #$3435
        STA 1,U
        STB 3,U
        CLR 2,U
        LDU #PIA1               ; adapter 1: the converter and the picture's mode
        CLR 1,U
        CLR 3,U
        LDA #$FE
        STA ,U
        LDA #$F8
        STA 2,U
        LDA #$34
        STA 1,U
        STA 3,U
        CLR 2,U
        LDA #2
        STA ,U
        TST ,U
        TST 2,U
        LDX #0                  ; the Dragon by its longer frame: 312 lines, not 262
        TST PIA0+2
frame:  TST PIA0+3
        BPL frame
        TST PIA0+2
length: LEAX 1,X
        TST PIA0+3
        BPL length
        TST PIA0+2
        CMPX #1090
        BLO america
        INC DRAGON
america: LDX #vector            ; the interrupts' jumps
        LDU #$0100
        LDB #18
copy:   LDA ,X+
        STA ,U+
        DECB
        BNE copy
        LDX #KEYBUF
        LDD #$FF08
keys:   STA ,X+
        DECB
        BNE keys
        STA CAPS
        LDA #$55
        STA $71
        LDX #ended
        STX $72
        LDD #$7FFF
        STD $74
        STD $27
        JSR clear
        LDX #$C000
        LDD ,X
        CMPD #$444B
        BNE line
        JSR ready
        JMP 2,X
line:   LDB #64                 ; time for the port's line to change
line1:  DECB
        BNE line1
        LDA #$37
        STA PIA1+3
        TST PIA1+2
        LDB #64
line2:  DECB
        BNE line2
        TST PIA1+3
        BPL none
        LDA #$34
        STA PIA1+3
        TST PIA1+2
        JMP $C000
none:   LDX #nothing
        BRA say
ended:  LDS #$7F36
        LDX #over
say:    LDA ,X+
        BEQ stay
        JSR chrout
        BRA say
stay:   BRA stay
ready:  ANDCC #$AF
        RTS
nothing: ${text('\nUGM\'S START-UP ROM\n\nNO CARTRIDGE')}
over:   ${text('\nTHE PROGRAM HAS ENDED')}

vector: JMP none2               ; SWI3, SWI2 and SWI at $0100 to $0106, NMI at $0109, IRQ at $010C and FIRQ at $010F
        JMP none2
        JMP none2
        JMP none2
        JMP irq
        JMP firq
irq:    TST PIA0+3
        BPL irq1
        TST PIA0+2
        LDX TIMER
        LEAX 1,X
        STX TIMER
none2:  RTI
irq1:   TST PIA0
        RTI
firq:   TST PIA1
        TST PIA1+2
        RTI

clear:  LDX #SCREEN
        STX CURSOR
        LDA #$60
cls:    STA ,X+
        CMPX #SCREEN+512
        BNE cls
        RTS

; Waits for a key and gives its character in A.
waitkey:  JSR polcat
        BEQ waitkey
        RTS
; Writes the text after the byte that X points to, up to a 0.
string: LEAX 1,X
        LDA ,X
        BEQ string1
        JSR chrout
        BRA string
string1: RTS
newline: LDA #13
        JMP chrout
; Writes the number in D.
number: PSHS A,B,X,Y
        LDY #powers
        CLR ,-S                 ; not 0 once a digit has been written
number1: LDX #48                ; the digit
number2: SUBD ,Y
        BCS number3
        LEAX 1,X
        BRA number2
number3: ADDD ,Y++
        PSHS A,B
        TFR X,D
        TFR B,A
        CMPA #48
        BNE number4
        CMPY #powers+10
        BEQ number4
        TST 2,S
        BEQ number5
number4: JSR chrout
        INC 2,S
number5: PULS A,B
        CMPY #powers+10
        BNE number1
        LEAS 1,S
        PULS A,B,X,Y,PC
powers: .word 10000,1000,100,10,1

; A random byte, to A and SEED + 1.
random: PSHS B
        LDD SEED
        BNE random1
        LDD TIMER
        ADDD #$2A6D
random1: LSRA
        RORB
        BCC random2
        EORA #$B4
random2: STD SEED
        TFR B,A
        PULS B,PC
; The converter is not heard, and is heard.
quiet:  PSHS A
        LDA PIA1+3
        ANDA #$F7
        BRA heard1
heard:  PSHS A
        LDA PIA1+3
        ORA #8
heard1: STA PIA1+3
        PULS A,PC

; CHROUT: writes the character in A. All registers but CC stay.
chrout: PSHS A,B,X
        LDX CURSOR
        CMPA #8
        BNE cr
        CMPX #SCREEN
        BEQ out
        LDA #$60
        STA ,-X
        BRA out
cr:     CMPA #13
        BNE sign
cr1:    LDA #$60
        STA ,X+
        TFR X,D
        BITB #31
        BNE cr1
        BRA scroll
sign:   TSTA
        BMI put
        CMPA #32
        BLO out
        CMPA #$60
        BLO sign1
        SUBA #$60
        BRA put
sign1:  CMPA #$40
        BHS put
        ADDA #$40
put:    STA ,X+
scroll: CMPX #SCREEN+512
        BLO out
        LDX #SCREEN
up:     LDD 32,X
        STD ,X++
        CMPX #SCREEN+480
        BNE up
        LDA #$60
last:   STA ,X+
        CMPX #SCREEN+512
        BNE last
        LDX #SCREEN+480
out:    STX CURSOR
        PULS A,B,X,PC

; POLCAT: a key that was not held at the call before: its character in A, with Z = 0; else A = 0 and Z = 1. SHIFT is no key.
polcat: PSHS B,X,Y
        LDA #$FF                ; with no column chosen only the joysticks' buttons pull rows low
        STA PIA0+2
        LDA PIA0
        COMA
        ORA #$80
        PSHS A
        LDX #KEYBUF
        LDB #$FE
column: STB PIA0+2
        LDA PIA0
        ORA ,S
        CMPB #$7F
        BNE rows
        ORA #$40                ; SHIFT
rows:   PSHS B
        TFR A,B
        EORA ,X
        ANDA ,X                 ; the rows that were high and are low
        STB ,X+
        PULS B
        TSTA
        BNE found
        ORCC #1
        ROLB
        CMPB #$FF
        BNE column
        CLR PIA0+2
        LEAS 1,S
        CLRA
        PULS B,X,Y,PC
found:  LEAS 1,S
        LEAX -KEYBUF-1,X        ; the column
        LDY #codes
        TST DRAGON
        BEQ row
        LDY #dragon
row:    LSRA
        BCS code
        LEAY 8,Y
        BRA row
code:   TFR X,D
        LDA #$7F                ; is SHIFT held?
        STA PIA0+2
        LDA PIA0
        CLR PIA0+2
        BITA #$40
        BNE plain
        LEAY 56,Y
        LDA B,Y
        CMPA #$12               ; SHIFT and 0
        BNE done
        COM CAPS
        CLRA
        BRA done
plain:  LDA B,Y
        CMPA #65
        BLO done
        CMPA #90
        BHI done
        TST CAPS
        BNE done
        ADDA #32
done:   TSTA
        PULS B,X,Y,PC

codes:
${codes(false)}
dragon:
${codes(true)}

; JOYIN: the four ways of the joysticks, 0 to 63, to POTS.
joyin:  PSHS CC,A,B,X
        ORCC #$50
        LDX #POTS+4
        LDB #3
axis:   LDA PIA0+1              ; the lower bit of B chooses the axis, the upper one the joystick
        ANDA #$F7
        BITB #1
        BEQ axis1
        ORA #8
axis1:  STA PIA0+1
        LDA PIA0+3
        ANDA #$F7
        BITB #2
        BEQ axis2
        ORA #8
axis2:  STA PIA0+3
        PSHS B
        LDD #$8040              ; halves the way each time
halve:  STA PIA1
        TST PIA0
        BMI higher
        PSHS B
        SUBA ,S+
        BRA next
higher: PSHS B
        ADDA ,S+
next:   LSRB
        CMPB #2
        BNE halve
        STA PIA1
        TST PIA0
        BMI level
        SUBA #4
level:  LSRA
        LSRA
        STA ,-X
        PULS B
        DECB
        BPL axis
        LDA #2
        STA PIA1
        PULS CC,A,B,X,PC

; CSRDON: finds the next bytes of a tape's file. BLKIN: reads a block to where CBUFAD points; Z = 1 and A = 0 when it was right.
csrdon: ORCC #$50
        CLRA
        RTS
blkin:  ORCC #$50
        LDX CBUFAD
sync:   BSR byte
        BCS bad
        CMPA #$3C
        BNE sync
        BSR byte
        BCS bad
        STA BLKTYP
        BSR byte
        BCS bad
        STA BLKLEN
        ADDA BLKTYP
        PSHS A                  ; the sum
        LDB BLKLEN
        BEQ sum
data:   BSR byte
        BCS bad1
        STA ,X+
        ADDA ,S
        STA ,S
        DECB
        BNE data
sum:    BSR byte
        BCS bad1
        CMPA ,S+
        BNE wrong
        CLR CSRERR
        CLRA
        RTS
bad1:   LEAS 1,S
bad:
wrong:  LDA #1
        STA CSRERR
        RTS
byte:   LDA MORE                ; C = 1 at the file's end
        LSRA
        LDA PORT
        BCS byte1
        ORCC #1
        RTS
byte1:  ANDCC #$FE
        RTS
blkout:
wrtldr: RTS

.org $BFF2
        .word $0100,$0103,$010F,$010C,$0106,$0109,reset
`;

// The loader keeps no byte on the stack while it writes a program's bytes, so that they may go over it.
const LOADER = `
${VARIABLES}
.org $C000
        ORCC #$50
        LDS #$02D8              ; in the tape's buffer
        CLRA
        TFR A,DP
        STA MORE                ; back to the file's start
        LDA #$34
        STA PIA1+3
        JSR next
        TSTA
        LBEQ block              ; Disk BASIC's: 0, length, address, bytes; at last $FF, 0, where it starts
        CMPA #$55
        BNE no
        JSR next                ; Dragon DOS's: $55, type, address, length, start, $AA
        CMPA #2
        BEQ dragon
        CMPA #1
        BEQ basic
        BRA tape
no:     LDX #strange
say:    LDS #$7F36
say1:   LDA ,X+
        BEQ stay
        JSR [$A002]
        BRA say1
stay:   BRA stay
basic:  LDX #needs
        BRA say

dragon: JSR two
        TFR D,U
        JSR two
        TFR D,Y
        JSR two
        STD ENTRY
        JSR next
        BSR bytes
        JMP start

block:  JSR two
        TFR D,Y
        JSR two
        TFR D,U
        BSR bytes
        JSR next
        TSTA
        BEQ block
        JSR two
        JSR two
        STD ENTRY
        JMP start

bytes:  PULS X                  ; Y bytes to U
        CMPY #0
        BEQ bytes2
bytes1: LDA MORE
        LSRA
        BCC bytes2
        LDA PORT
        STA ,U+
        LEAY -1,Y
        BNE bytes1
bytes2: JMP ,X

tape:   JSR next                ; to the block of the file's name, which has the place and the start of a program
        CMPA #$3C
        BNE tape
        JSR next
        TSTA
        BNE tape
        JSR next
        TFR A,B
        LDX #$01DA
name:   JSR next
        STA ,X+
        DECB
        BNE name
        LDA $01DA+8
        CMPA #2
        BNE basic
        LDD $01DA+11
        STD ENTRY
        LDU $01DA+13
part:   JSR next
        CMPA #$3C
        BNE part
        JSR next
        CMPA #1
        BHI start
        JSR next
        TFR A,B
        CLRA
        TFR D,Y
        BSR bytes
        JSR next                ; its sum
        BRA part

two:    BSR next
        TFR A,B
        BSR next
        EXG A,B
        RTS
next:   LDA MORE
        LSRA
        LBCC no
        LDA PORT
        RTS

start:  LDS #$7F36
        LDX #0
        TFR X,Y
        TFR X,U
        TST PIA0+2
        TST PIA1+2
        ANDCC #$AF
        LDX ENTRY
        JSR ,X
        LDX #ended
        LBRA say

ended:  ${text('\nTHE PROGRAM HAS ENDED')}
strange: ${text('\nTHIS FILE IS NO PROGRAM')}
needs:  ${text('\nA PROGRAM IN BASIC NEEDS\nTHE COMPUTER\'S OWN ROM')}
`;

// The ROM, 16 KiB at $8000, and its second half, for the Color Computer's socket at $A000.
export function cocoRom(): Uint8Array {
  return image6809(ROM, 0x8000, 16384);
}
export function cocoRomAtA000(): Uint8Array {
  return cocoRom().slice(8192);
}
export function cocoLoader(): Uint8Array {
  return image6809(LOADER, 0xc000, 1024);
}
