// What is run again after a change (run.ts, inputs.ts): a test file's pass is used only while everything that the file's
// process, and every process it started, read is as it was.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { costsFrom } from './costs.ts';
import { inputsOf, stateOf, straceArguments, type Seen } from './inputs.ts';
import { root } from './load.ts';
import { keepPass, unserved, whyRun } from './run.ts';
import { laneOf, lanesOf, LANE_SECONDS, selectedPart, type FileCosts } from './part.ts';

const all = (path: string): boolean => path.startsWith('/r/');

test('what processes read is found from their system calls, in the order they made them, and what they wrote is no input', () => {
  const read = (at: number, path: string, dir = '/r'): string => `${at}.5 openat(AT_FDCWD<${dir}>, "${path}", O_RDONLY|O_CLOEXEC) = 17</r/x>`;
  const missing = (at: number, path: string): string => `${at}.0 openat(AT_FDCWD</r>, "${path}", O_RDONLY) = -1 ENOENT (No such file or directory)`;
  const write = (at: number, path: string): string => `${at}.0 openat(AT_FDCWD</r>, "${path}", O_WRONLY|O_CREAT|O_TRUNC, 0666) = 18</r/${path}>`;
  assert.deepEqual([...inputsOf([missing(1, 'a'), missing(2, '/elsewhere')], all)], [['/r/a', 'absent']]);
  // Written first, by any of the processes, and read afterwards; and what is under a directory they made.
  assert.deepEqual([...inputsOf([[read(5, 'made')].join('\n'), write(3, 'made')], all)], []);
  assert.deepEqual([...inputsOf([`1.0 mkdir("/r/d", 0777) = 0\n${missing(2, 'd/e')}`], all)], []);
  assert.deepEqual([...inputsOf([`${write(1, 'p')}\n2.0 rename("/r/p", "/r/q") = 0\n${read(3, 'q')}`], all)], []);
  // Not there, and then made: it was not there.
  assert.deepEqual([...inputsOf([[missing(1, 'late'), write(2, 'late'), read(3, 'late')].join('\n')], all)], [['/r/late', 'absent']]);
  // The last call of a process that was killed in it.
  for (const cut of ['2.0 openat(AT_FDCWD</r>, "b" <detached ...>', '2.0 ???()                 = ?']) assert.deepEqual([...inputsOf([`${missing(1, 'a')}\n${cut}`], all)], [['/r/a', 'absent']]);
  for (const cut of ['2.0 unlink("/r/b") = ? <unavailable>', '2.0 openat(AT_FDCWD</r>, "b", O_RDWR|O_CREAT, 0600) = ? <unavailable>']) assert.deepEqual([...inputsOf([`${missing(1, 'a')}\n${cut}`], all)], [['/r/a', 'absent']]);
  // A relative path whose directory a later call gives, before which the process moved to no other.
  const start = '1.0 access("f", R_OK) = -1 ENOENT (No such file or directory)';
  assert.deepEqual([...inputsOf([`${start}\n${missing(2, '/elsewhere')}`], all)], [['/r/f', 'absent']]);
  for (const move of ['chdir("/r/d") = 0', 'fchdir(3</r/d>) = 0']) assert.match(String(inputsOf([`${start}\n2.0 ${move}\n${missing(3, '/elsewhere')}`], all)), /no known directory/);
  assert.deepEqual([...inputsOf([`1.0 fchdir(3</r/d>) = 0\n2.0 access("f", R_OK) = -1 ENOENT (No such file or directory)`], all)], [['/r/d/f', 'absent']]);
  // What a link names is no file that was read or written, and the link was written.
  for (const link of ['symlink("t", "/r/l")', 'symlinkat("t", AT_FDCWD</r>, "l")']) assert.deepEqual([...inputsOf([`1.0 ${link} = 0\n${missing(2, 'l')}\n${missing(3, 't')}`], all)], [['/r/t', 'absent']]);
  // The same call made again and again counts once, at its first time, whichever process made that.
  assert.deepEqual([...inputsOf([`${missing(4, 'late')}\n${missing(5, 'late')}`, write(3, 'late'), missing(2, 'late')], all)], [['/r/late', 'absent']]);
  assert.deepEqual([...inputsOf([`${missing(4, 'late')}\n${missing(5, 'late')}`, write(3, 'late')], all)], []);
  // What cannot be told: a relative path whose directory no call gives, a line that is no call, a call cut short.
  assert.match(String(inputsOf(['1.0 access("f", R_OK) = -1 ENOENT (No such file or directory)'], all)), /no known directory/);
  assert.deepEqual([...inputsOf([`${missing(1, 'a')}\n2.0 access("f", R_OK) = -1 ENOENT (No such file or directory)`], all)], [['/r/a', 'absent'], ['/r/f', 'absent']]);
  assert.match(String(inputsOf(['what is this'], all)), /no system call/);
  assert.match(String(inputsOf(['1.0 openat(AT_FDCWD</r>, "a'], all)), /no result/);
});

test('the files that a process, the programs it starts and its workers read are its inputs, and a change of any of them is seen', (t) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'ugm-inputs-')));
  try {
    const at = (f: string): string => join(dir, 'in', f);
    mkdirSync(at('listed'), { recursive: true });
    for (const f of ['main.mjs', 'imported.mjs', 'read', 'by-program', 'by-worker', 'sized', 'listed/x', 'unread', 'rewritten', 'é "quoted"']) writeFileSync(at(f), f);
    writeFileSync(at('imported.mjs'), 'export const x = 1;');
    writeFileSync(at('main.mjs'), `
      import './imported.mjs';
      import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
      import { execFileSync } from 'node:child_process';
      import { Worker } from 'node:worker_threads';
      process.chdir(${JSON.stringify(at('.'))});
      readFileSync('read'); readFileSync('é "quoted"'); statSync('sized').size; existsSync('not-there'); readdirSync('listed');
      if (process.argv[2]) writeFileSync('rewritten', readFileSync('rewritten'));
      writeFileSync('own', 'x'); readFileSync('own');
      execFileSync('cat', ['by-program']);
      await new Promise((done) => new Worker("require('node:fs').readFileSync('by-worker')", { eval: true }).on('exit', done));
    `);
    const trace = (...args: string[]): Map<string, Seen> | string | undefined => {
      const out = mkdtempSync(join(dir, 'trace-'));
      const r = spawnSync('strace', [...straceArguments(join(out, 't')), process.execPath, at('main.mjs'), ...args], { encoding: 'utf8' });
      if (r.error || /ptrace|PTRACE/.test(r.stderr)) return undefined;
      assert.equal(r.status, 0, r.stderr);
      return inputsOf(readdirSync(out).map((f) => readFileSync(join(out, f), 'utf8')), (p) => p.startsWith(join(dir, 'in') + '/'));
    };
    const seen = trace();
    if (seen === undefined) return t.skip('this host has no strace, or lets it trace nothing');
    assert.ok(typeof seen !== 'string', String(seen));
    const found = Object.fromEntries([...seen].map(([p, s]) => [p.slice(join(dir, 'in').length + 1), s]));
    delete found['package.json']; // where Node looks for the kind of a module
    assert.deepEqual(found, { 'main.mjs': 'file', 'imported.mjs': 'file', read: 'file', 'by-program': 'file', 'by-worker': 'file', sized: 'file', listed: 'list', 'not-there': 'absent', 'é "quoted"': 'file' });
    assert.match(String(trace('rewrite')), /was read and then written$/);

    // Its pass is used while every input is as it was, and only under its own setting.
    const kept = join(dir, 'kept');
    const state = (p: string, s: Seen): string => stateOf(p, s);
    assert.match(whyRun(kept, 's', state) ?? '', /no kept pass/);
    keepPass(kept, { setting: 's', inputs: [...seen].map(([p, s]) => [p, s, state(p, s)]) });
    assert.equal(whyRun(kept, 's', state), null);
    assert.match(whyRun(kept, 'another', state) ?? '', /no kept pass/);

    // For a pass made on any host, the host's own files do not count (UGM_AFFECTED).
    const elsewhere = join(dir, 'elsewhere');
    const changed = (path: string): string => (path === 'src/a.ts' ? 'as it was' : 'changed');
    keepPass(elsewhere, { setting: 's', inputs: ['src/a.ts', '../_temp/a', '.git/HEAD', '.cache/ares'].map((p) => [p, 'file', 'as it was']) });
    assert.equal(whyRun(elsewhere, null, changed), null);
    assert.match(whyRun(elsewhere, 's', changed) ?? '', /changed: .*_temp/);
    assert.match(whyRun(elsewhere, null, () => 'changed') ?? '', /changed: src\/a\.ts$/);

    const changes: [string, () => void, () => void][] = [
      ['by-program', () => writeFileSync(at('by-program'), 'other'), () => writeFileSync(at('by-program'), 'by-program')],
      ['read', () => rmSync(at('read')), () => writeFileSync(at('read'), 'read')],
      ['not-there', () => writeFileSync(at('not-there'), ''), () => rmSync(at('not-there'))],
      ['listed', () => writeFileSync(at('listed/y'), ''), () => rmSync(at('listed/y'))],
    ];
    for (const [f, change, undo] of changes) {
      change();
      assert.match(whyRun(kept, 's', state) ?? '', new RegExp(`changed: .*${f}$`), f);
      undo();
      assert.equal(whyRun(kept, 's', state), null, `${f}, as it was`);
    }
    writeFileSync(at('unread'), 'other');
    writeFileSync(at('listed/x'), 'other');
    assert.equal(whyRun(kept, 's', state), null, 'files it did not read');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a run is left to CI only when every test that failed was refused a file by a host', () => {
  const failed = (error: string, type = 'testCodeFailure', indent = ''): string => ['not ok 1 - a test', '  ---', `  failureType: '${type}'`, `  error: '${error}'`, '  ...', ''].map((l) => indent + l).join('\n');
  const end = '# fail 1\n# cancelled 0\n';
  const refused = failed('https://example.org/a/b.rom: HTTP 429');
  assert.deepEqual(unserved(`ok 1 - another\n${refused}${end}`), ['example.org']);
  assert.deepEqual(unserved(`${failed('https://example.org/a: HTTP 503', undefined, '    ')}${failed('1 subtest failed', 'subtestsFailed')}${end}`), ['example.org']);
  assert.equal(unserved(refused + failed('Expected values to be strictly equal') + end), null);
  assert.equal(unserved(failed('https://example.org/a: HTTP 404') + end), null, 'an address that names nothing');
  assert.equal(unserved(`${refused}# cancelled 1\n`), null);
  assert.equal(unserved(end), null, 'a process that failed with no failed test');
});

test('the lanes of a file hold each of its tests once, and a file that takes long has more of them', () => {
  const files: FileCosts = {
    'long.test.ts': { tests: Object.fromEntries(Array.from({ length: 12 }, (_, k) => [`l${k}`, 10 + 7 * k])), others: 30 },
    'short.test.ts': { tests: { s: 6 }, others: 2 },
  };
  assert.equal(lanesOf('long.test.ts', null, 3, files).lanes, 3);
  assert.equal(lanesOf('long.test.ts', null, 100, files).lanes, Math.ceil((12 * 10 + 7 * 66 + 30) / LANE_SECONDS));
  assert.equal(lanesOf('long.test.ts', 'quick', 3, files).lanes, 1); // its others alone
  assert.equal(lanesOf('long.test.ts', selectedPart('measured:1/2'), 3, files).lanes, 1);
  assert.equal(lanesOf('short.test.ts', null, 3, files).lanes, 1);
  assert.equal(lanesOf('unnamed.test.ts', null, 3, files).lanes, 1);
  for (const spec of [undefined, 'quick', '2/3', 'gate:1/2']) {
    for (const lanes of [1, 2, 3]) {
      for (const name of ['l0', 'l11', 'unnamed', 'another']) {
        const l = laneOf(name, lanes, 'long.test.ts', selectedPart(spec), files);
        assert.ok(Number.isInteger(l) && l >= 1 && l <= lanes);
      }
    }
  }
});

test('the costs are read from the output of a full run, by file', () => {
  const entry = (name: string, ms: number, type = 'test'): string => `    ok 1 - ${name}\n      ---\n      duration_ms: ${ms}\n      type: '${type}'\n      ...\n`;
  const output = `# file test/b.test.ts (lane 1/2, 9 s; x)\n${entry('long', 7400)}${entry('short', 1400)}# file test/a.test.ts (lane 1/1, 9 s; x)\n${entry('s', 90000, 'suite')}${entry('short', 200)}`;
  const second = `2026-01-01T00:00:00.0000000Z # file test/b.test.ts (lane 2/2, 9 s; x)\n${entry('other', 1400)}`;
  assert.deepEqual(costsFrom([output, second]), { 'b.test.ts': { tests: { long: 7 }, others: 3 } });
});

test('a test whose tracing fails runs again untraced, and its own result counts', (t) => {
  if (process.platform !== 'linux') return t.skip('this host is not traced');
  const bin = mkdtempSync(join(tmpdir(), 'ugm-strace-'));
  try {
    // A strace that traces nothing: it runs what only looks whether it is there, and fails at anything else.
    writeFileSync(join(bin, 'strace'), '#!/bin/bash\n[ "${*: -2}" = "-e 0" ] && exit 0\necho "strace: ptrace(PTRACE_LISTEN,pid:1,sig:0): Input/output error" >&2\nexit 1\n', { mode: 0o755 });
    const r = spawnSync(process.execPath, [join(root, 'test', 'run.ts'), 'text.test.ts'], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, UGM_PART: '', UGM_RERUN: 'all' }, encoding: 'utf8' });
    assert.match(r.stdout, /^# file test\/text\.test\.ts \(lane 1\/1\) runs again, untraced, since the tracing failed: strace: ptrace/m);
    assert.match(r.stdout, /^# file test\/text\.test\.ts \(lane 1\/1, [^]*^ok 1 - /m);
    assert.equal(r.status, 0, r.stdout + r.stderr);
  } finally {
    rmSync(bin, { recursive: true, force: true });
  }
});
