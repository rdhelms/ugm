// The SN76489 (machines/sn76489) against MAME's SN76496 family (src/devices/sound/sn76496.cpp, BSD-3-Clause, at
// revision MAME_REVISION), from which the description takes its variants' constants: the SN76489A (the component's
// defaults, MAME's sn76489a_device), Sega's PSG (machines/sn76489/sega-psg.ugm, MAME's segapsg_device) and the first
// SN76489 (as in machines/bbc-micro, MAME's sn76489_device). The corpus is
// UGM's own: the runs below (byte writes among runs of steps), each with the SHA-256 of what MAME's code gives for it,
// driven by test/sn76489-oracle.cpp: the output after each step, 16-bit little-endian two's complement.
// test/sn76489.test.ts compiles MAME's file at that revision (fetched at test time, never stored here) and requires
// that it gives exactly these hashes. The check runs each run on the WebAssembly tier, the fastest tier on it as
// measured (the other tiers agree with it by the machine's tier agreement check, checks/tiers.ts). The unit of the
// result is one run of one variant.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import type { Tier } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';

export const MAME_REVISION = 'mame0270';
export const FILES = ['machines/sn76489/sn76489.ugm', 'machines/sn76489/sega-psg.ugm'];

// A run: a byte written (as [byte]) or a run of steps (a count).
export type Command = [number] | number;

// The variants: MAME's device, and the root that describes it.
export const VARIANTS: { mame: string; root: string }[] = [
  { mame: 'sn76489a', root: 'sn76489' },
  { mame: 'segapsg', root: 'sega_psg' },
  { mame: 'sn76489', root: 'sn76489(FEEDBACK = 0x4000, TAP1 = 0x01, TAP2 = 0x02, NEGATE = 1)' },
];

const tone = (ch: number, period: number): Command[] => [[0x80 | (ch << 5) | (period & 0x0F)], [(period >> 4) & 0x3F]];
const volume = (ch: number, att: number): Command[] => [[0x90 | (ch << 5) | att]];

const SCENARIOS: [string, Command[]][] = [
  ['silence after every register is written', [400]],
  ['three tones at different periods and attenuations, then silenced', [
    ...tone(0, 0x0FE), ...volume(0, 0), ...tone(1, 0x1FC), ...volume(1, 4), ...tone(2, 0x3F9), ...volume(2, 9), ...volume(3, 15), 3000,
    ...volume(0, 15), ...volume(1, 15), ...volume(2, 15), 200]],
  ['periods 0, 1 and 0x3FF, and a period changed while its counter runs', [
    ...volume(1, 15), ...volume(2, 15), ...volume(3, 15), ...tone(0, 0), 2500, ...tone(0, 1), 40, ...tone(0, 0x3FF), 3000, ...tone(0, 5), 30]],
  ['writes of the second byte alone, to a tone and to the attenuations', [
    ...tone(0, 0x123), [0x2A], 300, [0x91], [0x07], 50, [0xF0], [0x03], 100]],
  ['the noise at each rate, periodic and white, at each attenuation', [
    ...volume(0, 15), ...volume(1, 15), ...volume(2, 15),
    ...[0, 1, 2, 3, 4, 5, 6].flatMap((c): Command[] => [[0xE0 | c], ...volume(3, c * 2), 2000])]],
  ['the noise driven by tone 2\'s period, tone 2 retuned while it runs, and the shift register reset by a write', [
    ...tone(2, 0x020), ...volume(2, 15), [0xE7], ...volume(3, 0), 3000, ...tone(2, 0x005), 1500, ...tone(2, 0), 2000, [0xE7], 500, [0xE3], 500]],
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

function fuzz(seed: number): Command[] {
  const int = random(seed);
  const out: Command[] = [];
  for (let i = 0; i < 300; i++) {
    for (let k = int(4); k >= 0; k--) out.push([int(256)]);
    out.push(int(80));
  }
  return out;
}

// Each run begins by writing every register (the tones' periods, the attenuations and the noise control), so that it
// starts from a state that the writes, not the power-on contents, define.
const SETUP: Command[] = [...tone(0, 0x100), ...volume(0, 15), ...tone(1, 0x100), ...volume(1, 15), ...tone(2, 0x100), ...volume(2, 15), [0xE4], ...volume(3, 15)];

// Every run of the corpus, by name.
export const RUNS: [string, Command[]][] = [
  ...SCENARIOS,
  ...[1, 2, 3, 4, 5, 6].map((seed): [string, Command[]] => [`random writes, seed ${seed}`, fuzz(seed)]),
].map(([name, commands]): [string, Command[]] => [name, [...SETUP, ...commands]]);

// The SHA-256 of MAME's bytes for each run, for each variant in the order of VARIANTS, in the order of RUNS.
export const MAME_HEARD: Record<string, string[]> = {
  sn76489a: [
    "67042dfda5683aead81b6055d19c4dba238341f9dd82f49c0e7cc0c19c5f10d1",
    "2292ad29abad94a4a88b644216d50531ceceba8033ee0fc213e235e4a06a2a94",
    "ba53d231a921fe312a4315f9550a0753aeddad1d8e7559018ee1201a8aab7f0a",
    "392045b0e7abb083aab94f44ab1dc3f23d8e95c19fb60f0e52d6a7956c83a09b",
    "8fba39d5623ae9b07b2e654d40dcba3407e88acc8cee88f20233bc318b33a963",
    "5583a531379af5ab58d09f89b0f00172b8ee7290a3f659ce182193d09ce295f6",
    "30edf164190d0bc1eb38eb2dcf5b3a6768aebe0b7322590ff3a9a0d0e5224d5b",
    "037854f6967c9bffd527e2dcba9cc153f414f5f8aeb7ce661c1fe322ed896f47",
    "dd02330424ec8f9f1df5b0a6c9a89bd56367724d4d07b9d28aa6ba82ab3f1ba7",
    "52e81a86e17b84a61057d217c625f45881563ccebf74cc8837ca620c28c3c768",
    "4d42f33d879d5ca79c9873c34f6ef115a2601a57b6898c162739aab7df5655c6",
    "cde69b0b7ffa843be98ab85516f08199721cc9fa5c7d4f2925cec2c5085d2f6a",
  ],
  segapsg: [
    "67042dfda5683aead81b6055d19c4dba238341f9dd82f49c0e7cc0c19c5f10d1",
    "62f747415a6f5666ca7dd5573749182e332499b0cad05931aec5e8f7e3835e25",
    "ba53d231a921fe312a4315f9550a0753aeddad1d8e7559018ee1201a8aab7f0a",
    "f5d1e51c88352e36ac6916a4491f59059dd0cfd33191ff869d39ab9e017dbc13",
    "80086f99a918274e5c058706300436a06a8f144a9fbccc31e4d3fc374f655c8b",
    "f4a20ebca4daeefd3e1e875764c027aad7854709d62000ed557aa2ef149a7487",
    "5970e67eccc4235952b5b468fc177138bf5528647ed8f9e4f9cbf71117a6a64d",
    "1104a3daeb624131cfea0b439cd21d554107947340c2a2407ce012032cedcc3a",
    "a03ebb41c9a51c995c588f12eabdaaabe46db6456d27b8d07f4f2241f2bffa03",
    "37e6c12f9467e9c8dee955d1038654da1984e33358f737933034b01d40a394fb",
    "73a8663544a07284c42a94ff5ff75c721d5243540f3c96039deeeeb718869af1",
    "cf1959933ce2182eb2066af800dbefecad04e99ed7165a654822584e3f9f4acd",
  ],
  sn76489: [
    "67042dfda5683aead81b6055d19c4dba238341f9dd82f49c0e7cc0c19c5f10d1",
    "62f747415a6f5666ca7dd5573749182e332499b0cad05931aec5e8f7e3835e25",
    "ba53d231a921fe312a4315f9550a0753aeddad1d8e7559018ee1201a8aab7f0a",
    "2b53b64a5ebecab815fb2afc863471645f6ff7af6dad8789ef2e17375f0c9000",
    "be674afa0f7ef78d0ebc121a2b3fde386e5eceb6997cf371471347fbd058d93e",
    "2e89dc623537010f8232e9dc84c47c0175a24a38a985830db6a66e596eecb2a4",
    "83791bad3278e3930b6567556c557e4af371993f6da603c64feb39dc6dc6437e",
    "1104a3daeb624131cfea0b439cd21d554107947340c2a2407ce012032cedcc3a",
    "a03ebb41c9a51c995c588f12eabdaaabe46db6456d27b8d07f4f2241f2bffa03",
    "aaf6aa67e260dfcc39a8bbe572665f144e548b1d2cd4b295e4f080f758334afc",
    "56e5df383f4af9aa40941e3a88cc55c2bb8d9b0a81cff93d1e6890f831c7d8a7",
    "11ab306c724e4aa018dd9d82395489c9aeb32f65043bab2060dfcac0ec07a211",
  ],
};

// What the chip gives for a run, in the bytes test/sn76489-oracle.cpp writes: a write takes one tick without a clock
// cycle; a step is 16 ticks with one, after which the output is taken.
export function heard(s: Session, commands: Command[]): Uint8Array {
  const out: number[] = [];
  for (const c of commands) {
    if (typeof c !== 'number') {
      s.setInput('clock', 0n);
      s.setInput('din', BigInt(c[0]));
      s.setInput('wr', 1n);
      s.run(1);
      s.setInput('wr', 0n);
      continue;
    }
    s.setInput('clock', 1n);
    for (let i = 0; i < c; i++) {
      s.run(16);
      s.machine.settle();
      const level = Number(s.machine.signal('level'));
      out.push(level & 0xFF, (level >> 8) & 0xFF);
    }
  }
  return Uint8Array.from(out);
}

async function runAll(env: CheckEnv, tier: Tier): Promise<ItemResult[]> {
  const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
  const items: ItemResult[] = [];
  for (const v of VARIANTS) {
    const design = elaborate(sources, v.root);
    RUNS.forEach(([name, commands], k) => {
      const ok = sha256(heard(new Session(design, tier), commands)) === MAME_HEARD[v.mame][k];
      items.push({ id: `${v.mame}: ${name}`, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['the output differs from MAME\'s'] });
    });
  }
  return items;
}

const tierCheck = (id: string, tier: Tier): Check => ({
  id,
  machine: 'sn76489',
  async run(env: CheckEnv): Promise<CheckResult> {
    return { check: id, unit: 'run', items: await runAll(env, tier) };
  },
});

export const sn76489Mame = tierCheck('sn76489-mame', wasm);
