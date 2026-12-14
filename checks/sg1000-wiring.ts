// The SG-1000's processor and its wiring (machines/sg1000, root sg1000), on the WebAssembly tier (src/wasm.ts).
//
// The processor: the description takes the component z80 from a source of the same SHA-256 as the description of the
// Master System does (shared-component.ts), the source on which checks/master-system-zexall.ts runs ZEXALL-SMS.
//
// The wiring: a wiring program (wiring.ts) in a cartridge of 48 KiB, which the processor starts at 0x0000, each of
// whose bytes after the program is (7k + k / 256) mod 256 at its index k. The memory map and ports it is held to are
// those of MAME's sg1000.cpp (BSD-3-Clause, revision mame0270), which machines/sg1000/sg1000.ugm states:
// - 0x0000-0xBFFF the cartridge, without a mapper; 0xC000-0xFFFF 1 KiB of RAM, mirrored every 1 KiB;
// - ports decoded by A7, A6 and A0: 01 the sound generator (written); 10 the VDP (A0 = 0 its data port, A0 = 1 its
//   control port); 11 the joypads (read): A0 = 0 port 1's up, down, left, right, 1, 2 and port 2's up and down, A0 = 1
//   port 2's left, right, 1, 2 in bits 3..0 and 1 in bits 7..4, 0 meaning held; a read of 00 or 01 gives 0xFF;
// - interrupts: the VDP's interrupt output drives INT, a level (int_callback set to INPUT_LINE_IRQ0), and only PAUSE
//   drives NMI; the processor at 10 738 635 / 3 Hz and the VDP at 10 738 635 Hz, whose frame of 342 x 262 pixels at
//   half its clock (MAME's tms9928a.h: TOTAL_HORZ, TOTAL_VERT_NTSC) is 59 736 processor clocks. The program takes the
//   frame interrupt in interrupt mode 1; the run notes the tick of each rise of INT. Not judged: the NMI that PAUSE
//   gives (MAME's trigger_nmi asserts NMI when PAUSE is let go), and the byte that the processor reads when it
//   acknowledges an interrupt.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult } from '../src/evidence.ts';
import { assembleZ80 } from './z80asm.ts';
import { sameComponent } from './shared-component.ts';
import { DONE, ROUTINES, runWiring, sum16, type Expected } from './wiring.ts';

export const FILES = ['machines/sg1000/sg1000.ugm', 'machines/tms9918/tms9918.ugm', 'machines/sn76489/sn76489.ugm', 'machines/z80/z80.ugm'];
const RECORD = 0xc100;
const INTS = 0xc040; // the INTs taken
const NMIS = 0xc041; // the NMIs taken
const ACK = 0xc042; // 1: the INT handler reads the VDP's status, so lowering its interrupt output, and enables INT again
const STATUS = 0xc043; // the status that the INT handler read last
const FRAME = 59736; // the processor's clocks in one frame of the VDP
const DELAY = 6893; // the iterations of `delay` (26 clocks each) that make at least 3 frames
const PAD1 = 0b100110n; // down, left, button 2
const PAD2 = 0b011001n; // up, right, button 1

const PROGRAM = `
        org 0
        di
        im 1
        ld sp, 0xc3f0
        jp main
        org 0x38
        push af
        push hl
        ld hl, ${INTS}
        inc (hl)
        ld a, (${ACK})
        or a
        jr z, int_held
        in a, (0xbf)
        ld (${STATUS}), a
        pop hl
        pop af
        ei
        reti
int_held pop hl
        pop af
        reti
        org 0x66
        push hl
        ld hl, ${NMIS}
        inc (hl)
        pop hl
        retn
main    ld ix, ${RECORD}
        xor a
        ld (${INTS}), a
        ld (${NMIS}), a
        ld (${ACK}), a
        ld (${STATUS}), a
        ld hl, 0x0000
        ld bc, 0x4000
        call sum
        ld hl, 0x4000
        ld bc, 0x4000
        call sum
        ld hl, 0x8000
        ld bc, 0x4000
        call sum
        ld hl, 0xc200
        ld de, 0x401
        ld a, 0x40
        ld b, 16
ramw    ld (hl), a
        add hl, de
        inc a
        djnz ramw
        ld hl, 0xc200
        ld b, 16
ram0    ld a, (hl)
        call rec
        inc hl
        djnz ram0
        ld hl, 0xfe00
        ld b, 16
ram15   ld a, (hl)
        call rec
        inc hl
        djnz ram15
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
        in a, (0xdc)
        call rec
        in a, (0xdd)
        call rec
        in a, (0xc0)
        call rec
        in a, (0xff)
        call rec
        in a, (0x00)
        call rec
        in a, (0x7f)
        call rec
        ld a, 1
        ld (${ACK}), a
        in a, (0xbf)
        ei
        ld a, 0xe0
        out (0xbf), a
        ld a, 0x81
        out (0xbf), a
wait    halt
        ld a, (${INTS})
        cp 6
        jr c, wait
        call rec
        ld a, (${STATUS})
        and 0x80
        call rec
        di
        xor a
        ld (${ACK}), a
        ld (${INTS}), a
        ei
        call delay
        di
        ld a, (${INTS})
        call rec
        ei
        nop
        di
        ld a, (${INTS})
        call rec
        in a, (0xbf)
        and 0x80
        call rec
        ei
        nop
        di
        ld a, (${INTS})
        call rec
        ld a, 0xc0
        out (0xbf), a
        ld a, 0x81
        out (0xbf), a
        in a, (0xbf)
        xor a
        ld (${INTS}), a
        ei
        call delay
        di
        ld a, (${INTS})
        call rec
        in a, (0xbf)
        and 0x80
        call rec
        ld a, (${NMIS})
        call rec
        ld a, ${DONE}
        ld (${RECORD - 1}), a
stop    jr stop
delay   ld bc, ${DELAY}
delay_next dec bc
        ld a, b
        or c
        jr nz, delay_next
        ret
${ROUTINES}`;

function cartridge(): Uint8Array {
  const asm = assembleZ80(new Map([['wiring.asm', PROGRAM]]), 'wiring.asm');
  const rom = new Uint8Array(0xc000);
  for (let k = asm.end; k < rom.length; k++) rom[k] = (7 * k + (k >> 8)) & 0xff;
  rom.set(asm.memory.subarray(0, asm.end));
  return rom;
}

const bytes = (v: bigint, n: number): number[] => Array.from({ length: n }, (_, k) => Number((v >> BigInt(8 * k)) & 0xffn));

export const sg1000Wiring: Check = {
  id: 'sg1000-z80-wiring',
  machine: 'sg1000',
  async run(env: CheckEnv): Promise<CheckResult> {
    const rom = cartridge();
    const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'sg1000');
    const ram = Array.from({ length: 16 }, (_, k) => 0x40 + k);
    const port0 = Number(~((PAD2 & 3n) << 6n | PAD1) & 0xffn);
    const port1 = 0xf0 | Number(~(PAD2 >> 2n) & 0xfn);
    const expected: Expected[] = [
      { id: 'cartridge at 0x0000-0xBFFF', at: 0, bytes: [0, 1, 2].flatMap((k) => sum16(rom.subarray(k * 0x4000, (k + 1) * 0x4000))) },
      { id: '1 KiB of RAM at 0xC000-0xFFFF, mirrored every 1 KiB', at: 6, bytes: [...ram, ...ram] },
      { id: 'VDP written through ports 0x80-0xBF', bytes: [0x11, 0x22, 0x33, 0x44, 0x55], read: (m) => [0x1234, 0x1235, 0x1236, 0x2345, 0x2346].map((a) => Number(m.memValue(m.memSlot('vdp.vram'), a))) },
      { id: 'VDP read through ports 0x80-0xBF', at: 38, bytes: [0x11, 0x22, 0x33, 0x44, 0x55] },
      { id: 'sound generator written through ports 0x40-0x7F', bytes: [...bytes(0x15an, 2), ...bytes(0x2a5n, 2)], read: (m) => [...bytes(m.reg('psg.tone0'), 2), ...bytes(m.reg('psg.tone1'), 2)] },
      { id: 'joypads read through ports 0xC0-0xFF', at: 43, bytes: [port0, port1, port0, port1] },
      { id: 'reads of ports 0x00-0x7F give 0xFF', at: 47, bytes: [0xff, 0xff] },
      { id: 'the VDP\'s frame interrupt taken through INT in interrupt mode 1, which reads its status', at: 49, bytes: [6, 0x80] },
      { id: 'INT taken whenever enabled while the VDP\'s interrupt output is 1, and not after its status is read', at: 51, bytes: [1, 2, 0x80, 2] },
      { id: 'no INT while the VDP\'s interrupt is disabled', at: 55, bytes: [0, 0x80] },
      { id: 'no NMI while PAUSE is not held', at: 57, bytes: [0] },
    ];
    const items = [
      await sameComponent(env, 'sg1000', 'master-system', 'z80'),
      ...runWiring(design, { media: [['cartridge', rom]], inputs: [['pad1', PAD1], ['pad2', PAD2]], ram: 'ram', record: RECORD & 0x3ff, frames: 120, frame: FRAME,
        rises: { signal: 'cpu.int', count: 6, period: FRAME, id: `INTs ${FRAME} processor clocks apart` } }, expected),
    ];
    return { check: this.id, unit: 'part', items };
  },
};
