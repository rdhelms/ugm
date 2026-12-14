// The ColecoVision's processor, its wiring and its interrupts (machines/colecovision, root colecovision), on the
// WebAssembly tier (src/wasm.ts).
//
// The processor: the description takes the component z80 from a source of the same SHA-256 as the description of the
// Master System does (shared-component.ts), the source on which checks/master-system-zexall.ts runs ZEXALL-SMS.
//
// The wiring: a wiring program (wiring.ts) of this project's own, in the place of the console's BIOS (the person's
// own file, which no check here needs), run from power-on at 0x0000. Each byte of the BIOS's 8 KiB after the program
// is (7k + k / 256) mod 256 at its index k, and each byte k of the cartridge's 32 KiB is (5k + k / 256 + 3) mod 256.
// The memory map, ports, controllers and interrupts it is held to are those of MAME's coleco.cpp, coleco.h and
// coleco_m.cpp (BSD-3-Clause, revision mame0270):
// - 0x0000-0x1FFF the BIOS; 0x6000-0x63FF 1 KiB of RAM, mirrored through 0x7FFF; 0x8000-0xFFFF the cartridge; a write
//   to the BIOS or the cartridge changes neither;
// - ports decoded by A7, A6 and A5 (coleco_io_map): 100 written, the controllers' keypad mode (paddle_off_w);
//   101 the VDP (A0 = 0 its data port, A0 = 1 its control port); 110 written, the controllers' joystick mode
//   (paddle_on_w); 111 written, the sound generator; 111 read, controller 1 when A1 = 0 and controller 2 when A1 = 1;
// - a controller (coleco_paddle_read, with the hand controllers of coleco_m.cpp's STD_JOY and STD_KEYPAD ports), 0
//   meaning held: in joystick mode up, right, down, left in bits 0..3 and fire 1 in bit 6; in keypad mode the AND of the
//   codes of the keys held (0x0F when none) in bits 3..0 and fire 2 in bit 6; in both, 1 in bits 4 and 5 and 0 in bit 7;
// - interrupts (coleco_vdp_interrupt): a rise of the VDP's interrupt output is an NMI, and nothing drives INT;
// - the clocks: the processor at 7 159 090 / 2 Hz and the VDP at 10 738 635 Hz (machine_config coleco), whose frame
//   of 342 x 262 pixels at half its clock (MAME's tms9928a.h: TOTAL_HORZ, TOTAL_VERT_NTSC) is 59 736 processor clocks.
// Not judged here: what reads of 0x2000-0x5FFF and of ports 0x00-0x9F and 0xC0-0xDF give (MAME's unmapped reads,
// which say nothing of the console), the controllers' mode at power-on, and the expansion port.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult } from '../src/evidence.ts';
import { assembleZ80 } from './z80asm.ts';
import { sameComponent } from './shared-component.ts';
import { DONE, ROUTINES, runWiring, sum16, type Expected } from './wiring.ts';

export const FILES = ['machines/colecovision/colecovision.ugm', 'machines/tms9918/tms9918.ugm', 'machines/sn76489/sn76489.ugm', 'machines/z80/z80.ugm'];
const RECORD = 0x6100;
const NMIS = 0x6040; // the NMIs taken
const INTS = 0x6041; // the INTs taken
const ACK = 0x6042; // 1: the NMI handler reads the VDP's status, and so lowers its interrupt output
const STATUS = 0x6043; // the status that the NMI handler read last
const FRAME = 59736; // the processor's clocks in one frame of the VDP
const DELAY = 6893; // the iterations of `delay` (26 clocks each) that make at least 3 frames

// The hand controllers' inputs, as the description's pad1 and pad2 hold them: bits 0..3 up, down, left, right; 4, 5
// fire 1 and fire 2; 6..17 the keys 0..9, * and #.
// Each pair of the directions has one held and the other not in one of them, and so has each pair of the buttons.
const PAD1 = (1n << 0n) | (1n << 3n) | (1n << 4n) | (1n << 11n); // up, right, fire 1, key 5
const PAD2 = (1n << 0n) | (1n << 1n) | (1n << 5n) | (1n << 9n) | (1n << 14n); // up, down, fire 2, keys 3 and 8

const PROGRAM = `
        org 0
        di
        im 1
        ld sp, 0x6400
        jp main
        org 0x38
        push hl
        ld hl, ${INTS}
        inc (hl)
        pop hl
        ei
        reti
        org 0x66
        push af
        push hl
        ld hl, ${NMIS}
        inc (hl)
        ld a, (${ACK})
        or a
        jr z, nmi_out
        in a, (0xbf)
        ld (${STATUS}), a
nmi_out pop hl
        pop af
        retn
main    ld ix, ${RECORD}
        xor a
        ld (${NMIS}), a
        ld (${INTS}), a
        ld (${ACK}), a
        ld (${STATUS}), a
        ld hl, 0x0000
        ld bc, 0x2000
        call sum
        ld hl, 0x8000
        ld bc, 0x4000
        call sum
        ld hl, 0xc000
        ld bc, 0x4000
        call sum
        ld a, 0x5a
        ld (0x0100), a
        ld (0x8100), a
        ld (0xffff), a
        ld a, (0x0100)
        call rec
        ld a, (0x8100)
        call rec
        ld a, (0xffff)
        call rec
        ld hl, 0x6200
        ld de, 0x401
        ld a, 0x40
        ld b, 8
ramw    ld (hl), a
        add hl, de
        inc a
        djnz ramw
        ld hl, 0x6200
        ld b, 8
ram0    ld a, (hl)
        call rec
        inc hl
        djnz ram0
        ld hl, 0x7e00
        ld b, 8
ram7    ld a, (hl)
        call rec
        inc hl
        djnz ram7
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
        out (0xa1), a
        ld a, 0x63
        out (0xa1), a
        ld a, 0x44
        out (0xa0), a
        ld a, 0x55
        out (0xa0), a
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
        out (0xa1), a
        ld a, 0x23
        out (0xa1), a
        in a, (0xa0)
        call rec
        in a, (0xa0)
        call rec
        ld a, 0x8a
        out (0xff), a
        ld a, 0x15
        out (0xff), a
        ld a, 0xa5
        out (0xe0), a
        ld a, 0x2a
        out (0xe0), a
        out (0xc0), a
        in a, (0xfc)
        call rec
        in a, (0xff)
        call rec
        out (0x9f), a
        in a, (0xe0)
        call rec
        in a, (0xe2)
        call rec
        out (0xdf), a
        in a, (0xe1)
        call rec
        in a, (0xe3)
        call rec
        out (0x80), a
        in a, (0xfd)
        call rec
        in a, (0xfe)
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
        ld a, (${NMIS})
        cp 6
        jr c, wait
        call rec
        ld a, (${STATUS})
        and 0x80
        call rec
        xor a
        ld (${ACK}), a
        ld (${NMIS}), a
        call delay
        ld a, (${NMIS})
        call rec
        in a, (0xbf)
        and 0x80
        call rec
        call delay
        ld a, (${NMIS})
        call rec
        in a, (0xbf)
        ld a, 0xc0
        out (0xbf), a
        ld a, 0x81
        out (0xbf), a
        xor a
        ld (${NMIS}), a
        call delay
        ld a, (${NMIS})
        call rec
        in a, (0xbf)
        and 0x80
        call rec
        ld a, (${INTS})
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

function media(): { bios: Uint8Array; rom: Uint8Array } {
  const asm = assembleZ80(new Map([['wiring.asm', PROGRAM]]), 'wiring.asm');
  if (asm.end > 0x2000) throw new Error(`the wiring program takes ${asm.end} bytes; the BIOS holds 8192`);
  const bios = new Uint8Array(0x2000);
  for (let k = asm.end; k < bios.length; k++) bios[k] = (7 * k + (k >> 8)) & 0xff;
  bios.set(asm.memory.subarray(0, asm.end));
  const rom = Uint8Array.from({ length: 0x8000 }, (_, k) => (5 * k + (k >> 8) + 3) & 0xff);
  return { bios, rom };
}

// A controller's byte, as coleco_paddle_read gives it for the hand controller whose inputs `p` holds.
const KEY_CODES = [0x0a, 0x0d, 0x07, 0x0c, 0x02, 0x03, 0x0e, 0x05, 0x01, 0x0b, 0x09, 0x06]; // 0..9, *, #
function controller(p: bigint, keypad: boolean): number {
  const held = (bit: number): boolean => ((p >> BigInt(bit)) & 1n) === 1n;
  if (keypad) {
    let code = 0x0f;
    KEY_CODES.forEach((c, k) => { if (held(6 + k)) code &= c; });
    return (held(5) ? 0 : 0x40) | 0x30 | code;
  }
  const directions = [[0, 0x01], [3, 0x02], [1, 0x04], [2, 0x08], [4, 0x40]] as const; // up, right, down, left, fire 1
  return directions.reduce((b, [bit, mask]) => (held(bit) ? b & ~mask : b), 0x7f);
}

const bytes = (v: bigint, n: number): number[] => Array.from({ length: n }, (_, k) => Number((v >> BigInt(8 * k)) & 0xffn));

export const colecovisionWiring: Check = {
  id: 'colecovision-z80-wiring',
  machine: 'colecovision',
  async run(env: CheckEnv): Promise<CheckResult> {
    const { bios, rom } = media();
    const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'colecovision');
    const keypad = (p: bigint) => controller(p, true);
    const joystick = (p: bigint) => controller(p, false);
    const ramBytes = Array.from({ length: 8 }, (_, k) => 0x40 + k);
    const expected: Expected[] = [
      { id: 'BIOS at 0x0000-0x1FFF, cartridge at 0x8000-0xFFFF', at: 0, bytes: [...sum16(bios), ...sum16(rom.subarray(0, 0x4000)), ...sum16(rom.subarray(0x4000))] },
      { id: 'writes to the BIOS and the cartridge change neither', at: 6, bytes: [bios[0x100], rom[0x100], rom[0x7fff]] },
      { id: '1 KiB of RAM at 0x6000-0x63FF, mirrored through 0x7FFF', at: 9, bytes: [...ramBytes, ...ramBytes] },
      { id: 'VDP written through ports 0xA0-0xBF', bytes: [0x11, 0x22, 0x33, 0x44, 0x55], read: (x) => [0x1234, 0x1235, 0x1236, 0x2345, 0x2346].map((a) => Number(x.memValue(x.memSlot('vdp.vram'), a))) },
      { id: 'VDP read through ports 0xA0-0xBF', at: 25, bytes: [0x11, 0x22, 0x33, 0x44, 0x55] },
      { id: 'sound generator written through ports 0xE0-0xFF', bytes: [...bytes(0x15an, 2), ...bytes(0x2a5n, 2)], read: (x) => [...bytes(x.reg('psg.tone0'), 2), ...bytes(x.reg('psg.tone1'), 2)] },
      { id: 'controllers read through ports 0xE0-0xFF in the mode that ports 0x80-0x9F and 0xC0-0xDF choose', at: 30, bytes: [joystick(PAD1), joystick(PAD2), keypad(PAD1), keypad(PAD2), joystick(PAD1), joystick(PAD2), keypad(PAD1), keypad(PAD2)] },
      { id: 'the VDP\'s frame interrupt taken as an NMI, which reads its status', at: 38, bytes: [6, 0x80] },
      { id: 'an NMI only at a rise of the VDP\'s interrupt output', at: 40, bytes: [1, 0x80, 2] },
      { id: 'no NMI while the VDP\'s interrupt is disabled', at: 43, bytes: [0, 0x80] },
      { id: 'nothing drives INT', at: 45, bytes: [0] },
    ];
    // The rises of NMI noted are those of the 6 NMIs that the program waits for first, with the VDP's interrupt enabled
    // and its status read in each NMI.
    const items = [
      await sameComponent(env, 'colecovision', 'master-system', 'z80'),
      ...runWiring(design, {
        media: [['bios', bios], ['cartridge', rom]], inputs: [['pad1', PAD1], ['pad2', PAD2]], ram: 'ram', record: RECORD & 0x3ff, frames: 120, frame: FRAME,
        rises: { signal: 'cpu.nmi', parts: [{ id: `NMIs ${FRAME} processor clocks apart`, count: 6, period: FRAME }] },
      }, expected),
    ];
    return { check: this.id, unit: 'part', items };
  },
};
