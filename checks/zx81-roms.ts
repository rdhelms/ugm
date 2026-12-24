// UGM's own ROM for the Sinclair ZX81 (machines/zx81), under UGM's licence, which starts programs without Sinclair's: 8 KiB.
//
// - It loads the .p file in UGM's program port (zx81.ugm) as Sinclair's ROM loads a tape: at $4009, into the system's
//   variables, the program and the display file. Then it goes to the line that NXTLIN
//   names, or to the first when it names none. It knows the statements that start
//   programs in machine code: any with USR and a number, REM, SLOW, FAST, CLS, SCROLL, PAUSE, GOTO, RUN and STOP. Any other
//   statement is BASIC's, of which there is none here: the screen says that the program needs Sinclair's ROM.
// - It shows the display file as the ULA wants it (zx81.ugm says how the two make the picture). Programs with pictures of their
//   own take part in that, so the routine is in the same steps, at the addresses that the published descriptions of such programs
//   give: $0038, $0066, $0207, $0220, $0229, $0281, $0292, $02A4 and $02B5, with IX as the way back from the lines at the top and bottom.
// - The routines that programs call are at their published addresses, with the effects that Ian Logan and Frank O'Hara's "The
//   Complete Timex TS1000 & Sinclair ZX81 ROM Disassembly" describes: $0010 (print a character), $02BB (the keyboard), $02E7 and
//   $0F23 (FAST), $07BD (a key's character), $08F5 (the place to print at), $0918, $0A2A (CLS), $0A52 (the display file to empty lines), $0B6B (print a string), $0C0E
//   (SCROLL), $0F2B (SLOW), $0F35 (PAUSE) and $0F46 (BREAK). $007E holds the keys' characters, and $1E00 the characters' shapes.
//   A program that goes to any other address of the ROM is told on the screen that it needs Sinclair's.
//
// None of it is made from Sinclair's ROM or its listing. The letters are those of Bedstead's glyphs (CC0-1.0) that
// checks/apple2-roms.ts has.

import { glyph } from './apple2-roms.ts';
import { assembleZ80 } from './z80asm.ts';

export const ZX81_FILES = ['machines/zx81/zx81.ugm', 'machines/z80/z80.ugm', 'machines/ay38910/ay38910.ugm'];

// The characters 0x0B to 0x3F as ASCII (# for the pound sign), and each character's code.
const SIGNS = '"#$:?()><=+-*/;,.0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const zx81Codes = (s: string): number[] => [...s].map((c) => (c === ' ' ? 0 : c === '\n' ? 0x76 : 0x0b + SIGNS.indexOf(c)));
const POUND = [0x06, 0x09, 0x08, 0x1c, 0x08, 0x08, 0x1f, 0x00];
// The shapes, 8 lines of 8 dots each: the signs 1 to 7 are the quarters by their bits (1 top left, 2 top right, 4 bottom left), 8 is
// grey, 9 grey below and 10 grey above.
function shape(code: number, line: number): number {
  if (code < 8) return line < 4 ? (code & 1 ? 0xf0 : 0) | (code & 2 ? 0x0f : 0) : code & 4 ? 0xf0 : 0;
  if (code < 11) return (code === 9 && line < 4) || (code === 10 && line > 3) ? 0 : line & 1 ? 0x55 : 0xaa;
  const sign = SIGNS[code - 0x0b];
  return (sign === '#' ? POUND[line] : glyph(sign.charCodeAt(0), line)) << 1;
}

const defb = (values: number[]): string => ` defb ${values.join(',')}`;
const text = (s: string): string => defb([...zx81Codes(s), 0xff]);
// The keys' characters by half-row, from SHIFT's (which has none): alone, and with SHIFT.
const KEYS = [...zx81Codes('ZXCVASDFGQWERT1234509876POIUY'), 0x76, ...zx81Codes('LKJH .MNB')];
const SHIFTED = [
  0x0e, 0x19, 0x0f, 0x18, 0xe3, 0xe1, 0xe4, 0xe5, 0xe2, 0xc0, 0xd9, 0xe0, 0xdb, 0xdd, 0x75, 0xda, 0xde, 0xdf, 0x72,
  0x77, 0x74, 0x73, 0x70, 0x71, 0x0b, 0x11, 0x10, 0x0d, 0xdc, 0x79, 0x14, 0x15, 0x16, 0xd8, 0x0c, 0x1a, 0x12, 0x13, 0x17,
];

const SOURCE = `
PPC equ 0x4007
D_FILE equ 0x400C
DF_CC equ 0x400E
VARS equ 0x4010
STKEND equ 0x401C
LAST_K equ 0x4025
MARGIN equ 0x4028
NXTLIN equ 0x4029
FRAMES equ 0x4034
S_POSN equ 0x4039
CDFLAG equ 0x403B
LINES equ 0x407D
VSYNC equ 27

 org 0
 out (0xFD),a
 jp boot
 defs 0x08-$,0xCF
 jp report
 defs 0x10-$,0xCF
 jp print
 defs 0x38-$,0xCF

; The interrupt at the end of each line of the display: C counts the lines within a character, B the lines of characters. From the
; interrupt to the next line's first character are always as many T-states.
 dec c
 jr nz,same
 dec b
 ld c,8
 pop hl               ; the next line of characters
 nop
 ret z
go: ld r,a
 ei
 jp (hl)
same: pop de
 ret z
 jp go
 defs 0x66-$,0xCF

; The NMI in each line at the top and the bottom: A' counts them.
 ex af,af'
 inc a
 jr z,last
 jp counted
counted: ex af,af'
 ret
last: ex af,af'
 jp display
 defs 0x7E-$,0xCF
${defb(KEYS)}
${defb(SHIFTED)}

display: push af
 push bc
 push de
 push hl
 ld hl,(D_FILE)
 set 7,h
 halt                 ; until the next line starts
 out (0xFD),a
 jp (ix)

 defs 0x0207-$,0xCF
; SLOW, if it is asked for (bit 6) and not on (bit 7).
slowfast: ld a,(CDFLAG)
 bit 6,a
 ret z
 bit 7,a
 ret nz
 or 0x80
 ld (CDFLAG),a
 jr frame
 defs 0x0220-$,0xCF
frame: push af
 push bc
 push de
 push hl
 jr field
 defs 0x0229-$,0xCF
; Between two pictures: the frames' count, the keys, and the vertical sync, always in as many T-states.
field: ld hl,(FRAMES)
 ld a,h
 and 0x80
 ld b,a
 dec hl
 ld a,h
 and 0x7F
 or b
 ld h,a
 ld (FRAMES),hl
 call keyboard
 ld (LAST_K),hl
 ld a,h
 and l
 cp 0xFF
 sbc a,a
 and 1
 ld hl,CDFLAG
 or (hl)
 ld (hl),a
 in a,(0xFE)
 jp vsync

 defs 0x0281-$,0xCF
; The picture: 24 lines of characters.
picture: ld a,i
 ld bc,0x1901
 ld a,0xF5
 call rows
 nop
 call margin
 jr field
 defs 0x0292-$,0xCF
; The lines at the bottom, or the top: the program goes on, and comes back to where IX says after them.
margin: pop ix
again: ld a,(MARGIN)
 neg
 inc a
 ex af,af'
 out (0xFE),a
 jr resume
 defs 0x02A4-$,0xCF
resume: pop hl
 pop de
 pop bc
 pop af
 ret
 defs 0x02B5-$,0xCF
rows: ld r,a
 ld a,0xDD
 ei
 jp (hl)

 defs 0x02BB-$,0xCF
; The keys held: L has a 0 for each half-row with a key, H a 0 in bits 1 to 5 for each key in one, and in bit 0 for SHIFT.
keyboard: ld l,0xFF
 ld d,0
 ld bc,0x7FFE
kb: in a,(c)
 cpl
 and 0x1F
 ld e,a
 or d
 ld d,a
 ld a,e
 cp 1
 sbc a,a
 or b
 and l
 ld l,a
 rrc b
 ld a,b
 inc a
 inc a
 jr nz,kb
 jr shiftrow
 defs 0x02E7-$,0xCF
; FAST: the processor's whole time is the program's.
setfast: ld a,(CDFLAG)
 bit 7,a
 ret z
 halt
 out (0xFD),a
 and 0x7F
 ld (CDFLAG),a
 ret
shiftrow: in a,(c)
 cpl
 and 0x1F
 ld e,a
 and 0x1E
 ld h,a
 or d
 ld d,a
 ld a,h
 cp 1
 sbc a,a
 or b
 and l
 ld l,a
 ld a,e
 rrca
 ld a,d
 rla
 cpl
 ld h,a
 ret
vsync: and 0x40       ; 55 lines at the top and bottom at 50 Hz, 31 at 60 Hz
 rrca
 rrca
 ld b,a
 rrca
 or b
 add a,31
 ld (MARGIN),a
 ld b,VSYNC
wait: djnz wait
 out (0xFF),a
 ld ix,picture
 jp again

; ----- the start -----
boot: ld hl,0x43FF    ; 1 KiB repeats itself
 ld (hl),0
 ld a,0x55
 ld (0x7FFF),a
 cp (hl)
 ld hl,0x8000
 jr nz,big
 ld h,0x44
big: ld sp,hl
 ld (0x4004),hl
 ld a,0x1E
 ld i,a
 im 1
 ld iy,0x4000
 in a,(0x5F)
 cp 2
 ld de,none
 jr nc,say
 out (0x57),a
 ld de,-48
 add hl,de
 ex de,hl             ; DE: where the program must end
 ld hl,0x4009
 in a,(0x57)
put: ld (hl),a
 inc hl
 in a,(0x5F)
 or a
 jr z,loaded
 or a
 sbc hl,de
 add hl,de
 in a,(0x57)
 jr c,put
 ld de,large
 jr say
loaded: ld hl,(NXTLIN)  ; a program that starts at no line starts at the first
 bit 6,(hl)
 jr z,named
 ld hl,LINES
 ld (NXTLIN),hl
named: ld hl,0xFFFF
 ld (LAST_K),hl
 ld hl,(0x4004)
 dec hl
 dec hl
 ld (0x4002),hl
 ld hl,CDFLAG
 ld a,(hl)
 and 0x40
 ld (hl),a
 xor a
 ld (0x4000),a
 call slowfast
 jp line

; A screen of its own with the text at DE.
say: out (0xFD),a
 ld hl,LINES
 ld (D_FILE),hl
 ld b,11
s1: ld (hl),0x76
 inc hl
 djnz s1
s2: ld a,(de)
 inc de
 cp 0xFF
 jr z,s3
 ld (hl),a
 inc hl
 jr s2
s3: ld b,14
s4: ld (hl),0x76
 inc hl
 djnz s4
 ld a,0x1E
 ld i,a
 ld a,0x40
 ld (CDFLAG),a
 call slowfast
stay: jr stay

; RST 8: a program's own report ends it; one from the ROM is an address that has no routine here.
report: pop hl
 ld a,h
 cp 0x40
 jr nc,ended
lacks: di
 out (0xFD),a
 ld sp,0x4400
 ld de,needs
 jr say
ended: ld iy,0x4000
 ld hl,CDFLAG
 set 6,(hl)
 call slowfast
 ld bc,0x0121
 call locate
 ld de,over
e1: ld a,(de)
 inc de
 cp 0xFF
 jr z,stay
 bit 6,(hl)
 jr nz,stay
 or 0x80
 ld (hl),a
 inc hl
 jr e1

; ----- the lines of the program -----
line: ld iy,0x4000
 ld hl,(NXTLIN)
 ld a,(hl)
 and 0xC0
 jr nz,ended
 ld d,(hl)
 inc hl
 ld e,(hl)
 ld (PPC),de
 inc hl
 ld e,(hl)
 inc hl
 ld d,(hl)
 inc hl
 push hl
 add hl,de
 ld (NXTLIN),hl
 pop hl
 ld a,(hl)
 cp 0xEA              ; REM
 jr z,line
 cp 0xE3              ; STOP
 jr z,ended
 push hl
 ld de,line
 cp 0xE4
 jr z,isslow
 cp 0xE5
 jr z,isfast
 cp 0xFB
 jr z,iscls
 cp 0xE7
 jr z,isscroll
u1: ld a,(hl)         ; a number in it for USR?
 inc hl
 cp 0x76
 jr z,nousr
 cp 0xD4
 jr z,usr
 cp 0x7E
 jr nz,u1
 ld bc,5
 add hl,bc
 jr u1
usr: pop de
 call number
 ld hl,line
 push hl
 push de
 ld b,d
 ld c,e
 ret
isslow: pop hl
 push de
 jp slow
isfast: pop hl
 push de
 jp fast
iscls: pop hl
 push de
 jp cls
isscroll: pop hl
 push de
 jp scroll
nousr: pop hl
 ld a,(hl)
 inc hl
 ld de,0
 cp 0xF7              ; RUN
 jr z,find
 cp 0xF2              ; PAUSE
 jr z,ispause
 cp 0xEC              ; GOTO
 jp nz,lacks
 call number
find: ld hl,LINES     ; the first line from DE on
f1: ld a,(hl)
 and 0xC0
 jp nz,ended
 ld b,(hl)
 inc hl
 ld c,(hl)
 dec hl
 ld a,c
 sub e
 ld a,b
 sbc a,d
 jr nc,f2
 inc hl
 inc hl
 ld c,(hl)
 inc hl
 ld b,(hl)
 inc hl
 add hl,bc
 jr f1
f2: ld (NXTLIN),hl
 jp line
ispause: call number
 ld b,d
 ld c,e
 call pause
 jp line

; DE: the number at HL, from its digits, or from the 5 bytes that follow them.
number: ld de,0
n1: ld a,(hl)
 inc hl
 or a
 jr z,n1
 cp 0x10              ; (
 jr z,n1
 cp 0xC5              ; VAL
 jr z,n1
 cp 0x0B              ; "
 jr z,n1
n2: cp 0x7E
 jr z,n3
 sub 0x1C
 cp 10
 jr nc,n5
 push hl
 ld h,d
 ld l,e
 add hl,hl
 add hl,hl
 add hl,de
 add hl,hl
 ld e,a
 ld d,0
 add hl,de
 ex de,hl
 pop hl
 ld a,(hl)
 inc hl
 jr n2
n3: ld b,(hl)         ; the exponent, plus 128
 inc hl
 ld d,(hl)
 inc hl
 ld e,(hl)
 set 7,d
 ld a,144
 sub b
 ret z
 jp c,lacks
 cp 17
 jp nc,n4
 ld b,a
n6: srl d
 rr e
 djnz n6
 ret
n4: ld de,0
 ret
n5: add a,0x1C
 cp 0x76              ; the line's end, a closing bracket or quotes, or a comma
 ret z
 cp 0x0B
 ret z
 cp 0x11
 ret z
 cp 0x1A
 ret z
 jp lacks

none: ${text('GIVE A PROGRAM TO START: A .P FILE')}
large: ${text('THIS PROGRAM IS TOO LARGE FOR\nTHE MEMORY')}
needs: ${text('THIS PROGRAM NEEDS\nTHE ROM OF SINCLAIR')}
over: ${text('THE PROGRAM HAS ENDED')}

 defs 0x07BD-$,0xCF
; The key BC (as the keyboard routine gives it in HL): HL is the address of its character, with carry, if it is one key.
decode: ld a,b
 cpl
 and 0x3E
 rrca
 ld d,a
 jr z,nokey
 dec a
 and d
 jr nz,nokey
 ld a,c
 cpl
 ld e,a
 or a
 jr z,nokey
 dec a
 and e
 jr nz,nokey
 ld hl,0x7D
d1: rrc d
 jr c,d2
 inc l
 jr d1
d2: jr decode2
nokey: or a
 ret
 defs 0x07F1-$,0xCF
 jp print
 defs 0x07F5-$,0xCF
 jp print
decode2: ld a,l
d3: rrc e
 jr c,d4
 add a,5
 jr d3
d4: bit 0,b
 jr nz,d5
 add a,39
d5: ld l,a
 ld de,0
 scf
 ret

; Prints the character A.
print: push hl
 push de
 push bc
 ld hl,(S_POSN)
 cp 0x76
 jr z,p2
 ld c,a
 dec l
 jr nz,p1
 push bc
 call newline
 pop bc
 ld hl,(S_POSN)
 dec l
p1: ld (S_POSN),hl
 ld hl,(DF_CC)
 bit 6,(hl)
 jr nz,p3
 ld (hl),c
 inc hl
 ld (DF_CC),hl
 jr p3
p2: call newline
p3: pop bc
 pop de
 pop hl
 ret
newline: ld bc,(S_POSN)
 ld c,33
 dec b
 jp nz,locate
 call scroll
 ld bc,0x0121
 jp locate

 defs 0x08F5-$,0xCF
; Printing goes on at line B, column C.
at: ld a,23
 cp b
 ret c
 ld a,31
 cp c
 ret c
 ld a,24
 sub b
 ld b,a
 ld a,33
 sub c
 ld c,a
 jr locate
 defs 0x0918-$,0xCF
; The same place as 24 - line in B and 33 - column in C; HL is its address.
locate: ld (S_POSN),bc
 ld a,24
 sub b
 ld hl,(D_FILE)
 inc hl
 jr z,l3
 ld d,a
l1: ld a,(hl)
 inc hl
 cp 0x76
 jr nz,l1
 dec d
 jr nz,l1
l3: ld a,33
 sub c
 jr z,l5
 ld d,a
l4: bit 6,(hl)
 jr nz,l5
 inc hl
 dec d
 jr nz,l4
l5: ld (DF_CC),hl
 ret

 defs 0x0A2A-$,0xCF
cls: jp clear
 defs 0x0A52-$,0xCF
; The display file from HL on becomes B empty lines and no more: what follows it moves down.
collapse: ld (hl),0x76
 inc hl
 djnz collapse
 ex de,hl
 ld hl,(VARS)
 push hl
 or a
 sbc hl,de
 ex (sp),hl           ; the bytes from VARS to STKEND
 push hl
 ld b,h
 ld c,l
 ld hl,(STKEND)
 or a
 sbc hl,bc
 ld b,h
 ld c,l
 inc bc
 pop hl
 ldir
 pop de
 ld hl,0
 or a
 sbc hl,de
 ld b,h
 ld c,l
; BC is added to VARS and the six addresses after it, to STKEND.
shifted: ld hl,VARS
 ld a,7
c1: ld e,(hl)
 inc hl
 ld d,(hl)
 ex de,hl
 add hl,bc
 ex de,hl
 ld (hl),d
 dec hl
 ld (hl),e
 inc hl
 inc hl
 dec a
 jr nz,c1
 ret
clear: ld hl,(VARS)     ; is the display file 25 + 24 * 32 bytes long?
 ld de,(D_FILE)
 or a
 sbc hl,de
 ld bc,793
 or a
 sbc hl,bc
 jr nc,c3
 ld a,(0x4005)        ; with less than 3 KiB of memory it stays as it is
 cp 0x4D
 jr c,c3
 ex de,hl
 ld hl,0
 or a
 sbc hl,de
 ld b,h
 ld c,l               ; BC: what it lacks
 push bc
 ld hl,(STKEND)
 push hl
 ld de,(VARS)
 or a
 sbc hl,de
 ex (sp),hl           ; the bytes from VARS to STKEND move up
 ld d,h
 ld e,l
 add hl,bc
 ex de,hl
 pop bc
 inc bc
 lddr
 pop bc
 call shifted
 ld hl,(D_FILE)       ; and the lines are laid out
 ld c,25
c2: ld (hl),0x76
 inc hl
 dec c
 jr z,c4
 ld b,32
c5: ld (hl),0
 inc hl
 djnz c5
 jr c2
c3: ld hl,(D_FILE)
 ld b,25
c6: ld a,(hl)
 cp 0x76
 jr z,c7
 ld (hl),0
 inc hl
 jr c6
c7: inc hl
 djnz c6
c4: ld bc,0x1821
 jp locate

 defs 0x0B6B-$,0xCF
; Prints the BC characters at DE.
string: ld a,b
 or c
 ret z
 ld a,(de)
 inc de
 dec bc
 rst 0x10
 jr string

 defs 0x0C0E-$,0xCF
; Every line moves up by one.
scroll: ld hl,(D_FILE)
 inc hl
 ld d,h
 ld e,l
 ld bc,32
 add hl,bc
 ld a,(hl)
 inc hl
 cp 0x76
 jp nz,cls
 ld bc,23*33
 ldir
 ex de,hl
 ld b,32
r1: ld (hl),0
 inc hl
 djnz r1
 ld bc,0x0221
 jp locate

 defs 0x0F23-$,0xCF
fast: ld hl,CDFLAG
 res 6,(hl)
 jp setfast
 defs 0x0F2B-$,0xCF
slow: ld hl,CDFLAG
 set 6,(hl)
 jp slowfast
 defs 0x0F35-$,0xCF
; Waits for BC frames, or a key.
pause: res 7,b
 ld (FRAMES),bc
 jp pausing
 defs 0x0F46-$,0xCF
; No carry while SPACE is held.
break: ld a,0x7F
 in a,(0xFE)
 rra
 ret
pausing: ld a,(CDFLAG)
 push af
 or 0x40
 ld (CDFLAG),a
 call slowfast
w1: ld hl,(FRAMES)
 ld a,h
 and 0x7F
 or l
 jr z,w2
 ld a,h
 cp 0x7F              ; counted past 0
 jr z,w2
 ld hl,(LAST_K)
 inc hl
 ld a,h
 or l
 jr z,w1
w2: ld hl,FRAMES+1
 set 7,(hl)
 pop af
 bit 6,a
 jp z,fast
 ret
 defs 0x1E00-$,0xCF
${Array.from({ length: 64 }, (_, code) => defb(Array.from({ length: 8 }, (_, line) => shape(code, line)))).join('\n')}
`;

// The routines whose addresses programs know.
const PLACES: Record<string, number> = {
  slowfast: 0x207, frame: 0x220, field: 0x229, picture: 0x281, margin: 0x292, resume: 0x2a4, rows: 0x2b5, keyboard: 0x2bb, setfast: 0x2e7,
  decode: 0x7bd, at: 0x8f5, locate: 0x918, cls: 0xa2a, string: 0xb6b, collapse: 0xa52, scroll: 0xc0e, fast: 0xf23, slow: 0xf2b, pause: 0xf35, break: 0xf46,
};

export function zx81Rom(): Uint8Array {
  const { memory, end, symbols } = assembleZ80(new Map([['rom.asm', SOURCE]]), 'rom.asm');
  for (const [name, at] of Object.entries(PLACES)) if (symbols.get(name) !== at) throw new Error(`zx81-roms: ${name} is at ${symbols.get(name)}`);
  if (end !== 0x2000) throw new Error(`zx81-roms: the ROM ends at ${end}`);
  return memory.slice(0, 0x2000);
}
