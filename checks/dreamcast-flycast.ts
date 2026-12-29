// The whole Dreamcast (machines/dreamcast) against that of Flycast (https://github.com/flyinghead/flycast, GPL-2.0) at revision
// FLYCAST_REVISION: UGM's own programs (checks/dreamcast-programs.ts) run on both, and what they read from the console's parts is the
// same, number for number.
//
// Each unit has the SHA-256 of what Flycast gives, driven by test/dreamcast-flycast-oracle.cpp; test/dreamcast-flycast.test.ts compiles
// Flycast at that revision (fetched at test time, never stored here, and nothing of its sources was read for UGM's descriptions) and
// requires that it gives exactly these hashes. The checks run on the WebAssembly tier.

import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import { above, call, CAME, DONE, elf, fill, programOf, queue, read, rest, ROW, take, wait, write } from './dreamcast-programs.ts';
import { dreamcastDisc } from './dreamcast-disc.ts';
import { startRom } from './dreamcast-start-rom.ts';
import { discImage } from './compact-discs.ts';
import { gunzip } from './i8088-singlestep.ts';
import { digest, sequence } from './saturn-ymir.ts';

export const FLYCAST_REVISION = 'fca27f0acddac84e997ecf4bfb2e6e12a8df8ecc';
const range = <T>(n: number, f: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => f(i));

const SYSTEM = 0xa05f6800;
const [NRM, EXT] = [SYSTEM + 0x100, SYSTEM + 0x104];
const MAPLE = 0xa05f6c00;
const COPIES = 0xa05f7800;
const PICTURE = 0xa05f8000;
const DATA = 0x8c200000; // what a program takes with it, and where it puts what is no answer
export const noise = (seed: number, count: number): number[] => { const n = sequence(seed); return range(count, () => ((n(65536) << 16) | n(65536)) >>> 0); };

const DRIVE = 0xa05f7000;
// A packet to the drive, and as many words of 16 bits as it is to give.
export function packet(bytes: number[], words = 0, copies = false): number[][] {
  const b = [...bytes, ...Array<number>(12 - bytes.length).fill(0)];
  const ends = [wait(1, DRIVE + 0x18, 0x88, 0), read(1, DRIVE + 0x9c), read(1, DRIVE + 0x84)];
  return [wait(1, DRIVE + 0x18, 0x88, 0), write(1, DRIVE + 0x84, copies ? 1 : 0), write(1, DRIVE + 0x90, 0), write(1, DRIVE + 0x94, 8), write(1, DRIVE + 0x9c, 0xa0), wait(1, DRIVE + 0x18, 0x88, 8),
    ...range(6, (i) => write(2, DRIVE + 0x80, b[2 * i] | (b[2 * i + 1] << 8))),
    ...(words ? [wait(1, DRIVE + 0x18, 0x88, 8), read(1, DRIVE + 0x90), read(1, DRIVE + 0x94), ...range(words, () => read(2, DRIVE + 0x80))] : []), ...(copies ? [] : ends)];
}
// `disc`: the program comes from a disc (discOf). `interrupts`: which interrupts came is compared too, those with these bits. `but`:
// the places in the row that are not compared.
// `held`: the buttons of the first controller that are held, by the numbers of machines/dreamcast.
export type Unit = { name: string; steps: number[][]; disc?: boolean; interrupts?: number; but?: number[]; held?: number };

// The picture's memory by both of its ways, and by every way into it.
const memory = (seed: number): number[][] => {
  const n = sequence(seed);
  const at = (): number => n(0x1ffff0) * 4;
  const [a, b, c] = [at(), at(), at()];
  return [
    fill(0xa5000000 + a, noise(seed, 32)), take(0xa4000000 + (((a >> 2) & ~1) << 3 & 0x7fffff), 8), take(0xa5000000 + a, 32),
    fill(0xa4000000 + b, noise(seed + 1, 32)), take(0xa5000000 + ((b >> 3) << 2) % 0x400000, 16), take(0xa5400000 + ((b >> 3) << 2) % 0x400000, 16), take(0xa6000000 + b, 32),
    ...range(8, (i) => write(([4, 2] as const)[i & 1], 0xa4000000 + c + 4 * i, noise(seed + 2, 8)[i])), take(0xa4000000 + c, 8),
    fill(DATA, noise(seed + 3, 64)), queue(DATA, 0x04000000 + (a & 0x7fffc0), 8), take(0xa4000000 + (a & 0x7fffc0), 64),
    queue(DATA + 32, 0x05000000 + (b & 0x7fffc0), 7), take(0xa5000000 + (b & 0x7fffc0), 56),
  ];
};
const texture = (seed: number, to: number, mode: number): number[][] => [
  fill(DATA | 0x20000000, noise(seed, 256)),
  write(4, SYSTEM + 0x84, mode), write(4, SYSTEM + 0x88, mode), write(4, NRM, 0x80000),
  write(4, 0xffa00020, DATA & 0x1fffffff), write(4, 0xffa00028, 32), read(4, 0xffa0002c), write(4, 0xffa0002c, 0x12c1), write(4, 0xffa00040, 0x8201),
  write(4, SYSTEM + 0x00, to), write(4, SYSTEM + 0x04, 1024), write(4, SYSTEM + 0x08, 1),
  wait(4, SYSTEM + 0x08, 1, 0), wait(4, NRM, 0x80000, 0x80000), read(4, SYSTEM + 0x04), read(4, 0xffa00028),
  take(0xa4000000 + (to & 0x7fffff), 256), take(0xa5000000 + (to & 0x3fffff), 32),
];
// A copy to or from the sound's or the picture's memory, by one of the system chip's lines.
const line = (at: number, there: number, bytes: number, back: number, bit: number, seed: number): number[][] => [
  fill(0xac200000, noise(seed, 256)), fill(0xa0000000 | there, noise(seed + 1, 256)), write(4, NRM, 1 << bit),
  write(4, at, there), write(4, at + 4, 0x0c200000), write(4, at + 8, (0x80000000 | bytes) >>> 0), write(4, at + 12, back), write(4, at + 16, 0), write(4, at + 20, 1), write(4, at + 24, 1),
  wait(4, at + 24, 1, 0), wait(4, NRM, 1 << bit, 1 << bit), take(back ? 0xac200000 : 0xa0000000 | there, 256),
];

export const pads = (question: number[], words: number, port = 0): number[][] => [
  fill(0xac200000, [0x80000000 | (port << 16) | (question.length - 1), 0x0c200400, ...question]), fill(0xac200400, Array<number>(words).fill(0x5a5a5a5a)),
  write(4, MAPLE + 0x8c, 0x6155404f), write(4, MAPLE + 0x80, 0xc3500000), write(4, MAPLE + 0x10, 0), write(4, MAPLE + 0x14, 1), write(4, NRM, 0x1000),
  write(4, MAPLE + 0x04, 0x0c200000), write(4, MAPLE + 0x18, 1), wait(4, MAPLE + 0x18, 1, 0), wait(4, NRM, 0x1000, 0x1000),
];
export const answer = (from: number, words: number): number[] => take(0xac200400 + 4 * from, words);

export const UNITS: Unit[] = [
  ...range(4, (k): Unit => ({ name: `the picture's memory by all its ways, ${k + 1}`, steps: memory(100 * k + 1) })),
  { name: 'pictures copied by the main processor to the picture\'s memory, dot for dot', steps: [...texture(5, 0x11000000, 0), ...texture(6, 0x11234560, 1), ...texture(7, 0x117f0000, 1)] },
  { name: 'copies to the sound\'s memory and back', steps: [...line(COPIES, 0x00810000, 1024, 0, 15, 10), ...line(COPIES, 0x00820020, 512, 1, 15, 12), ...line(COPIES + 0x20, 0x00830000, 992, 0, 16, 14)] },
  { name: 'copies to the picture\'s memory and back', steps: [...line(COPIES + 0x400, 0x04100000, 1024, 0, 11, 20), ...line(COPIES + 0x400, 0x05200000, 512, 1, 11, 22), ...line(COPIES + 0x400, 0x05300020, 96, 0, 11, 24)] },
  { name: 'the questions to a controller', steps: [rest(30000000), ...pads([0x00002000 | 1], 32), answer(0, 5), ...pads([0x01002000 | 9, 0x01000000], 6), answer(0, 5), ...pads([0x00406000 | 1], 6, 1), answer(0, 1), ...pads([0x01002000 | 9, 0x02000000], 6), answer(0, 1)] },
  { name: 'a controller whose buttons are held', held: 0b100101001, steps: [rest(30000000), ...pads([0x01002000 | 9, 0x01000000], 6), answer(0, 4)] },
  { name: 'the questions to a memory card', steps: [rest(30000000), ...pads([0x00000100 | 1], 32), answer(0, 5), ...pads([0x02000100 | 10, 0x02000000, 0], 10), answer(0, 5), answer(6, 2), ...pads([0x02000100 | 11, 0x02000000, 0xff000000], 134), answer(0, 3)] },
  { name: 'a block written to a memory card, and pictures for its screen', steps: [rest(30000000),
    ...range(4, (k) => [...pads([0x22000100 | 12, 0x02000000, 0x20000000 | (k << 8), ...noise(40 + k, 32)], 4), answer(0, 1)]).flat(),
    ...pads([0x02000100 | 13, 0x02000000, 0x20000400], 4), answer(0, 1), ...pads([0x02000100 | 11, 0x02000000, 0x20000000], 134), answer(0, 131),
    ...pads([0x02000100 | 10, 0x04000000, 0], 6), answer(0, 3), ...pads([0x32000100 | 12, 0x04000000, 0, ...noise(50, 48)], 4), answer(0, 1), ...pads([0x02000100 | 11, 0x01000000, 0], 4), answer(0, 1)] },
  { name: 'interrupts of the system chip, each at the levels that it is sent to', interrupts: 0x89000, steps: [
    write(4, SYSTEM + 0x130, 0x1000), write(4, SYSTEM + 0x120, 0x8000), write(4, SYSTEM + 0x110, 0x80000), write(4, NRM, 0xffffffff), above(0), rest(30000000), write(4, NRM, 0xffffffff),
    ...pads([0x01002000 | 9, 0x01000000], 6).filter((x) => x[0] !== 3), rest(100000), ...line(COPIES, 0x00810000, 1024, 0, 15, 10).filter((x) => x[0] !== 3 && x[0] !== 5), rest(100000),
    ...texture(5, 0x11000000, 0).filter((x) => x[0] < 2 || x[0] === 4), rest(100000), wait(4, NRM, 0x89000, 0), above(10), write(4, SYSTEM + 0x120, 0x1000), write(4, SYSTEM + 0x130, 0), write(4, SYSTEM + 0x110, 0x1000), write(4, MAPLE + 0x18, 1), rest(100000), wait(4, NRM, 0x89000, 0), above(0), rest(1000)] },
  { name: 'colours of films, turned into dots', steps: [
    fill(DATA | 0x20000000, noise(60, 384)), write(4, PICTURE + 0x148, 0x100000), write(4, PICTURE + 0x14c, 0x00000101), queue(DATA, 0x10800000, 48), rest(100000), take(0xa4100000, 512)] },
  { name: 'the sound chip\'s registers, its timers and its memory by the main processor', steps: [
    write(4, 0xa0702c00, 1), ...range(16, (i) => write(4, 0xa0700000 + 0x80 * i + 4 * (i % 12), noise(70, 16)[i] & [0x7ff, 0xffff, 0xffff, 0xffff, 0xffdf, 0x7fff, 0x7bff, 0xffff, 0xff, 0xf1f, 0xffff, 0x1fff][i % 12])), ...range(16, (i) => read(4, 0xa0700000 + 0x80 * i + 4 * (i % 12))),
    write(4, 0xa07028a4, 0x7ff), write(4, 0xa07028b4, 0x40), write(4, 0xa07028b8, 0), write(4, 0xa07028bc, 0x7ff), write(4, 0xa0702890, 0x7f0), rest(2000000), read(4, 0xa07028a0), read(4, 0xa07028b8), write(4, 0xa07028bc, 0x40), read(4, 0xa07028b8),
    ...range(8, (i) => write(([1, 2, 4] as const)[i % 3], 0xa0800100 + 4 * i, noise(71, 8)[i])), take(0xa0800100, 8)] },
  { name: 'a program of the sound processor', steps: [
    // It adds the words that the main processor leaves for it, and says when it is done.
    write(4, 0xa0702c00, 1), fill(0xa0800000, [0xea000006, ...range(7, () => 0xeafffffe), 0xe3a00c02, 0xe3a01010, 0xe3a02000, 0xe4903004, 0xe0822003, 0xe0222382, 0xe2511001, 0x1afffffa, 0xe5802000, 0xe3a03001, 0xe5803004, 0xeafffffe]),
    fill(0xa0800200, [...noise(72, 16), 0, 0]), write(4, 0xa0702c00, 0), wait(4, 0xa0800244, 1, 1), read(4, 0xa0800240)] },
  // 212: whether the end of the disc's first area counts as sound (as its last track does) or as data. The two differ, and no source of
  // UGM's says which is right. 2498, 2509, 2520: the drive's state after it has read. Flycast says that it plays; here and in Deecy it
  // pauses.
  { name: 'the disc\'s drive, asked by packets', disc: true, but: [212, 2498, 2509, 2520], steps: [
    ...packet([0x00]), ...packet([0x14, 0, 0, 1, 0x98], 204), ...packet([0x14, 1, 0, 1, 0x98], 204),
    ...packet([0x30, 0x20, 0, 0xb0, 0x6e, 0, 0, 0, 0, 0, 1], 1024), ...packet([0x30, 0x20, 0, 0, 0xa6, 0, 0, 0, 0, 0, 1], 1024), ...packet([0x15, 0, 0, 0, 6], 3), ...packet([0x15, 0, 1, 0, 6], 3), ...packet([0x15, 0, 2, 0, 6], 3),
    ...packet([0x13, 0, 0, 0, 10], 5), ...packet([0x55]), ...packet([0x13, 0, 0, 0, 10], 5)] },
  { name: 'the disc read by the system chip\'s own copying', disc: true, steps: [
    write(4, NRM, 0x4000), ...packet([0x30, 0x20, 0, 0xb0, 0x5e, 0, 0, 0, 0, 0, 5], 0, true), ...range(5, (k) => [
      write(4, DRIVE + 0x404, 0x0c240000 + 0x1000 * k), write(4, DRIVE + 0x408, 2048), write(4, DRIVE + 0x40c, 1), write(4, DRIVE + 0x4b8, 0x8843407f), write(4, DRIVE + 0x414, 1), write(4, DRIVE + 0x418, 1),
      wait(4, DRIVE + 0x418, 1, 0), wait(4, NRM, 0x4000, 0x4000), read(4, DRIVE + 0x4f8), write(4, NRM, 0x4000), take(0xac240000 + 0x1000 * k, 512)]).flat(), wait(1, DRIVE + 0x18, 0x88, 0), read(1, DRIVE + 0x9c)] },
];


export const discOf = (unit: Unit): Map<string, Uint8Array> => dreamcastDisc('UGM', [
  { name: '1ST_READ.BIN', data: programOf(unit.steps) }, { name: 'NOISE.BIN', data: new Uint8Array(Uint32Array.from(noise(80, 0x1000)).buffer) },
]);

export function consoleOf(sources: { file: string; text: string }[], archive: Uint8Array): (unit: Unit) => ArrayLike<number> {
  const designs = [1, 0].map((p) => elaborate(sources, `dreamcast(PROGRAM = ${p})`));
  const rom = startRom(archive);
  return (unit) => {
    const design = designs[unit.disc ? 1 : 0];
    const s = new Session(design, wasm);
    s.load('bios', rom);
    s.setInput('keys_1', BigInt(unit.held ?? 0));
    if (unit.disc) { const files = discOf(unit); s.load('disc', discImage({ sheet: 'disc.gdi', files })); }
    else { s.load('program', elf(programOf(unit.steps))); }
    const ram = design.mems.findIndex((m) => m.path === 'board.ram');
    const word = (at: number): number => range(4, (i) => Number(s.machine.memValue(ram, (at & 0xffffff) + i))).reduce((v, b, i) => v + b * 2 ** (8 * i), 0);
    for (let i = 0; i < 200 && word(DONE) !== 1; i++) s.run(20000);
    return resultOf(unit, word);
  };
}
// What a program has read, from the main memory's words.
export function resultOf(unit: Unit, word: (at: number) => number): number[] {
  if (word(DONE) !== 1) return [];
  return [...range(word(DONE + 4), (i) => (unit.but?.includes(i) ? 0 : word(ROW + 4 * i))), ...range(unit.interrupts ? word(DONE + 8) : 0, (i) => (word(CAME + 4 * i) & (i & 1 ? unit.interrupts! : 0xffff)) >>> 0)];
}
// The orders for test/dreamcast-flycast-oracle.cpp that run a unit, and the place of a word in what it writes.
export const ordersOf = (unit: Unit): number[] => [8, unit.held ?? 0, 2, 120, 4, 0x8c200000, 0x80000];
export const placeOf = (at: number): number => ((at & 0xffffff) - 0x200000) >> 2;

export const DREAMCAST_FILES = [
  'dreamcast/dreamcast', 'dreamcast/drive', 'dreamcast/maple', 'compact-disc/compact-disc', 'arm946e-s/arm946e-s', 'arm7tdmi/multiplier', 'arm7tdmi/thumb', 'aica/aica', 'powervr2/accelerator', 'powervr2/colours',
  'powervr2/numbers', 'powervr2/powervr2', 'powervr2/tiles', 'webassembly/float', 'webassembly/number', 'lua/elementary', 'sh4/arithmetic', 'sh4/instructions', 'sh4/sh4',
].map((f) => `machines/${f}.ugm`);

// The Shinonome fonts' archive, as machines/dreamcast/setups.json pins it, whose characters are in UGM's start-up program.
export async function fontsArchive(env: Pick<CheckEnv, 'text' | 'fetch'>): Promise<Uint8Array> {
  const pin = (JSON.parse(await env.text('machines/dreamcast/setups.json')) as { upstream: Record<string, { url: string; sha256: string }> }).upstream.shinonome;
  const file = await env.fetch(pin.url);
  if (sha256(file) !== pin.sha256) throw new Error('the Shinonome fonts are not the file that machines/dreamcast/setups.json pins');
  return gunzip(file);
}

// For each unit, the first 8 bytes of the SHA-256 of what Flycast gives, in hexadecimal digits.
export const SAW: readonly string[] = [
  '06dd4b5b55fc9b8e', 'e559b50b2c6f4731', '4d7d15ee09b7cf6d', '2dff0bf523b10c1d', '2c7253c0bf2ce30e', 'd2fc0b14b47e6e42', 'ce9046ce34f5060a', '0cfdcb2681fd7976', 'f41578489c8399f4',
  'f94ea720ebd00ecd', '89b9efbac10b2eec', '5ae280e57312136b', '34292f02fba4b5ce', 'ee437d0f9484501b', 'b81034d2b63bdd93', '2950c8f1bd9b6b4a', '29ace2ba543203a7',
];

export const dreamcastFlycast: Check = {
  id: 'dreamcast-flycast',
  machine: 'dreamcast',
  async run(env: CheckEnv): Promise<CheckResult> {
    const run = consoleOf(await Promise.all(DREAMCAST_FILES.map(async (file) => ({ file, text: await env.text(file) }))), await fontsArchive(env));
    const items = UNITS.map((u, i): ItemResult => {
      const ok = digest([run(u)]) === SAW[i];
      return { id: u.name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['what it gives differs from what was recorded'] };
    });
    return { check: 'dreamcast-flycast', unit: 'program', items };
  },
};
