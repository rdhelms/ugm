// OpenGL and Direct3D on the PC with Windows (machines/windows-pc) against Microsoft's Windows, whose own renderers draw the pictures
// of the programs of windows-gl-cases.ts, windows-d3d-cases.ts and windows-d3d7-cases.ts. The files of results with the same names have
// everything that they told on Microsoft's Windows Server 2022, where test/windows-original.ts runs them and requires the same bytes. Renderers
// may differ in the last bits of a colour and in single dots along an edge, so a case passes here when
// - of the dots of its picture that Microsoft's renderer drew (that are not of the picture's commonest colour), or that UGM drew
//   and Microsoft's did not, no more than 1 in 100 differ by more than 2 of 255 in their red, green or blue;
// - of the other numbers of one byte, no more than 1 in 100 differ by more than 2;
// - real numbers differ by no more than a 100,000th of the largest of those that are told together;
// - everything else is the same.
// The unit of the result is one case.

import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { inflate } from './formats.ts';
import { program } from './windows-cases.ts';
import { DIRECT3D7 } from './windows-d3d7-cases.ts';
import { TOLD as DIRECT3D7_TOLD } from './windows-d3d7-results.ts';
import { DIRECT3D } from './windows-d3d-cases.ts';
import { TOLD as DIRECT3D_TOLD } from './windows-d3d-results.ts';
import { OPENGL } from './windows-gl-cases.ts';
import { TOLD as OPENGL_TOLD } from './windows-gl-results.ts';
import type { Case, Near, Program, Sheet } from './windows-program.ts';
import { windows } from './windows-recorded.ts';

const PART = 2;
const MOST = 1 / 100;
const DIGITS = 1e-5;
const LINE = 120;

const spans = (p: Program, as: Near['as']): Near[] => p.cases.flatMap((c) => c.near.filter((n) => n.as === as).map((n) => ({ ...n, at: c.from + n.at })));

// What a program told as it is kept: of each dot 0 for the byte that means nothing, and for the others how much more they are than
// those of the dot before it, which takes less room once it is deflated.
export function lessened(p: Program, told: Uint8Array): Uint8Array {
  const out = told.slice();
  for (const { at, n } of spans(p, 'dots')) for (let i = at; i < at + n; i++) out[i] = (i - at) % 4 === 3 ? 0 : told[i] - (i - at < 4 ? 0 : told[i - 4]);
  return out;
}
function restored(p: Program, kept: Uint8Array): Uint8Array {
  const out = kept.slice();
  for (const { at, n } of spans(p, 'dots')) for (let i = at + 4; i < at + n; i++) out[i] += out[i - 4];
  return out;
}
// The kept bytes, deflated, as lines of base64.
export const lines = (deflated: Uint8Array): string[] => {
  const text = btoa(Array.from(deflated, (b) => String.fromCharCode(b)).join(''));
  return Array.from({ length: Math.ceil(text.length / LINE) }, (_, i) => text.slice(i * LINE, (i + 1) * LINE));
};
export const toldOnWindows = async (p: Program, kept: string[]): Promise<Uint8Array> =>
  restored(p, await inflate(Uint8Array.from(atob(kept.join('')), (c) => c.charCodeAt(0)), 'deflate-raw'));

// How a case's bytes differ by more than they may; null when they do not.
export function difference(c: Case, got: Uint8Array, told: Uint8Array): string | null {
  const free = new Uint8Array(c.to - c.from);
  for (const { at, n, as } of c.near) {
    free.fill(1, at, at + n);
    const [a, b] = [got, told].map((all) => new DataView(all.buffer, all.byteOffset + c.from + at, n));
    if (as === 'dots') {
      const dot = (v: DataView, i: number): number => v.getUint32(i, true) & 0xFFFFFF;
      const far = (x: number, y: number): boolean => [0, 8, 16].some((s) => Math.abs((x >> s & 255) - (y >> s & 255)) > PART);
      const count = new Map<number, number>();
      for (let i = 0; i < n; i += 4) count.set(dot(b, i), (count.get(dot(b, i)) ?? 0) + 1);
      const ground = [...count].reduce((x, y) => (y[1] > x[1] ? y : x))[0];
      let [drawn, other] = [0, 0];
      for (let i = 0; i < n; i += 4) {
        const [x, y] = [dot(a, i), dot(b, i)];
        if (x !== ground || y !== ground) drawn++;
        if (far(x, y)) other++;
      }
      if (other > drawn * MOST) return `${other} of ${drawn} dots differ`;
    } else if (as === 'bytes') {
      let other = 0;
      for (let i = 0; i < n; i++) if (Math.abs(a.getUint8(i) - b.getUint8(i)) > PART) other++;
      if (other > n * MOST) return `${other} of ${n} bytes differ`;
    } else {
      const size = as === 'reals' ? 4 : 8;
      const real = (v: DataView, i: number): number => (size === 4 ? v.getFloat32(i, true) : v.getFloat64(i, true));
      const at = Array.from({ length: n / size }, (_, i) => i * size);
      const most = Math.max(...at.map((i) => Math.abs(real(b, i))));
      for (const i of at) if (!(Math.abs(real(a, i) - real(b, i)) <= most * DIGITS)) return `${real(a, i)} and not ${real(b, i)}`;
    }
  }
  for (let i = 0; i < free.length; i++) if (!free[i] && got[c.from + i] !== told[c.from + i]) return 'a number that has to be the same is another';
  return null;
}

const pictures = (id: string, sheets: Sheet[], kept: Record<string, string[]>): Check => ({
  id,
  machine: 'windows-pc',
  async run(env: CheckEnv): Promise<CheckResult> {
    const { run, known } = await windows(env);
    const items: ItemResult[] = [];
    for (const sheet of sheets) {
      const p = program(sheet, known);
      const got = run(p);
      const told = await toldOnWindows(p, kept[sheet.name]);
      for (const c of p.cases) {
        const failure = c.to > Math.min(got.length, told.length) ? 'the program did not get there' : difference(c, got, told);
        items.push({ id: `${sheet.name}: ${c.name}`, passed: failure === null ? 1 : 0, total: 1, failures: failure === null ? [] : [failure] });
      }
    }
    return { check: id, unit: 'case', items };
  },
});

export const windowsOpengl = pictures('windows-opengl', OPENGL, OPENGL_TOLD);
export const windowsDirect3d = pictures('windows-direct3d', [...DIRECT3D, ...DIRECT3D7], { ...DIRECT3D_TOLD, ...DIRECT3D7_TOLD });
