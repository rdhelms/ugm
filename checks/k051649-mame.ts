// The 051649 (machines/k051649) against MAME's (src/devices/sound/k051649.cpp, BSD-3-Clause), at revision MAME_REVISION, from
// which the description is derived. The corpus is UGM's own: the runs below (writes and reads, and runs of clocks), each
// with the SHA-256 of what MAME's code gives for it, driven by test/k051649-oracle.cpp: the bytes read, and the output of
// each clock, 16-bit little-endian. test/k051649.test.ts compiles MAME's file at that revision (fetched at test time, never
// stored here) and requires that it gives exactly these hashes. The unit of the result is one run.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';

export const MAME_REVISION = 'mame0270';
export const FILES = ['machines/k051649/k051649.ugm'];

// A command: a byte written to an address, a read of an address, or a count of clocks.
export type Command = [number, number] | ['r', number] | number;

// Accesses from a sequence (a 32-bit xorshift), with short runs of clocks between them. `tests`: the values that the test
// register is given.
function run(seed: number, tests: number[]): Command[] {
  let x = seed;
  const next = (n: number): number => {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    return x % n;
  };
  const out: Command[] = Array.from({ length: 128 }, (_, k): Command => [k, next(256)]);
  for (let k = 0; k < 5; k++) out.push([0x80 + 2 * k, next(256)], [0x81 + 2 * k, next(3) === 0 ? next(16) : 0], [0x8a + k, 1 + next(15)]);
  out.push([0x8f, 0x1f], 9000);
  for (let k = 0; k < 900; k++) {
    const kind = next(12);
    const mirror = next(2) * 0x10;
    if (kind < 3) out.push([next(128), next(256)]);
    else if (kind < 5) out.push(['r', next(128)]);
    else if (kind < 8) out.push([0x80 + mirror + 2 * next(5), next(4) === 0 ? next(16) : next(256)]);
    else if (kind === 8) out.push([0x81 + mirror + 2 * next(5), next(4) === 0 ? next(256) : 0x10]);
    else if (kind === 9) out.push([0x8a + mirror + next(5), next(256)]);
    else if (kind === 10) out.push([0x8f + mirror, next(3) === 0 ? next(256) : 0xff]);
    else if (tests.length > 0) out.push([0xe0 + next(32), tests[next(tests.length)]]);
    if (tests.length > 3 && next(60) === 0) out.push(['r', 0xe0 + next(32)]);
    out.push(next(400));
  }
  return out;
}

// Every run of the corpus, by name.
export const RUNS: [string, Command[]][] = [
  ['sounds of the five channels', run(1, [])],
  ['the same from another sequence', run(2, [])],
  ['a period of 4095, and periods under 9', [
    ...Array.from({ length: 64 }, (_, k): Command => [k, 4 * k]), [0x8a, 15], [0x8b, 9], [0x8f, 3], [0x80, 255], [0x81, 15], [0x82, 8], 30000, [0x82, 9], 500, [0x82, 0], 500]],
  ['with the test register\'s bit 5', run(3, [0x20, 0, 0x1f])],
  ['with the test register\'s bits 6 and 7', run(4, [0x40, 0x80, 0xc0, 0, 0])],
];

// The SHA-256 of MAME's bytes for each run, in the order of RUNS.
export const MAME_HEARD: string[] = [
  'c79b3e09378aa3e515fa3e1e3d49b7674c8ab007f8ca0fbea6765bf7eed7ddce',
  '24f06103ee7225afe8252f7b4b4476cec4d00c5b30fcc93d4b511db1c303b60e',
  'e342b0b817ec68697bf347a634fdb5620d82a196037e02aff7d6dac32ab5e86d',
  'af598d4c78448e53357db56bf13f3eba1811c60fad6f2e88e1bdf9b80ed0f464',
  'bfba1024d8d600525ae63fa7f6316a03c645368c2971b84143a528c54db890f8',
];

// What the chip gives for a run, in the bytes that test/k051649-oracle.cpp writes.
export function heard(s: Session, commands: Command[]): Uint8Array {
  const out: number[] = [];
  const clock = (): void => {
    s.run(1);
    s.machine.settle();
    const v = Number(BigInt.asIntN(11, s.machine.signal('level')));
    out.push(v & 0xff, (v >> 8) & 0xff);
  };
  for (const c of commands) {
    if (typeof c === 'number') {
      for (let k = 0; k < c; k++) clock();
      continue;
    }
    const reads = c[0] === 'r';
    s.setInput('addr', BigInt(reads ? c[1] : c[0]));
    s.setInput('din', BigInt(c[1]));
    s.setInput(reads ? 'rd' : 'wr', 1n);
    if (reads) {
      s.machine.settle();
      out.push(Number(s.machine.signal('dout')));
    }
    clock();
    s.setInput(reads ? 'rd' : 'wr', 0n);
  }
  return Uint8Array.from(out);
}

export const k051649Mame: Check = {
  id: 'k051649-mame',
  machine: 'k051649',
  async run(env: CheckEnv): Promise<CheckResult> {
    const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'k051649');
    const items = RUNS.map(([name, commands], k): ItemResult => {
      const ok = sha256(heard(new Session(design, wasm), commands)) === MAME_HEARD[k];
      return { id: name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['the bytes differ from MAME\'s'] };
    });
    return { check: 'k051649-mame', unit: 'run', items };
  },
};
