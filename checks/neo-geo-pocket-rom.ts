// UGM's own programs for the 64 KiB ROM of the Neo Geo Pocket and of the Neo Geo Pocket Color (machines/neo-geo-pocket),
// in place of SNK's: they set the console up, start the cartridge, and answer the calls that SNK documents for games.
//
// What a game may ask, and what it finds when it starts, are as the NgpCraft developer reference describes them
// (https://tixul.github.io/NgpCraft_dev_ref/): the calls by SWI 1 with a number in RW3 and by the table at FFFE00, the
// addresses of the game's own interrupt programs from 6FB8 on, and the system's variables from 6F80 on. No byte here is
// SNK's.
//
// Absent: SNK's opening, the questions about language and time (the language is English and the clock has the person's
// local time), the letters 80 to FF of the font, alarms, and the cable, which never has anyone at its other end.

import { assemble900 } from './asm900.ts';

// The characters 20 to 7E, 8 rows each: those of machines/kit/font.ugm.
export const FONT =
  '000000000000000010101010100010002828000000000000287c28287c280000103c5038147810006468101020581800304830205448340010100000' +
  '00000000081020202010080020100808081020000054387c385400000010107c1010000000000000181020000000007c000000000000000000303000' +
  '040808102020400038444c546444380010301010101038003844041820407c007804043804047800081828487c0808007c4078040444380018204078' +
  '444438007c0408102020200038444438444438003844443c0408300000303000303000000030300030102000081020402010080000007c007c000000' +
  '2010080408102000384404181000100038445c545c403c00102844447c4444007844447844447800384440404044380070484444444870007c404078' +
  '40407c007c404078404040003844405c44443c004444447c4444440038101010101038001c0808080848300044485060504844004040404040407c00' +
  '446c545444444400444464544c44440038444444444438007844447840404000384444445448340078444478504844003c404038040478007c101010' +
  '10101000444444444444380044444444442810004444445454542800444428102844440044442810101010007c04081020407c003820202020203800' +
  '4020201008080400380808080808380010284400000000000000000000007c002010000000000000000038043c443c00404078444444780000003844' +
  '4044380004043c4444443c00000038447c403800182078202020200000003c44443c0438404078444444440010003010101038000800180808084830' +
  '40404850605048003010101010103800000068545454440000007844444444000000384444443800000078444478404000003c44443c040400005864' +
  '4040400000003c4038047800202078202024180000004444444c340000004444442810000000445454542800000044281028440000004444443c0438' +
  '00007c0810207c000810102010100800101010101010100020101008101020000000205408000000';

const CALLS = ['shutdown', 'gear', 'rtc_get', 'nothing', 'level', 'font', 'flash_write', 'flash_erase_all', 'flash_erase', 'nothing', 'nothing',
  'nothing', 'nothing', 'nothing', 'mode', 'nothing', 'nothing', 'nothing', 'nothing', 'full', 'empty', 'rts_on', 'rts_off', 'zero', 'zero', 'nothing', 'nothing'];

// From FFFF04 on: SWI 1 to 7, NMI, the watchdog, INT0, INT4 to INT7, one that is not used, the timers 0 to 3 and those
// of 16 bits, the serial ports, the converter, and the ends of the four micro DMA. A number is where the game says what
// to run.
const INTERRUPTS: (string | number)[] = ['swi1', 'shutdown', 0x6fb8, 0x6fbc, 0x6fc0, 0x6fc4, 'none', 'nmi', 'shutdown', 0x6fc8, 'blank', 0x6fd0,
  'none', 'none', 'none', 0x6fd4, 0x6fd8, 0x6fdc, 0x6fe0, 'none', 'none', 'none', 'none', 0x6fe8, 0x6fe4, 'none', 'none', 'none', 0x6ff0, 0x6ff4, 0x6ff8, 0x6ffc];

const game = (v: string | number): string => (typeof v === 'number' ? `to_${v.toString(16)}` : v);

const SOURCE = `
levels equ 0x6e70                    ; what 70 to 7A were last given
off    equ 0x6e7f                    ; 5A while the console is off

      org 0xff0000
reset: di
      ld xsp,0x6c00
      ld.w (0x6e),0xb114             ; no watchdog yet
      ld.b (0x80),0
      ld.b (0x20),0x80               ; the prescaler runs
      ld.b (0x38),0x30               ; the display's line INT4 asks at its fall
      ld.b (0x3c),0x20               ; the cartridge at 200000 and 800000
      ld.b (0x3d),0xff
      ld.b (0x68),0x17
      ld.b (0x3e),0x80
      ld.b (0x3f),0x7f
      ld.b (0x69),0x17
      ld.b (0x6c),0x03
      ld.b (0xb8),0xaa
      ld.b (0xb9),0xaa
      ld.b (0xa2),0x80
      ld.b (0xa3),0x80

      ld xhl,0x4000
      ld bc,0x1000
      calr clear
      ld xhl,0x6c00
      ld bc,0x0200
      calr clear
      ld xhl,0x7000
      ld bc,0x0800
      calr clear
      ld.b (0x8006),0xc6             ; the display
      ld.b (0x87e2),0
      ld xhl,0x8100
      ld bc,0x0180
      calr clear
      ld xhl,0x8800
      ld bc,0x1c00
      calr clear
      ld xhl,0x8020
      ld bc,0x000b
      calr clear
      ld.w (0x8002),0
      ld.w (0x8004),0x98a0
      ld.b (0x8012),0
      ld.b (0x8118),0x80
      ld xix,0x8380                  ; the grays that a game for the older console gets, and the background's
      ld b,8
grays: ld xiy,shades
      ld c,8
gray: ld wa,(xiy+)
      ld (xix+),wa
      djnz c,gray
      djnz b,grays

      ld xhl,0x6fb8                  ; no program of the game's yet
      ld xwa,none
      ld b,18
each: ld (xhl+),xwa
      djnz b,each
      ld xix,given                   ; the levels of the interrupts
      ld xiy,levels
      ld xiz,0x70
      ld b,11
level_of: ld a,(xix+)
      ld (xiy+),a
      ld (xiz+),a
      djnz b,level_of
      ld.w (0x6f80),0x03ff           ; a full battery
      ld.b (0x6f83),0x40
      ld.b (0x6f87),1                ; English
      ld.b (0x6f91),COLOR
      ld.b (0xb3),4                  ; the power switch asks

      ld xix,0x200000
      calr size
      ld (0x6c58),a
      ld xix,0x800000
      calr size
      ld (0x6c59),a
      ld a,3
      calr font
      ld.b (0x8000),0xc0
      ld.w (0x6e),0x4ef0             ; the watchdog, and its first food
      cp.b (0x6c58),0
      jr z,alone
      ld a,(0x200023)
      ld (0x6f90),a
      cp a,0x10
      jr z,color
      ld.b (0x87e2),0x80
color: ld xix,(0x20001c)
      ld xwa,0
      ld xbc,xwa
      ld xde,xwa
      ld xhl,xwa
      ld xiy,xwa
      ld xiz,xwa
      ei 0
      jp (xix)

      ; No cartridge: says so, until the power switch.
alone: ld xix,0x9248
      ld xiy,message
      ld b,12
letter: ld a,(xiy+)
      ld (xix+),a
      ld.b (xix+),0
      djnz b,letter
      ld.b (0x8109),7
      ld.b (0x810a),7
      ld.b (0x810b),7
      ld.w (0x8280),0x0fff
      ld.w (0x8282),0
      ld.w (0x8284),0
      ld.w (0x8286),0
      ei 0
rest: ld.b (0x6f),0x4e
      jr rest
message: db "NO CARTRIDGE"

clear: ld.w (xhl+),0                 ; bc words from xhl on
      djnz bc,clear
      ret

      ; The kind of the flash memory at xix: 0 none, 1 to 3 for 4, 8 and 16 Mbit.
size: ld a,0x90
      calr command
      ld wa,(xix)
      ld.b (xix),0xf0
      ld c,1
      cp wa,0xab98
      jr z,known
      ld c,2
      cp wa,0x2c98
      jr z,known
      ld c,3
      cp wa,0x2f98
      jr z,known
      ld c,0
known: ld a,c
      ret

command: ld.b (xix+0x5555),0xaa
      ld.b (xix+0x2aaa),0x55
      ld (xix+0x5555),a
      ret

      ; ----- interrupts -----

none: reti
${[...new Set(INTERRUPTS)].filter((v) => typeof v === 'number').map((v) => `${game(v)}: push.w (${v} + 2)
      push.w (${v})
      ret`).join('\n')}

blank: push xwa
      ld a,(0xb0)
      ld (0x6f82),a
      pop xwa
      push.w (0x6fce)
      push.w (0x6fcc)
      ret

      ; The power switch: asks the game to end, or turns the console on again.
nmi:  cp.b (off),0x5a
      jp z,reset
      set 7,(0x6f85)
      reti

      ; ----- calls -----

swi1: push xix
      ldf 3
      add w,w
      add w,w
      ld xix,0xfffe00
      ld xix,(xix+w)
      call (xix)
      pop xix
      reti

nothing: ld a,0
      ret
full: ld a,0xff
      ret
empty: ld a,1
      ret
zero: ld wa,0
      ret
rts_on: ld.b (0xb2),0
      ret
rts_off: ld.b (0xb2),1
      ret
gear: ld (0x80),b
      ret
mode: ld (0x87e2),a
      ret

shutdown: di
      ld.w (0x6e),0xb114
      ld.b (0xb8),0xaa
      ld.b (0xb9),0xaa
      ld.b (0x8012),0
      ld.w (0x8004),0
      ld.b (off),0x5a
      ld.b (0xb3),4
out:  halt
      jr out

rtc_get: push xiy
      ld xiy,0x91
      ld b,7
part: ld a,(xiy+)
      ld (xhl+),a
      djnz b,part
      pop xiy
      ld a,0
      ret

      ; Source c gets level b.
level: cp c,10
      jr nc,level_end
      push xhl
      push xix
      ld xhl,0
      ld l,c
      ld xix,sources
      ld l,(xix+l)
      ld xix,levels
      add xix,xhl
      ld a,b
      and a,7
      cp a,5
      jr ule,level_fits
      ld a,5
level_fits: or a,8
      ld h,(xix)
      bit 0,c
      jr z,level_low
      sla 4,a
      and h,0x0f
      jr level_put
level_low: and h,0xf0
level_put: or a,h
      ld (xix),a
      ld h,0
      ld xix,0x70
      add xix,xhl
      or a,0x88
      ld (xix),a
      pop xix
      pop xhl
level_end: ld a,0
      ret
sources: db 0,1,3,3,4,4,9,9,10,10

      ; The characters 0 to FF in the colours of a: bits 1-0 the letters', bits 5-4 the paper's.
font: push xix
      push xiy
      push xde
      push xhl
      ld d,a
      and d,3                        ; d: a dot of a letter; e: of its paper; hl: 8 of its paper
      ld e,a
      srl 4,e
      and e,3
      ld l,e
      sll 2,l
      or l,e
      ld h,l
      sll 4,h
      or l,h
      ld h,l
      ld xix,0xa000
      ld xiy,letters
      ld bc,256
font_low: ld (xix+),hl               ; 00 to 1F: paper
      djnz bc,font_low
      ld bc,760
font_letter: ld a,(xiy+)
      cp a,0
      jr z,font_blank
      push bc                        ; a row of 8 dots, the left one in bit 7 of a
      ld w,8
font_dot: sll 2,bc
      sll 1,a
      jr c,font_ink
      or c,e
      jr font_put
font_ink: or c,d
font_put: djnz w,font_dot
      ld (xix+),bc
      pop bc
      jr font_next
font_blank: ld (xix+),hl
font_next: djnz bc,font_letter
      ld bc,1032
font_high: ld (xix+),hl
      djnz bc,font_high
      pop xhl
      pop xde
      pop xiy
      pop xix
      ld a,0
      ret

      ; ----- the flash memory -----

      ; The chip that a names, in xix; z if there is none, and else its kind in w.
chip: ld xix,0x200000
      ld w,(0x6c58)
      cp a,0
      jr z,chip_end
      ld xix,0x800000
      ld w,(0x6c59)
chip_end: cp w,0
      ret

flash_write: push sr
      di
      push xix
      push xiy
      calr chip
      jr z,flash_bad
      ld xiy,xix
      add xiy,xde
      cp bc,0
      jr z,flash_good
write_page: push bc
      ld.b (0x6f),0x4e
      ld b,0
write_byte: ld a,0xa0
      calr command
      ld a,(xhl+)
      ld (xiy),a
      ld w,0
write_wait: cp a,(xiy)
      jr z,written
      djnz w,write_wait
      pop bc
      jr flash_bad
written: inc 1,xiy
      djnz b,write_byte
      pop bc
      djnz bc,write_page
flash_good: ld a,0
      jr flash_end
flash_bad: ld.b (xix),0xf0
      ld a,0xff
flash_end: pop xiy
      pop xix
      pop sr
      ret

flash_erase: push sr
      di
      push xix
      push xiy
      calr chip
      jrl z,flash_bad
      ld xiy,0
      ld c,7                         ; the block of 64 KiB that has the last four
      dec 1,w
      jr z,erase_kind
      ld c,15
      dec 1,w
      jr z,erase_kind
      ld c,31
erase_kind: cp b,c
      jr nc,erase_last
      ld iy,0
      ld a,b
      jr erase_place
erase_last: sub b,c
      cp b,3
      jrl ugt,flash_bad
      push xhl
      ld xhl,0
      ld l,b
      add l,l
      ld xiy,lasts
      add xiy,xhl
      pop xhl
      ld iy,(xiy)
      ld a,c
erase_place: push xwa                ; xiy = xix + a * 10000 + iy
      ld w,0
      ld bc,wa
      sll 16,xbc
      pop xwa
      ld bc,iy
      ld xiy,xix
      add xiy,xbc
      calr erase_start
      ld.b (xiy),0x30
      jr erase_wait
lasts: dw 0,0x8000,0xa000,0xc000

flash_erase_all: push sr
      di
      push xix
      push xiy
      calr chip
      jrl z,flash_bad
      ld xiy,xix
      calr erase_start
      ld.b (xix+0x5555),0x10
erase_wait: ld.b (0x6f),0x4e
      ld a,(xiy)
      cp a,0xff
      jr nz,erase_wait
      jrl flash_good
erase_start: ld a,0x80
      calr command
      ld.b (xix+0x5555),0xaa
      ld.b (xix+0x2aaa),0x55
      ret

given: db 0x88,0x8c,0x88,0x88,0x88,0x88,0x88,0x88,0x88,0x88,0x88
shades: dw 0xfff,0xddd,0xbbb,0x999,0x666,0x444,0x222,0
letters:
${(FONT.match(/.{32}/g) ?? []).map((row) => `      db ${(row.match(/../g) ?? []).map((b) => `0x${b}`).join(',')}`).join('\n')}
      ds 8

      org 0xfffe00
      dl ${CALLS.join(',')}
      org 0xffff00
      dl reset,${INTERRUPTS.map(game).join(',')}
`;

export function systemRom(color: boolean): Uint8Array {
  const rom = new Uint8Array(65536).fill(0xff);
  const program = assemble900(SOURCE.replace('COLOR', color ? '0x10' : '0'));
  rom.set(program.bytes, program.from - 0xff0000);
  return rom;
}

export const neoGeoPocketRom = (): Uint8Array => systemRom(false);
export const neoGeoPocketColorRom = (): Uint8Array => systemRom(true);
