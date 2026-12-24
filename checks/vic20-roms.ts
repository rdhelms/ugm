// UGM's own ROMs for the Commodore VIC-20 (machines/vic20), under UGM's licence, which start programs and cartridges without any of
// Commodore's:
//
// - the KERNAL's (vic20Kernal), 8 KiB at $E000. It starts a cartridge that has the signature A0CBM at $A004, as Commodore's does.
//   Else it loads the program in UGM's program port (vic20.ugm), and starts it: at the address of the SYS that its BASIC line begins
//   with when it loads at $0401, $1001 or $1201, or a 0 at the address before, else at its first byte. A program that loads from
//   $1200 to $1FFF finds the memory and the screen as a VIC-20 with 8 KiB or more added has them, any other as one without. The
//   routines are those that the "VIC-20 Programmer's Reference Guide" (Commodore) lists in its chapter on the KERNAL and its
//   memory map, at the addresses and with the effects that it gives; those for the tape, the disk and the serial bus answer that no
//   device is there. The addresses of the routines that cartridges call without the KERNAL's table ($E094, $E09B, $E518, $E55F,
//   $E581, $E5C3, $EABF, $EB15, $EB1E, $EDE4, $FD22, $FD52, $FD8D, $FDF9, $FEA9, $FF56) are in the published memory maps of the VIC-20 too.
//   A program that goes to any other address of the KERNAL, or to BASIC, of which there is none, is told on the screen that it needs
//   Commodore's ROMs.
// - the characters (vic20Characters), 4 KiB: the letters are those of Bedstead's glyphs (CC0-1.0) that checks/apple2-roms.ts has;
//   the graphic signs are drawn here from what they show: lines at each height and place, corners, quarters, the suits of cards.
//
// None of it is made from Commodore's ROMs or their listings.

import { assemble, image } from '../test/asm6502.ts';
import { glyph } from './apple2-roms.ts';

export const VIC20_FILES = ['machines/vic20/vic20.ugm', 'machines/vic6560/vic6560.ugm', 'machines/mos6522/mos6522.ugm', 'machines/mos6502/mos6502.ugm'];

// The characters that the keys give, by the key's number (8 * column + row): alone, with SHIFT, with C=, with CTRL. 255: none.
const NONE = 255;
const letters = (f: (letter: number) => number): Map<string, number> => new Map([...'abcdefghijklmnopqrstuvwxyz'].map((c, k) => [c, f(k)]));
const COMMODORE = [176, 191, 188, 172, 177, 187, 165, 180, 162, 181, 161, 182, 167, 170, 185, 175, 171, 178, 174, 163, 184, 190, 179, 189, 183, 173];
const LAYOUT = [
  '1', '3', '5', '7', '9', '+', 'pound', 'del', 'arrow', 'w', 'r', 'y', 'i', 'p', '*', 'return',
  '', 'a', 'd', 'g', 'j', 'l', ';', 'right', 'stop', '', 'x', 'v', 'n', ',', '/', 'down',
  ' ', 'z', 'c', 'b', 'm', '.', '', 'f1', '', 's', 'f', 'h', 'k', ':', '=', 'f3',
  'q', 'e', 't', 'u', 'o', '@', 'up', 'f5', '2', '4', '6', '8', '0', '-', 'home', 'f7',
];
const same = (s: string): [string, number][] => [...s].map((c) => [c, c.charCodeAt(0)]);
const TABLES: Map<string, number>[] = [
  new Map([...letters((k) => 65 + k), ...same('1234567890+-*/,.:;=@ '), ['pound', 92], ['arrow', 95], ['up', 94], ['del', 20], ['return', 13], ['right', 29],
    ['down', 17], ['stop', 3], ['home', 19], ['f1', 133], ['f3', 134], ['f5', 135], ['f7', 136]]),
  new Map([...letters((k) => 193 + k), ...[...'1234567890'].map((c, k): [string, number] => [c, k === 9 ? 48 : 33 + k]), ['+', 219], ['-', 221], ['*', 192], ['/', 63], [',', 60],
    ['.', 62], [':', 91], [';', 93], ['=', 61], ['@', 186], [' ', 160], ['pound', 169], ['arrow', 95], ['up', 222], ['del', 148], ['return', 141], ['right', 157],
    ['down', 145], ['stop', 131], ['home', 147], ['f1', 137], ['f3', 138], ['f5', 139], ['f7', 140]]),
  new Map([...letters((k) => COMMODORE[k]), ['+', 166], ['-', 220], ['*', 223], ['@', 164], ['pound', 168], [' ', 160], ['return', 141], ['del', 148]]),
  new Map([...letters((k) => 1 + k), ['1', 144], ['2', 5], ['3', 28], ['4', 159], ['5', 156], ['6', 30], ['7', 31], ['8', 158], ['9', 18], ['0', 146]]),
];
const bytes = (values: number[]): string => Array.from({ length: Math.ceil(values.length / 16) }, (_, k) => `        .byte ${values.slice(k * 16, k * 16 + 16).join(',')}`).join('\n');
const keyTable = (table: Map<string, number>): string => bytes([...LAYOUT.map((key) => table.get(key) ?? NONE), NONE]);
const text = (s: string): string => bytes([...[...s].map((c) => c.charCodeAt(0)), 0]);

const KERNAL = `
status = $90
stopkey = $91
messages = $9D
clock = $A0
pointer = $C1
target = $C3
lastkey = $C5
count = $C6
reverse = $C7
lineend = $C8
key = $CB
noblink = $CC
blink = $CD
under = $CE
lit = $CF
inline = $D0
row = $D1                       ; the address of the cursor's line
column = $D3
line = $D6
char = $D7
colors = $F3                    ; and of its colours
sys = $14
words = $22
start = $2B
endof = $2D
top = $37
buffer = $0277
bottom = $0281
memtop = $0283
color = $0286
undercolor = $0287
screen = $0288
size = $0289
repeats = $028A
every = $028B
delay = $028C
shifts = $028D
lastshifts = $028E
locked = $0291

.org $E000
; The start: a cartridge, or the program in the program port.
        JMP boot
.org $E094                      ; BASIC's random numbers: the next one, in $8C to $8F,
        JMP random
.org $E09B                      ; and one from the VIA's timers
        LDA $9114
        STA $8C
        LDA $9118
        STA $8D
        LDA $9115
        STA $8E
        LDA $9119
        STA $8F
random: LDX #32                 ; 32 steps of a shift register of 32 bits, x^32 + x^22 + x^2 + x + 1
        LDA $8C
        ORA $8D
        ORA $8E
        ORA $8F
        BNE step
        INC $8C
step:   LSR $8F
        ROR $8E
        ROR $8D
        ROR $8C
        BCC low
        LDA $8F
        EOR #$80
        STA $8F
        LDA $8E
        EOR #$20
        STA $8E
        LDA $8C
        EOR #$03
        STA $8C
low:    DEX
        BNE step
        RTS
boot:   SEI
        CLD
        LDX #$FF
        TXS
        JSR cartridge
        BNE nocart
        JMP ($A000)
nocart: JSR $FD8D
        JSR $FD52
        JSR $FDF9
        LDX #16                 ; is the port there?
        STA $9800
look:   LDA $9801
        CMP #1
        BEQ near1
        JMP nothing
near1:
        DEX
        BNE look
        LDA $9800
        STA start
        STA target
        LDA $9800
        STA start+1
        STA target+1
        CMP #$12
        BCC small
        CMP #$20
        BCS small
        LDA #$10                ; as with 8 KiB or more added: the screen at $1000, BASIC's memory from $1200 to $8000
        STA screen
        LDX #$12
        LDY #$80
        BNE sizes
small:  LDX #$10                ; as without: from $1000, or $0400 with 3 KiB, to the screen at $1E00
        CMP #$10
        BCS from
        LDX #$04
from:   LDY #$1E
        STY screen
sizes:  STX bottom+1
        STY memtop+1
        STY top+1
        LDA #0
        STA bottom
        STA memtop
        STA top
        JSR $E518
        LDY #0                  ; the 0 before a BASIC program
        STY pointer
        LDA bottom+1
        STA pointer+1
        TYA
        STA (pointer),Y
load:   LDA $9801
        LSR A
        BCC loaded
        LDA $9800
        STA (target),Y
        INC target
        BNE load
        INC target+1
        BNE load
loaded: LDX target
        LDA target+1
        STX endof
        STA endof+1
        STX $AE
        STA $AF
        LDY #0
        LDA start               ; a BASIC program? With the 0 before it, or without
        BNE after
        LDA (start),Y
        BNE direct
        INC start
after:  LDA start
        CMP #1
        BNE direct
        LDA start+1
        CMP #$04
        BEQ basic
        CMP #$10
        BEQ basic
        CMP #$12
        BEQ basic
direct: LDA start
        STA sys
        LDA start+1
        STA sys+1
        JMP go
basic:  LDY #4
        JSR next
        CMP #$9E                ; SYS
        BNE needs
        INY
        JSR next
        LDX #0
        STX sys
        STX sys+1
digit:  LDA (start),Y
        SEC
        SBC #48
        CMP #10
        BCS go
        PHA
        LDA sys                 ; ten times as much, and the digit
        LDX sys+1
        ASL sys
        ROL sys+1
        ASL sys
        ROL sys+1
        CLC
        ADC sys
        STA sys
        TXA
        ADC sys+1
        STA sys+1
        ASL sys
        ROL sys+1
        PLA
        CLC
        ADC sys
        STA sys
        BCC more
        INC sys+1
more:   INY
        BNE digit
next:   LDA (start),Y           ; past spaces and an opening parenthesis
        CMP #32
        BEQ skip
        CMP #40
        BNE found
skip:   INY
        BNE next
found:  RTS
go:     CLI
        LDA #0
        TAX
        TAY
        JSR call
        JMP ended
call:   JMP (sys)
nothing:LDX #<none
        LDY #>none
        BNE stopped
needs:  LDX #<theirs
        LDY #>theirs
        BNE stopped
; A BRK: in the ROMs, where nothing of UGM's is, the program needs Commodore's.
broken: TSX
        LDA $0106,X
        CMP #$C0
        BCS needs
        LDX #<break
        LDY #>break
stopped:TXA
        PHA
        TYA
        PHA
        SEI
        JSR $FD52
        JSR $FDF9
        LDA $0288
        BNE placed
        LDA #$1E
        STA $0288
placed: JSR $E518
        PLA
        STA words+1
        PLA
        STA words
        LDY #0
say:    LDA (words),Y
        BEQ ended
        JSR $FFD2
        INY
        BNE say
ended:  CLI
        LDA #0
        STA noblink
stay:   JMP stay

; Zero when a cartridge with the signature is there.
cartridge:
        LDX #4
sign:   LDA $A004,X
        CMP a0cbm,X
        BNE signed
        DEX
        BPL sign
        LDA #0
signed: RTS
a0cbm:  .byte $41, $30, $C3, $C2, $CD

.org $E518                      ; the screen's start
        JSR $E5C3
        JMP editor
.org $E55F
        JMP clear
.org $E581
        JMP home
.org $E587
        JMP place
.org $E5BB
        LDA #3
        STA $9A
        LDA #0
        STA $99
.org $E5C3                      ; the VIC's registers
        JMP registers
.org $E5CF
        JMP take
.org $E742
        JMP show

.org $E800
editor: LDA #0
        STA locked
        STA lit
        STA inline
        STA repeats
        STA lastshifts
        LDA #10
        STA size
        STA delay
        LDA #4
        STA every
        LDA #6
        STA color
        LDA #12
        STA blink
        STA noblink
clear:  LDX #22
wipe:   STX line
        JSR place
        JSR blank
        DEX
        BPL wipe
home:   LDA #0
        STA column
        STA line
place:  PHA                     ; the addresses of the cursor's line
        TXA
        PHA
        LDX line
        LDA rowlow,X
        STA row
        STA colors
        LDA rowhigh,X
        CLC
        ADC screen
        STA row+1
        AND #3
        ORA #$94
        STA colors+1
        PLA
        TAX
        PLA
        RTS
blank:  LDY #21
spaces: LDA #32
        STA (row),Y
        LDA color
        STA (colors),Y
        DEY
        BPL spaces
        RTS
rowlow:
${bytes(Array.from({ length: 23 }, (_, k) => (k * 22) & 255))}
rowhigh:
${bytes(Array.from({ length: 23 }, (_, k) => (k * 22) >> 8))}

registers:
        LDX #0                  ; the 6561's line goes past 279, the 6560's does not
        LDY #9
lines:  LDA $9004
        CMP #140
        BCS pal
        DEX
        BNE lines
        DEY
        BNE lines
        LDX #5                  ; the 6560 starts at another column and line
        LDY #25
        BNE set
pal:    LDX values
        LDY values+1
set:    STX $9000
        STY $9001
        LDX #13
setone: LDA values+2,X
        STA $9002,X
        DEX
        BPL setone
        LDA screen              ; the screen's place: address bits 12 to 10, and bit 9
        ASL A
        ASL A
        AND #$70
        ORA #$80
        STA $9005
        LDA screen
        AND #2
        BEQ even
        LDA #$80
even:   ORA #22
        STA $9002
        RTS

.org $EABF                      ; the timer's interrupt, 60 times a second
        JMP second
.org $EB15
        LDA $9124
.org $EB18
        PLA
        TAY
        PLA
        TAX
        PLA
        RTI
.org $EB1E
        JMP scan

.org $EC00
second: JSR $FFEA
        LDA noblink
        BNE steady
        DEC blink
        BNE steady
        LDA #20
        STA blink
        JSR flip
steady: JSR $FF9F
        JMP $EB15
; Turns the character at the cursor over.
flip:   LDY column
        LDA lit
        BNE unlit
        INC lit
        LDA (row),Y
        STA under
        LDA (colors),Y
        STA undercolor
        LDA color
        STA (colors),Y
        LDA under
        EOR #$80
        STA (row),Y
        RTS
unlit:  DEC lit
        LDA under
        STA (row),Y
        LDA undercolor
        STA (colors),Y
        RTS

; The keyboard: the key held to $CB, its character to the buffer.
scan:   LDA #0
        STA shifts
        LDX #64
        STX key
        STA $9120
        LDA $9121
        CMP #$FF
        BEQ decode
        LDX #63
        LDA #$7F
        STA pointer+1
columns:LDA pointer+1
        STA $9120
settle: LDA $9121
        CMP $9121
        BNE settle
        LDY #8
rows:   ASL A
        BCS up
        PHA
        TXA
        PHA
        LDA modes,X             ; a key that chooses among the characters?
        BNE mode
        STX key
        BEQ kept
mode:   ORA shifts
        STA shifts
kept:   PLA
        TAX
        PLA
up:     DEX
        DEY
        BNE rows
        SEC
        ROR pointer+1
        LDA pointer+1
        CMP #$FF
        BNE columns
decode: LDA #$F7                ; the column of RUN/STOP, for $91
        STA $9120
        LDA shifts
        CMP #3
        BNE single
        CMP lastshifts          ; SHIFT and C= change the character set
        BEQ single
        BIT locked
        BMI single
        LDA $9005
        EOR #2
        STA $9005
single: LDA shifts
        STA lastshifts
        LDX key
        CPX lastkey
        BEQ held
        STX lastkey
        LDA #16
        STA delay
        BNE give
held:   CPX #64
        BEQ quiet
        BIT repeats
        BMI again
        BVS quiet
        CPX #32                 ; the space bar, INST/DEL and the cursor's keys repeat
        BEQ again
        CPX #7
        BEQ again
        CPX #23
        BEQ again
        CPX #31
        BNE quiet
again:  LDA delay
        BEQ often
        DEC delay
        BNE quiet
often:  DEC every
        BNE quiet
        LDA #4
        STA every
give:   LDA shifts
        LSR A
        BCS shifted
        LSR A
        BCS commod
        LSR A
        BCS control
        LDA plain,X
        BCC put
shifted:LDA withshift,X
        BCS put
commod: LDA withc,X
        BCS put
control:LDA withctrl,X
put:    CMP #$FF
        BEQ quiet
        LDX count
        CPX size
        BCS quiet
        STA buffer,X
        INC count
quiet:  RTS

.org $EDE4                      ; the registers that the 6561 starts with: programs read them here
values: .byte 12,38,22,46,0,$C0,0,0,0,0,0,0,0,0,0,$1B

.org $EE00
modes:
${bytes(LAYOUT.map((_, k) => (k === 25 || k === 38 ? 1 : k === 40 ? 2 : k === 16 ? 4 : 0)))}
plain:
${keyTable(TABLES[0])}
withshift:
${keyTable(TABLES[1])}
withc:
${keyTable(TABLES[2])}
withctrl:
${keyTable(TABLES[3])}

.org $F000
; Shows the character in A.
output: STA char
        PHA
        TXA
        PHA
        TYA
        PHA
        LDA noblink             ; the interrupt leaves the cursor alone meanwhile
        PHA
        LDA #1
        STA noblink
        LDA char
        JSR show
        PLA
        STA noblink
        PLA
        TAY
        PLA
        TAX
        PLA
        CLC
        RTS
show:   STA char
        LDA lit
        BEQ dark
        JSR flip
dark:   LDA char
        AND #$7F
        CMP #32
        BCC command
        LDA char                ; to the screen's codes
        BMI high
        CMP #$40
        BCC code
        CMP #$60
        BCC less
        SEC
        SBC #$20
        BNE code
less:   AND #$1F
        BPL code
high:   CMP #$FF
        BNE notpi
        LDA #$5E
        BNE code
notpi:  AND #$7F
        CMP #$40
        BCS code
        ORA #$40
code:   LDX reverse
        BEQ normal
        ORA #$80
normal: LDY column
        STA (row),Y
        LDA color
        STA (colors),Y
right:  INC column
        LDA column
        CMP #22
        BCC same
        LDA #0
        STA column
down:   LDX line
        CPX #22
        BCS scroll
        INC line
        JMP place
same:   RTS
scroll: LDX #0                  ; every line up by one
upward: STX line
        JSR place
        LDA row
        STA pointer
        LDA row+1
        STA pointer+1
        LDA colors
        STA target
        LDA colors+1
        STA target+1
        INC line
        JSR place
        LDY #21
moves:  LDA (row),Y
        STA (pointer),Y
        LDA (colors),Y
        STA (target),Y
        DEY
        BPL moves
        INX
        CPX #22
        BNE upward
        JMP blank
command:LDX #commandsend-commands-1
which:  LDA char
        CMP commands,X
        BEQ this
        DEX
        BPL which
        LDX #7                  ; or a colour
hue:    CMP hues,X
        BEQ paint
        DEX
        BPL hue
        RTS
paint:  STX color
        RTS
this:   TXA
        ASL A
        TAX
        LDA aims,X
        STA pointer
        LDA aims+1,X
        STA pointer+1
        JMP (pointer)
hues:   .byte 144, 5, 28, 159, 156, 30, 31, 158
commands:
        .byte 13, 141, 17, 145, 29, 157, 19, 147, 18, 146, 20, 148, 14, 142, 8, 9
commandsend:
aims:   .word return, return, down, upone, right, left, home, clear, ron, roff, delete, insert, small2, large, lock, unlock
return: LDA #0
        STA column
        STA reverse
        JMP down
upone:  LDA line
        BEQ same2
        DEC line
        JMP place
left:   LDA column
        BNE back
        LDA line
        BEQ same2
        DEC line
        LDA #22
        STA column
        JSR place
back:   DEC column
same2:  RTS
ron:    LDA #1
        STA reverse
        RTS
roff:   LDA #0
        STA reverse
        RTS
delete: LDA column
        ORA line
        BEQ same2
        JSR left
        LDY column
pull:   INY
        CPY #22
        BCS pulled
        LDA (row),Y
        DEY
        STA (row),Y
        INY
        LDA (colors),Y
        DEY
        STA (colors),Y
        INY
        BNE pull
pulled: LDY #21
        LDA #32
        STA (row),Y
        RTS
insert: LDY #21
push:   CPY column
        BEQ pushed
        DEY
        LDA (row),Y
        INY
        STA (row),Y
        DEY
        LDA (colors),Y
        INY
        STA (colors),Y
        DEY
        BPL push
pushed: LDA #32
        STA (row),Y
        RTS
small2: LDA $9005
        ORA #2
        STA $9005
        RTS
large:  LDA $9005
        AND #$FD
        STA $9005
        RTS
lock:   LDA #$80
        STA locked
        RTS
unlock: LDA #0
        STA locked
        RTS

; The next character of the keyboard's buffer, 0 when there is none.
get:    LDA count
        BEQ gone
        SEI
take:   LDY buffer
        LDX #0
closer: LDA buffer+1,X
        STA buffer,X
        INX
        CPX count
        BNE closer
        DEC count
        TYA
        CLI
gone:   CLC
        RTS
; A line that is typed, one character at each call, and then RETURN.
input:  TXA
        PHA
        TYA
        PHA
        LDA inline
        BNE read
        LDA column
        STA $CA
        LDA #0
        STA noblink
type:   JSR $FFE4
        BEQ type
        CMP #13
        BEQ entered
        JSR output
        JMP type
entered:LDA #1
        STA noblink
        STA inline
        LDA lit
        BEQ ends
        JSR flip
ends:   LDY #22
last:   DEY
        BMI short
        LDA (row),Y
        CMP #32
        BEQ last
short:  INY
        STY lineend
        LDA $CA
        CMP lineend
        BCS finish
        STA column
read:   LDY column
        CPY lineend
        BCS finish
        LDA (row),Y
        INC column
        AND #$7F
        CMP #$20
        BCS notletter
        ORA #$40
        BNE typed
notletter:
        CMP #$40
        BCC typed
        ORA #$80
typed:  STA char
        PLA
        TAY
        PLA
        TAX
        LDA char
        CLC
        RTS
finish: LDA #0
        STA inline
        LDA #13
        BNE typed

; The clock of 60ths of a second, back to 0 after a day; and the row that holds RUN/STOP.
tick:   INC clock+2
        BNE today
        INC clock+1
        BNE today
        INC clock
today:  LDA clock+2
        CMP #$01
        LDA clock+1
        SBC #$1A
        LDA clock
        SBC #$4F
        BCC hours
        LDA #0
        STA clock
        STA clock+1
        STA clock+2
hours:  LDA $912F
        CMP $912F
        BNE hours
        STA stopkey
        RTS
stop:   LDA stopkey
        CMP #$FE
        BNE going
        PHP
        STA count
        PLP
going:  RTS
settime:SEI
        STA clock+2
        STX clock+1
        STY clock
        CLI
        RTS
gettime:SEI
        LDA clock+2
        LDX clock+1
        LDY clock
        CLI
        RTS
plot:   BCS where
        STX line
        STY column
        JSR place
where:  LDX line
        LDY column
        RTS
memorytop:
        BCC settop
        LDX memtop
        LDY memtop+1
settop: STX memtop
        STY memtop+1
        RTS
memorybottom:
        BCC setbottom
        LDX bottom
        LDY bottom+1
setbottom:
        STX bottom
        STY bottom+1
        RTS
file:   STA $B8
        STX $BA
        STY $B9
        RTS
name:   STA $B7
        STX $BB
        STY $BC
        RTS
absent: LDA #$80                ; no device
        STA status
        LDA #5
        SEC
        RTS
fine:   CLC
        RTS
channels:
        LDA #3
        STA $9A
        LDA #0
        STA $99
        CLC
        RTS

; The vectors.
restore:LDX #<vectors
        LDY #>vectors
        CLC
vector: STX pointer
        STY pointer+1
        LDY #31
each:   LDA $0314,Y
        BCS out
        LDA (pointer),Y
out:    STA (pointer),Y
        STA $0314,Y
        DEY
        BPL each
        RTS
vectors:.word $EABF, broken, interrupted, fine, fine, fine, fine, channels, input, output, stop, get, fine, broken, absent, absent

; Memory: pages 0, 2 and 3 to zeros, and what is there. $0400 and $2000 on tell what was added.
memory: LDA #0
        TAX
zeros:  STA $00,X
        STA $0200,X
        STA $0300,X
        INX
        BNE zeros
        LDX #$10
        LDA #$04
        JSR there
        BNE no3k
        LDX #$04
no3k:   LDA #$20
        JSR there
        BEQ added
        LDA #$1E
        STA screen
        BNE limits
added:  LDA #$20
upto:   CLC
        ADC #4
        CMP #$80
        BEQ whole
        JSR there
        BEQ upto
whole:  TAY
        LDA #$10
        STA screen
        LDX #$12
        TYA
limits: STX bottom+1
        STA memtop+1
        LDA #0
        STA bottom
        STA memtop
        LDA #$3C
        STA $B3
        LDA #$03
        STA $B4
        RTS
; Zero when there is memory at page A, which A still holds.
there:  STA pointer+1
        LDY #0
        LDA #$55
        STA (pointer),Y
        CMP (pointer),Y
        BNE tested
        ASL A
        STA (pointer),Y
        CMP (pointer),Y
tested: PHP
        LDA pointer+1
        PLP
        RTS

; The VIAs: the keyboard, the serial bus at rest, the timer.
devices:LDA #$7F
        STA $911E
        STA $912E
        LDA #$40
        STA $911B
        STA $912B
        LDA #$FE
        STA $911C
        LDA #$DE
        STA $912C
        LDX #0
        STX $9112
        STX $9123
        DEX
        STX $9122
        LDX #$80
        STX $9113
        LDA #0
        STA $911F
        LDA #$F7
        STA $9120
        LDA #$82
        STA $911E
        LDA #$C0
        STA $912E
        LDX #0                  ; 60 times a second, whichever the clock
        LDY #9
which2: LDA $9004
        CMP #140
        BCS fifty
        DEX
        BNE which2
        DEY
        BNE which2
        LDX #$89
        LDY #$42
        BNE timer
fifty:  LDX #$26
        LDY #$48
timer:  STX $9124
        STY $9125
        RTS

; RESTORE: a cartridge's own answer; with RUN/STOP, the start again.
interrupted:
        PHA
        TXA
        PHA
        TYA
        PHA
        LDA $9111
        JSR cartridge
        BNE plainly
        JMP ($A002)
plainly:JSR hours
        CMP #$FE
        BNE ignored
        JMP boot
ignored:JMP $FF56

message:STA messages
        RTS
readstatus:
        LDA status
        RTS
screensize:
        LDX #22
        LDY #23
        RTS
base:   LDX #$10
        LDY #$91
        RTS

none:
${text('NO PROGRAM IS IN THE\rPROGRAM PORT.')}
theirs:
${text('THIS PROGRAM NEEDS\rCOMMODORE\'S OWN ROMS.')}
break:
${text('THE PROGRAM STOPPED\rAT A BREAK.')}

.org $FD22
        JMP boot
.org $FD3F
        JMP cartridge
.org $FD52
        JMP restore
.org $FD57
        JMP vector
.org $FD8D
        JMP memory
.org $FDF9
        JMP devices
.org $FEA9
        SEI
        JMP ($0318)
.org $FEAD
        JMP interrupted
.org $FF56
        PLA
        TAY
        PLA
        TAX
        PLA
        RTI
.org $FF72
        PHA
        TXA
        PHA
        TYA
        PHA
        TSX
        LDA $0104,X
        AND #$10
        BNE brk
        JMP ($0314)
brk:    JMP ($0316)
.org $FF8A
        JMP restore
        JMP vector
        JMP message
        JMP fine                ; SECOND
        JMP fine                ; TKSA
        JMP memorytop
        JMP memorybottom
        JMP scan
        JMP fine                ; SETTMO
        JMP absent              ; ACPTR
        JMP absent              ; CIOUT
        JMP fine                ; UNTLK
        JMP fine                ; UNLSN
        JMP absent              ; LISTEN
        JMP absent              ; TALK
        JMP readstatus
        JMP file
        JMP name
        JMP ($031A)
        JMP ($031C)
        JMP ($031E)
        JMP ($0320)
        JMP ($0322)
        JMP ($0324)
        JMP ($0326)
        JMP absent              ; LOAD
        JMP absent              ; SAVE
        JMP settime
        JMP gettime
        JMP ($0328)
        JMP ($032A)
        JMP ($032C)
        JMP tick
        JMP screensize
        JMP plot
        JMP base
.org $FFFA
        .word $FEA9, $FD22, $FF72
`;

export function vic20Kernal(): Uint8Array {
  return image(assemble(KERNAL), 0xe000, 0x10000);
}

// The graphic signs, 64 to 127 of the screen's codes, 8 lines each, bit 7 the leftmost dot.
type Dot = (x: number, y: number) => boolean;
const draw = (dot: Dot): number[] => Array.from({ length: 8 }, (_, y) => Array.from({ length: 8 }, (_, x) => (dot(x, y) ? 128 >> x : 0)).reduce((a, b) => a | b, 0));
const across = (y: number, n = 1): Dot => (_, v) => v >= y && v < y + n;
const down = (x: number, n = 1): Dot => (u) => u >= x && u < x + n;
const both = (...dots: Dot[]): Dot => (x, y) => dots.some((d) => d(x, y));
const upTo = (dot: Dot, inside: Dot): Dot => (x, y) => dot(x, y) && inside(x, y);
// Lines from the middle, 2 dots thick: to the left, the right, the top and the bottom.
const [LEFT, RIGHT, TOP, BOTTOM]: Dot[] = [upTo(across(3, 2), (x) => x < 5), upTo(across(3, 2), (x) => x > 2), upTo(down(3, 2), (_, y) => y < 5), upTo(down(3, 2), (_, y) => y > 2)];
const quarter = (right: number, low: number): Dot => (x, y) => x >> 2 === right && y >> 2 === low;
const round = (cx: number, cy: number): Dot => (x, y) => { const r = Math.hypot(x - cx, y - cy); return r > 2.6 && r < 4.6 && Math.abs(x - 3.5) < 4 && (cx < 3.5 ? x >= cx : x <= cx) && (cy < 3.5 ? y >= cy : y <= cy); };
const checker: Dot = (x, y) => ((x >> 1) + (y >> 1)) % 2 === 0;
const picture = (hex: string): Dot => (x, y) => ((parseInt(hex.substr(y * 2, 2), 16) >> (7 - x)) & 1) === 1;
const slopeDown: Dot = (x, y) => Math.abs(x - y) < 1;
const slopeUp: Dot = (x, y) => Math.abs(x + y - 7) < 1;
const SIGNS: Dot[] = [
  across(3), picture('081c3e7f7f1c3e00'), down(3), across(3), across(2), across(1), across(5), down(2), // 64: lines, the spade
  down(5), round(0, 7), round(7, 0), round(0, 0), both(down(0), across(7)), slopeDown, slopeUp, both(down(0), across(0)), // 72: curves, corners, slopes
  both(down(7), across(0)), picture('003c7e7e7e7e3c00'), across(6), picture('367f7f7f3e1c0800'), down(1), round(7, 7), both(slopeDown, slopeUp), picture('003c424242423c00'), // 80
  picture('081c2a772a081c00'), down(6), picture('081c3e7f3e1c0800'), both(LEFT, RIGHT, TOP, BOTTOM), upTo(checker, (x) => x < 4), down(3, 2), picture('0000013e54141400'), (x, y) => x >= y, // 88
  () => false, down(0, 4), across(4, 4), across(0), across(7), down(0), checker, down(7), // 96: halves and edges
  upTo(checker, (_, y) => y > 3), (x, y) => x + y < 8, down(6, 2), both(TOP, BOTTOM, RIGHT), quarter(1, 1), both(TOP, RIGHT), both(LEFT, BOTTOM), across(6, 2), // 104
  both(RIGHT, BOTTOM), both(LEFT, RIGHT, TOP), both(LEFT, RIGHT, BOTTOM), both(TOP, BOTTOM, LEFT), down(0, 2), down(0, 3), down(5, 3), across(0, 2), // 112
  across(0, 3), across(5, 3), both(down(7), across(7)), quarter(0, 1), quarter(1, 0), both(TOP, LEFT), quarter(0, 0), both(quarter(0, 0), quarter(1, 1)), // 120
];
const POUND = [0x0e, 0x10, 0x10, 0x3c, 0x10, 0x70, 0x6e, 0x00];
const ARROW_UP = [0x00, 0x08, 0x1c, 0x2a, 0x08, 0x08, 0x08, 0x08];
const ARROW_LEFT = [0x00, 0x00, 0x10, 0x20, 0x7f, 0x20, 0x10, 0x00];
const letter = (c: number): number[] => Array.from({ length: 8 }, (_, y) => glyph(c, y) << 2);

// The character ROM: capitals and graphic signs, and the same with black and white exchanged; then small letters and capitals, likewise.
export function vic20Characters(): Uint8Array {
  const out: number[] = [];
  for (const small of [false, true]) {
    const set: number[][] = [];
    for (let code = 0; code < 128; code++) {
      const isLetter = (code & 31) >= 1 && (code & 31) <= 26;
      if (code === 28) set.push(POUND);
      else if (code === 30) set.push(ARROW_UP);
      else if (code === 31) set.push(ARROW_LEFT);
      else if (code < 32) set.push(letter(small && isLetter ? 96 + code : 64 + code));
      else if (code < 64) set.push(letter(code));
      else if (small && code < 96 && isLetter) set.push(letter(code));
      else if (small && code === 94) set.push(draw(checker));
      else if (small && (code === 95 || code === 105)) set.push(draw((x, y) => (code === 95 ? x - y + 8 : x + y) % 4 < 2));
      else if (small && code === 122) set.push([0x01, 0x03, 0x06, 0x6c, 0x78, 0x70, 0x60, 0x00]);
      else set.push(draw(SIGNS[code - 64]));
    }
    for (const invert of [0, 255]) for (const sign of set) out.push(...sign.map((b) => b ^ invert));
  }
  return Uint8Array.from(out);
}
