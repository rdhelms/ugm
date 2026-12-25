// UGM's own start-up ROM for the PocketStation (machines/pocketstation), under UGM's licence, in place of Sony's: what
// this file assembles (checks/arm-asm.ts), 16 KiB at $4000000. It shows the picture of a program on the memory card,
// changes to another with left and right, and starts it with the fire button; and it has the functions that a program
// calls with SWI 0 to $18. It is written from Martin Korth's psx-spx, chapter "Pocketstation"
// (https://psx-spx.consoledev.net/pocketstation/), which says what each function takes, gives and keeps in the first
// 512 bytes of RAM; no program of Sony's was read.
//
// Without: the memory card's port (its functions do nothing), saved states of programs (files of the kind MCX1 start
// from their beginning), alarms, the characters that GetPtrToAlarmSetting's second word is the address of (it is 0),
// and FlashWriteSerial.

import { assembleArm } from './arm-asm.ts';

const KERNEL = `
; The kernel's places in RAM.
COM = $C0
FUNC3 = $C8
OTHER = $CE        ; the other file's number that MakeAlternateDirIndex sets
CENTURY = $CF
RUNS = $D0         ; the number of the file that runs, 0 this ROM's own part
NEXT = $D2         ; and of the next one that DoExecute starts, with its parameter
PARAMETER = $D4
ALARM = $D8
TABLE = $E0
OLD_YEAR = $CD
CALLBACKS = $F8

.org $4000000
 B start
 B stop
 B stop
 B stop
 B stop
 B stop
 B stop
stop: B stop

start: MOV r0, #$D3
 MSR CPSR, r0
 MOV r0, #0
 MOV r1, #0
clear: STR r0, [r1], #4
 CMP r1, #$800
 BNE clear
 MOV r1, #0             ; the exceptions' instructions and addresses
 LDR r0, =$E59FF018     ; LDR pc, [pc, #$18]
 LDR r2, =handlers
vectors: LDR r3, [r2], #4
 STR r3, [r1, #$20]
 STR r0, [r1], #4
 CMP r1, #$20
 BNE vectors
 LDR r0, =swis
 STR r0, [r1, #TABLE - $20]
 MOV r0, #$20
 STRB r0, [r1, #CENTURY - $20]
 LDR r1, =$6000000
 MOV r0, #3
 STR r0, [r1]
 LDR r1, =$D800000
 MOV r0, #15
 STR r0, [r1]
 MOV r0, #$62
 STR r0, [r1, #4]
 MOV r0, #$0D
 STR r0, [r1, #8]
 MOV r0, #0
 STR r0, [r1, #$10]
 LDR r1, =$C800000
 MOV r0, #2
 STR r0, [r1]
 LDR r1, =$6000300
 LDRH r0, [r1, #8]
 AND r0, r0, #$3F
 LDR r1, =$D000004
 STR r0, [r1]
 LDR r1, =$B800000
 MOV r0, #14
 STR r0, [r1]
 LDR r0, [r1, #12]
 MOV r0, r0, LSR #16
 MOV r2, #OLD_YEAR
 STRB r0, [r2]
 B begin
 .pool
handlers: .word start, undefined, swi, stop, stop, stop, interrupt, fast

undefined: MOVS pc, lr  ; passed over

; ----- interrupts: the callbacks that SetCallbacks set -----
interrupt: SUB lr, lr, #4
 STMFD sp!, {r0, r1, r12, lr}
 MOV r12, #CALLBACKS
 LDR r12, [r12, #4]
 CMP r12, #0
 BEQ quiet
 MOV lr, pc
 BX r12
century: LDR r12, =$A000000
 LDR r0, [r12]
 TST r0, #$200          ; the clock's: a new century when the year goes from 99 to 0
 BEQ back
 MOV r0, #$200
 STR r0, [r12, #$10]
 LDR r12, =$B800000
 LDR r0, [r12, #12]
 MOV r0, r0, LSR #16
 AND r0, r0, #$FF
 MOV r12, #OLD_YEAR
 LDRB r1, [r12]
 STRB r0, [r12]
 CMP r0, r1
 BCS back
 LDRB r0, [r12, #CENTURY - OLD_YEAR]
 ADD r0, r0, #1
 AND r1, r0, #15
 CMP r1, #10
 ADDEQ r0, r0, #6
 STRB r0, [r12, #CENTURY - OLD_YEAR]
back: LDMFD sp!, {r0, r1, r12, pc}^
quiet: LDR r12, =$A000000 ; with no callback every interrupt but the clock's is answered, and a button's is turned off
 LDR r0, [r12]
 LDR r1, [r12, #8]
 AND r0, r0, r1
 BIC r1, r0, #$200
 STR r1, [r12, #$10]
 AND r1, r0, #$1F
 STR r1, [r12, #12]
 B century

fast: SUB lr, lr, #4
 STMFD sp!, {r0, r1, r12, lr}
 MOV r12, #CALLBACKS
 LDR r12, [r12, #8]
 CMP r12, #0
 BEQ unheard
 MOV lr, pc
 BX r12
 LDMFD sp!, {r0, r1, r12, pc}^
unheard: LDR r12, =$A000000
 LDR r0, =$2040
 STR r0, [r12, #$10]
 LDMFD sp!, {r0, r1, r12, pc}^
 .pool

; ----- the functions -----
swi: STMFD sp!, {r1-r12, lr}
 MRS r12, SPSR
 TST r12, #$20
 LDRHNE r11, [lr, #-2]
 LDRHEQ r11, [lr, #-4]
 AND r11, r11, #$FF
 CMP r11, #$19
 BCS done
 MOV r12, #TABLE
 LDR r12, [r12]
 LDR r12, [r12, r11, LSL #2]
 MOV lr, pc
 BX r12
done: LDMFD sp!, {r1-r12, pc}^

swis: .word start, set_callback, own_function, write_virtual, set_speed, nothing, com_flags, docking
 .word prepare, execute, read_serial, clear_com, set_clock, date, time, nothing
 .word write_physical, com_off, nothing, alarm, table, alternate, runs, func3
 .word odd_byte

nothing: MOV r0, #0
 BX lr

set_callback: MOV r12, #CALLBACKS
 AND r0, r0, #3
 ADD r12, r12, r0, LSL #2
 LDR r0, [r12]
 STR r1, [r12]
 BX lr

own_function: MOV r12, #CALLBACKS
 LDR r12, [r12]
 CMP r12, #0
 BEQ start
 BX r12

; The virtual sector's block: the one that its place has.
write_virtual: MOV r2, r0, LSR #6
 CMP r2, #16
 BCS failed
 LDR r12, =$6000000
 LDR r4, [r12, #8]
 ADD r12, r12, #$100
 MOV r3, #0
seek: MOV r5, r4, LSR r3
 TST r5, #1
 BEQ other
 LDR r5, [r12, r3, LSL #2]
 AND r5, r5, #15
 CMP r5, r2
 BEQ sector
other: ADD r3, r3, #1
 CMP r3, #16
 BNE seek
failed: MOV r0, #1
 BX lr
sector: AND r0, r0, #63
 ORR r0, r0, r3, LSL #6
write_physical: CMP r0, #$400
 BCS failed
 LDR r12, =$6000000
 MOV r2, #$21
 STR r2, [r12, #16]
 LDR r3, =$80055AA
 LDR r4, =$8002A54
 LDR r2, =$FFAA
 STRH r2, [r3]
 LDR r2, =$FF55
 STRH r2, [r4]
 LDR r2, =$FFA0
 STRH r2, [r3]
 MOV r3, #$8000000
 ADD r3, r3, r0, LSL #7
 MOV r4, #0
half: LDRH r2, [r1, r4]
 STRH r2, [r3, r4]
 ADD r4, r4, #2
 CMP r4, #128
 BNE half
 MOV r2, #4000
wait: SUBS r2, r2, #4
 BNE wait
busy: LDR r2, [r12, #16]
 TST r2, #4
 BEQ busy
 MOV r2, #0
 STR r2, [r12, #16]
 MOV r0, #0
 MOV r4, #0
same: LDRH r2, [r1, r4]
 LDRH r5, [r3, r4]
 CMP r2, r5
 MOVNE r0, #1
 ADD r4, r4, #2
 CMP r4, #128
 BNE same
 BX lr

set_speed: LDR r12, =$6000000
 TST r0, #8
 MOVEQ r1, #0
 MOVNE r1, #16
 STR r1, [r12, #12]
 STR r1, [r12, #16]
 LDR r12, =$B000000
 LDR r1, [r12]
 STR r0, [r12]
steady: LDR r2, [r12]
 TST r2, #16
 BEQ steady
 AND r0, r1, #15
 BX lr
 .pool

com_flags: MOV r0, #COM
 BX lr
docking: AND r0, r0, #$70000
 MOV r12, #COM
 LDR r1, [r12]
 BIC r1, r1, #$70000
 ORR r1, r1, r0
 STR r1, [r12]
 BX lr
clear_com: MOV r12, #COM
 LDR r0, [r12]
 BIC r0, r0, #$400
 STR r0, [r12]
 BX lr
com_off: MOV r12, #COM  ; never in a PlayStation
 LDR r0, [r12]
 BIC r0, r0, #$200
 STR r0, [r12]
 BX lr

read_serial: LDR r12, =$6000300
 LDRH r0, [r12]
 LDRH r1, [r12, #2]
 ORR r0, r0, r1, LSL #16
 BX lr

odd_byte: MOV r12, #$8000000
 ADD r12, r12, r0, LSL #7
 LDRH r0, [r12, #$7E]
 AND r0, r0, #$FF
 BX lr

date: LDR r12, =$B800000
again: LDR r0, [r12, #12]
 LDR r1, [r12, #12]
 CMP r0, r1
 BNE again
 BIC r0, r0, #$FF000000
 MOV r12, #CENTURY
 LDRB r1, [r12]
 ORR r0, r0, r1, LSL #24
 BX lr
time: LDR r12, =$B800000
more: LDR r0, [r12, #8]
 LDR r1, [r12, #8]
 CMP r0, r1
 BNE more
 BX lr

; The clock stands still while each of its seven fields goes on by one until it is what it shall be.
set_clock: MOV r12, #CENTURY
 MOV r2, r0, LSR #24
 STRB r2, [r12]
 MOV r2, r0, LSR #16
 STRB r2, [r12, #OLD_YEAR - CENTURY]
 LDR r12, =$B800000
 MOV r3, #0
field: MOV r4, r3, LSL #1
 ORR r4, r4, #1
 STR r4, [r12]
 CMP r3, #4
 ADDCC r5, r12, #8      ; the time's register, or the date's
 ADDCS r5, r12, #12
 MOVCC r6, r1
 MOVCS r6, r0
 AND r7, r3, #3
 MOV r7, r7, LSL #3
 MOV r6, r6, LSR r7
 AND r6, r6, #$FF
 MOV r9, #100           ; a value that no clock shows is not waited for
turn: LDR r8, [r5]
 MOV r8, r8, LSR r7
 AND r8, r8, #$FF
 CMP r8, r6
 BEQ set
 STR r4, [r12, #4]
 SUBS r9, r9, #1
 BNE turn
set: ADD r3, r3, #1
 CMP r3, #7
 BNE field
 MOV r4, #14
 STR r4, [r12]
 LDR r0, [r12, #12]
 MOV r0, r0, LSR #16
 BX lr

alarm: MOV r0, #ALARM
 BX lr
table: MOV r0, #TABLE
 BX lr
func3: MOV r0, #FUNC3
 BX lr
runs: MOV r12, #RUNS
 LDRH r0, [r12]
 CMP r0, #0
 LDRBEQ r0, [r12, #OTHER - RUNS]
 BX lr
alternate: MOV r12, #OTHER
 CMP r0, #0
 BEQ told
 LDRH r2, [r12, #RUNS - OTHER]
 CMP r1, #0
 CMPNE r1, r2
 STRBEQ r1, [r12]
told: LDRB r0, [r12]
 BX lr

prepare: STMFD sp!, {lr}
 MOV r12, #NEXT
 CMP r0, #0
 BEQ kept
 CMP r1, #0
 BEQ keep
 MOV r0, r1
 BL is_program
 CMP r0, #0
 BEQ kept
keep: MOV r12, #NEXT
 STRH r1, [r12]
 STR r2, [r12, #PARAMETER - NEXT]
kept: MOV r12, #NEXT
 LDRH r0, [r12]
 LDMFD sp!, {lr}
 BX lr

execute: MOV r12, #COM
 LDR r1, [r12]
 TST r1, #$200
 BXNE lr
 B run
 .pool

; Whether block r0 (1 to 15) is the first of a program's file: r0 is 1, or 0. It leaves r1 and r2.
is_program: SUB r3, r0, #1
 CMP r3, #15
 BCS no
 MOV r12, #$8000000
 ADD r3, r12, r0, LSL #7 ; its place in the card's directory
 LDRH r4, [r3]
 AND r4, r4, #$FF
 CMP r4, #$51
 BNE no
 ADD r12, r12, r0, LSL #13
 LDRH r3, [r12]
 LDR r4, =$4353         ; SC
 CMP r3, r4
 BNE no
 LDRH r3, [r12, #$52]
 LDR r4, =$434D         ; MC
 CMP r3, r4
 BNE no
 LDRH r3, [r12, #$54]
 LDR r4, =$3058         ; X0
 CMP r3, r4
 ADDNE r4, r4, #$100    ; X1
 CMPNE r3, r4
no: MOVNE r0, #0
 MOVEQ r0, #1
 BX lr

; Puts the blocks of the file that begins with block r0 at $2000000.
map: LDR r12, =$6000000
 MOV r1, #0
 STR r1, [r12]
 STR r1, [r12, #8]
 ADD r2, r12, #$100
 MOV r1, #15
unmap: STR r1, [r2], #4
 TST r2, #$40
 BEQ unmap
 MOV r1, #1
 STR r1, [r12]
 ADD r2, r12, #$100
 MOV r3, #0             ; the place
 MOV r4, #0             ; the blocks
link: STR r3, [r2, r0, LSL #2]
 MOV r1, #1
 ORR r4, r4, r1, LSL r0
 MOV r1, #$8000000
 ADD r1, r1, r0, LSL #7
 LDRH r1, [r1, #8]
 ADD r0, r1, #1         ; the next block, or $10000 at the end
 ADD r3, r3, #1
 CMP r0, #16
 CMPCC r3, #15
 BCC link
 STR r4, [r12, #8]
 MOV r1, #2
 STR r1, [r12]
 BX lr
 .pool

; ----- starting a program, or the chooser -----
begin: MOV r0, #0
 MOV r12, #NEXT
 STRH r0, [r12]
 STR r0, [r12, #PARAMETER - NEXT]
run: MOV r0, #$D2
 MSR CPSR, r0
 MOV sp, #$180
 MOV r0, #$D1
 MSR CPSR, r0
 MOV sp, #$200
 MOV r0, #$DF
 MSR CPSR, r0
 MOV sp, #$800
 MOV lr, #0
 MOV r0, #$D3
 MSR CPSR, r0
 MOV sp, #$180
 LDR r12, =$A000000
 LDR r0, =$3FFF
 STR r0, [r12, #12]
 STR r0, [r12, #$10]
 LDR r12, =$A800000
 MOV r0, #0
 STR r0, [r12, #8]
 STR r0, [r12, #$18]
 STR r0, [r12, #$28]
 LDR r12, =$D800000
 STR r0, [r12, #$10]
 MOV r1, #$20
 STR r1, [r12, #4]
 MOV r12, #CALLBACKS
 STR r0, [r12]
 STR r0, [r12, #4]
 STR r0, [r12, #8]
 STR r0, [r12, #12]
 MOV r12, #FUNC3
 STRH r0, [r12]
 STRB r0, [r12, #OTHER - FUNC3]
 LDR r12, =$D000000
 MOV r0, #$68           ; the display is on, 32 pictures a second
 STR r0, [r12]
 MOV r0, #7
 BL set_speed
 MOV r12, #NEXT
 LDRH r0, [r12]
 STRH r0, [r12, #RUNS - NEXT]
 CMP r0, #0
 BEQ choose
 BL map
 MOV r0, #$200
 MOV r1, #0
empty: STR r1, [r0], #4
 CMP r0, #$800
 BNE empty
 MOV r12, #PARAMETER
 LDR r0, [r12]
 LDR r12, =$2000000
 LDR lr, [r12, #$5C]
 MOV r1, #$10
 TST lr, #1
 ORRNE r1, r1, #$20
 BIC lr, lr, #1
 MSR SPSR, r1
 MOV r1, #0
 MOV r2, #0
 MOV r3, #0
 MOVS pc, lr

; The chooser. r10: the file's number; r11: the buttons held before; r9: the picture's first word, r8: its count of
; pictures, r7: thirtieths of a second for each, r6: the picture shown, r5: the thirtieths left.
choose: MOV r12, #PARAMETER
 LDR r0, [r12]
 MOV r10, #1
 MOV r1, r0, LSR #4
 CMP r1, #3
 ANDEQ r10, r0, #15
 MOV r11, #$1F
 LDR r12, =$A800000     ; timer 0: 30 times a second
 LDR r0, =4163
 STR r0, [r12]
 STR r0, [r12, #4]
 MOV r0, #5
 STR r0, [r12, #8]
 MOV r4, #1
 BL find
picture: CMP r10, #0
 LDREQ r9, =no_program
 MOVEQ r8, #1
 MOVEQ r7, #1
 BEQ first
 MOV r0, r10
 BL map
 MOV r12, #$2000000
 LDRH r0, [r12, #2]
 AND r0, r0, #15
 ADD r9, r12, r0, LSL #7
 ADD r9, r9, #$80       ; after the title and the coloured pictures
 LDRH r0, [r12, #$54]
 TST r0, #$100
 ADDNE r9, r9, #$800
 LDRH r0, [r12, #$56]
 AND r1, r0, #$FF       ; the programs' pictures
 MOV r0, r0, LSR #8
 ADD r0, r0, #15
 MOV r0, r0, LSR #4
 ADD r9, r9, r0, LSL #7
 LDRH r8, [r12, #$50]
 CMP r1, #0
 MOVEQ r7, #6
 BEQ checked
 ADD r9, r9, r8, LSL #7
 LDRH r8, [r9]
 LDRH r7, [r9, #2]
 LDR r9, [r9, #4]
checked: CMP r8, #0
 MOVEQ r8, #1
 CMP r7, #0
 MOVEQ r7, #1
first: MOV r6, #0
show: ADD r0, r9, r6, LSL #7
 LDR r1, =$D000100
word: LDR r2, [r0], #4
 STR r2, [r1], #4
 TST r1, #$80
 BEQ word
 MOV r5, r7
frame: LDR r12, =$A000000
tock: LDR r0, [r12]
 TST r0, #$80
 BEQ tock
 MOV r0, #$80
 STR r0, [r12, #$10]
 LDR r0, [r12, #4]
 AND r0, r0, #$1F
 BIC r1, r0, r11        ; the buttons pressed now
 MOV r11, r0
 CMP r10, #0
 BEQ frame
 TST r1, #1
 BNE fire
 MOV r4, #0
 TST r1, #2
 MOVNE r4, #1
 TST r1, #4
 SUBNE r4, r4, #1
 CMP r4, #0
 ADDNE r10, r10, r4
 BLNE find
 CMP r4, #0
 BNE picture
 SUBS r5, r5, #1
 BNE frame
 ADD r6, r6, #1
 CMP r6, r8
 MOVEQ r6, #0
 B show
fire: MOV r12, #NEXT
 STRH r10, [r12]
 MOV r0, #0
 STR r0, [r12, #PARAMETER - NEXT]
 B run

; The program's file from r10 on, by steps of r4; r10 is 0 if the card has none.
find: STMFD sp!, {r4, lr}
 MOV r5, r4
 MOV r6, #16
step: AND r10, r10, #15
 MOV r0, r10
 BL is_program
 CMP r0, #0
 BNE found
 ADD r10, r10, r5
 SUBS r6, r6, #1
 BNE step
 MOV r10, #0
found: LDMFD sp!, {r4, lr}
 BX lr
 .pool
no_program: ${[
  '................................', '................................', '....#####################.......', '....#...................##......',
  '....#...................###.....', '....#...................####....', '....#...#####...........#####...', '....#..#######..............#...',
  '....#..##...##..............#...', '....#.......##..............#...', '....#......##...............#...', '....#.....##................#...',
  '....#.....##................#...', '....#.......................#...', '....#.....##................#...', '....#.....##................#...',
  '....#.......................#...', '....#.......................#...', '....#.......................#...', '....#.......................#...',
  '....#.......................#...', '....#..###..#.....#..#.#....#...', '....#..#..#.#....#.#.#.#....#...', '....#..###..#....###..#.....#...',
  '....#..#....#....#.#..#.....#...', '....#..#....###..#.#..#.....#...', '....#.......................#...', '....#.......................#...',
  '....#########################...', '................................', '................................', '................................',
].map((line) => `\n .word ${[...line].reduce((sum, c, x) => sum + (c === '#' ? 2 ** x : 0), 0)}`).join('')}
`;

export function kernel(): Uint8Array {
  return assembleArm(KERNEL, 0x4000000, 0x4000);
}
