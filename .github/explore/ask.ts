import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { libraries, OUT, Program } from './checks/windows-program.ts';
const folder = process.argv[2]; mkdirSync(folder, { recursive: true });
const known = libraries(readFileSync(new URL('./machines/windows-pc/api.ugm', import.meta.url), 'utf8'));
import { MODELS } from './checks/windows-model-cases.ts';
for (const sheet of [MODELS]) {
  const p = new Program(known); sheet.make(p);
  const home = mkdtempSync(join(tmpdir(), 'ugm-')); const file = join(home, 'program.exe'); writeFileSync(file, p.build());
  let end = 'ended'; try { execFileSync(file, [], { cwd: home, timeout: 60_000, stdio: 'ignore' }); } catch (e) { end = `failed ${(e as any).status ?? (e as any).code}`; }
  const told = existsSync(join(home, OUT)) ? readFileSync(join(home, OUT)) : Buffer.alloc(0);
  console.log(sheet.name, end, told.length, 'of', p.cases.at(-1)!.to);
  writeFileSync(join(folder, `${sheet.name.replaceAll(`"`, "q").replaceAll(':', '')}.bin`), told);
}
