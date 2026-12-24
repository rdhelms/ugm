// The Genesis's wiring (machines/genesis, root genesis), on the WebAssembly tier (src/wasm.ts): a wiring program
// (wiring.ts) whose 68000 code UGM assembles here (asm68k.ts), with a Z80 program (z80asm.ts) that the 68000 loads
// into the Z80's RAM. The 68000 records what it reads into its RAM from 0xFF8000.
//
// The cartridge: 128 KiB, the program from address 0, and every byte from 0x10000 (7k + k / 256) mod 256 at its index
// k. The memory map, ports and interrupts it is held to are those of MAME's megadriv.cpp and mdioport.cpp
// (BSD-3-Clause, revision mame0270), as machines/genesis/genesis.ugm states them:
// - 000000-3FFFFF the cartridge; E00000-FFFFFF 64 KiB of RAM, mirrored, written by byte lanes;
// - A10001 the version, 0xA0 for an overseas NTSC model 1 without the TMSS (MAME: its version number is 0 without the
//   TMSS); A10003 and A10005 ports A and B with 3-button pads (TH from the data's bit 6 while the control's bit 6 makes
//   it an output, else 1; with TH = 1 C, B, right, left, down, up, with TH = 0 Start, A, 0, 0, down, up, active low);
//   A10007 port C with nothing attached; A10009 port A's control, read back; A1000F port A's transmit register, read
//   back; A10013 port A's serial control (bits 7..3 read back); A10011 its receive register, 0;
// - A11100 bit 8: 1 while the Z80 has its bus or is reset (at power-on it is reset); a write of 1 asks for its bus;
//   A11200 bit 8: 0 resets the Z80. A00000-A01FFF the Z80's RAM while the 68000 holds the Z80's bus and the Z80 is not
//   reset: byte writes and reads, a word write writes its high byte at the even address, a word read gives the byte at
//   the even address in both halves (as ares has it); A04000-A04003 the YM2612 likewise;
// - the Z80: 0000-1FFF its RAM, mirrored at 2000-3FFF; 4000-4003 the YM2612 (4000 its status, bit 0 timer A's flag,
//   bit 1 timer B's); 6000 the bank register, which a write shifts down taking bit 0 of the byte as bit 23; 8000-FFFF
//   the 68000's bus at the bank; INT from the VDP for its line 224, taken in interrupt mode 1 (once: the handler
//   leaves interrupts disabled);
// - the VDP at C00000 (data) and C00004 (control); transfers from the 68000's bus, from the cartridge to VRAM and
//   from the RAM to CRAM, during which the 68000 waits; the V interrupt (level 6, autovector 30) at line 224, and the
//   H interrupt (level 4, autovector 28) in the lines that register 10 gives (machines/sega315-5313), each read in its
//   handler at the HV counter's V byte (C00008).

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult } from '../src/evidence.ts';
import { abs, an, Asm68k, d, disp, imm, ind, post } from './asm68k.ts';
import { assembleZ80 } from './z80asm.ts';
import { DONE, runWiring, type Expected } from './wiring.ts';

export const FILES = ['machines/genesis/genesis.ugm', 'machines/genesis/cartridge.ugm', 'machines/nes/serial-eeprom.ugm', 'machines/m68000/m68000.ugm', 'machines/z80/z80.ugm', 'machines/ym2612/ym2612.ugm',
  'machines/sega315-5313/sega315-5313.ugm', 'machines/tms9918/tms9918.ugm', 'machines/sn76489/sn76489.ugm', 'machines/sn76489/sega-psg.ugm', 'machines/ym3812/ym3812.ugm'];

const RECORD = 0xff8000;
const STAGE = 0xff7ff0;
const VCOUNT = 0xff7f00; // V interrupts taken
const HCOUNT = 0xff7f01; // H interrupts taken
const VLINES = 0xff7f10; // the V counter read in each V interrupt
const HLINES = 0xff7f20; // the V counter read in each H interrupt
const DMA_RAM = 0xff0100;
const FRAME = 127840; // ticks in a frame: 262 lines of 3420 master clock cycles / 7, rounded
export const PAD1 = 0b10100101n; // up, left, C, Start
export const PAD2 = 0b01011010n; // down, right, B, A

// The cartridge's bytes from 0x10000.
export const pattern = (k: number): number => (7 * k + (k >> 8)) & 0xff;

// The Z80's program, loaded at 0 of its RAM. It records into its RAM from 0x1000 and writes DONE at 0x1F00. Its
// interrupt handler counts at 0x1F01 and leaves interrupts disabled: INT stays asserted for the whole line.
const Z80_PROGRAM = `
        org 0
        di
        im 1
        ld sp, 0x1ff0
        jp main
        org 0x38
        push af
        ld a, (0x1f01)
        inc a
        ld (0x1f01), a
        pop af
        reti
main    ld hl, 0x6000
        ld a, 1
        ld (hl), a
        ld (hl), a
        xor a
        ld b, 7
bank    ld (hl), a
        djnz bank
        ld a, (0x8010)
        ld (0x1000), a
        ld a, (0x8011)
        ld (0x1001), a
        ld a, (0xffff)
        ld (0x1002), a
        ld a, 0x3c
        ld (0x1003), a
        ld a, (0x3003)
        ld (0x1004), a
        ld hl, 0x4000
        ld (hl), 0x27
        inc hl
        ld (hl), 0x30
        dec hl
        ld a, (hl)
        and 3
        ld (0x1005), a
        ld (hl), 0x24
        inc hl
        ld (hl), 0xff
        dec hl
        ld (hl), 0x25
        inc hl
        ld (hl), 0x03
        dec hl
        ld (hl), 0x27
        inc hl
        ld (hl), 0x05
        dec hl
ym_wait ld a, (hl)
        and 1
        jr z, ym_wait
        ld (0x1006), a
        ld a, 0x9f
        ld (0x7f11), a
        ei
        halt
        di
        ld a, (0x1f01)
        ld (0x1007), a
        ld a, ${DONE}
        ld (0x1f00), a
stop    jr stop
`;

function z80Program(): Uint8Array {
  const asm = assembleZ80(new Map([['z80.asm', Z80_PROGRAM]]), 'z80.asm');
  return asm.memory.slice(0, asm.end);
}

// The cartridge: the 68000's program, then the pattern from 0x10000.
export function wiringCartridge(): Uint8Array {
  const zp = z80Program();
  const a = new Asm68k(0);
  const rec = () => a.jsr(abs('rec'));
  const reg = (r: number, v: number) => a.move('w', imm(0x8000 | (r << 8) | v), ind(4));
  const stage = (n: number) => a.move('b', imm(n), abs(STAGE));
  const command = (first: number, second: number) => { a.move('w', imm(first), ind(4)); a.move('w', imm(second), ind(4)); };
  // Vectors: the stack, the start, and the handlers.
  a.dcl(0x00fffe00, 'start');
  for (let v = 2; v < 64; v++) a.dcl(v === 28 ? 'hint' : v === 30 ? 'vint' : 'fault');
  a.org(0x200);
  a.label('start');
  a.move('w', imm(0x2700), d(0)).moveToSr(d(0));
  a.lea(abs(RECORD), 1);
  a.lea(abs(0xc00000), 3);
  a.lea(abs(0xc00004), 4);
  // The cartridge: bytes and words.
  stage(1);
  for (const at of [0x10000, 0x10001, 0x10123, 0x1ffff]) { a.move('b', abs(at), d(0)); rec(); }
  a.move('w', abs(0x10200), d(0)); a.jsr(abs('recw'));
  // The RAM and its mirror, by byte lanes.
  stage(2);
  a.move('b', imm(0x5a), abs(0xff0010)).move('b', abs(0xe00010), d(0)); rec();
  a.move('w', imm(0x1234), abs(0xe10020)).move('w', abs(0xff0020), d(0)); a.jsr(abs('recw'));
  a.move('b', imm(0x77), abs(0xff0021)).move('w', abs(0xfe0020), d(0)); a.jsr(abs('recw'));
  // The version and the I/O ports.
  stage(3);
  a.move('b', abs(0xa10001), d(0)); rec();
  a.move('w', abs(0xa10000), d(0)); a.jsr(abs('recw'));
  a.move('b', imm(0x40), abs(0xa10009));
  a.move('b', imm(0x40), abs(0xa10003)).move('b', abs(0xa10003), d(0)); rec();
  a.move('b', imm(0x00), abs(0xa10003)).nop().move('b', abs(0xa10003), d(0)); rec();
  a.move('b', abs(0xa10005), d(0)); rec();
  a.move('b', abs(0xa10007), d(0)); rec();
  a.move('b', abs(0xa10009), d(0)); rec();
  a.move('b', imm(0x5a), abs(0xa1000f)).move('b', abs(0xa1000f), d(0)); rec();
  a.move('b', abs(0xa10011), d(0)); rec();
  a.move('b', imm(0xff), abs(0xa10013)).move('b', abs(0xa10013), d(0)); rec();
  // The Z80's bus and reset: at power-on reset; its bus taken; its RAM loaded and read; then it runs.
  stage(4);
  a.move('w', abs(0xa11100), d(0)).lsr('w', 8, 0).andi('b', 1, d(0)); rec();
  a.move('w', imm(0x100), abs(0xa11100));
  a.move('w', imm(0x100), abs(0xa11200));
  a.label('z_take').btst(0, abs(0xa11100)).b('ne', 'z_take');
  a.move('b', abs(0xa11100), d(0)).andi('b', 1, d(0)); rec();
  a.lea(abs('z80_code'), 0).lea(abs(0xa00000), 2).move('w', imm(zp.length - 1), d(7));
  a.label('z_copy').move('b', post(0), post(2)).db('f', 7, 'z_copy');
  a.move('b', abs(0xa00000), d(0)); rec();
  a.move('b', abs(0xa00001), d(0)); rec();
  a.move('w', imm(0xabcd), abs(0xa01800)).move('w', abs(0xa01800), d(0)); a.jsr(abs('recw'));
  a.move('b', imm(0x11), abs(0xa01803)).move('w', abs(0xa03802), d(0)); a.jsr(abs('recw'));
  // The YM2612 from the 68000's side: timer B.
  a.move('b', imm(0x27), abs(0xa04000)).move('b', imm(0x30), abs(0xa04001));
  a.move('b', abs(0xa04000), d(0)).andi('b', 3, d(0)); rec();
  a.move('b', imm(0x26), abs(0xa04000)).move('b', imm(0xff), abs(0xa04001));
  a.move('b', imm(0x27), abs(0xa04000)).move('b', imm(0x0a), abs(0xa04001));
  a.label('ym_b').move('b', abs(0xa04000), d(0)).andi('b', 2, d(0)).b('eq', 'ym_b');
  rec();
  a.move('b', imm(0x27), abs(0xa04000)).move('b', imm(0x30), abs(0xa04001));
  // The Z80 runs its program from reset, with the VDP's frame interrupt on.
  reg(1, 0x44);
  a.move('w', imm(0x000), abs(0xa11200));
  a.move('w', imm(0x000), abs(0xa11100));
  a.move('w', imm(0x100), abs(0xa11200));
  a.move('w', abs(0xa11100), d(0)).lsr('w', 8, 0).andi('b', 1, d(0)); rec();
  a.label('z_run').move('l', imm(0), d(6));
  a.move('w', imm(0x100), abs(0xa11100));
  a.label('z_take2').btst(0, abs(0xa11100)).b('ne', 'z_take2');
  a.move('b', abs(0xa01f00), d(0)).move('w', imm(0), abs(0xa11100)).cmpi('b', DONE, d(0)).b('ne', 'z_run');
  a.move('w', imm(0x100), abs(0xa11100));
  a.label('z_take3').btst(0, abs(0xa11100)).b('ne', 'z_take3');
  a.lea(abs(0xa01000), 0).move('w', imm(7), d(7));
  a.label('z_out').move('b', post(0), d(0)); rec(); a.db('f', 7, 'z_out');
  a.move('w', imm(0), abs(0xa11100));
  // The VDP's ports.
  stage(5);
  reg(15, 2);
  command(0x4000, 0x0000); a.move('w', imm(0x1234), ind(3)).move('w', imm(0xabcd), ind(3));
  command(0x0000, 0x0000); a.move('w', ind(3), d(0)); a.jsr(abs('recw')); a.move('w', ind(3), d(0)); a.jsr(abs('recw'));
  // Transfers from the 68000's bus: 64 words of the cartridge to VRAM 0x1000, 4 words of the RAM to CRAM 0x10.
  reg(1, 0x54);
  reg(19, 64); reg(20, 0); reg(21, 0x00); reg(22, 0x80); reg(23, 0x00);
  command(0x5000, 0x0080);
  command(0x1000, 0x0000);
  a.moveq(0, 1).move('w', imm(63), d(7));
  a.label('v_sum').move('w', ind(3), d(0)).add('w', d(0), 1).db('f', 7, 'v_sum');
  a.move('w', d(1), d(0)); a.jsr(abs('recw'));
  for (const [k, w] of [0x0222, 0x0444, 0x0666, 0x0888].entries()) a.move('w', imm(w), abs(DMA_RAM + 2 * k));
  const src = DMA_RAM >> 1;
  reg(19, 4); reg(20, 0); reg(21, src & 0xff); reg(22, (src >> 8) & 0xff); reg(23, (src >> 16) & 0x7f);
  command(0xc010, 0x0080);
  command(0x0010, 0x0020);
  for (let k = 0; k < 4; k++) { a.move('w', ind(3), d(0)); a.jsr(abs('recw')); }
  // The V interrupt, from the start of a frame: four, each reading the V counter.
  stage(6);
  a.clr('b', abs(VCOUNT)).lea(abs(VLINES), 5);
  reg(1, 0x64);
  a.label('v_vb1').btst(3, disp(1, 4)).b('eq', 'v_vb1');
  a.label('v_vb0').btst(3, disp(1, 4)).b('ne', 'v_vb0');
  a.move('w', imm(0x2000), d(0)).moveToSr(d(0));
  a.label('v_wait').cmpi('b', 4, abs(VCOUNT)).b('cs', 'v_wait');
  a.move('w', imm(0x2700), d(0)).moveToSr(d(0));
  reg(1, 0x44);
  a.lea(abs(VLINES), 0).move('w', imm(3), d(7));
  a.label('v_out').move('b', post(0), d(0)); rec(); a.db('f', 7, 'v_out');
  // The H interrupt with register 10 = 0x3F, from the start of a frame: four, each reading the V counter.
  stage(7);
  a.clr('b', abs(HCOUNT)).lea(abs(HLINES), 5);
  reg(10, 0x3f);
  reg(0, 0x14);
  a.label('h_vb1').btst(3, disp(1, 4)).b('eq', 'h_vb1');
  a.label('h_vb0').btst(3, disp(1, 4)).b('ne', 'h_vb0');
  a.move('w', imm(0x2000), d(0)).moveToSr(d(0));
  a.label('h_wait').cmpi('b', 4, abs(HCOUNT)).b('cs', 'h_wait');
  a.move('w', imm(0x2700), d(0)).moveToSr(d(0));
  reg(0, 0x04);
  a.lea(abs(HLINES), 0).move('w', imm(3), d(7));
  a.label('h_out').move('b', post(0), d(0)); rec(); a.db('f', 7, 'h_out');
  // Done.
  a.move('b', imm(DONE), abs(RECORD - 1));
  a.label('halt').b('ra', 'halt');
  // The routines: rec records D0's low byte; recw its low word, high byte first.
  a.label('rec').move('b', d(0), post(1)).rts();
  a.label('recw').move('w', d(0), d(2)).lsr('w', 8, 2).move('b', d(2), post(1)).move('b', d(0), post(1)).rts();
  a.label('vint').move('b', disp(8, 3), post(5)).addi('b', 1, abs(VCOUNT)).rte();
  a.label('hint').move('b', disp(8, 3), post(5)).addi('b', 1, abs(HCOUNT)).rte();
  a.label('fault').move('b', imm(0xee), abs(RECORD - 1));
  a.label('fault_stop').b('ra', 'fault_stop');
  a.label('z80_code').dcb(zp);
  const code = a.bytes();
  if (code.length > 0x10000) throw new Error('the wiring program does not fit below 0x10000');
  const rom = new Uint8Array(0x20000);
  rom.set(code);
  for (let k = 0x10000; k < rom.length; k++) rom[k] = pattern(k);
  return rom;
}

// The pad's pins for its buttons (1: held; up, down, left, right, B, C, A, Start) and TH, active low.
function pins(held: number, th: number): number {
  const b = (n: number) => (held >> n) & 1;
  return th ? ~held & 0x3f : ~((b(7) << 5) | (b(6) << 4) | 0b1100 | (b(1) << 1) | b(0)) & 0x3f;
}

export function expected(): Expected[] {
  const w = (k: number) => [(pattern(k) << 8 | pattern(k + 1)) >> 8, pattern(k + 1)];
  let sum = 0;
  for (let i = 0; i < 64; i++) sum = (sum + ((pattern(0x10000 + 2 * i) << 8) | pattern(0x10001 + 2 * i))) & 0xffff;
  return [
    { id: 'the cartridge at 000000-3FFFFF, read by bytes and words', at: 0, bytes: [pattern(0x10000), pattern(0x10001), pattern(0x10123), pattern(0x1ffff), ...w(0x10200)] },
    { id: 'the RAM at E00000-FFFFFF, mirrored every 64 KiB, written by byte lanes', at: 6, bytes: [0x5a, 0x12, 0x34, 0x12, 0x77] },
    { id: 'the version register at A10001: an overseas NTSC model without the TMSS, in both bytes of its word', at: 11, bytes: [0xa0, 0xa0, 0xa0] },
    { id: 'port A with a 3-button pad and TH an output: TH = 1 gives C, B, right, left, down, up; TH = 0 Start, A, 0, 0, down, up', at: 14, bytes: [0x40 | pins(Number(PAD1), 1), pins(Number(PAD1), 0)] },
    { id: 'port B with TH an input (1), its data register\'s bit 7 as at power-on; port C with nothing attached', at: 16, bytes: [0x40 | pins(Number(PAD2), 1), 0x7f] },
    { id: 'port A\'s control, transmit and serial control registers read back, its receive register 0', at: 18, bytes: [0x40, 0x5a, 0x00, 0xf8] },
    { id: 'A11100: the Z80 reset at power-on, then its bus taken by the 68000', at: 22, bytes: [1, 0] },
    { id: 'the Z80\'s RAM at A00000 while the 68000 holds its bus: bytes, a word write of the high byte, a word read, which gives the even address\'s byte twice, the mirror at A02000', at: 24, bytes: [0xf3, 0xed, 0xab, 0xab, 0x00, 0x00] },
    { id: 'the YM2612 at A04000 from the 68000: its flags reset, then timer B\'s flag', at: 30, bytes: [0, 2] },
    { id: 'A11100 while the Z80 runs: it has its bus', at: 32, bytes: [1] },
    { id: 'the Z80: the bank window on the cartridge at 0x018000, its RAM\'s mirror, the YM2612\'s flags reset and timer A\'s flag at 4000, and the VDP\'s interrupt at INT', at: 33, bytes: [pattern(0x18010), pattern(0x18011), pattern(0x1ffff), 0x3c, 0x3c, 0, 1, 1] },
    { id: 'the VDP\'s data and control ports at C00000 and C00004: VRAM written and read', at: 41, bytes: [0x12, 0x34, 0xab, 0xcd] },
    { id: 'a transfer of 64 words from the cartridge at 0x10000 to VRAM (the sum of the words read back)', at: 45, bytes: [sum >> 8, sum & 0xff] },
    { id: 'a transfer of 4 words from the RAM at FF0100 to CRAM', at: 47, bytes: [0x02, 0x22, 0x04, 0x44, 0x06, 0x66, 0x08, 0x88] },
    { id: 'the V interrupt at level 6 through autovector 30: pending from the frame before, in the line before the picture, then in line 224 (V counter 0xE0)', at: 55, bytes: [0xff, 0xe0, 0xe0, 0xe0] },
    { id: 'the H interrupt at level 4 through autovector 28: pending from the frame before, in the line before the picture, then in lines 0x3F, 0x7F and 0xBF', at: 59, bytes: [0xff, 0x3f, 0x7f, 0xbf] },
  ];
}

export const genesisWiring: Check = {
  id: 'genesis-wiring',
  machine: 'genesis',
  async run(env: CheckEnv): Promise<CheckResult> {
    const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'genesis(SIX = 0)');
    const items = runWiring(design, {
      media: [['cartridge', wiringCartridge()]],
      inputs: [['pad1', PAD1], ['pad2', PAD2]],
      ram: 'board.ram', record: RECORD & 0xffff, stage: STAGE & 0xffff, frames: 120, frame: FRAME,
    }, expected());
    return { check: 'genesis-wiring', unit: 'part', items };
  },
};
