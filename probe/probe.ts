import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { libraries, OUT, Program, words } from '../checks/windows-program.ts';
const known = libraries(readFileSync(new URL('../machines/windows-pc/api.ugm', import.meta.url), 'utf8'));
known.set('Direct3DCreate8', 'd3d8');
known.set('Direct3DCreate9', 'd3d9');
const f = (v: number): number => new Uint32Array(Float32Array.of(v).buffer)[0];
for (const nine of [0, 1]) for (const type of [1, 2, 3]) for (const vp of [0x20, 0x40]) {
  const p = new Program(known);
  const o = nine ? 1 : 0;
  const d3d = p.value(nine ? 'Direct3DCreate9' : 'Direct3DCreate8', nine ? 32 : 220);
  p.end('create');
  const D = p.methods(d3d, 17);
  p.value(D + 4 * 4, d3d); p.end('adapters');
  const id = p.space(1200);
  p.value(D + 4 * 5, d3d, 0, 0, id); p.copy(id + (0), 1100); p.end('identifier');
  const mode = p.space(16);
  p.value(D + 4 * 8, d3d, 0, mode); p.copy(mode, 16); p.end('mode');
  const caps = p.space(400);
  p.value(D + 4 * (nine ? 14 : 13), d3d, 0, type, caps); p.copy(caps, nine ? 304 : 212); p.end('caps');
  const w = p.call('CreateWindowExA', 0, 'STATIC', 'x', 0x10CF0000, 10, 10, 300, 300, 0, 0, 0, 0);
  const pp = p.space(64);
  p.put(pp, nine ? words(64, 64, 22, 1, 0, 0, 3, 0, 1, 1, 80, 0, 0, 0) : words(64, 64, 22, 1, 0, 3, 0, 1, 1, 80, 0, 0, 0));
  const dev = p.space(4);
  p.value(D + 4 * (nine ? 16 : 15), d3d, 0, type, w, vp, pp, dev); p.copy(dev, 4); p.end('device');

  if (!nine) {
    const V = p.methods({ at: dev }, 97);
    p.value(V + 4 * 36, { at: dev }, 0, 0, 3, 0xFF102030, f(1), 0); p.end('clear');
    p.value(V + 4 * 34, { at: dev }); p.end('begin');
    p.value(V + 4 * 76, { at: dev }, 0x44); p.end('fvf');
    p.value(V + 4 * 50, { at: dev }, 137, 0); p.end('state');
    const tri = new Uint8Array(new Uint32Array([f(5), f(5), f(.5), f(1), 0xFFFF0000, f(50), f(5), f(.5), f(1), 0xFF00FF00, f(5), f(50), f(.5), f(1), 0xFF0000FF]).buffer);
    p.value(V + 4 * 72, { at: dev }, 4, 1, tri, 20); p.end('draw');
    p.value(V + 4 * 35, { at: dev }); p.end('endscene');
    const back = p.space(4), img = p.space(4);
    p.value(V + 4 * 16, { at: dev }, 0, 0, back); p.end('back');
    p.value(V + 4 * 27, { at: dev }, 64, 64, 22, img); p.end('image');
    p.value(V + 4 * 28, { at: dev }, { at: back }, 0, 0, { at: img }, 0); p.end('copy');
    const S = p.methods({ at: img }, 11);
    const lr = p.space(8);
    p.value(S + 4 * 9, { at: img }, lr, 0, 0x10); p.copy(lr, 4); p.copy({ at: lr + 4 }, 64 * 64 * 4); p.end('picture');
    p.value(V + 4 * 15, { at: dev }, 0, 0, 0, 0); p.end('present');
  }
  const home = mkdtempSync(join(tmpdir(), 'probe-'));
  writeFileSync(join(home, 'p.exe'), p.build());
  let end = 'ended';
  try { execFileSync(join(home, 'p.exe'), [], { cwd: home, timeout: 30000, stdio: 'ignore' }); } catch (e) { end = String((e as { status: number }).status); }
  const told = existsSync(join(home, OUT)) ? readFileSync(join(home, OUT)) : Buffer.alloc(0);
  console.log(`===== ${nine ? 9 : 8} type ${type} vp ${vp}: ${end}, ${told.length}`);
  for (const c of p.cases) {
    if (c.to > told.length) { console.log(c.name, 'not reached'); break; }
    const b = told.subarray(c.from, c.to);
    if (c.name === 'identifier') console.log(c.name, b.toString('latin1').replace(/\0+/g, '|').slice(0, 200));
    else if (c.name === 'picture') { const u = new Uint32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); console.log(c.name, u[0].toString(16), u[1]); for (let y = 0; y < 64; y += 9) console.log(Array.from({ length: 8 }, (_, x) => u[2 + y * 64 + x * 8].toString(16)).join(' ')); }
    else console.log(c.name, [...new Uint32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length))].map((v) => v.toString(16)).join(' '));
  }
}
