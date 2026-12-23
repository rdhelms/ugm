// Loads descriptions from the repository for tests.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { elaborate, type Design, type Source } from '../src/index.ts';
import { sourcesFor } from '../src/sources.ts';

export const root = new URL('..', import.meta.url).pathname;

// Every .ugm file in the given directories (relative to the repository root), in name order.
export function sources(...dirs: string[]): Source[] {
  return dirs.flatMap((dir) =>
    readdirSync(join(root, dir))
      .filter((f) => f.endsWith('.ugm'))
      .sort()
      .map((f) => ({ file: `${dir}/${f}`, text: readFileSync(join(root, dir, f), 'utf8') })),
  );
}

export function design(component: string, ...dirs: string[]): Design {
  return elaborate(sources(...dirs), component);
}

export function inline(text: string, component: string): Design {
  return elaborate([{ file: 'inline.ugm', text }], component);
}

const directories = () => readdirSync(join(root, 'machines')).sort().map((name) => ({ name, sources: sources(`machines/${name}`) }));
const directoriesOf = (list: readonly Source[]): string[] => [...new Set(list.map((s) => s.file.split('/')[1]))];

// The sources that the description in machines/<dir> needs: its own files and those of the directories it uses. Which
// directories those are is found among every directory of machines/, or read from the file that writeUses wrote for
// the tests of this run (UGM_USES), so that a test reads only the descriptions that its machine is made of.
export function machineSources(dir: string): Source[] {
  if (process.env.UGM_USES) {
    const uses = JSON.parse(readFileSync(join(root, process.env.UGM_USES, `${dir}.json`), 'utf8')) as string[] | null;
    if (uses) return uses.flatMap((d) => sources(`machines/${d}`));
  }
  return sourcesFor(directories(), dir);
}

// Writes, for each directory of machines/, the directories whose sources its description takes, in their order, into
// the directory `out` of the checkout; null for a directory whose sources cannot be found, whose tests then meet the
// fault themselves.
export function writeUses(out: string): void {
  const all = directories();
  mkdirSync(join(root, out), { recursive: true });
  for (const { name } of all) {
    let uses: string[] | null = null;
    try {
      uses = directoriesOf(sourcesFor(all, name));
    } catch {
      // null, above
    }
    writeFileSync(join(root, out, `${name}.json`), JSON.stringify(uses));
  }
}

export function machineDesign(component: string, dir: string): Design {
  return elaborate(machineSources(dir), component);
}
