// Kept passes of single tests. A test file that states one test for each of many things, such as every machine, is run
// again when any of them changes (run.ts). Each of its tests that depends on one of them alone keeps its own pass, so
// that only those of the thing that changed run in full.

import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { forced, graphHash, hashText, KEPT, provedHere, readOrNull } from './code.ts';
import { root } from './load.ts';

const testCode = new Map<string, string | null>();

// The function of a test whose result is a function of its file's code (`file`, its import.meta.url, and every module
// it imports) and of `inputs`, which gives everything else the test reads, as data that JSON can hold: `run`, unless a
// pass of the test on the same code and inputs is kept.
export function keptTest(file: string, name: string, inputs: () => unknown, run: (t: TestContext) => void | Promise<void>, dir = KEPT): (t: TestContext) => Promise<void> {
  return async (t) => {
    if (!testCode.has(file)) testCode.set(file, graphHash(fileURLToPath(file), root, readOrNull, process.version));
    const code = testCode.get(file)!;
    const pass = code === null ? null : join(dir, `tests-one-${hashText(name).slice(0, 32)}`, `${hashText(JSON.stringify([name, code, inputs()]))}.json`);
    if (pass !== null && existsSync(pass) && !forced('all')) return t.diagnostic('its pass is kept, on this code and these inputs (UGM_RERUN=all runs it)');
    await run(t);
    if (pass === null) return;
    mkdirSync(dirname(pass), { recursive: true });
    const partial = `${pass}.${process.pid}.partial`;
    writeFileSync(partial, JSON.stringify({ name, proved: provedHere() }));
    renameSync(partial, pass);
  };
}
