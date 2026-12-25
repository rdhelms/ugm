// Before a push, `node test/affected.ts` checks the types, builds the site, and runs the tests of the gate (part.ts),
// which CI runs on every push, that the change affects, and those alone, so that what would fail there is found here. It
// leaves browser.test.ts to CI, since any change of a machine affects all of it, and it takes as long as the others
// together: `node --use-env-proxy test/browser.test.ts` runs it here, which a change of the app (web/) is worth.
//
// What a change affects is told by the kept passes (run.ts): a test file is run only when no kept pass of it, made here
// or by CI, read what it would read now. This host starts from the store of main's newest run, which CI uploads with the
// run (ci.yml, the corpus job), and adds its own passes to it, so running this again costs only what changed since. Where
// the store cannot be had, every test of the gate runs.
//
// When all of them pass and the checkout is exactly its commit, the commit's tree is noted in PASSED, by which
// .githooks/pre-push lets the commit through.

import { execFile, execFileSync, spawn } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { REPOSITORY } from '../web/issues.ts';
import { KEPT } from './kept.ts';
import { root } from './load.ts';

const PASSED = join(root, '.cache', 'affected');
const FROM = join(root, '.cache', 'kept-from'); // the CI run whose store this host took last
const repository = new URL(REPOSITORY).pathname.slice(1);
const git = (...args: string[]): string => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const api = async (path: string): Promise<unknown> => JSON.parse((await promisify(execFile)('gh', ['api', `repos/${repository}/actions/${path}`], { maxBuffer: 2 ** 26 })).stdout);

// The tree of the checkout's commit, or null when the checkout holds changes that are not committed.
const clean = (): string | null => (git('status', '--porcelain') === '' ? git('rev-parse', 'HEAD^{tree}') : null);

// Runs a program with this host's output, and gives whether it succeeded.
const run = (program: string, args: string[], env: Record<string, string> = {}, out: number | 'inherit' = 'inherit'): Promise<boolean> =>
  new Promise((done) => spawn(program, args, { cwd: root, stdio: ['ignore', out, 'inherit'], env: { ...process.env, ...env } }).on('error', () => done(false)).on('close', (code) => done(code === 0)));

// Adds the store of main's newest run that has one to this host's.
async function takeStore(): Promise<void> {
  const { workflow_runs: runs } = await api('workflows/ci.yml/runs?branch=main&event=push&per_page=10') as { workflow_runs: { id: number }[] };
  for (const { id } of runs) {
    if (existsSync(FROM) && readFileSync(FROM, 'utf8') === String(id)) return;
    const { artifacts } = await api(`runs/${id}/artifacts?name=kept`) as { artifacts: { id: number; expired: boolean }[] };
    const store = artifacts.find((a) => !a.expired);
    if (!store) continue;
    const dir = mkdtempSync(join(tmpdir(), 'ugm-kept-'));
    try {
      const file = join(dir, 'kept.zip');
      const out = openSync(file, 'w');
      const got = await run('gh', ['api', `repos/${repository}/actions/artifacts/${store.id}/zip`], {}, out);
      closeSync(out);
      if (!got || !await run('bash', ['-o', 'pipefail', '-c', 'unzip -p "$1" kept.tar.gz | tar xz .cache/kept', 'bash', file])) throw new Error(`the artifact ${store.id} was not read`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    writeFileSync(FROM, String(id));
    // As in CI's store, the newest 4 runs of each check and lane stay: whatever judges a kept run reads all that it has.
    for (const d of readdirSync(KEPT)) {
      const kept = readdirSync(join(KEPT, d)).map((f) => join(KEPT, d, f));
      for (const { f } of kept.map((f) => ({ f, at: statSync(f).mtimeMs })).sort((a, b) => b.at - a.at).slice(4)) rmSync(f);
    }
    return;
  }
}

const tree = clean();
const node = (args: string[], env: Record<string, string> = {}): Promise<boolean> => run(process.execPath, args, env);
const [types] = await Promise.all([
  node([createRequire(import.meta.url).resolve('typescript/bin/tsc'), '-p', '.']),
  takeStore().catch((e: Error) => console.log(`# main's kept passes cannot be had, so every test without a pass of this host's own runs: ${e.message.split('\n')[0]}`)),
]);
if (!types || !await node([join('web', 'build.ts')])) { // the build reads which claims the kept runs prove
  console.log('# the types or the build are wrong, so no test ran');
  process.exit(1);
}
mkdirSync(PASSED, { recursive: true });
const parts = Number(/UGM_PART: gate:\$\{\{ matrix\.part \}\}\/(\d+)/.exec(readFileSync(join(root, '.github', 'workflows', 'ci.yml'), 'utf8'))![1]);
const gate = ['quick', ...Array.from({ length: parts }, (_, i) => `gate:${i + 1}/${parts}`)].join();
const files = readdirSync(join(root, 'test')).filter((f) => f.endsWith('.test.ts') && f !== 'browser.test.ts');
if (!await node(['--use-env-proxy', join('test', 'run.ts'), ...files], { UGM_AFFECTED: gate })) {
  console.log('# tests that the change affects failed (listed above)');
  process.exitCode = 1;
} else if (tree !== null && tree === clean()) {
  writeFileSync(join(PASSED, tree), '');
  console.log('# every test that the change affects passed: the commit can be pushed');
} else console.log('# every test that the change affects passed, with changes that are not committed: commit them and run this again before the push');
