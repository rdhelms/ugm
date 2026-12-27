// The stores of CI (.github/workflows/ci.yml, the corpus job): the stores of fetched files and the stores of kept runs
// (test/kept.ts, test/run.ts). Every job that installs and runs UGM before the corpus job starts from the newest
// stores of main and of its branch, and uploads what it wrote that the stores lacked; the corpus job
// waits for every such job and saves the stores with their files added; the site job, after it, builds the site from the
// stores so saved; and no job saves its own copy of either store, which would hold only what that one job wrote.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { root } from './load.ts';

// Each job of the workflow by name, with its text.
function jobs(ci: string): Map<string, string> {
  const body = ci.slice(ci.indexOf('\njobs:\n'));
  const out = new Map<string, string>();
  const heads = [...body.matchAll(/^ {2}([\w-]+):$/gm)];
  heads.forEach((m, k) => out.set(m[1], body.slice(m.index!, heads[k + 1]?.index ?? body.length)));
  return out;
}

test('every CI job that runs UGM starts from the shared stores and gives the corpus job what it wrote, and the site is built from the stores the corpus job saved', () => {
  const ci = readFileSync(join(root, '.github', 'workflows', 'ci.yml'), 'utf8');
  const all = jobs(ci);
  const needsOf = (text: string): string[] => /^ {4}needs: \[([^\]]*)\]$/m.exec(text)?.[1].split(',').map((x) => x.trim()) ?? (/^ {4}needs: ([\w-]+)$/m.exec(text)?.slice(1) ?? []);
  const running = [...all].filter(([name, text]) => /run: npm ci$/m.test(text) && !needsOf(text).includes('corpus') && name !== 'corpus').map(([name]) => name);
  assert.ok(running.length > 0, 'no job runs npm ci');
  for (const name of running) {
    const text = all.get(name)!;
    assert.match(text, /[&*]served\n[^]*[&*]corpus-restore-main\n[^]*[&*]corpus-restore\n/, `${name} does not start from the served media and the stores of fetched files of main and of its branch`);
    assert.match(text, /[&*]kept-restore-main\n[^]*[&*]kept-restore\n[^]*[&*]kept-merged\n[^]*[&*]corpus-before\n/, `${name} runs the tests and does not start from the stores of kept runs of main, of its branch and of the branch it merged`);
    assert.match(text, /[&*]corpus-before\b/, `${name} does not mark the stores before it runs`);
    assert.match(text, /[&*]corpus-new\b/, `${name} does not find the files it wrote`);
    assert.match(text, /[&*]corpus-upload\b/, `${name} does not upload the files it wrote`);
  }
  assert.match(ci, /&corpus-new\n[^]*?\n {10}pack corpus-new \.cache\/fetch\n {10}pack kept-new \.cache\/kept\n/, 'the files a job wrote are not looked for in every store');
  const corpus = all.get('corpus');
  assert.ok(corpus, 'ci.yml has no corpus job');
  for (const name of running) assert.ok(needsOf(corpus).includes(name), `the corpus job does not wait for ${name}`);
  assert.match(corpus, /uses: actions\/cache\/save@v4\n {8}with:\n {10}path: \.cache\/fetch\n/, 'the corpus job does not save the store of fetched files');
  // A branch's store of fetched files is made without main's, which is too large to be copied for each branch.
  assert.doesNotMatch(corpus, /\*corpus-restore-main/, 'the corpus job copies main\'s store of fetched files');
  assert.match(corpus, /github\.ref == 'refs\/heads\/main'\n {8}uses: actions\/cache\/restore@v4\n {8}with:\n {10}path: \.cache\/fetch\n {10}key: corpus-main-/, 'the corpus job adds to main\'s store of fetched files on another branch');
  assert.match(corpus, /uses: actions\/cache\/save@v4\n {8}with:\n {10}path: \.cache\/kept\n/, 'the corpus job does not save the store of kept runs');
  const site = all.get('site');
  assert.ok(site, 'ci.yml has no site job');
  assert.ok(needsOf(site).includes('corpus'), 'the site job does not wait for the corpus job');
  assert.match(site, /\*served\n[^]*\*kept-restore-main\n[^]*\*kept-restore\n[^]*run: npm run build -- pictures\n[^]*name: site\n/, 'the site job does not build the site from the served media and the stores of kept runs');
  for (const job of ['preview', 'deploy']) assert.ok(needsOf(all.get(job)!).includes('site'), `the ${job} job does not wait for the site job`);
  for (const [name, text] of all) {
    for (const step of text.split(/\n(?= {6}- )/)) {
      if (/uses: actions\/cache@v4/.test(step)) assert.doesNotMatch(step, /\.cache\/(fetch|kept)/, `${name} saves a store apart from the corpus job`);
    }
    if (name !== 'site') assert.doesNotMatch(text, /upload-artifact@v4\n {8}with:\n {10}name: site\n/, `${name} uploads a site that the stores did not build`);
  }
});

test('main deletes the older copies of its store of fetched files once its new one is saved, and no other', (t) => {
  if (process.platform === 'win32') return t.skip('this host has no bash');
  const ci = readFileSync(join(root, '.github', 'workflows', 'ci.yml'), 'utf8');
  const m = /^ {6}- if: (.*)\n {8}env:\n {10}GH_TOKEN: .*\n {10}SAVED: \*corpus-key\n {8}run: \|\n((?: {10}.*\n)+)/m.exec(jobs(ci).get('corpus')!);
  assert.ok(m, 'the corpus job has no step that deletes the older copies');
  assert.equal(m[1], "steps.new.outputs.fetched != '0' && github.ref == 'refs/heads/main'");
  const dir = mkdtempSync(join(tmpdir(), 'ugm-copies-'));
  try {
    // A gh that lists the copies in LIST, newest first, and notes what it is told to delete.
    writeFileSync(join(dir, 'gh'), '#!/bin/bash\nif [ "$2" = -X ]; then echo "$3 ${4##*/}" >> "$NOTED"; else printf %s "$LIST"; fi\n', { mode: 0o755 });
    const deleted = (list: string): string[] => {
      const noted = join(dir, 'noted');
      writeFileSync(noted, '');
      const r = spawnSync('bash', ['-e', '-c', m[2].replace(/^ {10}/gm, '')], { encoding: 'utf8', env: {
        PATH: `${dir}:${process.env.PATH}`, LIST: list, NOTED: noted, SAVED: 'corpus-main-30-1', GITHUB_REPOSITORY: 'a/b', GITHUB_REF: 'refs/heads/main' } });
      assert.equal(r.status, 0, r.stderr);
      return readFileSync(noted, 'utf8').split('\n').filter((l) => l !== '');
    };
    assert.deepEqual(deleted('4 corpus-main-40-1\n3 corpus-main-30-1\n2 corpus-main-20-1\n1 corpus-main-10-2\n'), ['DELETE 2', 'DELETE 1']);
    assert.deepEqual(deleted('3 corpus-main-30-1\n2 corpus-main-20-1\n1 corpus-main-10-2\n'), ['DELETE 2', 'DELETE 1']);
    assert.deepEqual(deleted('3 corpus-main-30-1\n'), []);
    assert.deepEqual(deleted('2 corpus-main-20-1\n1 corpus-main-30-10\n'), [], 'the new copy was not saved');
    assert.deepEqual(deleted(''), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
