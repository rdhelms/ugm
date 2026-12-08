// Writes test/costs.json (part.ts) from the TAP output of a full run, of every numbered part with every check rerun
// (UGM_RERUN=all, as CI's nightly run does), such as the logs of CI's test jobs in that run; not the measured job's,
// whose tests are in no numbered part:
// node test/costs.ts <output of part 1> <output of part 2> ...
// It keeps each test, at the top level or inside a suite, that took at least MIN_SECONDS, rounded to whole seconds; a
// suite is no test of its own (part.ts places each of its tests).

import { readFileSync, writeFileSync } from 'node:fs';
import { MIN_SECONDS, type Costs } from './part.ts';

const costs: Costs = {};
for (const file of process.argv.slice(2)) {
  let name: string | null = null;
  let seconds: number | null = null;
  for (const raw of readFileSync(file, 'utf8').split('\n')) {
    const line = raw.replace(/^﻿?\d{4}-\d\d-\d\dT[\d:.]+Z /, ''); // the time stamp of a CI log line
    const ok = /^\s*(?:not )?ok \d+ - (.*)$/.exec(line);
    if (ok) {
      name = ok[1];
      seconds = null;
      continue;
    }
    const ms = /^\s+duration_ms: ([\d.]+)$/.exec(line);
    if (ms && name !== null) seconds = Math.round(Number(ms[1]) / 1000);
    const type = /^\s+type: '(test|suite)'$/.exec(line);
    if (type && name !== null && seconds !== null) {
      if (type[1] === 'test' && seconds >= MIN_SECONDS) costs[name] = seconds;
      name = null;
    }
  }
}
const sorted = Object.fromEntries(Object.entries(costs).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
writeFileSync(new URL('costs.json', import.meta.url), JSON.stringify(sorted, null, 1) + '\n');
console.log(`${Object.keys(sorted).length} tests of at least ${MIN_SECONDS} s`);
