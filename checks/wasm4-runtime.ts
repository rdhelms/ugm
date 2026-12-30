// WASM-4 (machines/wasm4) against WASM-4's own web runtime (https://github.com/aduros/wasm4, runtimes/web, ISC): every
// game of WASM-4's own gallery, and drawings made by UGM (checks/wasm4-cards.ts).
//
// The games are fetched at test time from WASM-4's repository at REVISION and never stored here: its gallery has them
// under CC BY-NC-SA 4.0 unless a game's page says otherwise. Each run powers the console on and holds the buttons of
// the first two gamepads and the mouse as `held` says, for FRAMES frames, or for fewer when the program stops or
// needs more than BUDGET frames' time for them on UGM. Its result is the first 128 bits of the SHA-256 of: the
// program itself; after each frame, the arguments of each tone that the program played in it and the first 0x19A0
// bytes of memory (the colours, the inputs, the flags and the screen); and after the last frame the whole memory and
// the disk. RESULTS (checks/wasm4-results.ts) has each run's result as the web runtime gives it:
// test/wasm4-runtime.test.ts runs that runtime's own code for drawing, on the WebAssembly of the JavaScript engine
// that runs the test, and requires that it gives exactly these results. The unit of the result is one program.

import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { elaborate, type Design } from '../src/index.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import { DRAWN, drawingCard, numbers } from './wasm4-cards.ts';
import { assemble } from './wast.ts';
import { RESULTS } from './wasm4-results.ts';

export const REVISION = 'a79314df03c7c859239f81a3958152c09c3aeaf9';
export const FILES = ['machines/webassembly/float.ugm', 'machines/webassembly/webassembly.ugm', 'machines/wasm4/apu.ugm', 'machines/wasm4/font.ugm', 'machines/wasm4/wasm4.ugm'];
export const FRAMES = 120;
export const BUDGET = 160;
const TICKS = 16384; // in a frame
export const SHOWN = 0x19a0; // the bytes of memory before the program's own

// A program's name in RESULTS: a game's file in the gallery, or a function that a drawing calls.
const isDrawing = (name: string): boolean => (DRAWN as readonly string[]).includes(name);
export const program = (env: CheckEnv, name: string): Promise<Uint8Array> =>
  isDrawing(name) ? assemble(name, drawingCard(1, 40, 20, name)) : env.fetch(`https://raw.githubusercontent.com/aduros/wasm4/${REVISION}/site/static/carts/${name}.wasm`);

// What is held in a frame: X in the first 8, nothing in the next 8, and then, for 8 frames each, one or two buttons of
// each of two gamepads, a place of the mouse, and its buttons.
export type Held = { pads: [number, number]; mouse: [number, number, number] | null };
const HELD: Held[] = [{ pads: [1, 0], mouse: null }, { pads: [0, 0], mouse: null }];
const next = numbers(4);
while (HELD.length < FRAMES / 8) {
  const BUTTONS = [1, 2, 16, 32, 64, 128, 0, 0];
  const pad = () => BUTTONS[next(8)] | BUTTONS[next(8)];
  HELD.push({ pads: [pad(), pad()], mouse: [next(160), next(160), [0, 1, 1, 2, 4][next(5)]] });
}
export const held = (frame: number): Held => HELD[Math.min(HELD.length - 1, frame >> 3)];

// What a run gave: for each frame its tones' arguments and the bytes shown, and the memory and disk at the end.
export type Run = { frames: { tones: number[]; shown: Uint8Array }[]; stopped: boolean; memory: Uint8Array; disk: Uint8Array };
export function resultOf(bytes: Uint8Array, run: Run): string {
  const parts = [bytes, ...run.frames.flatMap((f) => [new Uint8Array(Uint32Array.from(f.tones).buffer), f.shown]), run.memory, run.disk];
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((at, p) => (all.set(p, at), at + p.length), 0);
  return sha256(all).slice(0, 32);
}

// A program on UGM, until it has shown `frames` frames and, with `stops`, has stopped, or until BUDGET frames' time is over.
export function play(design: Design, bytes: Uint8Array, frames: number, stops: boolean): Run {
  const m = wasm(design);
  m.writeMemory(m.memSlot('program'), Uint32Array.from(bytes));
  m.setReg('size', BigInt(bytes.length));
  const [visible, tone, broken] = ['visible', 'apu.tone', 'vm.stopped'].map((s) => m.signalSlot(s));
  const slot = m.memSlot('memory');
  const seen: Run['frames'] = [];
  const hold = (frame: number): void => {
    const { pads, mouse } = held(frame);
    pads.forEach((p, k) => m.setInput(`pad${k + 1}`, BigInt(p)));
    if (mouse) ['mouse_x', 'mouse_y', 'mouse_buttons'].forEach((name, k) => m.setInput(name, BigInt(mouse[k])));
  };
  hold(0);
  let tones: number[] = [];
  let stopped = false;
  let memory = new Uint8Array(65536);
  const disk = new Uint32Array(1026);
  m.run(BUDGET * TICKS, [visible, tone, broken], () => {
    if (m.signalValue(tone) === 1n) tones.push(...['frequency', 'duration', 'volume', 'flags'].map((a) => Number(m.signal(`apu.${a}`))));
    if (m.signalValue(broken) === 1n) stopped = true;
    if (m.signalValue(visible) === 1n && seen.length < frames) {
      m.copyMemory(m.memSlot('saved'), disk);
      memory = new Uint8Array(BigUint64Array.from({ length: 8192 }, (_, k) => m.memValue(slot, k)).buffer);
      seen.push({ tones, shown: memory.slice(0, SHOWN) });
      tones = [];
      hold(seen.length);
    }
    return stopped || (seen.length === frames && !stops);
  });
  return { frames: seen, stopped, memory, disk: Uint8Array.from(disk) };
}

export const wasm4Runtime: Check = {
  id: 'wasm4-runtime',
  machine: 'wasm4',
  divide: { slices: 2, units: async () => RESULTS.map(([name]) => name) },
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'wasm4');
    const items: ItemResult[] = [];
    for (const [name, frames, stops, result] of RESULTS) {
      if (units && !units.includes(name)) continue;
      const bytes = await program(env, name);
      const run = play(design, bytes, frames, stops);
      const failures: string[] = [];
      if (run.frames.length !== frames) failures.push(`${run.frames.length} frames in ${BUDGET} frames' time, not ${frames}`);
      else if (run.stopped !== stops) failures.push(`the program ${run.stopped ? 'stopped' : 'did not stop'}`);
      else if (resultOf(bytes, run) !== result) failures.push('another result than the web runtime gives');
      items.push({ id: name, passed: failures.length ? 0 : 1, total: 1, failures });
    }
    return { check: this.id, unit: 'program', items };
  },
};
