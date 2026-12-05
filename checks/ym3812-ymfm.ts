// The YM3812 (machines/ym3812) against ymfm's YM3812 (https://github.com/aaronsgiles/ymfm, BSD-3-Clause, Aaron Giles),
// whose YM3812 follows the work of those who read the chip's die. The corpus is UGM's own: the runs below (register
// writes among runs of samples), each with the SHA-256 of what ymfm's YM3812 gives for it at revision YMFM_REVISION,
// driven by test/ym3812-oracle.cpp: 3 bytes per sample, the sample (16-bit little-endian two's complement) and then
// the status byte. test/ym3812.test.ts compiles ymfm at that revision (fetched at test time, never stored here) and
// requires that it gives exactly these hashes, so anyone with a C++ compiler can regenerate them. The check runs each
// run on the reference interpreter and requires the same bytes. The unit of the result is one run.

import { elaborate, Session, sha256 } from '../src/index.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { Tier } from '../src/index.ts';
import { compiled } from '../src/compile.ts';
import { closures } from '../src/closure.ts';
import { wasm } from '../src/wasm.ts';

export const YMFM_REVISION = '81aec25ccbb98f4873a255f7551ac4dadac59b4a';
const FILES = ['machines/ym3812/ym3812.ugm'];

// A run: register writes ([register, value]) and runs of samples (a count).
export type Command = [number, number] | number;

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

// xorshift32, so that the random runs are the same on every host and in every version of this file's callers.
function random(seed: number): (n: number) => number {
  let x = seed >>> 0 || 1;
  return (n) => {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    return x % n;
  };
}

// Random writes to every register that the chip has, among runs of samples; CSM is left off, since ymfm takes the
// key it gives only at a register write (the scenario of the timers checks CSM).
function fuzz(seed: number): Command[] {
  const int = random(seed);
  const regs = [0x01, 0x08, 0xBD, ...[0x20, 0x40, 0x60, 0x80, 0xE0].flatMap((b) => [0, 1, 2, 3, 4, 5, 8, 9, 10, 11, 12, 13, 16, 17, 18, 19, 20, 21].map((o) => b + o)),
    ...[0xA0, 0xB0, 0xC0].flatMap((b) => [0, 1, 2, 3, 4, 5, 6, 7, 8].map((c) => b + c)), 0x02, 0x03, 0x04];
  const out: Command[] = [];
  for (let i = 0; i < 160; i++) {
    for (let k = int(6); k >= 0; k--) {
      const reg = regs[int(regs.length)];
      out.push([reg, reg === 0x08 ? int(128) : int(256)]);
    }
    out.push(int(60));
  }
  return out;
}

// Every run of the corpus, by name.
export const RUNS: [string, Command[]][] = [
  ...SCENARIOS,
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((seed): [string, Command[]] => [`random writes to every register, seed ${seed}`, fuzz(seed)]),
];

// The SHA-256 of ymfm's bytes for each run, in the order of RUNS.
export const YMFM_HEARD: string[] = [
  "d63c5267c23bb144ef1cd3a273fbcf951f53511ad4cd54b4f4225befa26c63c0",
  "71e041bc3b0be2603f12dec5af7d2c4af9b8dc6f0f193199cc47473232338c35",
  "d409181f05f2c0018eb1f80d43cc45b4c2266b2c7d1e187dc135fd23de3f2003",
  "f6f2d3af0ed992799f04cf6fac67771d63ec7bfe93bc80cbd389f517dab4296f",
  "1df4566ec8da25bdf018e62621c6c2788afa92340e3197a8d7f5ac1e917a3cc2",
  "7fedcbc49db597085b5a501b817cef0eb43a41c6683109438b863fb0ef6857b9",
  "cd2d310bd24f81e01258bb5f8b228b1fd75ecf149fd061116a2a726dde71d499",
  "0a2746e88f70539a420fb5ce0dd26bd7c6c72b8bfa0e449b3ab534e8f3a3f6d1",
  "78df42b3d52e40976ad5f27fc71cc2d36a50cb939bac8ad5a1bd48b4b22511d4",
  "18b2a02736d438c1807d0a7a4c718a3b6a1940cb4f2de8a58275c10323aa9ba1",
  "83201644014015ff24765f3dd5feccb9a3dba09bec43ff7b42dc82c5ad5a57f0",
  "e0cd15098d60d6e0b1437702d318a6fc90ac870cc75aaf30be8daa21faa8884e",
  "0c7b91e22da1327d69a96220db2862784a38e5b58ddee46ffbb3c4470bad0faa",
  "5a2bf4488de069653654cc166e85ef959082a7a20600bc992f96e1d6a66d9a6a",
  "dab73ea95acceb36854827d358b83099213b36200c720129099ab54c578b57ee",
  "bfb73bfe55456124b466c2b38aa31c70506cf2b1219d93b47c665e1a3047b4da",
];

// What a YM3812 gives for a run, in the bytes test/ym3812-oracle.cpp writes.
export function heard(s: Session, commands: Command[]): Uint8Array {
  const out: number[] = [];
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
      const level = Number(s.machine.signal('level'));
      out.push(level & 0xFF, level >> 8, Number(s.machine.signal('dout')));
    }
  }
  return Uint8Array.from(out);
}

// A card in an 8-bit slot that holds the chip (machines/adlib, machines/soundblaster) makes a sample in one tick of
// every 96 and takes a register's two port writes in 4 ticks, so at most 23 registers can be written between two
// samples. A run in card time is the run with a sample put in after every 23rd register written since the last sample;
// ymfm's bytes for each run in card time have their own hashes (YMFM_CARD_HEARD).
const WRITES_PER_SAMPLE = 23;
export function inCardTime(commands: Command[]): Command[] {
  const out: Command[] = [];
  let written = 0;
  for (const c of commands) {
    if (typeof c === 'number') {
      out.push(c);
      if (c > 0) written = 0;
      continue;
    }
    if (written === WRITES_PER_SAMPLE) {
      out.push(1);
      written = 0;
    }
    out.push(c);
    written++;
  }
  return out;
}

// The SHA-256 of ymfm's bytes for each run of RUNS in card time.
export const YMFM_CARD_HEARD: string[] = [
  "d63c5267c23bb144ef1cd3a273fbcf951f53511ad4cd54b4f4225befa26c63c0",
  "71e041bc3b0be2603f12dec5af7d2c4af9b8dc6f0f193199cc47473232338c35",
  "d409181f05f2c0018eb1f80d43cc45b4c2266b2c7d1e187dc135fd23de3f2003",
  "e2a6b47c2069d1857bc3030652e1c1a461a6ccf379a828d194b1fdbeea2fe452",
  "14166ea3b749ad3611fbe9fdb0570a7f3893b0cb912f656e5753542b5a6ee4f3",
  "368e89c7f860f1f72a64ebfe5111dc920e71096312d087e1d47565e7aba1de66",
  "30fe0f088dcf6aa092c90b2306fc17cb674683d9db345879af020f69bb224250",
  "0a2746e88f70539a420fb5ce0dd26bd7c6c72b8bfa0e449b3ab534e8f3a3f6d1",
  "78df42b3d52e40976ad5f27fc71cc2d36a50cb939bac8ad5a1bd48b4b22511d4",
  "18b2a02736d438c1807d0a7a4c718a3b6a1940cb4f2de8a58275c10323aa9ba1",
  "83201644014015ff24765f3dd5feccb9a3dba09bec43ff7b42dc82c5ad5a57f0",
  "e0cd15098d60d6e0b1437702d318a6fc90ac870cc75aaf30be8daa21faa8884e",
  "0c7b91e22da1327d69a96220db2862784a38e5b58ddee46ffbb3c4470bad0faa",
  "5a2bf4488de069653654cc166e85ef959082a7a20600bc992f96e1d6a66d9a6a",
  "dab73ea95acceb36854827d358b83099213b36200c720129099ab54c578b57ee",
  "bfb73bfe55456124b466c2b38aa31c70506cf2b1219d93b47c665e1a3047b4da",
];

// What a card gives for a run in card time, driven through its bus: each register by a write of its number to the
// card's address port and then of its value to the data port, each write on a tick in which the card makes no sample;
// each sample is the card's level output in a tick in which it makes one, and the status byte is what the card puts
// on the bus for a read of its address port then.
export function cardHeard(s: Session, commands: Command[], ports: [number, number], levelOutput: string): Uint8Array {
  const out: number[] = [];
  const sampling = (): boolean => {
    s.machine.settle();
    return s.machine.signal('sample') === 1n;
  };
  const tick = () => {
    const sample = sampling();
    s.run(1);
    if (!sample) return false;
    s.setInput('addr', BigInt(ports[0]));
    s.machine.settle();
    const level = Number(s.machine.signal(levelOutput));
    out.push(level & 0xFF, level >> 8, Number(s.machine.signal('dout')));
    return true;
  };
  const put = (port: number, v: number) => {
    s.setInput('addr', BigInt(port));
    s.setInput('data', BigInt(v));
    s.setInput('iow', 1n);
    if (sampling()) throw new Error('a write would fall in a tick in which the card makes a sample');
    tick();
    s.setInput('iow', 0n);
    tick();
  };
  for (const c of commands) {
    if (typeof c !== 'number') {
      put(ports[0], c[0]);
      put(ports[1], c[1]);
      continue;
    }
    for (let n = 0; n < c;) if (tick()) n++;
  }
  return Uint8Array.from(out);
}

// RUNS in card time through a card's ports: `ports` gives each pair of address and data ports at which the check runs
// every run. The unit of the result is one run at one pair of ports.
export function cardYmfm(id: string, machine: string, files: string[], root: string, ports: [number, number][], levelOutput: string, tier?: Tier): Check {
  const hex = (p: number) => `${p.toString(16).toUpperCase()}h`;
  return {
    id,
    machine,
    async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
      const design = elaborate(await Promise.all(files.map(async (file) => ({ file, text: await env.text(file) }))), root);
      const items: ItemResult[] = [];
      for (const pair of ports) {
        RUNS.forEach(([name, commands], k) => {
          const unit = `${name}, at ${hex(pair[0])} and ${hex(pair[1])}`;
          if (units && !units.includes(unit)) return;
          const s = new Session(design, tier);
          s.setInput('ior', 0n);
          s.setInput('iow', 0n);
          const got = sha256(cardHeard(s, inCardTime(commands), pair, levelOutput));
          const ok = got === YMFM_CARD_HEARD[k];
          items.push({ id: unit, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : [`SHA-256 ${got}; ymfm's ${YMFM_CARD_HEARD[k]}`] });
        });
      }
      return { check: id, unit: 'run', items };
    },
  };
}

export function ym3812Ymfm(id: string, tier?: Tier): Check {
  return {
    id,
    machine: 'ym3812',
    async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
      const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'ym3812');
      const items: ItemResult[] = [];
      RUNS.forEach(([name, commands], k) => {
        if (units && !units.includes(name)) return;
        const got = sha256(heard(new Session(design, tier), commands));
        const ok = got === YMFM_HEARD[k];
        items.push({ id: name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : [`SHA-256 ${got}; ymfm's ${YMFM_HEARD[k]}`] });
      });
      return { check: id, unit: 'run', items };
    },
  };
}

// The corpus on the reference interpreter, and on each faster tier (src/compile.ts, src/closure.ts, src/wasm.ts).
export const ym3812YmfmReference = ym3812Ymfm('ym3812-ymfm');
export const ym3812YmfmCompiled = ym3812Ymfm('ym3812-ymfm-compiled', compiled);
export const ym3812YmfmClosure = ym3812Ymfm('ym3812-ymfm-closure', closures);
export const ym3812YmfmWasm = ym3812Ymfm('ym3812-ymfm-wasm', wasm);

// The corpus in card time through the AdLib's ports and through both pairs of the Sound Blaster's FM ports.
const CHIP = 'machines/ym3812/ym3812.ugm';
export const adlibYmfm = cardYmfm('adlib-ymfm', 'adlib', ['machines/adlib/adlib.ugm', CHIP], 'adlib_card', [[0x388, 0x389]], 'level', compiled);
export const soundBlasterYmfm = cardYmfm('soundblaster-ymfm', 'soundblaster', ['machines/soundblaster/soundblaster.ugm', CHIP], 'sound_blaster', [[0x228, 0x229], [0x388, 0x389]], 'fm_level', compiled);
