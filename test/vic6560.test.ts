// The Video Interface Chip (machines/vic6560): the check that the evidence check checks/vic6560-chips.ts rests on and does not itself
// make, and what that check leaves out: the registers that give the line, and the sound.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Session, sha256 } from '../src/index.ts';
import { wasm } from '../src/wasm.ts';
import { CHIPS_REVISION } from '../checks/amstrad-cpc-chips.ts';
import { CHIPS_SAW, FRAME, FRAMES, RUNS } from '../checks/vic6560-chips.ts';
import { nodeEnv } from './corpus.ts';
import { machineDesign, root } from './load.ts';

const CHIPS_FILES: [string, string][] = [
  ['LICENSE', '0c692ece632a8ec6d2a566c9234fdabda655644e6abc70027da9ff7c35e48634'],
  ['chips/chips_common.h', 'f5992674dc6ddecd88a19b146d2259ba1142e4d2fce9b0620b14c7783965bb7b'],
  ['chips/m6561.h', '901526e4010d7d53bc4c1ccde27b54f6b0f80a384fe884f5ea0ab299a717b288'],
];

// floooh/chips' 6561, built into .cache once per revision; null when the host has no C compiler.
async function oracle(): Promise<string | null> {
  if (spawnSync('cc', ['--version']).status !== 0) return null;
  const dir = join(root, '.cache', 'chips-m6561', CHIPS_REVISION);
  const exe = join(dir, 'm6561-oracle');
  if (existsSync(exe)) return exe;
  mkdirSync(dir, { recursive: true });
  for (const [path, hash] of CHIPS_FILES) {
    const bytes = await nodeEnv.fetch(`https://raw.githubusercontent.com/floooh/chips/${CHIPS_REVISION}/${path}`);
    assert.equal(sha256(bytes), hash, `floooh/chips' ${path} at the revision this check was written for`);
    writeFileSync(join(dir, path.split('/').at(-1)!), bytes);
  }
  execFileSync('cc', ['-O2', '-w', `-I${dir}`, '-o', exe, join(root, 'test', 'vic6560-chips-oracle.c')]);
  return exe;
}

test('floooh/chips\' 6561 gives, for each run of checks/vic6560-chips.ts, the picture whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C compiler');
  const dir = mkdtempSync(join(tmpdir(), 'ugm-vic6560-'));
  try {
    const seen = RUNS.map((run) => {
      const writes = run.writes.flatMap((w) => [w.cycle & 0xff, (w.cycle >> 8) & 0xff, (w.cycle >> 16) & 0xff, 0, w.register, w.value]);
      writeFileSync(join(dir, 'run'), Uint8Array.from([...run.memory, ...run.colors, ...writes]));
      return sha256(new Uint8Array(execFileSync(exe, [join(dir, 'run'), String(FRAMES * FRAME)])));
    });
    assert.deepEqual(seen, CHIPS_SAW);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

const chip = (root: string): { s: Session; write: (register: number, value: number) => void } => {
  const s = new Session(machineDesign(root, 'vic6560'), wasm);
  return {
    s,
    write: (register, value) => {
      s.setInput('rs', BigInt(register));
      s.setInput('din', BigInt(value));
      s.setInput('access', 1n);
      s.run(1);
      s.setInput('access', 0n);
    },
  };
};

test('the VIC\'s line goes from 0 to 311 on the 6561 and to 260 on the 6560, 262 and 263 lines with interlace, and line 0 begins 33 cycles late on the 6560', () => {
  for (const [root, line, lengths, interlace] of [
    ['vic6560_bench', 71, Array<number>(312).fill(71), 0],
    ['vic6560_bench(PAL = 0)', 65, [32, ...Array<number>(259).fill(65), 98], 0],
    ['vic6560_bench(PAL = 0)', 65, null, 0x80],
  ] as const) {
    const { s, write } = chip(root);
    write(0, interlace);
    const shown = (): number => { s.machine.settle(); return Number(s.machine.signal('chip.shown_line')); };
    while (shown() !== 1) s.run(1);
    while (shown() !== 0) s.run(1);
    const seen: number[] = [];
    for (let k = 0, at = 0; k < (interlace ? 525 : lengths!.length); k++, at = shown()) {
      let n = 0;
      for (; shown() === at; n++) s.run(1);
      seen.push(n);
    }
    if (lengths) assert.deepEqual(seen, lengths);
    else assert.equal(seen.reduce((a, b) => a + b, 0), 525 * line);
  }
});

test('the VIC\'s voices sound at the clock over 256, 128 and 64 times 127 less the register\'s number, and the noise repeats after 65,535 shifts', () => {
  const { s, write } = chip('vic6560_bench');
  const bits = s.machine.memSlot('chip.bits');
  const level = (k: number): number => Number(s.machine.memValue(bits, k)) & 1;
  for (const [k, unit] of [[0, 256], [1, 128], [2, 64]]) {
    for (const n of [0, 100, 126, 127]) {
      write(10 + k, 0);
      s.run(unit * 128 * 2); // the voice's bits are all 0
      write(10 + k, 0x80 | n);
      const rise = (): number => {
        let cycles = 0;
        while (level(k) === 1) { s.run(1); cycles++; }
        while (level(k) === 0) { s.run(1); cycles++; }
        return cycles;
      };
      rise();
      rise();
      assert.equal(rise(), unit * (n === 127 ? 128 : 127 - n), `voice ${k}, ${n}`);
    }
  }
  write(13, 0x80 | 126); // a pulse every 2 cycles
  s.run(1000);
  const shifts: number[] = [];
  for (let k = 0; k < 65535 + 300; k++) {
    shifts.push(Number(s.machine.reg('chip.noise')));
    s.run(2);
  }
  assert.equal(new Set(shifts.slice(0, 65535)).size, 65535);
  assert.deepEqual(shifts.slice(65535), shifts.slice(0, 300));
});
