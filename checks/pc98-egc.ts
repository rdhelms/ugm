// The EGC of the NEC PC-9801 (machines/pc98/video.ugm), the circuit that moves dots of four planes at once between any two
// places of the picture, against that of Neko Project II (kai), compiled: its mem/memegc.c and io/egc.c (MIT licence) at
// NP2_REVISION, driven by test/pc98-egc-oracle.c. MAME says of its own EGC that parts of it are not known to be right, and
// moves bytes otherwise, so checks/pc98-mame.ts has only what the two agree on.
//
// The corpus is UGM's own: movements of random numbers of dots, in both directions, of random planes, with random logical
// operations of source, pattern and target. Each run begins with four planes of random dots, and its result is the SHA-256
// of the four planes at its end (32 KiB each, in the order of PLANES).
//
// What is left out, because Neko Project II is not consistent with itself or MAME differs, and nothing here shows what is right:
// - a movement by bytes whose first dots lie in the second byte of a word;
// - a pattern that is taken from a source whose dots are being shifted, or that is written after the source was read.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { FILES, played } from './pc98-mame.ts';
import { EGC_OFF, EGC_ON, movements, noise, PLANES, type Step } from './pc98-programs.ts';

export const NP2_REVISION = '253ef651c9d5d8f6d11f9cc7326b4f05ce5c9ce4';

export type Movements = { name: string; steps: Step[] };
export const EGC_RUNS: Movements[] = (['aligned', 'shifted', 'processor', 'bytes'] as const).flatMap((kind) => [1, 2, 3, 4].map((seed) => ({
  name: `${{ aligned: 'words on words', shifted: 'any dots on any dots', processor: 'words of the processor on any dots', bytes: 'bytes on bytes' }[kind]}, part ${seed}`,
  steps: [...noise(60 + seed), ...EGC_ON, ...movements(kind, seed + 10), ...EGC_OFF],
})));

// The SHA-256 of the planes that Neko Project II's EGC leaves for each run, in the order of EGC_RUNS.
export const NP2_SEEN: string[] = [
  '1328760716b2be5ff225658b279885261fef5031f9c74eb2c759bb672644ca2e',
  'd87627b1db8560b2471a373d14e8b1b90a044d495a3fb8ce705eedaef14ae65f',
  '12e9ee186bb01469a82131ebf76e4cd329b12fe6e79b4649c24eb4782645e913',
  'd34a7336c049cbd6382c0934d1128549b010e4b08c8f0dc6553beafd07cac779',
  '7447c5f35624c4fbddb25bc16f110d345e42579bcc5342727ccffe85746fe8ca',
  '70ff7b2d83022909e0fdb454bbf8bea41dcf6c9a105481d47c9f231e15140c46',
  '6b6f3a7eaa296d6630c561035acb15f9c0af47daf7018ffdf5160a273523db1c',
  '908f209558252bf9922adb79b72da27443ef309722deb94f7e4cfeb2baa2a2c9',
  'cc5f55d1aa8626771d68e1eb70fa63015a7f611361a662195b94a6f4a17ff690',
  '6e56a608345d85598597a0ddd531b92c907d2456c112f6f136eeb16e2d972e74',
  '28a973f388c33f8693001da098b6814a1395515f83567d775930797db9291e65',
  '92b1b0d5291de5f13e776156dc243fa5aff0f54de647f766cba274631d65c5e4',
  'a508df885d52bc1f72617e960f9f3af6819aec511517ae71016da40a8fae33b1',
  'b9e319c5abde9c2a0244a2990f4af0da8ce680622ff37cb5359e60620f76be4d',
  'a82a9aa23edde97714b50798f0dbfec2f22212dd08f146b4e4b69064893c249e',
  '3b30b8543184b6ba5aaf4c9ec1b43f7686312205debcb4bc9c60b9fa60c8285b',
];

const NAMES = EGC_RUNS.map((r) => r.name);
export const pc98Egc: Check = {
  id: 'pc98-egc',
  machine: 'pc98',
  divide: { slices: 2, units: async () => NAMES },
  async run(env: CheckEnv, units: readonly string[] = NAMES): Promise<CheckResult> {
    const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'pc98');
    const items = EGC_RUNS.filter((r) => units.includes(r.name)).map(({ name, steps }): ItemResult => {
      const { log } = played(new Session(design, wasm), { name, steps: [['o', 0x6a, 1], ...steps, ...PLANES.map((p): Step => ['r', p, 0x4000])] });
      const got = sha256(new Uint8Array(log.buffer, log.byteOffset, log.byteLength));
      const ok = got === NP2_SEEN[EGC_RUNS.findIndex((r) => r.name === name)];
      return { id: name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['the planes differ from those of Neko Project II'] };
    });
    return { check: 'pc98-egc', unit: 'run', items };
  },
};
