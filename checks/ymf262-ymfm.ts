// The YMF262 (machines/ymf262) against ymfm's YMF262 (https://github.com/aaronsgiles/ymfm, BSD-3-Clause, Aaron Giles).
// The corpus is UGM's own: the runs below (register writes among runs of samples) and those of checks/ym3812-ymfm.ts,
// each with the SHA-256 of what ymfm's YMF262 gives for it at revision YMFM_REVISION, driven by test/ymf262-oracle.cpp:
// 9 bytes per sample, the four outputs (16-bit little-endian two's complement) and then the status byte.
// test/ymf262.test.ts compiles ymfm at that revision (fetched at test time, never stored here) and requires that it
// gives exactly these hashes. The check runs each run on the WebAssembly tier, and requires the same bytes. The unit of
// the result is one run.
//
// ymfm joins and parts the operators of register 104's channels when it makes a sample, so a sample follows each write
// of that register here.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { wasm } from '../src/wasm.ts';
import { RUNS as FM_RUNS, type Command } from './ym3812-ymfm.ts';

export const FILES = ['machines/ymf262/ymf262.ugm', 'machines/ym3812/ym3812.ugm'];

const NEW: Command = [0x105, 0x01];

// The register offset of the first operator of a channel (0-17) and of the channel itself, with the bank's.
const op = (c: number): number => (c >= 9 ? 0x100 : 0) + ((c % 9) % 3) + 8 * Math.floor((c % 9) / 3);
const ch = (c: number): number => (c >= 9 ? 0x100 : 0) + (c % 9);

// A channel's instrument: [20, 40, 60, 80, E0] for each operator, then C0.
const voice = (c: number, mod: number[], car: number[], c0: number): Command[] => [
  ...[0x20, 0x40, 0x60, 0x80, 0xE0].flatMap((base, i): Command[] => [[base + op(c), mod[i]], [base + op(c) + 3, car[i]]]),
  [0xC0 + ch(c), c0]];
const keyOn = (c: number, block: number, fnum: number): Command[] => [[0xA0 + ch(c), fnum & 0xFF], [0xB0 + ch(c), 0x20 | (block << 2) | (fnum >> 8)]];
const keyOff = (c: number): Command => [0xB0 + ch(c), 0x11];
const PAIRS = [0, 1, 2, 9, 10, 11];

const SCENARIOS: [string, Command[]][] = [
  ['a tone in each of the eighteen channels, at the left, the right and both', [NEW,
    ...Array.from({ length: 18 }, (_, c) => [
      ...voice(c, [0x01, 0x10, 0xF2, 0x55, 0], [0x01, 0x04, 0xF2, 0x56, 0], ((c % 3) + 1) << 4), ...keyOn(c, 4, 0x200 + 13 * c), 150]).flat(), 600,
    ...Array.from({ length: 18 }, (_, c) => keyOff(c)), 2000]],
  ['each set of the four outputs, and of the additive connection with each feedback', [NEW,
    ...voice(10, [0x02, 0x08, 0xF2, 0x24, 0], [0x01, 0x04, 0xF2, 0x24, 0], 0), ...keyOn(10, 3, 0x1C0),
    ...Array.from({ length: 16 }, (_, k): Command[] => [[0x1C1, (k << 4) | k], 200]).flat()]],
  ['the eight waveforms of each operator, with and without the NEW bit', [NEW,
    ...voice(9, [0x01, 0x0C, 0xF4, 0x05, 0], [0x01, 0x00, 0xF4, 0x05, 0], 0x36), ...keyOn(9, 5, 0x2AE), ...voice(0, [0x01, 0x14, 0xF4, 0x05, 0], [0x02, 0x08, 0xF4, 0x05, 0], 0x31), ...keyOn(0, 4, 0x123),
    ...Array.from({ length: 8 }, (_, w): Command[] => [[0x1E0, w], [0x1E3, 7 - w], [0xE0, 7 - w], [0xE3, w], 400]).flat(),
    [0x105, 0x00], 100, [0xE0, 0x06], [0xE3, 0x07], 400, NEW, 200]],
  ['the four connections of four operators in each of the six channels that have them, their keys and frequencies the first channel\'s', [NEW, [0x104, 0x3F], 1,
    ...PAIRS.flatMap((c, i) => [...voice(c, [0x01, 0x10 + i, 0xF3, 0x34, i], [0x02, 0x0C, 0xF2, 0x35, 0], 0x3A), ...voice(c + 3, [0x03, 0x14, 0xF1, 0x36, 7 - i], [0x01, 0x02, 0xF2, 0x37, 0], 0x30)]),
    ...PAIRS.flatMap((c, i) => [...keyOn(c, 2 + i, 0x150 + 0x21 * i), 100]),
    ...[1, 2, 3, 0].flatMap((k): Command[] => [...PAIRS.flatMap((c): Command[] => [[0xC0 + ch(c), 0x3A | (k & 1)], [0xC0 + ch(c + 3), 0x30 | (k >> 1)]]), 500]),
    ...PAIRS.flatMap((c) => keyOn(c + 3, 5, 0x3A0)), 300, ...PAIRS.map((c) => keyOff(c + 3)), 300, ...PAIRS.map((c) => keyOff(c)), 2500]],
  ['channels joined and parted while they sound', [NEW,
    ...[0, 3, 9, 12].flatMap((c, i) => [...voice(c, [0x01, 0x10, 0xF1, 0x23, 0], [0x01, 0x04 + i, 0xF1, 0x24, 0], 0x34 | (i & 1)), ...keyOn(c, 4, 0x180 + 0x40 * i)]), 500,
    [0x104, 0x01], 500, [0x104, 0x09], 500, ...keyOn(0, 5, 0x222), 200, [0x104, 0x08], 500, keyOff(9), 400, [0x104, 0x00], 500, keyOff(0), keyOff(3), 1500]],
  ['the rhythm instruments beside the second bank\'s channels, at chosen outputs', [NEW,
    ...[6, 7, 8].flatMap((c) => voice(c, [0x01, 0x00, 0xF8, 0x46, 0], [0x02, 0x00, 0xF6, 0x56, 0], ((c - 5) << 4) | 0x0C)),
    [0xA6, 0x60], [0xB6, 0x09], [0xA7, 0x51], [0xB7, 0x0A], [0xA8, 0x77], [0xB8, 0x12], ...[15, 16, 17].flatMap((c) => [...voice(c, [0x01, 0x18, 0xF4, 0x46, 4], [0x01, 0x08, 0xF4, 0x46, 5], 0x32), ...keyOn(c, 4, 0x111 * (c - 14))]),
    [0xBD, 0x20], 200, ...[0x10, 0x08, 0x04, 0x02, 0x01, 0x1F].flatMap((k): Command[] => [[0xBD, 0x20 | k], 900, [0xBD, 0x20], 300]), [0xC6, 0x3D], [0xBD, 0x30], 800, [0x1BD, 0x00], 300, [0xBD, 0x00], 500]],
  ['the loudest sum of all channels, limited', [NEW,
    ...Array.from({ length: 18 }, (_, c) => [...voice(c, [0x21, 0x00, 0xFF, 0x0F, 6], [0x21, 0x00, 0xFF, 0x0F, 6], 0x31), ...keyOn(c, 3, 0x200)]).flat(), 600]],
  ['the second bank out of reach until NEW is set, and the timers of the first', [
    [0x120, 0x01], [0x140, 0x10], [0x123, 0x01], [0x143, 0x00], [0x160, 0xF0], [0x163, 0xF0], [0x180, 0x77], [0x183, 0x77], [0x1A0, 0x44], [0x1B0, 0x32], 300, [0x104, 0x3F], 100, [0x1B0, 0x12], 50,
    [0x102, 0xFE], [0x103, 0xFF], [0x104, 0x03], 60, [0x104, 0x80], NEW, [0x04, 0x80], 10, [0x04, 0x03], [0x102, 0x10], [0x103, 0x20], 60, [0x04, 0x63], 20, [0x04, 0x80], 5]],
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

// Random writes to every register of both banks, among runs of samples.
function fuzz(seed: number): Command[] {
  const int = random(seed);
  const bank = [...[0x20, 0x40, 0x60, 0x80, 0xE0].flatMap((b) => [0, 1, 2, 3, 4, 5, 8, 9, 10, 11, 12, 13, 16, 17, 18, 19, 20, 21].map((o) => b + o)),
    ...[0xA0, 0xB0, 0xB0, 0xC0].flatMap((b) => [0, 1, 2, 3, 4, 5, 6, 7, 8].map((c) => b + c))];
  const regs = [...bank, ...bank.map((r) => r + 0x100), 0x08, 0xBD, 0x02, 0x03, 0x04, 0x104, 0x104];
  const out: Command[] = [[0x105, 1]];
  for (let i = 0; i < 200; i++) {
    for (let k = int(12); k >= 0; k--) {
      const reg = regs[int(regs.length)];
      // Attack rates are mostly high and total levels low, so that most of what is keyed is heard.
      const value = (reg & 0xE0) === 0x60 ? int(256) | (int(4) ? 0xC0 : 0) : (reg & 0xE0) === 0x40 ? int(256) & (int(4) ? 0xCF : 0xFF) : int(256);
      out.push([reg, value]);
      if (reg === 0x104) out.push(1);
    }
    if (int(40) === 0) out.push([0x105, int(2)]);
    out.push(int(60));
  }
  return out;
}

// Every run of the corpus, by name.
export const RUNS: [string, Command[]][] = [
  ...SCENARIOS,
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((seed): [string, Command[]] => [`random writes to the registers of both banks, seed ${seed}`, fuzz(seed)]),
  ...FM_RUNS.map(([name, commands]): [string, Command[]] => [`as a YM3812: ${name}`, commands]),
];

// The SHA-256 of ymfm's bytes for each run, in the order of RUNS.
export const YMFM_HEARD: string[] = [
  '7f6ec9d7ef11a701f191385382a94c8b3501eb0685bf3fcd573858729b48cadf',
  'f612f2f6edce8d104970d2205553f8c5be985a458a967e6db0ed727814ce7654',
  '34351a0cfa054fa699797a56d5d813470423d5fe04d8df9a8f23151cce76e9fe',
  '9472ee60b25d85d9d8570c59a98aca3780aeeef550421b60eb2c61a8ae0a17c9',
  'b59539f83d44852794b6251de78fe25a6a6885218cebacc7ad6533d71b237f52',
  '433c4cd8d28858378aa412ce78f55f0fcbd6729d06d501e964628cf4611ed489',
  'bb2f4e25df830fe4f977c794e2b7be59b577e3aef34760df2ff8fcd14fb8bd32',
  '8d6f4ea2d1954bfb4e6e7ea52af3b2f6652dbf3d134383c72048fb8a2976c9ad',
  '31b5466d41d1c96857d3cce0d6ad45fefdbfb7af4e2f4712b592423c94237453',
  '2ff17a1f815ad33246b7bd5d584d4287aa258cde7817c6b84f05b5cfff4f5476',
  'b517c09b6159d02f3aa135011f9c9120004047e49ba0f18238c251f1ce26ba20',
  'bda8a014a01fa8c8f2c94ae9cda40ddf00ba01e32084b853bc8569b71d9c2107',
  '33b69fe9031b8e6d961b060d41f19784c18a5c5f0b5fc4b97e0233c873ce4ea1',
  '72baeb8d98d2237b7027cc56f64bd7ee4bdd1069f47643ec68c2503c30e3f79b',
  '7a2f89a0a0b4cdeb3c02236811e1ee535a78227490362133e2c176f73f77496f',
  '799463cf50cd76bd587d0c72219867008b5868e475cb6da4e2ce7d323e2dc334',
  '1a05b8ce916bc4290a9ec3edad72f2a82e7969e4dbc779f4367b35bf90788c02',
  'a8c4c7820a152bc5931d99b54f013e695044c6e1d901579fe71a5ffb89b6f5c5',
  'a9a51370eb0bcfbf2253fbf7c0206437d4d8b0df155848a637a04a4eeee63252',
  '618620abfb8091b29b5130dc80f882289b20cd2a0251a3230b2a1de75544d0b7',
  'fff7ea5c8594e40453a917275b20eea306921b39b7404319223145b556e7ceb8',
  'ad94018458b667071d8ae562a571b347915db6ed8e9639d6c9ae17e5a9ba3954',
  '1d850d07011e9c90651531725aac17df061d2e30fd9c610c77f302c12a7d84fa',
  '5069e9a1538b3cd726cf5f7bef42649cd02c857d4608dc7f67cd83f34afff3e7',
  '5570c33c848884104218ab2de88dc1393a5bffb0ddbfe169d3bc213df8bfd1c7',
  '25da502aee16f364e692de9d804161394b64c2612978729db62b81a947866a95',
  '021186c4bcd8b499ba2d71a6d0121a48f0d5272b260d199756b45253d67fcf24',
  '29a29543bf60e4c8535c4f5b470fe4a738494fb7541571b3f7ba2a9061fb6e7d',
  '73296b9aaa9bff6576bf3d2266b0378e683ff00d74773d940eeba046afa72941',
  'cbecdc0806ad2821591709bf3658f3b7b6b71de330cb40ba9b978e0117b4baaa',
  '9e50ac37e73ebb8627a316bc9ee78191c0ef1fcb370096f2a90313eee05881e2',
  'b0cabfd31e41aa09737f1372130add95be69cff016ad03aefb4edd9b9682b405',
];

// What a YMF262 gives for a run, in the bytes test/ymf262-oracle.cpp writes.
export function heard(s: Session, commands: Command[]): Uint8Array {
  const out: number[] = [];
  const put = (a: number, v: number) => {
    s.setInput('a', BigInt(a));
    s.setInput('din', BigInt(v));
    s.setInput('wr', 1n);
    s.run(1);
    s.setInput('wr', 0n);
    s.run(1);
  };
  for (const c of commands) {
    if (typeof c !== 'number') {
      put(c[0] >= 0x100 ? 2 : 0, c[0] & 0xFF);
      put(c[0] >= 0x100 ? 3 : 1, c[1]);
      continue;
    }
    for (let i = 0; i < c; i++) {
      s.setInput('step', 1n);
      s.run(1);
      s.setInput('step', 0n);
      s.machine.settle();
      for (const name of ['out_a', 'out_b', 'out_c', 'out_d']) {
        const level = Number(s.machine.signal(name));
        out.push(level & 0xFF, level >> 8);
      }
      out.push(Number(s.machine.signal('dout')));
    }
  }
  return Uint8Array.from(out);
}

export const ymf262Ymfm: Check = {
  id: 'ymf262-ymfm',
  machine: 'ymf262',
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'ymf262');
    const items: ItemResult[] = [];
    RUNS.forEach(([name, commands], k) => {
      if (units && !units.includes(name)) return;
      const got = sha256(heard(new Session(design, wasm), commands));
      const ok = got === YMFM_HEARD[k];
      items.push({ id: name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : [`SHA-256 ${got}; ymfm's ${YMFM_HEARD[k]}`] });
    });
    return { check: 'ymf262-ymfm', unit: 'run', items };
  },
};
