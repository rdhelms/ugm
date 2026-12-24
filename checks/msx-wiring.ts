// The wiring of the MSX1 (machines/msx, root msx) and of the MSX2 (machines/msx2, root msx2), on the WebAssembly tier
// (src/wasm.ts). What follows holds for both, except where it names one.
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
// - the wait that an MSX adds to each M1 cycle: a NOP, which takes a Z80 4 clocks, takes 5 (judged by a second run, of NOPs in
//   the firmware's place).
// The MSX2 differs so (machines/msx2/msx2.ugm; the MSX2 Technical Handbook, ASCII, 1987): slot 3-0 holds the firmware's sub ROM
// at 0x0000-0x3FFF, and slot 3-2 the RAM, of which port 0xFC + n chooses the 16 KiB that page n shows (C-BIOS has put parts 3, 2, 1
// and 0 in pages 0 to 3), and reads as its number with 1 in the bits it lacks; ports 0x9A and 0x9B are the V9938's palette and
// indirect registers; port 0xB4 chooses the clock's register and 0xB5 reads and writes it, its high bits reading 1. The
// V9938's frame is of 262 lines of 1368 cycles of 21.48 MHz, 59 736 processor clocks too.

import { elaborate } from '../src/elaborate.ts';
import { sha256 } from '../src/sha256.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { Design } from '../src/ir.ts';
import type { Executor } from '../src/executor.ts';
import { secondsOf } from './calendar.ts';
import { unzip } from './formats.ts';
import { assembleZ80 } from './z80asm.ts';
import { DONE, frameInterruptParts, frameInterrupts, interruptRoutines, interruptVars, ROUTINES, runWiring, sum16, type Expected, type Vdp } from './wiring.ts';

const CBIOS = 'https://downloads.sourceforge.net/project/cbios/cbios/0.29/cbios-0.29a.zip';
type Rom = { storage: string; name: string; sha256: string };
type Kind = {
  id: string; machine: string; files: string[]; roms: Rom[];
  ramSlot: number; // the secondary slot of slot 3 that holds the RAM
  place: (address: number) => number; // the index in `ram` of what the RAM shows at an address
};
const PARTS = ['machines/msx/msx.ugm', 'machines/msx/cartridge.ugm', 'machines/k051649/k051649.ugm', 'machines/tms9918/tms9918.ugm', 'machines/ay38910/ay38910.ugm', 'machines/i8255/i8255.ugm', 'machines/z80/z80.ugm'];
const MSX1: Kind = {
  id: 'msx-z80-wiring', machine: 'msx', files: PARTS, ramSlot: 0, place: (a) => a,
  roms: [
    { storage: 'firmware', name: 'cbios-0.29a/roms/cbios_main_msx1.rom', sha256: '921d35edf143f1fde8e53570f92f85e05854610d6a5ea76cce881f2f9040cd9c' },
    { storage: 'logo', name: 'cbios-0.29a/roms/cbios_logo_msx1.rom', sha256: '8ad88a4653e26bdbd4c38329fe0a115846e9aa0866b0ac1fe1dd2c260c9932b3' },
  ],
};
const MSX2: Kind = {
  id: 'msx2-wiring', machine: 'msx2', files: ['machines/msx2/msx2.ugm', 'machines/v9938/v9938.ugm', 'machines/rp5c01/rp5c01.ugm', ...PARTS], ramSlot: 2, place: (a) => (3 - (a >> 14)) * 0x4000 + (a & 0x3fff),
  roms: [
    { storage: 'firmware', name: 'cbios-0.29a/roms/cbios_main_msx2.rom', sha256: '8767fca1a1ca5928496bb6185a0e951c66d68f65361305134a25f7912085766b' },
    { storage: 'logo', name: 'cbios-0.29a/roms/cbios_logo_msx2.rom', sha256: 'a6ecf0bee1d1aeae4a2df4ace1d711b8c5883cbed50f7d6c8c524f6b19f03ef4' },
    { storage: 'extension', name: 'cbios-0.29a/roms/cbios_sub.rom', sha256: '95db258195d1dea673b3826a8ef3d4b747f87f93587ae66e137acd2e39c3c0f1' },
  ],
};
const RECORD = 0xc100;
const FRAME = 59736; // the processor's clocks in one frame of either VDP
const VDP: Vdp = { vars: 0xc040, control: 0x99, enable: 0xe0, disable: 0xc0, frame: FRAME };
const JOY1 = 0b010101n; // up, left, trigger A
const JOY2 = 0b101010n; // down, right, trigger B
const KEYS = (1n << 1n) | (1n << 64n) | (1n << 71n); // "1" (row 0), SPACE and the last key of row 8

// Primary slot register values: page 0, 2 and 3 slot 3, page 1 slot 1, and page 2 (or page 0) slot n.
const SLOTS = (page2: number, page0 = 3): number => 0xc0 | (page2 << 4) | 0x04 | page0;

const NOW = BigInt(secondsOf('2026-12-24T18:30:00'));

// The value of the secondary slot register that shows secondary slot n in every page.
const EVERY = (n: number): number => n * 0x55;

const program = (k: Kind): string => `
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
        ld a, ${EVERY(k.ramSlot)}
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
        ld a, ${0x15 | (k.ramSlot << 6)}
        ld (0xffff), a
        ld a, (0xffff)
        call rec
        ld a, (0x0100)
        call rec
        ld a, (0x8100)
        call rec
        ld a, ${EVERY(k.ramSlot)}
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
${k === MSX2 ? OF_MSX2 : ''}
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

// What only the MSX2 has: a program that records OF_MSX2_BYTES bytes.
const OF_MSX2 = `
        ld a, ${EVERY(2) & 0xfc}
        ld (0xffff), a
        ld hl, 0x0000
        ld bc, 0x4000
        call sum
        ld a, ${EVERY(2)}
        ld (0xffff), a
        ld a, 0x1d
        out (0xfe), a
        ld a, 0x77
        ld (0x8123), a
        in a, (0xfe)
        call rec
        ld a, 0x1e
        out (0xfe), a
        ld a, 0x88
        ld (0x8123), a
        ld a, 0x1d
        out (0xfe), a
        ld a, (0x8123)
        call rec
        ld a, 1
        out (0xfe), a
        ld a, 5
        out (0x99), a
        ld a, 0x90
        out (0x99), a
        ld a, 0x52
        out (0x9a), a
        ld a, 0x03
        out (0x9a), a
        ld a, 0x20
        out (0x99), a
        ld a, 0x91
        out (0x99), a
        ld a, 0xc1
        out (0x9b), a
        ld a, 0x01
        out (0x9b), a
        ld c, 0xb5
        ld a, 7
clock   out (0xb4), a
        in b, (c)
        ld (ix+0), b
        inc ix
        inc a
        inc a
        cp 13
        jr nz, clock
        ld a, 13
        out (0xb4), a
        ld a, 10
        out (0xb5), a
        ld a, 4
        out (0xb4), a
        ld a, 9
        out (0xb5), a
        xor a
        in a, (0xb5)
        call rec
        ld a, 13
        out (0xb4), a
        ld a, 8
        out (0xb5), a`;
const OF_MSX2_BYTES = 8;

async function media(env: CheckEnv, k: Kind): Promise<{ cartridge: Uint8Array; roms: Map<string, Uint8Array> }> {
  const archive = await unzip(await env.fetch(CBIOS));
  const rom = (f: Rom): Uint8Array => {
    const b = archive.get(f.name);
    if (!b || sha256(b) !== f.sha256) throw new Error(`C-BIOS 0.29a: ${f.name} is missing from the archive, or is not the file this check names`);
    return b;
  };
  const asm = assembleZ80(new Map([['wiring.asm', program(k)]]), 'wiring.asm');
  const cartridge = new Uint8Array(0x8000);
  for (let k = 0; k < cartridge.length; k++) cartridge[k] = (7 * k + (k >> 8)) & 0xff;
  cartridge.set(asm.memory.subarray(0x4000, asm.end));
  return { cartridge, roms: new Map(k.roms.map((f) => [f.storage, rom(f)])) };
}

// The NOPs that run in 5000 clocks, in the firmware's place.
function nops(design: Design): ItemResult {
  const s = new Session(design, wasm);
  s.load('firmware', new Uint8Array(0x8000));
  const pc = () => Number(s.machine.regValue(s.machine.regSlot('cpu.pc')));
  s.run(50);
  const from = pc();
  s.run(5000);
  const ran = pc() - from;
  const ok = ran === 1000;
  return { id: 'a clock added to each M1 cycle', passed: ok ? 1 : 0, total: 1, failures: ok ? [] : [`${ran} NOPs ran in 5000 clocks, not 1000`] };
}

const wiring = (k: Kind): Check => ({
  id: k.id,
  machine: k.machine,
  async run(env: CheckEnv): Promise<CheckResult> {
    const { cartridge, roms } = await media(env, k);
    const main = roms.get('firmware')!;
    const logo = roms.get('logo')!;
    const at = k.place(RECORD);
    const extra = k === MSX2 ? OF_MSX2_BYTES : 0;
    const slot = `slot 3-${k.ramSlot}`;
    const design = elaborate(await Promise.all(k.files.map(async (file) => ({ file, text: await env.text(file) }))), k.machine);
    const joystick = (j: bigint) => 0xc0 | Number(~j & 0x3fn);
    const row = (r: number) => Number(~(KEYS >> BigInt(8 * r)) & 0xffn);
    const record = (...places: number[]) => (m: Executor) => places.map((n) => Number(m.memValue(m.memSlot('ram'), at + n)));
    const expected: Expected[] = [
      { id: 'primary slots chosen through the PPI\'s port A at 0xA8', at: 0, bytes: [SLOTS(3)] },
      { id: `RAM in ${slot} at pages 0 and 2`, at: 1, bytes: [0x5a, 0xa5] },
      { id: 'RAM written at its own addresses', bytes: [0x5a, 0xa5], read: (m) => [0x0100, 0x8100].map((a) => Number(m.memValue(m.memSlot('ram'), k.place(a)))) },
      { id: 'secondary slots chosen at 0xFFFF, read inverted', at: 3, bytes: [0xea ^ (k.ramSlot << 6), 0xff, 0xff, 0xff ^ EVERY(k.ramSlot), 0x5a] },
      { id: 'slot 0: the firmware\'s logo ROM at 0x8000-0xBFFF and its main ROM at 0x0000-0x3FFF', bytes: [...sum16(logo), ...sum16(main.subarray(0, 0x4000))], read: record(8, 9, 14, 15) },
      { id: 'slot 1: the cartridge at 0x8000-0xBFFF', at: 10, bytes: sum16(cartridge.subarray(0x4000, 0x8000)) },
      { id: 'slot 2: nothing, which reads 0xFF', bytes: [...sum16(new Uint8Array(0x4000).fill(0xff)), 0xff], read: record(12, 13, 16) },
      { id: 'VDP through ports 0x98 and 0x99', at: 17, bytes: [0x11, 0x22, 0x33] },
      { id: 'VDP written at its own addresses', bytes: [0x11, 0x22, 0x33], read: (m) => [0x1234, 0x1235, 0x1236].map((a) => Number(m.memValue(m.memSlot('vdp.vram'), a))) },
      { id: 'PSG registers written through 0xA0 and 0xA1, read through 0xA2', at: 20, bytes: [0x0a, 0x5c] },
      { id: 'joysticks read through the PSG\'s port A, chosen by its port B bit 6', at: 22, bytes: [joystick(JOY1), joystick(JOY2)] },
      { id: 'keyboard rows read through the PPI\'s port B, chosen by its port C', at: 24, bytes: [row(8), 0x08, row(0)] },
      { id: 'reads of other ports give 0xFF', at: 27, bytes: [0xff, 0xff] },
      ...(k === MSX2 ? [
        { id: 'slot 3-0: the firmware\'s sub ROM at 0x0000-0x3FFF', at: 29, bytes: sum16(roms.get('extension')!) },
        { id: 'the RAM\'s part in page 2 chosen at 0xFE, which reads its number', at: 31, bytes: [0xfd, 0x77] },
        { id: 'the parts written at their own places', bytes: [0x77, 0x88], read: (m: Executor) => [0x1d, 0x1e].map((n) => Number(m.memValue(m.memSlot('ram'), n * 0x4000 + 0x123))) },
        { id: 'V9938 colours written through port 0x9A', bytes: [0b011101010 & 0xff, 0b011101010 >> 8], read: (m: Executor) => { const c = Number(m.memValue(m.memSlot('vdp.palette'), 5)); return [c & 0xff, c >> 8]; } },
        { id: 'V9938 registers written through port 0x9B', bytes: [0xc1, 0x01], read: (m: Executor) => [32, 33].map((n) => Number(m.memValue(m.memSlot('vdp.r'), n))) },
        { id: 'the clock\'s day, month and year read through 0xB4 and 0xB5', at: 33, bytes: [0xf4, 0xf2, 0xf6] },
        { id: 'the clock\'s memory written and read there', at: 36, bytes: [0xf9] },
      ] : []),
      ...frameInterruptParts(29 + extra, 'no NMI: nothing drives it'),
    ];
    const items = [
      ...runWiring(design, {
        media: [...roms, ['cartridge', cartridge]],
        inputs: [['joy1', JOY1], ['joy2', JOY2], ['keys', KEYS], ...(k === MSX2 ? [['now', NOW] as [string, bigint]] : [])],
        ram: 'ram', record: at, stage: k.place(interruptVars(VDP.vars).stage), frames: 600, frame: FRAME,
        rises: { signal: 'cpu.int', parts: [{ id: `INTs ${FRAME} processor clocks apart`, stage: 1, count: 6, period: FRAME }] },
      }, expected),
      nops(design),
    ];
    return { check: k.id, unit: 'part', items };
  },
});
export const msxWiring = wiring(MSX1);
export const msx2Wiring = wiring(MSX2);
