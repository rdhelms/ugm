// Runs the programs of checks/windows-cases.ts on Microsoft's Windows, on a computer that has it: `node test/windows-original.ts`
// requires of every case the result that checks/windows-results.ts has, and `node test/windows-original.ts FOLDER` writes what
// each program tells to a file of FOLDER instead, and those results to FOLDER/windows-results.ts.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { release, tmpdir } from 'node:os';
import { join } from 'node:path';
import { program, SHEETS } from '../checks/windows-cases.ts';
import { libraries, OUT } from '../checks/windows-program.ts';
import { resultsOf } from '../checks/windows-recorded.ts';
import { RESULTS } from '../checks/windows-results.ts';

const [folder] = process.argv.slice(2);
const known = libraries(readFileSync(new URL('../machines/windows-pc/api.ugm', import.meta.url), 'utf8'));
if (folder) mkdirSync(folder, { recursive: true });
console.log(`Windows ${release()}`);
const results: typeof RESULTS = {};
for (const sheet of SHEETS) {
  const p = program(sheet, known);
  const home = mkdtempSync(join(tmpdir(), 'ugm-windows-'));
  const file = join(home, 'program.exe');
  writeFileSync(file, p.build());
  let end = 'ended';
  try {
    execFileSync(file, [], { cwd: home, timeout: 30_000, stdio: 'ignore' });
  } catch (e) {
    end = `did not end by itself (${(e as { status?: number; code?: string }).status ?? (e as { code?: string }).code})`;
  }
  const told = existsSync(join(home, OUT)) ? new Uint8Array(readFileSync(join(home, OUT))) : new Uint8Array(0);
  results[sheet.name] = resultsOf(p, told);
  const other = folder ? [] : p.cases.filter((_, i) => results[sheet.name][i] === null || results[sheet.name][i] !== RESULTS[sheet.name][i]);
  console.log(`${sheet.name}: ${end}, with ${results[sheet.name].filter((r) => r !== null).length} of ${p.cases.length} cases${other.map((c) => `\n  not the result that is recorded: ${c.name}`).join('')}`);
  if (folder) writeFileSync(join(folder, `${sheet.name}.bin`), told);
  else if (end !== 'ended' || other.length) process.exitCode = 1;
}
if (folder) {
  const rows = Object.entries(results).map(([name, of]) => `  '${name}': [\n${of.map((r) => `    ${r === null ? 'null' : `'${r}'`},\n`).join('')}  ],\n`).join('');
  writeFileSync(join(folder, 'windows-results.ts'), `// What each case of each program of windows-cases.ts told on Microsoft's Windows (windows-recorded.ts).\nexport const RESULTS: Record<string, (string | null)[]> = {\n${rows}};\n`);
}
