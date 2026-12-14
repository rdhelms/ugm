// A wiring program: a short Z80 program, assembled here (z80asm.ts), that a machine's processor runs from power-on on
// the WebAssembly tier (src/wasm.ts) to read and write the machine's memory and ports. It records what it reads, one
// byte after another, into the machine's RAM from an address `record`, and writes DONE at record - 1 when it has
// finished. Each item names a part of the wiring and states the bytes that the machine's memory map and ports, as
// its sources state them, give there: a range of the record, or of a memory or register of the machine that the
// program wrote to. An item passes when every one of its bytes is the one stated.
//
// The programs share ROUTINES: `rec` records A; `sum` records the 16-bit sum (low byte first) of the BC bytes from HL.
//
// A wiring may also name an interrupt input of the processor (`rises`): the run notes the tick of each rise of that
// signal, and one more item passes when the first `count` rises are each `period` ticks after the one before.

import { Session } from '../src/host.ts';
import type { Design } from '../src/ir.ts';
import { wasm } from '../src/wasm.ts';
import type { ItemResult } from '../src/evidence.ts';
import type { Executor } from '../src/executor.ts';

export const DONE = 0xa5;

// IX points at the next byte of the record.
export const ROUTINES = `
rec     ld (ix+0), a
        inc ix
        ret
sum     ld de, 0
sum_next ld a, (hl)
        add a, e
        ld e, a
        ld a, d
        adc a, 0
        ld d, a
        inc hl
        dec bc
        ld a, b
        or c
        jr nz, sum_next
        ld a, e
        call rec
        ld a, d
        jp rec
`;

// The 16-bit sum of some bytes, as `sum` records it.
export function sum16(bytes: ArrayLike<number>): [number, number] {
  let s = 0;
  for (let i = 0; i < bytes.length; i++) s = (s + bytes[i]) & 0xffff;
  return [s & 0xff, s >> 8];
}

// An item: the bytes stated, and where they are read: `at` bytes into the record, or from the machine (`read`).
export type Expected = { id: string; bytes: number[]; at?: number; read?: (m: Executor) => number[] };

export type Wiring = {
  media: [string, Uint8Array][]; // loaded before the first tick
  inputs?: [string, bigint][]; // the root's inputs, set before the first tick
  ram: string; // the memory that holds the record
  record: number; // the record's index in it
  frames: number; // the most frames the program may take
  frame: number; // ticks in a frame
  rises?: { signal: string; count: number; period: number; id: string };
};

export function runWiring(design: Design, w: Wiring, expected: readonly Expected[]): ItemResult[] {
  const s = new Session(design, wasm);
  for (const [name, bytes] of w.media) s.load(name, bytes);
  for (const [name, value] of w.inputs ?? []) s.setInput(name, value);
  const m = s.machine;
  const ram = m.memSlot(w.ram);
  const signal = w.rises && m.signalSlot(w.rises.signal);
  const rises: number[] = [];
  const limit = w.frames * w.frame;
  let tick = 0;
  let high = false; // the signal is 1 in the next tick
  let done = false;
  while (tick < limit && !done) {
    if (signal === undefined) {
      tick += s.run(w.frame).ticks;
    } else if (!high) {
      let rose = false;
      tick += m.run(w.frame, [signal], () => (rose = true), [signal]);
      if (rose) rises.push(tick - 1);
      high = rose;
    } else {
      m.step();
      tick++;
      m.settle();
      high = m.signalNumber(signal) === 1;
    }
    done = Number(m.memValue(ram, w.record - 1)) === DONE;
  }
  const items = expected.map((e): ItemResult => {
    if (!done) return { id: e.id, passed: 0, total: 1, failures: [`the program did not finish within ${w.frames} frames`] };
    const got = e.read ? e.read(m) : e.bytes.map((_, k) => Number(m.memValue(ram, w.record + e.at! + k)));
    const same = got.length === e.bytes.length && got.every((b, k) => b === e.bytes[k]);
    const hex = (b: number[]) => b.map((x) => x.toString(16).padStart(2, '0')).join(' ');
    return { id: e.id, passed: same ? 1 : 0, total: 1, failures: same ? [] : [`read ${hex(got)}, not ${hex(e.bytes)}`] };
  });
  if (w.rises) {
    const { count, period, id } = w.rises;
    const gaps = rises.slice(1, count).map((r, k) => r - rises[k]);
    const steady = rises.length >= count && gaps.every((g) => g === period);
    items.push({ id, passed: steady ? 1 : 0, total: 1, failures: steady ? [] : [`the first ${Math.min(rises.length, count)} rises of ${w.rises.signal} are ${gaps.join(', ')} ticks apart, not ${period}`] });
  }
  return items;
}
