// The check checks/pc98-egc.ts rests on what it records and does not itself make: the EGC of Neko Project II (kai), its
// mem/memegc.c and io/egc.c at the check's revision (MIT licence, licences/np2kai-MIT.txt; fetched at test time, pinned by SHA-256 and
// never stored in this repository), compiled with test/pc98-egc-oracle.c, leaves for each of the check's runs exactly the planes
// whose SHA-256 the check records.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { EGC_RUNS, NP2_REVISION, NP2_SEEN } from '../checks/pc98-egc.ts';
import { PLANES, type Step } from '../checks/pc98-programs.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';

const FILES: Record<string, string> = {
  'mem/memegc.c': '3e53d0ff0d1a4eed057c3a110aa8524d886a6acfa601831b07a2d3c59c8eb0e2',
  'mem/memegc.h': '2abc2f711902d34a9c5f6a2c019a6846d3b76b791a83090a31abaadeb120183b',
  'io/egc.c': 'c3fd1cdcfc6969e48a6237906469b3ded55499c052cf4271704da4ab06934845',
  'io/egc.h': 'f388a39302dfc182876eefceb56cbedce9adf50571d964517bd024ee8049bbd0',
};
const EMPTY = ['compiler.h', 'cpucore.h', 'pccore.h', 'io/iocore.h', 'vram/vram.h']; // the driver has what these would give

// A program's steps as the driver reads them. The start-up program's random words are pc98-programs.ts's.
function commands(steps: readonly Step[]): string[] {
  const out: string[] = [];
  const say = (what: string, ...numbers: number[]): void => { out.push([what, ...numbers.map((n) => n.toString(16))].join(' ')); };
  for (const step of steps) {
    if (step === 'show') continue;
    if (step[0] === 'o') {
      const [, port, ...values] = step;
      if (port >= 0x4a0 && port < 0x4b0) for (const v of values) say('o', port, v);
    } else if (step[0] === 'fill') {
      const [, at, count, seed, mask, bits] = step;
      const plane = PLANES.findIndex((p) => at >= p && at < p + 0x8000);
      for (let i = 0, x = seed; i < count; i++) {
        x = (x * 25173 + 13849) & 0xffff;
        say('p', plane, (at - PLANES[plane]!) / 2 + i, (((x >> 8) | ((x & 0xff) << 8)) & mask) | bits);
      }
    } else if (step[0] === 'w') {
      const [, at, ...words] = step;
      words.forEach((w, i) => say('W', at + 2 * i, w));
    } else if (step[0] === 'copy') {
      const [, from, to, count, size, way] = step;
      for (let i = 0, by = size * way; i < count; i++) {
        if (to < 0xa0000) say(size === 2 ? 'R' : 'r', from + i * by); // to the processor's own memory
        else say(size === 2 ? 'c' : 'b', from + i * by, to + i * by);
      }
    } else throw new Error(`the driver has no step "${step[0]}"`);
  }
  return out;
}

test('the EGC of Neko Project II leaves, for each run of checks/pc98-egc.ts, the planes whose SHA-256 the check records', async (t) => {
  if (spawnSync('cc', ['--version']).status !== 0) return t.skip('this host has no C compiler');
  const dir = mkdtempSync(join(tmpdir(), 'pc98-egc-'));
  try {
    for (const path of [...Object.keys(FILES), ...EMPTY]) mkdirSync(dirname(join(dir, path)), { recursive: true });
    for (const path of EMPTY) writeFileSync(join(dir, path), '');
    for (const [path, hash] of Object.entries(FILES)) {
      const bytes = await nodeEnv.fetch(`https://raw.githubusercontent.com/AZO234/NP2kai/${NP2_REVISION}/${path}`);
      assert.equal(sha256(bytes), hash, path);
      writeFileSync(join(dir, path), bytes);
    }
    const exe = join(dir, 'egc');
    execFileSync('cc', ['-O1', '-w', '-fno-strict-aliasing', `-I${dir}`, '-o', exe, join(root, 'test/pc98-egc-oracle.c')]);
    const got = EGC_RUNS.map(({ steps }) => sha256(Uint8Array.from(execFileSync(exe, { input: `${commands(steps).join('\n')}\n`, maxBuffer: 1 << 24 }))));
    assert.deepEqual(got, NP2_SEEN);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
