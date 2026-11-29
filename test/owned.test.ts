// Checks of evidence from a person's own copy (src/evidence.ts, test/owned.ts): runs.json is validated, every
// machine's recorded runs belong to its checks that read a copy, and the whole path works end to end on a game
// that CI may hold, 8-Bit Table Tennis (MIT), read as if it were a person's copy.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { obtain, parseRuns, recordRun, runBasis, runsProblems, type Check, type CheckEnv, type OwnFile, type RecordedRun } from '../src/evidence.ts';
import { Session, sha256 } from '../src/index.ts';
import { CHECKS } from '../checks/index.ts';
import { nodeEnv, ownCopies } from './corpus.ts';
import { machineDesign, machineSources, root } from './load.ts';
import { outcome, readRuns } from './owned.ts';

const H = (c: string) => c.repeat(64);
const run = (over: Partial<RecordedRun> = {}): RecordedRun => ({
  check: 'k', basis: H('a'), own: [H('b')], unit: 'play', items: [{ id: 'play 1', passed: 1, total: 1, checkpoints: [{ at: 60, hash: H('c') }] }], ...over,
});

test('runs.json is validated, and holds only hashes, counts and short labels', () => {
  const good = { machine: 'm', runs: [run()] };
  assert.deepEqual(parseRuns(good), good);
  assert.throws(() => parseRuns({ ...good, extra: 1 }), /unknown field "extra"/);
  assert.throws(() => parseRuns({ ...good, runs: [{ ...run(), bytes: 'AAAA' }] }), /unknown field "bytes"/);
  assert.throws(() => parseRuns({ ...good, runs: [run({ basis: 'abc' })] }), /basis is not a SHA-256/);
  assert.throws(() => parseRuns({ ...good, runs: [run({ own: [] })] }), /names no file/);
  assert.throws(() => parseRuns({ ...good, runs: [run({ items: [{ id: 'x'.repeat(65), passed: 0, total: 0, checkpoints: [] }] })] }), /not a short label/);
  assert.throws(() => parseRuns({ ...good, runs: [run({ items: [{ id: 'a\nb', passed: 0, total: 0, checkpoints: [] }] })] }), /not a short label/);
  assert.throws(() => parseRuns({ ...good, runs: [run({ items: [{ id: 'a', passed: 2, total: 1, checkpoints: [] }] })] }), /more than its total/);
  assert.throws(() => parseRuns({ ...good, runs: [run(), run()] }), /more than one recorded run/);
});

test('a check is rerun when it reads no copy or the host holds the copy, and otherwise judged by its recorded run', () => {
  const plain: Check = { id: 'k', machine: 'm', run: async () => ({ check: 'k', unit: 'play', items: [] }) };
  const owned: Check = { ...plain, own: [{ name: 'GAME', bytes: 1, sha256: H('b') }] };
  assert.deepEqual(obtain(plain, false, [], H('a')), { by: 'rerun' });
  assert.deepEqual(obtain(owned, true, [], H('a')), { by: 'rerun' });
  assert.deepEqual(obtain(owned, false, [], H('a')), { by: 'missing' });
  assert.deepEqual(obtain(owned, false, [run()], H('a')), { by: 'recorded', run: run(), current: true });
  assert.deepEqual(obtain(owned, false, [run()], H('d')), { by: 'recorded', run: run(), current: false });
  assert.deepEqual(runsProblems({ machine: 'm', runs: [run()] }, [owned]), []);
  assert.match(runsProblems({ machine: 'm', runs: [run()] }, [plain]).join(), /reads no person's own copy/);
  assert.match(runsProblems({ machine: 'm', runs: [run({ own: [H('e')] })] }, [owned]).join(), /names other files/);
  assert.match(runsProblems({ machine: 'm', runs: [run({ check: 'q' })] }, [owned]).join(), /unknown check "q"/);
  assert.match(runsProblems({ machine: 'n', runs: [run()] }, [owned]).join(), /belongs to machine "m"/);
});

test('every machine\'s runs.json records only runs of its own checks that read a person\'s copy, and names that machine', () => {
  for (const dir of readdirSync(join(root, 'machines')).sort()) {
    const runs = readRuns(join(root, 'machines'), dir);
    assert.equal(runs.machine, dir);
    assert.deepEqual(runsProblems(runs, CHECKS), []);
  }
});

// A check of the logic level of 8-Bit Table Tennis that reads the ROM as a person's own copy: one play of generated
// input, with a state hash every 60 frames.
const ROM_URL = 'https://github.com/mike42/8bit-table-tennis/releases/download/v1.0/table_tennis_v1.0.nes';

function tableTennisCheck(file: OwnFile): Check {
  return {
    id: 'tabletennis-own-copy', machine: 'tabletennis', own: [file],
    run: async (env: CheckEnv) => {
      const bytes = await env.own(file);
      if (!bytes) throw new Error('the copy is not held');
      const s = new Session(machineDesign('table_tennis', 'tabletennis'));
      s.load('cartridge', bytes);
      const checkpoints = [];
      for (let frame = 1; frame <= 240; frame++) {
        s.setInput('pad1', frame % 40 < 20 ? 0x08n : 0x04n);
        s.run(1);
        if (frame % 60 === 0) checkpoints.push({ at: frame, hash: s.hash() });
      }
      return { check: 'tabletennis-own-copy', unit: 'play', items: [{ id: 'play 1', passed: 1, total: 1, failures: [], checkpoints }] };
    },
  };
}

test('a check that reads a person\'s copy is rerun where the copy is held, recorded without its content, and judged by its record elsewhere', async () => {
  const rom = await nodeEnv.fetch(ROM_URL);
  const file: OwnFile = { name: 'table_tennis_v1.0.nes', bytes: rom.length, sha256: sha256(rom) };
  const work = mkdtempSync(join(tmpdir(), 'ugm-own-'));
  try {
    const copy = join(work, 'copy', 'games');
    const machines = join(work, 'machines');
    mkdirSync(copy, { recursive: true });
    mkdirSync(join(machines, 'tabletennis'), { recursive: true });
    writeFileSync(join(copy, 'TT.NES'), rom);
    writeFileSync(join(copy, 'OTHER.BIN'), rom.slice(1)); // a file of another length is never read
    const check = tableTennisCheck(file);
    const holding: CheckEnv = { ...nodeEnv, own: ownCopies([join(work, 'copy')]) };
    const without: CheckEnv = { ...nodeEnv, own: ownCopies([]) };
    const basis = runBasis(machineSources('tabletennis'));

    // Without a copy and without a record, there is no result.
    assert.equal((await outcome(check, without, machines, basis, false)).obtained.by, 'missing');

    // Where the copy is held, the check is rerun; a rerun that is not recorded is a problem until it is recorded.
    const first = await outcome(check, holding, machines, basis, false);
    assert.equal(first.obtained.by, 'rerun');
    assert.match(first.problem ?? '', /not recorded/);
    assert.equal((await outcome(check, holding, machines, basis, true)).problem, null);
    const text = readFileSync(join(machines, 'tabletennis', 'runs.json'), 'utf8');
    const recorded = parseRuns(JSON.parse(text));
    assert.deepEqual(recorded.runs, [recordRun(check, basis, first.result)]);
    assert.equal(recorded.runs[0].items[0].checkpoints.length, 4);

    // The record holds none of the copy's content: no 16 bytes of the ROM appear in it, in hexadecimal or as numbers.
    const hex = Buffer.from(rom).toString('hex');
    for (let k = 0; k + 32 <= hex.length; k += 4096) assert.ok(!text.includes(hex.slice(k, k + 32)));
    assert.ok(!text.includes(Array.from(rom.slice(16, 32)).join(',')));

    // Rerun again on the copy, it equals its record exactly.
    assert.equal((await outcome(check, holding, machines, basis, false)).problem, null);

    // Without the copy, its record judges its claims: current while the description is the one it ran.
    const elsewhere = await outcome(check, without, machines, basis, false);
    assert.deepEqual(elsewhere.obtained, { by: 'recorded', run: recorded.runs[0], current: true });
    assert.deepEqual(elsewhere.result.items.map((i) => [i.id, i.passed, i.total]), [['play 1', 1, 1]]);
    const changed = await outcome(check, without, machines, runBasis([...machineSources('tabletennis'), { file: 'x.ugm', text: '' }]), false);
    assert.equal(changed.obtained.by === 'recorded' && changed.obtained.current, false);

    // A rerun on the copy that differs from the record is a problem: here, a check that plays longer.
    const longer: Check = { ...check, run: async (env) => { const r = await check.run(env); r.items[0].checkpoints!.push({ at: 300, hash: '0'.repeat(64) }); return r; } };
    assert.match((await outcome(longer, holding, machines, basis, false)).problem ?? '', /differs from its recorded run/);

    // A check may read only the files its own names.
    const greedy: Check = { ...check, own: [{ ...file, sha256: '1'.repeat(64) }], run: async (env) => { await env.own(file); return check.run(env); } };
    await assert.rejects(outcome(greedy, { ...holding, own: async (f) => (f.sha256 === '1'.repeat(64) ? new Uint8Array(1) : holding.own(f)) }, machines, basis, false), /that its own does not name/);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});
