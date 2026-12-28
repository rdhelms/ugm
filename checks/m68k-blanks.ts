// Programs of UGM's own for a board whose 68000 gets an interrupt at the start of each vertical blank, for the checks that
// compare boards with MAME (checks/mame-board.ts): they change what the board draws from only in the vertical blank.

import { abs, an, Asm68k, d, imm, ind, post } from './asm68k.ts';

// xorshift32, so that every host makes the same numbers.
export function random(seed: number): (below: number) => number {
  let x = seed >>> 0 || 1;
  return (below) => {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    return x % below;
  };
}

export type Words = { at: number; words: number[]; stays?: boolean }; // to be put into memory from an address on, or all at it
export type Write = [address: number, word: number];

// A program that puts `first` into memory with interrupts off, does what `more` adds (what is `before` that, before it), and then in each vertical blank
// writes the next of `blanks`, one word after another, and then puts the words that it reads at `reads` into the RAM from
// 1000 hexadecimal past `ram`, on from the last. `level` is that of the board's interrupt, by its autovector; interrupts of the
// level `counted`, for a board that has another, are counted in the word 10 hexadecimal past `ram`. An interrupt of a level that
// `falls` has falls when 0 is written to the address there; of one that `fallsRead` has when that address is read; `enter` of `more` is what the program does first in a vertical blank, and may branch to
// `done`, when the interrupt was not that one, `start` what it does before it uses any RAM, and `count` what it does at each interrupt that it counts, with no register changed.
export function blanksProgram(
  board: { ram: number; stack: number; level: number; counted?: number; falls?: Partial<Record<number, number>>; fallsRead?: Partial<Record<number, number>> }, first: Words[], blanks: Write[][], reads: number[] = [],
  more: { start?: (a: Asm68k) => void; before?: (a: Asm68k) => void; enter?: (a: Asm68k) => void; count?: (a: Asm68k) => void; code: (a: Asm68k) => void; data: (a: Asm68k) => void } = { code: () => {}, data: () => {} },
): Uint8Array {
  const { ram, stack, level, counted, falls = {}, fallsRead = {} } = board;
  const acknowledge = (a: Asm68k, n: number): Asm68k => {
    if (falls[n] !== undefined) a.move('w', imm(0), abs(falls[n]));
    if (fallsRead[n] !== undefined) a.move('w', abs(fallsRead[n]), abs(ram + 0x18));
    return a;
  };
  const a = new Asm68k(0);
  a.dcl(stack, 'start');
  for (let v = 2; v < 64; v++) a.dcl(v === 24 + level ? 'blank' : counted && v === 24 + counted ? 'count' : 'stuck');
  a.label('stuck').b('ra', 'stuck');
  if (counted) {
    acknowledge(a.label('count'), counted).addq('w', 1, abs(ram + 0x10));
    more.count?.(a);
    a.rte();
  }
  a.label('start').moveToSr(imm(0x2700));
  more.start?.(a);
  a.move('l', imm('blanks'), abs(ram)).move('l', imm(ram + 0x1000), abs(ram + 4));
  more.before?.(a);
  first.forEach((w, k) => {
    a.lea(abs(`first${k}`), 0).lea(abs(w.at), 1).move('w', imm(w.words.length - 1), d(0));
    a.label(`copy${k}`).move('w', post(0), w.stays ? ind(1) : post(1)).db('f', 0, `copy${k}`);
  });
  more.code(a);
  a.label('wait').stop(0x2000).b('ra', 'wait');
  acknowledge(a.label('blank').push(), level);
  more.enter?.(a);
  a.move('l', abs(ram), an(0)).move('w', post(0), d(0)).b('eq', 'done').subq('w', 1, d(0));
  a.label('next').move('l', post(0), an(1)).move('w', post(0), post(1)).db('f', 0, 'next');
  a.move('l', an(0), abs(ram));
  if (reads.length > 0) {
    a.lea(abs('reads'), 0).move('l', abs(ram + 4), an(2)).move('w', imm(reads.length - 1), d(0));
    a.label('read').move('l', post(0), an(1)).move('w', post(1), post(2)).db('f', 0, 'read');
    a.move('l', an(2), abs(ram + 4));
  }
  a.label('done').pop().rte();
  a.label('reads').dcl(...reads);
  a.label('blanks');
  for (const b of [[[ram + 8, 0] as Write], ...blanks]) { a.dcw(b.length); for (const [at, word] of b) a.dcl(at).dcw(word); }
  a.dcw(0);
  first.forEach((w, k) => a.label(`first${k}`).dcw(...w.words));
  more.data(a);
  return a.bytes();
}
