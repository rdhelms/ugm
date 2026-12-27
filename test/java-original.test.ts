// The checks of Java that the evidence checks checks/java-programs.ts and checks/java-phone-pictures.ts rest on and do not themselves make:
// OpenJDK's virtual machine, which this host has, prints for UGM's programs, and MicroEmulator, which it runs, draws for UGM's phone
// program, exactly the results that the checks record. MicroEmulator is fetched when the test runs and never stored in this repository.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compiled, librarySource, programSource } from '../checks/java-library.ts';
import type { ClassFile } from '../checks/java-compiler.ts';
import * as pictures from '../checks/java-phone-pictures.ts';
import { program, PROGRAMS, resultOf, RESULTS } from '../checks/java-programs.ts';
import { sha256 } from '../src/sha256.ts';
import { nodeEnv } from './corpus.ts';

const MICROEMULATOR = 'https://repo1.maven.org/maven2/org/microemu/microemulator/2.0.4/microemulator-2.0.4.jar';
const MICROEMULATOR_SHA256 = 'dbd5f3eb8365d3e839d6a203149e0e3776fc1a0585e16ac1fc23f76c9fcae1c6';

// What Java prints when it runs a class with these class files, until it ends or prints a line `END`, or null when this host has no Java.
async function java(classes: ClassFile[], beside: Uint8Array | null, options: string[]): Promise<string | null> {
  const dir = mkdtempSync(join(tmpdir(), 'ugm-java-'));
  try {
    mkdirSync(join(dir, 'classes'));
    for (const c of classes) writeFileSync(join(dir, 'classes', `${c.name}.class`), c.bytes);
    if (beside) writeFileSync(join(dir, 'beside.jar'), beside);
    const env = { ...process.env };
    delete env.JAVA_TOOL_OPTIONS;
    delete env._JAVA_OPTIONS;
    const run = spawn('java', ['-Duser.timezone=GMT', '-Djava.awt.headless=true', '-cp', `${join(dir, 'beside.jar')}:${join(dir, 'classes')}`, ...options], { cwd: dir, env, stdio: ['ignore', 'pipe', 'ignore'] });
    return await new Promise((done, failed) => {
      let out = '';
      run.stdout.setEncoding('latin1').on('data', (some: string) => {
        out += some;
        if (out.includes('\nEND\n')) run.kill('SIGKILL');
      });
      run.on('error', (e: NodeJS.ErrnoException) => (e.code === 'ENOENT' ? done(null) : failed(e)));
      run.on('close', () => done(out));
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

partsOnlyTest('OpenJDK prints, for each program of checks/java-programs.ts, the text whose SHA-256 the check records', async (t) => {
  const source = await librarySource(nodeEnv);
  for (const name of PROGRAMS) {
    const printed = await java(await program(nodeEnv, source, name), null, [name]);
    if (printed === null) return t.skip('this host has no Java');
    assert.equal(resultOf(printed), RESULTS[name], name);
  }
});

partsOnlyTest('MicroEmulator draws the pictures whose hashes checks/java-phone-pictures.ts records', async (t) => {
  const emulator = await nodeEnv.fetch(MICROEMULATOR);
  assert.equal(sha256(emulator), MICROEMULATOR_SHA256);
  const classes = compiled(await librarySource(nodeEnv), await programSource(nodeEnv, 'checks/java-phone-programs', 'Pictures'));
  const printed = await java(classes, emulator, ['org.microemu.app.Headless', 'Pictures']);
  if (printed === null) return t.skip('this host has no Java');
  const lines = printed.split('\n');
  for (const kind of pictures.KINDS) assert.deepEqual(lines.filter((l) => l.startsWith(`${kind} `)), pictures.RESULTS[kind], kind);
});
