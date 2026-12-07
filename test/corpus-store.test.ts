// The store of fetched files in CI (.github/workflows/ci.yml, the corpus job): every job that installs and runs UGM
// starts from the newest store and uploads what it fetched that the store lacked, the corpus job waits for every such
// job and saves the store with their files added, and no job saves its own copy of the fetched files, which would hold
// only what that one job fetched.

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

test('every CI job that runs UGM starts from the shared store of fetched files and gives the corpus job what it fetched', () => {
  const ci = readFileSync(join(root, '.github', 'workflows', 'ci.yml'), 'utf8');
  const all = jobs(ci);
  const running = [...all].filter(([, text]) => /run: npm ci$/m.test(text)).map(([name]) => name);
  assert.ok(running.length > 0, 'no job runs npm ci');
  for (const name of running) {
    const text = all.get(name)!;
    assert.match(text, /[&*]corpus-restore\b/, `${name} does not start from the store`);
    assert.match(text, /[&*]corpus-before\b/, `${name} does not list the store before it runs`);
    assert.match(text, /[&*]corpus-new\b/, `${name} does not find the files it fetched`);
    assert.match(text, /[&*]corpus-upload\b/, `${name} does not upload the files it fetched`);
  }
  const corpus = all.get('corpus');
  assert.ok(corpus, 'ci.yml has no corpus job');
  const needs = /^ {4}needs: \[([^\]]*)\]$/m.exec(corpus)?.[1].split(',').map((x) => x.trim()) ?? [];
  for (const name of running) assert.ok(needs.includes(name), `the corpus job does not wait for ${name}`);
  assert.match(corpus, /uses: actions\/cache\/save@v4/, 'the corpus job does not save the store');
  for (const [name, text] of all) {
    for (const step of text.split(/\n(?= {6}- )/)) {
      if (/uses: actions\/cache@v4/.test(step)) assert.doesNotMatch(step, /\.cache\/(fetch|served)/, `${name} saves fetched files apart from the store`);
    }
  }
});
