// What the repository may hold (README, "Legal by construction"), checked over every tracked file.
//
// A file under machines/<machine>/ that is not a description (*.ugm), claims.json, runs.json, lenses.json,
// about.json, setups.json, or sets.json (a list of ROMs by name, size and hash, which holds no byte of one: web/sets.ts)
// is content. Content may be committed only when the machine was made in UGM (its
// claims.json says "original": true), so that the content is original work under the project's licence, and only as
// the base content of one of its storages (its lenses.json names the file in "content", or its about.json does for a game that
// new games start from). Every other tracked file is text: code, configuration,
// licences, the north star.
// Machines that model third-party hardware or software never carry content; their corpora and the content people
// play are fetched at test time or supplied by the person, and the third-party media that their setups name as
// served (web/setup.ts) are fetched from their publishers when the site is built, and never committed.
//
// Three rules keep out third-party files that are text, which the rule above admits:
// - No tracked file outside licences/ has content whose SHA-256 a tracked file names: a file named by its hash is one
//   that the project fetches pinned or that a person supplies (a game, firmware, a cartridge built at test time, an
//   archive of an outside oracle's source), and it is named so precisely because the repository never holds it.
//   licences/ holds the licence texts that the project carries to meet their licences' conditions.
// - No tracked file outside licences/ carries the notice by which a source file of third-party code states its
//   licence (NOTICE: an SPDX licence identifier, the GNU licences' notice, or a project's statement that the file is part
//   of it). UGM's own files state their licence once, in LICENSE-MIT and LICENSE-APACHE.
// - No tracked file holds a part of a third-party data file that a check fetches and the project never holds
//   (NEVER_HELD, test/fetched.ts), such as Sim2600's netlists: those are text, and a part of one, or a copy changed
//   anywhere, has another hash.
// - Where this host holds a person's own copies (UGM_OWN_COPIES), no tracked file has the content of any file in them.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseClaims } from '../src/evidence.ts';
import { parseLenses } from '../src/lens.ts';
import { elaborate } from '../src/index.ts';
import { machineSources, root, sources } from './load.ts';
import { sha256 } from '../src/sha256.ts';
import { ownCopyDirs } from './corpus.ts';
import { parseAbout } from '../web/listing.ts';
import { NEVER_HELD, neverHeldIndex, partIndex, WINDOW } from './fetched.ts';

const DESCRIPTION_FILES = (f: string) => f.endsWith('.ugm') || f === 'claims.json' || f === 'runs.json' || f === 'lenses.json' || f === 'about.json' || f === 'setups.json' || f === 'sets.json';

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

// The content files a machine may carry: those its lenses.json and its about.json name, when it is original.
function allowedContent(machine: string): Set<string> {
  const dir = join(root, 'machines', machine);
  if (!existsSync(join(dir, 'claims.json')) || !parseClaims(JSON.parse(readFileSync(join(dir, 'claims.json'), 'utf8'))).original) return new Set();
  if (!existsSync(join(dir, 'lenses.json'))) return new Set();
  const data = JSON.parse(readFileSync(join(dir, 'lenses.json'), 'utf8'));
  const lenses = parseLenses(data, elaborate(machineSources(machine), data.root));
  const about = join(dir, 'about.json');
  const starts = existsSync(about) ? parseAbout(JSON.parse(readFileSync(about, 'utf8')), about).starts : [];
  return new Set([lenses, ...starts].flatMap((x) => Object.values(x.content)));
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

// Licence texts that the project carries to meet their licences' conditions, and the text of the one of its own two licences that is
// the same in every work: the Apache License, which a served medium under it names by its hash.
const isLicenceText = (f: string) => f.startsWith('licences/') || f === 'LICENSE-APACHE';

// The SHA-256 hashes that a text names: every run of exactly 64 hexadecimal digits, in lower case.
const namedHashes = (text: string): string[] => [...text.matchAll(/(?<![0-9a-fA-F])[0-9a-fA-F]{64}(?![0-9a-fA-F])/g)].map((m) => m[0].toLowerCase());

// Each phrase ends in a bracketed letter, so that this file does not carry the notice it describes.
const NOTICE = /SPDX-License-Identifie[r]|This program is free softwar[e]|This file is part o[f]/;
const SPDX = ['SPDX-License', 'Identifier'].join('-');
const GNU = ['This program is free', 'software'].join(' ');
const PART = ['This file is part', 'of'].join(' ');

// The tracked files that hold a third-party file: one whose content the repository names by its hash, one that carries
// a third-party source file's licence notice, or one whose content is a file of a person's own copy (`own` holds the
// SHA-256 of each such file this host holds).
function thirdPartyProblems(files: string[], read: (f: string) => Uint8Array, own: ReadonlySet<string>): string[] {
  const named = new Set<string>();
  const text = new Map<string, string>();
  for (const f of files) {
    const bytes = read(f);
    if (!isText(bytes)) continue;
    const t = new TextDecoder().decode(bytes);
    text.set(f, t);
    for (const h of namedHashes(t)) named.add(h);
  }
  const problems: string[] = [];
  for (const f of files) {
    const h = sha256(read(f));
    if (own.has(h)) problems.push(`${f} is a file of a person's own copy`);
    if (isLicenceText(f)) continue;
    if (named.has(h)) problems.push(`${f} has the content that the repository names by its SHA-256, ${h}, which it never holds`);
    const t = text.get(f);
    if (t !== undefined && NOTICE.test(t)) problems.push(`${f} carries a third-party source file's licence notice (${NOTICE.exec(t)![0]})`);
  }
  return problems;
}

// The SHA-256 of every file under the directories of a person's own copies that this host holds.
function ownHashes(dirs: readonly string[]): Set<string> {
  const out = new Set<string>();
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      if (name === '.git') continue;
      const path = join(dir, name);
      const s = statSync(path);
      if (s.isDirectory()) walk(path);
      else if (s.isFile()) out.add(sha256(readFileSync(path)));
    }
  };
  for (const d of dirs) if (existsSync(d)) walk(d);
  return out;
}

test('the repository holds no file it names by its hash, no third-party source file, and nothing of the own copies this host holds', () => {
  const files = tracked();
  assert.deepEqual(thirdPartyProblems(files, (f) => readFileSync(join(root, f)), ownHashes(ownCopyDirs)), []);
});

test('the rule of third-party files rejects a file named by its hash, a licence notice of third-party source, and a file of an own copy, and admits licence texts', () => {
  const enc = (t: string) => new TextEncoder().encode(t);
  const cart = Uint8Array.from([0xa9, 0x00, 0x85, 0x02]);
  const quiz = enc('ANSWER\n'); // a game's file that is text
  const licence = enc('Permission is hereby granted, free of charge');
  const apache = enc('Apache License');
  const content: Record<string, Uint8Array> = {
    'checks/x.ts': enc(`const CART = '${sha256(cart).toUpperCase()}'; const LICENCE = '${sha256(licence)}'; const APACHE = '${sha256(apache)}';`),
    'machines/orig/cart.bin': cart,
    'licences/x-MIT.txt': licence,
    'LICENSE-APACHE': apache,
    'web/LICENSE-APACHE': apache,
    'test/oracle.v': enc(`// ${SPDX}: CERN-OHL-S-2.0\nmodule m; endmodule\n`),
    'test/oracle.c': enc(`/*\n * ${PART} the X distribution.\n */\n`),
    'test/vga.c': enc(`/* ${GNU}; you can redistribute it */\n`),
    'test/QUIZ.QA': quiz,
  };
  const read = (f: string) => content[f];
  assert.deepEqual(thirdPartyProblems(Object.keys(content), read, new Set([sha256(quiz)])), [
    `machines/orig/cart.bin has the content that the repository names by its SHA-256, ${sha256(cart)}, which it never holds`,
    `web/LICENSE-APACHE has the content that the repository names by its SHA-256, ${sha256(apache)}, which it never holds`,
    `test/oracle.v carries a third-party source file's licence notice (${SPDX})`,
    `test/oracle.c carries a third-party source file's licence notice (${PART})`,
    `test/vga.c carries a third-party source file's licence notice (${GNU})`,
    'test/QUIZ.QA is a file of a person\'s own copy',
  ]);
});

test('the repository holds no part of a file that checks fetch and the project never holds (NEVER_HELD)', async () => {
  const held = await neverHeldIndex();
  const named = new Set(tracked().filter((f) => !isLicenceText(f)).flatMap((f) => (isText(readFileSync(join(root, f))) ? namedHashes(readFileSync(join(root, f), 'utf8')) : [])));
  // Each is named by its hash, so the rule of third-party files keeps out a whole copy too.
  for (const f of NEVER_HELD) assert.ok(named.has(f.sha256), `${f.name} is not named by its SHA-256 in a tracked file`);
  const found = tracked().flatMap((f) => { const part = held(readFileSync(join(root, f))); return part ? [`${f} holds ${part}`] : []; });
  assert.deepEqual(found, []);
});

test('the rule of never-held files finds a part of one anywhere in a file, and nothing in a file that shares less', () => {
  const enc = (t: string) => new TextEncoder().encode(t);
  const net = enc(Array.from({ length: 400 }, (_, i) => `(lp${i}\nI${(i * 7919) % 1000}\n`).join(''));
  const held = partIndex([{ name: 'net', bytes: net }]);
  const part = (from: number, length: number) => net.subarray(from, from + length);
  const within = (inner: Uint8Array) => Uint8Array.from([...enc('# code before\n'), ...inner, ...enc('\n# code after\n')]);
  for (const from of [0, 1, 63, 1000, net.length - WINDOW - 63]) assert.match(held(within(part(from, WINDOW + 63))) ?? '', /^net's bytes/, `a part from ${from}`);
  assert.match(held(net) ?? '', /^net's bytes 0 to/);
  assert.equal(held(within(part(5, WINDOW - 1))), null);
  const changed = Uint8Array.from(net);
  for (let i = 100; i < changed.length; i += 200) changed[i] ^= 1;
  assert.equal(held(changed), null);
  assert.equal(held(enc('short')), null);
  const padded = Uint8Array.from([...net.subarray(0, 300), ...new Uint8Array(600), ...net.subarray(300, 600)]);
  assert.equal(partIndex([{ name: 'rom', bytes: padded }])(new Uint8Array(1000)), null);
});
