// The Game Gear's processor and its wiring (machines/game-gear, root game_gear), on the WebAssembly tier
// (src/wasm.ts).
//
// The processor: the description takes the component z80 from a source of the same SHA-256 as the description of the
// Master System does (shared-component.ts), the source on which checks/master-system-zexall.ts runs ZEXALL-SMS.
//
// The wiring: a wiring program (wiring.ts) in the first 1 KiB of a cartridge of 128 KiB, eight banks of 16 KiB in
// which bank b holds 0x10 + b at its byte 0x2000 and 0x50 + b at its byte 0x3000, and every other byte after the
// program is (7k + k / 256) mod 256 at its index k. The memory map and ports it is held to are those of SMS Power's
// development pages and MAME's sms.cpp and sms_m.cpp (BSD-3-Clause, revision mame0270), which
// machines/master-system/master-system.ugm states for sega_8bit_board with GAME_GEAR = 1:
// - 0x0000-0xBFFF the cartridge through Sega's mapper: 0xFFFD, 0xFFFE and 0xFFFF choose the banks of 0x0000-0x3FFF
//   (whose first 1 KiB is always bank 0's), 0x4000-0x7FFF and 0x8000-0xBFFF, and 0xFFFC bit 3 puts the cartridge RAM
//   at 0x8000-0xBFFF, bit 2 choosing its 16 KiB bank; 0xC000-0xFFFF 8 KiB of RAM, mirrored every 8 KiB, which the
//   writes to the mapper's registers write too;
// - ports: 0x00 START in bit 7 (0: held) and the overseas model in bit 6, 0x01 0x7F, 0x02 and 0x04 0xFF, 0x03 and 0x05
//   0x00, 0x06 the sound generator's stereo register (written); 0x40-0x7F the sound generator (written); 0x80-0xBF the
//   VDP (A0 = 0 its data port, A0 = 1 its control port); 0xC0-0xFF the joypad (A0 = 0: 1, 1, then 2, 1, right, left,
//   down, up from bit 5 down, 0 meaning held; A0 = 1: 0xFF); a read of any other port gives 0xFF.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult } from '../src/evidence.ts';
import { assembleZ80 } from './z80asm.ts';
import { sameComponent } from './shared-component.ts';
import { DONE, ROUTINES, runWiring, sum16, type Expected } from './wiring.ts';

export const FILES = ['machines/game-gear/game-gear.ugm', 'machines/master-system/master-system.ugm', 'machines/sega315-5124/sega315-5124.ugm', 'machines/tms9918/tms9918.ugm', 'machines/sn76489/sn76489.ugm', 'machines/z80/z80.ugm'];
const RECORD = 0xc100;
const PAD = 0b1010011n; // up, down, button 1, START

const PROGRAM = `
        org 0
        di
        ld sp, 0xdff0
        ld ix, ${RECORD}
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
        xor a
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
        ld a, ${DONE}
        ld (${RECORD - 1}), a
stop    jr stop
${ROUTINES}`;

function cartridge(): Uint8Array {
  const asm = assembleZ80(new Map([['wiring.asm', PROGRAM]]), 'wiring.asm');
  if (asm.end > 0x400) throw new Error(`the wiring program takes ${asm.end} bytes, more than the first 1 KiB that bank 0 always shows`);
  const rom = new Uint8Array(0x20000);
  for (let k = asm.end; k < rom.length; k++) rom[k] = (7 * k + (k >> 8)) & 0xff;
  rom.set(asm.memory.subarray(0, asm.end));
  for (let b = 0; b < 8; b++) {
    rom[b * 0x4000 + 0x2000] = 0x10 + b;
    rom[b * 0x4000 + 0x3000] = 0x50 + b;
  }
  return rom;
}

const bytes = (v: bigint, n: number): number[] => Array.from({ length: n }, (_, k) => Number((v >> BigInt(8 * k)) & 0xffn));

export const gameGearWiring: Check = {
  id: 'game-gear-z80-wiring',
  machine: 'game-gear',
  async run(env: CheckEnv): Promise<CheckResult> {
    const rom = cartridge();
    const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'game_gear');
    const banks = Array.from({ length: 8 }, (_, b) => [0x50 + b, rom[0x200], 0x10 + b, 0x10 + b]).flat();
    const ram = Array.from({ length: 16 }, (_, k) => 0x40 + k);
    const joypad = 0xc0 | Number(~PAD & 0x3fn);
    const expected: Expected[] = [
      { id: 'cartridge banks through the mapper at 0xFFFD-0xFFFF', at: 0, bytes: banks },
      { id: 'cartridge RAM through the mapper at 0xFFFC', at: 32, bytes: [0x77, 0x88, ...sum16(rom.subarray(2 * 0x4000, 3 * 0x4000))] },
      { id: 'cartridge RAM written in its two banks', bytes: [0x77, 0x88], read: (m) => [0x0123, 0x4123].map((a) => Number(m.memValue(m.memSlot('board.cart_ram'), a))) },
      { id: 'the mapper\'s registers written to RAM too', at: 36, bytes: [0, 0, 1, 2] },
      { id: '8 KiB of RAM at 0xC000-0xFFFF, mirrored every 8 KiB', at: 40, bytes: ram },
      { id: 'VDP written through ports 0x80-0xBF', bytes: [0x11, 0x22, 0x33, 0x44, 0x55], read: (m) => [0x1234, 0x1235, 0x1236, 0x2345, 0x2346].map((a) => Number(m.memValue(m.memSlot('board.vdp.core.vram'), a))) },
      { id: 'VDP read through ports 0x80-0xBF', at: 56, bytes: [0x11, 0x22, 0x33, 0x44, 0x55] },
      { id: 'sound generator written through ports 0x40-0x7F', bytes: [...bytes(0x15an, 2), ...bytes(0x2a5n, 2)], read: (m) => [...bytes(m.reg('board.vdp.psg.tone0'), 2), ...bytes(m.reg('board.vdp.psg.tone1'), 2)] },
      { id: 'stereo register written through port 0x06', bytes: [0x5a], read: (m) => [Number(m.reg('board.pan'))] },
      { id: 'ports 0x00-0x05', at: 61, bytes: [0x40, 0x7f, 0xff, 0x00, 0xff, 0x00] },
      { id: 'joypad read through ports 0xC0-0xFF', at: 67, bytes: [joypad, 0xff, joypad, 0xff] },
      { id: 'reads of ports 0x06-0x3F give 0xFF', at: 71, bytes: [0xff, 0xff] },
    ];
    const items = [
      await sameComponent(env, 'game-gear', 'master-system', 'z80'),
      ...runWiring(design, { media: [['cartridge', rom]], inputs: [['pad', PAD]], ram: 'board.ram', record: RECORD & 0x1fff, frames: 60, frame: 59736 }, expected),
    ];
    return { check: this.id, unit: 'part', items };
  },
};
