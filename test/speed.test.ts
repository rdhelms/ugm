// The speed of the consoles on the compiled tier, from the same descriptions that pass their test suites: each runs
// its program of test/consoles.ts for about two seconds after starting up, through the host boundary, and the speed
// is the number of ticks run per second of wall-clock time over the console's clock rate.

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
    let ticks = 0;
    while (performance.now() - start < 2000) {
      s.run(c.frame);
      ticks += c.frame;
    }
    const seconds = (performance.now() - start) / 1000;
    const speed = ticks / seconds / (Number(d.host.clock!.num) / Number(d.host.clock!.den));
    t.diagnostic(`${c.root}: ${ticks} ticks in ${seconds.toFixed(2)} s, ${(100 * speed).toFixed(1)}% of real time`);
    assert.ok(speed >= LEAST_SPEED, `${(100 * speed).toFixed(1)}% of real time`);
  });
}
