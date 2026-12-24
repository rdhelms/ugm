// UGM's own programs for the Sharp X68000, which take the place of its start-up ROM: a program of steps in the characters'
// ROM (F00000), which writes and reads the devices' registers and memories and shows a picture at each step 'show'.

import { abs, an, Asm68k, d, imm, ind, post } from './asm68k.ts';

// ['w', at, words...] writes words; ['b', at, bytes...] writes bytes to every second address, ['p', at, bytes...] all to
// one; ['fill', at, words, seed, and, or] writes words that depend on the seed; ['r', at, words] and ['s', at, bytes] read words,
// or bytes of every second address, into the log; ['t', at, times] reads a byte again and again; ['wait', frames] waits
// for as many pictures' ends; 'show' gives the picture its number and shows it for 8 pictures.
export type Step = ['w' | 'b' | 'p', number, ...number[]] | ['fill', number, number, number, number, number] | ['r' | 's' | 't', number, number]
  | ['wait', number] | 'show';

export const SCENE = 0x1000;   // the number of the picture that is shown, a word; FFFF at the end
export const LOG = 0x10000;    // what was read, a word each
export const LOGGED = 0x1004;  // where the log ends
const OPS = { end: 0, w: 1, b: 2, p: 3, fill: 4, r: 5, s: 6, t: 7, wait: 8, show: 9 };
const GPIP = 0xe88001;

export function startUpRom(): Uint8Array {
  const a = new Asm68k(0xff0000);
  a.dcl(0x8000, 'start');
  a.org(0xff0400);
  a.label('start').moveToSr(imm(0x2700)).lea(abs(0xf00000), 0).lea(abs(LOG), 2).clr('w', abs(SCENE)).moveq(0, 7);
  a.label('next').move('w', post(0), d(0)).b('eq', 'end');
  const ops = ['w', 'b', 'p', 'fill', 'r', 's', 't', 'wait', 'show'] as const;
  ops.forEach((op) => a.cmpi('w', OPS[op], d(0)).b('eq', op));
  a.label('end').move('l', an(2), abs(LOGGED)).move('w', imm(0xffff), abs(SCENE)).label('stay').b('ra', 'stay');
  const take = (): Asm68k => a.move('l', post(0), d(1)).move('l', d(1), an(1)).move('l', post(0), d(2));
  const loop = (name: string, body: () => void): void => {
    a.label(`${name}_loop`);
    body();
    a.subq('l', 1, d(2)).b('ne', `${name}_loop`).b('ra', 'next');
  };
  a.label('w'); take(); loop('w', () => a.move('w', post(0), post(1)));
  a.label('b'); take(); loop('b', () => a.move('w', post(0), d(3)).move('b', d(3), ind(1)).addq('l', 2, an(1)));
  a.label('p'); take(); loop('p', () => a.move('w', post(0), d(3)).move('b', d(3), ind(1)));
  a.label('fill'); take(); a.move('w', post(0), d(3)).move('w', post(0), d(4)).move('w', post(0), d(5));
  // The next number is this one times 25173 and 13849 more; a word is the sum of the product's halves.
  loop('fill', () => a.dcw(0xc6fc, 25173).move('l', d(3), d(6)).swap(6).add('w', d(3), 6).and('w', d(4), 6).or('w', d(5), 6).move('w', d(6), post(1))
    .addi('w', 13849, d(3)));
  a.label('r'); take(); loop('r', () => a.move('w', post(1), post(2)));
  a.label('s'); take(); loop('s', () => a.moveq(0, 3).move('b', ind(1), d(3)).addq('l', 2, an(1)).move('w', d(3), post(2)));
  a.label('t'); take(); loop('t', () => a.moveq(0, 3).move('b', ind(1), d(3)).move('w', d(3), post(2)));
  const pictures = (name: string): void => {
    a.label(`${name}_loop`).label(`${name}_on`).btst(4, abs(GPIP)).b('eq', `${name}_on`).label(`${name}_off`).btst(4, abs(GPIP)).b('ne', `${name}_off`);
    a.subq('w', 1, d(2)).b('ne', `${name}_loop`).b('ra', 'next');
  };
  a.label('wait').move('w', post(0), d(2)); pictures('wait');
  a.label('show').addq('w', 1, d(7)).move('w', d(7), abs(SCENE)).move('w', imm(8), d(2)); pictures('show');
  const rom = new Uint8Array(0x20000);
  rom.set(a.bytes(), 0x10000);
  return rom;
}

export function program(steps: readonly Step[]): Uint8Array {
  const words: number[] = [];
  const long = (n: number): number => words.push(n >>> 16, n & 0xffff);
  for (const s of steps) {
    if (s === 'show') { words.push(OPS.show); continue; }
    const op = s[0];
    words.push(OPS[op]);
    if (op === 'wait') { words.push(s[1]); continue; }
    const rest = s.slice(2) as number[];
    long(s[1]);
    if (op === 'w' || op === 'b' || op === 'p') { long(rest.length); words.push(...rest); } else { long(rest[0]!); words.push(...rest.slice(1)); }
  }
  words.push(OPS.end);
  if (words.length > 0x60000) throw new Error('the program is longer than the characters\' ROM');
  const rom = new Uint8Array(0xc0000);
  words.forEach((w, i) => { rom[2 * i] = (w >> 8) & 255; rom[2 * i + 1] = w & 255; });
  return rom;
}
