// Writes test/costs.json (part.ts) from the output of a full run, of every numbered part with every check rerun
// (UGM_RERUN=all, as CI's nightly run does), such as the logs of CI's test jobs in that run; not the measured job's,
// whose tests are in no numbered part:
// node test/costs.ts <output of part 1> <output of part 2> ...
// It keeps, for each test file that test/run.ts says it ran, each test, at the top level or inside a suite, that took at
// least MIN_SECONDS, and how long its other tests took together, rounded to whole seconds; a suite is no test of its own
// (part.ts places each of its tests).

import { readFileSync, writeFileSync } from 'node:fs';
import { costsOf, MIN_SECONDS, type FileCosts } from './part.ts';

export function costsFrom(outputs: readonly string[]): FileCosts {
  const costs: FileCosts = {};
  for (const output of outputs) {
    let file: string | null = null;
    let name: string | null = null;
    let seconds: number | null = null;
    for (const raw of output.split('\n')) {
      const line = raw.replace(/^\uFEFF?\d{4}-\d\d-\d\dT[\d:.]+Z /, ''); // the time stamp of a CI log line
      const ran = /^# file test\/(\S+) \(lane /.exec(line);
      if (ran) {
        file = ran[1];
        continue;
      }
      const ok = /^\s*(?:not )?ok \d+ - (.*)$/.exec(line);
      if (ok) {
        name = ok[1];
        seconds = null;
        continue;
      }
      const ms = /^\s+duration_ms: ([\d.]+)$/.exec(line);
      if (ms && name !== null) seconds = Number(ms[1]) / 1000;
      const type = /^\s+type: '(test|suite)'$/.exec(line);
      if (type && name !== null && seconds !== null) {
        if (type[1] === 'test' && file !== null) {
          const f = (costs[file] ??= { tests: {}, others: 0 });
          if (Math.round(seconds) >= MIN_SECONDS) f.tests[name] = Math.round(seconds);
          else f.others += seconds;
        }
        name = null;
      }
    }
  }
  const byName = <T>(o: Record<string, T>): [string, T][] => Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return Object.fromEntries(byName(costs).map(([f, c]) => [f, { tests: Object.fromEntries(byName(c.tests)), others: Math.round(c.others) }] as const)
    .filter(([, c]) => c.others > 0 || Object.keys(c.tests).length > 0));
}

if (process.argv[1]?.endsWith('costs.ts')) {
  const costs = costsFrom(process.argv.slice(2).map((f) => readFileSync(f, 'utf8')));
  writeFileSync(new URL('costs.json', import.meta.url), JSON.stringify(costs, null, 1) + '\n');
  console.log(`${Object.keys(costsOf(costs)).length} tests of at least ${MIN_SECONDS} s, in ${Object.keys(costs).length} files`);
}
