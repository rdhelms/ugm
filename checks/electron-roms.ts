// UGM's own start-up ROM for the Acorn Electron (machines/electron), under UGM's licence, which starts programs in machine code, from a
// cassette's image (.uef) or a cartridge, without any of Acorn's ROMs.
//
// 16 KiB at $C000. It has the routines, vectors and variables that "The Advanced User Guide for the Acorn Electron" (Holmes and
// Dickens, 1984) gives to the operating system, as far as programs in machine code were seen to need them:
// - OSWRCH: text in the seven modes, with windows, colours, the palette with flashing colours, a program's own characters 224 to 255,
//   and the scrolling by the picture's start address. PLOT and the graphics cursor do nothing, and there is no cursor on the screen.
// - OSRDCH and OSBYTE's keyboard calls, with the repeat of keys; OSBYTE's other calls below and the variables at $0236-$028F.
// - OSWORD 0 to 10: a line, the clocks, SOUND, ENVELOPE and the shape of a character. The one voice plays all channels in turn.
// - OSFILE, OSFIND, OSBGET and OSCLI (LOAD, RUN, FX, TAPE, OPT, HELP) for the files of a cassette, whose image it reads by UGM's port
//   (machines/electron/electron.ugm), so that no one waits for the tape to play. Nothing can be saved.
// - The interrupts through IRQ1V, and the event of the picture's end.
// As it starts it offers itself to a cartridge, by the service calls 1 to 3 and as a language, and then runs the cassette's first
// file. A file in BASIC it cannot run, and says so.
//
// None of it is made from Acorn's ROMs or their listings. The letters are those of Bedstead's glyphs (CC0-1.0) that
// checks/apple2-roms.ts has.

import { assemble, image } from '../test/asm6502.ts';
import { glyph } from './apple2-roms.ts';

export const ELECTRON_FILES = ['machines/electron/electron.ugm', 'machines/tape-deck/tape-deck.ugm', 'machines/mos6502/mos6502.ugm'];

const bytes = (list: number[]): string[] => Array.from({ length: Math.ceil(list.length / 16) }, (_, k) => ` .byte ${list.slice(k * 16, k * 16 + 16).map((n) => n & 0xff).join(',')}`);
const text = (words: string): string => `.byte ${[...words].flatMap((c) => (c === '\n' ? [10, 13] : [c.charCodeAt(0)])).join(',')},0`;

// The keys, by columns, from bit 0 on: the character, that with SHIFT, and the number that OSBYTE 129 and INKEY have for the key, which is
// its place on the BBC Micro's keyboard. $FF: no key.
const KEYS: [number, number, number][] = [
  [0x89, 0x5c, 0x79], [0x87, 0x5b, 0x69], [0, 0, 0xff], [32, 32, 0x62],
  [0x88, 0x5e, 0x19], [0x8a, 0x5f, 0x29], [13, 13, 0x49], [127, 127, 0x59],
  [45, 61, 0x17], [0x8b, 0x60, 0x39], [58, 42, 0x48], [0, 0, 0xff],
  [48, 64, 0x27], [80, 112, 0x37], [59, 43, 0x57], [47, 63, 0x68],
  [57, 41, 0x26], [79, 111, 0x36], [76, 108, 0x56], [46, 62, 0x67],
  [56, 40, 0x15], [73, 105, 0x25], [75, 107, 0x46], [44, 60, 0x66],
  [55, 39, 0x24], [85, 117, 0x35], [74, 106, 0x45], [77, 109, 0x65],
  [54, 38, 0x34], [89, 121, 0x44], [72, 104, 0x54], [78, 110, 0x55],
  [53, 37, 0x13], [84, 116, 0x23], [71, 103, 0x53], [66, 98, 0x64],
  [52, 36, 0x12], [82, 114, 0x33], [70, 102, 0x43], [86, 118, 0x63],
  [51, 35, 0x11], [69, 101, 0x22], [68, 100, 0x32], [67, 99, 0x52],
  [50, 34, 0x31], [87, 119, 0x21], [83, 115, 0x51], [88, 120, 0x42],
  [49, 33, 0x30], [81, 113, 0x10], [65, 97, 0x41], [90, 122, 0x61],
  [27, 27, 0x70], [0, 0, 0x40], [0, 0, 0x01], [0, 0, 0x00],
];

// Where each of the 16 numbers of a dot has its colour in the palette's registers: the register, 0 to 7, and the bit of its red, green
// and blue, which are 0 where the colour has them.
const PLACES = Array.from({ length: 16 }, (_, n) => {
  const even = [0, 6, 2, 4][((n >> 2) & 1) * 2 + (n & 1)];
  const k = ((n >> 3) & 1) * 2 + ((n >> 1) & 1);
  return [even + 1, 1 << k, n & 8 ? even : even + 1, n & 8 ? 1 << k : 16 << k, even, 16 << k];
});

// The periods of the 48 pitches of an octave, a quarter of a semitone apart, times 128. Pitch 89 is 440 Hz.
const PERIODS = Array.from({ length: 48 }, (_, p) => Math.round((31250 / (440 * 2 ** ((p - 89) / 48))) * 128));

// What each byte does to the check of a cassette's blocks.
const CHECKS = Array.from({ length: 256 }, (_, n) => Array.from({ length: 8 }).reduce((c: number) => ((c << 1) ^ (c & 0x8000 ? 0x1021 : 0)) & 0xffff, n << 8));

const BYTE_CALLS: [number, string][] = [
  [0, 'version'], [4, 'cursor_keys'], [9, 'flash_on'], [10, 'flash_off'], [11, 'delay'], [12, 'rate'], [13, 'event_off'], [14, 'event_on'], [15, 'flush'], [19, 'wait'], [20, 'done'],
  [21, 'flush_one'], [117, 'vdu_status'], [118, 'shift_state'], [120, 'done'], [121, 'scan_from'], [122, 'scan_all'], [124, 'no_escape'], [125, 'escape'], [126, 'heed'], [127, 'at_end'], [128, 'adval'],
  [129, 'inkey'], [130, 'high_order'], [131, 'program_start'], [132, 'program_end'], [133, 'end_in_mode'], [134, 'where'], [135, 'which_mode'], [138, 'insert'], [139, 'done'], [140, 'done'], [141, 'done'],
  [142, 'language'], [143, 'service'], [145, 'remove'], [152, 'examine'], [153, 'insert'], [160, 'vdu_variable'],
];

const ROM = `
; The zero page and the variables at the places that the guide gives, where it gives them.
STATUS = $D0                    ; bit 7: VDU 21 has switched the text off
INKOR = $D2                     ; for the text's colours: a line of a letter is OR-ed and then EOR-ed with these
INKEOR = $D3
PAPER = $D4                     ; a byte of the background
FROM = $D6
CELL = $D8
TMP = $DA
TMP2 = $DB
ROWAT = $DC
LINES = $DE
SHAPE = $E0
KEYCOL = $E2                    ; the interrupt's
KEYAT = $E4
OLDKEYS = $E6
LASTKEY = $EC                   ; the key that repeats, $FF none
REPEAT = $ED
ACCU = $EF
XREG = $F0
YREG = $F1
WORDS = $F2
SLOT = $F4
IRQA = $FC
ERROR = $FD
ESCAPED = $FF
TADDR = $B0                     ; the cassette: where to, where to start, the block
TEXEC = $B2
BLOCK = $B4
LENGTH = $B6
FLAG = $B8
CRC = $B9
CHUNK = $BB                     ; the bytes left in the chunk, 3
NAMED = $BE
WANTED = $C0
GIVEN = $C2                     ; bit 7: the address was given
VDUCODE = $C3
FILEBUF = $C4                   ; 0: no file is open
BUFAT = $C5
BUFLEN = $C6                    ; 0 also for 256
BUFLEFT = $C7                   ; 0: all of it has been read
COUNT = $C8

VECTORS = $0200
USERV = $0200
BRKV = $0202
IRQ1V = $0204
IRQ2V = $0206
EVNTV = $0220
VSYNCS = $0240
SCREEN_START = $0244
SOFT7 = $0282                   ; what the ULA's register 7 holds
LEFT = $0308
BOTTOM = $0309
RIGHT = $030A
TOP = $030B
TEXTX = $0318
TEXTY = $0319
QUEUE = $031B
COLUMNS = $034F                 ; the bytes of a letter: 8, 16 or 32
ORIGIN = $0350
ROWBYTES = $0352
SIZE = $0354                    ; the pages of the mode's memory
MODE = $0355
INK = $0357
BACK = $0358
COLOURS = $0360
COLOUR = $0361                  ; the 16 logical colours' colours
SHADOW = $0371                  ; the palette's registers, 8
NAME = $0380
HEADER = $038C
NEXTBLOCK = $039F
WRITTEN = $03A1                 ; the 5 bytes of TIME, and of the interval timer
TIMER = $03A6
KEYS_IN = $03AB
KEYS_OUT = $03AC
EVENTS = $03B0
KEYDELAY = $03BB
FLASHAT = $03BC
FIFTH = $03BD
SILENT = $03BE
KEYBUF = $03E0                  ; 32 bytes
SCOUNT = $0800                  ; the sound: how many wait, the one that plays, and 5 that wait of 4 bytes
SOUNDS = $0801
SLEFT = $0802                   ; twentieths of a second, $FF for ever
SPITCH = $0803
SENV = $0804                    ; the envelope, $FF none
SSTEP = $0805
SPART = $0806
SPARTLEFT = $0807
SBEND = $0808
SNOISE = $0809
SNOW = $080A                    ; 0 none, 1 a tone, 2 noise, 3 silence
SFIFTH = $080B
SQUEUE = $0810
ENVELOPES = $08C0
TAPEBUF = $0A00
ULA = $FE00
PORT = $FCE0
MORE = $FCE1

        .org $C000
start:  SEI
        CLD
        LDX #$FF
        TXS
        LDA #0
        STA ULA
        LDA ULA
        AND #2                  ; the power came on
        BNE fresh
        LDA $0258
        AND #2                  ; *FX 200,2: BREAK clears the memory
        BNE fresh
        LDA $0287
        CMP #$4C                ; a program's own way to go on after BREAK
        BNE again
        JSR settle
        SEC
        JSR $0287
        JMP again
fresh:  LDA #0
        STA CELL
        STA CELL+1
        TAY
        LDX #$80
        LDY #2
clear:  STA (CELL),Y
        INY
        BNE clear
        INC CELL+1
        DEX
        BNE clear
        STA CELL
        STA CELL+1
again:  JSR settle
        LDA #22
        JSR oswrch
        LDA #6
        JSR oswrch
        LDX #<hello
        LDY #>hello
        JSR print
        CLI
        JSR cartridge
        JSR first_file
idle:   JMP idle

; The variables and vectors as a program finds them.
settle: LDX #2                  ; all but the program's own way after BREAK
kept:   LDA $0287,X
        STA $0100,X
        DEX
        BPL kept
        LDX #0
        TXA
zero:   STA $0200,X
        STA $0300,X
        STA $0800,X
        STA $0900,X
        INX
        BNE zero
        LDX #2
keeps:  LDA $0100,X
        STA $0287,X
        DEX
        BPL keeps
        LDA #0
        LDX #$B0
page0:  STA 0,X
        INX
        BNE page0
        LDX #$35
vector: LDA vectors,X
        STA VECTORS,X
        DEX
        BPL vector
        LDX #$FF
        STX LASTKEY
        STX SENV
        LDA #25
        STA $0252
        STA $0253
        STA FLASHAT
        LDA #50
        STA $0254
        LDA #8
        STA $0255
        LDA #$0E
        STA $0243
        STA $0244
        LDA #$20                ; CAPS LOCK
        STA $025A
        LDA #$0A
        STA SLOT
        STA ULA+5
        LDA #$80                ; its lamp
        STA SOFT7
        LDA #6
        JSR new_mode
        LDA #$0C
        STA ULA
        RTS

hello:  ${text('UGM\n\n')}

vectors: .word none, on_error, on_irq, unasked, oscli0, byte0, word0, wrch0, rdch0, file0, args0, bget0, none, none, find0, none
        .word none, none, none, none, none, none, none, none, none, none, none

none:   RTS
unasked: LDA IRQA
        RTI

; ---- The interrupts
interrupt: STA IRQA
        PLA
        PHA
        AND #$10
        BNE broken
        JMP (IRQ1V)
broken: TXA                     ; BRK: the error's number and words come after it
        PHA
        TSX
        LDA $0103,X
        SEC
        SBC #1
        STA ERROR
        LDA $0104,X
        SBC #0
        STA ERROR+1
        PLA
        TAX
        LDA IRQA
        CLI
        JMP (BRKV)

on_error: JSR osnewl
        LDY #1
word:   LDA (ERROR),Y
        BEQ stuck
        JSR oswrch
        INY
        BNE word
stuck:  JMP stuck

on_irq: CLD
        TXA
        PHA
        TYA
        PHA
        LDA ULA
        STA KEYCOL
        AND #$0C
        BEQ others
        ASL A
        ASL A
        ORA SLOT                ; the flags of the picture's end and of the clock
        STA ULA+5
        LDA KEYCOL
        PHA
        JSR hundredth           ; both come 50 times a second
        PLA
        AND #4
        BEQ served
        JSR picture_end
served: PLA
        TAY
        PLA
        TAX
        LDA IRQA
        RTI
others: PLA
        TAY
        PLA
        TAX
        JMP (IRQ2V)

picture_end: INC VSYNCS
        DEC FLASHAT
        BNE steady
        LDA STATUS
        EOR #1
        STA STATUS
        AND #1
        TAX
        LDA $0252,X
        STA FLASHAT
        BNE turned
        INC FLASHAT             ; 0: this half lasts for ever
        LDA STATUS
        EOR #1
        STA STATUS
turned: JSR paint
steady: JSR keyboard
        LDA EVENTS+4
        BEQ quiet_end
        LDA #4
        JMP event
quiet_end: RTS

event:  PHP
        PHA
        LDX #0
        LDY #0
        JSR to_event
        PLA
        PLP
        RTS
to_event: JMP (EVNTV)

; A hundredth of a second: the clocks and the sound.
hundredth: LDX #0
tick:   INC WRITTEN,X
        BNE ticked
        INX
        CPX #5
        BNE tick
ticked: LDX #0
tock:   INC TIMER,X
        BNE tocked
        INX
        CPX #5
        BNE tock
        LDA EVENTS+5
        BEQ tocked
        LDA #5
        JSR event
tocked: LDA $0241
        ORA $0242
        BEQ sound
        LDA $0241               ; the time that OSBYTE 129 waits
        BNE less
        DEC $0242
less:   DEC $0241

sound:  LDA SNOW
        BEQ next_sound
        JMP plays
next_sound: LDA SCOUNT
        BEQ hush
        LDA SQUEUE              ; the channel, the loudness, the pitch, the time
        STA SOUNDS
        LDA SQUEUE+1
        LDY #$FF
        LDX #3
        CMP #0
        BEQ loud
        LDX #1
        CMP #$80
        BCS loud                ; -15 to -1
        SEC
        SBC #1
        AND #$0F
        ASL A
        ASL A
        ASL A
        ASL A
        TAY
        LDX #1
loud:   LDA SOUNDS
        AND #3
        BNE voice
        CPX #3
        BEQ voice
        LDX #2
voice:  STX SNOW
        STY SENV
        LDA SQUEUE+2
        STA SPITCH
        LDA SQUEUE+3
        STA SLEFT
        LDA #5
        STA SFIFTH
        LDA #0
        STA SBEND
        STA SPART
        LDA #1
        STA SSTEP
        STA SPARTLEFT
        CPY #$FF
        BEQ shift_queue
        LDA ENVELOPES+4,Y
        STA SPARTLEFT
        LDA ENVELOPES,Y
        AND #$7F
        STA SSTEP
shift_queue: LDX #0
shifts: LDA SQUEUE+4,X
        STA SQUEUE,X
        INX
        CPX #16
        BNE shifts
        DEC SCOUNT
        JMP tune
hush:   LDA SOFT7
        AND #$F9
        STA SOFT7
        STA ULA+7
        RTS

plays:  LDA SLEFT
        CMP #$FF
        BEQ bend
        DEC SFIFTH
        BNE bend
        LDX #5
        STX SFIFTH
        DEC SLEFT
        BNE bend
sound_over: LDA #0
        STA SNOW
        JMP next_sound
bend:   LDY SENV
        CPY #$FF
        BEQ tune
        DEC SSTEP
        BNE tune
        LDA ENVELOPES,Y
        AND #$7F
        STA SSTEP
        LDX SPART
        CPX #3
        BEQ tune
        LDA SPARTLEFT
        BNE in_part
        INX
        CPX #3
        BNE part
        LDA ENVELOPES,Y
        BMI last_part           ; bit 7: only once
        LDX #0
        STX SBEND
part:   STX SPART
        TXA
        CLC
        ADC SENV
        TAY
        LDA ENVELOPES+4,Y
        STA SPARTLEFT
        BEQ tune
        BNE in_part
last_part: STX SPART
        JMP tune
in_part: DEC SPARTLEFT
        LDA SENV
        CLC
        ADC SPART
        TAY
        LDA ENVELOPES+1,Y
        CLC
        ADC SBEND
        STA SBEND

; The voice as SNOW, SPITCH and SBEND say.
tune:   LDA SNOW
        CMP #3
        BNE not_hush_1
        JMP hush
not_hush_1:
        CMP #2
        BNE a_tone
        LDA SNOISE              ; noise: another period each time
        ASL A
        BCC odd
        EOR #$1D
odd:    ADC #0
        ORA #1
        STA SNOISE
        AND #$3F
        ORA #$10
        BNE period
a_tone: LDA SPITCH
        CLC
        ADC SBEND
        LDX #0
        SEC
octave: SBC #48
        BCC octaves
        INX
        BNE octave
octaves: ADC #48
        TAY
        LDA periods_low,Y
        STA KEYCOL
        LDA periods_high,Y
halve:  DEX
        BMI halved
        LSR A
        ROR KEYCOL
        JMP halve
halved: ASL KEYCOL              ; the table's numbers are 128 times too great
        ROL A
        SEC
        SBC #1
period: STA ULA+6
        LDA SOFT7
        AND #$F9
        ORA #2
        STA SOFT7
        STA ULA+7
        RTS

; The keyboard, 50 times a second: a key that was not held before gives its character, and gives it again while it is held.
keyboard: LDA #8
        STA ULA+5
        LDY #0
        LDX #0
        STX KEYCOL+1
        LDA #$FF
        STA REPEATED
kcol:   LDA columns_low,X
        STA KEYAT
        LDA columns_high,X
        STA KEYAT+1
        LDA (KEYAT),Y
        STA KEYCOL
        CPX #13
        BNE plain
        AND #3                  ; of the last column only ESCAPE and CAPS LK do something by themselves
plain:  EOR HELD,X
        AND KEYCOL              ; held now, and not before
        BEQ not_new
        CPX #13
        BNE new_key
        AND #3
        BEQ not_new
new_key: JSR number
        STA REPEATED
not_new: LDA KEYCOL
        STA HELD,X
        INX
        CPX #14
        BNE kcol
        LDA #$0C
        STA ULA+5
        LDA SLOT
        STA ULA+5
        LDA REPEATED
        CMP #$FF
        BNE pressed
        LDX LASTKEY
        CPX #$FF
        BEQ no_key
        TXA                     ; is it held yet
        LSR A
        LSR A
        TAY
        TXA
        AND #3
        TAX
        LDA HELD,Y
        AND bits,X
        BNE holds
        LDA #$FF
        STA LASTKEY
no_key: RTS
holds:  LDA $0254
        BEQ no_key
        DEC REPEAT
        BNE no_key
        LDA $0255
        LSR A
        ADC #0
        STA REPEAT
        LDX LASTKEY
        JMP give
pressed: STA LASTKEY
        TAX
        LDA $0254
        LSR A
        ADC #0
        STA REPEAT
        CPX #53                 ; CAPS LK, by itself
        BNE give
        LDA $025A
        EOR #$20
        STA $025A
        LDA SOFT7               ; its lamp
        EOR #$80
        STA SOFT7
        STA ULA+7
        RTS
give:   LDA HELD+13
        AND #8
        BNE with_shift
        LDA characters,X
        CMP #65
        BCC character
        CMP #91
        BCS character
        LDY $025A               ; CAPS LOCK
        BNE character
        ORA #$20
        BNE character
with_shift: LDA shifted,X
character: TAY
        BEQ no_key
        LDA HELD+13
        AND #4                  ; CTRL
        BEQ gives
        TYA
        AND #$1F
        TAY
gives:  CPY #27
        BNE put_key
        LDA $0275               ; *FX 229: ESCAPE is a character
        BNE put_key
        LDA $0258
        AND #1
        BNE no_key
        LDA #$80
        STA ESCAPED
        LDA EVENTS+6
        BEQ no_key
        LDA #6
        JMP event
put_key: TYA
into_buffer: LDX KEYS_IN        ; C = 1: it was full
        PHA
        INX
        TXA
        AND #31
        CMP KEYS_OUT
        BEQ is_full
        TAX
        PLA
        LDY KEYS_IN
        STA KEYBUF,Y
        STX KEYS_IN
        CLC
        RTS
is_full: PLA
        SEC
        RTS
REPEATED = $03C0
HELD = $03C1                    ; the columns' keys, 14 bytes

number: PHA                     ; the number of the key whose bit A has in column X
        TXA
        ASL A
        ASL A
        STA KEYAT
        PLA
low_bit: LSR A
        BCS its_bit
        INC KEYAT
        BNE low_bit
its_bit: LDA KEYAT
        RTS

; Whether the key with OSBYTE's number X is held: Z = 0.
is_held: TXA
        LDX #55
look:   CMP numbers,X
        BEQ known
        DEX
        BPL look
        LDA #0
        RTS
known:  TXA
        LSR A
        LSR A
        TAY
        TXA
        AND #3
        TAX
        PHP
        SEI
        LDA columns_low,Y
        STA KEYAT
        LDA columns_high,Y
        STA KEYAT+1
        LDA #8
        STA ULA+5
        LDY #0
        LDA (KEYAT),Y
        AND bits,X
        TAX
        LDA #$0C
        STA ULA+5
        LDA SLOT
        STA ULA+5
        PLP
        TXA
        RTS

; A character from the keyboard: C = 1 after ESCAPE.
rdch0:  LDA ESCAPED
        BMI was_escape
        TXA
        PHA
        LDX KEYS_OUT
        CPX KEYS_IN
        BEQ no_char
        LDA KEYBUF,X
        STA TMP
        INX
        TXA
        AND #31
        STA KEYS_OUT
        PLA
        TAX
        LDA TMP
        CLC
        RTS
no_char: PLA
        TAX
        JMP rdch0
was_escape: LDA #27
        SEC
        RTS

; ---- OSWRCH
wrch0:  PHA
        STA VDUCODE
        TXA
        PHA
        TYA
        PHA
        LDA VDUCODE
        JSR vdu
        PLA
        TAY
        PLA
        TAX
        PLA
        CLC
        RTS

vdu:    LDX $026A               ; the bytes that a code still waits for, below 0
        BEQ no_wait
        STA QUEUE-$F7,X
        INC $026A
        BNE vdu_done
        LDX QUEUED
        JMP obey
no_wait: CMP #127
        BEQ a_code
        CMP #32
        BCS a_letter
a_code: CMP #127
        BNE low_code
        LDA #32                 ; DELETE has the place after the codes
        TAX
        JMP obey
low_code: TAX
        LDY waits,X
        BEQ obey
        STX QUEUED
        STY $026A
        RTS
QUEUED = $0324
obey:   LDA STATUS
        BPL obeyed
        CPX #6
        BNE vdu_done
obeyed: TXA
        ASL A
        TAX
        LDA codes+1,X
        PHA
        LDA codes,X
        PHA
vdu_done: RTS
a_letter: BIT STATUS
        BMI vdu_done
        JSR letter
        INC TEXTX
        LDA RIGHT
        CMP TEXTX
        BCS vdu_done
        JSR carriage
        JMP down

; The address of the text cursor's cell.
cell:   LDA TEXTY
        STA ROWAT
row_cell: LDA ROWAT             ; five times the row, by 64 or 128
        ASL A
        ASL A
        ADC ROWAT
        LDX #0
        STX CELL
        LSR A
        ROR CELL
        LDY ROWBYTES+1
        CPY #2
        BEQ by_128
        LSR A
        ROR CELL
by_128: STA CELL+1
        LDA TEXTX               ; and the column
        STX TMP
        ASL A
        ROL TMP
        ASL A
        ROL TMP
        ASL A
        ROL TMP
        LDY COLUMNS
        CPY #8
        BEQ added
        ASL A
        ROL TMP
        CPY #16
        BEQ added
        ASL A
        ROL TMP
added:  CLC
        ADC CELL
        STA CELL
        LDA CELL+1
        ADC TMP
        STA CELL+1
        CLC
        LDA CELL
        ADC ORIGIN
        STA CELL
        LDA CELL+1
        ADC ORIGIN+1
        BPL inside
        SEC
        SBC SIZE
inside: STA CELL+1
        RTS

letter: PHA
        JSR cell
        PLA
        LDX #0                  ; eight lines a shape
        STX SHAPE+1
        CMP #128
        BCS own
        SEC
        SBC #32
        ASL A
        ASL A
        ROL SHAPE+1
        ASL A
        ROL SHAPE+1
        CLC
        ADC #<font
        STA SHAPE
        LDA SHAPE+1
        ADC #>font
        STA SHAPE+1
        BNE shaped
own:    AND #31                 ; the characters from 128 on: 32 shapes, four times
        ASL A
        ASL A
        ASL A
        STA SHAPE
        LDA #$0C
        STA SHAPE+1
shaped: LDY #7
        LDA COLUMNS
        CMP #8
        BNE coloured
dots:   LDA (SHAPE),Y
        ORA INKOR
        EOR INKEOR
        STA (CELL),Y
        DEY
        BPL dots
        RTS
coloured: CMP #16
        BNE in_16
dots4:  LDA (SHAPE),Y
        PHA
        LSR A
        LSR A
        LSR A
        LSR A
        TAX
        LDA twice,X
        JSR put_dots
        PLA
        AND #15
        TAX
        LDA twice,X
        PHA
        TYA
        ORA #8
        TAY
        PLA
        JSR put_dots
        TYA
        AND #7
        TAY
        DEY
        BPL dots4
        RTS
in_16:  LDA (SHAPE),Y
        STA TMP
pair:   LDA #0
        ASL TMP
        ROL A
        ASL TMP
        ROL A
        TAX
        LDA pairs,X
        JSR put_dots
        TYA
        CLC
        ADC #8
        TAY
        CPY #32
        BCC pair
        SBC #33
        TAY
        BPL in_16
        RTS
put_dots: ORA INKOR
        EOR INKEOR
        STA (CELL),Y
        RTS

back:   DEC TEXTX
        BMI back_line
        LDA TEXTX
        CMP LEFT
        BCS moved
back_line: LDA RIGHT
        STA TEXTX
up:     DEC TEXTY
        BMI at_top
        LDA TEXTY
        CMP TOP
        BCS moved
at_top: LDA TOP
        STA TEXTY
        JMP scroll_down
forward: INC TEXTX
        LDA RIGHT
        CMP TEXTX
        BCS moved
        JSR carriage
down:   INC TEXTY
        LDA BOTTOM
        CMP TEXTY
        BCS moved
        STA TEXTY
        JMP scroll_up
moved:  RTS
carriage: LDA LEFT
        STA TEXTX
        RTS
rub_out: JSR back
        LDA #32
        JMP letter
home:   LDA LEFT
        STA TEXTX
        LDA TOP
        STA TEXTY
        RTS
tab:    CLC
        LDA QUEUE+7
        ADC LEFT
        CMP RIGHT
        BEQ tab_y
        BCS moved
tab_y:  STA TMP
        CLC
        LDA QUEUE+8
        ADC TOP
        CMP BOTTOM
        BEQ tabbed
        BCS moved
tabbed: STA TEXTY
        LDA TMP
        STA TEXTX
        RTS

; Whether the window is the whole screen: Z = 1.
whole:  LDX MODE
        LDA LEFT
        ORA TOP
        BNE not_whole
        LDA RIGHT
        CMP last_column,X
        BNE not_whole
        LDA BOTTOM
        CMP last_row,X
not_whole: RTS

cls:    JSR whole
        BNE clear_window
        LDX MODE                ; the whole screen goes back to the start of the mode's memory
        LDA #0
        STA ORIGIN
        STA CELL
        LDA first_page,X
        STA ORIGIN+1
        STA CELL+1
        JSR show_origin
        LDY #0
        LDA PAPER
fill:   STA (CELL),Y
        INY
        BNE fill
        INC CELL+1
        BPL fill
        JMP home
clear_window: LDA TOP
clears: STA TEXTY
        JSR clear_row
        LDA TEXTY
        CLC
        ADC #1
        CMP BOTTOM
        BEQ clears
        BCC clears
        JMP home

; The row TEXTY of the window, in the background's colour.
clear_row: LDA TEXTX
        PHA
        LDA LEFT
        STA TEXTX
clear_cell: JSR cell
        LDY COLUMNS
        DEY
        LDA PAPER
clear_line: STA (CELL),Y
        DEY
        BPL clear_line
        INC TEXTX
        LDA RIGHT
        CMP TEXTX
        BCS clear_cell
        PLA
        STA TEXTX
        RTS

show_origin: LDA ORIGIN+1
        LSR A
        STA ULA+3
        LDA ORIGIN
        ROR A
        STA ULA+2
        RTS

scroll_up: JSR whole
        BNE copy_up
        CLC
        LDA ORIGIN
        ADC ROWBYTES
        STA ORIGIN
        LDA ORIGIN+1
        ADC ROWBYTES+1
        BPL set_origin
        SEC
        SBC SIZE
set_origin: STA ORIGIN+1
        JSR show_origin
        JMP clear_row
scroll_down: JSR whole
        BNE copy_down
        SEC
        LDA ORIGIN
        SBC ROWBYTES
        STA ORIGIN
        LDA ORIGIN+1
        SBC ROWBYTES+1
        LDX MODE
        CMP first_page,X
        BCS set_origin
        ADC SIZE
        JMP set_origin
copy_up: LDA TOP
        STA LINES
up_rows: LDA LINES
        CMP BOTTOM
        BEQ copied
        STA LINES+1
        INC LINES
        LDA LINES
        JSR copy_row
        JMP up_rows
copy_down: LDA BOTTOM
        STA LINES
down_rows: LDA LINES
        CMP TOP
        BEQ copied
        STA LINES+1
        DEC LINES
        LDA LINES
        JSR copy_row
        JMP down_rows
copied: JMP clear_row
; The row A of the window to the row LINES+1.
copy_row: STA FROMROW
        LDA TEXTX
        PHA
        LDA LEFT
        STA TEXTX
copy_cell: LDA FROMROW
        STA ROWAT
        JSR row_cell
        LDA CELL
        STA FROM
        LDA CELL+1
        STA FROM+1
        LDA LINES+1
        STA ROWAT
        JSR row_cell
        LDY COLUMNS
        DEY
copy_line: LDA (FROM),Y
        STA (CELL),Y
        DEY
        BPL copy_line
        INC TEXTX
        LDA RIGHT
        CMP TEXTX
        BCS copy_cell
        PLA
        STA TEXTX
        RTS
FROMROW = $0325

mode:   LDA QUEUE+8
new_mode: AND #7
        CMP #7
        BNE known_mode
        LDA #6
known_mode: STA MODE
        TAX
        LDA #0
        STA $026A
        STA ROWBYTES
        STA ORIGIN
        LDA STATUS
        AND #1
        STA STATUS
        LDA first_page,X
        STA ORIGIN+1
        LDA #$80
        SEC
        SBC first_page,X
        STA SIZE
        LDA letter_bytes,X
        STA COLUMNS
        LDA #$80
        STA ROWBYTES
        LDA #2
        CPX #4
        BCC long_rows
        LDA #$40
        STA ROWBYTES
        LDA #1
long_rows: STA ROWBYTES+1
        LDA colour_mask,X
        STA COLOURS
        TXA
        ASL A
        ASL A
        ASL A
        STA TMP
        LDA SOFT7
        AND #$C7
        ORA TMP
        STA SOFT7
        STA ULA+7
        JSR windows
        JSR usual_colours
        JMP cls

windows: LDX MODE
        LDA #0
        STA LEFT
        STA TOP
        LDA last_column,X
        STA RIGHT
        LDA last_row,X
        STA BOTTOM
        JMP home

window: LDX MODE                ; left, bottom, right, top
        LDA QUEUE+7
        CMP QUEUE+5
        BCC no_window
        CMP last_column,X
        BEQ width_fits
        BCS no_window
width_fits: LDA QUEUE+6
        CMP QUEUE+8
        BCC no_window
        CMP last_row,X
        BEQ height_fits
        BCS no_window
height_fits: LDX #3
set_window: LDA QUEUE+5,X
        STA LEFT,X
        DEX
        BPL set_window
        LDA TEXTX
        CMP LEFT
        BCC goes_home
        CMP RIGHT
        BEQ keeps_x
        BCS goes_home
keeps_x: LDA TEXTY
        CMP TOP
        BCC goes_home
        CMP BOTTOM
        BEQ no_window
        BCC no_window
goes_home: JMP home
no_window: RTS

usual_colours: LDX #15
usual:  TXA
        AND COLOURS
        CPX #0
        LDY COLOURS
        CPY #1
        BNE four
        TAY
        LDA of_2,Y
        JMP usual_one
four:   CPY #3
        BNE usual_one
        TAY
        LDA of_4,Y
usual_one: STA COLOUR,X
        DEX
        BPL usual
        LDA #0
        STA BACK
        LDA COLOURS
        CMP #15
        BNE ink_of
        LDA #7
ink_of: STA INK
        JSR inks
        JMP paint

colour: LDA QUEUE+8
        BMI background
        AND COLOURS
        STA INK
        JMP inks
background: AND COLOURS
        STA BACK
; A letter's line g gives (g OR INKOR) EOR INKEOR: the ink's byte where g is 1, the paper's where it is 0.
inks:   LDA INK
        JSR full
        EOR #$FF
        STA INKEOR
        LDA BACK
        JSR full
        STA PAPER
        EOR INKEOR
        STA INKOR
        RTS
; The byte whose dots all have the colour A.
full:   LDX COLOURS
        CPX #1
        BNE more_than_2
        TAX
        LDA all_2,X
        RTS
more_than_2: CPX #3
        BNE more_than_4
        TAX
        LDA all_4,X
        RTS
more_than_4: TAX
        LDA all_16,X
        RTS

palette: LDA QUEUE+4            ; a logical colour, its colour
        AND COLOURS
        TAX
        LDA QUEUE+5
        AND #15
        STA COLOUR,X
; The colours to the ULA. Colours 8 to 15 turn into their opposites and back.
paint:  PHP
        SEI
        TXA
        PHA
        TYA
        PHA
        LDA #$FF
        LDX #7
white:  STA SHADOW,X
        DEX
        BPL white
        LDX #15
paints: STX PLACE
        LDA COLOURS
        CMP #15
        BEQ sixteen
        CMP #3
        BEQ of_four
        TXA                     ; the number's highest bit is the colour of 2, and its bits 3 and 1 that of 4
        LSR A
        LSR A
        LSR A
        JMP logical
of_four: TXA
        LSR A
        AND #1
        CPX #8
        BCC logical
        ORA #2
        BNE logical
sixteen: TXA
logical: TAY
        LDA COLOUR,Y
        CMP #8
        BCC steady_colour
        PHA
        LDA STATUS
        LSR A
        PLA
        BCC steady_colour
        EOR #7
steady_colour: STA PHYSICAL
        LDA PLACE               ; six bytes a number
        ASL A
        ADC PLACE
        ASL A
        TAX
        LDY #3
component: LSR PHYSICAL
        BCC absent
        TYA
        PHA
        LDY places,X
        LDA places+1,X
        EOR #$FF
        AND SHADOW,Y
        STA SHADOW,Y
        PLA
        TAY
absent: INX
        INX
        DEY
        BNE component
        LDX PLACE
        DEX
        BPL paints
        LDX #7
to_ula: LDA SHADOW,X
        STA ULA+8,X
        DEX
        BPL to_ula
        PLA
        TAY
        PLA
        TAX
        PLP
        RTS
PLACE = $0326
PHYSICAL = $0327

define: LDA QUEUE               ; a character's shape, eight lines
        CMP #128
        BCS not_no_window_2
        JMP no_window
not_no_window_2:
        JSR own_shape
        LDY #7
defines: LDA QUEUE+1,Y
        STA (SHAPE),Y
        DEY
        BPL defines
        RTS
own_shape: AND #31
        ASL A
        ASL A
        ASL A
        STA SHAPE
        LDA #$0C
        STA SHAPE+1
        RTS

switch_on: LDA STATUS
        AND #$7F
        STA STATUS
        RTS
switch_off: LDA STATUS
        ORA #$80
        STA STATUS
        RTS
bell:   LDX #<bell_sound
        LDY #>bell_sound
        LDA #7
        JMP osword
bell_sound: .byte 1,0,$F1,$FF,192,0,2,0

osnewl0: LDA #10
        JSR oswrch
        LDA #13
        JMP oswrch

print:  STX WORDS
        STY WORDS+1
        LDY #0
prints: LDA (WORDS),Y
        BEQ printed
        JSR oswrch
        INY
        BNE prints
printed: RTS

; ---- OSBYTE
byte0:  PHA
        PHP
        CLI
        STA ACCU
        STX XREG
        STY YREG
        CMP #166
        BCS variable
        LDX #BYTES
search: CMP calls-1,X
        BEQ found
        DEX
        BNE search
        LDX #$FF                ; a call that is not here
        PLP
        PLA
        RTS
found:  LDA calls_high-1,X
        STA CALL+1
        LDA calls_low-1,X
        STA CALL
        JSR called
        PLP
        LDA CARRY
        LSR A
        PLA
        RTS
called: LDA #0
        STA CARRY
        LDX XREG
        LDY YREG
        JMP (CALL)
CALL = $CA
CARRY = $0328
variable: TAX                   ; the variable becomes itself AND Y, EOR X
        LDA $0190,X
        PHA
        AND YREG
        EOR XREG
        STA $0190,X
        LDY $0191,X
        PLA
        TAX
        PLP
        PLA
        RTS

done:   RTS
version: LDX #0
        RTS
cursor_keys: LDY $027D
        STX $027D
        TYA
        TAX
        RTS
flash_on: LDY $0252
        STX $0252
        JMP flash_new
flash_off: LDY $0253
        STX $0253
flash_new: LDA #1
        STA FLASHAT
        TYA
        TAX
        RTS
delay:  LDY $0254
        STX $0254
        TYA
        TAX
        RTS
rate:   LDY $0255
        STX $0255
        TYA
        TAX
        RTS
event_off: LDA #0
        BEQ event_set
event_on: LDA #1
event_set: LDY EVENTS,X
        STA EVENTS,X
        TYA
        TAX
        RTS
flush:  CPX #0
        BNE flush_keys
        JSR flush_sound
        JMP flush_keys
flush_one: CPX #0
        BEQ flush_keys
        CPX #4
        BCC done
flush_sound: PHP
        SEI
        LDA #0
        STA SCOUNT
        STA SNOW
        JSR hush
        PLP
        RTS
flush_keys: LDA KEYS_IN
        STA KEYS_OUT
        RTS
wait:   LDA VSYNCS
waits_on: CMP VSYNCS
        BEQ waits_on
        RTS
vdu_status: LDX STATUS
        RTS
shift_state: LDX #0
        RTS
scan_all: LDX #16
scan_from: TXA
        BMI one_key
        STA SCANNED             ; the lowest number from X on that is held
        LDX #55
        LDA #$FF
        STA LOWEST
scan:   STX SCANAT
        LDA numbers,X
        BMI not_lower
        CMP SCANNED
        BCC not_lower
        CMP LOWEST
        BCS not_lower
        PHA
        TAX
        JSR is_held
        BEQ not_down
        PLA
        STA LOWEST
        PHA
not_down: PLA
not_lower: LDX SCANAT
        DEX
        BPL scan
        LDX LOWEST
        RTS
one_key: AND #$7F
        TAX
        JSR is_held
        BEQ is_up
        LDX #$80
        RTS
is_up:  LDX #0
        RTS
SCANNED = $0329
LOWEST = $032A
SCANAT = $032B
no_escape: LDA #0
        STA ESCAPED
        RTS
escape: LDA #$80
        STA ESCAPED
        RTS
heed:   LDX #0
        BIT ESCAPED
        BPL heeded
        LDX #$FF
        STX SCANNED
        JSR flush_keys
        JSR flush_sound
        LDX SCANNED
heeded: LDA #0
        STA ESCAPED
        RTS
at_end: LDX #0
        LDA BUFLEFT
        BNE heeded_not
        LDA FLAG
        BPL heeded_not
        LDX #$FF
heeded_not: RTS
adval:  TXA
        BMI buffers
        LDX #0                  ; no joysticks
        LDY #0
        RTS
buffers: CMP #$FF
        BNE sounds
        SEC
        LDA KEYS_IN
        SBC KEYS_OUT
        AND #31
        JMP adval_x
sounds: CMP #$FC
        BCS none_free
        LDA #5                  ; three bytes each
        SEC
        SBC SCOUNT
        STA TMP
        ASL A
        ADC TMP
adval_x: TAX
        LDY #0
        RTS
none_free: LDA #0
        BEQ adval_x
inkey:  TYA
        BMI by_number
        STX $0241
        STY $0242
inkey_wait: LDA ESCAPED
        BMI inkey_escape
        LDX KEYS_OUT
        CPX KEYS_IN
        BEQ inkey_none
        JSR rdch0
        TAX
        LDY #0
        RTS
inkey_none: LDA $0241
        ORA $0242
        BNE inkey_wait
        LDY #$FF
        LDX #$FF
        INC CARRY
        RTS
inkey_escape: LDY #27
        INC CARRY
        RTS
by_number: TXA
        BEQ is_electron
        BPL any_key
        EOR #$FF
        TAX
        JSR is_held
        BEQ not_pressed
is_so:  LDX #$FF
        LDY #$FF
        RTS
not_pressed: LDX #0
        LDY #0
        RTS
any_key: EOR #$7F               ; below $80: whether no key from this number on is held
        TAX
        JSR scan_from
        INX
        BEQ is_so
        BNE not_pressed
is_electron: LDX #1
        LDY #0
        RTS
high_order: LDX #$FF
        LDY #$FF
        RTS
program_start: LDX #0
        LDY #$0E
        RTS
program_end: LDX MODE
end_in_mode: TXA
        AND #7
        TAX
        LDY first_page,X
        LDX #0
        RTS
where:  SEC
        LDA TEXTX
        SBC LEFT
        TAX
        SEC
        LDA TEXTY
        SBC TOP
        TAY
        RTS
which_mode: LDY MODE
        LDX #0
        RTS
insert: TXA
        BNE cannot
        TYA
        PHP
        SEI
        JSR into_buffer
        LDA #0
        ROL A
        PLP
        STA CARRY
        RTS
cannot: INC CARRY
        RTS
remove: LDX KEYS_OUT
        CPX KEYS_IN
        BEQ cannot
        JSR rdch0
        TAY
        RTS
examine: LDX KEYS_OUT
        CPX KEYS_IN
        BEQ cannot
        LDY KEYBUF,X
        RTS
vdu_variable: LDA $0301,X
        TAY
        LDA $0300,X
        TAX
        RTS
language: TXA
        JSR to_slot
        LDA #1
        JMP $8000
service: TXA                    ; the call X, with Y, to the cartridge
        PHA
        LDA SLOT
        STA SCANAT
        LDX #3
serves: TXA
        JSR to_slot
        JSR is_rom
        BCC no_service
        LDA $8006
        BPL no_service
        PLA
        LDX SLOT
        JSR $8003
        PHA
        CMP #0
        BEQ was_served
no_service: LDX SLOT
        DEX
        CPX #1
        BNE serves
was_served: LDA SCANAT
        JSR to_slot
        PLA
        TAX
        RTS

to_slot: STA SLOT
        PHA
        LDA #$0C
        STA ULA+5
        PLA
        STA ULA+5
        RTS
; C = 1: the slot has a ROM, which has "(C)" after the text that the byte $8007 points to.
is_rom: LDX $8007
        LDY #0
rom_mark: LDA $8000,X
        CMP copyright,Y
        BNE not_rom
        INX
        INY
        CPY #4
        BNE rom_mark
        SEC
        RTS
not_rom: CLC
        RTS
copyright: .byte 0,"(","C",")"

; Offers itself to a cartridge, and starts one that is a language.
cartridge: LDX #1
offers: TXA
        PHA
        LDY #$0E
        LDA #143
        CPX #3
        BNE offer
        LDY #0
offer:  JSR osbyte
        PLA
        TAX
        INX
        CPX #4
        BNE offers
        LDA #3
languages: JSR to_slot
        JSR is_rom
        BCC no_language
        BIT $8006
        BVC no_language
        LDA #1
        JMP $8000
no_language: LDA SLOT
        SEC
        SBC #1
        CMP #1
        BNE languages
        LDA #$0A
        JMP to_slot

; ---- OSWORD
word0:  PHA
        PHP
        CLI
        STX XREG
        STY YREG
        CMP #11
        BCS no_word
        TAX
        LDA words_low,X
        STA CALL
        LDA words_high,X
        STA CALL+1
        LDA #0
        STA CARRY
        JSR word_call
no_word: LDX XREG
        LDY LINELEN
        PLP
        LDA CARRY
        LSR A
        PLA
        RTS
word_call: JMP (CALL)
LINELEN = $032C
read_time: LDX #0
        BEQ reads_time
read_timer: LDX #5
reads_time: LDY #0
        SEI
times:  LDA WRITTEN,X
        STA (XREG),Y
        INX
        INY
        CPY #5
        BNE times
        CLI
        RTS
write_time: LDX #0
        BEQ writes_time
write_timer: LDX #5
writes_time: LDY #0
        SEI
sets:   LDA (XREG),Y
        STA WRITTEN,X
        INX
        INY
        CPY #5
        BNE sets
        CLI
        RTS
peek:   JSR io_address
        LDX #0
        LDA (CELL,X)
        STA (XREG),Y
        RTS
poke:   JSR io_address
        LDA (XREG),Y
        LDX #0
        STA (CELL,X)
        RTS
io_address: LDY #0
        LDA (XREG),Y
        STA CELL
        INY
        LDA (XREG),Y
        STA CELL+1
        LDY #4
        RTS
make_sound: LDY #0              ; the channel, the loudness, the pitch, the time, 16 bits each
        LDA (XREG),Y
        AND #$10
        BEQ queued
        JSR flush_sound
queued: LDA SCOUNT
        CMP #5
        BCC has_room
        BIT ESCAPED
        BPL queued
        RTS
has_room: SEI
        ASL A
        ASL A
        TAX
        LDY #0
sound_byte: LDA (XREG),Y
        STA SQUEUE,X
        INX
        INY
        INY
        CPY #8
        BNE sound_byte
        INC SCOUNT
        CLI
        RTS
make_envelope: LDY #0
        LDA (XREG),Y
        SEC
        SBC #1
        CMP #16
        BCS no_envelope
        ASL A
        ASL A
        ASL A
        ASL A
        TAX
envelopes: INY
        LDA (XREG),Y
        STA ENVELOPES,X
        INX
        CPY #13
        BNE envelopes
no_envelope: RTS
read_shape: LDY #0
        LDA (XREG),Y
        JSR own_shape
        LDA (XREG),Y
        BMI shape_found
        SEC
        SBC #32
        STA TMP
        LDA #0
        STA SHAPE+1
        LDA TMP
        ASL A
        ASL A
        ROL SHAPE+1
        ASL A
        ROL SHAPE+1
        CLC
        ADC #<font
        STA SHAPE
        LDA SHAPE+1
        ADC #>font
        STA SHAPE+1
shape_found: LDA (SHAPE),Y
        INY
        STA (XREG),Y
        CPY #8
        BNE shape_found
        RTS
; A line: where to, how long at most, and the lowest and highest characters that it takes.
read_line: LDY #0
        LDA (XREG),Y
        STA WANTED
        INY
        LDA (XREG),Y
        STA WANTED+1
        LDX #0
line_char: JSR osrdch
        BCS line_escape
        CMP #13
        BEQ line_end
        CMP #127
        BEQ line_back
        LDY #3
        CMP (XREG),Y
        BCC line_char
        INY
        CMP (XREG),Y
        BEQ line_fits
        BCS line_char
line_fits: PHA
        TXA
        LDY #2
        CMP (XREG),Y
        PLA
        BCS line_char
        PHA
        TXA
        TAY
        PLA
        STA (WANTED),Y
        JSR oswrch
        INX
        BNE line_char
line_back: CPX #0
        BEQ line_char
        DEX
        JSR oswrch
        JMP line_char
line_end: PHA
        TXA
        TAY
        PLA
        STA (WANTED),Y
        STY LINELEN
        JMP osnewl
line_escape: INC CARRY
        RTS

; ---- The cassette
; The next byte of the image: C = 1 at its end.
image_byte: BIT MORE
        BPL no_byte
        LDA PORT
        CLC
        RTS
no_byte: SEC
        RTS
; The next byte that the tape holds as data: C = 1 at its end.
tape_byte: LDA CHUNK
        ORA CHUNK+1
        ORA CHUNK+2
        BNE in_chunk
        STX KEPT_X
        JSR next_chunk
        LDX KEPT_X
        BCC tape_byte
        RTS
in_chunk: LDA CHUNK
        BNE one_less
        LDA CHUNK+1
        BNE page_less
        DEC CHUNK+2
page_less: DEC CHUNK+1
one_less: DEC CHUNK
        JMP image_byte
; The next chunk: its length is that of its data, and it is passed over if it has none.
next_chunk: JSR image_byte
        BCS no_byte
        STA KIND
        JSR image_byte
        STA KIND+1
        LDX #0
chunk_length: JSR image_byte
        BCS no_byte
        STA CHUNK,X
        INX
        CPX #3
        BNE chunk_length
        JSR image_byte
        LDA KIND+1
        CMP #1
        BNE pass_over
        LDX #0
        LDA KIND
        BEQ chunk_ready         ; $0100
        INX
        CMP #2                  ; $0102 and $0104, whose first bytes are none of the data
        BEQ past_format
        LDX #3
        CMP #4
        BEQ past_format
        AND #$FE                ; $0110 and $0111: the tone
        CMP #$10
        BNE pass_over
        STA TONE
pass_over: LDA CHUNK
        ORA CHUNK+1
        ORA CHUNK+2
        BEQ chunk_ready
        JSR in_chunk
        BCC pass_over
        RTS
past_format: STX COUNT
past:   JSR in_chunk
        DEC COUNT
        BNE past
chunk_ready: CLC
        RTS
KIND = $032E
KEPT_X = $0331
TONE = $0335                    ; not 0: a tone has sounded since the last block

; The tape goes back to its first chunk, after the image's first 12 bytes.
rewind: LDA #0
        STA MORE
        LDX #12
head:   JSR image_byte
        DEX
        BNE head
        LDA #0
        STA CHUNK
        STA CHUNK+1
        STA CHUNK+2
        STA TONE
        RTS

; The next block's header: C = 1 at the tape's end. The name goes to NAME, what follows it to HEADER.
; A block follows a tone, as what a recorder leaves after the block before it does not.
next_block: JSR tape_byte
        BCS no_block
        LDY TONE
        BEQ next_block
        CMP #$2A
        BNE next_block
        LDA #0
        STA TONE
        STA CRC
        STA CRC+1
        LDX #0
name_byte: JSR checked_byte
        BCS no_block
        STA NAME,X
        INX
        CMP #0
        BEQ name_ends
        CPX #11
        BNE name_byte
        BEQ next_block
name_ends: LDX #0
head_byte: JSR checked_byte
        BCS no_block
        STA HEADER,X
        INX
        CPX #17
        BNE head_byte
        JSR check
        BNE next_block
        LDX #4
block_words: LDA HEADER+8,X     ; the block, its length, its flag
        STA BLOCK,X
        DEX
        BPL block_words
        LDA #0
        STA CRC
        STA CRC+1
        CLC
no_block: RTS
checked_byte: JSR tape_byte
        BCS no_block
; Adds the byte A to the check, of the polynomial $1021.
        PHA
        EOR CRC+1
        TAY
        LDA crc_high,Y
        EOR CRC
        STA CRC+1
        LDA crc_low,Y
        STA CRC
        PLA
        CLC
        RTS
; Reads the two bytes of the check: Z = 1 if they are right.
check:  JSR tape_byte
        CMP CRC+1
        BNE check_wrong
        JSR tape_byte
        CMP CRC
        RTS
check_wrong: JSR tape_byte
        LDA #1
        RTS

; The block's bytes to (TADDR), which goes on by them.
block_data: LDA LENGTH
        ORA LENGTH+1
        BEQ block_empty
block_byte: JSR checked_byte
        BCS bad_data
        LDX #0
        STA (TADDR,X)
        INC TADDR
        BNE same_page
        INC TADDR+1
same_page: LDA LENGTH
        BNE length_low
        DEC LENGTH+1
length_low: DEC LENGTH
        LDA LENGTH
        ORA LENGTH+1
        BNE block_byte
        JSR check
        BNE bad_data
block_empty: RTS
bad_data: BRK
        .byte $D8
        ${text('Data?')}

; Finds the file whose name is at (NAMED), any if that is empty: its first block, once more from the tape's start if there is none. C = 1: none.
find:   LDA #0
        STA TRIED
finds:  JSR next_block
        BCS try_again
        LDA BLOCK
        ORA BLOCK+1
        BNE finds
        JSR same_name
        BNE finds
        CLC
        RTS
try_again: LDA TRIED
        BNE find_none
        INC TRIED
        JSR rewind
        JMP finds
find_none: SEC
        RTS
TRIED = $032D
; Z = 1: the block's name is the one at (NAMED), or that is empty. Small and capital letters are the same.
same_name: LDY #0
        JSR name_char
        BEQ same_end
same_char: JSR name_char
        STA TMP
        LDA NAME,Y
        JSR capital
        CMP TMP
        BNE same_not
        INY
        CMP #0
        BNE same_char
same_end: LDA #0
same_not: RTS
; The character Y of the name at (NAMED): 0 at its end.
name_char: LDA (NAMED),Y
        CMP #33
        BCC name_over
        CMP #34
        BEQ name_over
capital: CMP #97
        BCC is_capital
        CMP #123
        BCS is_capital
        AND #$DF
is_capital: CMP #0
        RTS
name_over: LDA #0
        RTS

; Loads the file whose name is at (NAMED), to TADDR if bit 7 of GIVEN is 1. TADDR is then its end, and the header its last block's.
load:   JSR find
        BCC load_found
        BRK
        .byte $D6
        ${text('File not found')}
load_found: LDA HEADER+4
        STA TEXEC
        LDA HEADER+5
        STA TEXEC+1
        BIT GIVEN
        BMI load_to
        LDA HEADER
        STA TADDR
        LDA HEADER+1
        STA TADDR+1
load_to: LDA #0
        STA NEXTBLOCK
        STA NEXTBLOCK+1
load_block: JSR block_data
        LDA FLAG
        BMI loaded
load_next: JSR next_block
        BCC not_bad_data_3
        JMP bad_data
not_bad_data_3:
        INC NEXTBLOCK
        LDA NEXTBLOCK
        CMP BLOCK
        BEQ load_block
        DEC NEXTBLOCK           ; the same block once more
        LDA NEXTBLOCK
        CMP BLOCK
        BEQ load_next
        BRK
        .byte $DA
        ${text('Block?')}
loaded: LDA #1                  ; the player goes to what follows
        STA MORE
        RTS

; What the computer does when nothing else has started it: the cassette's first file.
first_file: BIT MORE
        BMI has_tape
        LDX #<no_tape
        LDY #>no_tape
        JMP print
has_tape: JSR rewind
        LDA #<nothing
        STA NAMED
        LDA #>nothing
        STA NAMED+1
        JSR find
        BCC first_found
        LDX #<not_a_tape
        LDY #>not_a_tape
        JMP print
first_found: LDA HEADER+5       ; a program in BASIC starts in BASIC's ROM or has no start
        CMP #$80
        BCC runs
        LDA HEADER+4
        AND HEADER+5
        CMP #$FF
        BEQ runs
        LDX #<in_basic
        LDY #>in_basic
        JMP print
runs:   JSR rewind
        LDX #<run_first
        LDY #>run_first
        JMP oscli
no_tape: ${text('PUT A CASSETTE IN (.uef),\nAND PRESS BREAK (F12)')}
not_a_tape: ${text('THIS CASSETTE HOLDS NO FILE\nTHAT AN ELECTRON CAN READ')}
in_basic: ${text('THE FIRST PROGRAM IS IN BASIC:\nIT NEEDS THE ROMS OF ACORN')}
run_first: .byte "R","U","N",13
nothing: .byte 13

; OSFILE: only loading. (XREG): the name's address, where to, and whether there.
file0:  CMP #$FF
        BNE file_other
        PHA
        STX XREG
        STY YREG
        LDY #6
        LDA (XREG),Y
        CMP #1
        LDA #0
        BCS its_own
        LDY #2
        LDA (XREG),Y
        STA TADDR
        INY
        LDA (XREG),Y
        STA TADDR+1
        LDA #$80
its_own: STA GIVEN
        LDY #0
        LDA (XREG),Y
        STA NAMED
        INY
        LDA (XREG),Y
        STA NAMED+1
        JSR load
        LDY #2
file_words: LDA HEADER-2,Y
        STA (XREG),Y
        INY
        CPY #10
        BNE file_words
        LDA HEADER+10           ; its length
        STA (XREG),Y
        INY
        LDA HEADER+11
        CLC
        ADC HEADER+8
        STA (XREG),Y
        LDA #0
        INY
        STA (XREG),Y
        INY
        STA (XREG),Y
        LDX XREG
        LDY YREG
        PLA
        LDA #1
        RTS
file_other: LDA #0
        RTS
args0:  LDA #1                  ; the cassette is where files are
        RTS

; OSFIND and OSBGET: one file, block by block.
find0:  CMP #$40
        BEQ opens
        LDA #0
        STA FILEBUF
        RTS
opens:  STX NAMED
        STY NAMED+1
        JSR find
        LDA #0
        BCS opened
        JSR to_buffer
        LDA #1
opened: STA FILEBUF
        RTS
to_buffer: LDA #<TAPEBUF
        STA TADDR
        STA BUFAT
        LDA #>TAPEBUF
        STA TADDR+1
        LDA LENGTH
        STA BUFLEN
        ORA LENGTH+1
        STA BUFLEFT
        JMP block_data
bget0:  TXA
        PHA
        TYA
        PHA
bgets:  LDA BUFLEFT
        BNE in_buffer
        LDA FLAG
        BMI at_file_end
        JSR next_block
        BCS at_file_end
        JSR to_buffer
in_buffer: LDX BUFAT
        INC BUFAT
        LDA BUFAT
        CMP BUFLEN
        BNE more_left
        LDA #0
        STA BUFLEFT
more_left:
        PLA
        TAY
        LDA TAPEBUF,X
        STA TMP
        PLA
        TAX
        LDA TMP
        CLC
        RTS
at_file_end: PLA
        TAY
        PLA
        TAX
        LDA #$FE
        SEC
        RTS

; ---- OSCLI
oscli0: STX WORDS
        STY WORDS+1
        LDY #$FF
stars:  INY
        LDA (WORDS),Y
        CMP #32
        BEQ stars
        CMP #42
        BEQ stars
        CMP #13
        BEQ cli_done
        CMP #124
        BEQ cli_done
        CMP #47                 ; "/" runs a file
        BNE command
        INY
        JMP run_words
command: STY COUNT
        LDX #0                  ; the commands, each with an address after it
compare: LDY COUNT
compares: LDA commands,X
        BMI matched
        STA TMP
        LDA (WORDS),Y
        CMP #46                 ; a full stop ends a shortened one
        BEQ shortened
        JSR capital
        CMP TMP
        BNE next_command
        INX
        INY
        BNE compares
shortened: INY
to_end: LDA commands,X
        BMI matched
        INX
        BNE to_end
next_command: LDA commands,X
        BMI at_end_of
        INX
        BNE next_command
at_end_of: INX
        INX
        INX
        LDA commands,X
        BNE compare
        LDY COUNT               ; none: a file of that name
        JMP run_words
matched: LDA commands+1,X
        STA CALL
        LDA commands+2,X
        STA CALL+1
        JMP (CALL)
cli_done: RTS

commands: .byte "L","O","A","D",$FF
        .word load_words
        .byte "R","U","N",$FF
        .word run_words
        .byte "F","X",$FF
        .word fx_words
        .byte "T","A","P","E",$FF
        .word cli_done
        .byte "O","P","T",$FF
        .word cli_done
        .byte "K","E","Y",$FF
        .word cli_done
        .byte "H","E","L","P",$FF
        .word help_words
        .byte 0

help_words: LDX #<hello
        LDY #>hello
        JMP print
; Y goes to the name, which NAMED points to, and then past it.
take_name: JSR skip
        CMP #34
        BNE bare
        INY
bare:   TYA
        CLC
        ADC WORDS
        STA NAMED
        LDA WORDS+1
        ADC #0
        STA NAMED+1
past_name: LDA (WORDS),Y
        CMP #34
        BEQ quoted
        CMP #33
        BCC skip
        INY
        BNE past_name
quoted: INY
skip:   LDA (WORDS),Y
        CMP #32
        BNE skipped
        INY
        BNE skip
skipped: RTS
load_words: JSR take_name
        LDA #0
        STA GIVEN
        STA TADDR
        STA TADDR+1
digits: LDA (WORDS),Y
        JSR hex
        BCS load_now
        LDX #3
nibble: ASL TADDR
        ROL TADDR+1
        DEX
        BPL nibble
        ORA TADDR
        STA TADDR
        LDA #$80
        STA GIVEN
        INY
        BNE digits
load_now: JMP load
hex:    JSR capital             ; C = 1: not a digit
        SEC
        SBC #48
        BCC not_hex
        CMP #10
        BCC is_hex
        SBC #7
        CMP #10
        BCC not_hex
        CMP #16
        RTS
is_hex: CLC
        RTS
not_hex: SEC
        RTS
run_words: JSR take_name
        LDA #0
        STA GIVEN
        JSR load
        LDA #1
        JMP (TEXEC)
fx_words: LDX #0
        STX FXARGS
        STX FXARGS+1
        STX FXARGS+2
fx_arg: JSR skip
        CMP #44
        BNE fx_digit
        INY
        BNE fx_arg
fx_digit: SEC
        SBC #48
        CMP #10
        BCS fx_do
        STA TMP
fx_more: INY
        LDA (WORDS),Y
        SEC
        SBC #48
        CMP #10
        BCS fx_one
        PHA
        LDA TMP                 ; ten times and the digit
        ASL A
        ASL A
        ADC TMP
        ASL A
        STA TMP
        PLA
        CLC
        ADC TMP
        STA TMP
        JMP fx_more
fx_one: LDA TMP
        STA FXARGS,X
        INX
        CPX #3
        BNE fx_arg
fx_do:  LDA FXARGS
        LDX FXARGS+1
        LDY FXARGS+2
        JMP osbyte
FXARGS = $0332

; ---- The tables
`;

const TABLES = [
  'waits:', ...bytes([0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 5, 0, 0, 1, 9, 8, 5, 0, 0, 4, 4, 0, 2].map((n) => -n)),
];
const CODES = ['done', 'done', 'done', 'done', 'done', 'done', 'switch_on', 'bell', 'back', 'forward', 'down', 'up', 'cls', 'carriage', 'done', 'done', 'done', 'colour', 'done', 'palette', 'usual_colours', 'switch_off', 'mode', 'define',
  'done', 'done', 'windows', 'done', 'window', 'done', 'home', 'tab', 'rub_out'];
const WORD_CALLS = ['read_line', 'read_time', 'write_time', 'read_timer', 'write_timer', 'peek', 'poke', 'make_sound', 'make_envelope', 'done', 'read_shape'];
// The operating system's entries, each a jump by its vector or to its routine.
const ENTRIES: [number, string, string][] = [
  [0xffb9, 'osrdrm', 'done'], [0xffbf, 'oseven', 'event'], [0xffc8, 'nvrdch', 'rdch0'], [0xffcb, 'nvwrch', 'wrch0'], [0xffce, 'osfind', '($021C)'], [0xffd1, 'osgbpb', '($021A)'], [0xffd4, 'osbput', '($0218)'],
  [0xffd7, 'osbget', '($0216)'], [0xffda, 'osargs', '($0214)'], [0xffdd, 'osfile', '($0212)'], [0xffe0, 'osrdch', '($0210)'], [0xffee, 'oswrch', '($020E)'], [0xfff1, 'osword', '($020C)'], [0xfff4, 'osbyte', '($020A)'],
  [0xfff7, 'oscli', '($0208)'],
];

const MODES = [0, 1, 2, 3, 4, 5, 6, 4];
const ofMode = (values: number[]): string[] => bytes(MODES.map((m) => values[m]));

// The ROM, 16 KiB.
export function electronRom(): Uint8Array {
  const low = (names: string[]): string => ` .byte ${names.map((n) => `<${n}`).join(',')}`;
  const high = (names: string[]): string => ` .byte ${names.map((n) => `>${n}`).join(',')}`;
  const calls = BYTE_CALLS.map(([, name]) => name);
  const source = [
    `BYTES = ${BYTE_CALLS.length}`,
    ROM.replace(/^(.*\.byte )(.*"[^"].*)$/gm, (_, op: string, list: string) => op + list.replace(/"(.)"/g, (__, c: string) => String(c.charCodeAt(0)))),
    ...TABLES,
    'codes:', ` .word ${CODES.map((n) => `${n}-1`).join(',')}`,
    'calls:', ...bytes(BYTE_CALLS.map(([n]) => n)), 'calls_low:', low(calls), 'calls_high:', high(calls),
    'words_low:', low(WORD_CALLS), 'words_high:', high(WORD_CALLS),
    'last_column:', ...ofMode([79, 39, 19, 79, 39, 19, 39]), 'last_row:', ...ofMode([31, 31, 31, 24, 31, 31, 24]),
    'first_page:', ...ofMode([0x30, 0x30, 0x30, 0x40, 0x58, 0x58, 0x60]), 'letter_bytes:', ...ofMode([8, 16, 32, 8, 8, 16, 8]), 'colour_mask:', ...ofMode([1, 3, 15, 1, 1, 3, 1]),
    'of_2:', ' .byte 0,7', 'of_4:', ' .byte 0,1,3,7',
    'all_2:', ' .byte 0,$FF', 'all_4:', ' .byte 0,$0F,$F0,$FF', 'all_16:', ...bytes(Array.from({ length: 16 }, (_, c) => [0, 1, 2, 3].reduce((n, k) => n | (((c >> k) & 1) * (3 << (2 * k))), 0))),
    'twice:', ...bytes(Array.from({ length: 16 }, (_, n) => n * 17)), 'pairs:', ' .byte 0,$55,$AA,$FF',
    'bits:', ' .byte 1,2,4,8',
    'columns_low:', ...bytes(Array.from({ length: 14 }, (_, k) => 0xbfff & ~(1 << k))), 'columns_high:', ...bytes(Array.from({ length: 14 }, (_, k) => (0xbfff & ~(1 << k)) >> 8)),
    'characters:', ...bytes(KEYS.map((k) => k[0])), 'shifted:', ...bytes(KEYS.map((k) => k[1])), 'numbers:', ...bytes(KEYS.map((k) => k[2])),
    'places:', ...bytes(PLACES.flat()),
    'periods_low:', ...bytes(PERIODS), 'periods_high:', ...bytes(PERIODS.map((p) => p >> 8)),
    'crc_low:', ...bytes(CHECKS), 'crc_high:', ...bytes(CHECKS.map((c) => c >> 8)),
    'font:', ...Array.from({ length: 96 }, (_, k) => ` .byte ${Array.from({ length: 8 }, (_, y) => (k === 95 ? 0 : glyph(k + 32, y) << 1)).join(',')}`),
    'rom_end:',
    ...ENTRIES.flatMap(([at, name, to]) => [`.org ${at}`, `${name}: JMP ${to}`]),
    '.org $FFE3', 'osasci: CMP #13', ' BNE oswrch', 'osnewl: LDA #10', ' JSR oswrch', ' LDA #13',
    '.org $FFFA', '.word unasked, start, interrupt',
  ];
  return image(assemble(source.join('\n')), 0xc000, 0x10000, 0xff);
}
