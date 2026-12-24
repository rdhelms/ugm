// UGM's own programs for the 4 KiB ROM of the Pokémon mini (machines/pokemon-mini), in place of Nintendo's: they set the
// console up, start the cartridge, send it its interrupts, and answer the calls that games make by INT.
//
// The numbers of the interrupts and of the calls, what each call does, and where a cartridge wants to be entered are as
// the console's programmers found them (https://github.com/pokemon-mini/pm-dev-docs/wiki: PM_Bios, PM_Cartridge). No
// byte here is Nintendo's.
//
// Absent: Nintendo's opening, and what the calls about removed cartridges, Nintendo's development card and its RAM
// vector do: these return at once. The console never turns off by itself: a game that turns it off waits, with the
// display off, for the Power button, and begins again.

import { assembleS1C88 } from './s1c88-asm.ts';

// Where the cartridge is entered for the interrupts from 3 on, 6 bytes each. Those of the buttons follow that for a
// shake, and that for the cartridge is the last. 17, 18 and 19 have none.
const entry = (n: number): number | null =>
  (n >= 3 && n <= 0x10 ? 0x2108 + 6 * (n - 3) : n >= 0x15 && n <= 0x1f ? 0x215c + 6 * (n - 0x15) : n === 0x14 ? 0x219e : null);

const CALLS: Record<number, string> = {
  0x21: 'suspend', 0x24: 'shut_down', 0x26: 'set_default', 0x27: 'step_contrast', 0x28: 'use_default', 0x29: 'get_default', 0x2a: 'set_contrast',
  0x2b: 'display_on', 0x2c: 'set_up_display', 0x2d: 'display_off', 0x3d: 'has_cartridge', 0x3f: 'set_rate', 0x40: 'get_rate', 0x41: 'has_many', 0x4c: 'pulse',
};

const PROGRAMS = `
      DEFW start
${Array.from({ length: 0x4c }, (_, k) => `      DEFW ${CALLS[k + 1] ?? entry(k + 1) ?? 'nothing'}`).join('\n')}

nothing: RETE

start: LD SC,#0xC0          ; no interrupts
      LD EP,#0
      LD XP,#0
      LD YP,#0
      LD NB,#0
      LD SP,#0x2000
      LD BR,#0x20
      LD IX,#0x1000         ; the memory is 0
      LD HL,#0x1000
clear: LD [IX],#0
      INC IX
      DEC HL
      JRS NZ,clear
      LD [BR:0x00],#0x7F    ; the contrast 1F, and the cartridge and the display connected
      LD [BR:0x01],#0x20
      LD [BR:0x02],#0xC2
      LD [BR:0x19],#0x30    ; both clocks run
      LD [BR:0x80],#0
      INT [0x58]            ; set_up_display
      LD BA,[0x2102]        ; a cartridge begins with an instruction
      CP BA,#0
      JRS Z,$
      JRL 0x2102

set_up_display: LD [BR:0xFE],#0xE2
      LD [BR:0xFE],#0x40
      LD [BR:0xFE],#0xA0
      LD [BR:0xFE],#0xA4
      LD [BR:0xFE],#0xA6
      LD [BR:0xFE],#0xC0
      INT [0x50]            ; use_default
display_on: LD [BR:0xFE],#0xAF
      RETE
display_off: LD [BR:0xFE],#0xAE
      RETE

use_default: PUSH A
      INT [0x52]            ; get_default
      INT [0x54]            ; set_contrast
      POP A
      RETE
set_contrast: LD [BR:0xFE],#0x81
      LD [BR:0xFE],A
      RETE
get_default: LD A,[BR:0x00]
      SRL A
      SRL A
      RETE
set_default: PUSH A
      SLL A
      SLL A
      OR A,#3
      LD [BR:0x00],A
      POP A
      RETE
; One more, or with the flag Z one less. A is 0, or FF where there is none.
step_contrast: JRS Z,less
      LD A,[BR:0x00]
      CP A,#0xFC
      JRS NC,no_more
      ADD A,#4
      JRS stepped
less: LD A,[BR:0x00]
      CP A,#4
      JRS C,no_more
      SUB A,#4
stepped: LD [BR:0x00],A
      INT [0x50]
      LD A,#0
      RETE
no_more: LD A,#0xFF
      RETE

set_rate: PUSH BA
      AND A,#7
      SLL A
      LD B,A
      LD A,[BR:0x81]
      AND A,#0xF1
      OR A,B
      LD [BR:0x81],A
      POP BA
      RETE
get_rate: LD A,[BR:0x81]
      SRL A
      AND A,#7
      RETE

; These answer with the flag Z that the caller finds: 0 for a cartridge, and 1 for one with a single game.
has_cartridge: PUSH BA
      LD BA,[SP+2]
      AND A,#0xFE
      LD [SP+2],BA
      POP BA
      RETE
has_many: PUSH BA
      LD BA,[SP+2]
      OR A,#0x01
      LD [SP+2],BA
      POP BA
      RETE

; Light for B times 16 cycles.
pulse: LD [IY],#0x02
light: NOP
      NOP
      NOP
      NOP
      NOP
      NOP
      DJR NZ,light
      LD [IY],#0x00
      RETE

suspend: LD [BR:0xFE],#0xAE
      CARL wait_for_power
      LD [BR:0xFE],#0xAF
      RETE
shut_down: LD SC,#0xC0
      LD [BR:0x71],#0
      LD [BR:0xFE],#0xAE
      CARL wait_for_power
      JRL start
; Until the button is let go, pressed, and let go again.
wait_for_power: BIT [BR:0x52],#0x80
      JRS Z,wait_for_power
pressed: BIT [BR:0x52],#0x80
      JRS NZ,pressed
let_go: BIT [BR:0x52],#0x80
      JRS Z,let_go
      RET
`;

export function pokemonMiniPrograms(): Uint8Array {
  return assembleS1C88(PROGRAMS, 0x1000).memory;
}
