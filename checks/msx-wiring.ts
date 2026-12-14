// The MSX1's processor and its wiring (machines/msx, root msx), on the WebAssembly tier (src/wasm.ts).
//
// The processor: the description takes the component z80 from a source of the same SHA-256 as the description of the
// Master System does (shared-component.ts), the source on which checks/master-system-zexall.ts runs ZEXALL-SMS.
//
// The wiring: a wiring program (wiring.ts) in a cartridge of 32 KiB in slot 1, whose "AB" header C-BIOS 0.29a
// (BSD-2-Clause; the main and logo ROMs of its release archive, fetched from SourceForge and named by their SHA-256)
// finds and whose INIT routine C-BIOS calls, as the machine's setup starts a cartridge. Each byte of the cartridge
// after the program is (7k + k / 256) mod 256 at its index k. The program turns interrupts off and the VDP's too, and
// selects the RAM of slot 3 for pages 0, 2 and 3 through the PPI's port A and secondary slot 0 through 0xFFFF, as a
// program that runs from a cartridge does. The memory map and ports it is held to are those of the MSX Technical Data
// Book, as machines/msx/msx.ugm states them:
// - slots: each 16 KiB page shows the primary slot that 2 bits of the PPI's port A choose; slot 0 the firmware (its
//   main ROM at 0x0000-0x7FFF, its logo ROM at 0x8000-0xBFFF), slot 1 the cartridge (0x4000-0xBFFF), slot 2 nothing,
//   slot 3 expanded, its secondary slot 0 64 KiB of RAM; while page 3 shows slot 3, 0xFFFF is its secondary slot
//   register, which a read gives inverted; nothing reads 0xFF;
// - ports: 0x98 and 0x99 the VDP's data and control ports; 0xA0 the PSG's address, 0xA1 its data written, 0xA2 its data
//   read; the PSG's port A reads the joystick that its port B bit 6 chooses (0: port 1) in bits 0..5 (up, down, left,
//   right, trigger A, trigger B; 0 meaning held) and 1 in bits 6 and 7; 0xA8-0xAB the PPI's ports A, B, C and control,
//   port B reading the keyboard row that port C bits 3..0 name (0 meaning held); a read of any other port gives 0xFF;
// - interrupts: the VDP's interrupt output drives INT, and nothing drives NMI; the processor at 3 579 545 Hz and the
//   VDP at 3 times that, whose frame of 342 x 262 pixels at half its clock (MAME's tms9928a.h: TOTAL_HORZ,
//   TOTAL_VERT_NTSC) is 59 736 processor clocks. The program puts its interrupt routines' jumps at 0x0038 and 0x0066 of the RAM that page
//   0 shows and takes the frame interrupt in interrupt mode 1 (wiring.ts), in stage 1; the run notes the tick of each
//   rise of INT with its stage. Not judged: the byte that the processor reads when it acknowledges an interrupt.

import { elaborate } from '../src/elaborate.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult } from '../src/evidence.ts';
import type { Executor } from '../src/executor.ts';
import { unzip } from './formats.ts';
import { assembleZ80 } from './z80asm.ts';
import { sameComponent } from './shared-component.ts';
import { DONE, frameInterruptParts, frameInterrupts, interruptRoutines, interruptVars, ROUTINES, runWiring, sum16, type Expected, type Vdp } from './wiring.ts';

const CBIOS = 'https://downloads.sourceforge.net/project/cbios/cbios/0.29/cbios-0.29a.zip';
const CBIOS_MAIN = { name: 'cbios-0.29a/roms/cbios_main_msx1.rom', sha256: '921d35edf143f1fde8e53570f92f85e05854610d6a5ea76cce881f2f9040cd9c' };
const CBIOS_LOGO = { name: 'cbios-0.29a/roms/cbios_logo_msx1.rom', sha256: '8ad88a4653e26bdbd4c38329fe0a115846e9aa0866b0ac1fe1dd2c260c9932b3' };
export const FILES = ['machines/msx/msx.ugm', 'machines/tms9918/tms9918.ugm', 'machines/ay38910/ay38910.ugm', 'machines/i8255/i8255.ugm', 'machines/z80/z80.ugm'];
const RECORD = 0xc100;
const FRAME = 59736; // the processor's clocks in one frame of the VDP
const VDP: Vdp = { vars: 0xc040, control: 0x99, enable: 0xe0, disable: 0xc0, frame: FRAME };
const JOY1 = 0b010101n; // up, left, trigger A
const JOY2 = 0b101010n; // down, right, trigger B
const KEYS = (1n << 1n) | (1n << 64n) | (1n << 71n); // "1" (row 0), SPACE and the last key of row 8

// Primary slot register values: page 0, 2 and 3 slot 3, page 1 slot 1, and page 2 (or page 0) slot n.
const SLOTS = (page2: number, page0 = 3): number => 0xc0 | (page2 << 4) | 0x04 | page0;

const PROGRAM = `
        org 0x4000
        db 0x41, 0x42
        dw init, 0, 0, 0, 0, 0, 0
init    di
        xor a
        out (0x99), a
        ld a, 0x81
        out (0x99), a
        ld a, ${SLOTS(3)}
        out (0xa8), a
        xor a
        ld (0xffff), a
        ld sp, 0xf0f0
        ld ix, ${RECORD}
        ld hl, ${VDP.vars}
        ld b, 5
clear   ld (hl), 0
        inc hl
        djnz clear
        in a, (0xa8)
        call rec
        ld a, 0x5a
        ld (0x0100), a
        ld a, 0xa5
        ld (0x8100), a
        ld a, (0x0100)
        call rec
        ld a, (0x8100)
        call rec
        ld a, 0x15
        ld (0xffff), a
        ld a, (0xffff)
        call rec
        ld a, (0x0100)
        call rec
        ld a, (0x8100)
        call rec
        xor a
        ld (0xffff), a
        ld a, (0xffff)
        call rec
        ld a, (0x0100)
        call rec
        ld a, ${SLOTS(0)}
        out (0xa8), a
        ld hl, 0x8000
        ld bc, 0x4000
        call sum
        ld a, ${SLOTS(1)}
        out (0xa8), a
        ld hl, 0x8000
        ld bc, 0x4000
        call sum
        ld a, ${SLOTS(2)}
        out (0xa8), a
        ld hl, 0x8000
        ld bc, 0x4000
        call sum
        ld a, ${SLOTS(3, 0)}
        out (0xa8), a
        ld hl, 0x0000
        ld bc, 0x4000
        call sum
        ld a, ${SLOTS(3, 2)}
        out (0xa8), a
        ld a, (0x0100)
        call rec
        ld a, ${SLOTS(3)}
        out (0xa8), a
        ld a, 0x34
        out (0x99), a
        ld a, 0x52
        out (0x99), a
        ld a, 0x11
        out (0x98), a
        ld a, 0x22
        out (0x98), a
        ld a, 0x33
        out (0x98), a
        ld a, 0x34
        out (0x99), a
        ld a, 0x12
        out (0x99), a
        in a, (0x98)
        call rec
        in a, (0x98)
        call rec
        in a, (0x98)
        call rec
        ld a, 5
        out (0xa0), a
        ld a, 0x0a
        out (0xa1), a
        xor a
        out (0xa0), a
        ld a, 0x5c
        out (0xa1), a
        ld a, 5
        out (0xa0), a
        in a, (0xa2)
        call rec
        xor a
        out (0xa0), a
        in a, (0xa2)
        call rec
        ld a, 7
        out (0xa0), a
        ld a, 0xbf
        out (0xa1), a
        ld a, 15
        out (0xa0), a
        xor a
        out (0xa1), a
        ld a, 14
        out (0xa0), a
        in a, (0xa2)
        call rec
        ld a, 15
        out (0xa0), a
        ld a, 0x40
        out (0xa1), a
        ld a, 14
        out (0xa0), a
        in a, (0xa2)
        call rec
        ld a, 8
        out (0xaa), a
        in a, (0xa9)
        call rec
        in a, (0xaa)
        call rec
        xor a
        out (0xaa), a
        in a, (0xa9)
        call rec
        in a, (0x00)
        call rec
        in a, (0x9a)
        call rec
        im 1
        ld a, 0xc3
        ld (0x0038), a
        ld (0x0066), a
        ld hl, int_handler
        ld (0x0039), hl
        ld hl, nmi_handler
        ld (0x0067), hl
${frameInterrupts(VDP)}
        ld a, ${DONE}
        ld (${RECORD - 1}), a
stop    jr stop
${ROUTINES}
${interruptRoutines(VDP)}`;

async function media(env: CheckEnv): Promise<{ cartridge: Uint8Array; main: Uint8Array; logo: Uint8Array }> {
  const archive = await unzip(await env.fetch(CBIOS));
  const rom = (f: { name: string; sha256: string }): Uint8Array => {
    const b = archive.get(f.name);
    if (!b || sha256(b) !== f.sha256) throw new Error(`C-BIOS 0.29a: ${f.name} is missing from the archive, or is not the file this check names`);
    return b;
  };
  const asm = assembleZ80(new Map([['wiring.asm', PROGRAM]]), 'wiring.asm');
  const cartridge = new Uint8Array(0x8000);
  for (let k = 0; k < cartridge.length; k++) cartridge[k] = (7 * k + (k >> 8)) & 0xff;
  cartridge.set(asm.memory.subarray(0x4000, asm.end));
  return { cartridge, main: rom(CBIOS_MAIN), logo: rom(CBIOS_LOGO) };
}

export const msxWiring: Check = {
  id: 'msx-z80-wiring',
  machine: 'msx',
  async run(env: CheckEnv): Promise<CheckResult> {
    const { cartridge, main, logo } = await media(env);
    const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'msx');
    const joystick = (j: bigint) => 0xc0 | Number(~j & 0x3fn);
    const row = (r: number) => Number(~(KEYS >> BigInt(8 * r)) & 0xffn);
    const record = (...at: number[]) => (m: Executor) => at.map((k) => Number(m.memValue(m.memSlot('ram'), RECORD + k)));
    const expected: Expected[] = [
      { id: 'primary slots chosen through the PPI\'s port A at 0xA8', at: 0, bytes: [SLOTS(3)] },
      { id: 'RAM in slot 3-0 at pages 0 and 2', at: 1, bytes: [0x5a, 0xa5] },
      { id: 'RAM written at its own addresses', bytes: [0x5a, 0xa5], read: (m) => [0x0100, 0x8100].map((a) => Number(m.memValue(m.memSlot('ram'), a))) },
      { id: 'secondary slots chosen at 0xFFFF, read inverted', at: 3, bytes: [0xea, 0xff, 0xff, 0xff, 0x5a] },
      { id: 'slot 0: the firmware\'s logo ROM at 0x8000-0xBFFF and its main ROM at 0x0000-0x3FFF', bytes: [...sum16(logo), ...sum16(main.subarray(0, 0x4000))], read: record(8, 9, 14, 15) },
      { id: 'slot 1: the cartridge at 0x8000-0xBFFF', at: 10, bytes: sum16(cartridge.subarray(0x4000, 0x8000)) },
      { id: 'slot 2: nothing, which reads 0xFF', bytes: [...sum16(new Uint8Array(0x4000).fill(0xff)), 0xff], read: record(12, 13, 16) },
      { id: 'VDP through ports 0x98 and 0x99', at: 17, bytes: [0x11, 0x22, 0x33] },
      { id: 'VDP written at its own addresses', bytes: [0x11, 0x22, 0x33], read: (m) => [0x1234, 0x1235, 0x1236].map((a) => Number(m.memValue(m.memSlot('vdp.vram'), a))) },
      { id: 'PSG registers written through 0xA0 and 0xA1, read through 0xA2', at: 20, bytes: [0x0a, 0x5c] },
      { id: 'joysticks read through the PSG\'s port A, chosen by its port B bit 6', at: 22, bytes: [joystick(JOY1), joystick(JOY2)] },
      { id: 'keyboard rows read through the PPI\'s port B, chosen by its port C', at: 24, bytes: [row(8), 0x08, row(0)] },
      { id: 'reads of other ports give 0xFF', at: 27, bytes: [0xff, 0xff] },
      ...frameInterruptParts(29, 'no NMI: nothing drives it'),
    ];
    const items = [
      await sameComponent(env, 'msx', 'master-system', 'z80'),
      ...runWiring(design, {
        media: [['firmware', main], ['logo', logo], ['cartridge', cartridge]],
        inputs: [['joy1', JOY1], ['joy2', JOY2], ['keys', KEYS]],
        ram: 'ram', record: RECORD, frames: 600, frame: FRAME,
        rises: { signal: 'cpu.int', stage: interruptVars(VDP.vars).stage, parts: [{ id: `INTs ${FRAME} processor clocks apart`, stage: 1, count: 6, period: FRAME }] },
      }, expected),
    ];
    return { check: this.id, unit: 'part', items };
  },
};
