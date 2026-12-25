// The MSM6258 (machines/msm6258) against MAME's (src/devices/sound/okim6258.cpp, BSD-3-Clause), at revision MAME_REVISION,
// from which the description is derived. The corpus is UGM's own: the runs below (commands and bytes of speech), each with
// the SHA-256 of what MAME's code gives for it, driven by test/msm6258-oracle.cpp: each sample while the chip plays, 16-bit
// little-endian. MAME's chip is set to give its 12 bits, of which the 10 upper ones are taken, as machines/msm6258's
// converter has them: when it is set to 10 bits, MAME cuts loud speech off at a quarter of the 12 bits' range.
// test/msm6258.test.ts compiles MAME's file at that revision (fetched at test time, never stored here) and requires that it
// gives exactly these hashes. The check runs each run on the WebAssembly tier (the other tiers agree with it by the
// machine's tier agreement check, checks/tiers.ts), at each of the chip's three rates. The unit of the result is one run at
// one rate.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';

export const MAME_REVISION = 'mame0270';
export const FILES = ['machines/msm6258/msm6258.ugm'];

export type Command = { command: number } | { data: number };
const STOP: Command = { command: 1 }, PLAY: Command = { command: 2 };

function random(seed: number): () => number {
  let x = seed;
  return () => {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    return x & 0xff;
  };
}
const speech = (count: number, of: (k: number) => number): Command[] => Array.from({ length: count }, (_, k) => ({ data: of(k) }));

export const RUNS: [string, Command[]][] = [
  ['every byte twice', [PLAY, ...speech(512, (k) => k & 0xff)]],
  ['random bytes', [PLAY, ...speech(1000, random(1))]],
  ['the largest steps up and down, to both ends of the range', [PLAY, ...speech(40, () => 0x77), ...speech(40, () => 0xff), ...speech(40, () => 0x07), ...speech(40, () => 0x8f), ...speech(40, () => 0x00)]],
  ['the playing stopped and started again', [1, 2, 3].flatMap((seed) => [PLAY, ...speech(100, random(seed)), STOP])],
];

// The SHA-256 of MAME's bytes for each run, in the order of RUNS.
export const MAME_HEARD: string[] = [
  '5b4e65fde689a1c2b2112ca4630239af7ceca4c688130857d60f83531c2bc1dd',
  '4c04d002a4ed809e254de76acc1a6742861b1e62c0b59af8c0db4e1a9d9142d1',
  '0c8f281eca88a011344143e5bc2e705990aa4d0eab8ce05b9bd3914dedc23e3c',
  '15881aac46488390c9de2e9e6c7da243277bf018ec8b00806be3e1096e928f34',
];

const CLOCKS = [1024, 768, 512]; // the clocks of a sample at rate 0, 1 and 2

// What the chip gives for a run at a rate, in the bytes that test/msm6258-oracle.cpp writes; empty when it makes a sample
// at another time than the rate says.
export function heard(s: Session, commands: Command[], rate: number): Uint8Array {
  const out: number[] = [];
  const m = s.machine;
  const [sound, sampled] = ['sound', 'sampled'].map((name) => m.signalSlot(name));
  s.setInput('clock', 1n);
  s.setInput('rate', BigInt(rate));
  const write = (data: number, byte: number): void => {
    s.setInput('clock', 0n);
    s.setInput('data', BigInt(data));
    s.setInput('din', BigInt(byte));
    s.setInput('wr', 1n);
    s.run(1);
    s.setInput('wr', 0n);
    s.setInput('clock', 1n);
  };
  for (const c of commands) {
    if ('command' in c) { write(0, c.command); continue; }
    write(1, c.data);
    for (let k = 0; k < 2; k++) {
      s.run(CLOCKS[rate]! - 1);
      m.settle();
      if (m.signalNumber(sampled!) !== 1) return new Uint8Array(0);
      s.run(1);
      m.settle();
      const v = (m.signalNumber(sound!) << 22) >> 22;
      out.push(v & 0xff, (v >> 8) & 0xff);
    }
  }
  return Uint8Array.from(out);
}

export const msm6258Mame: Check = {
  id: 'msm6258-mame',
  machine: 'msm6258',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const design = elaborate(sources, 'msm6258');
    const items = RUNS.flatMap(([name, commands], k) => CLOCKS.map((clocks, rate): ItemResult => {
      const ok = sha256(heard(new Session(design, wasm), commands, rate)) === MAME_HEARD[k];
      return { id: `${name}, ${clocks} clocks a sample`, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['the samples differ from MAME\'s'] };
    }));
    return { check: 'msm6258-mame', unit: 'run', items };
  },
};
