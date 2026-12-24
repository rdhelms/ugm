// The MC6847 (machines/mc6847): the check that the evidence check checks/mc6847-chips.ts rests on and does not itself make, and what
// that check leaves out: the sync outputs, signs from the board's memory, and the colours of a television.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Session, sha256 } from '../src/index.ts';
import { wasm } from '../src/wasm.ts';
import { CHIPS_REVISION } from '../checks/amstrad-cpc-chips.ts';
import { CHIPS_SAW, LINE, LINES, RUNS } from '../checks/mc6847-chips.ts';
import { nodeEnv } from './corpus.ts';
import { machineDesign, root } from './load.ts';

const CHIPS_FILES: [string, string][] = [
  ['LICENSE', '0c692ece632a8ec6d2a566c9234fdabda655644e6abc70027da9ff7c35e48634'],
  ['chips/chips_common.h', 'f5992674dc6ddecd88a19b146d2259ba1142e4d2fce9b0620b14c7783965bb7b'],
  ['chips/mc6847.h', '1af36589985eb10ca20f28434ff39fdb80e7b27417ca2ba80e1911ac4fd727fd'],
];

// floooh/chips' MC6847, built into .cache once per revision; null when the host has no C compiler.
async function oracle(): Promise<string | null> {
  if (spawnSync('cc', ['--version']).status !== 0) return null;
  const dir = join(root, '.cache', 'chips-mc6847', CHIPS_REVISION);
  const exe = join(dir, 'mc6847-oracle');
  if (existsSync(exe)) return exe;
  mkdirSync(dir, { recursive: true });
  for (const [path, hash] of CHIPS_FILES) {
    const bytes = await nodeEnv.fetch(`https://raw.githubusercontent.com/floooh/chips/${CHIPS_REVISION}/${path}`);
    assert.equal(sha256(bytes), hash, `floooh/chips' ${path} at the revision this check was written for`);
    writeFileSync(join(dir, path.split('/').at(-1)!), bytes);
  }
  execFileSync('cc', ['-O2', '-w', `-I${dir}`, '-o', exe, join(root, 'test', 'mc6847-chips-oracle.c')]);
  return exe;
}

test('floooh/chips\' MC6847 gives, for each run of checks/mc6847-chips.ts, the picture whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C compiler');
  const dir = mkdtempSync(join(tmpdir(), 'ugm-mc6847-'));
  try {
    const seen = RUNS.map((run) => {
      writeFileSync(join(dir, 'run'), Uint8Array.from([...run.memory, run.wired ? 1 : 0, ...run.modes]));
      return sha256(new Uint8Array(execFileSync(exe, [join(dir, 'run')])));
    });
    assert.deepEqual(seen, CHIPS_SAW);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('the MC6847\'s HS is low for the last 8 ticks of each line, and its FS for the 32 lines after the picture', () => {
  const s = new Session(machineDesign('mc6847_bench', 'mc6847'), wasm);
  const low = { hs: [] as number[], fs: [] as number[] };
  for (let t = 0; t < LINE * LINES; t++) {
    s.machine.settle();
    for (const pin of ['hs', 'fs'] as const) if (s.machine.signal(`vdg.${pin}`) === 0n) low[pin].push(t);
    s.run(1);
  }
  assert.deepEqual(low.hs, Array.from({ length: LINES * 8 }, (_, k) => (k >> 3) * LINE + 106 + (k & 7)));
  assert.deepEqual([low.fs.length, low.fs[0], low.fs.at(-1)], [32 * LINE, 216 * LINE + 106, 248 * LINE + 105]);
});

test('the MC6847 shows the bytes of signs from the board\'s memory as they are, and an American television shows pairs of its finest pixels as colours', () => {
  const line = (root: string, mode: number, byte: number): number[] => {
    const s = new Session(machineDesign(root, 'mc6847'), wasm);
    const slot = s.machine.memSlot('memory');
    for (let k = 0; k < 8192; k++) s.machine.setMemValue(slot, k, BigInt(byte));
    s.setInput('mode', BigInt(mode));
    s.run(LINE * LINES);
    return Array.from({ length: 8 }, (_, x) => Number(s.machine.memValue(s.machine.memSlot('vdg.picture'), 100 * 320 + 160 + x)));
  };
  const [green, dark, buff, black] = [0x30d200, 0x007c00, 0xbfc8ad, 0x263016];
  assert.deepEqual(line('mc6847_bench', 0x20, 0b10110010), [green, dark, green, green, dark, dark, green, dark]);
  assert.deepEqual(line('mc6847_bench', 0xa0, 0b10110010), [dark, green, dark, dark, green, green, dark, green]);
  assert.deepEqual(line('mc6847_bench', 0x1f, 0b10101111), [buff, black, buff, black, buff, buff, buff, buff]);
  // Pairs that are alike are one colour, and the other pairs are the colour that they are when ARTIFACTS is the other way.
  const [one, other] = [0b01010101, 0b10101010].map((byte) => line('mc6847_bench(ARTIFACTS = 1)', 0x1f, byte));
  assert.deepEqual([new Set(one).size, new Set(other).size, one[0] !== other[0]], [1, 1, true]);
  assert.deepEqual(line('mc6847_bench(ARTIFACTS = 2)', 0x1f, 0b01010101), other);
  assert.deepEqual(line('mc6847_bench(ARTIFACTS = 1)', 0x1f, 0xff), Array(8).fill(buff));
});
