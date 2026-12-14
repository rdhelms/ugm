// The Game Gear's and the Master System's processor and wiring (machines/game-gear, root game_gear, and
// machines/master-system, root master_system: the board sega_8bit_board with GAME_GEAR = 1 and 0), on the WebAssembly
// tier (src/wasm.ts). Both run the same wiring program (wiring.ts).
//
// The Game Gear's processor: the description takes the component z80 from a source of the same SHA-256 as the
// description of the Master System does (shared-component.ts), the source on which checks/master-system-zexall.ts runs
// ZEXALL-SMS.
//
// The wiring: a wiring program in a cartridge of 128 KiB, eight banks of 16 KiB in which bank b holds 0x10 + b at its
// byte 0x2000 and 0x50 + b at its byte 0x3000, and every other byte after the program is (7k + k / 256) mod 256 at its
// index k; the program's choice of banks, and the routines it calls, lie in its first 1 KiB. The memory map, ports and
// interrupts it is held to are those of SMS Power's development pages and MAME's sms.cpp, sms_m.cpp and 315_5124.cpp
// (BSD-3-Clause, revision mame0270), which machines/master-system/master-system.ugm states:
// - 0x0000-0xBFFF the cartridge through Sega's mapper: 0xFFFD, 0xFFFE and 0xFFFF choose the banks of 0x0000-0x3FFF
//   (whose first 1 KiB is always bank 0's), 0x4000-0x7FFF and 0x8000-0xBFFF, and 0xFFFC bit 3 puts the cartridge RAM
//   at 0x8000-0xBFFF, bit 2 choosing its 16 KiB bank; 0xC000-0xFFFF 8 KiB of RAM, mirrored every 8 KiB, which the
//   writes to the mapper's registers write too;
// - ports 0x40-0x7F the sound generator (written); 0x80-0xBF the VDP (A0 = 0 its data port, A0 = 1 its control port);
//   0xC0-0xFF the controller ports (A0 = 0: on the Master System port B's down and up, then port A's 2, 1, right,
//   left, down, up from bit 7 down; on the Game Gear 1, 1, then 2, 1, right, left, down, up; A0 = 1: on the Master
//   System the TH lines of ports B and A, which read 1 while they are inputs as at power-on, 1, RESET (1: not
//   pressed), then port B's 2, 1, right, left; on the Game Gear 0xFF; 0 meaning held);
// - the Game Gear's own ports: 0x00 START in bit 7 (0: held) and the overseas model in bit 6, 0x01 0x7F, 0x02 and 0x04
//   0xFF, 0x03 and 0x05 0x00, 0x06 the sound generator's stereo register (written); a read of any other port of
//   0x00-0x3F gives 0xFF;
// - interrupts: the VDP's interrupt output drives INT, a level (MAME: the VDP's irq to INPUT_LINE_IRQ0); on the Master
//   System PAUSE drives NMI, and on the Game Gear nothing does (START is read at port 0x00). The VDP's frame (MAME's
//   315_5124.cpp: 342 pixels a line at half the VDP's clock of 3 times the processor's, 262 lines in NTSC) is 262
//   lines of 228 processor clocks, 59 736 clocks; its V counter is read at port 0x7E. Its line
//   interrupt (MAME's 315_5124.cpp, SMS Power's "VDP" page): a line counter, in each of lines 0..192, is reloaded from
//   register 10 and raises the line interrupt when it is 0, and is decremented otherwise; in every other line it is
//   reloaded. Register 0 bit 4 enables it to drive the interrupt output; a status read lowers it.
//   The program takes INT in interrupt mode 1 (wiring.ts): the frame interrupt in stage 1; in stage 2 the line
//   interrupt with register 10 = 0x2F, from line 0xC1, the INT handler recording the V counter first; in stage 3
//   the same with register 10 = 0xC0; in stage 4 the line interrupt held and lowered, and disabled. The run notes
//   the tick of each rise of INT with its stage;
// - PAUSE (the Master System): one NMI when it is pressed, none while it is held and none when it is let go, as
//   Charles MacDonald's "Sega Master System Technical Information" (2002, prose from his work on the console, with no
//   stated licence, cited and not copied: https://www.smspower.org/uploads/Development/smstech-20021112.txt) states:
//   "When this button is pressed an NMI is generated ... Releasing the button does nothing."; MAME's sms.cpp and
//   315_5124.cpp agree (the VDP's /NMI-IN falls when PAUSE is pressed, and update_nmi asserts NMI at that fall only);
// - START (the Game Gear): read at port 0x00 bit 7 (0: held), and no NMI when it is pressed or let go (MAME's
//   sms_m.cpp: START reaches NMI only in the Master System mode, gg_pause_callback).
//   In stages 5..8 the run changes the inputs (Change, inputStages): on the Master System it presses PAUSE, lets it
//   go, presses it and lets it go, and changes both controllers each time; on the Game Gear it lets START go, presses
//   it, lets it go and presses it, and changes the joypad each time. Each stage records ports 0x00, 0xDC and 0xDD and
//   the NMIs taken in it.
// Not judged: when within the stage's wait the NMI comes (MAME's 315_5124.cpp passes /NMI-IN to NMI once a frame, at
// a point its own table marks "not verified"; the description passes it at once), and the byte that the processor
// reads when it acknowledges an interrupt.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult } from '../src/evidence.ts';
import type { Executor } from '../src/executor.ts';
import { assembleZ80 } from './z80asm.ts';
import { sameComponent } from './shared-component.ts';
import { DONE, frameInterruptParts, frameInterrupts, inputStages, interruptRoutines, interruptVars, ROUTINES, runWiring, sum16, type Change, type Expected, type Vdp } from './wiring.ts';

const BOARD = ['machines/master-system/master-system.ugm', 'machines/sega315-5124/sega315-5124.ugm', 'machines/tms9918/tms9918.ugm', 'machines/sn76489/sn76489.ugm', 'machines/z80/z80.ugm'];
export const FILES = ['machines/game-gear/game-gear.ugm', ...BOARD];
const RECORD = 0xc100;
const FRAME = 59736; // the processor's clocks in one frame of the VDP: 262 lines of 228
const LINE = 228;
const VDP: Vdp = { vars: 0xc040, control: 0xbf, enable: 0x20, disable: 0x00, frame: FRAME, counter: 0x7e };
const PAD = 0b1010011n; // the Game Gear's: up, down, button 1, START
const PAD1 = 0b100110n; // the Master System's port A: down, left, button 2
const PAD2 = 0b011001n; // its port B: up, right, button 1
const PAUSE = 0b1000000n; // the Master System's PAUSE in pad1, the Game Gear's START in pad
// The inputs' stages (inputStages), from stage 5, each recording ports 0x00, 0xDC and 0xDD and the NMIs taken.
const STAGES = [5, 6, 7, 8];
const STAGE_PORTS = [0x00, 0xdc, 0xdd];
const INPUTS_AT = 97; // the record of the inputs' first stage
const inputsAt = (k: number, port: number) => INPUTS_AT + 4 * k + (port < 0 ? STAGE_PORTS.length : STAGE_PORTS.indexOf(port));
// The Master System's controllers in those stages: PAUSE pressed, let go, pressed again and let go, and other buttons
// each time; the Game Gear's joypad: START let go, pressed, let go and pressed, and other buttons each time.
const PADS: [bigint, bigint][] = [[PAUSE | 0b011001n, 0b100110n], [0b110000n, 0b001111n], [PAUSE | 0b001010n, 0n], [0n, 0b110101n]];
const GG_PADS: bigint[] = [0b011001n, PAUSE | 0b100110n, 0b110000n, PAUSE | 0b001111n];

// The line interrupt's program, from INT disabled and the frame interrupt disabled. It records 15 bytes (lineParts).
function lineInterrupts(): string {
  const x = interruptVars(VDP.vars);
  const reg = (r: number, value: number) => `
        ld a, ${value}
        out (${VDP.control}), a
        ld a, ${0x80 | r}
        out (${VDP.control}), a`;
  const take = (stage: number, count: number) => `
        call li_sync
        ld a, ${stage}
        ld (${x.stage}), a
        in a, (${VDP.control})
        ei
li_wait${stage} halt
        ld a, (${x.ints})
        cp ${count}
        jr c, li_wait${stage}
        di
        xor a
        ld (${x.ints}), a`;
  const ints = `
        ld a, (${x.ints})
        call rec`;
  return `
        ld a, 3
        ld (${x.mode}), a
        xor a
        ld (${x.ints}), a${reg(10, 0x2f)}${reg(0, 0x10)}${take(2, 8)}${reg(10, 0xc0)}${take(3, 3)}
        ld a, 4
        ld (${x.stage}), a
        xor a
        ld (${x.mode}), a
        in a, (${VDP.control})
        ei
        call delay
        di${ints}
        ei
        nop
        di${ints}
        in a, (${VDP.control})
        ei
        nop
        di${ints}${reg(0, 0)}
        in a, (${VDP.control})
        xor a
        ld (${x.ints}), a
        ei
        call delay
        di${ints}
`;
}

function lineParts(at: number): Expected[] {
  return [
    { id: 'the line interrupt taken through INT, with register 10 = 0x2F in lines 0x2F, 0x5F, 0x8F and 0xBF of each frame', at, bytes: [0x2f, 0x5f, 0x8f, 0xbf, 0x2f, 0x5f, 0x8f, 0xbf] },
    { id: 'with register 10 = 0xC0 in line 0xC0 of each frame: the line counter counts in lines 0..192 and is reloaded in the others', at: at + 8, bytes: [0xc0, 0xc0, 0xc0] },
    { id: 'INT taken whenever enabled while the line interrupt is raised, and not after the status is read', at: at + 11, bytes: [1, 2, 2] },
    { id: 'no INT while the line interrupt is disabled', at: at + 14, bytes: [0] },
  ];
}

const PROGRAM = `
        org 0
        di
        im 1
        ld sp, 0xdff0
        jp main
        org 0x38
        jp int_handler
        org 0x66
        jp nmi_handler
${ROUTINES}
${interruptRoutines(VDP)}
li_sync in a, (${VDP.counter})
        cp 0xc1
        jr nz, li_sync
        ret
main    ld ix, ${RECORD}
        ld hl, ${VDP.vars}
        ld b, 5
clear   ld (hl), 0
        inc hl
        djnz clear
        ld c, 0
bank    ld a, c
        ld (0xfffd), a
        ld a, (0x3000)
        call rec
        ld a, (0x0200)
        call rec
        ld a, c
        ld (0xfffe), a
        ld a, (0x6000)
        call rec
        ld a, c
        ld (0xffff), a
        ld a, (0xa000)
        call rec
        inc c
        ld a, c
        cp 8
        jr nz, bank
banked  xor a
        ld (0xfffd), a
        inc a
        ld (0xfffe), a
        inc a
        ld (0xffff), a
        ld a, 0x08
        ld (0xfffc), a
        ld a, 0x77
        ld (0x8123), a
        ld a, 0x0c
        ld (0xfffc), a
        ld a, 0x88
        ld (0x8123), a
        ld a, 0x08
        ld (0xfffc), a
        ld a, (0x8123)
        call rec
        ld a, 0x0c
        ld (0xfffc), a
        ld a, (0x8123)
        call rec
        xor a
        ld (0xfffc), a
        ld hl, 0x8000
        ld bc, 0x4000
        call sum
        ld hl, 0xdffc
        ld b, 4
regs    ld a, (hl)
        call rec
        inc hl
        djnz regs
        ld hl, 0xe200
        ld a, 0x40
        ld b, 16
ramw    ld (hl), a
        inc hl
        inc a
        djnz ramw
        ld hl, 0xc200
        ld b, 16
ramr    ld a, (hl)
        call rec
        inc hl
        djnz ramr
        ld a, 0x34
        out (0xbf), a
        ld a, 0x52
        out (0xbf), a
        ld a, 0x11
        out (0xbe), a
        ld a, 0x22
        out (0xbe), a
        ld a, 0x33
        out (0xbe), a
        ld a, 0x45
        out (0x81), a
        ld a, 0x63
        out (0x81), a
        ld a, 0x44
        out (0x80), a
        ld a, 0x55
        out (0x80), a
        ld a, 0x34
        out (0xbf), a
        ld a, 0x12
        out (0xbf), a
        in a, (0xbe)
        call rec
        in a, (0xbe)
        call rec
        in a, (0xbe)
        call rec
        ld a, 0x45
        out (0x81), a
        ld a, 0x23
        out (0x81), a
        in a, (0x80)
        call rec
        in a, (0x80)
        call rec
        ld a, 0x8a
        out (0x7f), a
        ld a, 0x15
        out (0x7f), a
        ld a, 0xa5
        out (0x40), a
        ld a, 0x2a
        out (0x40), a
        ld a, 0x5a
        out (0x06), a
        ld c, 0
own     in a, (c)
        call rec
        inc c
        ld a, c
        cp 6
        jr nz, own
        in a, (0xdc)
        call rec
        in a, (0xdd)
        call rec
        in a, (0xc0)
        call rec
        in a, (0xff)
        call rec
        in a, (0x10)
        call rec
        in a, (0x3f)
        call rec
${frameInterrupts(VDP)}${lineInterrupts()}${inputStages(VDP, STAGES, STAGE_PORTS)}
        ld a, ${DONE}
        ld (${RECORD - 1}), a
stop    jr stop
`;

function cartridge(): Uint8Array {
  const asm = assembleZ80(new Map([['wiring.asm', PROGRAM]]), 'wiring.asm');
  if (asm.symbols.get('banked')! > 0x400) throw new Error('the wiring program\'s choice of banks, and the routines that it calls, do not lie in the first 1 KiB that bank 0 always shows');
  if (asm.end > 0x2000) throw new Error(`the wiring program takes ${asm.end} bytes, more than bank 0 holds before its byte 0x2000`);
  const rom = new Uint8Array(0x20000);
  for (let k = asm.end; k < rom.length; k++) rom[k] = (7 * k + (k >> 8)) & 0xff;
  rom.set(asm.memory.subarray(0, asm.end));
  for (let b = 0; b < 8; b++) {
    rom[b * 0x4000 + 0x2000] = 0x10 + b;
    rom[b * 0x4000 + 0x3000] = 0x50 + b;
  }
  return rom;
}

// The record's bytes at these indices.
const recorded = (m: Executor, at: number[]): number[] => at.map((a) => Number(m.memValue(m.memSlot('board.ram'), (RECORD & 0x1fff) + a)));
// What the Master System's controller ports (A0 = 0, then A0 = 1) give for these inputs, the TH lines being inputs.
const controllers = (pad1: bigint, pad2: bigint): number[] => [Number(~((pad2 & 3n) << 6n | (pad1 & 0x3fn)) & 0xffn), 0xf0 | Number(~(pad2 >> 2n) & 0xfn)];
const bytes = (v: bigint, n: number): number[] => Array.from({ length: n }, (_, k) => Number((v >> BigInt(8 * k)) & 0xffn));
const design = async (env: CheckEnv, files: string[], root: string) => elaborate(await Promise.all(files.map(async (file) => ({ file, text: await env.text(file) }))), root);

// The parts that both machines give alike, the record's bytes from 73 on, and the rises of INT.
function board(rom: Uint8Array, nmi: string): { before: Expected[]; after: Expected[]; rises: { signal: string; parts: { id: string; stage: number; count: number; period: number }[] } } {
  const banks = Array.from({ length: 8 }, (_, b) => [0x50 + b, rom[0x200], 0x10 + b, 0x10 + b]).flat();
  const ram = Array.from({ length: 16 }, (_, k) => 0x40 + k);
  return {
    before: [
      { id: 'cartridge banks through the mapper at 0xFFFD-0xFFFF', at: 0, bytes: banks },
      { id: 'cartridge RAM through the mapper at 0xFFFC', at: 32, bytes: [0x77, 0x88, ...sum16(rom.subarray(2 * 0x4000, 3 * 0x4000))] },
      { id: 'cartridge RAM written in its two banks', bytes: [0x77, 0x88], read: (m: Executor) => [0x0123, 0x4123].map((a) => Number(m.memValue(m.memSlot('board.cart_ram'), a))) },
      { id: 'the mapper\'s registers written to RAM too', at: 36, bytes: [0, 0, 1, 2] },
      { id: '8 KiB of RAM at 0xC000-0xFFFF, mirrored every 8 KiB', at: 40, bytes: ram },
      { id: 'VDP written through ports 0x80-0xBF', bytes: [0x11, 0x22, 0x33, 0x44, 0x55], read: (m: Executor) => [0x1234, 0x1235, 0x1236, 0x2345, 0x2346].map((a) => Number(m.memValue(m.memSlot('board.vdp.core.vram'), a))) },
      { id: 'VDP read through ports 0x80-0xBF', at: 56, bytes: [0x11, 0x22, 0x33, 0x44, 0x55] },
      { id: 'sound generator written through ports 0x40-0x7F', bytes: [...bytes(0x15an, 2), ...bytes(0x2a5n, 2)], read: (m: Executor) => [...bytes(m.reg('board.vdp.psg.tone0'), 2), ...bytes(m.reg('board.vdp.psg.tone1'), 2)] },
    ],
    after: [...frameInterruptParts(73, nmi), ...lineParts(82)],
    rises: {
      signal: 'board.cpu.int', parts: [
        { id: `frame INTs ${FRAME} processor clocks apart`, stage: 1, count: 6, period: FRAME },
        { id: `line INTs with register 10 = 0x2F ${48 * LINE} processor clocks (48 lines) apart`, stage: 2, count: 4, period: 48 * LINE },
      ],
    },
  };
}

export const gameGearWiring: Check = {
  id: 'game-gear-z80-wiring',
  machine: 'game-gear',
  async run(env: CheckEnv): Promise<CheckResult> {
    const rom = cartridge();
    const joypad = 0xc0 | Number(~PAD & 0x3fn);
    const { before, after, rises } = board(rom, 'no NMI');
    const expected: Expected[] = [
      ...before,
      { id: 'stereo register written through port 0x06', bytes: [0x5a], read: (m) => [Number(m.reg('board.pan'))] },
      { id: 'ports 0x00-0x05', at: 61, bytes: [0x40, 0x7f, 0xff, 0x00, 0xff, 0x00] },
      { id: 'joypad read through ports 0xC0-0xFF', at: 67, bytes: [joypad, 0xff, joypad, 0xff] },
      { id: 'reads of ports 0x06-0x3F give 0xFF', at: 71, bytes: [0xff, 0xff] },
      ...after,
      { id: 'START read at port 0x00 bit 7, and the joypad at port 0xDC, as they change during the run', bytes: GG_PADS.flatMap((p) => [(p & PAUSE ? 0 : 0x80) | 0x40, 0xc0 | Number(~p & 0x3fn)]), read: (m) => recorded(m, STAGES.flatMap((_, k) => [inputsAt(k, 0x00), inputsAt(k, 0xdc)])) },
      { id: 'no NMI when START is let go or pressed', bytes: [0, 0, 0, 0], read: (m) => recorded(m, STAGES.map((_, k) => inputsAt(k, -1))) },
    ];
    const items = [
      await sameComponent(env, 'game-gear', 'master-system', 'z80'),
      ...runWiring(await design(env, FILES, 'game_gear'), { media: [['cartridge', rom]], inputs: [['pad', PAD]], changes: STAGES.map((stage, k): Change => ({ stage, inputs: [['pad', GG_PADS[k]]] })), ram: 'board.ram', record: RECORD & 0x1fff, stage: interruptVars(VDP.vars).stage & 0x1fff, frames: 120, frame: FRAME, rises }, expected),
    ];
    return { check: this.id, unit: 'part', items };
  },
};

export const masterSystemWiring: Check = {
  id: 'master-system-z80-wiring',
  machine: 'master-system',
  async run(env: CheckEnv): Promise<CheckResult> {
    const rom = cartridge();
    const [portA, portB] = controllers(PAD1, PAD2);
    const { before, after, rises } = board(rom, 'no NMI while PAUSE is not held');
    const expected: Expected[] = [
      ...before,
      { id: 'controller ports read through ports 0xC0-0xFF', at: 67, bytes: [portA, portB, portA, portB] },
      ...after,
      { id: 'controller ports read through ports 0xC0-0xFF as their inputs change during the run', bytes: PADS.flatMap(([a, b]) => controllers(a, b)), read: (m) => recorded(m, STAGES.flatMap((_, k) => [inputsAt(k, 0xdc), inputsAt(k, 0xdd)])) },
      { id: 'one NMI when PAUSE is pressed, and no more while it is held', bytes: [1], read: (m) => recorded(m, [inputsAt(0, -1)]) },
      { id: 'no NMI when PAUSE is let go', bytes: [0], read: (m) => recorded(m, [inputsAt(1, -1)]) },
      { id: 'one NMI when PAUSE is pressed again, and none when it is let go again', bytes: [1, 0], read: (m) => recorded(m, [inputsAt(2, -1), inputsAt(3, -1)]) },
    ];
    const items = runWiring(await design(env, BOARD, 'master_system'), { media: [['cartridge', rom]], inputs: [['pad1', PAD1], ['pad2', PAD2]], changes: STAGES.map((stage, k): Change => ({ stage, inputs: [['pad1', PADS[k][0]], ['pad2', PADS[k][1]]] })), ram: 'board.ram', record: RECORD & 0x1fff, stage: interruptVars(VDP.vars).stage & 0x1fff, frames: 120, frame: FRAME, rises }, expected);
    return { check: this.id, unit: 'part', items };
  },
};
