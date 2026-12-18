// The S-DSP (machines/sdsp) against the accurate S-DSP of blargg's snes_spc 0.9.0
// (https://github.com/blarggs-audio-libraries/snes_spc, SPC_DSP.cpp, Shay Green, LGPL-2.1).
// The corpus is UGM's own: the runs below (BRR samples and tables written to RAM, register writes among runs of
// clocks), each with the SHA-256 of what snes_spc's S-DSP gives for it at revision SNES_SPC_REVISION, driven by
// test/sdsp-oracle.cpp: for each sample, its left and right values and the 128 registers after the clock that makes it,
// and at the end the 64 KiB of RAM (which the echo writes). test/sdsp.test.ts compiles snes_spc at that revision
// (fetched at test time, never stored here) and requires that it gives exactly these hashes, so anyone with a C++
// compiler can regenerate them. The check runs each run on the WebAssembly tier and requires the same bytes. The unit
// of the result is one run.

import { elaborate } from '../src/elaborate.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { Executor, Tier } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';

export const SNES_SPC_REVISION = 'ec8ee2bbe30451614c1d02a83f7af1c97d497d45';
export const FILES = ['machines/sdsp/sdsp.ugm'];

// A run: bytes written to RAM from an address (between clocks), a register written (which takes one clock), or a
// number of clocks.
export type Command = ['m', number, number[]] | ['w', number, number] | number;

const SAMPLE = 32; // clocks
const w = (r: number, v: number): Command => ['w', r, v & 0xFF];
const m = (a: number, bytes: number[]): Command => ['m', a, bytes];
const samples = (n: number): Command => n * SAMPLE;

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

// A BRR block: its header (shift, filter, end and loop flags) and 16 four-bit samples.
const block = (shift: number, filter: number, flags: number, nybbles: number[]): number[] =>
  [(shift << 4) | (filter << 2) | flags, ...Array.from({ length: 8 }, (_, i) => ((nybbles[2 * i] & 15) << 4) | (nybbles[2 * i + 1] & 15))];

// The samples that the runs play, and the table (DIR = 0x02) that names them.
const DIR = 0x02;
const SINE = 0x1000;   // a looped wave of two blocks, filter 0
const SHAPES = 0x1100; // every shift with every filter (64 blocks of a varied wave), looped to its second block
const SHOT = 0x1400;   // three blocks, the last ending and muting the voice
const LOUD = 0x1500;   // full-scale steps with filter 0 and shift 12, looped: the interpolation's overflows
const wave = (k: number) => Array.from({ length: 16 }, (_, i) => Math.round(7.4 * Math.sin((2 * Math.PI * (i + 16 * k)) / 32 + k)));
const SAMPLES: Command[] = [
  m(SINE, [...block(12, 0, 0, wave(0)), ...block(12, 0, 3, wave(1))]),
  m(SHAPES, Array.from({ length: 64 }, (_, k) => block(k % 16, k >> 4, k === 63 ? 3 : 0, wave(k))).flat()),
  m(SHOT, [...block(11, 0, 0, wave(2)), ...block(11, 1, 0, wave(3)), ...block(11, 2, 1, wave(4))]),
  m(LOUD, [...block(12, 0, 0, [7, 7, 7, 7, 8, 8, 8, 8, 7, 7, 8, 8, 7, 8, 7, 8]), ...block(12, 0, 3, [8, 8, 8, 7, 7, 7, 8, 8, 8, 8, 7, 7, 7, 7, 7, 7])]),
  m(DIR << 8, [[SINE, SINE], [SHAPES, SHAPES + 9], [SHOT, SHOT], [LOUD, LOUD]].flat().flatMap((a) => [a & 0xFF, a >> 8])),
  w(0x5D, DIR),
];

// A voice's registers: volumes, pitch, sample, ADSR and gain.
function voice(v: number, o: { left?: number; right?: number; pitch?: number; srcn?: number; adsr?: [number, number]; gain?: number }): Command[] {
  const r = (n: number) => 16 * v + n;
  const pitch = o.pitch ?? 0x1000;
  return [w(r(0), o.left ?? 0x40), w(r(1), o.right ?? 0x30), w(r(2), pitch), w(r(3), pitch >> 8), w(r(4), o.srcn ?? 0),
    w(r(5), o.adsr?.[0] ?? 0), w(r(6), o.adsr?.[1] ?? 0), w(r(7), o.gain ?? 0x7F)];
}
const VOICES = [0, 1, 2, 3, 4, 5, 6, 7];
// Out of soft reset and mute, echo writes off, main volumes up.
const START: Command[] = [...SAMPLES, w(0x6C, 0x20), w(0x0C, 0x60), w(0x1C, 0x60), w(0x5C, 0)];

const SCENARIOS: [string, Command[]][] = [
  ['each voice in turn: an ADSR envelope through attack, decay, sustain and release, at its own pitch', [
    ...START,
    ...VOICES.flatMap((v): Command[] => [...voice(v, { pitch: 0x0800 + 0x2A5 * v, adsr: [0x80 | (v << 4) | (15 - 2 * v), (v << 5) | (8 + 3 * v)] }),
      w(0x4C, 1 << v), samples(1200), w(0x5C, 1 << v), samples(400), w(0x5C, 0)])]],
  ['BRR blocks with every shift and every filter, looped, at several pitches', [
    ...START,
    ...[0x0400, 0x1000, 0x1C37, 0x3FFF].flatMap((pitch, k): Command[] => [...voice(k, { srcn: 1, pitch, left: 0x7F, right: 0x81 }), w(0x4C, 1 << k), samples(1300)])]],
  ['the gain modes: direct, linear and exponential decrease, linear and bent increase, at several rates', [
    ...START,
    ...VOICES.map((v) => voice(v, { pitch: 0x0C00 + 0x111 * v, gain: 0x40 })).flat(), w(0x4C, 0xFF), samples(10),
    ...[0x80, 0x9C, 0xA0, 0xBF, 0xC0, 0xD5, 0xE0, 0xFF, 0x00, 0xE8, 0x7F, 0x8A, 0xF3, 0xB1].flatMap((gain, k): Command[] =>
      [...VOICES.map((v) => w(16 * v + 7, (gain + v * (k & 1)) & (gain < 0x80 ? 0x7F : 0xFF))), samples(300)])]],
  ['a sample that ends and mutes its voice, ENDX as it sets, and its clearing', [
    ...START,
    ...voice(2, { srcn: 2, adsr: [0x8F, 0xE0] }), w(0x4C, 0x04), samples(120), w(0x7C, 0x00), samples(30),
    ...voice(5, { srcn: 2, pitch: 0x3000, gain: 0x60 }), w(0x4C, 0x20), samples(40), w(0x7C, 0x55), samples(60)]],
  ['pitch modulation from each voice to the next', [
    ...START,
    ...VOICES.flatMap((v) => voice(v, { srcn: v % 3 === 1 ? 1 : 0, pitch: 0x0300 + 0x1C1 * v, gain: 0x70 - 6 * v, left: v * 17, right: 0x7F - v * 13 })),
    w(0x4C, 0xFF), samples(200), w(0x2D, 0xFF), samples(600), w(0x2D, 0xAA), samples(300), w(0x2D, 0x55), samples(300)]],
  ['noise at several rates on several voices, with BRR decoding beneath it', [
    ...START,
    ...VOICES.flatMap((v) => voice(v, { srcn: v & 1 ? 2 : 0, gain: 0x30 + 4 * v })), w(0x4C, 0xFF), w(0x3D, 0x5A),
    ...[0x00, 0x01, 0x05, 0x0E, 0x13, 0x1A, 0x1F].flatMap((rate): Command[] => [w(0x6C, 0x20 | rate), samples(500)]), w(0x3D, 0xFF), samples(200)]],
  ['echo: FIR filters, feedback, echo volumes, delays, a moved buffer, and writes held off', [
    ...START,
    w(0x6D, 0x80), w(0x7D, 0x01), w(0x2C, 0x50), w(0x3C, 0xB0), w(0x0D, 0x48), w(0x4D, 0x0F),
    ...[0x7F, 0, 0, 0, 0, 0, 0, 0].map((c, k) => w(0x0F + 16 * k, c)), w(0x6C, 0x00), samples(10),
    ...[0, 1, 2, 3].flatMap((v) => voice(v, { srcn: v === 3 ? 3 : v, pitch: 0x0900 + 0x300 * v, adsr: [0x8E, 0xF0 | v] })), w(0x4C, 0x0F), samples(2500),
    ...[0xFF, 0x08, 0x17, 0x24, 0x24, 0x17, 0x08, 0xFF].map((c, k) => w(0x0F + 16 * k, c)), samples(2500),
    w(0x0D, 0x81), w(0x7D, 0x03), samples(3000), w(0x6D, 0xA0), samples(2000), w(0x6C, 0x20), samples(1000),
    w(0x6C, 0x00), w(0x7D, 0x00), samples(500), ...[0x80, 0x80, 0x7F, 0x7F, 0x80, 0x7F, 0x80, 0x7F].map((c, k) => w(0x0F + 16 * k, c)), samples(1500)]],
  ['KON and KOFF written at each clock of two samples, and both at once', [
    ...START,
    ...voice(1, { adsr: [0x8F, 0xE0] }), ...voice(6, { srcn: 3, adsr: [0x8A, 0x87] }),
    ...Array.from({ length: 64 }, (_, k): Command[] => [k, w(0x4C, k & 1 ? 0x02 : 0x40), samples(6), (k * 7) % 32, w(0x5C, k & 1 ? 0x02 : 0x40), samples(3), w(0x5C, 0)]).flat(),
    w(0x5C, 0x42), w(0x4C, 0x42), samples(20), w(0x5C, 0), samples(50)]],
  ['soft reset, mute, and the main and voice volumes at their extremes', [
    ...START,
    ...[0, 3, 7].flatMap((v) => voice(v, { srcn: 3, left: 0x80, right: 0x7F, adsr: [0x8F, 0xE0] })), w(0x4C, 0x89), samples(100),
    w(0x0C, 0x80), w(0x1C, 0x7F), samples(200), w(0x0C, 0x81), w(0x1C, 0x80), samples(200), w(0x6C, 0x40), samples(50),
    w(0x6C, 0x80), samples(50), w(0x6C, 0x00), w(0x4C, 0x89), samples(200)]],
  ['writes to ENVX, OUTX and ENDX between the clocks that update them', [
    ...START,
    ...voice(4, { srcn: 1, adsr: [0x8F, 0xE0] }), w(0x4C, 0x10), samples(20),
    ...Array.from({ length: 32 }, (_, k): Command[] => [k, w(0x48, 0x5A), w(0x49, 0xA5), w(0x7C, 0xFF), w(0x08, 0x33), 37]).flat(), samples(10)]],
];

// Random writes to every register among runs of clocks, after random bytes in the low 32 KiB of RAM (whose first
// bytes hold the sample table) and the voices keyed on, with key-on, key-off and FLG written more often than the
// others. DIR stays in the low 32 KiB and the echo buffer (ESA) in the high 32 KiB; KOFF keys off at most one voice;
// FLG's soft reset bit stays 0, and its mute bit is 1 in one write of FLG in 8.
function fuzz(seed: number): Command[] {
  const int = random(seed);
  const out: Command[] = [];
  for (let a = 0; a < 0x8000; a += 0x800) out.push(m(a, Array.from({ length: 0x800 }, () => int(256))));
  out.push(w(0x6C, 0x00), w(0x0C, 0x50), w(0x1C, 0xB0), w(0x5D, int(0x7F)), w(0x6D, 0x80 + int(0x40)), w(0x7D, int(4)));
  for (const v of VOICES) out.push(...voice(v, { srcn: int(256), pitch: int(0x4000), adsr: [0x80 | int(128), int(256)], gain: int(256) }));
  out.push(w(0x4C, 0xFF), samples(50));
  for (let i = 0; i < 800; i++) {
    const pick = int(10);
    const r = pick === 0 ? 0x4C : pick === 1 ? 0x5C : pick === 2 ? 0x6C : int(128);
    let v = int(256);
    if (r === 0x5C) v &= 1 << int(16);
    if (r === 0x5D) v &= 0x7F;
    if (r === 0x6C) v &= int(8) === 0 ? 0x7F : 0x3F;
    if (r === 0x6D) v |= 0x80;
    out.push(w(r, v));
    if (int(2) === 0) out.push(1 + int(300));
  }
  out.push(samples(500));
  return out;
}

// Every run of the corpus, by name.
export const RUNS: [string, Command[]][] = [
  ...SCENARIOS,
  ...[1, 2, 3, 4, 5, 6].map((seed): [string, Command[]] => [`random writes to every register, seed ${seed}`, fuzz(seed)]),
];

// The SHA-256 of snes_spc's bytes for each run, in the order of RUNS.
export const SNES_SPC_HEARD: string[] = [
  "c3e9707713792a2167558dacd5f833ed2aa38082dc70c4c5b927b71ba309b734",
  "19a10da89d6ed5d23c163e012d52d09c00dd98b072b27e646797c046fd10a866",
  "28390d006e2f1466288b2628c343dc46c9184da32bfbb530038c9723c7f7e363",
  "1f381dbc19a59ce04f1a65c4c0e31f8d8012b798232ed468cb952d78a41b3b10",
  "e45753a8072f4041773e6192c6ff495010f5598c21a0b779529321dd5011b5f3",
  "d0135790694ff0c356281f11cd5b8b88c634edf24827e12ff2371677e6b2318c",
  "37ded56763e5ca465c1f0afe44e8051024d938bd03590cf0a00ffb243e2c6f12",
  "8aaa4f78187106e4cf30322992804ef25298da4bc907de77b1bb8c25280dad5b",
  "9e5c1fa45f2efeaea2e803c2e822fdc03fd2949df3e3b30951cdecda208b91a6",
  "bcdaa956b757a8012d598855ed90a36f431571f484c7e8c9a47f3a1323a4356b",
  "9966858d72b6f2eb92a8501f4b156d4dbdb2603b9c37afb17027ebaf191dd9c3",
  "ed430297dc5f644fe759bc1be04954e468ee74be83dc3154573c998857237579",
  "08d882ab661b33f0f6faf83320b3f1596676fd141c0a0f2938696234695ba421",
  "d04271600be8d5df5c40115e46e26cecb829f5930b7e042a9945e14ad0db48c3",
  "58c4bf33dcfd0870501720f4abe608fd49e307acfa2ed818cca459dbbfa6d9fc",
  "06b4984e9302c3be040a98d3cc3628758573eab553ce8ddfa481db37623d3420",
];

// What the S-DSP (the root sdsp_bench) gives for a run, in the bytes test/sdsp-oracle.cpp writes.
export function heard(machine: Executor, commands: Command[]): Uint8Array {
  const ram = machine.memSlot('ram');
  const regs = machine.memSlot('dsp.regs');
  const left = machine.regSlot('dsp.out_left');
  const right = machine.regSlot('dsp.out_right');
  const out: number[] = [];
  const r = new Uint32Array(128);
  let clocks = 0;
  const run = (n: number) => {
    while (n > 0) {
      // the clock that makes a sample is clock 27 of each 32
      const toSample = (27 - (clocks % SAMPLE) + SAMPLE) % SAMPLE + 1;
      const k = Math.min(n, toSample);
      machine.run(k, [], () => false);
      clocks += k;
      n -= k;
      if (k === toSample) {
        const l = Number(machine.regValue(left));
        const rr = Number(machine.regValue(right));
        out.push(l & 0xFF, l >> 8, rr & 0xFF, rr >> 8);
        machine.copyMemory(regs, r);
        for (const b of r) out.push(b);
      }
      machine.setInput('wr', 0n);
    }
  };
  for (const c of commands) {
    if (typeof c === 'number') run(c);
    else if (c[0] === 'm') machine.writeMemory(ram, Uint32Array.from(c[2]), c[1]);
    else {
      machine.setInput('addr', BigInt(c[1]));
      machine.setInput('din', BigInt(c[2]));
      machine.setInput('wr', 1n);
      run(1);
    }
  }
  const all = new Uint32Array(0x10000);
  machine.copyMemory(ram, all);
  for (const b of all) out.push(b);
  return Uint8Array.from(out);
}

// The commands of a run as test/sdsp-oracle.cpp reads them.
export function oracleInput(commands: Command[]): string {
  const hex = (n: number, d = 2) => n.toString(16).padStart(d, '0');
  return commands.map((c) => (typeof c === 'number' ? `c ${c}` : c[0] === 'm' ? `m ${hex(c[1], 4)} ${c[2].map((b) => hex(b)).join('')}` : `w ${hex(c[1])} ${hex(c[2])}`)).join('\n') + '\n';
}

export function sdspSnesSpc(id: string, tier?: Tier): Check {
  return {
    id,
    machine: 'sdsp',
    async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
      const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'sdsp_bench');
      const make = tier ?? wasm;
      const items: ItemResult[] = [];
      RUNS.forEach(([name, commands], k) => {
        if (units && !units.includes(name)) return;
        const got = sha256(heard(make(design), commands));
        const ok = got === SNES_SPC_HEARD[k];
        items.push({ id: name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : [`SHA-256 ${got}; snes_spc's ${SNES_SPC_HEARD[k]}`] });
      });
      return { check: id, unit: 'run', items };
    },
  };
}

// The corpus on the WebAssembly tier (the other tiers agree with it by the machine's tier agreement check,
// checks/tiers.ts).
export const sdspSnesSpcWasm = sdspSnesSpc('sdsp-snes-spc', wasm);
