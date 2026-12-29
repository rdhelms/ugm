// The Dreamcast's sound chip (machines/aica) against recordings of a console: caique's test programs (MIT) ran on a Dreamcast, and
// its repository holds what they read (the folders model/tests/*/hw, each with the console's messages). Here the chip is set up as
// those programs set it up:
//   dsp_unpack  each of the 65,536 words of 16 bits that the processor for echoes can read from the memory, as it unpacks them
//   sgc_level   what a slot that plays one constant sample sends to that processor, for each loudness and each strength of
//               sending, and for 256 samples at 4 loudnesses
//   sgc_pitch   4,096 pseudo-random samples played round at 16 pitches, four slots at a time: 6,976 numbers of each slot, in a row.
//               A recording begins some samples before the slots do; one distance must fit all four.

import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { sha256 } from '../src/sha256.ts';
import { CAIQUE_REVISION, PLAIN, RAM, chip, play, voice, write, type Voice } from './aica-caique.ts';

const RECORDINGS: Record<string, string> = {
  'dsp_unpack/hw/unpack.bin': '278e38a275915e12dc57cd585ce110470f980f97405e18420106ff736c8bbd0c',
  'sgc_level/hw/sgc_level.txt': '2f75ecd8dcce456c5a1e8cb99b50bf6bac56d00440a80baa595eb5f0856340b8',
  'sgc_pitch/hw/pi_0.bin': '3183bed82652a358bf57d92c18c94618f0b8d00d1f65a650a591fa031c832c8c',
  'sgc_pitch/hw/pi_1.bin': '4d480cce489142164ef6469ece59b16e186a7d4b16391580c42b4b7f87b31dd0',
  'sgc_pitch/hw/pi_2.bin': '59633a51a38665f27d333490e06fc23ddb57600cb133dd0e5b84b7f390e1506e',
  'sgc_pitch/hw/pi_3.bin': 'b8a93aa7bb23caa8cd6d8aabb86fe1ae6e0b47c01727f32ca304a4ac0b911c16',
  'sgc_pitch/hw/sample.bin': '70f41018790abbfa0e417129b1c528e1cb1621cf766460ce4e1c839436b05d4e',
};
async function recording(env: CheckEnv, name: string): Promise<Uint8Array> {
  const bytes = await env.fetch(`https://raw.githubusercontent.com/skmp/caique-rtl/${CAIQUE_REVISION}/model/tests/${name}`);
  if (sha256(bytes) !== RECORDINGS[name]) throw new Error(`${name} is not the recording that this check was written for`);
  return bytes;
}
type Chip = ReturnType<typeof chip>;
const signed = (x: number): number => (x << 12) >> 12; // 20 bits
const item = (id: string, wrong: string[], total: number): ItemResult => ({ id, passed: total - wrong.length, total, failures: wrong.slice(0, 5) });
const HELD: Partial<Voice> = { rise: 31, release: 31, height: 15, cut: [0x1ff8, 0x1ff8, 0x1ff8, 0x1ff8, 0x1ff8], rates: [31, 31, 31, 31] };

function unpacking(run: Chip, bytes: Uint8Array): ItemResult {
  const saw = new Uint32Array(bytes.slice().buffer);
  const step = (i: number, words: number[]): number[] => words.flatMap((x, w) => write(0x3400 + i * 16 + w * 4, x));
  const orders: number[] = write(0x2804, RAM >>> 11); // the words lie at the memory's 16th word from there
  for (let j = 0; j < 30; j++) orders.push(...write(0x3200 + j * 4, 16 + j), ...step(2 * j + 1, [0, j > 0 ? 0x40 | ((j - 1) << 1) : 0, 0xa000, j << 9]));
  orders.push(...step(61, [0, 0x40 | (29 << 1), 0, 0]));
  for (let base = 0; base < 65536; base += 30) {
    orders.push(4, RAM + 32, 15, ...Array.from({ length: 15 }, (_, i) => (((base + 2 * i + 1) & 0xffff) * 65536) + ((base + 2 * i) & 0xffff)), ...play(3));
    for (let j = 0; j < 30; j++) orders.push(2, 0x4400 + j * 8 + 4, 2, 0x4400 + j * 8);
  }
  const got = run(orders);
  const wrong: string[] = [];
  for (let w = 0; w < 65536; w++) {
    const at = Math.floor(w / 30) * (15 + 60) + 15 + (w % 30) * 2;
    const value = ((got[at] & 0xffff) << 8) | (got[at + 1] & 0xff);
    if (value !== saw[w]) wrong.push(`word ${w.toString(16)}: ${value.toString(16)}, the console ${saw[w].toString(16)}`);
  }
  return item('words of the memory that the processor for echoes unpacks', wrong, 65536);
}

function levels(run: Chip, text: string): ItemResult[] {
  const v: Voice = { ...PLAIN, ...HELD, send: 15, loud: 0, end: 32 };
  const parts: { name: string; settings: { sample: number; level: number; send: number; full?: number; loud?: number; side?: number; open?: number; q?: number }[]; saw: number[] }[] = [];
  const numbers = (from: string, to: string): string => { const a = text.indexOf(from); return text.slice(a + from.length, text.indexOf(to, a + from.length)); };
  const list = (s: string): number[] => s.trim().split(/\s+/).map(Number);
  const all = (n: number): number[] => Array.from({ length: n }, (_, i) => i);
  const samples = [32767, 16384, -32768, 257];
  parts.push({ name: 'each loudness of 4 samples', settings: samples.flatMap((sample) => all(256).map((level) => ({ sample, level, send: 15 }))),
    saw: samples.flatMap((sample) => list(numbers(`L1 sample ${sample} TL 0..255:`, 'L'))) });
  parts.push({ name: 'each strength of sending', settings: all(16).map((send) => ({ sample: 32767, level: 0, send })), saw: list(numbers('IMXL 0..15:', '\n')) });
  for (const level of [0, 1, 16, 100]) {
    const pairs = list(numbers(`L3 TL ${level} samples -32768..32767 step 257:`, '\n\n').replaceAll(':', ' '));
    parts.push({ name: `256 samples at loudness ${level}`, settings: all(256).map((i) => ({ sample: pairs[2 * i], level, send: 15 })), saw: all(256).map((i) => pairs[2 * i + 1]) });
  }
  const mixed = [...numbers('L4 (TL,IMXL) -> MIXS:', '\n').matchAll(/\((\d+),(\d+)\)=(-?\d+)/g)].map((m) => m.slice(1).map(Number));
  parts.push({ name: 'loudness and strength together', settings: mixed.map(([level, send]) => ({ sample: 32767, level, send })), saw: mixed.map((m) => m[2]) });
  // The filter keeps what it held, so the program's order is kept too.
  parts.push({ name: 'with the envelope left out, then through the open filter', settings: [{ sample: 32767, level: 0, send: 15, full: 1 }, ...all(32).map((q) => ({ sample: 32767, level: 0, send: 15, open: 0, q }))],
    saw: [...list(numbers('L5 VOFF=1:', '\n')), ...list(numbers('Q 0..31:', '\n'))] });
  parts.push({ name: 'on any side', settings: [0, 15, 30].map((side) => ({ sample: 32767, level: 0, send: 15, loud: 15, side })), saw: list(numbers('DIPAN 0/15/31:', '\n')) });
  return parts.map((p) => {
    const orders: number[] = [];
    let begun = false;
    for (const s of p.settings) {
      const word = (s.sample & 0xffff) * 65537;
      orders.push(4, RAM, 17, ...Array.from({ length: 17 }, () => word));
      const { sample: _, ...set } = s;
      const regs = voice(1, { ...v, ...set });
      if (begun) orders.push(...regs.slice(3)); else orders.push(...regs, ...write(0, 0x8000), ...play(200));
      begun = true;
      orders.push(...play(600));
    }
    const got = run(orders);
    const wrong: string[] = [];
    p.settings.forEach((s, i) => {
      const value = signed(got[(200 + 600 * (i + 1) - 1) * 5 + 1]);
      if (value !== p.saw[i]) wrong.push(`${JSON.stringify(s)}: ${value}, the console ${p.saw[i]}`);
    });
    return item(p.name, p.saw.length === p.settings.length ? wrong : [`${p.saw.length} numbers in the recording`], p.settings.length);
  });
}

const PITCHES = [[0, 0], [0, 0x200], [0, 1], [0, 0x3ff], [0, 0x155], [1, 0], [1, 0x2ab], [2, 0xff], [7, 0x3ff], [15, 0], [15, 0x200], [14, 0x3ff], [12, 0x123], [8, 0x3ff], [9, 1], [3, 0x1ff]];
function pitches(run: Chip, first: number, played: Uint8Array, bytes: Uint8Array): ItemResult {
  const saw = new Int32Array(bytes.slice().buffer);
  const count = saw.length / 4;
  const words = new Uint32Array(played.slice().buffer);
  const set = PITCHES.slice(first, first + 4);
  const orders = [4, RAM, words.length, ...words, ...set.flatMap(([octave, step], i) => voice(1 + i, { ...PLAIN, ...HELD, end: 4096, full: 1, loud: 0, bus: i, octave, step })), ...write(0, 0x8000), ...play(count)];
  const got = run(orders);
  const begins = saw.findIndex((x) => x !== 0) >> 2; // where the recording has its first sound
  const heard = Array.from({ length: count }, (_, s) => s).findIndex((s) => [1, 2, 3, 4].some((k) => got[s * 5 + k] !== 0));
  const distance = begins - heard;
  const wrong: string[] = [];
  set.forEach(([octave, step], k) => {
    for (let s = 0; s < count; s++) {
      const value = s < distance ? 0 : signed(got[(s - distance) * 5 + 1 + k]);
      if (value !== saw[s * 4 + k]) { wrong.push(`octave ${octave}, step ${step}, number ${s}: ${value}, the console ${saw[s * 4 + k]}`); return; }
    }
  });
  return item(`pitches ${set.map(([o, f]) => `${o}/${f}`).join(', ')}`, wrong, 4);
}

export const aicaConsole: Check = {
  id: 'aica-console',
  machine: 'aica',
  async run(env): Promise<CheckResult> {
    const run = chip([{ file: 'machines/aica/aica.ugm', text: await env.text('machines/aica/aica.ugm') }]);
    const played = await recording(env, 'sgc_pitch/hw/sample.bin');
    const items = [unpacking(run, await recording(env, 'dsp_unpack/hw/unpack.bin')), ...levels(run, new TextDecoder().decode(await recording(env, 'sgc_level/hw/sgc_level.txt')))];
    for (let i = 0; i < 4; i++) items.push(pitches(run, i * 4, played, await recording(env, `sgc_pitch/hw/pi_${i}.bin`)));
    return { check: 'aica-console', unit: 'recording', items };
  },
};
