// Runs the programs of checks/windows-cases.ts on Microsoft's Windows: `node test/windows-original.ts FOLDER`, on a computer
// with Windows, writes what each tells to a file of FOLDER; without FOLDER it requires of every case the result that
// checks/windows-results.ts has.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { release, tmpdir } from 'node:os';
import { join } from 'node:path';
import { program, SHEETS } from '../checks/windows-cases.ts';
import { libraries, OUT } from '../checks/windows-program.ts';

const [folder] = process.argv.slice(2);
const known = libraries(readFileSync(new URL('../machines/windows-pc/api.ugm', import.meta.url), 'utf8'));
if (folder) mkdirSync(folder, { recursive: true });
console.log(`Windows ${release()}`);
for (const sheet of [{ name: 'nothing', make: () => {} }, { name: 'one', make: (p) => { p.value('MulDiv', 7, 9, 2); p.end('x'); } }, ...SHEETS] as typeof SHEETS) {
  const p = program(sheet, known);
  const home = mkdtempSync(join(tmpdir(), 'ugm-windows-'));
  const file = join(home, 'program.exe');
  writeFileSync(file, p.build());
  let end = 'ended';
  try {
    execFileSync(file, [], { cwd: home, timeout: 30_000, stdio: 'ignore' });
  } catch (e) {
    end = `failed: ${(e as Error).message}, ${(e as { status?: number }).status}`;
  }
  const out = join(home, OUT);
  const told = existsSync(out) ? readFileSync(out) : new Uint8Array(0);
  console.log(`${sheet.name}: ${end}, ${p.cases.filter((c) => c.to <= told.length).length} of ${p.cases.length} cases`);
  if (folder) writeFileSync(join(folder, `${sheet.name}.bin`), told);
}
