import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CARD, DDRAW7, DIRECT3D_7, DIRECT3D7, On7 } from './checks/windows-d3d7-cases.ts';
import { libraries, OUT, Program, words, type Sheet } from './checks/windows-program.ts';
const folder = process.argv[2]; mkdirSync(folder, { recursive: true });
const known = libraries(readFileSync(new URL('./machines/windows-pc/api.ugm', import.meta.url), 'utf8'));
import { MODELS, MODELS_ALONE } from './checks/windows-model-cases.ts';
import { MODELS_ALONE as VALUES } from './checks/windows-model-values.ts';
const extra: Sheet = { name: 'extra', make(p) {
  const dd = p.space(4), d3 = p.space(4), dev = p.space(4), z = p.space(4);
  p.value('DirectDrawCreateEx', 0, dd, DDRAW7, 0);
  p.value(p.methods({ at: dd }, 3), { at: dd }, DIRECT3D_7, d3);
  const on = new On7(p);
  p.end('begun');
  const [a, b] = [p.space(380), p.space(380)]; p.put(a, words(380)); p.put(b, words(380)); on.tells('DDraw', on.ddraw, 'GetCaps', a, b); p.copy(a, 380); p.copy(b, 380);
  p.end('ddraw caps');
  on.tell('GetCaps', p.tell(236)); p.end('device caps');
  for (const dw of [[4, 'D7', 'EnumDevices', 59, 0], [2, 'D7Device', 'EnumTextureFormats', 8, 1], [2, 'D7', 'EnumZBufferFormats', 8, 2]] as [number, string, string, number, number][]) {
    const [n, kind, name, w, how] = dw;
    const code = p.routine(0x56, 0x57, 0x8B, 0x74, 0x24, n === 4 ? 0x14 : 0x0C, 0x8B, 0x54, 0x24, n === 4 ? 0x18 : 0x10, 0x8B, 0x3A, 0xB9, w, 0, 0, 0, 0xF3, 0xA5, 0x89, 0x3A, 0x5F, 0x5E, 0xB8, 1, 0, 0, 0, 0xC2, 4 * n, 0);
    const [cursor, room] = [p.space(4), p.space(8000)]; p.put(cursor, words(room));
    if (how === 2) on.tells(kind, on.direct3d, name, CARD, { at: code }, cursor); else on.tells(kind, how ? on.device : on.direct3d, name, { at: code }, cursor);
    p.copy(room, 4000); p.end(name);
  }
  for (const [form, caps] of [[22, 0x2040], [22, 0x2840], [22, 0x6040], [75, 0x20000], [75, 0x20800], [80, 0x20000], [80, 0x20800], [21, 0x1000], [21, 0x1800], [22, 0x1000]]) { on.tells('DDraw', on.ddraw, 'CreateSurface', on.description(48, 48, form, caps), z, 0); p.end(`surface ${form} ${caps.toString(16)}`); }
  on.finish();
} };
for (const sheet of [extra, ...DIRECT3D7, ...(process.env.SOFT ? [] : [MODELS, ...VALUES.filter((s) => s.name.includes('number '))])]) {
  const p = new Program(known); sheet.make(p);
  const home = mkdtempSync(join(tmpdir(), 'ugm-')); const file = join(home, 'program.exe'); writeFileSync(file, p.build());
  let end = 'ended'; try { execFileSync(file, [], { cwd: home, timeout: 60_000, stdio: 'ignore' }); } catch (e) { end = `failed ${(e as any).status ?? (e as any).code}`; }
  const told = existsSync(join(home, OUT)) ? readFileSync(join(home, OUT)) : Buffer.alloc(0);
  console.log(sheet.name, end, told.length, 'of', p.cases.at(-1)!.to);
  writeFileSync(join(folder, `${sheet.name.replaceAll(`"`, "q").replaceAll(':', '')}.bin`), told);
  if (sheet === extra) for (const c of p.cases) console.log(' ', c.name, [...new Uint32Array(new Uint8Array(told.subarray(c.from, c.to & ~3)).buffer)].slice(0, 260).map((x) => x.toString(16)).join(' '));
}
