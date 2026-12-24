// The AY-3-8910 (machines/ay38910) against MAME's AY-3-8910 (src/devices/sound/ay8910.cpp, BSD-3-Clause), at revision
// MAME_REVISION, from which the description is derived. The corpus is UGM's own: the runs below (writes to the
// address latch and to the registers, reads, and runs of steps), each with the SHA-256 of what MAME's code gives for
// it, driven by test/ay38910-oracle.cpp: each byte read, and after each step the three outputs' volumes, each
// 16-bit little-endian. test/ay38910.test.ts compiles MAME's file at that revision (fetched at test time, never stored
// here) and requires that it gives exactly these hashes. The runs read no port register (14, 15): MAME's read of a
// port gives the pins, whatever the port's direction, and replaces the port's latch with them, which the description
// does not follow. The check runs each run on the WebAssembly tier (the other tiers agree with it by the machine's
// tier agreement check, checks/tiers.ts). The unit of the result is one run.
//
// The YM2149 (machines/ym2149: machines/ay38910 with YM = 1) is checked against MAME's ym2149_device in the same file,
// on the same runs, each with the SHA-256 of what MAME's code gives for it (MAME_HEARD_YM, which the driver gives when
// built with UGM_YM2149 defined). The AY-3-8914 (machines/ay38914: machines/ay38910 with AY8914 = 1) is checked against
// MAME's ay8914_device in the same way, on the same runs with each register's number as the AY-3-8914 has it, and on a
// run of its own for the four envelope levels (RUNS_14, MAME_HEARD_14, UGM_AY8914).

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import type { Tier } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';

export const MAME_REVISION = 'mame0270';
export const FILES = ['machines/ay38910/ay38910.ugm'];
export const FILES_14 = ['machines/ay38914/ay38914.ugm', 'machines/ay38910/ay38910.ugm'];
export const FILES_YM = ['machines/ym2149/ym2149.ugm', 'machines/ay38910/ay38910.ugm'];

// A command: a byte written to the address latch (['a', byte]) or to the register addressed (['w', byte]), a read
// of the register addressed (['r']), or a run of steps (a count).
export type Command = ['a', number] | ['w', number] | ['r'] | number;

const set = (r: number, v: number): Command[] => [['a', r], ['w', v]];
const get = (r: number): Command[] => [['a', r], ['r']];
const tone = (ch: number, period: number): Command[] => [...set(2 * ch, period & 0xFF), ...set(2 * ch + 1, period >> 8)];

// Each run begins by writing every register but the ports', so that it starts from a state that the writes, not the
// power-on contents, define: the tones at period 0x100, the noise at period 1, everything off in the mixer, the
// levels 0, the envelope's period 1 and its shape 0.
const SETUP: Command[] = [...tone(0, 0x100), ...tone(1, 0x100), ...tone(2, 0x100), ...set(6, 1), ...set(7, 0x3F),
  ...set(8, 0), ...set(9, 0), ...set(10, 0), ...set(11, 1), ...set(12, 0), ...set(13, 0)];

const SCENARIOS: [string, Command[]][] = [
  ['silence after every register is written', [300]],
  ['three tones at different periods and levels, then silenced', [
    ...tone(0, 0x0FE), ...tone(1, 0x1FC), ...tone(2, 0x3F9), ...set(8, 15), ...set(9, 11), ...set(10, 6), ...set(7, 0x38), 3000,
    ...set(8, 0), ...set(9, 0), ...set(10, 0), 200]],
  ['periods 0, 1 and 0xFFF, and a period lowered below the count', [
    ...set(8, 15), ...set(7, 0x3E), ...tone(0, 0), 300, ...tone(0, 1), 40, ...tone(0, 0xFFF), 9000, ...tone(0, 0x3E8), 1500,
    ...tone(0, 7), 30, ...tone(0, 0x3E8), 600, ...tone(0, 3), 30, ...tone(0, 0x800), 1200, ...tone(0, 0x11), 30]],
  ['each fixed level on each channel, tones and mixer off', [
    ...Array.from({ length: 16 }, (_, l): Command[] => [...set(8, l), ...set(9, 15 - l), ...set(10, (l * 7) & 15), 3]).flat()]],
  ['the noise at several periods, alone and with tones, on each channel', [
    ...set(8, 15), ...set(9, 10), ...set(10, 5),
    ...[0, 1, 2, 7, 16, 31].flatMap((p): Command[] => [...set(6, p), ...set(7, 0x07), 1500, ...set(7, 0x30), 600, ...set(7, 0x28), 600])]],
  ['each envelope shape, at a short period, with a channel on the envelope and its tone gating it', [
    ...set(8, 0x10), ...set(9, 0x10), ...set(10, 0x1F), ...tone(1, 0x30), ...set(7, 0x3D), ...set(11, 3), ...set(12, 0),
    ...Array.from({ length: 16 }, (_, s): Command[] => [...set(13, s), 400]).flat()]],
  ['envelope period 0, and the shape rewritten partway through a cycle', [
    ...set(8, 0x10), ...set(7, 0x3F), ...set(11, 0), ...set(12, 0), ...set(13, 0x0A), 100, ...set(13, 0x0E), 7, ...set(13, 0x0E), 9,
    ...set(11, 0x40), ...set(12, 0x01), ...set(13, 0x08), 5000, ...set(13, 0x0C), 1700, ...set(12, 0), ...set(11, 2), 200]],
  ['reads of every register but the ports after writes of every bit, and the chip deselected by an address byte', [
    ...Array.from({ length: 14 }, (_, r): Command[] => [...set(r, 0xFF), ...get(r), ['r'], ...set(r, 0x5A), ...get(r)]).flat(),
    ['a', 0x18], ['r'], ['w', 0x00], ['a', 0x08], ['r'], ['a', 0xF3], ['w', 0x00], ['r'], ['a', 0x03], ['r'],
    ...set(8, 0x0F), ...set(7, 0x3F), 4, ['a', 0x48], ['w', 0x00], 4, ['a', 0x08], ['w', 0x03], 4]],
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

// Random writes: an address byte (now and then one that deselects the chip) and a data byte, a read now and then of
// a register that is not a port's, and short runs of steps; the envelope's period and the tones' coarse periods kept
// small often enough that their effects show within the run.
function fuzz(seed: number): Command[] {
  const int = random(seed);
  const out: Command[] = [];
  for (let i = 0; i < 400; i++) {
    for (let k = int(3); k >= 0; k--) {
      const r = int(14);
      out.push(['a', int(20) === 0 ? (1 + int(15)) << 4 | r : r]);
      const small = r === 1 || r === 3 || r === 5 || r === 12 ? int(4) === 0 ? int(256) : int(2) : int(256);
      out.push(['w', small]);
      if (int(6) === 0) out.push(['a', int(14)], ['r']);
    }
    out.push(int(120));
  }
  return out;
}

// Every run of the corpus, by name.
export const RUNS: [string, Command[]][] = [
  ...SCENARIOS,
  ...[1, 2, 3, 4, 5, 6].map((seed): [string, Command[]] => [`random writes, seed ${seed}`, fuzz(seed)]),
].map(([name, commands]): [string, Command[]] => [name, [...SETUP, ...commands]]);

// The runs for the AY-3-8914: those above, with the registers' numbers changed to the AY-3-8914's, and every envelope
// shape with the channels at the envelope's quarter, half and whole level.
const NUMBER_14 = [0, 4, 1, 5, 2, 6, 9, 8, 11, 12, 13, 3, 7, 10, 14, 15];
const renumbered = (c: Command): Command => (typeof c !== 'number' && c[0] === 'a' && c[1] < 16 ? ['a', NUMBER_14[c[1]]!] : c);
export const RUNS_14: [string, Command[]][] = [
  ...RUNS,
  ['the envelope at a quarter, half and all of its level, in each shape', [
    ...SETUP, ...set(11, 2), ...set(8, 0x10), ...set(9, 0x2F), ...set(10, 0x30),
    ...Array.from({ length: 16 }, (_, s): Command[] => [...set(13, s), 200]).flat(), ...set(8, 0x35), ...set(9, 0x1A), 200]] as [string, Command[]],
].map(([name, commands]): [string, Command[]] => [name, commands.map(renumbered)]);

// The SHA-256 of MAME's bytes for each run, in the order of RUNS.
export const MAME_HEARD: string[] = [
  "09cec5a5bd8afffbb758753810a20c55ccb06a46d7bf54eda69ecd2ad645ef11",
  "2015fc9c37c25ee72d18ac31d4b2869843042b2b34852603ef021c240da657f1",
  "ca0082766e8148fb470e9a170833c24f29646699a406e9aa2acadc5df371b201",
  "bd4e363c607cda91c7a679796b8c19b2840fd860095427fcbf673dd7c5284f9d",
  "56d2207ac681ff3d42700ec092f4c488f1af5886593175d032a91e3d54e05b58",
  "a956d486e9804d29534658f2485f62dc651d9a2bdb7c701822d7d2b2f2d12d54",
  "64eba4194702fb71f6ed8fe9455976b04376b363f2abd36d5a5b1b047d4c4c72",
  "ad74bba30b5dfe7640a7b1b8f56fe28c8f85f52e2d73d3b388eeb8c88b776c59",
  "9bd918284930fbae581942fd8d52b40935c9d5161915e5c60bebdaf3dc8eabcf",
  "0c7c81d25b69018876dc4a79a7e792ceaff4cd9e15242642cd5a8b700569a767",
  "8d07cf0ab81dea2e10ec507ea22e011ee9d0f7de4c2bc23a271d285fa5a6affc",
  "234d87579db56d35707ea86593eac0cddb7ca930c9a437ad2c3414606a7fe281",
  "f71c850b69df6b9346fafff96b57fdef11acde42d91a2de62d182c0d6f1d0465",
  "8a9262ead76a1c6fd5e7528897606e4b7a49a760ccdee1d544a0db21e515680b",
];

// The SHA-256 of MAME's bytes for each run from its ym2149_device, in the order of RUNS.
export const MAME_HEARD_YM: string[] = [
  "09cec5a5bd8afffbb758753810a20c55ccb06a46d7bf54eda69ecd2ad645ef11",
  "ca6b4f456b8ef0dd69a7368301fd06fae9916b6acb3a85d51c3c3d7db4bbfc05",
  "ca0082766e8148fb470e9a170833c24f29646699a406e9aa2acadc5df371b201",
  "d2712044146cfdabbd6b61cfae766ad78d08c697f3c34bff6a65a1de890c9ec7",
  "3717b9685240e65a28beb47f52714ee43a73383e582343e292bc4c206b457b0a",
  "feb294dd12ffdb8890a68464b36c6e27a19c7058703f205fda9a141d04862731",
  "75c2284d16353c0d62aefbe4769d88ebdf5daf0874bbc97c358e2a6c75819e0d",
  "858841d816e853e1a2f411a0e879d034d11e89ab26347d20539d59394be45ddc",
  "7c5e0dd513b444e59c458de6fd91bd22ed3e4eee3e2232095c8eaf8225e868be",
  "688036a2f85222acf401cc46e4b644cfc9fe813e4d26660a10a1c2fdad181165",
  "f9df295c69aa00a9f68d00c6af37fc146dc80ff591175ed48ec759783d8d683f",
  "4c0cefa57f740146e32af1f9602cfe41acb85fa5ce540309607634261867bb0c",
  "19308320a14e3f86cc7dc264fae62f9c5e34620b8637a153b5ef7cbbe0eaec2f",
  "8511beb8d1fbf390c31fe2f61a37b24e483cb30aed76a2c22939b3e9c225c0cb",
];

// The SHA-256 of MAME's bytes for each run from its ay8914_device, in the order of RUNS_14.
export const MAME_HEARD_14: string[] = [
  "09cec5a5bd8afffbb758753810a20c55ccb06a46d7bf54eda69ecd2ad645ef11",
  "2015fc9c37c25ee72d18ac31d4b2869843042b2b34852603ef021c240da657f1",
  "ca0082766e8148fb470e9a170833c24f29646699a406e9aa2acadc5df371b201",
  "bd4e363c607cda91c7a679796b8c19b2840fd860095427fcbf673dd7c5284f9d",
  "56d2207ac681ff3d42700ec092f4c488f1af5886593175d032a91e3d54e05b58",
  "9279bb52fb5690d9c3c2d4cc2ab23e46666fd4164d8f95974dc2dc22a1f26396",
  "5ad884adffa0d36b85d1498a3cc14c145c61d4078c94bd2b34228f11aeaa17c2",
  "a8f86662bffe77367b4554b78dc2cbb7d71d41459c46aaf6081707d3e3366480",
  "fd85d915144fe4bac366b016bd54483fbd4193ce05019a231dbd1e98a6792876",
  "8eb117252b1e9690f9b9855b201e724fcbfc412a943d4496d4b30deff8c3a47d",
  "def91aa0847e429dbe4cce6d7a5dd1c086243eac1b296962c95465344289ecf7",
  "81d8d24b5fc839080af6e6b982d4c3ba5eb53227d43c3501ccfbd5c0913c78d7",
  "7f5333cd241bf437eee3483bda7506f02c1343257e74436e3f8567ed92d6b71f",
  "3e5be009eb27703d2d9901ffc7569f3c8d064a123fcb77ffdce077636af726b9",
  "a2cbe87db70f8ff3d407417931ceb875d821e3dce027d6f9e33c1bffed95010d",
];

// What the chip gives for a run, in the bytes test/ay38910-oracle.cpp writes: a write takes one tick without a clock
// cycle; a read takes the register addressed, with no tick; a step is 8 ticks with a clock cycle, after which the
// outputs named are taken. The ports' pins are high, as nothing drives them.
export function heard(s: Session, commands: Command[], outputs = ['out_a', 'out_b', 'out_c']): Uint8Array {
  const out: number[] = [];
  s.setInput('pa_in', 0xFFn);
  s.setInput('pb_in', 0xFFn);
  for (const c of commands) {
    if (typeof c === 'number') {
      s.setInput('clock', 1n);
      for (let i = 0; i < c; i++) {
        s.run(8);
        s.machine.settle();
        for (const o of outputs) {
          const v = Number(s.machine.signal(o));
          out.push(v & 0xFF, (v >> 8) & 0xFF);
        }
      }
      continue;
    }
    if (c[0] === 'r') {
      s.machine.settle();
      out.push(Number(s.machine.signal('dout')));
      continue;
    }
    const port = c[0] === 'a' ? 'latch' : 'wr';
    s.setInput('clock', 0n);
    s.setInput('din', BigInt(c[1]));
    s.setInput(port, 1n);
    s.run(1);
    s.setInput(port, 0n);
  }
  return Uint8Array.from(out);
}

async function runAll(env: CheckEnv, tier: Tier, files: string[], root: string, hashes: string[], runs = RUNS): Promise<ItemResult[]> {
  const sources = await Promise.all(files.map(async (file) => ({ file, text: await env.text(file) })));
  const design = elaborate(sources, root);
  return runs.map(([name, commands], k) => {
    const ok = sha256(heard(new Session(design, tier), commands)) === hashes[k];
    return { id: name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['the output differs from MAME\'s'] };
  });
}

export const ay38910Mame: Check = {
  id: 'ay38910-mame',
  machine: 'ay38910',
  async run(env: CheckEnv): Promise<CheckResult> {
    return { check: 'ay38910-mame', unit: 'run', items: await runAll(env, wasm, FILES, 'ay38910', MAME_HEARD) };
  },
};

export const ym2149Mame: Check = {
  id: 'ym2149-mame',
  machine: 'ym2149',
  async run(env: CheckEnv): Promise<CheckResult> {
    return { check: 'ym2149-mame', unit: 'run', items: await runAll(env, wasm, FILES_YM, 'ym2149', MAME_HEARD_YM) };
  },
};

export const ay38914Mame: Check = {
  id: 'ay38914-mame',
  machine: 'ay38914',
  async run(env: CheckEnv): Promise<CheckResult> {
    return { check: 'ay38914-mame', unit: 'run', items: await runAll(env, wasm, FILES_14, 'ay38914', MAME_HEARD_14, RUNS_14) };
  },
};
