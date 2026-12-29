// Runs the programs of checks/windows-cases.ts, windows-gl-cases.ts, windows-d3d-cases.ts and windows-d3d7-cases.ts on Microsoft's
// Windows, on a computer that has it: `node test/windows-original.ts` requires of every case the result that the file of results with
// the same name has (checks/windows-results.ts and so on), and `node test/windows-original.ts FOLDER` writes what each
// program tells to a file of FOLDER instead, and those results to files of FOLDER with these names.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { release, tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { program, SHEETS } from '../checks/windows-cases.ts';
import { DIRECT3D7 } from '../checks/windows-d3d7-cases.ts';
import { TOLD as DIRECT3D7_TOLD } from '../checks/windows-d3d7-results.ts';
import { DIRECT3D } from '../checks/windows-d3d-cases.ts';
import { TOLD as DIRECT3D_TOLD } from '../checks/windows-d3d-results.ts';
import { OPENGL } from '../checks/windows-gl-cases.ts';
import { TOLD as OPENGL_TOLD } from '../checks/windows-gl-results.ts';
import { FONTS } from '../checks/windows-japanese-cases.ts';
import { lessened, lines, toldOnWindows } from '../checks/windows-pictures.ts';
import { libraries, OUT, type Program, type Sheet } from '../checks/windows-program.ts';
import { resultsOf } from '../checks/windows-recorded.ts';
import { RESULTS } from '../checks/windows-results.ts';

const [folder] = process.argv.slice(2);
const known = libraries(readFileSync(new URL('../machines/windows-pc/api.ugm', import.meta.url), 'utf8'));
if (folder) mkdirSync(folder, { recursive: true });
console.log(`Windows ${release()}`);

// What a sheet's program tells, of which `others` are the cases that are not as they were recorded.
async function told(sheet: Sheet, others: (p: Program, told: Uint8Array) => string[] | Promise<string[]>): Promise<{ p: Program; told: Uint8Array }> {
  const p = program(sheet, known);
  const home = mkdtempSync(join(tmpdir(), 'ugm-windows-'));
  const file = join(home, 'program.exe');
  writeFileSync(file, p.build());
  let end = 'ended';
  try {
    execFileSync(file, [], { cwd: home, timeout: 30_000, stdio: 'ignore' });
  } catch (e) {
    end = `did not end by itself (${(e as { status?: number; code?: string }).status ?? (e as { code?: string }).code})`;
  }
  const told = existsSync(join(home, OUT)) ? new Uint8Array(readFileSync(join(home, OUT))) : new Uint8Array(0);
  const other = folder ? [] : await others(p, told);
  console.log(`${sheet.name}: ${end}, with ${p.cases.filter((c) => c.to <= told.length).length} of ${p.cases.length} cases${other.map((c) => `\n  not the result that is recorded: ${c}`).join('')}`);
  if (folder) writeFileSync(join(folder, `${sheet.name.replaceAll(':', '')}.bin`), told);
  else if (end !== 'ended' || other.length) process.exitCode = 1;
  return { p, told };
}

const results: typeof RESULTS = {};
for (const sheet of [...SHEETS, FONTS]) {
  const is = await told(sheet, (p, told) => {
    const got = resultsOf(p, told);
    return p.cases.filter((_, i) => got[i] === null || got[i] !== RESULTS[sheet.name][i]).map((c) => c.name);
  });
  results[sheet.name] = resultsOf(is.p, is.told);
}
const PICTURES = [['gl', OPENGL, OPENGL_TOLD], ['d3d', DIRECT3D, DIRECT3D_TOLD], ['d3d7', DIRECT3D7, DIRECT3D7_TOLD]] as const;
const pictures: Record<string, Record<string, string[]>> = { gl: {}, d3d: {}, d3d7: {} };
for (const [api, sheets, kept] of PICTURES) for (const sheet of sheets) {
  const is = await told(sheet, async (p, told) => {
    const [got, before] = [lessened(p, told), lessened(p, await toldOnWindows(p, kept[sheet.name]))];
    return p.cases.filter((c) => c.to > got.length || !Buffer.from(got.subarray(c.from, c.to)).equals(before.subarray(c.from, c.to))).map((c) => c.name);
  });
  pictures[api][sheet.name] = lines(deflateRawSync(lessened(is.p, is.told), { level: 9 }));
}
if (folder) {
  const rows = (of: Record<string, (string | null)[]>): string => Object.entries(of).map(([name, of]) => `  '${name}': [\n${of.map((r) => `    ${r === null ? 'null' : `'${r}'`},\n`).join('')}  ],\n`).join('');
  writeFileSync(join(folder, 'windows-results.ts'), `// What each case of each program of windows-cases.ts told on Microsoft's Windows (windows-recorded.ts).\nexport const RESULTS: Record<string, (string | null)[]> = {\n${rows(results)}};\n`);
  for (const [api] of PICTURES) writeFileSync(join(folder, `windows-${api}-results.ts`), `// What each program of windows-${api}-cases.ts told on Microsoft's Windows (windows-pictures.ts).\nexport const TOLD: Record<string, string[]> = {\n${rows(pictures[api])}};\n`);
}
