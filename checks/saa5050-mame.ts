// The SAA5050 (machines/saa5050) against MAME's (src/devices/video/saa5050.cpp, BSD-3-Clause), at revision MAME_REVISION,
// from which the description is derived. The corpus is UGM's own: the pages below, in fields of 25 rows of 40 codes, each
// with the SHA-256 of what MAME's code gives for it, driven by test/saa5050-oracle.cpp with the characters of the
// description in the place of its ROM: a byte (the colour, 0 to 7) for each dot of each line of each field.
// test/saa5050.test.ts compiles MAME's file at that revision (fetched at test time, never stored here) and requires that
// it gives exactly these hashes. The unit of the result is one page.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';

export const MAME_REVISION = 'mame0270';
export const FILES = ['machines/saa5050/saa5050.ugm'];
export const ROWS = 25;
export const COLUMNS = 40;

export type Page = { codes: number[]; fields: number };

// Codes from a sequence (a 32-bit xorshift): a control in one of `controls` places.
function page(seed: number, controls: number, fields: number, only?: number[]): Page {
  let x = seed;
  const next = (n: number): number => {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    return x % n;
  };
  return { codes: Array.from({ length: ROWS * COLUMNS }, () => (next(controls) !== 0 ? 32 + next(96) : only ? only[next(only.length)] : next(32))), fields };
}

export const PAGES: [string, Page][] = [
  ['every code in turn', { codes: Array.from({ length: ROWS * COLUMNS }, (_, k) => (k * 7) % 128), fields: 2 }],
  ['letters, with few controls', page(1, 12, 2)],
  ['many controls', page(2, 2, 2)],
  ['graphics, held and released', page(3, 3, 2, [17, 18, 20, 23, 25, 26, 30, 31, 7, 13, 12])],
  ['colours, backgrounds and concealed text', page(4, 3, 2, [1, 2, 3, 4, 5, 6, 7, 17, 22, 24, 28, 29, 30])],
  ['double height in some rows', page(5, 30, 2, [13, 13, 12, 17, 30])],
  ['flashing, for 104 fields', page(6, 4, 104, [8, 9, 19, 29, 3])],
];

// The SHA-256 of MAME's dots for each page, in the order of PAGES.
export const MAME_SHOWN: string[] = [
  'a8172dd5bd46e0aaf229b3f669ec6be844ecb79658b23e891f01adecc8520f94',
  '97b6da09a2a9aab0739fedf3ab4e6726fd6545d9d6a841d879dcd4b26b6b929a',
  '020f7bfc6b09119c85d397f1b5bb1c6baa30514b5785f04e58eb8a11511f82e9',
  'd31440e6395cb25bb8483e00f352b50792a5948527be2f06851459718d55371b',
  '91fa716b7144ff9edc959fea41c05f4dde740d49d31543da56b8c7753b96dd20',
  '88e24b33898af48bf735a5213c279b4cd76a777c3fc50230ed857f0e1d3ef83a',
  '345d0d3d104d589c9457b5a5a70f6de74a19ec416b9a7486b04c2911844eddba',
];

// What the chip shows of a page, in the bytes that test/saa5050-oracle.cpp writes.
export function shown(s: Session, p: Page): Uint8Array {
  const out = new Uint8Array(p.fields * ROWS * 10 * COLUMNS * 12);
  let n = 0;
  const m = s.machine;
  for (let f = 0; f < p.fields; f++) {
    s.setInput('dew', 1n);
    s.run(1);
    s.setInput('dew', 0n);
    s.setInput('crs', BigInt(f & 1));
    for (let y = 0; y < ROWS * 10; y++) {
      s.setInput('lose', 1n);
      for (let x = 0; x < COLUMNS; x++) {
        s.setInput('code', BigInt(p.codes[Math.floor(y / 10) * COLUMNS + x]));
        s.run(1);
        m.settle();
        const dots = Number(m.signal('dots'));
        const colours = [Number(m.signal('bg')), Number(m.signal('fg'))];
        for (let k = 11; k >= 0; k--) out[n++] = colours[(dots >> k) & 1];
      }
      s.setInput('lose', 0n);
      s.run(1);
    }
  }
  return out;
}

export const saa5050Mame: Check = {
  id: 'saa5050-mame',
  machine: 'saa5050',
  async run(env: CheckEnv): Promise<CheckResult> {
    const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'saa5050');
    const items = PAGES.map(([name, p], k): ItemResult => {
      const ok = sha256(shown(new Session(design, wasm), p)) === MAME_SHOWN[k];
      return { id: name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['the dots differ from MAME\'s'] };
    });
    return { check: 'saa5050-mame', unit: 'page', items };
  },
};
