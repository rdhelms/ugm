// Work on a machine that is held at one moment, in the worker: for painting on a picture (painter.ts) and changing notes
// (tuner.ts). It goes on in slices, so that the worker takes messages in between, and ends when the machine goes on.

import type { Executor } from '../src/executor.ts';
import type { Session } from '../src/host.ts';
import type { Design } from '../src/ir.ts';
import { BITS, cellOf, changesOf, keyOf, type Bit } from '../src/pixels.ts';
import type { ToRunner } from './protocol.ts';

type Bytes = Extract<ToRunner, { t: 'patch' }>['bytes'];

const SLICE_MS = 40; // for how long it works before it takes messages

export class Held {
  id = 0; // of the request that is worked on
  private readonly paused: () => Session | null;
  private readonly over: (id: number) => void;
  private open: { session: Session; tick: number } | null = null; // the machine, and where it is held

  // paused: the Session that is open, if it is paused. over: tells that the machine has gone on.
  constructor(paused: () => Session | null, over: (id: number) => void) {
    this.paused = paused;
    this.over = over;
  }

  hold(session: Session | null): void {
    this.open = session && { session, tick: session.tick };
  }

  get still(): boolean {
    const now = this.paused();
    return this.open !== null && now === this.open.session && now.tick === this.open.tick;
  }

  end(id: number): void {
    this.open = null;
    this.over(id);
  }

  // Runs some work to its end, and tells how much of it is done; false when something else came between.
  async work(id: number, steps: Generator<number | void>, tell: (done: number) => void, goesOn: () => boolean = () => true): Promise<boolean> {
    for (;;) {
      const end = performance.now() + SLICE_MS;
      let done = 0;
      while (performance.now() < end) {
        const r = steps.next();
        if (r.done) return true;
        done = r.value ?? done;
      }
      tell(done);
      await new Promise((next) => setTimeout(next, 0));
      if (id !== this.id || !goesOn()) return false;
      if (!this.still) {
        this.end(id);
        return false;
      }
    }
  }
}

// The bytes to set for some bits of what a machine holds to be the other way. `target`: the key of the content that a mod can
// change in a memory, if any; an element of any other memory is changed only if `as` says that it is what was looked at.
export function bytesFor(d: Design, m: Executor, bits: Iterable<Bit>, target: (path: string) => string | null, as: (key: number, now: bigint) => boolean): Bytes {
  const bytes: Bytes = [];
  for (const [key, by] of changesOf(bits)) {
    const { slot, index } = cellOf(key);
    const { path, width } = d.mems[slot];
    const at = target(path);
    const now = m.memValue(slot, index);
    if (at === null && !as(key, now)) continue;
    const per = Math.ceil(width / 8);
    for (let byte = 0; byte < per; byte++) {
      const flips = (by >> BigInt(8 * byte)) & 0xffn;
      if (flips !== 0n) bytes.push({ byte: { path, index, width, byte, content: at === null ? null : { target: at, offset: index * per + byte } }, value: Number(((now >> BigInt(8 * byte)) & 0xffn) ^ flips) });
    }
  }
  return bytes;
}

export const pathOf = (d: Design, b: Bit): string => d.mems[cellOf(keyOf(b)).slot].path;
export const bitsOf = (key: number, low: number, count: number): Bit[] => Array.from({ length: count }, (_, i) => key * BITS + low + i);
