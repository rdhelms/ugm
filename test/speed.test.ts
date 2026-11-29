// The speed of the consoles on the compiled tier, from the same descriptions that pass their test suites: each runs
// its program of test/consoles.ts for about two seconds after starting up, through the host boundary, and the speed
// is the number of ticks run per second of this process's processor time over the console's clock rate. Processor
// time, not wall-clock time: the other tests that run at the same time on the same machine do not count against it.
// The wall-clock speed is reported too.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { Session } from '../src/index.ts';
import { compiled } from '../src/compile.ts';
import { machineDesign } from './load.ts';
import { CONSOLES, LEAST_SPEED } from './consoles.ts';

for (const c of CONSOLES) {
  test(`${c.root} runs at no less than ${100 * LEAST_SPEED}% of real time on the compiled tier`, (t) => {
    const d = machineDesign(c.root, c.dir);
    const s = new Session(d, compiled);
    s.load('cartridge', c.program());
    s.run(c.frame * 30);
    const start = performance.now();
    const cpu = process.cpuUsage();
    let ticks = 0;
    while (performance.now() - start < 2000) {
      s.run(c.frame);
      ticks += c.frame;
    }
    const used = process.cpuUsage(cpu);
    const seconds = (used.user + used.system) / 1e6;
    const wall = (performance.now() - start) / 1000;
    const rate = Number(d.host.clock!.num) / Number(d.host.clock!.den);
    const speed = ticks / seconds / rate;
    t.diagnostic(`${c.root}: ${ticks} ticks in ${seconds.toFixed(2)} s of processor time, ${(100 * speed).toFixed(1)}% of real time (${(100 * ticks / wall / rate).toFixed(1)}% by the wall clock)`);
    assert.ok(speed >= LEAST_SPEED, `${(100 * speed).toFixed(1)}% of real time`);
  });
}
