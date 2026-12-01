// How the Node host obtains the result of a check that may read a person's own copy (src/evidence.ts): it reruns
// the check when it holds every file the check reads, and then requires the rerun to equal the check's recorded run
// in machines/<machine>/runs.json, or records it there when `record` is set (UGM_RECORD_RUNS=1); otherwise it takes
// the recorded run.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { obtain, parseRuns, recordedResult, recordRun, type Check, type CheckEnv, type CheckResult, type Obtained, type Runs } from '../src/evidence.ts';

export const recording = process.env.UGM_RECORD_RUNS === '1';

export function runsFile(machinesDir: string, machine: string): string {
  return join(machinesDir, machine, 'runs.json');
}

export function readRuns(machinesDir: string, machine: string): Runs {
  const file = runsFile(machinesDir, machine);
  return existsSync(file) ? parseRuns(JSON.parse(readFileSync(file, 'utf8'))) : { machine, runs: [] };
}

// The env a check runs with: own gives only the files that the check names in its `own`.
function guarded(check: Check, env: CheckEnv): CheckEnv {
  return {
    ...env,
    own: async (file) => {
      if (!check.own?.some((f) => f.sha256 === file.sha256 && f.bytes === file.bytes)) throw new Error(`check "${check.id}" reads a file of a person's own copy that its own does not name: ${file.name}`);
      return env.own(file);
    },
  };
}

export type Outcome = { obtained: Obtained; result: CheckResult; problem: string | null };

// With `units`, the check is rerun on those units alone (Check.divide), which a check that reads a person's own copy is
// not.
export async function outcome(check: Check, env: CheckEnv, machinesDir: string, basis: string, record: boolean, units?: readonly string[]): Promise<Outcome> {
  if (units && check.own) throw new Error(`check "${check.id}" reads a person's own copy, so it is not run on a share of its units`);
  const runs = readRuns(machinesDir, check.machine);
  let holdsAll = true;
  for (const f of check.own ?? []) if ((await env.own(f)) === null) holdsAll = false;
  const obtained = obtain(check, holdsAll, runs.runs, basis);
  if (obtained.by === 'missing') {
    const names = check.own!.map((f) => f.name).join(', ');
    return { obtained, result: { check: check.id, unit: '', items: [] }, problem: `this host holds no copy of ${names}, and machines/${check.machine}/runs.json records no run of the check` };
  }
  if (obtained.by === 'recorded') return { obtained, result: recordedResult(obtained.run), problem: null };
  const result = await check.run(guarded(check, env), units);
  if (!check.own) return { obtained, result, problem: null };
  const run = recordRun(check, basis, result);
  const kept = runs.runs.find((r) => r.check === check.id);
  if (record) {
    const next: Runs = { machine: check.machine, runs: [...runs.runs.filter((r) => r.check !== check.id), run].sort((a, b) => a.check.localeCompare(b.check)) };
    writeFileSync(runsFile(machinesDir, check.machine), `${JSON.stringify(next, null, 1)}\n`);
    return { obtained, result, problem: null };
  }
  if (JSON.stringify(kept) !== JSON.stringify(run)) {
    return { obtained, result, problem: kept ? 'the rerun on this host\'s copy differs from its recorded run (UGM_RECORD_RUNS=1 records it)' : 'the rerun on this host\'s copy is not recorded (UGM_RECORD_RUNS=1 records it)' };
  }
  return { obtained, result, problem: null };
}
