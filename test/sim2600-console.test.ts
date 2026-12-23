// Checks that the evidence check checks/atari2600-sim2600-reads.ts rests on and does not itself make: Sim2600
// (github.com/gregjames/Sim2600 at SIM2600_REVISION; its code is MIT, its repository's LICENSE.md CC0-1.0), with
// tia-fpga's patches sim2600-py3 and sim2600-phi2 (MIT, at tia-fpga's REVISION in checks/tia-sim2600.ts) applied,
// gives for each of the check's cartridges, run by test/sim2600-console.py from power-on, exactly the digests that the
// check records. Sim2600's files and the patches are fetched at test time, each pinned by SHA-256, and never stored in
// this repository; the patched copy is made in .cache, and Python runs in isolated mode (-I) from a directory of its
// own. Sim2600 simulates some ten thousand transistors a half clock, a few milliseconds each, so each cartridge is a
// test of its own.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { CARTRIDGES, SIM2600_SEEN, cartridge, recordDigest } from '../checks/atari2600-sim2600-reads.ts';
import { REVISION, parseTrace } from '../checks/tia-sim2600.ts';
import { nodeEnv } from './corpus.ts';
import { fetched, SIM2600_NETLISTS } from './fetched.ts';
import { root } from './load.ts';

export const SIM2600_REVISION = 'af3bc453e253172503967ffb826377517b95a62a';

// The files of Sim2600 that its console imports, by SHA-256. The netlists it opens are SIM2600_NETLISTS (test/fetched.ts).
const SIM2600_FILES: [string, string][] = [
  ['sim2600Console.py', '3e38459feb140a36f9841536ee6b02751262a4eb09a2083b3260eefe2cb4f3e4'],
  ['sim6502.py', '213f27b8cdb0725e3ed0f3066fa19dd54ca7e88473f2edbeb15dd8b5804449e7'],
  ['simTIA.py', '521fd8624a7b294a3b4748904ff6abe7069757594d0653777d2631581788002c'],
  ['emuPIA.py', '008b426787aef091dfafc01857bbc935921fe24a47309c2da04c26215a8df5ce'],
  ['params.py', 'e9cfb818c50e5a032d5a4db2b87f377b82de754d995583bec1cb564beb655d70'],
  ['circuitSimulatorBase.py', 'd6fb1a7a2cbe9f4c58920078e8d371b3a6894ad79989b354940f765037fa785d'],
  ['circuitSimulatorUsingLists.py', '80ca649f8ddc13fe2c6b63595746c51bf38b946fe8c8d02ce69af9f13be53a70'],
  ['nmosFet.py', '62e9973cb9717c8b879bdaafcd720f7dce2cebefe12c3c304c8ca7290ca656c5'],
  ['wire.py', '885bc4c788bccfa487ffd701005fb1b5153b7a2c5cc08aaf3e7974cd9bef43e6'],
];

// tia-fpga's patches, in the order they apply.
const PATCHES: [string, string][] = [
  ['sim/patches/sim2600-py3.patch', 'a353048ee38a8293f48bb3b96f4520a392a8d8c6664750d70ca189fe1b9b06f5'],
  ['sim/patches/sim2600-phi2.patch', '17fe7ea6f4463ab5b22daa1638046b8daafd40936afb1806dee857c36823a724'],
];

// The patched copy of Sim2600, made once in .cache; null when the host has no python3 or no patch.
let made: Promise<string | null> | null = null;
function sim2600(): Promise<string | null> {
  made ??= (async () => {
    if (spawnSync('python3', ['--version']).status !== 0 || spawnSync('patch', ['--version']).status !== 0) return null;
    const dir = join(root, '.cache', 'sim2600', `${SIM2600_REVISION}-${REVISION}`);
    if (existsSync(join(dir, 'made'))) return dir;
    const part = `${dir}.${process.pid}.partial`;
    rmSync(part, { recursive: true, force: true });
    mkdirSync(join(part, 'chips'), { recursive: true });
    for (const [path, hash] of SIM2600_FILES) {
      const bytes = await nodeEnv.fetch(`https://raw.githubusercontent.com/gregjames/Sim2600/${SIM2600_REVISION}/${path}`);
      assert.equal(sha256(bytes), hash, `Sim2600's ${path} at the revision this check was written for`);
      writeFileSync(join(part, path), bytes);
    }
    for (const f of SIM2600_NETLISTS) assert.ok(f.url.includes(`/gregjames/Sim2600/${SIM2600_REVISION}/chips/`), f.url);
    for (const f of SIM2600_NETLISTS) writeFileSync(join(part, 'chips', f.url.slice(f.url.lastIndexOf('/') + 1)), await fetched(f));
    for (const [path, hash] of PATCHES) {
      const bytes = await nodeEnv.fetch(`https://raw.githubusercontent.com/lrrosa/tia-fpga/${REVISION}/${path}`);
      assert.equal(sha256(bytes), hash, `tia-fpga's ${path} at the revision this check was written for`);
      execFileSync('patch', ['-p1', '--quiet', '--forward'], { cwd: part, input: bytes });
    }
    writeFileSync(join(part, 'made'), '');
    // Another process of this file's tests may have made it meanwhile.
    if (existsSync(join(dir, 'made'))) rmSync(part, { recursive: true, force: true });
    else {
      rmSync(dir, { recursive: true, force: true });
      renameSync(part, dir);
    }
    return dir;
  })();
  return made;
}

for (const name of Object.keys(CARTRIDGES)) {
  test(`Sim2600's console gives, for the cartridge ${name} of checks/atari2600-sim2600-reads.ts, the digests that the check records`, async (t) => {
    const dir = await sim2600();
    if (!dir) return t.skip('this host has no python3 or no patch');
    const c = CARTRIDGES[name];
    const work = join(root, '.cache', 'sim2600-runs', `${name}.${process.pid}`);
    rmSync(work, { recursive: true, force: true });
    mkdirSync(work, { recursive: true });
    try {
      writeFileSync(join(work, `${name}.bin`), cartridge(name));
      const changes = c.inputs.flatMap(([pad, from, to]) => [`${from}:${pad}:0`, `${to}:${pad}:1`]);
      execFileSync('python3', ['-I', join(root, 'test', 'sim2600-console.py'), dir, join(work, `${name}.bin`), String(c.records), join(work, `${name}.trace`), ...changes], { cwd: work, stdio: 'inherit' });
      const records = parseTrace(readFileSync(join(work, `${name}.trace`), 'utf8'));
      assert.equal(records.length, c.records);
      assert.deepEqual(recordDigest(records), SIM2600_SEEN[name]);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });
}
