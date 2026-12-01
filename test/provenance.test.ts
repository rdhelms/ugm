// What the repository may hold (README, "Legal by construction"), checked over every tracked file.
//
// A file under machines/<machine>/ that is not a description (*.ugm), claims.json, runs.json, lenses.json,
// about.json, or setups.json is content. Content may be committed only when the machine was made in UGM (its
// claims.json says "original": true), so that the content is original work under the project's licence, and only as
// the base content of one of its storages (its lenses.json names the file in "content"). Every other tracked file is text: code, configuration,
// licences, the north star.
// Machines that model third-party hardware or software never carry content; their corpora and the content people
// play are fetched at test time or supplied by the person, and the third-party media that their setups name as
// served (web/setup.ts) are fetched from their publishers when the site is built, and never committed.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseClaims } from '../src/evidence.ts';
import { parseLenses } from '../src/lens.ts';
import { elaborate } from '../src/index.ts';
import { machineSources, root, sources } from './load.ts';
import { machines } from '../web/build.ts';
import { pinnedFiles } from '../web/setup.ts';
import { sha256 } from '../src/sha256.ts';

const DESCRIPTION_FILES = (f: string) => f.endsWith('.ugm') || f === 'claims.json' || f === 'runs.json' || f === 'lenses.json' || f === 'about.json' || f === 'setups.json';

function tracked(): string[] {
  return execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter((f) => f !== '');
}

function isText(bytes: Uint8Array): boolean {
  if (bytes.includes(0)) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

// The content files a machine may carry: those its lenses.json names, when it is original.
function allowedContent(machine: string): Set<string> {
  const dir = join(root, 'machines', machine);
  if (!existsSync(join(dir, 'claims.json')) || !parseClaims(JSON.parse(readFileSync(join(dir, 'claims.json'), 'utf8'))).original) return new Set();
  if (!existsSync(join(dir, 'lenses.json'))) return new Set();
  const data = JSON.parse(readFileSync(join(dir, 'lenses.json'), 'utf8'));
  const lenses = parseLenses(data, elaborate(machineSources(machine), data.root));
  return new Set(Object.values(lenses.content));
}

function provenanceProblems(files: string[], read: (f: string) => Uint8Array, allowed: (machine: string) => Set<string>): string[] {
  const problems: string[] = [];
  const machines = new Map<string, Set<string>>();
  for (const f of files) {
    const m = /^machines\/([^/]+)\/(.+)$/.exec(f);
    if (m && !DESCRIPTION_FILES(m[2])) {
      if (!machines.has(m[1])) machines.set(m[1], allowed(m[1]));
      if (!machines.get(m[1])!.has(m[2])) problems.push(`${f} is content, but machine ${m[1]} is not original or does not name it as content in lenses.json`);
    } else if (!isText(read(f))) {
      problems.push(`${f} is not text; outside a machine's own content, the repository holds only text`);
    }
  }
  for (const [machine, names] of machines) {
    for (const name of names) if (!files.includes(`machines/${machine}/${name}`)) problems.push(`machines/${machine}/lenses.json names content ${name}, which is not in the repository`);
  }
  return problems;
}

test('every tracked file is text, or original content that its machine names', () => {
  const files = tracked();
  assert.ok(files.includes('README.md'));
  assert.deepEqual(provenanceProblems(files, (f) => readFileSync(join(root, f)), allowedContent), []);
});

test('the provenance rule rejects content of machines that are not original, unnamed content, and binary files', () => {
  const files = ['README.md', 'src/x.ts', 'machines/orig/a.ugm', 'machines/orig/cart.bin', 'machines/orig/extra.bin', 'machines/cpu/rom.bin', 'tools/icon.png'];
  const read = (f: string) => (f.endsWith('.png') ? Uint8Array.from([0x89, 0x50, 0x00]) : new TextEncoder().encode('text'));
  const allowed = (m: string) => (m === 'orig' ? new Set(['cart.bin', 'missing.bin']) : new Set<string>());
  assert.deepEqual(provenanceProblems(files, read, allowed), [
    'machines/orig/extra.bin is content, but machine orig is not original or does not name it as content in lenses.json',
    'machines/cpu/rom.bin is content, but machine cpu is not original or does not name it as content in lenses.json',
    'tools/icon.png is not text; outside a machine\'s own content, the repository holds only text',
    'machines/orig/lenses.json names content missing.bin, which is not in the repository',
  ]);
});

test('the repository holds none of the third-party files that setups name as served', () => {
  const pinned = new Set(machines().flatMap((m) => Object.values(m.setups?.served ?? {}).flatMap(pinnedFiles)).map((p) => p.sha256));
  assert.ok(pinned.size > 0);
  assert.deepEqual(tracked().filter((f) => pinned.has(sha256(readFileSync(join(root, f))))), []);
});
