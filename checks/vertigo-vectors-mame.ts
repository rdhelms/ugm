// The vector processor of the Vertigo board (machines/vertigo/vector.ugm) against MAME's (src/mame/exidy/vertigo_v.cpp, BSD-3-Clause), at revision
// MAME_REVISION, from which the description is derived. The corpus is UGM's own: the programs below, each with the SHA-256 of what MAME's code gives for it, driven by
// test/vertigo-oracle.cpp: after every step the next step's place, the step's points as they are made, and at the end what the processor holds.
// test/vertigo.test.ts compiles MAME's file at that revision (fetched at test time, never stored here) and requires that it gives exactly these hashes. The
// unit of the result is one run.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { random } from './m68k-blanks.ts';

export const MAME_REVISION = 'mame0270';
export const FILES = ['machines/vertigo/vector.ugm'];

export const STEPS = 512, WORDS = 0x9000; // of a run's program, and its words: 1000 of the RAM, then 8000 of the ROM

export type VectorRun = { name: string; program: bigint[]; words: Uint16Array; steps: number; waits: number }; // the interrupt changes every `waits` steps

type Random = (below: number) => number;
const wordsOf = (r: Random): Uint16Array => Uint16Array.from({ length: WORDS }, () => r(0x10000));

// Steps of random bits. Of those that would jump, all but one of `few` go on to the next step. MAME keeps bits above the 16 of an exclusive nor's
// result, and then does not find it 0: a run has steps of that function (38 to 3F), or steps that jump when the result is 0 (condition 2), but not both.
function anything(seed: number, few: number): VectorRun {
  const r = random(seed);
  const nor = seed % 4 === 0;
  const program = Array.from({ length: STEPS }, () => {
    let step = (BigInt(r(1 << 20)) << 32n) | (BigInt(r(1 << 16)) << 16n) | BigInt(r(1 << 16));
    if (nor ? ((step >> 9n) & 7n) === 2n : ((step >> 30n) & 7n) === 7n) step ^= nor ? 1n << 9n : 1n << 30n;
    return r(few) === 0 ? step : (step & ~0x7e00n) | 0x4000n;
  });
  return { name: `random steps ${seed}, one of ${few} with a jump`, program, words: wordsOf(r), steps: 6000, waits: 40 + r(300) };
}

type Step = Partial<Record<'x' | 'a' | 'b' | 'dest' | 'inst' | 'cn' | 'rsel' | 'rwrite' | 'of' | 'iif' | 'oa' | 'jpos' | 'jmp' | 'jcon' | 'ma', number>>;
const PLACE = { x: 44, a: 40, b: 36, dest: 33, inst: 27, cn: 26, rsel: 24, rwrite: 23, of: 20, iif: 18, oa: 16, jpos: 14, jmp: 12, jcon: 9, ma: 0 };
const IDLE = { dest: 1, rsel: 1, rwrite: 1, of: 7, iif: 3, oa: 3, jpos: 1 };
export const step = (s: Step): bigint => Object.entries({ ...IDLE, ...s }).reduce((all, [k, v]) => all | (BigInt(v) << BigInt(PLACE[k as keyof typeof PLACE])), 0n);

// Lines whose ends, slopes, directions, colours and lengths are the memory's words, one after the other. Then the program waits until each is drawn.
export function lines(seed: number): VectorRun {
  const r = random(seed);
  const program: bigint[] = [];
  const word = (s: Step): void => {
    program.push(step({ inst: 0o03, cn: 1, dest: 2, oa: 1 })); // register 0 gives the address, and becomes the next
    program.push(step({ inst: 0o07, iif: 0, ...s }));
  };
  for (const what of [5, 4, 0, 1]) word({ of: what });
  for (const what of [3, 2]) { for (let k = 0; k < 3; k++) word({ oa: 0 }); word({ of: what }); }
  word({ of: 6 });
  program.push(step({ jcon: 4, jpos: 0, ma: program.length })); // until the line ends
  program.push(step({ jpos: 0, ma: 0 }));
  while (program.length < STEPS) program.push((BigInt(r(1 << 20)) << 32n) | BigInt(r(2 ** 32))); // which never run
  return { name: `lines ${seed}`, program, words: wordsOf(r), steps: 60000, waits: 7000 };
}

export const RUNS: VectorRun[] = [...Array.from({ length: 36 }, (_, k) => anything(k + 1, k % 3 === 2 ? 4 : 30)), lines(1), lines(2)];

// The SHA-256 of MAME's bytes for each run, in the order of RUNS.
export const MAME_GAVE: string[] = [
  '6941635281b36cf9b8cf53ed05e92e940750f30bada55a2f2a99a8fb3cac165c',
  'd95787ea004ef012e2511fde00b9019dfad0c111d7504960c06034939cfbb938',
  '71908b0804f863b9e13b303f21067789ed77df8a38bbb826fd9155d5bbf9ef6e',
  '201e3cc8ad72279ac5c6e418aeec63b2de7ccf512ab1e5d16d8a99e1b4ad7992',
  '2825f006acf49fbcef4145edfd7ea3d22bebb9ea7a8a7698f6ec49aecc6f22a2',
  'fd1c98e7e84496e799d6003934f3f7f5aa9d7e4a5e1dab359904aa690d2574b9',
  '3e2d1501ef3a85f470efade7fe50a98e02e418b0be2ebc3fea1c5c3d59d4f01d',
  'e503223ab850efc34fef5ff587fbe2afdf79c0b852dc073e240fa55b91aa47b2',
  '34bfd341927256c1197d451ea174cb8d14cfcb9e2b4f7fc4b0933ac8de89d69c',
  '4bf58e6c971e869664678ed9a187d5a36f9ce9d4b683fad4b2e95ec15c50e9d3',
  'c733b5aa500e400a47827ccd56174d8d98aa32a779dd80b725ff0a847e944500',
  '0a55c8feadb8003c43cd8c3ea40bf045299fb92dbdeb9e9587f8f0077a5a97f7',
  '5cbd7baf9014ef79fdcd1ebbfdd237d41dd2fdffcfd9f7c34367aa37b1a971cf',
  'fffeda6c7b7beb2faded243a6bb8cb48e801d04bd08bd79d1d52a57a05abd60e',
  'ca794e94b13b99f825feed5f309d5e0d31ec4725cf08cdadfc261191f844c03e',
  'e2a2f84fa005c28d9f7d66595ec275c9670dc00d2ee12f81a6793c374ec439ec',
  '92d36177c7abb04ccb93b7ad42a4bcee3f30bbf7027c0c3fc242fed598d74688',
  '6db19afde162b35a598783d1bd13522f349881be8a88cad1716438ad2184faef',
  '1a967c5708f12a806e3d513d72ea6af9da9c173fed9ed3a6cd3dc91b893e867c',
  'ccf3f4de3a468fff41f957244d782bbade901e3f8749d5f6c53581bea9e2ce10',
  '12513c602f022299f7a483f9422b3451eedbf1bf570aca6a3b6a1747f9cabe38',
  '5691f9d18578645e0d201b28ac51e8991e910927be304532eb0e01901b5df597',
  '8d9f9989e4232b4840cb88cb3f12048c6ec6e04cbb034922a680fe3e2b3dfa42',
  'c28139da456691dbe2629344328deb2b3ff8fdbeefac52342651f3a6fa839636',
  'f50f12e2da4240598f998a634be2bfe9688513166af87e55047d72b7668186cc',
  '3288b4bdadbd74066c99dcc42f9f1860769acca48ef57143f356659cc6863e3d',
  '7e315756800ad039185136171074587fe80b487a00c6db5ebf85a8b75357c8f4',
  'ab750986ed09b00f518f47e1e328fa1c2ba866f55d241811817a925ebcbe3aa2',
  '36fa71da997cd30ec5575bf83aed8d886f54f70ebbbcd476876404a7e1a08cbb',
  'f0598ab6057902b15a21f0d1234a278e60620718183e0cf676d882b24ead3f59',
  '6bde686efca2ec1738316ecdd48273aab5bb88be7d7001bc44cf2206b551b269',
  'af15962c2120a0abe53167e4c0b6d530e636561660695e535a8851917ca487e9',
  '9cd3681ba1765276928699d273e75c578ee141bec2d3104b8fa19578f804c1c7',
  '745915f713fce7901e69826b4b3e991098547dc296a881ee365951e703636a01',
  'f562a8771c36c755b8a719fe55f59b49f7475219e7724011edf550da6a19d0fd',
  '62a7a80191809e4e8fa9d126a82af2cb3ff680b462ce0800acc6c6cfbbeffdbe',
  '38eb34a97149b67d1487b398fff93eb3a441cc2a88555a16fd0d53a82464d014',
  '5f216b8e9eec9a14ae124a7cdf7bcd8f11cc38988a596242f89e8ddb8738b0ae',
];

// The 13 PROMs of a program, one after the other as `proms` has them.
export function promsOf(program: bigint[]): Uint8Array {
  const low = [48, 40, 44, 32, 36, 24, 28, 16, 20, 8, 12, 0, 4]; // the lowest bit that each gives
  return Uint8Array.from(low.flatMap((bit) => program.map((s) => Number((s >> BigInt(bit)) & 15n))));
}

// What the processor gives for a run, in the bytes that test/vertigo-oracle.cpp writes.
export function gives(s: Session, run: VectorRun): Uint8Array {
  const m = s.machine;
  promsOf(run.program).forEach((v, i) => m.setMemValue(m.memSlot('proms'), i, BigInt(v)));
  const out: number[] = [];
  const give = (v: number): void => { out.push(v & 0xff, v >> 8); };
  const of = (name: string): number => m.signalNumber(m.signalSlot(name));
  s.setInput('run', 1n);
  for (let k = 0; k < run.steps; k++) {
    s.setInput('wait', BigInt(Math.floor(k / run.waits) & 1));
    m.settle();
    const at = of('at');
    s.setInput('din', BigInt(run.words[at < 0x2000 ? at & 0xfff : 0x1000 + (at & 0x7fff)]));
    s.run(1);
    m.settle();
    if (of('point')) { give(0xffff); give(of('across')); give(of('up')); give(of('lit') ? of('colour') : 0); give(of('lit') ? of('bright') : 0); }
    give(Number(m.reg('pc')));
  }
  for (const [mem, size] of [['registers', 16], ['scratch', 64]] as const) for (let i = 0; i < size; i++) give(Number(m.memValue(m.memSlot(mem), i)));
  for (const reg of ['q', 'latch', 'address']) give(Number(m.reg(reg)));
  return Uint8Array.from(out);
}

export const vertigoVectorsMame: Check = {
  id: 'vertigo-vectors-mame',
  machine: 'vertigo',
  async run(env: CheckEnv): Promise<CheckResult> {
    const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'vertigo_vectors');
    const items = RUNS.map((run, k): ItemResult => {
      const ok = sha256(gives(new Session(design, wasm), run)) === MAME_GAVE[k];
      return { id: run.name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['the bytes differ from MAME\'s'] };
    });
    return { check: 'vertigo-vectors-mame', unit: 'run', items };
  },
};
