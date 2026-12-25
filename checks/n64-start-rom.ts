// UGM's own start-up program for the Nintendo 64 (machines/n64), under UGM's licence, in the place of the ROM of Nintendo's that
// the console starts from. It holds nothing of Nintendo's.
//
// It sets the caches and the interfaces up, measures by the picture's clock which standard the console has, and starts the
// program in the cartridge, in one of the two ways in which cartridges hold one:
// - as an ELF file at a multiple of 256 bytes, as libdragon makes them (its boot/README.md and boot/loader.c, which are in
//   the public domain, say how): each part goes to its address, unpacked by the program's own unpacker where it is packed;
// - otherwise as the 1 MiB from 1000h on, which go to the address that the cartridge's word at 8 states, and start there.
//
// The program that a cartridge has for this itself, at 40h to FFFh, is not run, and nothing of the cartridge is compared,
// computed or answered: UGM's program knows nothing of any copy protection, and leaves no sign that a check had passed. A
// cartridge whose own start-up program does more than the above, as some do that state another address than the one at
// which they start, does not start with it.
//
// What the started program finds, as the two kinds of start-up program leave it: at 80000300 the standard (0 PAL, 1 NTSC), a
// 0 for a cartridge, its address, a 0 for a first start, and at 80000318 the memory's size; and for an ELF file the size, the
// standard and the file's place at A4000000.

import { AsmMips, COP0, R } from './asmmips.ts';

const { zero, v0, a0, a1, a2, a3, t0, t1, t2, t3, t4, t5, t6, t7, s0, s1, s2, s3, s4, s5, s6, s7, t9, k0, k1, gp, sp, fp, ra } = R;
const MEMORY = 0x800000;
const PI = 0xa4600000;
const VI = 0xa4400000;
const CART = 0xb0000000;
const HERE = 0xbfc00000;
// The clocks of Count (46.875 MHz) in 64 lines of 3094 of the picture's clocks: 190667 for NTSC and 186924 for PAL.
const BETWEEN = 188800;

export function startRom(): Uint8Array {
  const a = new AsmMips(HERE);
  // Coprocessors 0 and 1 on, 32 registers of 64 bits for floating point, no interrupts; the memory's pages cached.
  a.li(t0, 0x34000000).mtc0(t0, COP0.status).mtc0(zero, COP0.cause).li(t0, 0x7006e463).mtc0(t0, COP0.config);
  a.li(t0, -1).mtc0(t0, COP0.compare).mtc0(zero, COP0.tagLo).mtc0(zero, COP0.tagHi);
  a.lui(t0, 0x8000).imm('addiu', t1, t0, 0x4000);
  a.label('icache').mem('cache', 8, 0, t0).mem('cache', 8, 32, t0).imm('addiu', t0, t0, 64).b('bne', t0, t1, 'icache').nop();
  a.lui(t0, 0x8000).imm('addiu', t1, t0, 0x2000);
  a.label('dcache').mem('cache', 9, 0, t0).mem('cache', 9, 16, t0).imm('addiu', t0, t0, 32).b('bne', t0, t1, 'dcache').nop();
  // The interfaces: nothing runs, nothing calls the processor.
  a.lui(t0, 0xa404).li(t1, 0x00aaaaae).mem('sw', t1, 0x10, t0);
  a.lui(t0, 0xa430).li(t1, 0x0555).mem('sw', t1, 0xc, t0).li(t1, 0x800).mem('sw', t1, 0, t0);
  a.lui(t0, 0xa450).mem('sw', zero, 4, t0).mem('sw', zero, 0xc, t0);
  a.lui(t0, 0xa480).mem('sw', zero, 0x18, t0);
  a.lui(t0, 0xa470).li(t1, 0x0e).mem('sw', t1, 0, t0).li(t1, 0x40).mem('sw', t1, 4, t0).li(t1, 0x14).mem('sw', t1, 0xc, t0).li(t1, 0x63634).mem('sw', t1, 0x10, t0);
  // The cartridge's bus: the pace that its first word asks for.
  a.lui(s0, PI >>> 16).li(t1, 3).mem('sw', t1, 0x10, s0);
  a.li(t1, 0x40).mem('sw', t1, 0x14, s0).li(t1, 0x12).mem('sw', t1, 0x18, s0).li(t1, 7).mem('sw', t1, 0x1c, s0).li(t1, 3).mem('sw', t1, 0x20, s0);
  a.lui(s1, CART >>> 16).mem('lw', t0, 0, s1);
  a.imm('andi', t1, t0, 0xff).mem('sw', t1, 0x14, s0).shift('srl', t1, t0, 8).mem('sw', t1, 0x18, s0);
  a.shift('srl', t1, t0, 16).mem('sw', t1, 0x1c, s0).shift('srl', t1, t0, 20).mem('sw', t1, 0x20, s0);

  // The standard: how long 64 lines of the picture are.
  a.lui(t0, VI >>> 16).li(t1, 0x3ff).mem('sw', t1, 0x18, t0).li(t1, 3093).mem('sw', t1, 0x1c, t0).li(t1, 0x0c150c15).mem('sw', t1, 0x20, t0);
  a.mem('sw', zero, 0x24, t0).mem('sw', zero, 0x28, t0).li(t1, 2).mem('sw', t1, 0, t0);
  for (const [line, count] of [[8, t3], [136, t4]] as const) {
    a.label(`line${line}`).mem('lw', t2, 0x10, t0).imm('sltiu', t2, t2, line).b('bne', t2, zero, `line${line}`).nop().mfc0(count, COP0.count);
  }
  a.mem('sw', zero, 0, t0).mem('sw', zero, 0x10, t0).op('subu', t4, t4, t3).li(t5, BETWEEN).op('sltu', s4, t5, t4); // 1: NTSC
  a.lui(t0, 0xa000).li(t1, MEMORY);
  a.mem('sw', s4, 0x300, t0).mem('sw', zero, 0x304, t0).mem('sw', s1, 0x308, t0).mem('sw', zero, 0x30c, t0).mem('sw', t1, 0x318, t0);

  // Is there an ELF file? Within the first MiB.
  a.imm('addiu', s2, s1, 0x1000).li(t1, 0x7f454c46).li(t2, 0x1000);
  a.label('look').mem('lw', t0, 0, s2).b('beq', t0, t1, 'elf').imm('addiu', t2, t2, -1).b('bne', t2, zero, 'look').imm('addiu', s2, s2, 0x100);

  // The 1 MiB from 1000h on.
  a.mem('lw', s3, 8, s1).move(a0, s3).imm('addiu', a1, s1, 0x1000).li(a2, 0x100000).jal('move').nop().jal('wait').nop();
  a.lui(sp, 0xa400).imm('ori', sp, sp, 0x1ff0).b('beq', zero, zero, 'go').nop();

  // An ELF file at s2: the table of its parts, copied to the memory's end, below which the stack is.
  a.label('elf').li(sp, 0x80000000 + MEMORY - 0x8000);
  a.lui(t0, 0xa400).li(t1, MEMORY).mem('sw', t1, 0, t0).mem('sw', zero, 4, t0).mem('sb', zero, 8, t0).shift('sll', t1, s4, 16).mem('sw', t1, 8, t0);
  a.op('subu', t1, s2, s1).shift('sll', t1, t1, 8).mem('sw', t1, 0xc, t0);
  a.mem('lw', s3, 0x18, s2).mem('lw', t0, 0x1c, s2).op('addu', s5, s2, t0).mem('lw', s6, 0x2c, s2).shift('srl', s6, s6, 16).move(s7, zero);
  // What the table says of a part is read before the part is moved: the bus carries nothing else during a move.
  a.label('part').b('beq', s6, zero, 'done').imm('addiu', s6, s6, -1);
  a.mem('lw', t0, 0, s5).mem('lw', k1, 4, s5).mem('lw', gp, 8, s5).mem('lw', a3, 0xc, s5).mem('lw', k0, 0x10, s5).mem('lw', fp, 0x18, s5).op('addu', k1, k1, s2);
  a.li(t1, 1).b('beq', t0, t1, 'load').li(t1, 0x64e36341).b('bne', t0, t1, 'next').nop();
  // The unpacker, at its own address, or below the stack.
  a.b('bne', gp, zero, 'load').move(s7, gp);
  a.imm('addiu', t0, k0, 0x1f).shift('srl', t0, t0, 4).shift('sll', t0, t0, 4).op('subu', sp, sp, t0).move(gp, sp).move(s7, sp).imm('addiu', sp, sp, -32);
  a.label('load').b('beq', k0, zero, 'next').move(a0, gp).move(a1, k1).jal('move').move(a2, k0);
  a.imm('andi', t0, fp, 0x1000).b('bne', t0, zero, 'unpack').nop().jal('wait').nop().b('beq', zero, zero, 'next').nop();
  // The unpacker takes the packed part, its size and where it goes, and waits for the interface itself where it must.
  a.label('unpack').move(a0, gp).move(a1, k0).jalr(s7).move(a2, a3).move(t2, v0).jal('wait').nop().mem('lw', a3, 0xc, s5);
  // What the packed part leaves outside the unpacked one becomes 0, as all memory is that no part fills.
  a.move(t0, gp).op('addu', t1, gp, k0).move(t3, a3).op('addu', t4, a3, t2);
  a.op('sltu', t5, t0, t3).b('beq', t5, zero, 'after').op('sltu', t5, t1, t3).b('bne', t5, zero, 'clear').nop().b('beq', zero, zero, 'clear').move(t1, t3);
  a.label('after').op('sltu', t5, t4, t1).b('beq', t5, zero, 'next').op('sltu', t5, t0, t4).b('beq', t5, zero, 'clear').nop().move(t0, t4);
  a.label('clear').b('beq', t0, t1, 'next').nop().mem('sb', zero, 0, t0).b('beq', zero, zero, 'clear').imm('addiu', t0, t0, 1);
  a.label('next').b('beq', zero, zero, 'part').imm('addiu', s5, s5, 0x20);
  a.label('done').jal('wait').nop().lui(sp, 0x8000).li(t0, MEMORY - 0x10).op('addu', sp, sp, t0);

  // Everything of the caches goes to the memory, the chip is told that the start-up is over, and the program starts.
  // That runs from the signal processor's memory, since nothing reads this ROM while a word for its chip is on its way.
  a.label('go').jal('flush').nop().li(t0, 'last').li(t1, 'move').lui(t2, 0xa400).imm('ori', t2, t2, 0x1000).move(t4, t2);
  a.label('copy').mem('lw', t3, 0, t0).mem('sw', t3, 0, t2).imm('addiu', t0, t0, 4).b('bne', t0, t1, 'copy').imm('addiu', t2, t2, 4).jr(t4).nop();
  a.label('last').lui(t0, 0xbfc0).li(t1, 8).mem('sw', t1, 0x7fc, t0).lui(t0, 0xa480);
  a.label('told').mem('lw', t1, 0x18, t0).imm('andi', t1, t1, 3).b('bne', t1, zero, 'told').nop().mem('sw', zero, 0x18, t0).jr(s3).nop();

  // Moves a2 bytes from the bus at a1 to the memory at a0, whose lines leave the caches first.
  a.label('move').move(t9, ra).jal('flush').nop().jal('wait').nop();
  a.li(t0, 0x1fffffff).op('and', t1, a0, t0).mem('sw', t1, 0, s0).op('and', t1, a1, t0).mem('sw', t1, 4, s0);
  a.imm('addiu', t1, a2, 1).shift('srl', t1, t1, 1).shift('sll', t1, t1, 1).imm('addiu', t1, t1, -1).mem('sw', t1, 0xc, s0).jr(t9).nop();
  a.label('wait').mem('lw', v0, 0x10, s0).imm('andi', v0, v0, 3).b('bne', v0, zero, 'wait').nop().li(v0, 2).mem('sw', v0, 0x10, s0).jr(ra).nop();
  a.label('flush').lui(t6, 0x8000).imm('addiu', t7, t6, 0x2000);
  a.label('data').mem('cache', 1, 0, t6).imm('addiu', t6, t6, 16).b('bne', t6, t7, 'data').nop();
  a.lui(t6, 0x8000).imm('addiu', t7, t6, 0x4000);
  a.label('code').mem('cache', 0, 0, t6).imm('addiu', t6, t6, 32).b('bne', t6, t7, 'code').nop().jr(ra).nop();
  a.org(HERE + 0x7c0);
  return a.bytes();
}
