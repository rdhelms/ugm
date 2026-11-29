// Writes test/costs.json (part.ts) from the TAP output of a run of every part, such as the logs of CI's test jobs:
// node test/costs.ts <output of part 1> <output of part 2> ...
// It keeps each top-level test that took at least MIN_SECONDS, rounded to whole seconds.

import { readFileSync, writeFileSync } from 'node:fs';
import type { Costs } from './part.ts';

const MIN_SECONDS = 5;

const costs: Costs = {};
for (const file of process.argv.slice(2)) {
  let name: string | null = null;
  for (const raw of readFileSync(file, 'utf8').split('\n')) {
    const line = raw.replace(/^﻿?\d{4}-\d\d-\d\dT[\d:.]+Z /, ''); // the time stamp of a CI log line
    const ok = /^(?:not )?ok \d+ - (.*)$/.exec(line);
    if (ok) {
      name = ok[1];
      continue;
    }
    const ms = /^ {2}duration_ms: ([\d.]+)$/.exec(line);
    if (ms && name !== null) {
      const seconds = Math.round(Number(ms[1]) / 1000);
      if (seconds >= MIN_SECONDS) costs[name] = seconds;
      name = null;
    }
  }
}
const sorted = Object.fromEntries(Object.entries(costs).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
writeFileSync(new URL('costs.json', import.meta.url), JSON.stringify(sorted, null, 1) + '\n');
console.log(`${Object.keys(sorted).length} tests of at least ${MIN_SECONDS} s`);
