// UGM's own functions in the place of the two ROMs that the Nintendo DS (machines/nds) starts with, under UGM's licence. A program
// calls them by the instruction SWI, and the processors enter an interrupt through them. Written from what GBATEK, by
// Martin Korth, says that each function takes and gives; they hold nothing of Nintendo's. How long each takes is not
// what Nintendo's take.
//
// Not here: the ARM7's function 1D, which names the procedures of the console's own start-up program, and gives nothing.

import { assembleArm } from './arm-asm.ts';

// Both processors' part. An SWI keeps SPSR, r11, r12 and lr on the stack of its own mode, as the console's does, and runs
// the function in system mode with the caller's interrupts. A function may change r0 to r3, r11 and r12, of which only
// r0, r1 and r3 reach the caller.
const both = (nine: boolean): string => `
      B stop
      B stop
      B call
      B stop
      B stop
      B stop
      B interrupt
stop: B stop

interrupt:
      STMFD sp!, {r0-r3, r12, lr}
${nine ? `
      .word $EE190F11                 ; where the fast memory for data is
      MOV r0, r0, LSR #12
      MOV r0, r0, LSL #12
      ADD r0, r0, #$4000` : `
      MOV r0, #$4000000`}
      ADD lr, pc, #0
      LDR pc, [r0, #-4]
      LDMFD sp!, {r0-r3, r12, lr}
      SUBS pc, lr, #4

call:
      STMFD sp!, {r11, r12, lr}
      LDRB r12, [lr, #-2]
      MRS r11, SPSR
      STMFD sp!, {r11}
      AND r11, r11, #$80
      ORR r11, r11, #$1F
      MSR CPSR, r11
      STMFD sp!, {r2, lr}
      CMP r12, #32
      MOVCS r12, #1
      LDR r11, =functions
      LDR r12, [r11, r12, LSL #2]
      ADD lr, pc, #0
      BX r12
      LDMFD sp!, {r2, lr}
      MOV r12, #$D3
      MSR CPSR, r12
      LDMFD sp!, {r11}
      MSR SPSR, r11
      LDMFD sp!, {r11, r12, lr}
      MOVS pc, lr
      .pool

functions:
      .word reset, none, none, loop, wait, wait_blank, halt, ${nine ? 'none, none' : 'sleep, bias'}
      .word divide, none, copy, copy_fast, root, checksum, debugger
      .word unpack, lz, lz_calls, huffman_calls, rl, rl_calls, ${nine ? 'bytes_sum, none, halves_sum' : 'none, none, none'}
      .word none, ${nine ? 'none, none, none, none, none, post' : 'sine, pitch, volume, none, none, custom'}

debugger:
      MOV r0, #0                      ; 4 MiB: not a developer's console
none: BX lr

loop: SUBS r0, r0, #1
      BGT loop
      BX lr

      ; To wait for one of the interrupts r1. The program's handler notes those that came.
wait_blank:
      MOV r0, #1
      MOV r1, #1
wait:
      STMFD sp!, {lr}
      MOV r3, #$4000000
${nine ? `
      .word $EE19BF11
      MOV r11, r11, LSR #12
      MOV r11, r11, LSL #12
      ADD r11, r11, #$4000` : `
      MOV r11, r3`}
      CMP r0, #0
      BEQ ${nine ? 'wait_more' : 'wait_look'}                   ; the ARM9's waits for one interrupt at least
      BL noted
wait_more:
${nine ? `
      MOV r0, #0
      .word $EE070F90` : `
      MOV r0, #$80
      STRB r0, [r3, #$301]`}
wait_look:
      BL noted
      BEQ wait_more
      LDMFD sp!, {lr}
      BX lr
noted:
      MOV r12, #0
      STR r12, [r3, #$208]
      LDR r12, [r11, #-8]
      AND r2, r12, r1
      BIC r12, r12, r1
      STR r12, [r11, #-8]
      MOV r12, #1
      STR r12, [r3, #$208]
      CMP r2, #0
      BX lr

      ; r0 / r1: r0 the quotient, r1 the remainder, r3 the quotient without its sign. It never ends for r1 = 0, as the
      ; console's.
divide:
      MOV r11, r0
      EOR r12, r0, r1
      CMP r1, #0
      RSBLT r1, r1, #0
      CMP r0, #0
      RSBLT r0, r0, #0
      MOV r3, #0
      MOV r2, #1
divide_up:
      CMP r1, r0, LSR #1
      MOVLS r1, r1, LSL #1
      MOVLS r2, r2, LSL #1
      BLS divide_up
divide_down:
      CMP r0, r1
      SUBCS r0, r0, r1
      ADDCS r3, r3, r2
      MOV r1, r1, LSR #1
      MOVS r2, r2, LSR #1
      BNE divide_down
      MOV r1, r0
      CMP r11, #0
      RSBLT r1, r1, #0
      MOV r0, r3
      CMP r12, #0
      RSBLT r0, r0, #0
      BX lr

root:
      MOV r1, #$40000000
      MOV r2, #0
root_bit:
      ORR r3, r2, r1
      MOV r2, r2, LSR #1
      CMP r0, r3
      SUBCS r0, r0, r3
      ORRCS r2, r2, r1
      MOVS r1, r1, LSR #2
      BNE root_bit
      MOV r0, r2
      BX lr

      ; r2: bits 20..0 the count, 24 the same unit again and again, 26 words, not halfwords.
copy:
${nine ? '' : `
      CMP r0, #$4000                  ; the ROM is not to be read
      BXCC lr`}
      MOV r12, r2, LSL #11
      MOVS r12, r12, LSR #11
      BXEQ lr
      TST r2, #$4000000
      BNE copy_words
      BIC r0, r0, #1
      BIC r1, r1, #1
      TST r2, #$1000000
      BNE fill_halves
copy_half:
      LDRH r3, [r0], #2
      STRH r3, [r1], #2
      SUBS r12, r12, #1
      BNE copy_half
      BX lr
fill_halves:
      LDRH r3, [r0]
fill_half:
      STRH r3, [r1], #2
      SUBS r12, r12, #1
      BNE fill_half
      BX lr
copy_words:
      BIC r0, r0, #3
      BIC r1, r1, #3
      TST r2, #$1000000
      BNE fill_words
copy_word:
      LDR r3, [r0], #4
      STR r3, [r1], #4
      SUBS r12, r12, #1
      BNE copy_word
      BX lr
fill_words:
      LDR r3, [r0]
fill_word:
      STR r3, [r1], #4
      SUBS r12, r12, #1
      BNE fill_word
      BX lr

      ; Eight words at a time for the first quarter, and one at a time from there on, as the console's.
copy_fast:
${nine ? '' : `
      CMP r0, #$4000
      BXCC lr`}
      MOV r12, r2, LSL #11
      MOVS r12, r12, LSR #11
      BXEQ lr
      BIC r0, r0, #3
      BIC r1, r1, #3
      MOVS r11, r12, LSR #5
      BEQ fast_rest
      SUB r12, r12, r11, LSL #3
      STMFD sp!, {r2, r4-r10}
      TST r2, #$1000000
      BNE fast_fill
fast_copy:
      LDMIA r0!, {r3-r10}
      STMIA r1!, {r3-r10}
      SUBS r11, r11, #1
      BNE fast_copy
      B fast_done
fast_fill:
      LDR r3, [r0]
      MOV r4, r3
      MOV r5, r3
      MOV r6, r3
      MOV r7, r3
      MOV r8, r3
      MOV r9, r3
      MOV r10, r3
fast_store:
      STMIA r1!, {r3-r10}
      SUBS r11, r11, #1
      BNE fast_store
fast_done:
      LDMFD sp!, {r2, r4-r10}
fast_rest:
      TST r2, #$1000000
      BNE fill_words
      B copy_word

      ; CRC-16 of r2 bytes from r1 on, by halves.
checksum:
      LDR r11, =nibbles
checksum_half:
      SUBS r2, r2, #2
      BXLT lr
      LDRH r3, [r1], #2
      EOR r0, r0, r3
${[1, 2, 3, 4].map(() => `
      AND r12, r0, #15
      LDR r12, [r11, r12, LSL #2]
      EOR r0, r12, r0, LSR #4`).join('')}
      B checksum_half
      .pool
nibbles:
      .word 0, $CC01, $D801, $1400, $F001, $3C00, $2800, $E401, $A001, $6C00, $7800, $B401, $5000, $9C01, $8801, $4400

      ; Units of 1, 2, 4 or 8 bits become wider ones. At r2: the bytes there are, both widths, what is added.
unpack:
      STMFD sp!, {r4-r10}
      LDRH r3, [r2]
      LDRB r4, [r2, #2]
      LDRB r5, [r2, #3]
      LDR r6, [r2, #4]
      BIC r2, r6, #$80000000
      MOV r7, #0
      MOV r8, #0
unpack_byte:
      SUBS r3, r3, #1
      BLT unpack_done
      LDRB r9, [r0], #1
      MOV r10, #8
unpack_unit:
      MOV r12, #1
      MOV r12, r12, LSL r4
      SUB r12, r12, #1
      AND r11, r9, r12
      MOV r9, r9, LSR r4
      CMP r11, #0
      TSTEQ r6, #$80000000
      ADDNE r11, r11, r2
      ORR r7, r7, r11, LSL r8
      ADD r8, r8, r5
      CMP r8, #32
      STREQ r7, [r1], #4
      MOVEQ r7, #0
      MOVEQ r8, #0
      SUBS r10, r10, r4
      BNE unpack_unit
      B unpack_byte
unpack_done:
      LDMFD sp!, {r4-r10}
      BX lr

      ; What repeats what came before it, from memory to memory in bytes.
lz:
      LDR r3, [r0], #4
      MOVS r2, r3, LSR #8
      BXEQ lr
lz_flags:
      LDRB r3, [r0], #1
      MOV r3, r3, LSL #24
      ORR r3, r3, #$800000
lz_unit:
      MOVS r3, r3, LSL #1
      BEQ lz_flags
      BCS lz_again
      LDRB r12, [r0], #1
      STRB r12, [r1], #1
      SUBS r2, r2, #1
      BNE lz_unit
      BX lr
lz_again:
      STMFD sp!, {r4}
      LDRB r11, [r0], #1
      LDRB r12, [r0], #1
      ORR r12, r12, r11, LSL #8
      MOV r11, r12, LSR #12
      ADD r11, r11, #3
      BIC r12, r12, #$F000
      SUB r12, r1, r12
      SUB r12, r12, #1
lz_byte:
      LDRB r4, [r12], #1
      STRB r4, [r1], #1
      SUBS r2, r2, #1
      BEQ lz_done
      SUBS r11, r11, #1
      BNE lz_byte
      LDMFD sp!, {r4}
      B lz_unit
lz_done:
      LDMFD sp!, {r4}
      BX lr

      ; Runs of one byte.
rl:
      LDR r3, [r0], #4
      MOVS r2, r3, LSR #8
      BXEQ lr
rl_flag:
      LDRB r3, [r0], #1
      TST r3, #$80
      AND r3, r3, #$7F
      BNE rl_run
      ADD r3, r3, #1
rl_plain:
      LDRB r12, [r0], #1
      STRB r12, [r1], #1
      SUBS r2, r2, #1
      BXEQ lr
      SUBS r3, r3, #1
      BNE rl_plain
      B rl_flag
rl_run:
      ADD r3, r3, #3
      LDRB r12, [r0], #1
rl_same:
      STRB r12, [r1], #1
      SUBS r2, r2, #1
      BXEQ lr
      SUBS r3, r3, #1
      BNE rl_same
      B rl_flag

      ; The same two, and Huffman's codes, whose source is read by functions of the program, at r3: open, close, a byte, a
      ; halfword, a word. They write halfwords, or words. r4: the source, r5: the destination, r6: the functions, r7: the
      ; bytes that are still to come, r8: what is not written yet.
call_it:
      BX r3
open:
      STMFD sp!, {lr}
      MOV r4, r0
      MOV r5, r1
      MOV r6, r3
      LDR r3, [r6]
      BL call_it
      ADD r4, r4, #4
      LDMFD sp!, {lr}
      CMP r0, #0
      MOV r7, r0, LSR #8
      BX lr
get:
      STMFD sp!, {lr}
      MOV r0, r4
      ADD r4, r4, #1
      LDR r3, [r6, #8]
      BL call_it
      AND r0, r0, #$FF
      LDMFD sp!, {lr}
      BX lr
put:
      TST r5, #1
      ADD r5, r5, #1
      MOVEQ r8, r0
      ORRNE r8, r8, r0, LSL #8
      STRHNE r8, [r5, #-2]
      SUBS r7, r7, #1
      BX lr
close:
      LDR r3, [r6, #4]
      CMP r3, #0
      MOV r0, r4
      BEQ close_done
      BL call_it
      CMP r0, #0
      BLT calls_fail
close_done:
      LDMFD sp!, {r0, r4-r10, lr}
      BX lr
calls_fail:
      ADD sp, sp, #4
      LDMFD sp!, {r4-r10, lr}
      BX lr

lz_calls:
      STMFD sp!, {r4-r10, lr}
      SUB sp, sp, #4
      BL open
      BLT calls_fail
      STR r7, [sp]
      CMP r7, #0
      BEQ close
lz_calls_flags:
      BL get
      MOV r9, r0, LSL #24
      ORR r9, r9, #$800000
lz_calls_unit:
      MOVS r9, r9, LSL #1
      BEQ lz_calls_flags
      BCS lz_calls_again
      BL get
      BL put
      BNE lz_calls_unit
      B close
lz_calls_again:
      BL get
      MOV r10, r0, LSL #8
      BL get
      ORR r10, r10, r0
      MOV r11, r10, LSR #12
      ADD r11, r11, #3
      BIC r10, r10, #$F000
      ADD r10, r10, #1
lz_calls_byte:
      SUB r1, r5, r10
      LDRB r0, [r1]
      BL put
      BEQ close
      SUBS r11, r11, #1
      BNE lz_calls_byte
      B lz_calls_unit

rl_calls:
      STMFD sp!, {r4-r10, lr}
      SUB sp, sp, #4
      BL open
      BLT calls_fail
      STR r7, [sp]
      CMP r7, #0
      BEQ close
rl_calls_flag:
      BL get
      ANDS r10, r0, #$80
      AND r9, r0, #$7F
      ADDEQ r9, r9, #1
      ADDNE r9, r9, #3
      BL get
      MOV r11, r0
rl_calls_byte:
      BL put
      BEQ close
      SUBS r9, r9, #1
      BEQ rl_calls_flag
      CMP r10, #0
      MOVNE r0, r11
      BLEQ get
      B rl_calls_byte

      ; The tree is copied to r2, for the program reads its source only forwards.
huffman_calls:
      STMFD sp!, {r4-r10, lr}
      SUB sp, sp, #4
      MOV r9, r2
      BL open
      BLT calls_fail
      STR r7, [sp]
      CMP r7, #0
      BEQ close
      AND r0, r0, #15
      STMFD sp!, {r0, r9}
      BL get
      STRB r0, [r9], #1
      MOV r10, r0, LSL #1
      ADD r10, r10, #1
huffman_tree:
      BL get
      STRB r0, [r9], #1
      SUBS r10, r10, #1
      BNE huffman_tree
      LDR r11, [sp, #4]
      ADD r11, r11, #1
      MOV r8, #$80000000              ; this bit falls out when the word is full
huffman_word:
      MOV r0, r4
      ADD r4, r4, #4
      LDR r3, [r6, #16]
      BL call_it
      MOV r9, r0
      MOV r10, #32
huffman_bit:
      LDRB r0, [r11]
      AND r1, r0, #$3F
      BIC r2, r11, #1
      ADD r2, r2, r1, LSL #1
      ADD r11, r2, #2
      MOVS r9, r9, LSL #1
      ADDCS r11, r11, #1
      MOVCS r0, r0, LSL #1
      TST r0, #$80
      BEQ huffman_next
      LDRB r0, [r11]
      LDR r1, [sp]
      RSB r2, r1, #32
      MOVS r8, r8, LSR r1
      ORR r8, r8, r0, LSL r2
      LDR r11, [sp, #4]
      ADD r11, r11, #1
      BCC huffman_next
      STR r8, [r5], #4
      MOV r8, #$80000000
      SUBS r7, r7, #4
      ADDLE sp, sp, #8
      BLE close
huffman_next:
      SUBS r10, r10, #1
      BNE huffman_bit
      B huffman_word
`;

const NINE = `${both(true)}
halt: MOV r0, #0
      .word $EE070F90
      BX lr

post: MOV r1, #$4000000
      STRB r0, [r1, #$300]
      BX lr

      ; Each unit is the sum of those up to it.
bytes_sum:
      LDR r3, [r0], #4
      MOV r2, r3, LSR #8
      MOV r12, #0
bytes_more:
      SUBS r2, r2, #1
      BXLT lr
      LDRB r3, [r0], #1
      ADD r12, r12, r3
      STRB r12, [r1], #1
      B bytes_more
halves_sum:
      LDR r3, [r0], #4
      MOV r2, r3, LSR #8
      MOV r12, #0
halves_more:
      SUBS r2, r2, #2
      BXLT lr
      LDRH r3, [r0], #2
      ADD r12, r12, r3
      STRH r12, [r1], #2
      B halves_more

reset:
      MOV r0, #$D3
      MSR CPSR, r0
      LDR r0, =$00012078
      .word $EE010F10
      .word $EE190F11
      MOV r0, r0, LSR #12
      MOV r0, r0, LSL #12
      ADD r0, r0, #$4000
      LDR r1, =$00803FC0
      LDR r2, =$00803FA0
      LDR r3, =$00803EC0
      LDR r4, =$027FFE24
      B start_again
${again()}
      .pool
`;

const SEVEN = `${both(false)}
sleep:
      MOV r2, #$C0
      B custom
halt: MOV r2, #$80
custom:
      MOV r12, #$4000000
      STRB r2, [r12, #$301]
      BX lr

      ; The sound's middle goes to 0 or 200h in steps, r1 loops apart.
bias:
      MOV r12, #$4000000
      ADD r12, r12, #$500
      CMP r0, #0
      MOVNE r0, #$200
bias_step:
      LDR r3, [r12, #4]
      CMP r3, r0
      BXEQ lr
      ADDCC r3, r3, #1
      SUBCS r3, r3, #1
      STR r3, [r12, #4]
      MOV r2, r1
bias_wait:
      SUBS r2, r2, #1
      BGT bias_wait
      B bias_step

sine: LDR r1, =sines
      B half_of_table
pitch:
      LDR r1, =pitches
half_of_table:
      ADD r1, r1, r0, LSL #1
      LDRH r0, [r1]
      BX lr
volume:
      LDR r1, =volumes
      LDRB r0, [r1, r0]
      BX lr

reset:
      MOV r0, #$D3
      MSR CPSR, r0
      LDR r0, =$03810000
      LDR r1, =$0380FFDC
      LDR r2, =$0380FFB0
      LDR r3, =$0380FF00
      LDR r4, =$027FFE34
      B start_again
${again()}
      .pool
sines:
      .half ${Array.from({ length: 64 }, (_, k) => Math.round(Math.sin((k * Math.PI) / 128) * 0x7fff)).join(', ')}
pitches:
      .half ${Array.from({ length: 768 }, (_, k) => Math.round((2 ** (k / 768) - 1) * 0x10000)).join(', ')}
volumes:
      .byte ${Array.from({ length: 724 }, (_, k) => volumeOf(k)).join(', ')}
`;

// Clears the 512 bytes before r0, which hold the stacks, sets the stacks to r1, r2 and r3, and goes where r4 says.
function again(): string {
  return `
start_again:
      MOV r5, #0
      MOV r6, #$200
clear:
      STR r5, [r0, #-4]!
      SUBS r6, r6, #4
      BNE clear
      MOV sp, r1
      MOV lr, r5
      MSR SPSR, r5
      MOV r0, #$D2
      MSR CPSR, r0
      MOV sp, r2
      MOV lr, r5
      MSR SPSR, r5
      MOV r0, #$1F
      MSR CPSR, r0
      MOV sp, r3
      LDR lr, [r4]
${Array.from({ length: 13 }, (_, k) => `      MOV r${k}, #0`).join('\n')}
      BX lr
`;
}

// The volume at k tenths of a decibel above -72.3 dB, up to 127, for a channel whose divider is 16, 4, 2 or 1.
function volumeOf(k: number): number {
  const divider = k < 483 ? 16 : k < 603 ? 4 : k < 663 ? 2 : 1;
  return Math.min(127, Math.round(128 * divider * 10 ** ((k - 723) / 200)));
}

export const nineFunctions = (): Uint8Array => assembleArm(NINE, 0xffff0000, 0x1000);
export const sevenFunctions = (): Uint8Array => assembleArm(SEVEN, 0, 0x4000);
