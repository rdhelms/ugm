// Loads descriptions from the repository for tests.

import { readdirSync, readFileSync } from 'node:fs';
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

// The sources that the description in machines/<dir> needs: its own files and those of the directories it uses.
export function machineSources(dir: string): Source[] {
  const dirs = readdirSync(join(root, 'machines')).sort().map((name) => ({ name, sources: sources(`machines/${name}`) }));
  return sourcesFor(dirs, dir);
}

export function machineDesign(component: string, dir: string): Design {
  return elaborate(machineSources(dir), component);
}
