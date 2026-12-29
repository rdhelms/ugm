// UGM's own program for the Saturn that carries out a list of orders and keeps a log, so that checks can try the console's parts one by
// one. It is loaded to START; the log is at LOG, 32 bits an entry, and ends with DONE.

import { AsmSh2, type Size } from './asmsh2.ts';

export const START = 0x06004000;
export const LOG = 0x06080000;
export const DONE = 0xd0d0;
const COUNTS = 0x06070000; // for each of the 16 interrupts from 40h on, how often it came, and the line on which it came last
export const SHARED = 0x26071000; // the second processor's words: 1234h when it has begun; what it was called; twice the fourth word; and that word
const UNCACHED = 0x20000000;
const CD = 0x25890000;
const VDP2 = 0x25f80000;
const FUNCTIONS = 0x06000300;
const TRIES = 600000;

const NAMES = ['end', 'put', 'put16', 'put8', 'see', 'see16', 'see8', 'await16', 'await8', 'fold', 'pictures', 'call', 'mask', 'copy', 'counts', 'drive', 'idle', 'handlers', 'second'] as const;
type Name = (typeof NAMES)[number];

export class Orders {
  private list: number[] = [];
  private give(name: Name, ...v: number[]): this { this.list.push(NAMES.indexOf(name), ...v.map((x) => x >>> 0)); return this; }
  put(at: number, v: number, size: Size = 'l'): this { return this.give(size === 'l' ? 'put' : size === 'w' ? 'put16' : 'put8', at, v); }
  see(at: number, size: Size = 'l', lanes = 0xffffffff): this { return this.give(size === 'l' ? 'see' : size === 'w' ? 'see16' : 'see8', at, lanes); }
  // Waits until the bits of a mask have a value, and logs 1, or 0 when that does not come for a second or so.
  await(at: number, mask: number, v: number, size: 'w' | 'b' = 'w'): this { return this.give(size === 'w' ? 'await16' : 'await8', at, mask, v); }
  // Reads COUNT times 32 bits from one address, and logs one number that depends on all of them and their order.
  fold(at: number, count: number): this { return this.give('fold', at, count); }
  pictures(count: number): this { return this.give('pictures', count); }
  // Calls the function whose address is at a place, with four numbers in R4 to R7, and logs what it gives in R0.
  call(at: number, ...given: number[]): this { return this.give('call', at, ...[0, 1, 2, 3].map((i) => given[i] ?? 0)); }
  // Sets which interrupts the processor takes: those above a level.
  mask(level: number): this { return this.give('mask', level << 4); }
  copy(to: number, words: number[]): this { return this.give('copy', to, words.length, ...words); }
  // Logs how often each of COUNT interrupts has come since the last time, from the one with the number 40h + FIRST on.
  counts(first: number, count: number): this { return this.give('counts', COUNTS + first * 8, count); }
  // A command for the disc drive, and what of its answer is logged: the first two and the last two of its four numbers.
  drive(a: number, b = 0, c = 0, d = 0, first = 0xffffffff, last = 0xffffffff): this { return this.give('drive', a, b, c, d, first, last); }
  idle(times: number): this { return this.give('idle', times); }
  // Logs the line on which an interrupt came last.
  line(which: number): this { return this.see(COUNTS + which * 8 + 4); }
  handlers(): this { return this.give('handlers'); }
  second(): this { return this.give('second'); }
  manager(command: number): this { return this.put(0x20100063, 1, 'b').put(0x2010001f, command, 'b').await(0x20100063, 1, 0, 'b'); }
  words(): number[] { return [...this.list, 0]; }
}

export function orderProgram(orders: Orders): Uint8Array {
  const a = new AsmSh2(START);
  // R8: the next order; R9: where the log goes on; R10, R11, R12: what an order is given.
  a.set(0xf0, 0).one('ldcSr', 0).set(0x06003ff0, 15).set('orders', 8).set(LOG + UNCACHED, 9);
  a.label('next').loadPost('l', 8, 0).one('shll2', 0).set('table', 1).loadIndex('l', 1, 0).one('jmp', 0).loadPost('l', 8, 10).pool();
  const next = (): AsmSh2 => a.b('bra', 'next').op('nop').pool();
  const log = (r: number): AsmSh2 => a.store('l', r, 9).addi(4, 9);

  a.label('end').set(DONE, 0).store('l', 0, 9).label('rest').b('bra', 'rest').op('nop').pool();
  for (const [name, size] of [['put', 'l'], ['put16', 'w'], ['put8', 'b']] as const) { a.label(name).loadPost('l', 8, 0).store(size, 0, 10); next(); }
  for (const [name, size] of [['see', 'l'], ['see16', 'w'], ['see8', 'b']] as const) {
    a.label(name).loadPost('l', 8, 1).load(size, 10, 0);
    if (size !== 'l') a.two(size === 'w' ? 'extuw' : 'extub', 0, 0);
    a.two('and', 1, 0);
    log(0);
    next();
  }
  for (const [name, size] of [['await16', 'w'], ['await8', 'b']] as const) {
    a.label(name).loadPost('l', 8, 1).loadPost('l', 8, 2).set(TRIES, 3);
    a.label(`${name}_again`).load(size, 10, 0).two('and', 1, 0).two('cmpeq', 2, 0).b('bt', `${name}_came`).one('dt', 3).b('bf', `${name}_again`).movi(0, 0).b('bra', `${name}_log`).op('nop');
    a.label(`${name}_came`).movi(1, 0).label(`${name}_log`);
    log(0);
    next();
  }
  a.label('fold').loadPost('l', 8, 1).movi(0, 2).label('fold_again').one('rotl', 2).load('l', 10, 0).one('dt', 1).b('bfs', 'fold_again').two('xor', 0, 2);
  log(2);
  next();
  a.label('pictures').set(VDP2 + 4, 1);
  a.label('shown').load('w', 1, 0).byte('tst', 8).b('bf', 'shown').label('blank').load('w', 1, 0).byte('tst', 8).b('bt', 'blank').one('dt', 10).b('bf', 'shown');
  next();
  a.label('call').loadPost('l', 8, 4).loadPost('l', 8, 5).loadPost('l', 8, 6).loadPost('l', 8, 7).load('l', 10, 0).one('jsr', 0).op('nop');
  log(0);
  next();
  a.label('mask').one('ldcSr', 10);
  next();
  a.label('copy').loadPost('l', 8, 1).label('copy_again').loadPost('l', 8, 0).store('l', 0, 10).one('dt', 1).b('bfs', 'copy_again').addi(4, 10);
  next();
  a.label('counts').loadPost('l', 8, 1).movi(0, 2).label('counts_again').load('l', 10, 0).store('l', 2, 10);
  log(0);
  a.one('dt', 1).b('bfs', 'counts_again').addi(8, 10);
  next();
  a.label('drive').set(CD + 0x18, 1).set(CD + 8, 2).set(0xfffe, 0).store('w', 0, 2);
  a.two('mov', 10, 0).storeAt('w', 0, 1).loadPost('l', 8, 0).storeAt('w', 4, 1).loadPost('l', 8, 0).storeAt('w', 8, 1).loadPost('l', 8, 0).storeAt('w', 12, 1);
  a.label('answer').load('w', 2, 0).byte('tst', 1).b('bt', 'answer');
  for (const at of [0, 8]) {
    a.loadAt('w', at, 1).one('shll16', 0).two('mov', 0, 3).loadAt('w', at + 4, 1).two('extuw', 0, 0).two('or', 3, 0).loadPost('l', 8, 3).two('and', 3, 0);
    log(0);
  }
  next();
  a.label('idle').one('dt', 10).b('bf', 'idle');
  next();

  // Each of 16 functions, for the interrupts from 40h on, counts its own and reads the line on which it came.
  a.label('handlers').addi(-4, 8).movi(64, 12).set('handler0', 11).label('handlers_again');
  a.set(FUNCTIONS, 0).load('l', 0, 0).two('mov', 12, 4).one('jsr', 0).two('mov', 11, 5);
  a.addi(1, 12).set('handler1', 0).set('handler0', 1).two('sub', 1, 0).two('add', 0, 11).movi(80, 0).two('cmpeq', 0, 12).b('bf', 'handlers_again');
  next();
  for (let i = 0; i < 16; i++) a.label(`handler${i}`).b('bra', 'handle').movi(i * 8, 2);
  a.label('handle').set(COUNTS, 1).two('add', 2, 1).load('l', 1, 0).addi(1, 0).store('l', 0, 1).set(VDP2, 2).loadAt('w', 2, 2).loadAt('w', 10, 2).set(0x3ff, 2).two('and', 2, 0).op('rts').storeAt('l', 4, 1, 0).pool();

  // Lets the second processor start with its own program, which answers each call of the first.
  a.label('second').addi(-4, 8).set(0x26000250, 1).set('other', 0).store('l', 0, 1);
  next();
  a.label('other').set(0xf0, 0).one('ldcSr', 0).set(SHARED, 8).set(0x1234, 0).store('l', 0, 8).set(0xfffffe10, 9).movi(0, 10);
  a.label('called').loadAt('b', 1, 9).byte('tst', 0x80).b('bt', 'called').movi(0, 0).storeAt('b', 1, 9);
  a.addi(1, 10).storeAt('l', 4, 8, 10).loadAt('l', 12, 8, 0).one('shll', 0).storeAt('l', 8, 8, 0).set(0x21800000, 1).b('bra', 'called').store('w', 0, 1).pool();

  a.label('table').dcl(...NAMES).label('orders').dcl(...orders.words());
  return a.bytes();
}
