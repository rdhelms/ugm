// Builds the app as a static site in dist/: the TypeScript of src/ and web/ compiled to browser modules by the
// TypeScript compiler, the page and its style sheet, machines.js, which lists the descriptions in machines/, and
// compiled/, the compiled tier's program for each possible root of each of those descriptions (compile.ts), so
// that the page runs them compiled without ever evaluating generated code.
// Usage: node web/build.ts

import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { elaborate, parseLenses } from '../src/index.ts';
import { parseClaims } from '../src/evidence.ts';
import { sourcesFor } from '../src/sources.ts';
import { programModule } from '../src/compile.ts';
import { roots } from './roots.ts';

export const root = fileURLToPath(new URL('..', import.meta.url));
export const dist = join(root, 'dist');

type Sources = { file: string; text: string }[];

// The original content that a machine directory may hold: when its claims.json says the machine is original,
// the files that its lenses.json names as the content of the root's storages (storage name -> file name).
// Every other file of a machine directory besides its .ugm sources, claims.json and lenses.json is content
// that the repository must not hold (test/legal.test.ts).
export function declaredContent(dir: string, sources: Sources): { root: string; files: Record<string, string> } | null {
  const claims = join(dir, 'claims.json');
  const lenses = join(dir, 'lenses.json');
  if (!existsSync(claims) || !existsSync(lenses) || !parseClaims(JSON.parse(readFileSync(claims, 'utf8'))).original) return null;
  const json = JSON.parse(readFileSync(lenses, 'utf8')) as { root: string };
  const parsed = parseLenses(json, elaborate(sources, json.root));
  return { root: parsed.root, files: parsed.content };
}

export type Machine = {
  name: string;
  sources: Sources; // the directory's own sources, then those of the directories it uses (sources.ts)
  roots: string[]; // the components of the directory's own sources that can be the root
  // The machine's original content, for the storages of its root: storage name -> file name and bytes in base64.
  content: { root: string; storages: Record<string, { file: string; base64: string }> } | null;
};

// Every directory of machines/ that holds .ugm files, with its sources and its original content.
export function machines(): Machine[] {
  const dir = join(root, 'machines');
  const directories = readdirSync(dir)
    .filter((d) => statSync(join(dir, d)).isDirectory())
    .sort()
    .map((d) => ({
      name: d,
      sources: readdirSync(join(dir, d))
        .filter((f) => f.endsWith('.ugm'))
        .sort()
        .map((f) => ({ file: `machines/${d}/${f}`, text: readFileSync(join(dir, d, f), 'utf8') })),
    }))
    .filter((d) => d.sources.length > 0);
  return directories.map(({ name: d, sources: own }) => {
      const sources = sourcesFor(directories, d);
      const declared = declaredContent(join(dir, d), sources);
      const content = declared && {
        root: declared.root,
        storages: Object.fromEntries(Object.entries(declared.files).map(([storage, file]) =>
          [storage, { file, base64: readFileSync(join(dir, d, file)).toString('base64') }])),
      };
      return { name: d, sources, roots: roots(sources, own), content };
    });
}

export const machinesModule = (): string => `export const machines = ${JSON.stringify(machines(), null, 1)};\n`;

// The compiled tier's program module for every root of every description in machines/, by key.
export function compiledModules(): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of machines()) {
    for (const r of m.roots) {
      const p = programModule(elaborate(m.sources, r));
      out.set(p.key, p.text);
    }
  }
  return out;
}

export const compiledIndex = (keys: Iterable<string>): string => `export const keys = ${JSON.stringify([...keys].sort())};\n`;

export function build(): void {
  rmSync(dist, { recursive: true, force: true });
  const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');
  execFileSync(process.execPath, [tsc, '-p', join(root, 'tsconfig.web.json')], { stdio: 'inherit' });
  mkdirSync(join(dist, 'web'), { recursive: true });
  copyFileSync(join(root, 'web', 'index.html'), join(dist, 'index.html'));
  copyFileSync(join(root, 'web', 'style.css'), join(dist, 'web', 'style.css'));
  writeFileSync(join(dist, 'machines.js'), machinesModule());
  const programs = compiledModules();
  mkdirSync(join(dist, 'compiled'));
  for (const [key, text] of programs) writeFileSync(join(dist, 'compiled', `${key}.js`), text);
  writeFileSync(join(dist, 'compiled', 'index.js'), compiledIndex(programs.keys()));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) build();
