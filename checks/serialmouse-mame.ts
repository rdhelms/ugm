// The Microsoft serial mouse (machines/serialmouse) against MAME's (src/devices/bus/rs232/hlemouse.cpp,
// hle_msft_mouse_device, with MAME's serial interface, src/emu/diserial.cpp; BSD-3-Clause), at revision MAME_REVISION.
// The corpus is UGM's own: the runs below (DTR and RTS set, the mouse moved and its buttons pressed and released,
// each while the mouse sends nothing), each with the SHA-256 of what MAME's code gives for it, driven by
// test/serialmouse-oracle.cpp: a line for each character that the mouse sends on its TxD line. test/serialmouse-mame.test.ts
// compiles MAME's files at that revision (fetched at test time, never stored here) and requires that they give exactly
// these hashes.
//
// The characters are compared as a sequence, not bit by bit in time: MAME's serial interface sends each character
// with three marking bits after it and starts a character half a bit after the one before has ended, which UGM's
// description, from the protocol (one stop bit), does not. So each change of the inputs is made while the mouse sends
// nothing, and a change of X or Y between two of them is within -2047..2047 (MAME counts the motion in 12 bits). The
// check runs each run on the WebAssembly tier (the other tiers agree with it by the machine's tier agreement check,
// checks/tiers.ts). The unit of the result is one run.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import type { Tier } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';

export const MAME_REVISION = 'mame0270';
export const FILES = ['machines/serialmouse/serialmouse.ugm'];

// A command: DTR and RTS set (['p', dtr, rts], 1 asserted), the mouse's X and Y counts (16 bits, of which MAME takes
// the low 12) and buttons set (['m', x, y, buttons]: bit 0 the left button, bit 1 the right, 1 while held), or time
// run until the mouse sends nothing (['w']).
export type Command = ['p', number, number] | ['m', number, number, number] | ['w'];

const on: Command[] = [['p', 1, 1], ['w']];
const move = (x: number, y: number, b = 0): Command[] => [['m', x & 0xFFFF, y & 0xFFFF, b], ['w']];

const SCENARIOS: [string, Command[]][] = [
  ['power from DTR and RTS: nothing with one of them, then M once both are asserted, and M again each time one is dropped and asserted again', [
    ['w'], ['p', 1, 0], ['w'], ['p', 0, 1], ['w'], ['p', 1, 1], ['w'], ['p', 1, 0], ['w'], ['p', 1, 1], ['w'], ['p', 0, 1], ['w'], ['p', 1, 1], ['w'],
    ['p', 0, 0], ['w'], ['p', 1, 1], ['w']]],
  ['small motions on each axis in each direction, and each button pressed and released', [
    ...on, ...move(1, 0), ...move(1, 1), ...move(0, 1), ...move(-5, 1), ...move(-5, -9), ...move(58, -9), ...move(58, 54),
    ...move(58, 54, 1), ...move(58, 54, 3), ...move(58, 54, 2), ...move(58, 54, 0), ...move(60, 50, 1), ...move(60, 50, 1), ...move(0, 0, 0)]],
  ['motions beyond -128..127, sent in the reports that follow', [
    ...on, ...move(127, 0), ...move(255, -128), ...move(-1, -129), ...move(1999, 0), ...move(1999, 2046), ...move(-48, 0, 1), ...move(-48, -2000, 2)]],
  ['the counts wrap: motion across 0 and across the ends of the counts', [
    ...on, ...move(0xFFFD, 0xFFFD), ...move(0x0004, 0x0004), ...move(0xFFF0, 0x07F0), ...move(0x0010, 0x0FE0), ...move(0x0800, 0x1005),
    ...move(0x0FF0, 0x0FFF), ...move(0x1010, 0x0800), ...move(0x1800, 0x0001), ...move(0x1FFF, 0xF802)]],
  ['motion and buttons while the mouse has no power are forgotten when the power comes', [
    ...on, ['p', 1, 0], ['w'], ...move(100, -100, 3), ['p', 1, 1], ['w'], ...move(100, -100, 0), ...move(90, -90, 0),
    ['p', 0, 1], ['w'], ...move(500, 500, 1), ['p', 1, 1], ['w'], ...move(501, 500, 1)]],
];

// xorshift32, so that the random runs are the same on every host.
function random(seed: number): (n: number) => number {
  let x = seed >>> 0 || 1;
  return (n) => {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    return x % n;
  };
}

// Random use: motions mostly small and now and then large (up to 2047 a command), buttons pressed and released at
// random, and now and then DTR or RTS dropped, then both asserted again.
function fuzz(seed: number): Command[] {
  const int = random(seed);
  let x = int(0x10000), y = int(0x10000), b = 0;
  const out: Command[] = [['m', x, y, b], ...on];
  for (let i = 0; i < 80; i++) {
    const big = int(6) === 0;
    const step = (): number => (big ? int(4095) - 2047 : int(41) - 20);
    if (int(3) !== 0) x = (x + step()) & 0xFFFF;
    if (int(3) !== 0) y = (y + step()) & 0xFFFF;
    if (int(4) === 0) b = int(4);
    out.push(['m', x, y, b], ['w']);
    if (int(12) === 0) {
      const drop = int(3);
      out.push(['p', drop === 0 ? 1 : 0, drop === 2 ? 1 : 0], ['w']);
      if (int(2) === 0) {
        x = (x + step()) & 0xFFFF;
        out.push(['m', x, y, b]);
      }
      out.push(['p', 1, 1], ['w']);
    }
  }
  return out;
}

// Every run of the corpus, by name.
export const RUNS: [string, Command[]][] = [
  ...SCENARIOS,
  ...[1, 2, 3, 4].map((seed): [string, Command[]] => [`random use, seed ${seed}`, fuzz(seed)]),
];

// The SHA-256 of MAME's lines for each run, in the order of RUNS.
export const MAME_SAW: string[] = [
  "9dabd5c59564531e3ed3a2d7fbe97545cc09f200446314206f5ef8c8dd2dbdb6",
  "017b34d5f028212b48a68b952e888a24159b5b81f570d7c65504a6f13461dc22",
  "448c013f298e44903518355325aae94f310e526d8ec1ea72906a7c1002b10c49",
  "6662743e02ae64557db4e58cad6bb4f566b7bd95cf96f39343c410df0cfdbc03",
  "d88207193eff737adea6fda592566b281d7dcaaadd9185024b589a58fb4e9f98",
  "4b732934fdd7dbea0ac7686e69b03d84d8bb5df6f47103ef9d6427f3559c3966",
  "7a69234d982236010b8dfb886e19c7460ede17b0d753165fa6b5950613182c7f",
  "050f8eae3d4ec60625d03570891e12accba9fd715392d9289775c1750a674ce1",
  "46bca9227f41c0d0699dcd580b6cc9570dd7f3802556a194c6fb38ebab1ff8e1",
];

const TICKS = 4772727; // the description's default TICKS: ticks in a second
const BIT = TICKS / 1200;

// What the mouse sends in a run, in the lines that test/serialmouse-oracle.cpp writes. The description times its
// bits from the tick in which its power comes, so the check reads its TxD line in the middle of each bit from then
// on, and decodes it as the driver decodes MAME's: a start bit (0), 7 data bits, low bit first, then a mark. Time runs
// until the line has marked for 12 bits with no character begun.
export function seen(s: Session, commands: Command[]): string {
  const out: string[] = [];
  const m = s.machine;
  let dtr = 0, rts = 0;
  let origin = -1; // the tick in which the power came; -1 while the mouse has none
  let k = 0; // the bits since then that have been read
  let bits = -1, ch = 0;
  const txd = (): number => {
    m.settle();
    return Number(m.signal('txd'));
  };
  // Reads the next bit, in its middle; false when the line has marked for 12 bits and no character is under way.
  let marks = 0;
  const nextBit = (): void => {
    s.run(origin + 1 + Math.floor((k + 0.5) * BIT) - s.tick);
    k++;
    const state = txd();
    if (bits < 0) {
      if (state === 0) { bits = 0; ch = 0; marks = 0; } else marks++;
    } else if (bits < 7) {
      ch |= state << bits;
      bits++;
    } else {
      if (state === 1) out.push(`b ${ch.toString(16).padStart(2, '0')}`);
      bits = -1;
    }
  };
  for (const c of commands) {
    if (c[0] === 'p') {
      const was = dtr && rts;
      [dtr, rts] = [c[1], c[2]];
      s.setInput('dtr', BigInt(dtr));
      s.setInput('rts', BigInt(rts));
      if (!was && dtr && rts) {
        origin = s.tick;
        k = 0;
        bits = -1;
      } else if (!(dtr && rts)) origin = -1;
    } else if (c[0] === 'm') {
      s.setInput('move_x', BigInt(c[1]));
      s.setInput('move_y', BigInt(c[2]));
      s.setInput('buttons', BigInt(c[3]));
    } else if (origin < 0) {
      s.run(Math.round(12 * BIT));
    } else {
      marks = 0;
      while (bits >= 0 || marks < 12) nextBit();
    }
  }
  return out.map((l) => `${l}\n`).join('');
}

async function runAll(env: CheckEnv, tier: Tier): Promise<ItemResult[]> {
  const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
  const design = elaborate(sources, 'ms_serial_mouse');
  return RUNS.map(([name, commands], k) => {
    const ok = sha256(new TextEncoder().encode(seen(new Session(design, tier), commands))) === MAME_SAW[k];
    return { id: name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['the characters differ from MAME\'s'] };
  });
}

export const serialmouseMame: Check = {
  id: 'serialmouse-mame',
  machine: 'serialmouse',
  async run(env: CheckEnv): Promise<CheckResult> {
    return { check: 'serialmouse-mame', unit: 'run', items: await runAll(env, wasm) };
  },
};
