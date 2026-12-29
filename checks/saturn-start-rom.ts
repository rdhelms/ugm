// UGM's own start-up program for the Sega Saturn (machines/saturn), under UGM's licence, in the place of Sega's ROM. It holds nothing of
// Sega's.
//
// It sets the console up, reads the first sectors of the disc (whose head says where things go) to 06002000, and the first file of
// the disc to the address that the head states, and starts the disc's program at 06002E00. What the disc has before that place, a program of
// Sega's at 06002100 that belongs to the check of copies, is not run, and nothing of the disc is compared but its first 16 letters:
// UGM's program knows nothing of any copy protection, and leaves no sign that a check had passed.
//
// Programs call the functions of Sega's ROM through addresses in the memory from 06000200 on; those here do what libyaul (MIT) says
// of them in its files bios.h, scu/ic.h, cpu/intc.h and bup/bup.h. The first processor's table of interrupts is at 06000000, the
// second's at 06000400.

import { AsmSh2 } from './asmsh2.ts';
import { savesProgram } from './saturn-start-rom-saves.ts';

export const SIZE = 0x80000;
const VECTORS = 0x06000000;
const SLAVE_VECTORS = 0x06000400;
const SLAVE_START = 0x06000250;
const CLOCK = 0x06000324;
const MASK = 0x06000348;
const HANDLERS = 0x06000a00; // 32 functions, for the SCU's interrupts
const PRIORITIES = 0x06000a80; // for each of them the processor's mask, and what of the SCU's is masked while it runs
const FLAGS = 0x06000b00;
const STACK = 0x06002000;
const SLAVE_STACK = 0x06001000;
const HEAD = 0x06002000;
const SCU = 0x25fe0000;
const CD = 0x25890018;
const CD_DATA = 0x25818000;
const SMPC = 0x20100000;
const VDP2 = 0x25f80000;
const LEVEL = [15, 14, 13, 12, 11, 10, 9, 8, 8, 6, 6, 5, 3, 2, 0, 0, 7, 7, 7, 7, 4, 4, 4, 4, 1, 1, 1, 1, 1, 1, 1, 1];

export function startRom(): Uint8Array {
  const a = new AsmSh2();
  const call = (name: string): AsmSh2 => a.set(name, 0).one('jsr', 0).op('nop');
  const push = (...rs: number[]): void => { for (const r of rs) a.storePre('l', r, 15); };
  const pop = (...rs: number[]): void => { for (const r of rs) a.loadPost('l', 15, r); };
  const popMach = (): AsmSh2 => a.dcw(0x4f06);
  const popMacl = (): AsmSh2 => a.dcw(0x4f16);

  // Where both processors start, and where a program goes that ends itself.
  a.dcl('start', STACK, 'start', STACK);
  for (let v = 4; v < 64; v++) a.dcl(v === 11 ? 'back' : 'stopped');
  a.org(0x420).label('again').set('start', 0).one('jmp', 0).op('nop').pool();

  a.label('start').set(0xf0, 0).one('ldcSr', 0).set(0xffffffe0, 1).load('l', 1, 0).set(0x8000, 1).two('tst', 1, 0).b('bt', 'master').set('slave', 0).one('jmp', 0).op('nop').label('master');
  a.set(STACK, 15).set(VECTORS, 0).one('ldcVbr', 0);
  // The bus, and the interrupts' numbers from the SCU.
  a.set(0xffffffe0, 1);
  [0xa55a03f1, 0xa55a00fc, 0xa55a5555, 0xa55a0078, 0xa55a0008, 0xa55a0000, 0xa55a0036].forEach((v, i) => a.set(v, 0).storeAt('l', 4 * i, 1, 0));
  a.set(0xfffffee0, 1).movi(1, 0).store('w', 0, 1);
  // The other chips stand still.
  a.set(SCU, 1).movi(0, 0);
  for (const r of [0x10, 0x30, 0x50, 0x80, 0x98]) a.set(SCU + r, 1).store('l', 0, 1);
  a.set(SCU + 0xa0, 1).set(0xbfff, 0).store('l', 0, 1).movi(0, 0).storeAt('l', 4, 1, 0);
  a.set(0x25d00000, 1).movi(0, 0).storeAt('w', 0, 1).storeAt('w', 2, 1).storeAt('w', 4, 1);
  a.set(0x25c00000, 1).set(0x8000, 0).store('w', 0, 1);
  a.set(VDP2, 1).set(144, 2).movi(0, 0).label('clear').store('w', 0, 1).one('dt', 2).b('bfs', 'clear').addi(2, 1);
  a.set(0x25b00400, 1).set(0x20f, 0).store('w', 0, 1);
  a.b('bra', 'tables').op('nop').pool();

  // The tables of interrupts and of functions.
  a.label('tables').set(VECTORS, 1).set(SLAVE_VECTORS, 2).set('back', 3).set('stopped', 4).movi(0, 5);
  a.label('vector').two('mov', 4, 0).movi(32, 6).two('cmpge', 6, 5).b('bf', 'fault').two('mov', 3, 0);
  a.label('fault').store('l', 0, 1).store('l', 0, 2).addi(4, 1).addi(4, 2).addi(1, 5).set(128, 6).two('cmpeq', 6, 5).b('bf', 'vector');
  a.set(VECTORS + 44, 1).store('l', 3, 1).set(SLAVE_VECTORS + 44, 1).store('l', 3, 1);
  a.set(VECTORS + 0x100, 1).set('served0', 2).movi(32, 3).label('served').store('l', 2, 1).addi(8, 2).one('dt', 3).b('bfs', 'served').addi(4, 1);
  a.set(VECTORS + 0x200, 1).set('zero', 2).set(128, 3).label('function').store('l', 2, 1).one('dt', 3).b('bfs', 'function').addi(4, 1);
  a.set('functions', 1).label('named').loadPost('l', 1, 2).two('tst', 2, 2).b('bts', 'all_named').loadPost('l', 1, 3).b('bra', 'named').store('l', 3, 2);
  a.label('all_named').set(HANDLERS, 1).set('nothing', 2).movi(32, 3).label('handler').store('l', 2, 1).one('dt', 3).b('bfs', 'handler').addi(4, 1);
  a.set('priorities', 4);
  call('set_priorities');
  a.set(FLAGS, 1).movi(0, 0).movi(64, 3).label('flag').store('l', 0, 1).one('dt', 3).b('bfs', 'flag').addi(4, 1);
  a.b('bra', 'boot').op('nop').pool();

  // The second processor waits until the first has told where it starts.
  a.label('slave').set(SLAVE_STACK, 15).set(SLAVE_VECTORS, 0).one('ldcVbr', 0).set(0x20000000 | SLAVE_START, 1);
  a.label('no_start').load('l', 1, 0).two('tst', 0, 0).b('bt', 'no_start').set('zero', 2).two('cmpeq', 2, 0).b('bt', 'no_start');
  a.set(0xfffffe92, 1).movi(0x11, 2).store('b', 2, 1);
  a.one('jsr', 0).op('nop').b('bra', 'slave').op('nop').pool();

  // The backup memory is laid out if it is not yet.
  a.label('boot').set(0xfffffe92, 1).movi(0x11, 0).store('b', 0, 1);
  call('is_laid_out');
  a.two('tst', 0, 0).b('bf', 'no_disc');
  call('lay_out');

  // ----- the disc -----

  a.label('no_disc').movi(0, 4).movi(0, 5).movi(0, 6).movi(0, 7);
  call('cd');
  a.one('shlr8', 0).byte('and', 15).two('mov', 0, 1).byte('cmpeq', 6).b('bt', 'without').two('mov', 1, 0).byte('cmpeq', 7).b('bt', 'without');
  a.two('tst', 1, 1).b('bt', 'no_disc').b('bra', 'disc').op('nop');
  a.label('without').set(0xfc00, 4);
  call('colour');
  a.b('bra', 'no_disc').op('nop');
  a.label('disc').set(0, 4);
  call('colour');
  a.set(0x0400, 4).movi(0, 5).movi(0, 6).set(0x040f, 7);
  call('cd');
  a.set(0x6000, 4).movi(0, 5).movi(0, 6).movi(0, 7);
  call('cd');
  a.set(0x48fc, 4);
  call('cd');
  a.set(150, 4).set(2048, 5).set(HEAD, 6);
  call('read');
  a.set(HEAD, 1).set('sega', 2).movi(4, 3);
  a.label('letters').loadPost('l', 1, 0).loadPost('l', 2, 4).two('cmpeq', 4, 0).b('bf', 'strange').one('dt', 3).b('bf', 'letters');
  a.set(HEAD + 0xe0, 1).load('l', 1, 5).set(0x1000, 0).two('cmphs', 0, 5).b('bt', 'large_enough').two('mov', 0, 5);
  a.label('large_enough').set(0x8000, 0).two('cmphi', 0, 5).b('bf', 'small_enough').two('mov', 0, 5);
  a.label('small_enough').set(-2048, 0).two('add', 0, 5).set(151, 4).set(HEAD + 2048, 6);
  call('read');
  // The disc's directory, and its first file.
  a.set(CD - 0x10, 1).set(~0x200, 0).store('w', 0, 1);
  a.set(0x7000, 4).movi(0, 5).set(0xff, 6).set(0xffff, 7);
  call('cd');
  a.set(0x200, 4);
  call('happens');
  a.set(CD - 0x10, 1).set(~2, 0).store('w', 0, 1);
  a.set(0x7300, 4).movi(0, 5).movi(0, 6).movi(2, 7);
  call('cd');
  a.movi(2, 4);
  call('happens');
  a.set(CD_DATA, 1).load('l', 1, 8).load('l', 1, 9).load('l', 1, 0);
  a.set(0x0600, 4).movi(0, 5).movi(0, 6).movi(0, 7);
  call('cd');
  a.set(HEAD + 0xf0, 1).loadAt('l', 0, 1, 6).loadAt('l', 4, 1, 0).two('mov', 8, 4).two('mov', 9, 5);
  a.two('tst', 0, 0).b('bt', 'whole').two('cmphi', 0, 9).b('bf', 'whole').two('mov', 0, 5);
  a.label('whole');
  call('read');
  a.set(HEAD + 0xe8, 1).load('l', 1, 2).two('tst', 2, 2).b('bt', 'own_stack').two('mov', 2, 15).label('own_stack');
  a.set(0xfffffe92, 1).movi(0x11, 0).store('b', 0, 1);
  a.set(HEAD + 0xe00, 0).one('jmp', 0).op('nop');
  a.label('strange').set(0x801f, 4);
  call('colour');
  a.b('bra', 'no_disc').op('nop').pool();
  a.label('sega').dcl(0x53454741, 0x20534547, 0x41534154, 0x55524e20); // "SEGA SEGASATURN "

  // The whole screen in one colour, by the picture's back.
  a.label('colour').set(0x25e7fffe, 1).store('w', 4, 1);
  a.set(VDP2 + 0xac, 1).movi(3, 0).storeAt('w', 0, 1).movi(-1, 0).storeAt('w', 2, 1).set(VDP2, 1).set(0x8100, 0).storeAt('w', 0, 1).op('rts').op('nop').pool();

  // A command of the CD block: r4 to r7 are its four words, r0 to r3 the answer's.
  a.label('cd').set(CD, 1).set(CD - 0x10, 2).movi(-2, 0).store('w', 0, 2);
  [4, 5, 6, 7].forEach((r, i) => a.two('mov', r, 0).storeAt('w', 4 * i, 1));
  a.label('no_answer').load('w', 2, 0).byte('tst', 1).b('bt', 'no_answer');
  a.loadAt('w', 12, 1).two('extuw', 0, 3).loadAt('w', 8, 1).two('extuw', 0, 2).loadAt('w', 0, 1);
  push(0);
  a.loadAt('w', 4, 1).two('extuw', 0, 1);
  pop(0);
  a.op('rts').two('extuw', 0, 0).pool();
  a.label('happens').set(CD - 0x10, 1).load('w', 1, 0).two('tst', 4, 0).b('bt', 'happens').op('rts').op('nop').pool();

  // Reads r5 bytes from the disc's place r4 on to the address r6.
  a.label('read').one('pushPr', 15);
  push(8, 9, 10);
  a.two('mov', 6, 8).two('mov', 5, 9).two('mov', 4, 10);
  a.set(0x4800, 4).movi(0, 5).movi(0, 6).movi(0, 7);
  call('cd');
  a.set(0x3000, 4);
  call('cd');
  a.two('mov', 10, 4).one('shlr16', 4).set(0x1080, 0).two('or', 0, 4).two('extuw', 10, 5).set(0x80, 6);
  a.set(2047, 7).two('add', 9, 7).one('shlr8', 7).one('shlr2', 7).one('shlr', 7);
  call('cd');
  a.label('sector').one('cmppl', 9).b('bf', 'all_read');
  a.label('wait').set(0x5100, 4).movi(0, 5).movi(0, 6).movi(0, 7);
  call('cd');
  a.two('tst', 3, 3).b('bt', 'wait');
  a.set(CD - 0x10, 1).set(~0x82, 0).store('w', 0, 1);
  a.set(0x6300, 4).movi(0, 5).movi(0, 6).movi(1, 7);
  call('cd');
  a.movi(2, 4);
  call('happens');
  a.set(CD_DATA, 1).set(512, 2);
  a.label('long').load('l', 1, 0).one('cmppl', 9).b('bf', 'after_end').store('l', 0, 8).addi(4, 8);
  a.label('after_end').one('dt', 2).b('bfs', 'long').addi(-4, 9);
  a.set(0x0600, 4).movi(0, 5).movi(0, 6).movi(0, 7);
  call('cd');
  a.b('bra', 'sector').op('nop');
  a.label('all_read');
  pop(10, 9, 8);
  a.one('popPr', 15).op('rts').op('nop').pool();

  // ----- interrupts -----

  a.label('stopped').b('bra', 'stopped').op('nop');
  a.label('back').op('rte').op('nop');
  a.label('nothing').op('rts').op('nop');
  a.label('zero').op('rts').movi(0, 0);
  a.pool().org((a.here + 7) & ~7);
  for (let n = 0; n < 32; n++) {
    a.label(`served${n}`);
    push(0);
    a.b('bra', 'serve').movi(4 * n, 0).op('nop');
  }
  // An interrupt of the SCU: while its function runs, the interrupts that the table of priorities names are masked.
  a.label('serve');
  push(1, 2, 3, 4, 5, 6, 7);
  a.one('pushPr', 15).dcw(0x4f13, 0x4f02, 0x4f12); // GBR, MACH, MACL
  a.set(MASK, 4).load('l', 4, 5).set(PRIORITIES, 1).loadIndex('l', 1, 2).two('extsw', 2, 3).two('or', 5, 3).store('l', 3, 4);
  a.set(SCU + 0xa0, 6).store('l', 3, 6);
  push(5);
  a.set(HANDLERS, 1).loadIndex('l', 1, 3).one('shlr16', 2).one('ldcSr', 2).one('jsr', 3).op('nop');
  a.set(0xf0, 0).one('ldcSr', 0);
  pop(5);
  a.set(MASK, 4).store('l', 5, 4).set(SCU + 0xa0, 6).store('l', 5, 6);
  popMacl();
  popMach();
  a.dcw(0x4f17).one('popPr', 15);
  pop(7, 6, 5, 4, 3, 2, 1, 0);
  a.op('rte').op('nop').pool();

  // ----- the functions for programs -----

  a.label('set_handler').set(HANDLERS - 0x100, 1).one('shll2', 4).two('add', 4, 1).two('tst', 5, 5).b('bf', 'some_handler').set('nothing', 5);
  a.label('some_handler').op('rts').store('l', 5, 1);
  a.label('get_handler').set(HANDLERS - 0x100, 0).one('shll2', 4).two('add', 4, 0).op('rts').load('l', 0, 0);
  a.label('set_vector').set(VECTORS, 1).one('shll2', 4).two('add', 4, 1).two('tst', 5, 5).b('bf', 'some_vector').set('back', 5);
  // Without a function, those of the SCU's interrupts go back to the ones above.
  a.set(0x100, 2).two('sub', 2, 4).set(128, 2).two('cmphs', 2, 4).b('bt', 'some_vector').one('shll', 4).set('served0', 5).two('add', 4, 5);
  a.label('some_vector').op('rts').store('l', 5, 1);
  a.label('get_vector').set(VECTORS, 0).one('shll2', 4).two('add', 4, 0).op('rts').load('l', 0, 0);
  a.pool();
  a.label('set_mask').set(MASK, 1).store('l', 4, 1).set(SCU + 0xa0, 1).op('rts').store('l', 4, 1);
  a.label('change_mask').one('stcSr', 3).set(0xf0, 0).two('or', 3, 0).one('ldcSr', 0);
  a.set(MASK, 1).load('l', 1, 0).two('and', 4, 0).two('or', 5, 0).store('l', 0, 1).set(SCU + 0xa0, 1).store('l', 0, 1).op('rts').one('ldcSr', 3);
  a.label('take_flag').set(FLAGS, 1).two('add', 4, 1).one('tas', 1).op('rts').one('movt', 0);
  a.label('free_flag').set(FLAGS, 1).two('add', 4, 1).movi(0, 0).op('rts').store('b', 0, 1);
  a.label('set_priorities').set(PRIORITIES, 1).movi(32, 2).label('priority').loadPost('l', 4, 0).store('l', 0, 1).one('dt', 2).b('bfs', 'priority').addi(4, 1).op('rts').op('nop');
  a.pool();

  // The clock of the whole console: 1 the faster. The SMPC changes it, stops the second processor and that of the sound, and wakes this one by NMI.
  a.label('set_clock').one('stcSr', 3).set(0xf0, 0).two('or', 3, 0).one('ldcSr', 0);
  a.set(CLOCK, 1).store('l', 4, 1).movi(0x0f, 0).two('sub', 4, 0).set(SMPC + 0x63, 1).movi(1, 2);
  a.label('busy').load('b', 1, 5).two('tst', 2, 5).b('bf', 'busy').store('b', 2, 1).set(SMPC + 0x1f, 1).store('b', 0, 1).op('sleep').op('nop');
  a.set(MASK, 1).load('l', 1, 0).set(SCU + 0xa0, 1).store('l', 0, 1).op('rts').one('ldcSr', 3);
  a.pool();

  a.label('functions');
  const functions: [number, string][] = [
    [0x26c, 'again'], [0x280, 'set_priorities'], [0x300, 'set_handler'], [0x304, 'get_handler'], [0x310, 'set_vector'], [0x314, 'get_vector'],
    [0x320, 'set_clock'], [0x330, 'take_flag'], [0x334, 'free_flag'], [0x340, 'set_mask'], [0x344, 'change_mask'],
    [0x354, 'saves'], [0x358, 'saves_begin'],
  ];
  for (const [at, name] of functions) a.dcl(VECTORS + at, name);
  a.dcl(CLOCK, 0, MASK, 0xbfff, SLAVE_START, 'zero', 0, 0);
  a.label('priorities');
  for (let n = 0; n < 32; n++) {
    let masked = 0;
    for (let m = 0; m < 32; m++) if (LEVEL[m] <= LEVEL[n]) masked |= 1 << Math.min(m, 15); // one bit for all from outside
    a.dcl((LEVEL[n] * 16 << 16 | masked & 0xffff) >>> 0);
  }
  savesProgram(a);

  const out = new Uint8Array(SIZE);
  out.set(a.bytes());
  return out;
}
