import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { program, SHEETS } from './windows-cases.ts';
import { libraries, OUT } from './windows-program.ts';

const known = libraries(readFileSync(new URL('api.txt', import.meta.url), 'utf8'));
mkdirSync('told', { recursive: true });
for (const sheet of SHEETS) {
  const home = mkdtempSync(join(tmpdir(), 'ugm-windows-'));
  const file = join(home, 'program.exe');
  writeFileSync(file, program(sheet, known).build());
  try {
    execFileSync(file, [], { cwd: home, timeout: 30_000, stdio: 'ignore' });
  } catch (e) {
    console.log(`${sheet.name}: ${String((e as { status?: number }).status)}`);
  }
  if (existsSync(join(home, OUT))) writeFileSync(join('told', `${sheet.name.replaceAll(':', '')}.bin`), readFileSync(join(home, OUT)));
}
