// TIC-80 (machines/tic80) against TIC-80's own core (https://github.com/nesbox/TIC-80, src/core and src/api, MIT): the
// games in Lua that TIC-80 has as examples, programs of UGM's that call each function with pseudo-random arguments
// (checks/tic80-cards.ts), and one cartridge in each form of file (checks/tic80-files.ts).
//
// The examples are fetched when a check runs from TIC-80's repository at REVISION and never stored here. Each run powers the
// console on and gives it the gamepads, the mouse and the keys that `held` says, for FRAMES frames. Its result is the first
// 128 bits of the SHA-256 of what a program finds after each frame: all 96 KiB of memory, the picture bank that is not in
// them, the number of the one that is, and the picture shown with its border. RESULTS (checks/tic80-results.ts) has each run's
// result as TIC-80's own core gives it: test/tic80-core.test.ts runs that core with the same input, tells its program the same
// times, and requires that it gives exactly these results. The unit of the result is one program.

import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { elaborate, type Design } from '../src/index.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import { CARDS, card } from './tic80-cards.ts';
import * as files from './tic80-files.ts';
import { RESULTS } from './tic80-results.ts';
import { numbers } from './wasm4-cards.ts';

export const REVISION = 'b3dbd597eecfe6742f64001c2fe5ba6c1afe55d9';
export const FILES = [
  'webassembly/float', 'lua/elementary', 'lua/library', 'lua/pico8', 'lua/luajit', 'lua/lua', 'tic80/draw', 'tic80/sound', 'tic80/cartridge', 'tic80/fonts', 'tic80/program', 'tic80/tic80',
].map((f) => `machines/${f}.ugm`);
export const FRAMES = 60;
const TICKS = 131072; // in a frame

const EXAMPLES = ['benchmark', 'bpp', 'car', 'fire', 'font', 'luademo', 'music', 'p3d', 'palette', 'quest', 'sfx', 'tetris', 'bunny/luamark'];
// The forms of file, and for those that the core as test/tic80-original.ts compiles it does not read, the form that is read there in their place.
const short = (): files.Cartridge => files.everything(0);
const long = (): files.Cartridge => files.everything(150000);
const old = (): files.Cartridge => {
  const { palette, waves, ...rest } = short().banks[0];
  return { code: short().code, banks: [rest, ...short().banks.slice(1)] };
};
const FORMS: Record<string, [file: () => Uint8Array | Promise<Uint8Array>, instead?: () => Uint8Array]> = {
  'chunks': [() => files.chunks(short())],
  'chunks, a long program': [() => files.chunks(long())],
  'chunks, the first colours': [() => files.defaults(old())],
  'chunks, no colours': [() => files.chunks(old())],
  'chunks, old patterns': [() => files.chunks(short(), { patterns: 13 })],
  'chunks, a compressed program': [() => files.zipped(short()), () => files.chunks(short())],
  'a text': [() => files.text(short())],
  'a text, a long program, two characters at the end of a line': [() => files.text(long(), '\r\n')],
  'a picture': [() => files.picture(short(), true), () => files.chunks(short())],
  'a picture, a long program, not compressed': [() => files.picture(long(), false), () => files.chunks(long())],
};
export const PROGRAMS = [...EXAMPLES, ...CARDS.map(([name]) => name), ...Object.keys(FORMS)];
// A program's file, as UGM reads it or as the core does.
export async function program(env: CheckEnv, name: string, core = false): Promise<Uint8Array> {
  if (EXAMPLES.includes(name)) return env.fetch(`https://raw.githubusercontent.com/nesbox/TIC-80/${REVISION}/demos/${name}.lua`);
  const k = CARDS.findIndex(([n]) => n === name);
  if (k >= 0) return new TextEncoder().encode(card(k));
  const [file, instead] = FORMS[name];
  return core && instead ? instead() : file();
}

// What is held in a frame: the buttons of two gamepads, a place of the mouse in the picture with its border and its buttons as the
// host gives them, and up to two keys, by TIC-80's numbers less one. It changes in about a quarter of the frames.
export type Held = { pads: [number, number]; mouse: [number, number, number]; keys: number[] };
const HELD: Held[] = [];
const next = numbers(80);
for (let frame = 0; frame < FRAMES; frame++) {
  const [first, second] = [next(94), next(94)];
  const change: Held = {
    pads: [next(256) & next(256), next(256) & next(256) & next(256)],
    mouse: [next(256), next(144), [0, 0, 0, 0, 1, 2, 4][next(7)]],
    keys: next(3) !== 0 || first === second ? [] : [Math.min(first, second), Math.max(first, second)],
  };
  HELD.push(frame === 0 ? { pads: [0, 0], mouse: [100, 80, 0], keys: [] } : next(4) === 0 ? change : HELD[frame - 1]);
}
export const held = (frame: number): Held => HELD[Math.min(HELD.length - 1, frame)];

// What a run gave: for each frame its bytes, and the times that the program was told in it, in 7,864,320ths of a second.
export const STATE = 98304 + 16384 + 1 + 256 * 144 * 3;
export type Run = { state: Uint8Array; times: number[] }[];
export function resultOf(run: Run): string {
  const all = new Uint8Array(run.length * STATE);
  run.forEach(({ state }, k) => all.set(state, k * STATE));
  return sha256(all).slice(0, 32);
}

// A program on UGM, until it has shown FRAMES frames, or for the time of two and a half times as many.
export function play(design: Design, bytes: Uint8Array): Run {
  const m = wasm(design);
  m.writeMemory(m.memSlot('file'), Uint32Array.from(bytes));
  m.setReg('size', BigInt(bytes.length));
  const [visible, timed] = ['visible', 'timed'].map((s) => m.signalSlot(s));
  const run: Run = [];
  const hold = (): void => {
    const { pads, mouse, keys } = held(run.length);
    pads.forEach((p, k) => m.setInput(`pad${k + 1}`, BigInt(p)));
    ['mouse_x', 'mouse_y', 'mouse_buttons'].forEach((name, k) => m.setInput(name, BigInt(mouse[k])));
    m.setInput('keys', keys.reduce((all, k) => all | (1n << BigInt(k)), 0n));
    m.setInput('now', 1000000000n);
  };
  hold();
  const ram = new Uint32Array(114688);
  const picture = new Uint32Array(256 * 144);
  let times: number[] = [];
  m.run(2.5 * FRAMES * TICKS, [visible, timed], () => {
    if (m.signalValue(timed) === 1n) times.push(Number(m.reg('told_ticks')));
    if (m.signalValue(visible) === 1n) {
      m.copyMemory(m.memSlot('ram'), ram);
      m.copyMemory(m.memSlot('picture'), picture);
      const state = new Uint8Array(STATE);
      state.set(ram);
      state[114688] = Number(m.reg('bank'));
      for (let i = 0, at = 114689; i < picture.length; i++) for (const shift of [16, 8, 0]) state[at++] = picture[i] >> shift;
      run.push({ state, times });
      times = [];
      hold();
    }
    return run.length === FRAMES;
  });
  return run;
}
export const design = async (env: Pick<CheckEnv, 'text'>): Promise<Design> => elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'tic80');

export const tic80Core: Check = {
  id: 'tic80-core',
  machine: 'tic80',
  divide: { slices: 3, units: async () => PROGRAMS },
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    const console = await design(env);
    const items: ItemResult[] = [];
    for (const name of PROGRAMS) {
      if (units && !units.includes(name)) continue;
      const run = play(console, await program(env, name));
      const failures: string[] = [];
      if (run.length !== FRAMES) failures.push(`${run.length} frames, not ${FRAMES}`);
      else if (resultOf(run) !== RESULTS[name]) failures.push("another result than TIC-80's own core gives");
      items.push({ id: name, passed: failures.length ? 0 : 1, total: 1, failures });
    }
    return { check: this.id, unit: 'program', items };
  },
};
