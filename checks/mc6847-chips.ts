// The MC6847 (machines/mc6847, root mc6847_bench) against floooh/chips' (chips/mc6847.h, zlib, at the revision CHIPS_REVISION of
// checks/amstrad-cpc-chips.ts). The corpus is UGM's own: the runs below, each a memory and the mode pins in each line, with the
// SHA-256 of the picture that floooh/chips' code gives for it, driven by test/mc6847-chips-oracle.c. test/mc6847.test.ts compiles
// floooh/chips' file (fetched at test time, never stored here) and requires that it gives exactly these hashes. The unit of the
// result is one run.
//
// The pictures are compared by the colours' numbers, which the description and floooh/chips each give their own strengths. Not in
// the runs, as floooh/chips does not have them so: signs from a memory of the board's, a change of mode inside a line, the signs E, F
// and 3, which it has in another form than MAME's, whose signs the description takes, and the colours of a television (ARTIFACTS).

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';

export const FILES = ['machines/mc6847/mc6847.ugm', 'machines/mc6847/bench.ugm'];
export const LINE = 114;
export const LINES = 262;
export const [WIDTH, HEIGHT] = [320, 243];

// modes: the pins in each of the frame's lines from the upper border's first, as the bits of the bench's `mode`.
export type Run = { name: string; memory: Uint8Array; wired: boolean; modes: Uint8Array };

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

const [CSS, AG, INTEXT, AS, INV] = [1, 16, 32, 64, 128];
const memory = (seed: number, set = 0): Uint8Array => {
  const int = random(seed);
  return Uint8Array.from({ length: 8192 }, () => {
    const byte = int(256) | set;
    return [5, 6, 51].includes(byte & 63) ? byte ^ 8 : byte;
  });
};
const still = (name: string, mode: number, wired = false, set = 0): Omit<Run, 'memory'> & { set: number } => ({ name, wired, set, modes: new Uint8Array(LINES).fill(mode) });
const mixed = (seed: number, wired: boolean): Omit<Run, 'memory'> & { set: number } => {
  const int = random(seed);
  const mode = (): number => {
    const m = int(256);
    return (m & AG) === 0 && (m & INTEXT) !== 0 ? m | AS : m;
  };
  let now = mode();
  return { name: `the mode changes between lines, seed ${seed}`, wired, set: wired ? 128 : 0, modes: Uint8Array.from({ length: LINES }, () => (int(3) === 0 ? now = mode() : now)) };
};

// Every run of the corpus.
export const RUNS: Run[] = [
  ...[0, CSS].flatMap((css) => {
    const name = css === 0 ? '' : ', the other colours';
    return [
      still(`signs${name}`, css), still(`signs, reversed${name}`, css | INV), still(`blocks, 2 x 2${name}`, css | AS), still(`blocks, 2 x 3${name}`, css | AS | INTEXT),
      still(`signs and blocks, chosen by each byte${name}`, css, true), still(`blocks, 2 x 3, chosen by each byte${name}`, css | INTEXT, true, 128),
      ...['64 x 64 in four colours', '128 x 64', '128 x 64 in four colours', '128 x 96', '128 x 96 in four colours', '128 x 192', '128 x 192 in four colours', '256 x 192']
        .map((size, gm) => still(`${size}${name}`, css | (gm << 1) | AG)),
    ];
  }),
  ...[1, 2, 3, 4].map((seed) => mixed(seed, seed % 2 === 0)),
].map(({ name, wired, modes, set }, k) => ({ name, wired, modes, memory: memory(100 + k, set) }));

// The SHA-256 of the picture that floooh/chips gives for each run, a byte for each pixel's colour, in the order of RUNS.
export const CHIPS_SAW: string[] = [
  '15fb18665a7aa3b2a4dc42ed71ba164e6c96f13542a501e415abe596ae19e450',
  '61656367c142b953b50c2e2c44636817afd4aee2cf2866d9c6dd9cd2ab8bec2c',
  '5027734abf122988e4e7b1ec0748ae9a6fc26aa988a0781983bf1ae523e7858e',
  '978c88e5dbeeb7c24ab02e70091794abafd8dfb75d56580d5b9bf3457134eaac',
  '89ff7503a32d64a41483a3007e572821a467dd0338aff699680184c65a953690',
  '7b59a515b353dad0530cce441c0581206296b566f5a16d768993a05c2bd4088c',
  '7dd29f7597ba9cb4483b8a38d5c7b5655a4c186a94e9514fa291b5840493289a',
  'ae76efb6316e429939a3ba3ce4f57c35bd7edbc96bce291fc2d5ce6377fb67aa',
  'd71dfd21194c772a709920c503ea8d1d331ac0ef690ac66747056010c7b607c6',
  '43037eb5e2917bcfee2ac7ecb88e3747b6430614f404d46bc2a48444a1368d01',
  'deb901132a5d7ee34052ee9af147cc2c15612d3ea28e85583fef86962eb2becf',
  '273095ef883a38cb8740ed622f7d8103d8b9c7a13f611e788627ed0689912748',
  'fc20599ae9c951ebf6f3157a368cbc70952ee1dc7488b4ca61f9959e4d387e0f',
  '43f8d6ea7e24b022d9521b2894e4d51fee1db859f4343a5c1c726c224e2d4dad',
  '2c8812e9369b816ac3826d126283919b179f161b42d04d3dbc4e7bd05f1c9ba0',
  '1d9f4bff517d17683d0d028cf62590837310a6b8e5cfad171c8c1fa8123a6dd1',
  '231739a7f2ba6d4ebf808649811dfbea8f753926a7f37c2e97d24c6fb03e3394',
  '6bad783ad9065de4d45acd58346a0be7b41bbb34ca36bcacf511478622317570',
  '5538666468fc1c8e520a6e4e29ba8ac3707b5ff99373caf7e55422b63a4763ee',
  '51428b0bd5e47af9674438d4c7aa497479feece10c4e21b5c90d0bfa2cb237ba',
  '627cdf0ffce770550111ef3e65d33b4d7e5cd1eafcd03374a6d9e9b67750a754',
  '3497b99c7e37581e2e3db186036062b805c36249b17bd75874a60afcc7b283aa',
  'dff87ae7a1a4f295bfb090709fd4cbc6194274235e33dc5f24995f32cef84a98',
  '37420f42c649713f9d86401d8f4e53218080e8b4c218f7e6ba3b6e4894af3d46',
  '134f39d6ab2764bf7deb2525ea7cc5b80b021b0cc00b77e5112bf70f781a8524',
  'c76d798dfc0441d3e3b80d273bb3a734d2789473ab77bed4af45ffdfa66d01a7',
  '2e8f51664399057b527deca86ac24a10245be280f320bece64a1b406bbf22d1c',
  '409cd3017be70476e5ab2a8dce95a0a9ea7aae4dfdc45be148fd05b5b934e5d0',
  '4c281387ac26ba20807449453aa2c7bf824268764f232f84cfefa2e2618ecf5a',
  '4bc430819bc9a1594029fb02cd082d9ac8f4f4017e5293dcd32557d92f9049cc',
  '00713a8370e6099acade1ac5c8a20a38cf65014cb92074cb89465ef302fcb3c4',
  '2329bf8527bc1437bff4d8318f3303aa8960cb3fb41e5f8d3414733177fd73cf',
];

// The picture that the description gives for a run.
export async function saw(env: CheckEnv, run: Run): Promise<Uint8Array> {
  const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'mc6847_bench');
  const colors = [...new Set(/COLORS: u24\[16\] = \[([^\]]*)\]/.exec(await env.text(FILES[0]))![1].match(/0x[0-9A-F]{6}/g)!.map(Number))];
  const s = new Session(design, wasm);
  const slot = s.machine.memSlot('memory');
  run.memory.forEach((v, k) => s.machine.setMemValue(slot, k, BigInt(v)));
  s.setInput('wired', run.wired ? 1n : 0n);
  for (const mode of run.modes) {
    s.setInput('mode', BigInt(mode));
    s.run(LINE);
  }
  const picture = s.machine.memSlot('vdg.picture');
  // The signs' green and that of the pixels are one colour.
  return Uint8Array.from({ length: WIDTH * HEIGHT }, (_, k) => colors.indexOf(Number(s.machine.memValue(picture, k))));
}

export const mc6847Chips: Check = {
  id: 'mc6847-chips',
  machine: 'mc6847',
  async run(env: CheckEnv): Promise<CheckResult> {
    const items: ItemResult[] = [];
    for (const [k, run] of RUNS.entries()) {
      const ok = sha256(await saw(env, run)) === CHIPS_SAW[k];
      items.push({ id: run.name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['not the picture that floooh/chips gives'] });
    }
    return { check: 'mc6847-chips', unit: 'run', items };
  },
};
