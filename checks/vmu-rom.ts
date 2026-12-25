// UGM's own start-up ROM for Sega's Visual Memory Unit (machines/vmu), under UGM's licence, in place of Sega's: it starts
// the game that the flash memory holds, has the functions that games call, and shows a clock once a game is left with
// its Mode key.
//
// The functions and the variables are those that Marcus Comstedt's page "VMS Firmware" lists
// (http://mc.pp.se/dc/vms/fw.html), and the registers' values when a game starts are libevmu's (MIT; see
// machines/vmu/about.json derivedFrom). Nothing of Sega's ROM was read.
//
// Differences from Sega's: it does not ask for the date, which starts at 27 November 1998; the clock's keys are Up and
// Down for the hour, Left and Right for the minute, and A or Mode to start the game again; there is no list of files, and
// no low battery's warning. The calendar is right until the year 2099.
//
// A flash memory whose last block does not begin with 16 bytes of 55, as a formatted card's does, is a game's file alone.

import { assembleLC86 } from './lc86-asm.ts';

// Five dots by seven of each character, by rows.
const LETTERS: Record<string, string> = {
  0: '.###. #...# #..## #.#.# ##..# #...# .###.', 1: '..#.. .##.. ..#.. ..#.. ..#.. ..#.. .###.', 2: '.###. #...# ....# ..##. .#... #.... #####',
  3: '.###. #...# ....# ..##. ....# #...# .###.', 4: '...#. ..##. .#.#. #..#. ##### ...#. ...#.', 5: '##### #.... ####. ....# ....# #...# .###.',
  6: '..##. .#... #.... ####. #...# #...# .###.', 7: '##### ....# ...#. ..#.. ..#.. ..#.. ..#..', 8: '.###. #...# #...# .###. #...# #...# .###.',
  9: '.###. #...# #...# .#### ....# ...#. .##..', ' ': '..... ..... ..... ..... ..... ..... .....', ':': '..... ..#.. ..... ..... ..#.. ..... .....',
  A: '.###. #...# #...# ##### #...# #...# #...#', E: '##### #.... #.... ####. #.... #.... #####', F: '##### #.... #.... ####. #.... #.... #....',
  G: '.###. #...# #.... #.### #...# #...# .####', M: '#...# ##.## #.#.# #.#.# #...# #...# #...#', N: '#...# ##..# #.#.# #..## #...# #...# #...#',
  O: '.###. #...# #...# #...# #...# #...# .###.', R: '####. #...# #...# ####. #.#.. #..#. #...#',
};
const CHARACTERS = Object.keys(LETTERS).sort((x, y) => (x === ' ' ? 10 : x === ':' ? 11 : /\d/.test(x) ? Number(x) : x.charCodeAt(0)) - (y === ' ' ? 10 : y === ':' ? 11 : /\d/.test(y) ? Number(y) : y.charCodeAt(0)));
const font = (): string => CHARACTERS.map((c) => ` .byte 0, ${LETTERS[c].split(' ').map((row) => parseInt(`0${row}00`.replace(/#/g, '1').replace(/\./g, '0'), 2)).join(', ')}`).join('\n');
const text = (words: string): string => ` .byte ${[...words].map((c) => CHARACTERS.indexOf(c)).join(', ')}`;

export const SOURCE = `
YEAR_H = $17            ; the variables, in RAM bank 0
YEAR_L = $18
MONTH = $19
DAY = $1A
HOUR = $1B
MINUTE = $1C
SECOND = $1D
HALF = $1E
LEAP = $1F
DATE_SET = $31
FOURTHS_H = $50
FOURTHS_L = $51
LAST_BLOCK = $6D
HAS_GAME = $20          ; this ROM's own: 1 with a game
KEYS_BEFORE = $21
COLUMN = $22
ROW = $23
LINES = $24

.org 0
 brf start
.org $03
 reti                   ; an interrupt while a function begins: its first instructions let no other come
.org $0B
 reti
.org $13
 reti
.org $1B
 reti
.org $23
 reti
.org $2B
 reti
.org $33
 reti
.org $3B
 reti
.org $43
 reti
.org $4B
 reti

; The functions that games call by "not1 EXT, 0" and "jmpf"; each returns by the same two.
.org $100
 call write
 not1 EXT, 0
 jmpf $105
.org $108
 jmp write_2
.org $110
 call verify
 not1 EXT, 0
 jmpf $115
.org $120
 call read
 not1 EXT, 0
 jmpf $125
.org $130
 call half_second
 not1 EXT, 0
 jmpf $139
.org $1F0
 brf leave_game

.org $200
write_2: call write
 not1 EXT, 0
 jmpf $10B

; Writes the 128 bytes at 80 of RAM bank 1 at the address in 7D to 7F, in the game's own blocks; ACC: 0, or FF for others.
write:
 push IE
 clr1 IE, 7
 push PSW
 clr1 PSW, 1
 ld LAST_BLOCK
 st B
 set1 PSW, 1
 ld $7D
 bnz refuse
 ld $7E
 clr1 PSW, 7
 rorc
 be B, allowed
 bp PSW, 7, allowed
refuse:
 mov #$FF, ACC
 br written
allowed:
 clr1 FPR, 0
 set1 FPR, 1
 mov #$55, TRH
 mov #$55, TRL
 mov #$AA, ACC
 stf
 mov #$2A, TRH
 mov #$AA, TRL
 mov #$55, ACC
 stf
 mov #$55, TRH
 mov #$55, TRL
 mov #$A0, ACC
 stf
 clr1 FPR, 1
 call point
write_byte:
 ld @r0
 stf
 inc TRL
 inc $00
 ld $00
 bnz write_byte
written:
 pop PSW
 pop IE
 ret

; TRH and TRL from 7E and 7F, and R0 at the 128 bytes.
point:
 ld $7E
 st TRH
 ld $7F
 st TRL
 mov #$80, $00
 ret

; ACC: 0 when the 128 bytes at 80 are those of the flash memory at the address in 7D to 7F.
verify:
 push IE
 clr1 IE, 7
 push PSW
 set1 PSW, 1
 push FPR
 call half_of_flash
 call point
verify_byte:
 ldf
 xor @r0
 bnz verified
 inc TRL
 inc $00
 ld $00
 bnz verify_byte
verified:
 pop FPR
 pop PSW
 pop IE
 ret

half_of_flash:
 clr1 FPR, 0
 bn $7D, 0, half_chosen
 set1 FPR, 0
half_chosen:
 ret

; The 128 bytes at 80 from the address in 7D to 7F.
read:
 push IE
 clr1 IE, 7
 push PSW
 set1 PSW, 1
 push FPR
 call half_of_flash
 call point
read_byte:
 ldf
 st @r0
 inc TRL
 inc $00
 ld $00
 bnz read_byte
 pop FPR
 pop PSW
 pop IE
 ret

; Half a second is over: the base timer asked for it.
half_second:
 push ACC
 push PSW
 push B
 push C
 push TRL
 push TRH
 clr1 PSW, 1
 clr1 BTCR, 1
 not1 HALF, 0
 bp HALF, 0, counted
 inc SECOND
 ld SECOND
 bne #60, counted
 mov #0, SECOND
 inc MINUTE
 ld MINUTE
 bne #60, counted
 mov #0, MINUTE
 inc HOUR
 ld HOUR
 bne #24, counted
 mov #0, HOUR
 mov #<lengths, TRL
 mov #>lengths, TRH
 ld MONTH
 ldc
 st B
 ld MONTH
 bne #2, length_known
 bn LEAP, 0, length_known
 inc B
length_known:
 inc DAY
 ld B
 be DAY, counted        ; carry: the month's length is less than the day
 bn PSW, 7, counted
 mov #1, DAY
 inc MONTH
 ld MONTH
 bne #13, counted
 mov #1, MONTH
 inc YEAR_L
 ld YEAR_L
 bnz same_century
 inc YEAR_H
same_century:
 call look_at_year
counted:
 pop TRH
 pop TRL
 pop C
 pop B
 pop PSW
 pop ACC
 ret
lengths: .byte 0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31

look_at_year:
 ld YEAR_L
 st C
 mov #4, B
 ld YEAR_H
 div
 st FOURTHS_H
 ld C
 st FOURTHS_L
 mov #0, LEAP
 ld B
 bnz year_looked_at
 mov #1, LEAP
year_looked_at:
 ret

; From power-on.
start:
 mov #$7F, SP
 mov #8, EXT
 mov #<1998, YEAR_L
 mov #>1998, YEAR_H
 mov #11, MONTH
 mov #27, DAY
 mov #0, HOUR
 mov #0, MINUTE
 mov #0, SECOND
 mov #0, HALF
 mov #0, DATE_SET
 mov #0, HAS_GAME
 call look_at_year
 mov #$FF, $6E
 mov #$81, OCR
 mov #$FF, KEYS_BEFORE
 call find_game
 ld HAS_GAME
 bz clock_mode
 brf start_game

; The game was left.
leave_game:
 mov #0, IE
 mov #0, PSW
 mov #8, EXT
 mov #$81, OCR
 mov #0, T0CNT
 mov #0, T1CNT
 mov #0, KEYS_BEFORE    ; a key that is still held counts for nothing
clock_mode:
 mov #$7F, SP
 mov #0, P3INT
 mov #$C0, ISL
 mov #$40, BTCR
 call set_display
 mov #<no_game, TRL
 mov #>no_game, TRH
 ld HAS_GAME
 bz words_chosen
 mov #<a_for_game, TRL
 mov #>a_for_game, TRH
words_chosen:
 mov #2, ROW
 call draw_line
 mov #3, ROW
 call draw_line
draw_time:
 mov #0, ROW
 mov #0, COLUMN
 ld HOUR
 call draw_number
 mov #11, ACC
 call draw
 ld MINUTE
 call draw_number
wait:
 ld P3
 st C
 ld KEYS_BEFORE
 xor C
 and KEYS_BEFORE        ; 1 for each key that was not held, and is
 st B
 ld C
 st KEYS_BEFORE
 bp B, 0, hour_up
 bp B, 1, hour_down
 bp B, 2, minute_down
 bp B, 3, minute_up
 bp B, 4, again
 bp B, 6, again
 bn BTCR, 1, wait
 call half_second
 br draw_time
again:
 ld HAS_GAME
 bz wait
 brf start_game
hour_up:
 inc HOUR
 ld HOUR
 bne #24, draw_time
 mov #0, HOUR
 br draw_time
hour_down:
 ld HOUR
 bnz one_hour_less
 mov #24, HOUR
one_hour_less:
 dec HOUR
 brf draw_time
minute_up:
 inc MINUTE
 ld MINUTE
 bne #60, minute_set
 mov #0, MINUTE
 br minute_set
minute_down:
 ld MINUTE
 bnz one_minute_less
 mov #60, MINUTE
one_minute_less:
 dec MINUTE
minute_set:
 mov #0, SECOND
 mov #$FF, DATE_SET
 brf draw_time

no_game:
${text('  NO  ')}
${text(' GAME ')}
a_for_game:
${text('A FOR ')}
${text(' GAME ')}

; Clears the display's memory and switches the display on.
set_display:
 clr1 VCCR, 7
 mov #0, VCCR
 mov #9, MCR
 mov #5, CNR
 mov #$20, TDR
 mov #0, STAD
 mov #2, XBNK
clear_bank:
 mov #$80, $02
clear_byte:
 mov #0, @r2
 inc $02
 ld $02
 bnz clear_byte
 ld XBNK
 and #3
 bz cleared
 dec XBNK
 br clear_bank
cleared:
 mov #$80, VCCR
 ret

; Draws the six characters at TR on line ROW, and moves TR behind them.
draw_line:
 mov #0, COLUMN
line_character:
 mov #0, ACC
 ldc
 call draw
 inc TRL
 ld TRL
 bnz same_page
 inc TRH
same_page:
 ld COLUMN
 bne #6, line_character
 ret

; Draws ACC in two decimal digits.
draw_number:
 st C
 mov #0, ACC
 mov #10, B
 div
 push B
 ld C
 call draw
 pop ACC

; Draws character ACC at COLUMN and ROW, and moves COLUMN on. Its rows of dots go, two by two, 16 places apart.
draw:
 push TRL
 push TRH
 st C
 mov #0, ACC
 mov #8, B
 mul                    ; the character times 8, in ACC and C
 ld C
 add #<font
 st TRL
 mov #>font, TRH
 bn PSW, 7, no_carry
 inc TRH
no_carry:
 ld ROW
 clr1 PSW, 7
 rorc
 st XBNK
 ld COLUMN
 add #$80
 bn ROW, 0, upper_line
 add #$40
upper_line:
 st $02
 mov #4, LINES
two_rows:
 mov #0, ACC
 ldc
 st @r2
 ld $02
 add #6
 st $02
 mov #1, ACC
 ldc
 st @r2
 ld $02
 add #10
 st $02
 inc TRL
 inc TRL
 dbnz LINES, two_rows
 inc COLUMN
 pop TRH
 pop TRL
 ret

; Looks for a game: HAS_GAME and LAST_BLOCK.
find_game:
 mov #127, LAST_BLOCK
 set1 FPR, 0
 mov #$FE, TRH          ; the root block, 255
 mov #0, TRL
root_byte:
 ldf
 bne #$55, no_card
 inc TRL
 ld TRL
 bne #16, root_byte
 mov #$4C, TRL          ; the directory's blocks
 ldf
 st B
 mov #$4A, TRL          ; and its first, which has the highest number
 ldf
directory_block:
 st C
 rol                    ; its address, without the memory's half
 and #$FE
 st TRH
 mov #0, TRL
directory_entry:
 ldf
 be #$CC, game_found
 ld TRL
 add #32
 st TRL
 bnz directory_entry
 inc TRH
 bp TRH, 0, directory_entry
 ld C
 dec ACC
 dbnz B, directory_block
 br searched
game_found:
 ld TRL
 add #24                ; its size in blocks
 st TRL
 ldf
 dec ACC
 st LAST_BLOCK
 mov #1, HAS_GAME
 br searched
no_card:
 clr1 FPR, 0            ; the first letter of the game's description
 mov #2, TRH
 mov #0, TRL
 ldf
 bz searched
 be #$FF, searched
 mov #1, HAS_GAME
searched:
 clr1 FPR, 0
 ret

; Starts the game at the flash memory's beginning.
start_game:
 call set_display
 mov #2, XBNK
 mov #$10, $182         ; the sign of a game
 mov #0, IP
 mov #0, IE
 mov #$FF, P1DDR
 mov #$BF, P1FCR
 mov #0, P1
 mov #0, P3DDR
 mov #$FF, P3
 mov #$FD, P3INT
 mov #0, FPR
 mov #$FC, VSEL
 mov #$C0, ISL
 mov #0, BTCR
 mov #$41, BTCR
 mov #$A3, OCR
 mov #$7F, SP
 mov #2, PSW
 mov #0, ACC
 mov #0, B
 mov #0, C
 mov #0, TRL
 mov #0, TRH
 mov #9, EXT
 mov #$FF, IE
 jmpf 0
font:
${font()}
`;

export const rom = (): Uint8Array => assembleLC86(SOURCE, 65536).bytes;

// The display's dots, 1 for a dark one, with the lines of characters `lines`.
export function dotsOf(lines: readonly string[]): Uint8Array {
  const out = new Uint8Array(48 * 32);
  lines.forEach((line, row) => {
    [...line].forEach((c, column) => {
      LETTERS[c].split(' ').forEach((dots, y) => { [...dots].forEach((dot, x) => { out[(8 * row + 1 + y) * 48 + 8 * column + 1 + x] = Number(dot === '#'); }); });
    });
  });
  return out;
}
