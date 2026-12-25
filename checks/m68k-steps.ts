// Programs of steps for the computers with a 68000, which take the place of their start-up ROMs in the comparisons with
// other emulators: they write and read the devices' registers and the memories, and show a picture at each step 'show'.
// UGM's own work. A computer (Runner) says where the program's parts lie, how it is made ready and how it learns that a
// picture has begun, and may have steps of its own.

import { abs, an, Asm68k, d, imm, ind, post } from './asm68k.ts';

// ['w', at, words...] writes words, ['b', at, bytes...] bytes to every second address, ['p', at, bytes...] all bytes to one
// address; ['fill', at, words, seed, and, or] writes words that depend on the seed; ['r', at, words] and ['s', at, bytes]
// read words, or bytes of every second address, into the log; ['t', at, times, mask] a byte again and again, of which it
// logs the bits of the mask, or all where no mask is given; ['x', addresses...] reads a byte of each address and forgets it; ['until', at, mask, value]
// reads a byte again and again until its bits of the mask are the value; ['wait', pictures] waits until as many pictures
// have begun; 'show' gives the picture its number and shows it for 8 pictures.
export type BasicStep = ['w' | 'b' | 'p', number, ...number[]] | ['fill', number, number, number, number, number] | ['r' | 's', number, number]
  | ['t', number, number, number?] | ['x', ...number[]] | ['until', number, number, number] | ['wait', number] | 'show';
type AnyStep = BasicStep | [string, ...(number | undefined)[]];

export type Runner = {
  scene: number;    // where the RAM has the number of the picture that is shown, a word; FFFF at the end
  logged: number;   // where it has the address of the log's end, a long word
  log: number;      // where the log begins: what was read, a word each
  steps: number;    // where the steps lie in the ROM
  begin(a: Asm68k): void;                   // makes the computer ready
  picture(a: Asm68k, name: string): void;   // waits until the next picture begins; `name` begins its labels' names
  // The computer's own steps: how a step's numbers lie in the ROM, and the program for it, which ends with a branch to 'next'.
  // A0 points at the step's words and, after it, at the next step; A2 at the log's end; D7 has the picture's number.
  own?: Record<string, { words(numbers: number[]): number[]; code(a: Asm68k): void }>;
};

const BASIC = ['end', 'w', 'b', 'p', 'fill', 'r', 's', 't', 'x', 'until', 'wait', 'show'] as const;
const names = (m: Runner): string[] => [...BASIC, ...Object.keys(m.own ?? {})];
export const long = (n: number): number[] => [n >>> 16, n & 0xffff];

// Puts the program where `a` is, from the label 'start' on.
export function stepsCode(a: Asm68k, m: Runner): void {
  a.label('start').moveToSr(imm(0x2700));
  m.begin(a);
  a.lea(abs(m.steps), 0).lea(abs(m.log), 2).clr('w', abs(m.scene)).moveq(0, 7);
  a.label('next').move('w', post(0), d(0));
  names(m).forEach((op, i) => a.cmpi('w', i, d(0)).b('eq', op));
  a.label('end').move('l', an(2), abs(m.logged)).move('w', imm(0xffff), abs(m.scene)).label('stay').b('ra', 'stay');
  const loop = (name: string, body: () => void): void => {
    a.label(`${name}_loop`);
    body();
    a.subq('l', 1, d(2)).b('ne', `${name}_loop`).b('ra', 'next');
  };
  const place = (): Asm68k => a.move('l', post(0), d(1)).move('l', d(1), an(1));
  const take = (): Asm68k => place().move('l', post(0), d(2));
  a.label('w'); take(); loop('w', () => a.move('w', post(0), post(1)));
  a.label('b'); take(); loop('b', () => a.move('w', post(0), d(3)).move('b', d(3), ind(1)).addq('l', 2, an(1)));
  a.label('p'); take(); loop('p', () => a.move('w', post(0), d(3)).move('b', d(3), ind(1)));
  a.label('fill'); take(); a.move('w', post(0), d(3)).move('w', post(0), d(4)).move('w', post(0), d(5));
  // The next number is this one times 25173 and 13849 more; a word is the sum of the product's halves.
  loop('fill', () => a.dcw(0xc6fc, 25173).move('l', d(3), d(6)).swap(6).add('w', d(3), 6).and('w', d(4), 6).or('w', d(5), 6).move('w', d(6), post(1))
    .addi('w', 13849, d(3)));
  a.label('r'); take(); loop('r', () => a.move('w', post(1), post(2)));
  a.label('s'); take(); loop('s', () => a.moveq(0, 3).move('b', ind(1), d(3)).addq('l', 2, an(1)).move('w', d(3), post(2)));
  a.label('t'); take(); a.move('w', post(0), d(4));
  loop('t', () => a.moveq(0, 3).move('b', ind(1), d(3)).and('w', d(4), 3).move('w', d(3), post(2)));
  a.label('x').move('l', post(0), d(2)); loop('x', () => place().move('b', ind(1), d(3)));
  a.label('until'); place(); a.move('w', post(0), d(4)).move('w', post(0), d(5));
  a.label('until_loop').move('b', ind(1), d(3)).and('b', d(4), 3).cmp('b', d(5), 3).b('ne', 'until_loop').b('ra', 'next');
  const pictures = (name: string): void => {
    a.label(`${name}_loop`);
    m.picture(a, name);
    a.subq('w', 1, d(2)).b('ne', `${name}_loop`).b('ra', 'next');
  };
  a.label('wait').move('w', post(0), d(2)); pictures('wait');
  a.label('show').addq('w', 1, d(7)).move('w', d(7), abs(m.scene)).move('w', imm(8), d(2)); pictures('show');
  for (const [op, { code }] of Object.entries(m.own ?? {})) { a.label(op); code(a); }
}

// The steps as they lie in the ROM.
export function stepsBytes(m: Runner, steps: readonly AnyStep[]): Uint8Array {
  const words = steps.flatMap((s): number[] => {
    if (s === 'show') return [names(m).indexOf(s)];
    const [op, ...n] = s as [string, ...number[]];
    const [at, ...rest] = n as [number, ...number[]];
    const own = m.own?.[op];
    const data = own ? own.words(n)
      : op === 'x' ? [...long(n.length), ...n.flatMap(long)]
      : op === 'wait' ? n
      : op === 'until' ? [...long(at), ...rest]
      : op === 'w' || op === 'b' || op === 'p' ? [...long(at), ...long(rest.length), ...rest]
      : [...long(at), ...long(rest[0]!), ...(op === 't' ? [rest[1] ?? 0xff] : rest.slice(1))];
    return [names(m).indexOf(op), ...data];
  });
  return Uint8Array.from([...words, 0].flatMap((w) => [(w >> 8) & 255, w & 255]));
}

// How many words a basic step logs.
export const basicLogged = (s: AnyStep): number => (s !== 'show' && (s[0] === 'r' || s[0] === 's' || s[0] === 't') ? (s[2] as number) : 0);
