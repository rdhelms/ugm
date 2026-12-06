// The 8237A (machines/i8237) against MAME's 8237A (src/devices/machine/am9517a.cpp, BSD-3-Clause), at revision
// MAME_REVISION, from which the description is derived. The corpus is UGM's own: the runs below (register writes and
// reads, the DREQ inputs set, and runs of clocks with the bus granted whenever the controller asks for it), each with
// the SHA-256 of what MAME's code gives for it, driven by test/i8237-oracle.cpp: a line for each byte read, and a line
// for each transfer as it ends, with its channel, its address, its kind (read from memory, write to memory, or
// neither) and whether it ends the channel's count. The transfers are compared as a sequence, not clock by clock:
// MAME's controller does not follow the data sheet's clocks (it waits a clock for the bus, and a transfer of its
// takes three clocks after it). Registers are reached only while the controller makes no transfer, and the runs read
// neither the temporary register (13, which MAME fills with the byte of every transfer) nor use memory-to-memory
// transfers, compressed or extended timing, which the description does not describe. The check runs each run on the
// WebAssembly tier (the other tiers agree with it by the machine's tier agreement check, checks/tiers.ts). The unit
// of the result is one run.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import type { Tier } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';

export const MAME_REVISION = 'mame0270';
export const FILES = ['machines/i8237/i8237.ugm'];

// A command: a register written (['w', register, byte]) or read (['r', register]), the DREQ inputs set to the bits of
// a number (['q', bits]), or clocks run (['t', n]): until n transfers have ended, or the controller has not asked for
// the bus in 16 clocks in a row, or 100 000 clocks have passed.
export type Command = ['w', number, number] | ['r', number] | ['q', number] | ['t', number];

const w = (r: number, v: number): Command => ['w', r, v];
const word = (r: number, v: number): Command[] => [w(r, v & 0xFF), w(r, v >> 8)];
// A channel's address and count, from a cleared flip-flop.
const channel = (c: number, address: number, count: number): Command[] => [w(12, 0), ...word(2 * c, address), ...word(2 * c + 1, count)];
const mode = (c: number, m: number, autoinit = false, decrement = false, transfer = 1): Command =>
  w(11, (m << 6) | (decrement ? 0x20 : 0) | (autoinit ? 0x10 : 0) | (transfer << 2) | c);
const DEMAND = 0, SINGLE = 1, BLOCK = 2, CASCADE = 3;
const VERIFY = 0, WRITE = 1, READ = 2;
const unmask = (c: number): Command => w(10, c);
const until = (n = 0x100000): Command => ['t', n];
// The registers that the runs read: every channel's address and count, twice each byte, then the status twice and the
// readable rest.
const readAll: Command[] = [w(12, 0), ...Array.from({ length: 8 }, (_, r): Command[] => [['r', r], ['r', r]]).flat(),
  ['r', 8], ['r', 8], ['r', 9], ['r', 10], ['r', 11], ['r', 12], ['r', 14], ['r', 15]];

// Each run begins with a master clear, after which every channel's registers are written, so that it starts from a
// state that the writes, not the power-on contents, define.
const SETUP: Command[] = [w(13, 0), ...[0, 1, 2, 3].flatMap((c): Command[] => [...channel(c, 0x1000 * (c + 1), 0x10), mode(c, SINGLE, false, false, VERIFY)])];

const SCENARIOS: [string, Command[]][] = [
  ['registers read back after the setup, and the flip-flop toggled by reads and writes', [...readAll, w(12, 0), ['r', 0], w(0, 0x77), ['r', 0], ['r', 1], ...readAll]],
  ['single mode, each kind of transfer, one byte per request, masked at the terminal count', [
    ...channel(2, 0x2000, 3), mode(2, SINGLE, false, false, WRITE), unmask(2), ['q', 4], until(), ['q', 0], ...readAll,
    ...channel(1, 0x00FE, 2), mode(1, SINGLE, false, false, READ), unmask(1), ['q', 2], until(1), until(1), ['q', 0], until(), ['q', 2], until(), ['q', 0], ...readAll,
    ...channel(3, 0x8000, 1), mode(3, SINGLE, false, false, VERIFY), unmask(3), ['q', 8], until(), ['q', 0], ...readAll]],
  ['decrement, and autoinitialize at the terminal count', [
    ...channel(0, 0x0102, 4), mode(0, SINGLE, true, true, WRITE), unmask(0), ['q', 1], until(12), ['q', 0], until(), ...readAll,
    ...channel(3, 0xFFFE, 3), mode(3, SINGLE, true, false, READ), unmask(3), ['q', 8], until(9), ['q', 0], until(), ...readAll]],
  ['demand mode, stopped by DREQ and resumed, then to the terminal count', [
    ...channel(1, 0x3000, 9), mode(1, DEMAND, false, false, WRITE), unmask(1), ['q', 2], until(3), ['q', 0], until(), ...readAll,
    ['q', 2], until(2), ['q', 0], until(), ['q', 2], until(), ['q', 0], ...readAll]],
  ['block mode, started by DREQ and by a software request, which a masked channel still honours', [
    ...channel(2, 0x4000, 5), mode(2, BLOCK, false, false, WRITE), unmask(2), ['q', 4], until(1), ['q', 0], until(), ...readAll,
    ...channel(2, 0x4100, 3), mode(2, BLOCK, false, false, READ), w(9, 0x06), until(), ...readAll,
    ...channel(0, 0x0500, 2), mode(0, BLOCK, true, false, VERIFY), w(9, 0x04), until(), ...readAll]],
  ['software requests in demand and single mode do nothing, and a request bit is cleared by a write', [
    ...channel(1, 0x5000, 2), mode(1, SINGLE, false, false, WRITE), unmask(1), w(9, 0x05), until(), mode(1, DEMAND, false, false, WRITE), until(), ...readAll,
    mode(1, BLOCK, false, false, WRITE), w(9, 0x01), until(), w(9, 0x05), until(), ...readAll]],
  ['fixed priority among several requests, and requests that arrive while others are served', [
    ...[0, 1, 2, 3].flatMap((c): Command[] => [...channel(c, 0x100 * c, 2), mode(c, SINGLE, false, false, WRITE)]), w(14, 0),
    ['q', 0xA], until(4), ['q', 0xF], until(), ['q', 0], ...readAll]],
  ['rotating priority', [
    w(8, 0x10), ...[0, 1, 2, 3].flatMap((c): Command[] => [...channel(c, 0x100 * c, 3), mode(c, SINGLE, false, false, WRITE)]), w(14, 0),
    ['q', 0xF], until(5), ['q', 0x5], until(3), ['q', 0xF], until(), ['q', 0], ...readAll,
    w(13, 0), w(8, 0x10), ...[0, 1, 2, 3].flatMap((c): Command[] => [...channel(c, 0x200 * c, 1), mode(c, DEMAND, false, false, READ)]), w(14, 0),
    ['q', 0xC], until(), ['q', 0], ...readAll]],
  ['the controller disabled, masks set and cleared together, and DREQ active low', [
    ...channel(1, 0x6000, 2), mode(1, SINGLE, false, false, WRITE), w(8, 0x04), unmask(1), ['q', 2], until(), ...readAll,
    w(8, 0x00), until(), ['q', 0], w(15, 0x0F), ...readAll, w(15, 0x05), ...readAll,
    w(13, 0), ...channel(2, 0x7000, 1), mode(2, SINGLE, false, false, WRITE), w(8, 0x40), ['q', 0xF], unmask(2), ...readAll,
    ['q', 0xB], until(), ['q', 0xF], until(), ...readAll]],
  ['cascade mode holds the bus while its DREQ stays active, and lower channels wait', [
    ...channel(2, 0x0800, 1), mode(2, SINGLE, false, false, WRITE), mode(0, CASCADE), w(14, 0),
    ['q', 1], until(40), ['q', 5], until(40), ['q', 4], until(), ['q', 0], ...readAll]],
  ['a mode write clears its channel\'s terminal count, and a master clear stops a channel', [
    ...channel(3, 0x0900, 0), mode(3, SINGLE, false, false, WRITE), unmask(3), ['q', 8], until(), ['q', 0],
    mode(3, SINGLE, false, false, READ), ['r', 8], ...channel(3, 0x0900, 0), unmask(3), ['q', 8], until(), ['q', 0], w(13, 0), ['r', 8], ...readAll]],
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

// Random programming, with every write made while the controller is idle: channels set to small counts (so that the
// terminal counts come within the run) in random modes, the command's priority, disable and DREQ polarity bits,
// masks, software requests and DREQ inputs set at random, then clocks run until a few transfers have ended, the DREQ
// inputs made inactive, and clocks run until the controller is idle; now and then the registers are read, or a master
// clear is written. A channel whose count has passed below zero without autoinitialize is written again before it can
// be unmasked, as MAME's counts are 32 bits wide.
function fuzz(seed: number): Command[] {
  const int = random(seed);
  const out: Command[] = [];
  let low = false; // DREQ active low
  for (let i = 0; i < 60; i++) {
    const c = int(4);
    out.push(...channel(c, int(0x10000), int(8)), mode(c, int(4) === 3 ? int(3) : int(3), int(2) === 0, int(3) === 0, int(3)));
    if (int(5) === 0) {
      low = int(3) === 0;
      out.push(w(8, (int(2) ? 0x10 : 0) | (int(8) === 0 ? 0x04 : 0) | (low ? 0x40 : 0)));
    }
    out.push(int(2) ? w(15, int(16)) : w(10, int(8)));
    for (const c2 of [0, 1, 2, 3]) out.push(...channel(c2, int(0x10000), int(6)));
    if (int(3) === 0) out.push(w(9, int(8)));
    const active = int(16);
    out.push(['q', low ? active ^ 0xF : active], until(1 + int(6)), ['q', low ? 0xF : 0], until());
    if (int(4) === 0) out.push(...readAll);
    if (int(10) === 0) { out.push(w(13, 0)); low = false; }
  }
  out.push(['q', low ? 0xF : 0], until(), ...readAll);
  return out;
}

// Every run of the corpus, by name.
export const RUNS: [string, Command[]][] = [
  ...SCENARIOS,
  ...[1, 2, 3, 4, 5, 6].map((seed): [string, Command[]] => [`random programming, seed ${seed}`, fuzz(seed)]),
].map(([name, commands]): [string, Command[]] => [name, [...SETUP, ...commands]]);

// The SHA-256 of MAME's lines for each run, in the order of RUNS.
export const MAME_SAW: string[] = [
  "52dd9bfa651e9e6e071e05e27ae2dc3ccc45b920b3960c461c8b688a73aea26c",
  "03db650c855273c26f84aaf093840c45d34d4077c408a7ea66044a912d54a0d7",
  "f3a59fc99f91e9b3df868d13f51925cccea56ced8742dd1ee64a38d1975765aa",
  "fa7db7bfa2930e0c0f460830e54ea768f20a0745489b3f52c38622db5071c6cd",
  "04f9e51d46aff0f8982de20bf5101f34ae3ca41f59d3b10a2c5e7208d8e180bc",
  "211c88142f833273e984835f2b56c8ea24f204b74ef54fc1f6c06f68d67aba75",
  "45c84706a8f56a93250cd128f88624cbb32a93fa78afad46041287fc8f35c05a",
  "ce273a37879597247ca36aaaf19d2db89bf5f258f877590aa87dd4cae38e41fc",
  "0f5b936c81573c895d08005393d1c0e885836a5551e01fbb9662be1396882f7a",
  "dfcb6c672ae440f3b8219870af699121b07a77497fe0582b7d88e82e2f6e046f",
  "e9a25ddab16e8e62d88fb438a7cfd4314cd59a31048cb3c3000e47f62951f6d6",
  "e6dacdb03f7299671d608d79e938d80f0e7bf013c19bd2bcca859f89367690d2",
  "6c9ebf8b22c25ccbf1c127c91a7efcab61686e7ec8cd7b6f7653ebf0b18c654c",
  "e80581fa832264029821be9487931b092b40adb351f62d3718bc0227120e6f66",
  "603ba5571ccc3cdcb764e989a9455ad0d56759a3afb0c5adadc9301cc402672f",
  "256aaf9c1dc032bad2607b3cffa3915178752fc767bd06fa5eab6579bed134ab",
  "02bc3158b2022f7f49ad021c959d96a28fcc889afc0822ff888e5325ac7f1062",
];

// What the controller gives for a run, in the lines test/i8237-oracle.cpp writes. A register write takes two clocks
// (`wr` high, then low), a read two (`rd` high, when `dout` is taken, then low), without the bus granted. A run of
// clocks grants the bus in each clock in which the controller asks for it; a transfer's kind is taken from the strobes
// in its third clock, and its channel, address and terminal count from `dack`, `addr` and `tc` in its last.
export function seen(s: Session, commands: Command[]): string {
  const out: string[] = [];
  const m = s.machine;
  const pin = (name: string): number => Number(m.signal(name));
  const hex = (v: number, n: number): string => v.toString(16).padStart(n, '0');
  for (const c of commands) {
    if (c[0] === 'w' || c[0] === 'r') {
      const port = c[0] === 'w' ? 'wr' : 'rd';
      s.setInput('hlda', 0n);
      s.setInput('a', BigInt(c[1]));
      if (c[0] === 'w') s.setInput('din', BigInt(c[2]));
      s.setInput(port, 1n);
      if (c[0] === 'r') {
        m.settle();
        out.push(`r ${hex(pin('dout'), 2)}`);
      }
      s.run(1);
      s.setInput(port, 0n);
      s.run(1);
    } else if (c[0] === 'q') {
      s.setInput('dreq', BigInt(c[1]));
    } else {
      let ended = 0;
      let quiet = 0;
      let kind = 'v';
      for (let clock = 0; clock < 100_000 && ended < c[1] && quiet < 16; clock++) {
        m.settle();
        s.setInput('hlda', BigInt(pin('hrq')));
        m.settle();
        const phase = Number(m.reg('phase'));
        if (phase === 3) kind = pin('memr') && pin('iow') ? 'r' : pin('ior') && pin('memw') ? 'w' : 'v';
        if (phase === 4) {
          out.push(`t ${Math.log2(pin('dack'))} ${hex(pin('addr'), 4)} ${kind} ${pin('tc')}`);
          ended++;
        }
        s.run(1);
        m.settle();
        quiet = pin('hrq') === 1 ? 0 : quiet + 1;
      }
    }
  }
  return out.map((l) => `${l}\n`).join('');
}

async function runAll(env: CheckEnv, tier: Tier): Promise<ItemResult[]> {
  const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
  const design = elaborate(sources, 'i8237');
  return RUNS.map(([name, commands], k) => {
    const ok = sha256(new TextEncoder().encode(seen(new Session(design, tier), commands))) === MAME_SAW[k];
    return { id: name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['the reads or the transfers differ from MAME\'s'] };
  });
}

export const i8237Mame: Check = {
  id: 'i8237-mame',
  machine: 'i8237',
  async run(env: CheckEnv): Promise<CheckResult> {
    return { check: 'i8237-mame', unit: 'run', items: await runAll(env, wasm) };
  },
};
