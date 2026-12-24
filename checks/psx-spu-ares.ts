// The PlayStation's sound unit (machines/psx-spu) against that of the emulator ares
// (https://github.com/ares-emulator/ares, ISC).
// The corpus is UGM's own: the runs below (ADPCM blocks written to the unit's memory, register writes among runs of
// samples), each with the SHA-256 of what ares's unit gives for it at revision ARES_REVISION, driven by
// test/psx-spu-ares-oracle.cpp: after each sample every voice's envelope, the voices that have reached their end and
// the interrupt's flag, and at the end the sound and the 512 KiB of memory. test/psx-spu.test.ts builds ares at that
// revision (fetched at test time, never stored here) and requires that it gives exactly these hashes. The check runs
// each run on the WebAssembly tier and requires the same bytes. The unit of the result is one run.

import { elaborate } from '../src/elaborate.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { Executor, Tier } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';

export const ARES_REVISION = '99a40a48677075c4b6b120ef69c656fe48fbed98';
export const FILES = ['machines/psx-spu/psx-spu.ugm'];

// A run: bytes written to the memory from an address, a halfword written to a register (1F801C00h + its number), or a
// number of samples; or the sound of the disc from then on, left and right.
export type Command = ['m', number, number[]] | ['w', number, number] | ['d', number, number] | number;

const w = (r: number, v: number): Command => ['w', r, v & 0xFFFF];
const both = (r: number, v: number): Command[] => [w(r, v), w(r + 2, v >>> 16)];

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

// An ADPCM block of 28 samples of 4 bits; the flags: 1 the last, 2 go on at the repeat address, 4 the repeat address.
const block = (shift: number, filter: number, flags: number, nibbles: number[]): number[] =>
  [(filter << 4) | shift, flags, ...Array.from({ length: 14 }, (_, i) => (nibbles[2 * i]! & 15) | ((nibbles[2 * i + 1]! & 15) << 4))];
const wave = (k: number) => Array.from({ length: 28 }, (_, i) => Math.round(7.4 * Math.sin((2 * Math.PI * (i + 28 * k)) / 28 + k)));

const SINE = 0x1000;   // a looped wave of one block
const SHAPES = 0x2000; // every shift with every filter (80 blocks), looped to its third block
const SHOT = 0x3000;   // three blocks, the last ending the voice
const LOUD = 0x4000;   // full-scale steps, looped
const SAMPLES: Command[] = [
  ['m', SINE, [...block(0, 0, 4, wave(0)), ...block(0, 0, 3, wave(1))]],
  ['m', SHAPES, Array.from({ length: 80 }, (_, k) => block(k % 16, k >> 4, k === 79 ? 3 : k === 2 ? 4 : 0, wave(k))).flat()],
  ['m', SHOT, [...block(1, 0, 4, wave(2)), ...block(1, 1, 0, wave(3)), ...block(1, 2, 1, wave(4))]],
  ['m', LOUD, [...block(0, 0, 4, wave(0).map((v) => (v < 0 ? 8 : 7))), ...block(0, 0, 3, wave(3).map((v) => (v < 0 ? 8 : 7)))]],
];

type Voice = { left?: number; right?: number; pitch?: number; from?: number; attack?: number; sustain?: number };
const voice = (v: number, o: Voice): Command[] => {
  const r = 16 * v;
  return [w(r, o.left ?? 0x1800), w(r + 2, o.right ?? 0x1400), w(r + 4, o.pitch ?? 0x1000), w(r + 6, (o.from ?? SINE) >> 3),
    w(r + 8, o.attack ?? 0x00FF), w(r + 10, o.sustain ?? 0x1FC0)];
};
const VOICES = Array.from({ length: 24 }, (_, v) => v);
const KEY_ON = 0x188, KEY_OFF = 0x18C, MODULATE = 0x190, NOISE = 0x194, ECHO = 0x198, CONTROL = 0x1AA;
const START: Command[] = [...SAMPLES, w(0x180, 0x3000), w(0x182, 0x2C00), w(CONTROL, 0xC000)];

// The echo's 32 registers for a small hall with a work area at 60000h.
const HALL = [0x01A5, 0x0139, 0x6000, 0x5000, 0x4C00, 0xB800, 0xBC00, 0xC000, 0x6000, 0x5C00, 0x15BA, 0x11BB, 0x14C2, 0x10BD, 0x11BC, 0x0DC1,
  0x11C0, 0x0DC3, 0x0DC0, 0x09C1, 0x0BC4, 0x07C1, 0x0A00, 0x06CD, 0x09C2, 0x05C1, 0x05C0, 0x041A, 0x0274, 0x013A, 0x8000, 0x8000];
const hall = (work: number): Command[] => [w(0x1A2, work >> 3), ...HALL.map((v, k) => w(0x1C0 + 2 * k, v))];

const SCENARIOS: [string, Command[]][] = [
  ['each voice in turn: attack, decay, sustain and release, at its own pitch', [
    ...START,
    ...VOICES.flatMap((v): Command[] => [...voice(v, { pitch: 0x0400 + 0x2A5 * v, attack: ((v & 1) << 15) | ((20 + 2 * v) << 8) | ((v % 8) << 4) | (v % 14), sustain: (v % 4) << 14 | ((30 + v) << 6) | ((v & 2) << 4) | (4 + v / 2) }),
      ...both(KEY_ON, 1 << v), 400, ...both(KEY_OFF, 1 << v), 150])]],
  ['ADPCM blocks with every shift and every filter, looped, at several pitches', [
    ...START,
    ...[0x0400, 0x1000, 0x1C37, 0x3FFF, 0x5000].flatMap((pitch, k): Command[] => [...voice(k, { from: SHAPES, pitch }), ...both(KEY_ON, 1 << k), 1500])]],
  ['volumes that sweep, up and down, by lines and curves, of the voices and the mixer', [
    ...START,
    ...VOICES.map((v) => voice(v, { left: 0x2000 + 0x80 * v, right: 0x7000 })).flat(), ...both(KEY_ON, 0xFFFFFF), 20,
    ...VOICES.flatMap((v) => [w(16 * v, 0x8000 | ((v & 7) << 12) | (20 + v)), w(16 * v + 2, 0x8000 | (((v + 3) & 7) << 12) | (30 + 2 * v))]), 1500,
    w(0x180, 0xA028), w(0x182, 0x8030), 800, w(0x180, 0xC02A), w(0x182, 0x907F), 800]],
  ['a voice that ends, one whose repeat address the program sets, and the marks of their ends', [
    ...START,
    ...voice(2, { from: SHOT }), ...both(KEY_ON, 1 << 2), 120, ...both(0x19C, 0), 30,
    ...voice(20, { from: SINE, pitch: 0x3000 }), ...both(KEY_ON, 1 << 20), 10, w(16 * 20 + 14, SHAPES >> 3), 600]],
  ['pitch modulation from each voice to the next', [
    ...START,
    ...VOICES.flatMap((v) => voice(v, { from: v % 3 === 1 ? SHAPES : SINE, pitch: 0x0300 + 0x141 * v })),
    ...both(KEY_ON, 0xFFFFFF), 200, ...both(MODULATE, 0xFFFFFF), 600, ...both(MODULATE, 0xAAAAAA), 300]],
  ['noise at every rate', [
    ...START,
    ...VOICES.flatMap((v) => voice(v, { left: v & 1 ? 0 : 0x0800, right: v & 1 ? 0x0800 : 0 })), ...both(KEY_ON, 0xFFFFFF), ...both(NOISE, 0x5A5A5B),
    ...Array.from({ length: 64 }, (_, k): Command[] => [w(CONTROL, 0xC000 | (k << 8)), 60]).flat()]],
  ['echo through a hall, its work area moved and its writes held off', [
    ...START, ...hall(0x60000), w(0x184, 0x3000), w(0x186, 0x2800), w(CONTROL, 0xC080), ...both(ECHO, 0x00FF0F),
    ...VOICES.flatMap((v) => voice(v, { from: [SINE, SHAPES, SHOT, LOUD][v % 4]!, pitch: 0x0600 + 0x150 * v, attack: 0x0FE0 | (v % 10) })), ...both(KEY_ON, 0xFFFFFF), 4000,
    ...both(KEY_OFF, 0xFFFFFF), 1500, w(CONTROL, 0xC000), 500, w(0x1A2, 0x7C000 >> 3), w(CONTROL, 0xC080), ...both(KEY_ON, 0x0F0F0F), 3000]],
  ['the interrupt at an address that a voice, the captured samples or the echo reaches', [
    ...START, w(0x1A4, (SHAPES + 0x40) >> 3), w(CONTROL, 0xC040), ...voice(3, { from: SHAPES }), ...both(KEY_ON, 1 << 3), 200,
    w(CONTROL, 0xC000), 5, w(0x1A4, 0x0C80 >> 3), w(0x1AC, 0x000C), w(CONTROL, 0xC040), 600,
    w(CONTROL, 0xC000), ...hall(0x70000), w(0x1A4, 0x74000 >> 3), w(CONTROL, 0xC0C0), 12000]],
  ['mute, the unit off, and the volumes at their extremes', [
    ...START,
    ...[0, 7, 23].flatMap((v) => voice(v, { from: LOUD, left: 0x7FFF, right: 0x4000 })), ...both(KEY_ON, 0x800081), 100,
    w(0x180, 0x4000), w(0x182, 0x3FFF), 200, w(CONTROL, 0x8000), 100, w(CONTROL, 0x4000), 100, w(CONTROL, 0xC000), 100]],
];

// A new sample of the disc's sound for each sample.
const disc = (seed: number, samples: number): Command[] => {
  const int = random(seed);
  return Array.from({ length: samples }, (): Command[] => [['d', int(0x10000), int(0x10000)], 1]).flat();
};

// Random writes to every register but those of the transfers, among runs of samples, after random bytes in the memory
// and all voices keyed on. The echo's two volumes stay positive: machines/psx-spu says where it leaves ares there.
function fuzz(seed: number): Command[] {
  const int = random(seed);
  const out: Command[] = [];
  for (let a = 0; a < 0x80000; a += 0x800) out.push(['m', a, Array.from({ length: 0x800 }, () => int(256))]);
  out.push(w(0x180, 0x3FFF), w(0x182, 0x3FFF), w(CONTROL, 0xC080), w(0x1A2, 0xC000 + int(0x3000)));
  for (const v of VOICES) out.push(...voice(v, { left: int(0x4000), right: int(0x4000), from: int(0x80000), pitch: int(0x4000), attack: int(0x10000), sustain: int(0x10000) }));
  for (let r = 0x1C0; r < 0x200; r += 2) out.push(w(r, int(0x10000)));
  out.push(...both(KEY_ON, 0xFFFFFF), 50);
  for (let i = 0; i < 500; i++) {
    const pick = int(8);
    const r = pick === 0 ? KEY_ON + 2 * int(2) : pick === 1 ? KEY_OFF + 2 * int(2) : pick === 2 ? CONTROL : 2 * int(0x100);
    if (r >= 0x1A6 && r < 0x1C0 && r !== CONTROL || r === 0x1A0) continue;
    const v = int(0x10000);
    out.push(w(r, r === CONTROL ? v & 0xFFC0 | (int(4) ? 0xC000 : 0) : r === 0x184 || r === 0x186 ? v & 0x7FFF : v));
    if (int(2) === 0) out.push(1 + int(20));
  }
  out.push(500);
  return out;
}

// Every run of the corpus, by name.
export const RUNS: [string, Command[]][] = [
  ...SCENARIOS,
  ...[1, 2, 3, 4].map((seed): [string, Command[]] => [`random writes to the registers, seed ${seed}`, fuzz(seed)]),
  ['the sound of the disc: captured, at its volumes, alone and among voices, and with an echo', [
    ...START, ...hall(0x60000), w(0x184, 0x3000), w(0x186, 0x2800), ...disc(5, 600),
    w(0x1B0, 0x7FFF), w(0x1B2, 0x4000), w(CONTROL, 0xC001), ...disc(6, 600), w(0x1B0, 0x9000), w(0x1B2, 0x2345), ...disc(7, 200),
    ...VOICES.flatMap((v) => voice(v, { from: v % 2 ? SHAPES : SINE, pitch: 0x0500 + 0x123 * v })), ...both(KEY_ON, 0xFFFFFF), ...disc(8, 300),
    w(CONTROL, 0xC085), ...disc(9, 1500), w(CONTROL, 0xC084), ...disc(10, 600)]],
];

// The SHA-256 of ares's bytes for each run, in the order of RUNS.
export const ARES_HEARD: string[] = [
  'd92f4b36f9f84edc24894781e29b643897db38310af06a97c622475a5b36a5b1',
  'f38394dcb668352af0de80a47b78f9039f3b0b25a0dfa3900cc1d01add0f0022',
  '4980aa39cd933cc4e41d3c36a6d0bb39ceb80468e4dc017bea2881784db226bd',
  '79b621eefe859f0e5312627feb534122b709654a2ce1415dc34fb385056374cd',
  '3d8abb3ce76ecee73e68c812c7aae831e70c63fa5f29f3fef4c9862f5500ce34',
  '7a956f5905c731639ebf55f8b558d5a89e414a4103b12f62c7edd9f6f169fa17',
  '297b81f544ee1fe16f5f9bc9e7130602b274440aa110c17c21583ac99ee8dd87',
  'c4290061791b6422898cf8fa752d38216eddc2f338865f39d9addef6991d4c77',
  'bc7792b5391a8138d08643073f70d6b9bc0af57281781908c43f7a85341bec54',
  'ca4875cdaf33a3da5b197ed2c3b4ba0eaf8d9332eebe5e197da74e77f7087b91',
  '28df6f63faaf5b4f705c79cd982f071c78e796c13f5e781d873db3da26cd0d1a',
  '8f6bb3ad42cecf5a21b2fb5524524318df1df326e0637d5c97d4e0d230af8dcd',
  '19e04a8de260317b7a95c3dabe18f9ac6ea82e563276f9be14e5474ffbdd8da8',
  'ada94bbe0de78b03189c0627e602f9f14b1afa1bfc325ba0510c78a6891d6d28',
];

// The unit makes a sample every 768 ticks (of one clock each), in the first 28 of them. Each sample here starts at the
// last clock before it and ends when it is made, so that the writes among them, one a tick, do not count.
const LAST = 767n;
const TICKS = 30;

// What the unit (the root psx_spu) gives for a run, in the bytes that test/psx-spu-ares-oracle.cpp writes.
export function heard(machine: Executor, commands: Command[]): Uint8Array {
  const memory = machine.memSlot('memory');
  const levels = machine.memSlot('level');
  const [passed, moved, left, right, ended, flagged] = ['passed', 'moved', 'out_left', 'out_right', 'ended', 'flagged'].map((r) => machine.regSlot(r));
  const out: number[] = [];
  const sound: number[] = [];
  const half = (to: number[], v: number) => { to.push(v & 0xFF, v >> 8 & 0xFF); };
  const level = new Uint32Array(24);
  for (const c of commands) {
    if (typeof c === 'number') {
      for (let i = 0; i < c; i++) {
        machine.setRegValue(passed!, LAST);
        machine.setRegValue(moved!, 0n);
        machine.run(TICKS, [], () => false);
        machine.copyMemory(levels, level);
        for (const v of level) half(out, v);
        const e = Number(machine.regValue(ended!));
        half(out, e);
        half(out, e >> 16);
        out.push(Number(machine.regValue(flagged!)));
        half(sound, Number(machine.regValue(left!)));
        half(sound, Number(machine.regValue(right!)));
      }
    } else if (c[0] === 'm') {
      const halves = Uint32Array.from({ length: c[2].length / 2 }, (_, i) => c[2][2 * i]! | (c[2][2 * i + 1]! << 8));
      machine.writeMemory(memory, halves, c[1] / 2);
    } else if (c[0] === 'd') {
      machine.setInput('disc_left', BigInt(c[1]));
      machine.setInput('disc_right', BigInt(c[2]));
    } else {
      const high = c[1] >> 1 & 1;
      machine.setInput('address', BigInt(c[1] & ~3));
      machine.setInput('lanes', high ? 12n : 3n);
      machine.setInput('wdata', BigInt(high ? c[2] * 65536 : c[2]));
      machine.setInput('write', 1n);
      machine.setRegValue(passed!, 0n);
      machine.setRegValue(moved!, 0n);
      machine.run(1, [], () => false);
      machine.setInput('write', 0n);
    }
  }
  const all = new Uint32Array(0x40000);
  machine.copyMemory(memory, all);
  const bytes = new Uint8Array(out.length + sound.length - 4 + 0x80000);
  bytes.set(out);
  bytes.set(sound.slice(0, -4), out.length);
  all.forEach((v, i) => {
    bytes[bytes.length - 0x80000 + 2 * i] = v;
    bytes[bytes.length - 0x80000 + 2 * i + 1] = v >> 8;
  });
  return bytes;
}

// The commands of a run as test/psx-spu-ares-oracle.cpp reads them.
export function oracleInput(commands: Command[]): string {
  const hex = (n: number, d = 2) => n.toString(16).padStart(d, '0');
  return commands.map((c) => (typeof c === 'number' ? `s ${c}` : c[0] === 'm' ? `m ${hex(c[1], 5)} ${c[2].map((b) => hex(b)).join('')}` : `${c[0]} ${hex(c[1], 3)} ${hex(c[2], 4)}`)).join('\n') + '\n';
}

export function psxSpuAres(id: string, tier?: Tier): Check {
  return {
    id,
    machine: 'psx-spu',
    async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
      const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'psx_spu');
      const make = tier ?? wasm;
      const items: ItemResult[] = [];
      RUNS.forEach(([name, commands], k) => {
        if (units && !units.includes(name)) return;
        const got = sha256(heard(make(design), commands));
        const ok = got === ARES_HEARD[k];
        items.push({ id: name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : [`SHA-256 ${got}; ares's ${ARES_HEARD[k]}`] });
      });
      return { check: id, unit: 'run', items };
    },
  };
}

// The corpus on the WebAssembly tier (the other tiers agree with it by the machine's tier agreement check,
// checks/tiers.ts).
export const psxSpuAresWasm = psxSpuAres('psx-spu-ares', wasm);
