// The speed of the consoles on the fast tiers (compiled and WebAssembly), from the same descriptions that pass their
// test suites: each runs its program of test/consoles.ts, after starting up, through the host boundary, in SAMPLES
// windows of about WINDOW_MS each, and its speed is that of its fastest window: the number of ticks run per second of
// this process's processor time over the console's clock rate. Processor time, not wall-clock time, and the fastest
// window, not one window: what else runs on the same machine slows some windows, while a slower description slows
// every window; and no other test runs meanwhile (measuredTest), since one on the other hardware thread of a core
// slows every window. The wall-clock speed is reported too.

import { measuredTest } from './part.ts';
import assert from 'node:assert/strict';
import { Session } from '../src/index.ts';
import { compiled } from '../src/compile.ts';
import { wasm } from '../src/wasm.ts';
import type { Tier } from '../src/executor.ts';
import { machineDesign } from './load.ts';
import { CONSOLES, LEAST_SPEED } from './consoles.ts';

const SAMPLES = 4;
const WINDOW_MS = 600;

const TIERS: [string, Tier][] = [['compiled', compiled], ['WebAssembly', wasm]];

for (const c of CONSOLES) for (const [name, tier] of TIERS) {
  measuredTest(`${c.root} runs at no less than ${100 * LEAST_SPEED}% of real time on the ${name} tier`, (t) => {
    const d = machineDesign(c.root, c.dir);
    const s = new Session(d, tier);
    s.load(c.storage ?? 'cartridge', c.program());
    s.run(c.frame * 30);
    const rate = Number(d.host.clock!.num) / Number(d.host.clock!.den);
    const speeds: number[] = [];
    const walls: number[] = [];
    for (let k = 0; k < SAMPLES; k++) {
      const start = performance.now();
      const cpu = process.cpuUsage();
      let ticks = 0;
      while (performance.now() - start < WINDOW_MS) {
        s.run(c.frame);
        ticks += c.frame;
      }
      const used = process.cpuUsage(cpu);
      speeds.push(ticks / ((used.user + used.system) / 1e6) / rate);
      walls.push(ticks / ((performance.now() - start) / 1000) / rate);
    }
    const speed = Math.max(...speeds);
    t.diagnostic(`${c.root}: windows at ${speeds.map((v) => `${(100 * v).toFixed(1)}%`).join(', ')} of real time by processor time; fastest by the wall clock ${(100 * Math.max(...walls)).toFixed(1)}%`);
    assert.ok(speed >= LEAST_SPEED, `${(100 * speed).toFixed(1)}% of real time in the fastest of ${SAMPLES} windows`);
  });
}
