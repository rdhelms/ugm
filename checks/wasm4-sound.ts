// The sound of WASM-4 (machines/wasm4/apu.ugm) against that of WASM-4's own native runtime
// (https://github.com/aduros/wasm4, runtimes/native/src/apu.c, ISC): SEEN.length pseudo-random programs of tones of
// every kind (channel, duty, side, note or frequency, slide, envelope, volume), begun at any sample, also while
// another tone of the channel plays. SEEN has the first 128 bits of the SHA-256 of the samples that the native
// runtime gives for each; test/wasm4-runtime.test.ts compiles it and requires that it gives exactly these. The unit of
// the result is one program: every sample of both sides is the same number.

import type { Check, CheckEnv, CheckResult } from '../src/evidence.ts';
import { elaborate, type Design } from '../src/index.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import { numbers } from './wasm4-cards.ts';
import { FILES } from './wasm4-runtime.ts';

export const SEEN: string[] = [
  'dd36dcbb9e3d2d338fc051996c185530', 'b2c0fabd682cbc0cc56840bad17bb41b', 'ee011042a0948f7bcc558c0cdd9fa245',
  'b0255f24e79f5a9717861b0a125274c6', '081bac0102addd72f8313729b2b722f1', '6c10834c05426d7db9d3df0b1bfdfa2b',
  'e548f3cff566d6d9625ee42c25c7d770', '28cc2579c9d7e28f05e1d047f814918e', '5f3d604c729ed76b1cef8a367513071c',
  '2cdef9d94f0328a14e6637c750991710', 'ae88c94878b8421c5b5419c9dcdd84c3', '0f21ff2732f980d0c1e401bc42013ba5',
  'da20df67eedfa716a8e84e01b4265122', '6c3612329c67c8ebbbe6adf87cfba235', 'd2d520b8d50683b13589667294b42792',
  'd70566ca72a9abb514df0b66b001156f', '49cad96d0568e916605e7898c169bb3a', '6d5c1c4798b6aa98966c8b53c664beb2',
  'edb93877dad54411834bd97b66478acc', '5ee52902373f4a7f2e8820e02443b504', '86732a71e9d623a77b48447d69bf6f8d',
  '16c270ba30ae674576b23cc10ecd1f1b', '9fe4e5cda7e014bf88b457752dca9587', '4a6fe5c6d77baf14a9b97b506f09418c',
  'c09bd2e9707e7f3b4e277ff619bf06e9', '8904e947eecac44535037430ed69a704', 'f85394badfb4819d657b789eb6d14570',
  '7529a7b2fbc9bbef0031d602f858797c', '47c3b8a02a690c614b93b4d5a9c212ca', '8a291edd110508c4b9d4f53769ce4903',
  'd133a7fcba9749c3bd755a7429dcf71a', '063efee0e6fec4eb782e615ccd4bd345', 'ebedf9d81e56a52b6025a5b32775cb4a',
  '408208c6dc0b757cd416a9945e82d858', 'ebd062d7508a689f161a502965ba44d7', '441033ded746a703ee2d8a4871c9c228',
  '419358e6c2a375423f3fe57544dc054a', 'e9effd87dddd2787a25ce5005affb257', '733fbb2bed3c3141f6816b70a8563d4c',
  '95b2a0358793e42df855c18bc54d9ba9',
];

// A program: tones (their four arguments), ends of frames, and numbers of samples to make.
export type Step = number[] | 'frame' | number;
export function steps(seed: number): Step[] {
  const n = numbers(seed);
  const out: Step[] = [];
  for (let k = 0; k < 120; k++) {
    if (n(3) === 0) {
      const flags = n(4) | (n(4) << 2) | (n(4) << 4) | (n(3) ? 0 : 0x40);
      // A frequency, or with flag 0x40 a note (up to 127) and, in 256ths, the way to the next.
      const pitch = () => (flags & 0x40 ? n(128) + n(256) * 256 : n(2) ? n(4000) : n(65536));
      const [first, last] = [pitch(), n(2) ? 0 : pitch()];
      const [sustain, release, decay, attack] = [60, 60, 60, 30].map((most) => (n(2) ? n(most) : 0));
      out.push([first + last * 65536, sustain + release * 0x100 + decay * 0x10000 + attack * 0x1000000, n(110) + (n(2) ? n(110) << 8 : 0), flags]);
    }
    if (n(2)) out.push('frame');
    out.push(1 + n(1000));
  }
  return out;
}

export const resultOf = (samples: Uint8Array): string => sha256(samples).slice(0, 32);

// The samples of a program on UGM: 16 bits for the left and 16 for the right, each with its lower byte first.
export function samples(design: Design, program: Step[]): Uint8Array {
  const m = wasm(design);
  const out = new Uint16Array(2 * program.reduce<number>((n, s) => n + (typeof s === 'number' ? s : 0), 0));
  const [left, right, sample] = ['left', 'right', 'sample'].map((s) => m.signalSlot(s));
  let at = 0;
  // The outputs show a sample from the tick after the one that asks for it.
  const during = (input: string, ticks: number): void => {
    m.setInput(input, 1n);
    let asked = false;
    const keep = (): void => {
      if (asked) out.set([m.signalNumber(left), m.signalNumber(right)], (at += 2) - 2);
      asked = m.signalNumber(sample) === 1;
    };
    m.run(ticks, [sample], () => (keep(), false));
    m.setInput(input, 0n);
    m.settle();
    keep();
  };
  for (const step of program) {
    if (step === 'frame') {
      during('frame', 1);
    } else if (typeof step === 'number') {
      during('sample', step);
    } else {
      ['frequency', 'duration', 'volume', 'flags'].forEach((name, k) => m.setInput(name, BigInt(step[k])));
      during('tone', 1);
    }
  }
  return new Uint8Array(out.buffer);
}

export const wasm4Sound: Check = {
  id: 'wasm4-sound',
  machine: 'wasm4',
  async run(env: CheckEnv): Promise<CheckResult> {
    const design = elaborate(await Promise.all(FILES.slice(0, -2).map(async (file) => ({ file, text: await env.text(file) }))), 'wasm4_apu');
    return {
      check: this.id,
      unit: 'program',
      items: SEEN.map((seen, k) => {
        const same = resultOf(samples(design, steps(k))) === seen;
        return { id: `program ${k}`, passed: same ? 1 : 0, total: 1, failures: same ? [] : ['other samples than the native runtime gives'] };
      }),
    };
  },
};
