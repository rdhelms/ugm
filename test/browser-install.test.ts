// CI's install of Chromium (.github/workflows/ci.yml, the step anchored &browser) survives an outage of a package host
// and never hides a failure: it sets aside every apt source that names a host outside ubuntu.com, retries the install
// with backoff, and fails when the last attempt fails. This runs the step's own script, as GitHub runs it (bash -eo
// pipefail), against a directory of apt sources and stubs of npx, sudo and sleep.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { root } from './load.ts';

const SOURCES = '/etc/apt/sources.list.d';

// The script of the step anchored &browser.
function browserScript(ci: string): string {
  const m = /^( +)- &browser\n\1 {2}run: \|\n((?:\1 {4}.*\n)+)/m.exec(ci);
  assert.ok(m, 'ci.yml has no step anchored &browser with a script');
  return m[2].split('\n').map((l) => l.slice(m[1].length + 4)).join('\n');
}

test('CI installs the browser only in its one step, which sets aside every apt source outside ubuntu.com, retries with backoff, and fails when the last attempt fails', () => {
  const ci = readFileSync(join(root, '.github', 'workflows', 'ci.yml'), 'utf8');
  const script = browserScript(ci);
  assert.equal([...ci.matchAll(/playwright-core install/g)].length, 1, 'ci.yml installs the browser other than in the step anchored &browser');
  assert.ok(script.includes(SOURCES), `the browser step does not read ${SOURCES}`);
  const run = (failures: number) => {
    const dir = mkdtempSync(join(tmpdir(), 'ugm-browser-'));
    try {
      const sources = join(dir, 'sources'), bin = join(dir, 'bin'), temp = join(dir, 'temp');
      for (const d of [sources, bin, temp]) mkdirSync(d);
      writeFileSync(join(sources, 'ubuntu.sources'), 'Types: deb\nURIs: http://azure.archive.ubuntu.com/ubuntu/\nSuites: noble\n\nTypes: deb\nURIs: http://security.ubuntu.com/ubuntu/\n');
      writeFileSync(join(sources, 'microsoft-prod.list'), 'deb [arch=amd64,armhf,arm64] https://packages.microsoft.com/ubuntu/24.04/prod noble main\n');
      writeFileSync(join(sources, 'mixed.sources'), 'URIs: http://archive.ubuntu.com/ubuntu/\n\nURIs: https://ppa.launchpadcontent.net/x/y/ubuntu\n');
      writeFileSync(join(sources, 'notubuntu.com.list'), 'deb http://ubuntu.com.example.org/ubuntu noble main\n');
      const stub = (name: string, body: string) => { writeFileSync(join(bin, name), `#!/bin/bash\n${body}\n`); chmodSync(join(bin, name), 0o755); };
      stub('npx', `n=$(cat "${dir}/attempts" 2>/dev/null || echo 0); n=$((n + 1)); echo $n > "${dir}/attempts"; [ "$*" = "playwright-core install --with-deps chromium" ] && [ $n -gt ${failures} ]`);
      stub('sudo', '"$@"');
      stub('sleep', `echo "$1" >> "${dir}/slept"`);
      const r = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script.replaceAll(SOURCES, sources)], {
        env: { PATH: `${bin}:${process.env.PATH}`, RUNNER_TEMP: temp }, encoding: 'utf8',
      });
      const kept = ['ubuntu.sources', 'microsoft-prod.list', 'mixed.sources', 'notubuntu.com.list'].filter((f) => existsSync(join(sources, f)));
      const read = (f: string) => existsSync(join(dir, f)) ? readFileSync(join(dir, f), 'utf8').trim().split('\n') : [];
      return { status: r.status, kept, attempts: Number(read('attempts')[0] ?? 0), slept: read('slept').map(Number) };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  for (let failures = 0; failures <= 4; failures++) {
    const r = run(failures);
    assert.deepEqual(r.kept, ['ubuntu.sources'], 'the browser step keeps an apt source that names a host outside ubuntu.com, or sets aside one of ubuntu.com');
    assert.equal(r.attempts, Math.min(failures + 1, 4), `after ${failures} failures the browser step made ${r.attempts} attempts`);
    assert.equal(r.status === 0, failures < 4, `after ${failures} failures the browser step exits ${r.status}`);
    assert.equal(r.slept.length, Math.min(failures, 3));
    for (let k = 1; k < r.slept.length; k++) assert.ok(r.slept[k] > r.slept[k - 1], 'the browser step does not back off');
  }
});
