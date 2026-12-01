// Checks of the YM3812 (machines/ym3812) against ymfm (https://github.com/aaronsgiles/ymfm, BSD-3-Clause), whose
// YM3812 follows the work of those who read the chip's die: ymfm's sources at one revision are fetched at test time,
// pinned by SHA-256 and never stored in this repository, and compiled with test/ym3812-oracle.cpp by the host's C++
// compiler. Both are driven with the same register writes, and every sample and every status byte must be equal. ymfm
// is an implementation other than the original, so no claim about the chip rests on these checks; they show that the
// description makes the sound that ymfm makes, sample for sample. Also checked: the ROM tables against their formulas,
// and the timers against the application manual's periods.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Session, sha256 } from '../src/index.ts';
import { compiled } from '../src/compile.ts';
import { nodeEnv } from './corpus.ts';
import { machineDesign, root } from './load.ts';
import { Random } from './random.ts';

const YMFM_REVISION = '81aec25ccbb98f4873a255f7551ac4dadac59b4a';
const YMFM_FILES: [string, string][] = [
  ['LICENSE', '2d2e9213c170a9866c616fa85b6da993a6724e10befc61f468ed9bfb84c4691c'],
  ['src/ymfm.h', 'f5ab6fed63c8669abab8403e0e93132e1dad0ae4d8e4954e7836ab9e5b228405'],
  ['src/ymfm_fm.h', '1b27bfb7fa4963d7c54cb06fd9bf659450362d8ed496c6af7d487b068cac45c9'],
  ['src/ymfm_fm.ipp', '4fb7fe59d4494a19e9f9c7888eb644a63d86e109fdefb27a8117bf6a5f6ab4b9'],
  ['src/ymfm_opl.h', 'b01d13720c61cf040d10a2e68ee3e002e4467b9c795978514d58be6245dcbda5'],
  ['src/ymfm_opl.cpp', 'e745673678d0de9733488427397e794d42348bb000dd45f6665d6f063963d517'],
  ['src/ymfm_adpcm.h', '5933691971493b853a9be443f6e6fd74f63869aa21225f66dd89fc20de20914d'],
  ['src/ymfm_adpcm.cpp', '74e5ded129ea7e532112e5b637d0a7bd4e127fd83331f1fac32011723051d4e0'],
  ['src/ymfm_pcm.h', 'd738b45f9406da413d29334ec062f217c42811af68ffa599ae4a2dc839cc2200'],
  ['src/ymfm_pcm.cpp', '3099d770b876dcdcb8a4c15df48fcc3475f22eca5a144b66581bfa7ebbf499ab'],
];

// ymfm's YM3812, built into .cache once per revision; null when the host has no C++ compiler.
async function oracle(): Promise<string | null> {
  if (spawnSync('c++', ['--version']).status !== 0) return null;
  const dir = join(root, '.cache', 'ymfm', YMFM_REVISION);
  const exe = join(dir, 'ym3812-oracle');
  if (existsSync(exe)) return exe;
  mkdirSync(join(dir, 'src'), { recursive: true });
  for (const [path, hash] of YMFM_FILES) {
    const bytes = await nodeEnv.fetch(`https://raw.githubusercontent.com/aaronsgiles/ymfm/${YMFM_REVISION}/${path}`);
    assert.equal(sha256(bytes), hash, `ymfm's ${path} at the revision this check was written for`);
    writeFileSync(join(dir, path), bytes);
  }
  execFileSync('c++', ['-O2', '-std=c++14', `-I${join(dir, 'src')}`, '-o', exe, join(root, 'test', 'ym3812-oracle.cpp'),
    ...['ymfm_opl.cpp', 'ymfm_adpcm.cpp', 'ymfm_pcm.cpp'].map((f) => join(dir, 'src', f))]);
  return exe;
}

// A run: register writes ([register, value]) and runs of samples (a count).
type Command = [number, number] | number;
type Heard = { level: Int16Array; status: Uint8Array };

function ymfm(exe: string, commands: Command[]): Heard {
  const text = commands.map((c) => (typeof c === 'number' ? `s ${c}` : `w ${c[0].toString(16)} ${c[1].toString(16)}`)).join('\n');
  const out = execFileSync(exe, { input: `${text}\n`, maxBuffer: 1 << 28 });
  const n = out.length / 3;
  const level = new Int16Array(n);
  const status = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    level[i] = (out[3 * i] | (out[3 * i + 1] << 8)) << 16 >> 16;
    status[i] = out[3 * i + 2];
  }
  return { level, status };
}

const design = machineDesign('ym3812', 'ym3812');

function ugm(commands: Command[]): Heard {
  const s = new Session(design, compiled);
  const level: number[] = [];
  const status: number[] = [];
  const put = (a0: number, v: number) => {
    s.setInput('a0', BigInt(a0));
    s.setInput('din', BigInt(v));
    s.setInput('wr', 1n);
    s.run(1);
    s.setInput('wr', 0n);
    s.run(1);
  };
  for (const c of commands) {
    if (typeof c !== 'number') {
      put(0, c[0]);
      put(1, c[1]);
      continue;
    }
    for (let i = 0; i < c; i++) {
      s.setInput('step', 1n);
      s.run(1);
      s.setInput('step', 0n);
      s.machine.settle();
      level.push(Number(BigInt.asIntN(16, s.machine.signal('level'))));
      status.push(Number(s.machine.signal('dout')));
    }
  }
  return { level: Int16Array.from(level), status: Uint8Array.from(status) };
}

function same(name: string, a: Heard, b: Heard): void {
  assert.equal(a.level.length, b.level.length, name);
  for (let i = 0; i < a.level.length; i++) {
    if (a.level[i] !== b.level[i] || a.status[i] !== b.status[i]) {
      assert.fail(`${name}: sample ${i}: UGM ${a.level[i]} (status ${a.status[i].toString(16)}), ymfm ${b.level[i]} (status ${b.status[i].toString(16)}); before: UGM ${[...a.level.subarray(Math.max(0, i - 4), i)]}, ymfm ${[...b.level.subarray(Math.max(0, i - 4), i)]}`);
    }
  }
}

// The register offsets of channel c's two operators.
const ops = (c: number): [number, number] => [(c % 3) + 8 * Math.floor(c / 3), (c % 3) + 8 * Math.floor(c / 3) + 3];

// A channel's instrument: [20, 40, 60, 80, E0] for each operator, then C0.
function voice(c: number, mod: number[], car: number[], c0: number): Command[] {
  const [m, k] = ops(c);
  const out: Command[] = [];
  [0x20, 0x40, 0x60, 0x80, 0xE0].forEach((base, i) => out.push([base + m, mod[i]], [base + k, car[i]]));
  out.push([0xC0 + c, c0]);
  return out;
}
const keyOn = (c: number, block: number, fnum: number): Command[] => [[0xA0 + c, fnum & 0xFF], [0xB0 + c, 0x20 | (block << 2) | (fnum >> 8)]];
const keyOff = (c: number, block: number, fnum: number): Command[] => [[0xB0 + c, (block << 2) | (fnum >> 8)]];

const SCENARIOS: [string, Command[]][] = [
  ['a frequency-modulated tone, its decay, sustain and release', [
    ...voice(0, [0x01, 0x10, 0xF0, 0x77, 0], [0x01, 0x00, 0xF0, 0x77, 0], 0x00), ...keyOn(0, 4, 0x244), 3000, ...keyOff(0, 4, 0x244), 3000]],
  ['the additive connection with each feedback', [
    ...voice(1, [0x02, 0x08, 0xF2, 0x24, 0], [0x01, 0x04, 0xF2, 0x24, 0], 0x01), ...keyOn(1, 3, 0x1C0), 500,
    ...[1, 2, 3, 4, 5, 6, 7].flatMap((f): Command[] => [[0xC1, (f << 1) | 1], 400, [0xC1, f << 1], 400])]],
  ['the four waveforms, before and after the test register enables them', [
    ...voice(2, [0x21, 0x0C, 0xF4, 0x05, 1], [0x01, 0x00, 0xF4, 0x05, 2], 0x06), ...keyOn(2, 5, 0x2AE), 400, [0x01, 0x20], 400,
    ...[0, 1, 2, 3].flatMap((w): Command[] => [[0xE2, w], [0xE5, 3 - w], 600])]],
  ['attack, decay and release rates from slow to instant, with key scale rate, and the sustaining envelope', [
    ...[0, 1, 2, 3, 4, 5, 6, 7, 8].flatMap((c) => voice(c, [0x01 | ((c & 1) << 4) | ((c & 2) << 4), 0x3F, 0x10 * (7 + c) + c, 0x10 * c + (15 - c), 0],
      [0x01 | ((c & 1) << 4) | ((c & 4) << 3), 0x00, 0x10 * (15 - c) + (c + 3), 0x11 * c, 0], 0x01)),
    ...[0, 1, 2, 3, 4, 5, 6, 7, 8].flatMap((c) => keyOn(c, c % 8, 0x100 + 0x31 * c)), 6000,
    ...[0, 1, 2, 3, 4, 5, 6, 7, 8].flatMap((c) => keyOff(c, c % 8, 0x100 + 0x31 * c)), 6000]],
  ['key scale levels at each block, with each note select', [
    ...[0, 1, 2, 3].flatMap((ksl) => voice(ksl, [0x01, ksl << 6, 0xF0, 0x00, 0], [0x01, (ksl << 6) | 4, 0xF0, 0x00, 0], 0x00)),
    ...[7, 5, 3, 1].flatMap((b): Command[] => [...[0, 1, 2, 3].flatMap((c) => keyOn(c, b, 0x3FF - 0x41 * c)), 300, [0x08, 0x40], 300, [0x08, 0x00]])]],
  ['tremolo and vibrato at both depths, over more than a tremolo period', [
    ...voice(0, [0xC1, 0x14, 0xF0, 0x00, 0], [0xC1, 0x00, 0xF0, 0x00, 0], 0x00), ...voice(4, [0x41, 0x3F, 0xF0, 0x00, 0], [0xC2, 0x00, 0xF0, 0x00, 0], 0x01),
    ...keyOn(0, 6, 0x3E0), ...keyOn(4, 2, 0x0FF), 7000, [0xBD, 0xC0], 7000, [0xBD, 0x40], 2000]],
  ['the rhythm instruments, each keyed alone and together', [
    ...[6, 7, 8].flatMap((c) => voice(c, [0x01, 0x00, 0xF8, 0x46, 0], [0x02, 0x00, 0xF6, 0x56, 0], 0x0C)),
    ...keyOn(6, 2, 0x160).slice(0, 1), [0xB6, 0x09], [0xA7, 0x51], [0xB7, 0x0A], [0xA8, 0x77], [0xB8, 0x12],
    [0xBD, 0x20], 200, ...[0x10, 0x08, 0x04, 0x02, 0x01, 0x1F].flatMap((k): Command[] => [[0xBD, 0x20 | k], 900, [0xBD, 0x20], 300]), [0xC6, 0x0D], [0xBD, 0x30], 800]],
  ['timers, their flags, masks and the reset of the flags; CSM keys every channel on when timer 1 overflows', [
    [0x02, 0xFF], [0x03, 0xFE], [0x04, 0x01], 20, [0x04, 0x80], 3, [0x04, 0x03], 70, [0x04, 0x43], 10, [0x04, 0x63], 10, [0x04, 0x02], 40,
    [0x04, 0x80], [0x04, 0x00], 5, [0x03, 0xFF], [0x04, 0x02], 50,
    ...voice(3, [0x01, 0x00, 0xFF, 0x0F, 0], [0x01, 0x00, 0xFF, 0x0F, 0], 0x00), [0xA3, 0x40], [0xB3, 0x11],
    // ymfm takes the keys again only after a register is written, so a write to register 00 (which has no use) comes
    // before each sample here.
    [0x08, 0x80], [0x02, 0xF0], [0x04, 0x01], ...Array.from({ length: 400 }, (): Command[] => [[0x00, 0], 1]).flat(), [0x08, 0x00], 200]],
];

// Random writes to every register that the chip has, among runs of samples; CSM is left off, since ymfm takes the
// key it gives only at a register write (the scenario of the timers checks CSM).
function fuzz(seed: number): Command[] {
  const r = new Random(seed);
  const regs = [0x01, 0x08, 0xBD, ...[0x20, 0x40, 0x60, 0x80, 0xE0].flatMap((b) => [0, 1, 2, 3, 4, 5, 8, 9, 10, 11, 12, 13, 16, 17, 18, 19, 20, 21].map((o) => b + o)),
    ...[0xA0, 0xB0, 0xC0].flatMap((b) => [0, 1, 2, 3, 4, 5, 6, 7, 8].map((c) => b + c)), 0x02, 0x03, 0x04];
  const out: Command[] = [];
  for (let i = 0; i < 160; i++) {
    for (let k = r.int(6); k >= 0; k--) {
      const reg = regs[r.int(regs.length)];
      out.push([reg, reg === 0x08 ? r.int(256) & 0x7F : r.int(256)]); // CSM as the timers' scenario checks it
    }
    out.push(r.int(60));
  }
  return out;
}

test('the YM3812\'s ROM tables are the values of their formulas: -log2(sin((2i + 1) pi / 1024)) * 256 and 2^(i / 256) * 1024 - 1024, rounded', () => {
  const want = (f: (i: number) => number) => Array.from({ length: 256 }, (_, i) => BigInt(Math.round(f(i))));
  const values = (name: string) => [...(design.tables.find((t) => t.name.endsWith(name))?.values ?? [])];
  assert.deepEqual(values('LOGSIN'), want((i) => -Math.log2(Math.sin(((2 * i + 1) * Math.PI) / 1024)) * 256));
  assert.deepEqual(values('EXP'), want((i) => 2 ** (i / 256) * 1024 - 1024));
});

for (const [name, commands] of SCENARIOS) {
  test(`the YM3812 makes the samples and status that ymfm's YM3812 makes: ${name}`, async (t) => {
    const exe = await oracle();
    if (!exe) return t.skip('this host has no C++ compiler');
    same(name, ugm(commands), ymfm(exe, commands));
  });
}

test('the YM3812 makes the samples and status that ymfm\'s YM3812 makes, with random writes to every register', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  for (let seed = 1; seed <= 8; seed++) same(`seed ${seed}`, ugm(fuzz(seed)), ymfm(exe, fuzz(seed)));
});

test('the YM3812\'s timers overflow after 80 us (4 samples) times 256 less timer 1\'s count and 320 us (16 samples) times 256 less timer 2\'s, as the application manual gives them, and set their flags and the interrupt', () => {
  // Timer 1 at count 6 overflows after 250 x 4 = 1000 samples.
  const one = ugm([[0x02, 6], [0x04, 0x01], 1000]);
  assert.equal(one.status.findIndex((s) => (s & 0x40) !== 0), 999);
  assert.equal(one.status[999] & 0xE0, 0xC0);
  // Timer 2 at count 0xF0 overflows after 16 x 16 = 256 samples, less the place of its free-running divider.
  const two = ugm([[0x03, 0xF0], [0x04, 0x02], 300]);
  assert.equal(two.status.findIndex((s) => (s & 0x20) !== 0), 255);
  // Masked, a flag does not show and gives no interrupt; bit 7 clears the flags.
  assert.equal(ugm([[0x02, 0xFF], [0x04, 0x41], 10]).status.every((s) => (s & 0xE0) === 0), true);
  assert.deepEqual([...ugm([[0x02, 0xFF], [0x04, 0x01], 8, [0x04, 0x80], 1]).status.slice(-1)], [0x06]);
});
