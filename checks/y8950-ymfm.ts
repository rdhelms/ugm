// The Y8950 (machines/y8950) against ymfm's Y8950 (https://github.com/aaronsgiles/ymfm, BSD-3-Clause, Aaron Giles). The
// corpus is UGM's own: the runs below (register writes among runs of samples) and those of checks/ym3812-ymfm.ts, each
// with the SHA-256 of what ymfm's Y8950 gives for it at revision YMFM_REVISION, driven by test/y8950-oracle.cpp: 3 bytes
// per sample, the sample (16-bit little-endian two's complement) and then the status byte. test/y8950.test.ts compiles
// ymfm at that revision (fetched at test time, never stored here) and requires that it gives exactly these hashes. The
// check runs each run on the WebAssembly tier, on y8950_bench (machines/y8950/y8950.ugm), and requires the same bytes. The
// unit of the result is one run.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { wasm } from '../src/wasm.ts';
import { heard, RUNS as FM_RUNS, type Command } from './ym3812-ymfm.ts';

const FILES = ['machines/y8950/y8950.ugm', 'machines/ym3812/ym3812.ugm'];

// The sampled sound's first and last block, its rate, its volume and the size of its blocks (register 08).
const sample = (start: number, end: number, rate: number, volume = 0xFF, size = 0): Command[] => [
  [0x08, size], [0x09, start & 0xFF], [0x0A, start >> 8], [0x0B, end & 0xFF], [0x0C, end >> 8], [0x10, rate & 0xFF], [0x11, rate >> 8], [0x12, volume]];

const SCENARIOS: [string, Command[]][] = [
  ['sampled sound at several rates and volumes, to its end, repeated, stopped and reset, with each size of block', [
    ...sample(0x100, 0x180, 0x5555), [0x07, 0xA0], 6000, [0x07, 0xB0], 6000, ...sample(0x40, 0x48, 0xFFFF, 0x80, 1), [0x07, 0xB0], 2000,
    ...sample(0x2000, 0x2004, 0x0123, 0x40, 2), [0x07, 0xA0], 2000, [0x07, 0x00], 300, [0x07, 0x01], 100, ...sample(0xFFFE, 0x0001, 0xC000), [0x07, 0xA0], 4000, [0x07, 0x00], 200]],
  ['sampled sound that is written byte by byte, on time and late', [
    ...sample(0, 0, 0x4000), [0x07, 0x80], ...Array.from({ length: 300 }, (_, i): Command[] => [[0x0F, (i * 73) & 0xFF], i < 200 ? 8 : 5 + (i % 7)]).flat(), 100, [0x07, 0x01], 20]],
  ['the flags of the sampled sound, masked and not, with the timers', [
    [0x04, 0x18], 5, [0x04, 0x00], 5, ...sample(0x10, 0x11, 0xF000), [0x07, 0xA0], 200, [0x04, 0x10], 5, [0x04, 0x08], 5, [0x04, 0x80], 5, [0x02, 0xF8], [0x03, 0xFE], [0x04, 0x1B], 60, [0x04, 0x80], 5, [0x07, 0x00], 5]],
  ['the sampled sound over the FM channels, the key scale\'s note select and CSM beside its size of block', [
    ...[0, 1, 2, 3].flatMap((c): Command[] => [[0x20 + c, 0x21], [0x23 + c, 0x21], [0x40 + c, 0x10], [0x43 + c, 0x40], [0x60 + c, 0xF2], [0x63 + c, 0xF3], [0x80 + c, 0x24], [0x83 + c, 0x15], [0xC0 + c, 2 * c]]),
    ...[0, 1, 2].flatMap((c): Command[] => [[0xA0 + c, 0x44 + 31 * c], [0xB0 + c, 0x32 + c]]), ...sample(0x300, 0x500, 0x6000, 0xC0, 0x41), [0x07, 0xB0], 3000, [0x08, 0x00], 500, [0x12, 0x20], 500]],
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

// Random writes to the registers of the sampled sound, which is started often and ends soon, and to the timers' register.
function fuzz(seed: number): Command[] {
  const int = random(seed);
  const out: Command[] = [];
  for (let i = 0; i < 300; i++) {
    const kind = int(8);
    if (kind < 3) { const s = int(65536); out.push(...sample(s, (s + int(6)) & 0xFFFF, int(65536), int(256), int(4)), [0x07, 0x80 | (int(4) << 4) | (int(8) === 0 ? 1 : 0)]); }
    else if (kind === 3) out.push([0x07, int(256) & 0xBF]);
    else if (kind === 4) out.push([0x04, int(256)]);
    else if (kind === 5) out.push([0x0F, int(256)]);
    else out.push([0x08 + int(11), int(256)]);
    out.push(1 + int(120));
  }
  return out;
}

export const RUNS: [string, Command[]][] = [
  ...SCENARIOS,
  ...[1, 2, 3, 4].map((seed): [string, Command[]] => [`random writes to the sampled sound's registers, seed ${seed}`, fuzz(seed)]),
  ...FM_RUNS,
];

// The SHA-256 of ymfm's bytes for each run, in the order of RUNS.
export const YMFM_HEARD: string[] = [
  '3c47fe62bc17a9d002d445dd92924160b75890f7f256ec872caf6a0d18e6b770',
  '443af1b40d15faef294e4a5cbd27995eb4f40063ff212874fb21a681f8f4d070',
  '5fe3e9c7f0da774998f7552768527a677ff059650b291906fef703a0b1efb178',
  '51c5c4bcc10b88682a0b2d2e5e326e41ebf99e860dd41201eb1cf818957a4749',
  '7b6b8b6bafc6c7402695d99e1080f8a255a9fba2a0aa070d049245aac4819aa7',
  'f919b29eacb7ceccd366a59162478361e6afa1f02dc9f634fc8b50d3ed731eba',
  '79c76f4e9bef70ab453d37bb47d48e127f87e256fbf48317da8677228be686cd',
  '6db766020a227db5111f4ea628b36676066a1bd93e9f2287dd2d2c6c1a970131',
  '122ec26154005569aff49ce5e9e565fb1dcd1e3e47cbfdd6f62fab33d6eddccd',
  'f08a8da4430da6aad7aa401b9999e82c90f44eb77cc0f799aa96402a784f8e18',
  'a195b8096799255ef48101e99a1917bf4f3ed532c4e6170fcf9a2ad2fc6645d2',
  '5274c8311cac54f2c8ecc8b25119543d1089a5552581b3efcd208f2b80693770',
  '3551dc11a15ad885a9a6c21659c3770e9276eea14ee065ac7de879adf03692a6',
  '42105cb78eede54bc53d21bca29ce2f1e61440da5f0ef362de4d8c08beb5e2f6',
  '4be4c904b1d1f44d4d87a7507774c440bda53c7b7ef6803be99d375c346a94fa',
  'c9fedba5d7252b6b8c3ba189c20830544d89ab05ba049c4b35f2c850f539b7df',
  '7869c71a324bd04d82d3298d84104659b349c687762f19af3aaac61ef134c727',
  'e333f8aa8a0790966522cced4d8fc7d0a413a2800946fe2cf100673ec586bc6e',
  'ce4e2e55164e27298a9eca0d2d612bd2c5d6f5d945725aace7b34cfaec7f691c',
  'af7c57bee1acce180e794a457c1c83148722e022387457d21d2ab8fefb29323f',
  'a2b93f175597575489863311ac121f5a47a3d051e098b19f420ba3fd755bb8f0',
  '9638768ac555dc5273e415a4280c5541f75d238871e11641a4aec52a2df790de',
  '757eeff400b6d2f9221ba35a5cfcaac7404bcc86f1c57e7955c14307c831fb87',
  'e82e2fa4b5920c6bbd1717129030b411ef708033532fd6b78590ef60fed4531c',
];

export const y8950Ymfm: Check = {
  id: 'y8950-ymfm',
  machine: 'y8950',
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'y8950_bench');
    const items: ItemResult[] = [];
    RUNS.forEach(([name, commands], k) => {
      if (units && !units.includes(name)) return;
      const got = sha256(heard(new Session(design, wasm), commands));
      const ok = got === YMFM_HEARD[k];
      items.push({ id: name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : [`SHA-256 ${got}; ymfm's ${YMFM_HEARD[k]}`] });
    });
    return { check: 'y8950-ymfm', unit: 'run', items };
  },
};
