// The 6532 (machines/mos6532) against MAME's 6532 (src/devices/machine/mos6530.cpp, BSD-3-Clause, at revision
// MAME_REVISION). The corpus is UGM's own: runs of generated cycles of the chip's clock, each with the SHA-256 of what
// MAME's code gives for it, driven by test/mos6532-oracle.cpp: each byte read, and at chosen moments the IRQ pin and
// the two ports' outputs. test/mos6532.test.ts compiles MAME's file at that revision (fetched at test time, never stored
// here) and requires that it gives exactly these hashes. The check runs each run on the compiled tier (the other tiers
// agree with it by the machine's tier agreement check, checks/tiers.ts). The unit of the result is one run.
//
// A cycle has at most one access. MAME counts time: a cycle's time is its count of cycles before it, and the timer's
// interrupt comes at the start of the cycle in which the timer first reads FFh. The pins of port A change only between
// cycles, at most once between two, and not between a cycle that writes port A's data or direction (which changes the
// pins at its end) and the next; a pin that the chip drives shows what it drives. A run starts by writing the
// timer, whose state at power-on MAME and UGM's description both leave to their own choice.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { compiled } from '../src/compile.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';

export const MAME_REVISION = 'mame0270';
export const FILES = ['machines/mos6532/mos6532.ugm'];

// A cycle with a read (['r', rs, address]) or a write (['w', rs, address, byte]) or none ('.'); between cycles, port
// A's or port B's pins where the chip does not drive them (['a' | 'b', byte]), or the IRQ pin and the ports' outputs
// taken ('q').
export type Command = ['r', number, number] | ['w', number, number, number] | ['a' | 'b', number] | '.' | 'q';

// xorshift32, so that the runs are the same on every host.
function random(seed: number): (n: number) => number {
  let x = seed >>> 0 || 1;
  return (n) => {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    return x % n;
  };
}

// A run of `cycles` cycles: most without an access, so that the timer runs; reads of the timer and of the flags at
// each of their addresses; writes of the timer (mostly small values, so that it often runs out) and of the edge
// detector; writes and reads of the ports' data and directions, and of the RAM; and between cycles, changes of the
// ports' pins and the outputs taken.
export function runOf(seed: number, cycles: number): Command[] {
  const int = random(seed);
  const out: Command[] = [['w', 0, 0x14 + int(4), 1 + int(8)]];
  let n = 1;
  let between = false; // whether port A's pins changed since the last cycle began
  while (n < cycles) {
    const k = int(100);
    let cycle: Command | null = null;
    if (k < 40) cycle = '.';
    else if (k < 52) cycle = ['r', 0, [0x04, 0x06, 0x0C, 0x0E, 0x14, 0x16, 0x1C, 0x1E][int(8)]];
    else if (k < 58) cycle = ['r', 0, [0x05, 0x07, 0x0D, 0x0F, 0x15, 0x17, 0x1D, 0x1F][int(8)]];
    else if (k < 61) cycle = ['w', 0, 0x14 + int(4) + 8 * int(2), int(4) === 0 ? int(256) : int(12)];
    else if (k < 63) cycle = ['w', 0, 0x04 + int(4) + 8 * int(2), int(256)];
    else if (k < 68) cycle = ['w', 0, int(4) + 8 * int(4), int(256)];
    else if (k < 73) cycle = ['r', 0, int(4) + 8 * int(4)];
    else if (k < 78) cycle = ['w', 1, int(128), int(256)];
    else if (k < 83) cycle = ['r', 1, int(128)];
    else if (k < 91) {
      if (!between) { out.push(['a', int(256)]); between = true; }
    } else if (k < 94) out.push(['b', int(256)]);
    else out.push('q');
    if (cycle !== null) {
      out.push(cycle);
      n++;
      // A write of port A's data or direction changes its pins at the cycle's end: they change no more before a cycle.
      between = cycle !== '.' && cycle[0] === 'w' && cycle[1] === 0 && (cycle[2] & 0x06) === 0;
    }
  }
  out.push('q');
  return out;
}

export const RUNS: [string, number, number][] = [1, 2, 3, 4, 5, 6, 7, 8].map((seed) => [`run ${seed}`, seed, 20000]);

// The SHA-256 of MAME's bytes for each run, in the order of RUNS.
export const MAME_SEEN: string[] = [
  '2772eacd8a81b8f3a462ed3c467e9aab1b3e7661e0ac054fb92c248a1d94c7dc',
  '37c29acdb9c7fa9e951fa7d1ed8bf27c7c46efb1504250e9a0884cce9fb777c5',
  '3891ac3a57d589d6135482b752aa6bb1786493f58ef3e2e001d3b6fb9ca82c8b',
  '9328502ffb88de630c717c2b810701c907bf53fc81e8ea6ad670b2e2faeda35b',
  '51d756942cbe41c4c4acb99801bac995a497737999d7c3904ad069d95ff0d923',
  '9db7705c80c1c8d0ca99eec208b0c67e29bbc321eb59e1c459bb43286495c655',
  '1650838abdba70eeed5de3cdb6292f0ec87c34968af3744dff2c7da82ccb01af',
  'bacea77dfe09634c7ffeb14dafe5ade4eff89873d8c143a6b680ad5f2e7cb7e3',
];

// What UGM's chip gives for a run, in the bytes test/mos6532-oracle.cpp writes: a cycle is one tick with
// clock_enable 1. Port A's pins are, on each bit, what the chip drives where it drives it, else the pins given.
export function seen(s: Session, run: Command[]): Uint8Array {
  const m = s.machine;
  const out: number[] = [];
  let a = 0xFF;
  let b = 0xFF;
  const pins = (): void => {
    m.settle();
    const oe = Number(m.signal('pa_oe'));
    s.setInput('pa_in', BigInt((Number(m.signal('pa')) & oe) | (a & ~oe & 0xFF)));
    s.setInput('pb_in', BigInt(b));
    m.settle();
  };
  s.setInput('clock_enable', 1n);
  for (const c of run) {
    if (c === 'q') {
      pins();
      const port = (data: string, oe: string): number => (Number(m.signal(data)) & Number(m.signal(oe))) | (~Number(m.signal(oe)) & 0xFF);
      out.push(Number(m.signal('irq')), port('pa', 'pa_oe'), port('pb', 'pb_oe'));
      continue;
    }
    if (c === '.') {
      s.setInput('cs', 0n);
      pins();
      s.run(1);
      continue;
    }
    if (c[0] === 'a') { a = c[1]; continue; }
    if (c[0] === 'b') { b = c[1]; continue; }
    const [kind, rs, address, data] = c as ['r' | 'w', number, number, number?];
    s.setInput('cs', 1n);
    s.setInput('rs', BigInt(rs));
    s.setInput('addr', BigInt(address));
    s.setInput('rw', kind === 'r' ? 1n : 0n);
    s.setInput('din', BigInt(data ?? 0));
    pins();
    if (kind === 'r') out.push(Number(m.signal('dout')));
    s.run(1);
  }
  return Uint8Array.from(out);
}

export const mos6532Mame: Check = {
  id: 'mos6532-mame',
  machine: 'mos6532',
  async run(env: CheckEnv): Promise<CheckResult> {
    const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'mos6532');
    const items: ItemResult[] = RUNS.map(([name, seed, cycles], k) => {
      const ok = sha256(seen(new Session(design, compiled), runOf(seed, cycles))) === MAME_SEEN[k];
      return { id: name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['the bytes differ from MAME\'s'] };
    });
    return { check: 'mos6532-mame', unit: 'run', items };
  },
};
