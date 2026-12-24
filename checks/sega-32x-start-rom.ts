// UGM's own start-up ROMs for the Sega 32X (machines/sega-32x), under UGM's licence, for a person who has none of Sega's: the
// vectors that the Genesis's 68000 has while the unit is on, and a program for each SH-2. They are written from what games
// need of Sega's and hold nothing of them.
//
// A cartridge for the 32X has at 3C0 a name, and from 3D4 six longs that these programs use: where in the cartridge the
// SH-2s' program is, where in their RAM it goes, how many bytes it has, where each SH-2 starts, and where the vectors of each
// are. Both wait until the Genesis turns the unit on. The first SH-2 copies the program, puts the number at 18E of the
// cartridge into the word at 4028 and "M_OK" into the long at 4020; the second then puts "S_OK" into that at 4024. Each
// waits a while, so that the Genesis sees them, and starts its part of the program.
//
// They compare nothing of the cartridge, and know nothing of any copy protection.

import { AsmSh2 } from './asmsh2.ts';

const REGISTERS = 0x20004000;
const CARTRIDGE = 0x22000000;
const RAM = 0x26000000; // past the cache
export const OK = { master: 0x4d5f4f4b, slave: 0x535f4f4b }; // "M_OK", "S_OK"
export const STACK = { master: 0x06040000, slave: 0x0603f800 };
const WHILE = 4000; // turns of a loop of two instructions: about half a millisecond

function program(size: number, stack: number, main: (a: AsmSh2) => void, start: number, vectors: number): Uint8Array {
  const a = new AsmSh2();
  a.dcl('start', stack, 'start', stack);
  while (a.here < 0x120) a.dcl('stopped');
  a.label('stopped').b('bra', 'stopped').op('nop');
  a.label('start').set(REGISTERS, 1).one('ldcGbr', 1).set(CARTRIDGE + 0x3c0, 8);
  a.label('off').loadGbr('w', 0).set(0x200, 1).two('tst', 0, 1).b('bt', 'off');
  main(a);
  a.set(WHILE, 1).label('while').one('dt', 1).b('bf', 'while');
  a.loadAt('l', vectors, 8, 1).one('ldcVbr', 1).loadAt('l', start, 8, 1).one('jmp', 1).op('nop');
  a.pool();
  const out = new Uint8Array(size);
  out.set(a.bytes());
  return out;
}

export const masterRom = (): Uint8Array => program(0x800, STACK.master, (a) => {
  a.set(CARTRIDGE, 2).loadAt('l', 0x14, 8, 1).two('add', 1, 2); // from
  a.set(RAM, 3).loadAt('l', 0x18, 8, 1).two('or', 1, 3); // to
  a.loadAt('l', 0x1c, 8, 4).one('shlr2', 4).two('tst', 4, 4).b('bt', 'copied');
  a.label('copy').loadPost('l', 2, 0).store('l', 0, 3).one('dt', 4).b('bfs', 'copy').addi(4, 3);
  a.label('copied').set(CARTRIDGE + 0x18e, 1).load('w', 1, 0).storeGbr('w', 0x28);
  a.set(OK.master, 0).storeGbr('l', 0x20);
}, 0x20, 0x28);

export const slaveRom = (): Uint8Array => program(0x400, STACK.slave, (a) => {
  a.set(OK.master, 1).label('copying').loadGbr('l', 0x20).two('cmpeq', 0, 1).b('bf', 'copying');
  a.set(OK.slave, 0).storeGbr('l', 0x24);
}, 0x24, 0x2c);

// The 68000's: each vector but the first goes to the cartridge's own jump, 6 bytes for each from its 200 on.
export function vectors(): Uint8Array {
  const out = new Uint8Array(0x100);
  const view = new DataView(out.buffer);
  for (let v = 1; v < 64; v++) view.setUint32(4 * v, 0x880200 + 6 * (v - 1));
  return out;
}
