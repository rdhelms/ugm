// PICO-8 (machines/pico8) against zepto8 (https://github.com/samhocevar/zepto8, WTFPL 2), an open-source player of PICO-8's cartridges
// that is not PICO-8: cartridges of zepto8's own, programs of UGM's that call each function with pseudo-random arguments
// (checks/pico8-cards.ts), and pseudo-random sounds and songs (checks/pico8-sounds.ts).
//
// The cartridges are fetched when a check runs from zepto8's repository at REVISION and never stored here. Each run gives the console the
// buttons that `held` says, for FRAMES frames. Its result is the first 128 bits of the SHA-256 of what is there after each frame: all
// 64 KiB of memory and the picture shown; for sounds, of the samples. RESULTS (checks/pico8-results.ts) has each run's result as zepto8
// gives it: test/pico8-original.test.ts builds zepto8, and requires that it gives exactly these results. The unit of the result is one
// program or one sound.

import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { elaborate, type Design } from '../src/index.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import { CARDS, card } from './pico8-cards.ts';
import { RESULTS } from './pico8-results.ts';
import { SAMPLES, sound, SOUNDS, type Sound } from './pico8-sounds.ts';
import { numbers } from './wasm4-cards.ts';

export const REVISION = 'b2929a4fe31e5765ef66d7794edd11086b9638b4';
const FILES = [
  'webassembly/float', 'lua/elementary', 'lua/library', 'lua/pico8', 'lua/luajit', 'lua/lua', 'deflate/inflate', 'png/png', 'pico8/draw', 'pico8/fonts', 'pico8/cartridge',
  'pico8/program', 'pico8/sound', 'pico8/pico8',
].map((f) => `machines/${f}.ugm`);
export const design = async (env: Pick<CheckEnv, 'text'>, root = 'pico8'): Promise<Design> =>
  elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), root);

const CARTRIDGES = ['dickwave.p8', 'dickwave.p8.png', 'rgbplasma.p8', 'rgbplasma.p8.png', 'rulez.p8', 'tunnel.p8', 'tunnel.p8.png'];
export const PROGRAMS = [...CARTRIDGES, ...CARDS.map(([name]) => name)];
export async function program(env: CheckEnv, name: string): Promise<Uint8Array> {
  if (CARTRIDGES.includes(name)) return env.fetch(`https://raw.githubusercontent.com/samhocevar/zepto8/${REVISION}/carts/${name}`);
  return new TextEncoder().encode(card(CARDS.findIndex(([n]) => n === name)));
}

// The buttons of two gamepads in each frame. They change in half of the frames whose number is a multiple of 4.
export const FRAMES = 240;
const HELD: [number, number][] = [];
const next = numbers(88);
for (let frame = 0; frame < FRAMES; frame++) {
  const change: [number, number] = [next(64) & next(64), next(64) & next(64) & next(64)];
  HELD.push(frame === 0 ? [0, 0] : frame % 4 === 0 && next(2) === 0 ? change : HELD[frame - 1]);
}
export const held = (frame: number): [number, number] => HELD[frame];

export const STATE = 65536 + 128 * 128 * 3;
// Of a program's run. For each colour of a sprite, PAIRS has the two that a pattern makes of it. PICO-8 begins with the colour itself
// twice and zepto8 with 0, so the first counts as the second.
const PAIRS = 0x5f60;
export const programResult = (run: Uint8Array[]): string =>
  resultOf(run.map((state) => state.map((v, a) => (a >= PAIRS && a < PAIRS + 16 && v === (a - PAIRS) * 17 ? 0 : v))));
export function resultOf(run: Uint8Array[]): string {
  const all = new Uint8Array(run.reduce((n, state) => n + state.length, 0));
  let at = 0;
  for (const state of run) {
    all.set(state, at);
    at += state.length;
  }
  return sha256(all).slice(0, 32);
}

export const TICKS = 36750; // in a frame
const NO_FRAME = 0xffffffffn; // what `frames` is before the first
// UGM's console with a cartridge in it.
export function inserted(console: Design, bytes: Uint8Array): ReturnType<typeof wasm> {
  const m = wasm(console);
  m.writeMemory(m.memSlot('file'), Uint32Array.from(bytes));
  m.setReg('size', BigInt(bytes.length));
  return m;
}
// A program on UGM: the state after each of its first `count` frames. The pseudo-random numbers begin as after srand(0).
export function play(console: Design, bytes: Uint8Array, count: number, hold: (frame: number) => [number, number] = held): Uint8Array[] {
  const m = inserted(console, bytes);
  for (let t = 0; t < 40_000_000 && m.reg('frames') !== NO_FRAME; t += 1000) m.run(1000, [], () => false);
  let [a, b] = [(0xdeadbeef ^ 0xbead29ba) >>> 0, 0xdeadbeef];
  for (let i = 0; i < 32; i++) {
    a = (((a << 16) | (a >>> 16)) + b) >>> 0;
    b = (b + a) >>> 0;
  }
  const [ram, picture] = [m.memSlot('ram'), m.memSlot('picture')];
  for (let i = 0; i < 4; i++) {
    m.setMemValue(ram, 0x5f44 + i, BigInt((a >>> (8 * i)) & 255));
    m.setMemValue(ram, 0x5f48 + i, BigInt((b >>> (8 * i)) & 255));
  }
  m.run(TICKS - Number(m.reg('tick_n')), [], () => false);
  const memory = new Uint32Array(65536);
  const shown = new Uint32Array(128 * 128);
  return Array.from({ length: count }, (_, frame) => {
    hold(frame).forEach((buttons, k) => m.setInput(`pad${k + 1}`, BigInt(buttons)));
    m.run(TICKS, [], () => false);
    m.copyMemory(ram, memory);
    m.copyMemory(picture, shown);
    const state = new Uint8Array(STATE);
    state.set(memory);
    for (let i = 0, at = 65536; i < shown.length; i++) for (const shift of [16, 8, 0]) state[at++] = shown[i] >> shift;
    return state;
  });
}

// The samples of a sound, each of 16 bits, the lower byte first.
const PER_SAMPLE = 64; // ticks
export function hear(speaker: Design, { memory, events }: Sound): Uint8Array {
  const m = wasm(speaker);
  const [ram, wish] = [m.memSlot('ram'), m.memSlot('wish')];
  m.writeMemory(ram, Uint32Array.from(memory));
  const samples = new Uint8Array(SAMPLES * 2);
  for (let at = 0, k = 0; at < SAMPLES; at++) {
    for (; k < events.length && events[k].at === at; k++) {
      const { kind, args } = events[k];
      if (kind === 'poke') m.setMemValue(ram, args[0], BigInt(args[1]));
      else {
        args.forEach((v, i) => m.setMemValue(wish, i, BigInt(v >>> 0)));
        m.setReg('task', kind === 'sfx' ? 1n : 2n);
        m.run(1, [], () => false);
      }
    }
    m.setInput('sample', 1n);
    m.run(1, [], () => false);
    m.setInput('sample', 0n);
    m.run(PER_SAMPLE - 1, [], () => false);
    const level = Number(m.signal('level'));
    samples[2 * at] = level;
    samples[2 * at + 1] = level >> 8;
  }
  return samples;
}

export const pico8Zepto8: Check = {
  id: 'pico8-zepto8',
  machine: 'pico8',
  divide: { slices: 3, units: async () => [...PROGRAMS, ...SOUNDS.map(([name]) => name)] },
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    const items: ItemResult[] = [];
    const judge = (name: string, result: string): void => {
      const failures = result === RESULTS[name] ? [] : ['another result than zepto8 gives'];
      items.push({ id: name, passed: failures.length ? 0 : 1, total: 1, failures });
    };
    const wanted = (name: string): boolean => !units || units.includes(name);
    const console = await design(env);
    for (const name of PROGRAMS.filter(wanted)) judge(name, programResult(play(console, await program(env, name), FRAMES)));
    const speaker = await design(env, 'pico8_sound');
    for (const [k, [name]] of SOUNDS.entries()) if (wanted(name)) judge(name, resultOf([hear(speaker, sound(k))]));
    return { check: this.id, unit: 'program', items };
  },
};
