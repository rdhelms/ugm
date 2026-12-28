import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DIRECT3D } from './windows-d3d-cases.ts';
import { libraries, OUT, Program } from './windows-program.ts';

const known = libraries(readFileSync(new URL('./api.ugm', import.meta.url), 'utf8'));
mkdirSync('told', { recursive: true });
for (const sheet of DIRECT3D) {
  const p = new Program(known);
  sheet.make(p);
  const home = mkdtempSync(join(tmpdir(), 'ugm-windows-'));
  writeFileSync(join(home, 'program.exe'), p.build());
  let end = 'ended';
  const t0 = performance.now();
  try { execFileSync(join(home, 'program.exe'), [], { cwd: home, timeout: 60_000, stdio: 'ignore' }); } catch (e) { end = String((e as { status?: number }).status); }
  const told = existsSync(join(home, OUT)) ? readFileSync(join(home, OUT)) : Buffer.alloc(0);
  console.log(sheet.name, end, p.cases.filter((c) => c.to <= told.length).length, 'of', p.cases.length, `${(performance.now() - t0).toFixed(0)} ms`);
  writeFileSync(join('told', `${sheet.name.replaceAll(':', '')}.bin`), told);
}
