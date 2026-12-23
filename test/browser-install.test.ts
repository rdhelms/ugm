// CI's install of Chromium (.github/workflows/ci.yml, the step anchored &browser) survives an outage of a package host
// and never hides a failure: it installs the packages that an earlier job kept, and where there are none or they do not
// install, it sets aside every apt source that names a host outside ubuntu.com, retries the install with backoff, keeps
// the packages for later jobs, and fails when the last attempt fails. This runs the step's own script, as GitHub runs it
// (bash -eo pipefail), against directories of apt sources and packages and stubs of npx, sudo, dpkg and sleep.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { root } from './load.ts';

const SOURCES = '/etc/apt/sources.list.d';
const ARCHIVES = '/var/cache/apt/archives';

// The script of the step anchored &browser.
function browserScript(ci: string): string {
  const m = /^( +)- &browser\n\1 {2}run: \|\n((?:\1 {4}.*\n)+)/m.exec(ci);
  assert.ok(m, 'ci.yml has no step anchored &browser with a script');
  return m[2].split('\n').map((l) => l.slice(m[1].length + 4)).join('\n');
}

test('CI installs the browser only in its one step, which uses the packages kept before, or else sets aside every apt source outside ubuntu.com, retries with backoff, and fails when the last attempt fails', () => {
  const ci = readFileSync(join(root, '.github', 'workflows', 'ci.yml'), 'utf8');
  const script = browserScript(ci);
  assert.equal([...ci.matchAll(/playwright-core install/g)].length, [...script.matchAll(/playwright-core install/g)].length, 'ci.yml installs the browser other than in the step anchored &browser');
  for (const d of [SOURCES, ARCHIVES]) assert.ok(script.includes(d), `the browser step does not read ${d}`);
  // `before`: the packages that an earlier job kept, and whether they install.
  const run = (failures: number, before: 'none' | 'install' | 'do not install' = 'none') => {
    const dir = mkdtempSync(join(tmpdir(), 'ugm-browser-'));
    try {
      const sources = join(dir, 'sources'), bin = join(dir, 'bin'), temp = join(dir, 'temp'), archives = join(dir, 'archives'), packages = join(dir, '.cache', 'browser-packages');
      for (const d of [sources, bin, temp, archives]) mkdirSync(d);
      writeFileSync(join(archives, 'fonts.deb'), 'fetched');
      if (before !== 'none') {
        mkdirSync(packages, { recursive: true });
        writeFileSync(join(packages, 'fonts.deb'), 'kept before');
      }
      writeFileSync(join(sources, 'ubuntu.sources'), 'Types: deb\nURIs: http://azure.archive.ubuntu.com/ubuntu/\nSuites: noble\n\nTypes: deb\nURIs: http://security.ubuntu.com/ubuntu/\n');
      writeFileSync(join(sources, 'microsoft-prod.list'), 'deb [arch=amd64,armhf,arm64] https://packages.microsoft.com/ubuntu/24.04/prod noble main\n');
      writeFileSync(join(sources, 'mixed.sources'), 'URIs: http://archive.ubuntu.com/ubuntu/\n\nURIs: https://ppa.launchpadcontent.net/x/y/ubuntu\n');
      writeFileSync(join(sources, 'notubuntu.com.list'), 'deb http://ubuntu.com.example.org/ubuntu noble main\n');
      const stub = (name: string, body: string) => { writeFileSync(join(bin, name), `#!/bin/bash\n${body}\n`); chmodSync(join(bin, name), 0o755); };
      stub('npx', `[ "$*" = "playwright-core install chromium" ] && exit 0; n=$(cat "${dir}/attempts" 2>/dev/null || echo 0); n=$((n + 1)); echo $n > "${dir}/attempts"; [ "$*" = "playwright-core install --with-deps chromium" ] && [ $n -gt ${failures} ]`);
      stub('sudo', '"$@"');
      stub('dpkg', `[ "$*" = "-i ${join(packages, 'fonts.deb')}" ] && ${before === 'install'}`);
      stub('sleep', `echo "$1" >> "${dir}/slept"`);
      const r = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script.replaceAll(SOURCES, sources).replaceAll(ARCHIVES, archives)], {
        env: { PATH: `${bin}:${process.env.PATH}`, RUNNER_TEMP: temp, HOME: dir }, encoding: 'utf8',
      });
      const kept = ['ubuntu.sources', 'microsoft-prod.list', 'mixed.sources', 'notubuntu.com.list'].filter((f) => existsSync(join(sources, f)));
      const read = (f: string) => existsSync(join(dir, f)) ? readFileSync(join(dir, f), 'utf8').trim().split('\n') : [];
      const stored = read('.cache/browser-packages/fonts.deb')[0];
      return { status: r.status, kept, stored, attempts: Number(read('attempts')[0] ?? 0), slept: read('slept').map(Number) };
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
    assert.equal(r.stored, failures < 4 ? 'fetched' : undefined, 'the packages of an install are kept, and of no failed one');
    for (let k = 1; k < r.slept.length; k++) assert.ok(r.slept[k] > r.slept[k - 1], 'the browser step does not back off');
  }
  const again = run(4, 'install');
  assert.deepEqual([again.status, again.attempts, again.stored], [0, 0, 'kept before'], 'packages kept before that install are not fetched again');
  const stale = run(0, 'do not install');
  assert.deepEqual([stale.status, stale.attempts, stale.stored], [0, 1, 'fetched'], 'packages kept before that do not install are fetched again');
});
