// UGM's own programs for the Macintosh, which take the place of its ROM: programs of steps (m68k-steps.ts), with steps of its
// own for the disk and the mouse.

import { abs, an, Asm68k, d, disp, imm, ind, post } from './asm68k.ts';
import { basicLogged, type BasicStep, long, type Runner, stepsBytes, stepsCode } from './m68k-steps.ts';

// ['track', bytes] logs that many bytes that the disk controller reads; ['sector', sector's code, bytes...] waits for a
// sector's address on the disk and writes bytes after it; ['mouse', times] logs the mouse's lines at each change of the
// first one of its X axis or its Y axis.
export type Step = BasicStep | ['track' | 'mouse', number] | ['sector', number, ...number[]];

export const SCENE = 0x1000;   // the number of the picture that is shown, a word; FFFF at the end
export const LOG = 0x10000;    // what was read, a word each
export const LOGGED = 0x1004;  // where the log ends
export const VIA = 0xefe1fe, IWM = 0xdfe1ff, SCC_READ = 0x9ffff8, SCC_WRITE = 0xbffff9;
export const via = (register: number): number => VIA + 512 * register;
export const iwm = (line: number): number => IWM + 512 * line;

const PROGRAM = 0x2000;        // where the steps begin in the ROM
const [Q6L, Q6H, Q7L, Q7H] = [12, 13, 14, 15].map((line) => disp(512 * line, 4)) as [ReturnType<typeof disp>, ReturnType<typeof disp>, ReturnType<typeof disp>, ReturnType<typeof disp>];

const RUNNER: Runner = {
  scene: SCENE,
  logged: LOGGED,
  log: LOG,
  steps: 0x400000 + PROGRAM,
  begin: (a) => {
    a.move('b', imm(0x7f), abs(via(3))).move('b', imm(0x4f), abs(via(15))).move('b', imm(0x87), abs(via(2))).move('b', imm(0x84), abs(via(0))).lea(abs(IWM), 4);
  },
  picture: (a, name) => { a.move('b', imm(2), abs(via(13))).label(`${name}_on`).btst(1, abs(via(13))).b('eq', `${name}_on`); },
  own: {
    track: { words: (n) => n, code: (a) => {
      a.move('w', post(0), d(2)).lea(Q6L, 1).moveq(0, 3);
      a.label('track_loop').move('b', ind(1), d(3)).b('pl', 'track_loop').move('w', d(3), post(2)).subq('w', 1, d(2)).b('ne', 'track_loop').b('ra', 'next');
    } },
    sector: { words: ([sector, ...bytes]) => [sector!, ...long(bytes.length), ...bytes], code: (a) => {
      // The sector's address: D5 AA 96, the cylinder, the sector, and five bytes more.
      const byte = (name: string): Asm68k => a.label(name).move('b', ind(1), d(3)).b('pl', name);
      a.move('w', post(0), d(4)).move('l', post(0), d(2)).lea(Q6L, 1).lea(ind(0), 3).move('l', d(2), d(1)).add('l', d(1), 1).add('l', an(0), 1).move('l', d(1), an(0));
      a.label('sector_seek');
      byte('sector_1').cmpi('b', 0xd5, d(3)).b('ne', 'sector_seek');
      byte('sector_2').cmpi('b', 0xaa, d(3)).b('ne', 'sector_seek');
      byte('sector_3').cmpi('b', 0x96, d(3)).b('ne', 'sector_seek');
      byte('sector_4');
      byte('sector_5').cmp('b', d(4), 3).b('ne', 'sector_seek').moveq(5, 5);
      byte('sector_6').subq('w', 1, d(5)).b('ne', 'sector_6');
      a.tst('b', Q6H).move('w', post(3), d(3)).move('b', d(3), Q7H).subq('l', 1, d(2));
      a.label('sector_loop').move('w', post(3), d(3)).label('sector_full').move('b', Q6L, d(5)).b('pl', 'sector_full').move('b', d(3), Q6H).subq('l', 1, d(2)).b('ne', 'sector_loop');
      a.label('sector_last').move('b', Q6L, d(5)).btst(6, d(5)).b('ne', 'sector_last').tst('b', Q7L).tst('b', Q6L).b('ra', 'next');
    } },
    mouse: { words: (n) => n, code: (a) => {
      // DCD of the serial chip's channels in bits 1 (A, the X axis) and 0 (B), and the 6522's bits 5 and 4.
      a.move('w', post(0), d(2)).b('sr', 'mouse_look').move('w', d(3), d(4));
      a.label('mouse_loop').b('sr', 'mouse_look').cmp('w', d(4), 3).b('eq', 'mouse_loop').move('w', d(3), d(4));
      a.move('b', abs(via(0)), d(5)).andi('w', 0x30, d(5)).or('w', d(3), 5).move('w', d(5), post(2)).subq('w', 1, d(2)).b('ne', 'mouse_loop').b('ra', 'next');
      a.label('mouse_look').moveq(0, 3).move('b', abs(SCC_READ + 2), d(5)).andi('w', 8, d(5)).lsr('w', 2, 5).move('w', d(5), d(3));
      a.move('b', abs(SCC_READ), d(5)).andi('w', 8, d(5)).lsr('w', 3, 5).or('w', d(5), 3).rts();
    } },
  },
};

export function rom(steps: readonly Step[]): Uint8Array {
  const a = new Asm68k(0x400000);
  a.dcl(0x8000, 'start');
  a.org(0x400400);
  stepsCode(a, RUNNER);
  const code = a.bytes(), data = stepsBytes(RUNNER, steps);
  if (code.length > PROGRAM) throw new Error('the program is longer than its place');
  const out = new Uint8Array(0x20000);
  if (PROGRAM + data.length > out.length) throw new Error('the steps are longer than the ROM');
  out.set(code);
  out.set(data, PROGRAM);
  return out;
}

// How many words a step logs.
export const logged = (s: Step): number => (s !== 'show' && (s[0] === 'track' || s[0] === 'mouse') ? s[1] : basicLogged(s));
