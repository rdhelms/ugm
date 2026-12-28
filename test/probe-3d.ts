// Temporary: what Windows on GitHub's computer has of three-dimensional graphics.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OPENGL } from '../checks/windows-gl-cases.ts';
import { processor } from './probe-processor.ts';
import { libraries, OUT, Program } from '../checks/windows-program.ts';

const known = libraries(readFileSync(new URL('../machines/windows-pc/api.ugm', import.meta.url), 'utf8'));
for (const s of OPENGL) s.make(new Proxy({ methods: () => 0, space: () => 0, tell: () => 0 } as unknown as Program, { get: (t, k) => (k in t ? t[k as keyof Program] : (name: string) => { if (typeof name === 'string' && /^(gl[A-Zu]|wgl)/.test(name)) known.set(name, name.startsWith('glu') ? 'GLU32' : 'OPENGL32'); return { at: 0 }; }) }));
const folder = process.argv[2];
mkdirSync(folder, { recursive: true });
for (const sheet of [processor, ...OPENGL]) {
  const p = new Program(known);
  sheet.make(p);
  const home = mkdtempSync(join(tmpdir(), 'ugm-windows-'));
  const file = join(home, 'program.exe');
  writeFileSync(file, p.build());
  let end = 'ended';
  if (process.platform === 'win32') try { execFileSync(file, [], { cwd: home, timeout: 60_000, stdio: 'ignore' }); } catch (e) { end = `did not end (${(e as { status?: number }).status})`; }
  const told = existsSync(join(home, OUT)) ? new Uint8Array(readFileSync(join(home, OUT))) : new Uint8Array(0);
  console.log(`${sheet.name}: ${end}, ${told.length} bytes, ${p.cases.filter((c) => c.to <= told.length).length} of ${p.cases.length} cases`);
  writeFileSync(join(folder, `${sheet.name.replaceAll(':', '')}.bin`), told);
}
