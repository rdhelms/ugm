// Runs the tests of the part that UGM_PART selects (part.ts), and only those whose result can have changed: a test file
// that passed is run again only when something that it read has changed since (inputs.ts), so a change reruns the tests
// that depend on it, however far away they are, and no others.
// Usage: node --use-env-proxy test/run.ts [test file ...]
//
// Each test file runs in a process of its own, and a file that takes long in several, each of which runs its own lane of
// the file's tests (part.ts, lanesOf), so that no single file holds the others up; the longest run first.
//
// A pass is kept with the other kept runs (kept.ts, KEPT), named by the part, the file and the lane, with every input the
// process and all the processes it started read, and with everything else that its result may depend on (setting). The
// inputs left out (settled) are those that cannot change the result. A pass is kept only where strace can trace the
// tests; elsewhere the tests run and nothing is kept. Tests that measure speed always run, untraced, since their result
// depends on the host. With UGM_RERUN=all every test runs, as in each night's full run, which so checks the kept passes.
// UGM_AFFECTED, when set, is a list of parts, separated by commas, that run in place of UGM_PART's and share the host's
// processors, and a pass made on any host then counts, so that a pass of CI's spares a run elsewhere (affected.ts).
// A run that failed only because a host would not serve a file to this one (unserved) is then named and does not count as
// failed: the full run in CI, which the merge waits for, still makes it.

import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ownCopyDirs } from './corpus.ts';
import { inputsOf, stateOf, straceArguments, type Seen } from './inputs.ts';
import { forced, KEPT } from './kept.ts';
import { root, writeUses } from './load.ts';
import { lanesOf, selectedPart } from './part.ts';

export type Pass = { setting: string; inputs: [path: string, seen: Seen, state: string][] };

// The paths of the checkout that hold no input of a test's result: the packages, which package-lock.json pins (setting);
// the stores of fetched files, each of which is pinned or at a fixed revision (corpus.ts); the kept runs, each of which
// gives what a rerun would (kept.ts); the kept pictures, each named by all that it depends on (web/pictures.ts); and the
// tests' locks (part.ts).
const SETTLED = ['node_modules', '.cache/fetch', '.cache/served', '.cache/kept', '.cache/pictures', '.cache/test-locks'].map((p) => join(root, p));
// The most that the trace of one process or thread may take, in bytes: each is read into memory by itself.
const TRACE = 256 * 2 ** 20;
// Where load.ts finds the directories that each description takes its sources from (writeUses).
const USES = '.cache/uses';
const under = (dir: string, path: string): boolean => path === dir || path.startsWith(dir.endsWith(sep) ? dir : dir + sep);
const isInput = (path: string): boolean => (under(root, path) || ownCopyDirs.some((d) => under(d, path))) && !SETTLED.some((d) => under(d, path));

// The SHA-256 of what a test's result may depend on besides the files it reads: Node, the host's kind, the pinned
// packages, the workflow that sets the host up, the test file and its lane, and the variables of the environment that
// the tests read.
function setting(file: string, lane: string, env: Record<string, string | undefined> = process.env): string {
  const text = (path: string): string | null => (existsSync(join(root, path)) ? readFileSync(join(root, path), 'utf8') : null);
  const variables = Object.entries(env).filter(([k]) => (k.startsWith('UGM_') && k !== 'UGM_RERUN') || k === 'CC' || k === 'CXX').sort(([a], [b]) => (a < b ? -1 : 1));
  return createHash('sha256').update(JSON.stringify([process.version, process.platform, process.arch, env.ImageOS ?? null, text('package-lock.json'),
    env.GITHUB_ACTIONS === 'true' ? text('.github/workflows/ci.yml') : null, file, lane, variables])).digest('hex');
}

// Whether an input is the host's and not the change's: a file outside the checkout, git's own, or one that the tests keep
// in .cache, such as a compiled reference model, whose source and version the test's own files name.
const isHosts = (path: string): boolean => /^(?:\.\.|\.git|\.cache)(?:\/|$)/.test(path) && !under(USES, path);

// Why a file must run: null when one of its kept passes in `dir` has this setting and inputs that are all as they were.
// For the setting null, a pass made with any setting counts, and the host's own inputs do not.
export function whyRun(dir: string, wanted: string | null, state: (path: string, seen: Seen) => string): string | null {
  let why = 'it has no kept pass';
  for (const f of existsSync(dir) ? readdirSync(dir).filter((x) => x.endsWith('.json')) : []) {
    let pass: Pass;
    try {
      pass = JSON.parse(readFileSync(join(dir, f), 'utf8')) as Pass;
    } catch {
      continue; // a file cut off
    }
    if (wanted !== null && pass.setting !== wanted) continue;
    const changed = pass.inputs.filter(([path, seen, was]) => !(wanted === null && isHosts(path)) && state(path, seen) !== was).map(([path]) => path);
    if (changed.length === 0) return null;
    why = `changed: ${changed.slice(0, 3).join(', ')}${changed.length > 3 ? ` and ${changed.length - 3} more` : ''}`;
  }
  return why;
}

export function keepPass(dir: string, pass: Pass): void {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${createHash('sha256').update(JSON.stringify(pass)).digest('hex')}.json`);
  const partial = `${file}.${process.pid}.partial`;
  writeFileSync(partial, JSON.stringify(pass));
  renameSync(partial, file);
}

// The hosts that would not serve a file (status 429, or 500 and above, after every retry of corpus.ts), when that alone is
// why each failed test in this TAP output failed; otherwise null.
export function unserved(tap: string): string[] | null {
  const hosts = new Set<string>();
  for (const block of tap.split(/^(?= *not ok \d+ - )/m)) {
    if (!/^ *not ok /.test(block) || /^ *not ok .* # (?:SKIP|TODO)/.test(block) || /^ *failureType: 'subtestsFailed'$/m.test(block)) continue;
    const refused = /^ *error: '?https?:\/\/([^/\s]+)\/\S*: HTTP (?:429|5\d\d)'?$/m.exec(block.split(/^ *\.\.\.$/m)[0]);
    if (!refused) return null;
    hosts.add(refused[1]);
  }
  return hosts.size > 0 && /^# cancelled 0$/m.test(tap) ? [...hosts] : null;
}

async function main(): Promise<void> {
  const { UGM_AFFECTED: affected, ...environment } = process.env;
  const parts = (affected ?? process.env.UGM_PART ?? '').split(',').map((part) => ({ part, selected: selectedPart(part) }));
  const measured = parts.some((p) => p.selected !== null && p.selected !== 'quick' && p.selected.set === 'measured');
  if (measured && parts.length > 1) throw new Error('the tests that measure speed run with no other part');
  const wanted = process.argv.slice(2).map((f) => f.split(/[\\/]/).at(-1));
  const files = readdirSync(join(root, 'test')).filter((f) => f.endsWith('.test.ts') && (wanted.length === 0 || wanted.includes(f))).sort();
  if (files.length === 0) throw new Error(`no test file is named ${wanted.join(', ')}`);

  const work = mkdtempSync(join(tmpdir(), 'ugm-tests-'));
  const traced = !measured && process.platform === 'linux' && spawnSync('strace', [...straceArguments(join(work, 'probe')), process.execPath, '-e', '0']).status === 0;
  // One process of tests for each processor but one, which the browsers, the compilers and this process share.
  const width = Math.max(1, availableParallelism() - 1);

  writeUses(USES);
  const states = new Map<string, string>(); // nothing but the tests' own files changes while they run
  const state = (path: string, seen: Seen): string => {
    const key = `${seen} ${path}`;
    let s = states.get(key);
    if (s === undefined) states.set(key, (s = stateOf(join(root, path), seen)));
    return s;
  };

  type Unit = { part: string; file: string; lane: string; seconds: number; dir: string; setting: string; why: string };
  const units: Unit[] = [];
  let kept = 0;
  for (const { part, selected } of parts) for (const file of files) {
    const { lanes, seconds } = lanesOf(file, selected, width);
    for (let l = 1; l <= lanes; l++) {
      const lane = `${l}/${lanes}`;
      const s = setting(file, lane, { ...environment, UGM_PART: part || undefined });
      const dir = join(KEPT, `tests ${part} ${file} ${lane}`.replaceAll(/[ /:]+/g, '-'));
      const why = measured || forced('all') ? 'every test runs' : whyRun(dir, affected === undefined ? s : null, state);
      if (why === null) kept++;
      else units.push({ part, file, lane, seconds: seconds / lanes, dir, setting: s, why });
    }
  }
  units.sort((a, b) => b.seconds - a.seconds);
  console.log(`# ${kept} of ${kept + units.length} runs of test files are kept passes, whose every input is unchanged; ${units.length} run now${traced || measured ? '' : ', and no pass is kept, since this host cannot trace them (strace)'}`);

  // What a traced process and those it started read (inputs.ts), or the reason that it cannot be told.
  const read = (dir: string): Map<string, Seen> | string => {
    const traces = readdirSync(dir).map((f) => join(dir, f));
    const largest = Math.max(...traces.map((f) => statSync(f).size));
    if (largest > TRACE) return `one of its processes made ${Math.round(largest / 2 ** 20)} MiB of system calls`;
    return inputsOf((function* () { for (const f of traces) yield readFileSync(f, 'utf8'); })(), isInput);
  };
  const totals = new Map<string, number>();
  const failures: string[] = [];
  const notServed: string[] = [];
  let n = 0;
  const run = (u: Unit, trace = traced): Promise<void> => new Promise((done) => {
    const id = join(work, String(n++));
    const node = [process.execPath, '--use-env-proxy', `--test-reporter=${process.stdout.isTTY && affected === undefined ? 'spec' : 'tap'}`, join(root, 'test', u.file)];
    // A process that is traced cannot trace another, so the file that checks the tracing runs untraced.
    const tracing = trace && !readFileSync(join(root, 'test', u.file), 'utf8').includes('straceArguments(');
    const command = tracing ? ['strace', ...straceArguments(join(id, 't')), ...node] : node;
    mkdirSync(id);
    const start = Date.now();
    // UV_USE_IO_URING=0: Node reads files by system calls that strace sees.
    const child = spawn(command[0], command.slice(1), { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], env: { ...environment, UGM_PART: u.part, UGM_LANE: u.lane, UGM_USES: USES, UV_USE_IO_URING: '0' } });
    const out: Buffer[] = [];
    child.stdout.on('data', (b: Buffer) => out.push(b));
    child.stderr.on('data', (b: Buffer) => out.push(b));
    child.on('error', (e) => out.push(Buffer.from(String(e))));
    child.on('close', (code, signal) => {
      const text = Buffer.concat(out).toString('utf8');
      // strace that fails ends the test with it, so what failed is not the test, which runs again without it.
      if (tracing && code !== 0 && /^strace: /m.test(text)) {
        console.log(`# file test/${u.file} (lane ${u.lane}) runs again, untraced, since the tracing failed: ${/^strace: .*$/m.exec(text)![0]}`);
        rmSync(id, { recursive: true, force: true });
        return void run(u, false).then(done);
      }
      for (const m of text.matchAll(/^(?:#|ℹ) (tests|pass|fail|cancelled|skipped|todo) (\d+)$/gm)) totals.set(m[1], (totals.get(m[1]) ?? 0) + Number(m[2]));
      if (code !== 0 || !/^(?:#|ℹ) tests 0$/m.test(text)) console.log(`# file test/${u.file} (lane ${u.lane}, ${((Date.now() - start) / 1000).toFixed(1)} s; ${u.why})\n${text}`);
      if (code !== 0) {
        const named = text.split('\n').filter((l) => /^\s*(?:not ok \d+ - |✖ )/.test(l) && !/# (?:SKIP|TODO)/.test(l)).map((l) => l.trim());
        const hosts = affected !== undefined && code === 1 ? unserved(text) : null;
        (hosts ? notServed : failures).push(`test/${u.file} (${parts.length > 1 ? `part ${u.part}, ` : ''}${hosts?.join(', ') ?? signal ?? `exit code ${code}`})${[...new Set(named)].map((l) => `\n#   ${l}`).join('')}`);
      } else if (tracing) {
        const seen = read(id);
        if (typeof seen !== 'string') {
          keepPass(u.dir, { setting: u.setting, inputs: [...seen].map(([path, s]): Pass['inputs'][number] => {
            const p = relative(root, path);
            return [p, s, s === 'absent' ? 'absent' : state(p, s)];
          }) });
        } else console.log(`# file test/${u.file} (lane ${u.lane}) passed, and its pass is not kept, since what it read cannot be told: ${seen}`);
      }
      rmSync(id, { recursive: true, force: true });
      done();
    });
  });
  const queue = [...units];
  const start = Date.now();
  await Promise.all(Array.from({ length: width }, async () => {
    for (let u = queue.shift(); u; u = queue.shift()) await run(u);
  }));
  rmSync(work, { recursive: true, force: true });
  for (const [what, count] of totals) console.log(`# ${what} ${count}`);
  console.log(`# duration_ms ${Date.now() - start}`);
  if (notServed.length > 0) console.log(`# not run here, since a host would not serve a file that they need, and left to CI's full run:\n${notServed.map((f) => `# ${f}`).join('\n')}`);
  if (failures.length > 0) {
    console.log(`# failed:\n${failures.map((f) => `# ${f}`).join('\n')}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
