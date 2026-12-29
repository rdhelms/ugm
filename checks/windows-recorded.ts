// The PC with Windows (machines/windows-pc) against Microsoft's Windows: programs of UGM's own (windows-cases.ts) call Windows'
// functions and write down what they give, what they write to memory and what they draw. RESULTS (windows-results.ts) has, for
// each case of each program, the first 64 bits of the SHA-256 of what it told on Microsoft's Windows Server 2022, where
// test/windows-original.ts runs the programs (.github/workflows/ci.yml, the windows job) and requires that they tell this.
// The unit of the result is one case.

import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { elaborate } from '../src/index.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm, type WasmMachine } from '../src/wasm.ts';
import { program, SHEETS } from './windows-cases.ts';
import { libraries, OUT, type Program } from './windows-program.ts';
import { RESULTS } from './windows-results.ts';

export const SOURCES = [
  'webassembly/float', 'lua/elementary', 'deflate/inflate', 'x86/x86', 'adpcm/adpcm', 'mp3/mp3', 'midi-module/midi-module', ...['windows-pc', 'memory', 'calls', 'files', 'loader', 'base', 'storage', 'texts', 'windows', 'messages', 'user', 'objects', 'blitter', 'shapes', 'fonts', 'draw', 'screen',
    'dialogs', 'menus', 'directx', 'direct3d7', 'model-files', 'audio', 'music', 'media', 'media-calls', 'others', 'hooks', 'images', 'crt', 'crt-texts', 'crt-pairs', 'letters', 'crt-numbers', 'crt-reals', 'crt-files', 'crt-time', 'api', 'gl-lists', 'gl', 'direct3d', 'direct3d-draw', 'gl-shapes', 'raster', 'gl-textures', 'gl-windows', 'gl-curves', 'glu'].map((f) => `windows-pc/${f}`),
].map((f) => `machines/${f}.ugm`);
const [TICKS_MS, STEP_MS, LONGEST_MS] = [3200, 5, 2000];
const ENDED = 4n;

// What each case of a program told, as RESULTS has it; a case that the program did not get to is null.
export const resultsOf = (p: Program, told: Uint8Array): (string | null)[] =>
  p.cases.map(({ from, to, tidy }) => (to > told.length ? null : sha256(tidy ? tidy(told.slice(from, to)) : told.slice(from, to)).slice(0, 16)));

// A machine that runs such programs, with these fonts: it gives what a program told.
export async function windows(env: Pick<CheckEnv, 'text'>, root = 'windows_pc', fonts?: Uint8Array): Promise<{ run(p: Program): Uint8Array; known: Map<string, string> }> {
  const m = wasm(elaborate(await Promise.all(SOURCES.map(async (file) => ({ file, text: await env.text(file) }))), root)) as WasmMachine;
  const cell = (name: string, at: number): number => Number(m.memValue(m.memSlot(name), at));
  const bytes = (name: string, at: number, n: number): Uint8Array => Uint8Array.from({ length: n }, (_, i) => cell(name, at + i));
  if (fonts) m.writeMemory(m.memSlot('font'), Uint32Array.from(fonts), 0);
  const waiting = m.held();
  return {
    known: libraries(await env.text('machines/windows-pc/api.ugm')),
    run(p) {
      const file = p.build();
      m.hold(waiting);
      m.writeMemory(m.memSlot('file'), Uint32Array.from(file), 0);
      m.setReg('file_n', BigInt(file.length));
      for (let ms = 0; ms < LONGEST_MS && m.reg('doing') !== ENDED; ms += STEP_MS) m.run(TICKS_MS * STEP_MS, [], () => false);
      const files = m.heldMemory(m.memSlot('f_name'))!.length;
      const out = Array.from({ length: files }, (_, f) => f).find((f) => String.fromCharCode(...bytes('names', cell('f_name', f), cell('f_name_n', f))).toLowerCase().endsWith(`\\${OUT}`));
      return out === undefined ? new Uint8Array(0) : bytes('disk', cell('f_at', out), cell('f_size', out));
    },
  };
}

export const windowsRecorded: Check = {
  id: 'windows-recorded',
  machine: 'windows-pc',
  async run(env: CheckEnv): Promise<CheckResult> {
    const { run, known } = await windows(env);
    const items: ItemResult[] = [];
    for (const sheet of SHEETS) {
      const p = program(sheet, known);
      const got = resultsOf(p, run(p));
      p.cases.forEach(({ name }, i) => {
        const same = got[i] !== null && got[i] === RESULTS[sheet.name][i];
        items.push({ id: `${sheet.name}: ${name}`, passed: same ? 1 : 0, total: 1, failures: same ? [] : [got[i] === null ? 'the program did not get there' : 'it told something else'] });
      });
    }
    return { check: this.id, unit: 'case', items };
  },
};
