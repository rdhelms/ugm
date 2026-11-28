// Builds the app as a static site in dist/: the TypeScript of src/ and web/ compiled to browser modules by the
// TypeScript compiler, the page and its style sheet, and machines.js, which lists the descriptions in machines/.
// Usage: node web/build.ts

import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('..', import.meta.url));
export const dist = join(root, 'dist');

// Every directory of machines/ that holds .ugm files, as { name, sources } with sources in name order.
export function machines(): { name: string; sources: { file: string; text: string }[] }[] {
  const dir = join(root, 'machines');
  return readdirSync(dir)
    .filter((d) => statSync(join(dir, d)).isDirectory())
    .sort()
    .map((d) => ({
      name: d,
      sources: readdirSync(join(dir, d))
        .filter((f) => f.endsWith('.ugm'))
        .sort()
        .map((f) => ({ file: `machines/${d}/${f}`, text: readFileSync(join(dir, d, f), 'utf8') })),
    }))
    .filter((m) => m.sources.length > 0);
}

export const machinesModule = (): string => `export const machines = ${JSON.stringify(machines(), null, 1)};\n`;

export function build(): void {
  rmSync(dist, { recursive: true, force: true });
  const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');
  execFileSync(process.execPath, [tsc, '-p', join(root, 'tsconfig.web.json')], { stdio: 'inherit' });
  mkdirSync(join(dist, 'web'), { recursive: true });
  copyFileSync(join(root, 'web', 'index.html'), join(dist, 'index.html'));
  copyFileSync(join(root, 'web', 'style.css'), join(dist, 'web', 'style.css'));
  writeFileSync(join(dist, 'machines.js'), machinesModule());
}

if (process.argv[1] === fileURLToPath(import.meta.url)) build();
