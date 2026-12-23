// The stores of CI (.github/workflows/ci.yml, the corpus job): the store of fetched files and the store of kept runs
// (test/kept.ts, test/run.ts). Every job that installs and runs UGM before the corpus job starts from the newest store
// of fetched files and the newest stores of kept runs, and uploads what it wrote that the stores lacked; the corpus job
// waits for every such job and saves the stores with their files added; the site job, after it, builds the site from the
// stores so saved; and no job saves its own copy of either store, which would hold only what that one job wrote.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
    assert.match(text, /[&*]corpus-restore\b/, `${name} does not start from the store of fetched files`);
    assert.match(text, /[&*]kept-restore-main\n[^]*[&*]kept-restore\n[^]*[&*]kept-merged\n[^]*[&*]corpus-before\n/, `${name} runs the tests and does not start from the stores of kept runs of main, of its branch and of the branch it merged`);
    assert.match(text, /[&*]corpus-before\b/, `${name} does not mark the stores before it runs`);
    assert.match(text, /[&*]corpus-new\b/, `${name} does not find the files it wrote`);
    assert.match(text, /[&*]corpus-upload\b/, `${name} does not upload the files it wrote`);
  }
  assert.match(ci, /&corpus-new\n[^]*?\n {10}pack corpus-new \.cache\/fetch \.cache\/served\n {10}pack kept-new \.cache\/kept\n/, 'the files a job wrote are not looked for in every store');
  const corpus = all.get('corpus');
  assert.ok(corpus, 'ci.yml has no corpus job');
  for (const name of running) assert.ok(needsOf(corpus).includes(name), `the corpus job does not wait for ${name}`);
  assert.match(corpus, /uses: actions\/cache\/save@v4\n {8}with:\n {10}path: \|\n {12}\.cache\/fetch\n {12}\.cache\/served\n/, 'the corpus job does not save the store of fetched files');
  assert.match(corpus, /uses: actions\/cache\/save@v4\n {8}with:\n {10}path: \.cache\/kept\n/, 'the corpus job does not save the store of kept runs');
  const site = all.get('site');
  assert.ok(site, 'ci.yml has no site job');
  assert.ok(needsOf(site).includes('corpus'), 'the site job does not wait for the corpus job');
  assert.match(site, /\*corpus-restore\n[^]*\*kept-restore-main\n[^]*\*kept-restore\n[^]*run: npm run build\n[^]*name: site\n/, 'the site job does not build the site from both stores');
  for (const job of ['preview', 'deploy']) assert.ok(needsOf(all.get(job)!).includes('site'), `the ${job} job does not wait for the site job`);
  for (const [name, text] of all) {
    for (const step of text.split(/\n(?= {6}- )/)) {
      if (/uses: actions\/cache@v4/.test(step)) assert.doesNotMatch(step, /\.cache\/(fetch|served|kept)/, `${name} saves a store apart from the corpus job`);
    }
    if (name !== 'site') assert.doesNotMatch(text, /upload-artifact@v4\n {8}with:\n {10}name: site\n/, `${name} uploads a site that the stores did not build`);
  }
});
