// VICE's tests of the 6522's shift register (testprogs/VIC20/via_sr of VICE's test programs,
// https://sourceforge.net/p/vice-emu/code/HEAD/tree/testprogs/, at revision REVISION), fetched at test time. Their
// readme.txt and main.s state no licence and do not say where the expected data comes from. Each program sets both
// timers, writes 01h to the shift register and selects one of its eight modes; then it reads the shift register (the
// programs `exp`) or the interrupt flags (the programs `iex`) 384 times, every 7 cycles and then every 11 and 14 by
// turns, puts what it read on the VIC-20's screen, compares the screen with the data that it holds, and writes 0 to
// 910Fh when every byte is that data and FFh when one is not.
//
// Each program runs here from its start on root mos6522_bench of machines/mos6522, on the WebAssembly tier: a 6502 and
// a 6522 on one clock, as the VIC-20 has them. The programs use nothing else of the VIC-20 before they write their
// result. These are the ones made for a VIC-20 with more memory; the others are the same programs at another address.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';

const REVISION = 46550;
const FILES = ['machines/mos6522/bench.ugm', 'machines/mos6522/mos6522.ugm', 'machines/mos6502/mos6502.ugm'];
export const PROGRAMS: readonly { name: string; url: string; sha256: string }[] = ([
  ['viasr00exp', 'ac2ff3bf3df0dbc20a6fb86c502e89ee840ed114f2e948f5555b4fd81bb3a3ee'],
  ['viasr04exp', '30fdf1a68cdd9d464042f2a174d491de3e55cd19d31d425d0a6a18c3da41f50d'],
  ['viasr08exp', '45cd631ecab0933b2d63f02b5f37b5cda5cc3f6a2a64ddaf760e032878f78a71'],
  ['viasr0cexp', '534a9c88438edfd6582f4eb431d9411d2375a274c2bcddd822dd510f2019dcd5'],
  ['viasr10exp', '395a75b0896af12eccaa09a5f07e51c5761c646c92e05e6547c01b71af4e7a6a'],
  ['viasr14exp', '9d96c6ce3d71a3479204fd23d2423b88511e4ef21d7ecdaf3f9050aee56b5002'],
  ['viasr18exp', '2f8272608f7652c60dbd70182dd0e9c3585c40dbe7b920fa3ab68edacb3a7efc'],
  ['viasr1cexp', '98be3e64c6edcdbc067b443f3133a69b7c6023d31dac97051ceb54bc42a85ddf'],
  ['viasr00iex', 'c904718a682d5ace621d5f7bd12f7e800fa132085fa8a466ea58b2fbff0fa730'],
  ['viasr04iex', '196760ac8875d0659b0ee1dbd78e26b09916302037120974f7bcca1c7c1ecc3a'],
  ['viasr08iex', '1a719e2eb81aeeb082c2f7ae95a48bdaed8b964b5f2f4386bec97a7dfe9009b9'],
  ['viasr0ciex', '726caec69eb5d351504a4dd48d126606be5c08e440623c6998c43f8ba82e0035'],
  ['viasr10iex', '925e96ed435febe8dcc331d3f0310518efe413f1a53bfa61353606a73521dad3'],
  ['viasr14iex', '2fde25716283aebff2b046dded255ad4cd837a256c3591544fa12759d7a0ed32'],
  ['viasr18iex', '0d64fc7d29d3b5400b5876aaf873ea3ec0cd416627fc3c436368473e7bc58837'],
  ['viasr1ciex', 'cd53c6122cf76c51ee85ed03fbea3dd7be0b924b07cfec57159fb3e7f091419f'],
] as const).map(([name, sha]) => ({ name, sha256: sha, url: `https://svn.code.sf.net/p/vice-emu/code/!svn/bc/${REVISION}/testprogs/VIC20/via_sr/${name}.prg` }));

const START = 0x120e; // each program's first instruction, which its BASIC line calls with SYS
const RESULT = 0x910f;
const CYCLES = 100000; // the programs write their result after about 60,000

export const mos6522ViaSr: Check = {
  id: 'mos6522-via-sr',
  machine: 'mos6522',
  async run(env: CheckEnv): Promise<CheckResult> {
    const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'mos6522_bench');
    const items = await Promise.all(PROGRAMS.map(async ({ name, url, sha256: pin }): Promise<ItemResult> => {
      const prg = await env.fetch(url);
      if (sha256(prg) !== pin) throw new Error(`${url} is not the file pinned (SHA-256 ${pin})`);
      const m = wasm(design);
      const ram = m.memSlot('ram');
      const poke = (a: number, v: number): void => m.setMemValue(ram, a, BigInt(v));
      const run = (cycles: number): void => { for (let t = 0; t < cycles; t++) { m.settle(); m.clock(); } };
      prg.subarray(2).forEach((v, k) => poke((prg[0] | (prg[1] << 8)) + k, v));
      poke(0xfffc, START & 0xff);
      poke(0xfffd, START >> 8);
      poke(RESULT, 1); // neither result
      m.setInput('res', 1n);
      run(8);
      m.setInput('res', 0n);
      run(CYCLES);
      const result = Number(m.memValue(ram, RESULT));
      return { id: name, passed: result === 0 ? 1 : 0, total: 1, failures: result === 0 ? [] : [result === 0xff ? 'the program found bytes other than its data' : 'the program gave no result'] };
    }));
    return { check: this.id, unit: 'program', items };
  },
};
