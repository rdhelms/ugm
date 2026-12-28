// Temporary: what Windows on GitHub's computer has of three-dimensional graphics.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OPENGL, QUESTIONS } from '../checks/windows-gl-cases.ts';
import { halves, joined, libraries, OUT, Program, words, type Sheet } from '../checks/windows-program.ts';

const known = libraries(readFileSync(new URL('../machines/windows-pc/api.ugm', import.meta.url), 'utf8'));
for (const s of [...OPENGL, ...QUESTIONS]) s.make(new Proxy({ methods: () => 0, space: () => 0, tell: () => 0 } as unknown as Program, { get: (t, k) => (k in t ? t[k as keyof Program] : (name: string) => { if (typeof name === 'string' && /^(gl[A-Zu]|wgl)/.test(name)) known.set(name, name.startsWith('glu') ? 'GLU32' : 'OPENGL32'); return { at: 0 }; }) }));
known.set('Direct3DCreate8', 'D3D8');
known.set('Direct3DCreate9', 'D3D9');
const f = (v: number): number => new Uint32Array(Float32Array.of(v).buffer)[0];
const probe: Sheet = {
  name: 'Direct3D',
  make(p) {
    const w = p.call('CreateWindowExA', 0, 'STATIC', 'UGM', 0x90000000, 0, 0, 64, 64, 0, 0, 0, 0);
    p.end('begin');
    for (const [name, version, caps, create, back, lock] of [['Direct3DCreate8', 220, 13, 15, 16, 9], ['Direct3DCreate9', 32, 14, 16, 18, 13]] as const) {
      const d3d = p.value(name, version); p.end(`${name}`);
      const m = p.methods(d3d, 17);
      p.value(m + 4 * 4, d3d); p.end(`${name}: adapters`);
      p.value(m + 5 * 4, d3d, 0, 0, p.tell(1100)); p.end(`${name}: identifier`);
      p.value(m + 8 * 4, d3d, 0, p.tell(16)); p.end(`${name}: mode`);
      for (const type of [1, 2, 3]) { p.value(m + caps * 4, d3d, 0, type, p.tell(304)); p.end(`${name}: caps ${type}`); }
      for (const type of [1, 2]) {
        const v9 = version === 32;
        const pp = v9 ? words(64, 64, 22, 1, 0, 0, 1, 0, 1, 1, 80, 1, 0, 0x80000000, 0, 0) : words(64, 64, 22, 1, 0, 1, 0, 1, 1, 80, 1, 0, 0, 0, 0, 0);
        const dev = p.tell(4);
        p.value(m + create * 4, d3d, 0, type, w, 0x20, pp, dev); p.end(`${name}: device ${type}`);
        if (type === 2) continue;
        const it = { at: dev };
        const n = p.methods(it, 119);
        const [clear, begin, end, fvf, up, rs] = v9 ? [43, 41, 42, 89, 83, 57] : [36, 34, 35, 76, 72, 50];
        p.value(n + clear * 4, it, 0, 0, 3, 0xFF203040, f(1), 0);
        p.value(n + begin * 4, it);
        p.value(n + rs * 4, it, 137, 0);
        p.value(n + fvf * 4, it, 0x44);
        p.value(n + up * 4, it, 4, 1, words(f(3.5), f(4.5), f(0.5), f(1), 0xFFFF0000, f(60), f(10), f(0.5), f(1), 0xFF00FF00, f(20), f(50), f(0.5), f(1), 0xFF0000FF), 20);
        p.value(n + end * 4, it);
        p.end(`${name}: drawn`);
        const s = p.tell(4);
        p.value(n + back * 4, it, 0, 0, ...(v9 ? [0] : []), s);
        const sm = p.methods({ at: s }, 17);
        const lr = p.tell(8);
        p.value(sm + lock * 4, { at: s }, lr, 0, 0);
        p.copy({ at: lr + 4 }, 64 * 64 * 4);
        p.end(`${name}: picture`);
      }
    }
  },
};
const old: Sheet = {
  name: 'Direct3D 7',
  make(p) {
    const w = p.call('CreateWindowExA', 0, 'STATIC', 'UGM', 0x90000000, 0, 0, 64, 64, 0, 0, 0, 0);
    const guid = (a: number, b: number, c: number, ...r: number[]): Uint8Array => joined(words(a), halves(b, c), Uint8Array.from(r));
    const dd = p.tell(4);
    p.value('DirectDrawCreateEx', 0, dd, guid(0x15E65EC0, 0x3B9C, 0x11D2, 0xB9, 0x2F, 0, 0x60, 0x97, 0x97, 0xEA, 0x5B), 0); p.end('DirectDraw 7');
    const m = p.methods({ at: dd }, 30);
    p.value(m + 20 * 4, { at: dd }, w, 8);
    const d3 = p.tell(4);
    p.value(m, { at: dd }, guid(0xF5049E77, 0x4861, 0x11D2, 0xA4, 0x07, 0, 0xA0, 0xC9, 0x06, 0x29, 0xA8), d3); p.end('Direct3D 7');
    const s = p.tell(4);
    const desc = new Uint8Array(124);
    desc.set(words(124, 0x1007, 64, 64));
    desc.set(words(32, 0x40, 0, 32, 0xFF0000, 0xFF00, 0xFF, 0), 72);
    desc.set(words(0x2840), 104);
    p.value(m + 6 * 4, { at: dd }, desc, s, 0); p.end('surface');
    const k = p.methods({ at: d3 }, 8);
    const RGB = guid(0xA4665C60, 0x2673, 0x11CF, 0xA3, 0x1A, 0, 0xAA, 0, 0xB9, 0x33, 0x56);
    const dev = p.tell(4);
    p.value(k + 4 * 4, { at: d3 }, RGB, { at: s }, dev); p.end('RGB device');
    const n = p.methods({ at: dev }, 49);
    p.value(n + 3 * 4, { at: dev }, p.tell(236)); p.end('caps');
    p.value(n + 10 * 4, { at: dev }, 0, 0, 1, 0xFF203040, f(1), 0); p.end('clear');
    p.value(n + 5 * 4, { at: dev });
    p.value(n + 25 * 4, { at: dev }, 4, 0x44, words(f(3.5), f(4.5), f(0.5), f(1), 0xFFFF0000, f(60), f(10), f(0.5), f(1), 0xFF00FF00, f(20), f(50), f(0.5), f(1), 0xFF0000FF), 3, 0);
    p.value(n + 6 * 4, { at: dev }); p.end('drawn');
    const sm = p.methods({ at: s }, 49);
    const lock = p.tell(124);
    p.put(lock, words(124));
    p.value(sm + 25 * 4, { at: s }, 0, lock, 1, 0);
    p.copy({ at: lock + 36 }, 64 * 64 * 4); p.end('picture');
  },
};
const folder = process.argv[2];
mkdirSync(folder, { recursive: true });
for (const sheet of [probe, old, ...OPENGL, ...QUESTIONS]) {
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
