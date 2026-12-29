// Programs of UGM's own for the Dreamcast that try how its parts work together, for the comparison with another emulator
// (checks/dreamcast-flycast.ts). Each is one small program that this file assembles, with a list of steps that it goes through:
// what to write where, what to read, what to wait for. It puts what it reads into a row in the main memory.

import { AsmSh2 } from './asmsh2.ts';

export const START = 0x8c010000;
export const ROW = 0x8c300000; // what the program read; its count is at DONE + 4
export const CAME = 0x8c380000; // of each interrupt, its number and what the system chip said; their count is at DONE + 8
export const DONE = 0x8c2ffff0; // 1 when it has ended
const STEPS = 0x8c100000;

export type Bytes = 1 | 2 | 4;
type Step = number[];
// Writes; reads into the row; waits until what is read there is `value` in the bits of `mask`, and puts into the row whether it came
// to be; writes 32-bit numbers from `at` on; reads as many; sends blocks of 32 bytes from the main memory by the store queues;
// lets time go by; calls a function whose address is at `at`, and puts its answer into the row; takes interrupts above a level.
export const write = (size: Bytes, at: number, value: number): Step => [1, size, at, value];
export const read = (size: Bytes, at: number): Step => [2, size, at];
export const wait = (size: Bytes, at: number, mask: number, value: number): Step => [3, size, at, mask, value];
export const fill = (at: number, values: number[]): Step => [4, at, values.length, ...values];
export const take = (at: number, count: number): Step => [5, at, count];
export const queue = (from: number, to: number, blocks: number): Step => [6, from, to, blocks];
export const rest = (turns: number): Step => [7, turns];
export const call = (at: number, r4 = 0, r5 = 0, r6 = 0, r7 = 0): Step => [8, at, r4, r5, r6, r7];
export const above = (level: number): Step => [9, 0x40000000 | (level << 4)];

export function programOf(steps: Step[]): Uint8Array {
  const a = new AsmSh2(START, true);
  // R8 the steps, R9 the row, R14 the interrupts.
  a.set(0x8cfff000, 15).set(0x8c020000, 0).one('ldcVbr', 0).set(STEPS, 8).set(ROW, 9).set(CAME, 0).set(DONE, 1).movi(0, 2).store('l', 2, 1).set('came', 1).store('l', 0, 1);
  // The queues' addresses are not translated, and the caches are off.
  a.set(0xff00001c, 1).set(0x808, 0).store('l', 0, 1).op('nop').op('nop').op('nop').op('nop').op('nop').op('nop').op('nop').op('nop');
  a.b('bra', 'next').op('nop').pool();
  a.label('next').loadPost('l', 8, 0).set(10, 1).two('cmphs', 1, 0).b('bt', 'end').one('shll2', 0).set('kinds', 1).loadIndex('l', 1, 1).one('jmp', 1).op('nop').pool();
  a.label('kinds').dcl('end', 'write', 'read', 'wait', 'fill', 'take', 'queue', 'rest', 'call', 'above');
  a.label('end').set(DONE, 1).set(ROW, 2).two('sub', 2, 9).one('shlr2', 9).storeAt('l', 4, 1, 9).set('came', 2).load('l', 2, 2).set(CAME, 3).two('sub', 3, 2).one('shlr2', 2).storeAt('l', 8, 1, 2).movi(1, 0).store('l', 0, 1);
  a.label('stands').b('bra', 'stands').op('nop').pool();
  const sizes = (name: string, act: (s: 'b' | 'w' | 'l') => void): void => {
    a.byte('cmpeq', 1).b('bt', `${name}1`).byte('cmpeq', 2).b('bt', `${name}2`);
    (['l', 'w', 'b'] as const).forEach((s, i) => { if (i) a.label(`${name}${3 - i}`); act(s); });
  };
  const to = (label: string): void => { a.set(label, 0).one('jmp', 0).op('nop'); };
  a.label('write').loadPost('l', 8, 0).loadPost('l', 8, 1).loadPost('l', 8, 2);
  sizes('write', (s) => { a.store(s, 2, 1); to('next'); });
  a.pool();
  a.label('read').loadPost('l', 8, 0).loadPost('l', 8, 1);
  sizes('read', (s) => { a.load(s, 1, 2).store('l', 2, 9).addi(4, 9); to('next'); });
  a.pool();
  a.label('wait').loadPost('l', 8, 0).loadPost('l', 8, 1).loadPost('l', 8, 3).loadPost('l', 8, 4).set(400000, 5);
  sizes('wait', (s) => { a.label(`again_${s}`).load(s, 1, 2).two('and', 3, 2).two('cmpeq', 2, 4).b('bt', 'is_so').one('dt', 5).b('bf', `again_${s}`).b('bra', 'is_not').op('nop'); });
  a.label('is_so').movi(1, 0).b('bra', 'said').op('nop').label('is_not').movi(0, 0).label('said').store('l', 0, 9).addi(4, 9);
  to('next');
  a.pool();
  a.label('fill').loadPost('l', 8, 1).loadPost('l', 8, 2).label('fill1').loadPost('l', 8, 0).store('l', 0, 1).one('dt', 2).b('bfs', 'fill1').addi(4, 1);
  to('next');
  a.label('take').loadPost('l', 8, 1).loadPost('l', 8, 2).label('take1').loadPost('l', 1, 0).store('l', 0, 9).one('dt', 2).b('bfs', 'take1').addi(4, 9);
  to('next');
  a.pool();
  a.label('queue').loadPost('l', 8, 1).loadPost('l', 8, 2).loadPost('l', 8, 3);
  a.two('mov', 2, 0).one('shlr16', 0).one('shlr8', 0).byte('and', 0x1c).set(0xff000038, 4).store('l', 0, 4).set(0xff00003c, 4).store('l', 0, 4);
  a.set(0x3ffffff, 4).two('and', 4, 2).set(0xe0000000, 4).two('or', 4, 2);
  a.label('queue1').movi(8, 5).two('mov', 2, 4).label('queue2').loadPost('l', 1, 0).store('l', 0, 4).one('dt', 5).b('bfs', 'queue2').addi(4, 4).dcw(0x0283).one('dt', 3).b('bfs', 'queue1').addi(32, 2); // PREF @R2
  a.set(0xe0000000, 4).load('l', 4, 0);
  to('next');
  a.pool();
  a.label('rest').loadPost('l', 8, 1).label('rest1').one('dt', 1).b('bf', 'rest1');
  to('next');
  a.label('call').loadPost('l', 8, 0).load('l', 0, 0).loadPost('l', 8, 4).loadPost('l', 8, 5).loadPost('l', 8, 6).loadPost('l', 8, 7).one('jsr', 0).op('nop').store('l', 0, 9).addi(4, 9);
  to('next');
  a.label('above').loadPost('l', 8, 0).one('ldcSr', 0);
  to('next');
  a.pool();
  a.label('came').dcl(0);
  // An interrupt: its number, and what has come to the system chip, which is then told that it was seen.
  a.org(0x8c020600);
  for (const r of [0, 1, 2]) a.storePre('l', r, 15);
  a.set('came', 2).load('l', 2, 1).set(0xff000028, 0).load('l', 0, 0).store('l', 0, 1).set(0xa05f6900, 0).load('l', 0, 0).storeAt('l', 4, 1, 0).addi(8, 1).store('l', 1, 2);
  a.set(0x3fffff, 1).two('and', 1, 0).set(0xa05f6900, 1).store('l', 0, 1).load('l', 1, 0).load('l', 1, 0);
  for (const r of [2, 1, 0]) a.loadPost('l', 15, r);
  a.op('rte').op('nop').pool();
  a.org(STEPS).dcl(...steps.flat().map((v) => v >>> 0), 0);
  return a.bytes();
}

// A program's file, with its bytes at the address where it starts, and the empty section that some loaders ask for.
export function elf(bytes: Uint8Array, start = START): Uint8Array {
  const out = new Uint8Array(84 + ((bytes.length + 3) & ~3) + 40);
  const v = new DataView(out.buffer);
  out.set([0x7f, 0x45, 0x4c, 0x46, 1, 1, 1]);
  [[16, 2], [18, 42], [40, 52], [42, 32], [44, 1], [46, 40], [48, 1]].forEach(([at, x]) => v.setUint16(at, x, true));
  [[20, 1], [24, start], [28, 52], [32, out.length - 40], [36, 9], [52, 1], [56, 84], [60, start], [64, start], [68, bytes.length], [72, bytes.length], [76, 7], [80, 4]].forEach(([at, x]) => v.setUint32(at, x, true));
  out.set(bytes, 84);
  return out;
}
