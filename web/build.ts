// Builds the site as static files in dist/. The app is in dist/play/: the TypeScript of src/ and web/ compiled to
// browser modules by the TypeScript compiler, the app's page, the modules that hold the descriptions in
// machines/, and compiled/, the compiled tier's program for each possible root of each of those descriptions
// (compile.ts), so that the page runs them compiled without ever evaluating generated code. Around it are the
// pages, the feed and the headers file that web/site/pages.ts generates from the repository; and served/, the
// third-party media that machines' setups name as served (setup.ts), with their licences' texts and sources, fetched
// from their publishers (or, for a file that its publisher no longer gives, from UGM's site as it is) and checked
// against the SHA-256 that setups.json pins for each; and pictures/, a picture of each game that the site offers ready to
// play, where one is kept (pictures.ts).
// Usage: npm run build [-- pictures]   with "pictures", the pictures that are not kept are made first

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { deflateRawSync, gunzipSync, gzipSync, inflateRawSync } from 'node:zlib';
import { createRequire } from 'node:module';
import { dirname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { elaborate, parseLenses, parseRoot } from '../src/index.ts';
import { judge, parseClaims, parseRuns, recordedResult, runBasis, type Claim } from '../src/evidence.ts';
import { sourcesFor } from '../src/sources.ts';
import { programModule } from '../src/compile.ts';
import { cataloguedFor, labelsFor, listingFor, startsOf, parseAbout, shelfOf, type About, type Listing, type Shelf } from './listing.ts';
import { bunzip2 } from './bzip2.ts';
import { cArray, compressedOnSite, MAX_FILE, optionRom, parseSetups, pinnedFiles, servedModule, servedProblems, sitePath, type Pinned, type Setups, type Step, type Upstream } from './setup.ts';
import { parseSets } from './sets.ts';
import { readFile } from './fat.ts';
import { isoFile } from './iso9660.ts';
import { sha256 } from '../src/sha256.ts';
import { viewsOf } from './diagram.ts';
import { declarations } from '../src/syntax.ts';
import { roots } from './roots.ts';
import { readHistory } from './site/history.ts';
import { parseArticle, type Article } from './site/markdown.ts';
import { APP, directoryOf, ORIGIN, sitePages, type Checked, type MachineClaims, type SiteInput } from './site/pages.ts';
import { tarFile } from '../checks/formats.ts';
import { lzhFile } from './lzh.ts';
import { zip, zipNames } from './zip.ts';
import { nodeEnv } from '../test/corpus.ts';
import { codeHash, KEPT, proofOf, type Hashes } from '../test/kept.ts';
import { catalogProblems, parseCatalog, type Catalog } from './site/catalog.ts';

export const root = fileURLToPath(new URL('..', import.meta.url));
export const dist = join(root, 'dist');

type Sources = { file: string; text: string }[];

// The original content that a machine directory may hold: when its claims.json says the machine is original,
// the files that its lenses.json names as the content of the root's storages (storage name -> file name).
// Every other file of a machine directory besides its .ugm sources, claims.json, runs.json, lenses.json,
// about.json, setups.json, and sets.json is content that the repository must not hold (test/legal.test.ts).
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
  roots: string[]; // the components of the directory's own sources that can be the root, the one that the page opens first
  // The machine's original content, for the storages of its root: storage name -> file name and bytes in base64.
  content: { root: string; storages: Record<string, { file: string; base64: string }> } | null;
  lenses: { file: string; text: string } | null; // its lenses.json, as written
  original: boolean; // its claims.json says it was made in UGM
  claims: Claim[]; // the claims of its claims.json
  about: About; // its about.json
  starts: Record<string, Record<string, string>>; // what fills storages for each game of about.starts, by its id: storage name -> bytes in base64
  shelf: Shelf; // what a person can do with its first root (shelfOf)
  setups: Setups | null; // its setups.json (setup.ts)
  drives: string[]; // the storages of its own components whose media a person changes while it runs (ir.ts, `removable`)
};

// Every directory of machines/ that holds .ugm files, with its sources and its original content, as they are when a process
// first asks: reading them takes many seconds, and a build needs them several times.
let read: Machine[] | null = null;
export const machines = (): Machine[] => (read ??= readMachines(() => true));

export function readMachines(wanted: (name: string) => boolean): Machine[] {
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
  return directories.filter((d) => wanted(d.name)).map(({ name: d, sources: own }) => {
      const sources = sourcesFor(directories, d);
      const declared = declaredContent(join(dir, d), sources);
      const content = declared && {
        root: declared.root,
        storages: Object.fromEntries(Object.entries(declared.files).map(([storage, file]) =>
          [storage, { file, base64: readFileSync(join(dir, d, file)).toString('base64') }])),
      };
      const claims = claimsOf(join(dir, d));
      const about = aboutOf(join(dir, d));
      const starts = Object.fromEntries(about.starts.map((s) => [s.id, Object.fromEntries(Object.entries(s.content).map(([storage, file]) => {
        if (!content?.storages[storage]) throw new Error(`machines/${d}/about.json: ${s.id} fills "${storage}", which has no content of the machine's own`);
        return [storage, readFileSync(join(dir, d, file)).toString('base64')];
      }))]));
      const lensFile = join(dir, d, 'lenses.json');
      const lenses = existsSync(lensFile) ? { file: `machines/${d}/lenses.json`, text: readFileSync(lensFile, 'utf8') } : null;
      const setups = setupsOf(join(dir, d));
      // The root that the page opens the machine with comes first (app.ts): that of its first setup, when it has setups.
      const opens = setups && parseRoot(setups.setups[0].roots[0]).name;
      const rootNames = roots(sources, own).sort((a, b) => Number(b === opens) - Number(a === opens));
      const host = elaborate(sources, rootNames[0]).host;
      const kept = content?.root === rootNames[0] ? content.storages : {};
      return {
        name: d, sources, roots: rootNames, content, lenses, original: claims?.original ?? false, claims: claims?.claims ?? [],
        about, starts, shelf: shelfOf(host, kept, setups !== null), setups, drives: drivesOf(own),
      };
    });
}

const drivesOf = (sources: Sources): string[] => [...new Set(declarations(sources).flatMap((d) => (d.k === 'component' ? d.members : []))
  .flatMap((x) => (x.k === 'host' && x.kind === 'media' && x.args.some((a) => a.key === 'removable') ? [x.name] : [])))];

// What is wrong with the `parts` and the `games` of the about.json files: each directory's about.json names every component that
// the directory's own sources declare, and only those, and gives names only to memories and instances of them (of a
// model, those of the component it is a model of). And its games hold each that the directory's setups.json says is offered.
export function partsProblems(list: Machine[] = machines()): string[] {
  const problems: string[] = [];
  for (const m of list) {
    const own = m.sources.filter((s) => s.file.startsWith(`machines/${m.name}/`));
    const comps = declarations(own).flatMap((d) => (d.k === 'component' ? [d] : []));
    const all = declarations(m.sources).flatMap((d) => (d.k === 'component' ? [d] : []));
    for (const c of comps) {
      const part = m.about.parts[c.name];
      if (!part) { problems.push(`machines/${m.name}/about.json: parts has no "${c.name}"`); continue; }
      // A model's members are those of the component it is a model of.
      const of = c.model ? all.find((d) => d.name === c.model!.component) ?? c : c;
      const members = new Set(of.members.flatMap((x) => (x.k === 'mem' || x.k === 'inst' ? [x.name] : [])));
      for (const k of Object.keys(part.members)) if (!members.has(k)) problems.push(`machines/${m.name}/about.json: ${c.name} has no memory or instance "${k}"`);
    }
    for (const k of Object.keys(m.about.parts)) if (!comps.some((c) => c.name === k)) problems.push(`machines/${m.name}/about.json: its sources declare no component "${k}"`);
    for (const g of m.setups?.offered ?? []) if (!m.about.games.includes(g.name)) problems.push(`machines/${m.name}/about.json: games has no "${g.name}", which setups.json says is offered`);
  }
  return problems;
}

// The diagram of each directory's first root (diagram.ts), labelled by the about.json files of the directories
// whose sources it uses.
export function drawings(list: Machine[] = machines()): Map<string, ReturnType<typeof viewsOf>> {
  const abouts = list.map((m) => m.about);
  return new Map(list.map((m) => [m.name, viewsOf(elaborate(m.sources, m.roots[0]), labelsFor(m.sources, abouts))]));
}

// A machine directory's about.json, which every directory of machines/ holds; its `machine` names the directory.
export function aboutOf(dir: string): About {
  const file = join(dir, 'about.json');
  const about = parseAbout(JSON.parse(readFileSync(file, 'utf8')), file);
  if (about.machine !== dir.split(/[\\/]/).at(-1)) throw new Error(`${file}: machine is "${about.machine}", not the directory's name`);
  return about;
}

// A machine directory's setups.json, when it has one, with the bytes of the media it says UGM makes; its `machine`
// names the directory.
export function setupsOf(dir: string): Setups | null {
  const file = join(dir, 'setups.json');
  if (!existsSync(file)) return null;
  // A made medium's module runs here, in Node, when the site is built; the page gets the bytes it returns.
  const setsFile = join(dir, 'sets.json');
  const sets = existsSync(setsFile) ? parseSets(JSON.parse(readFileSync(setsFile, 'utf8')), setsFile) : null;
  const setups = parseSetups(JSON.parse(readFileSync(file, 'utf8')), file, (module, name) => exported(module, name)(), sets);
  if (sets && sets.machine !== setups.machine) throw new Error(`${setsFile}: machine is "${sets.machine}", not the directory's name`);
  for (const x of sets?.sets ?? []) if (!setups.setups.some((y) => y.roots.includes(parseRoot(x.root).name) && Object.values(y.storages).some((z) => z.ofSet))) throw new Error(`${file}: no setup for the set ${x.name}, whose root is ${x.root}`);
  if (setups.machine !== dir.split(/[\\/]/).at(-1)) throw new Error(`${file}: machine is "${setups.machine}", not the directory's name`);
  return setups;
}

function runsOf(dir: string) {
  const file = join(dir, 'runs.json');
  return existsSync(file) ? parseRuns(JSON.parse(readFileSync(file, 'utf8'))) : null;
}

function claimsOf(dir: string) {
  const file = join(dir, 'claims.json');
  return existsSync(file) ? parseClaims(JSON.parse(readFileSync(file, 'utf8'))) : null;
}

// What the library and the site's pages show of each machine.
export function listings(list: Machine[]): Listing[] {
  const { machines: entries } = readCatalog();
  return list.map((m) => listingFor(m, entries.find((e) => e.id === m.name)));
}

// The descriptions, and the text of the MIT licence, under which the page lets a person pass on the repository's files
// that a game they make contains (app.ts, exporting a game).
// The site's modules of the descriptions, by their paths from the app's directory (listing.ts says what each holds). Each
// source text is in one of them only, however many machines use it.
export function machineModules(): Map<string, string> {
  const out = new Map<string, string>();
  const text = (v: unknown): string => JSON.stringify(v, (k, x: unknown) => { if (x instanceof Uint8Array) throw new Error(`${k} holds bytes, which a module of the descriptions does not`); return x; });
  const constant = (name: string, v: unknown): string => `export const ${name} = ${text(v)};\n`;
  const list = machines();
  const { machines: entries } = readCatalog();
  out.set('machines.js', constant('machines', listings(list)));
  out.set('catalog.js', constant('catalogued', cataloguedFor(entries, new Set(list.map((m) => m.name)))));
  const used = new Map(list.flatMap((m) => m.sources).map((s) => [s.file, s]));
  const dirOf = (file: string): string => file.split('/')[1];
  for (const { name, sources, roots, content, lenses, original, claims, about, starts, drives, setups } of list) {
    out.set(`sources/${name}.js`, constant('sources', Object.fromEntries([...used].filter(([file]) => dirOf(file) === name))) + constant('about', about));
    const dirs = [...new Set(sources.map((s) => dirOf(s.file)))];
    out.set(`machines/${name}.js`, `import { about } from '../sources/${name}.js';\n`
      + dirs.map((d, k) => `import { sources as from${k} } from '../sources/${d}.js';\n`).join('')
      + `const sources = [${sources.map((s) => `from${dirs.indexOf(dirOf(s.file))}[${text(s.file)}]`).join(', ')}];\n`
      + `export const machine = { ...${text({ name, roots, content, lenses, original, claims, drives })}, about, sources };\n`);
    for (const s of startsOf(about)) {
      if (s.module) out.set(s.module, constant('deflated', Object.fromEntries(Object.entries(starts[s.id]).map(([storage, base64]) => [storage, deflateRawSync(Buffer.from(base64, 'base64')).toString('base64')]))));
    }
    if (!setups) continue;
    const made = Object.entries(setups.made).map(([id, f]) => {
      const module = `made/${name}/${id}.js`;
      out.set(module, constant('deflated', deflateRawSync(f.bytes as Uint8Array).toString('base64')));
      return [id, { ...f, bytes: { module } }];
    });
    out.set(`setups/${name}.js`, constant('setups', { ...setups, made: Object.fromEntries(made) }));
  }
  const texts = [...new Set(list.flatMap((m) => m.about.derivedFrom.map((d) => d.licenceText)))].sort().map((path) => [path, readFileSync(join(root, path), 'utf8')]);
  out.set('licences.js', constant('licence', readFileSync(join(root, 'LICENSE-MIT'), 'utf8')) + constant('licenceTexts', Object.fromEntries(texts)));
  return out;
}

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

// The articles of a directory (by default articles/), newest first; none when it does not exist.
export function articles(dir = join(root, 'articles')): Article[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .map((f) => parseArticle(f, readFileSync(join(dir, f), 'utf8')))
    .sort((a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug));
}

// What the site's pages are generated from.
export function siteInput(articlesDir?: string): SiteInput {
  const names = readdirSync(join(root, 'machines')).filter((d) => statSync(join(root, 'machines', d)).isDirectory()).sort();
  const all = machines();
  const problems = partsProblems(all);
  if (problems.length > 0) throw new Error(problems.join('\n'));
  const listed = new Map(all.map((m) => [m.name, m]));
  const drawn = drawings(all);
  const machineClaims: MachineClaims[] = names.map((name) => ({
    name, claims: claimsOf(join(root, 'machines', name)), runs: runsOf(join(root, 'machines', name)),
    basis: listed.has(name) ? runBasis(listed.get(name)!.sources) : null,
    about: listed.get(name)?.about ?? null, shelf: listed.get(name)?.shelf ?? null, drawing: drawn.get(name) ?? null,
  }));
  const catalog = readCatalog();
  const mismatches = catalogProblems(catalog, machineClaims.map((m) => ({ ...directoryOf(m), about: m.about })));
  if (mismatches.length > 0) throw new Error(mismatches.join('\n'));
  return {
    library: listings(all),
    pictures: {},
    readme: readFileSync(join(root, 'README.md'), 'utf8'),
    licence: (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { license: string }).license,
    appPage: readFileSync(join(root, 'web', 'index.html'), 'utf8'),
    style: readFileSync(join(root, 'web', 'style.css'), 'utf8'),
    machines: machineClaims,
    articles: articles(articlesDir),
    history: readHistory(root, names),
    catalog,
  };
}

// How each claim of each machine is checked at the checkout as it is now (Checked in pages.ts): by the kept runs in the
// store `kept` that prove it (test/kept.ts, proofOf), or by its recorded run from a person's own copy, current and
// giving the claim. A claim that neither checks is left out, and the site says that it is not checked.
export async function checkedClaims(machines: readonly MachineClaims[], kept = KEPT): Promise<MachineClaims[]> {
  // Imported here alone, so that what takes a machine or its media from this module does not depend on every check.
  const { CHECKS } = await import('../checks/index.ts');
  const out: MachineClaims[] = [];
  const hashes: Hashes = new Map(); // no input changes during a build
  const codes = new Map<string, string | null>();
  for (const m of machines) {
    const checked = new Map<string, Checked>();
    for (const c of m.claims?.claims ?? []) {
      const check = CHECKS.find((k) => k.id === c.check && k.machine === m.name);
      if (!check) continue;
      const run = m.runs?.runs.find((r) => r.check === c.check);
      if (check.own) {
        const claims = [{ machine: m.name, original: false, claims: [c] }];
        if (run && run.basis === m.basis && judge(claims, [check], new Map([[check.id, recordedResult(run)]])).every((v) => v.problem === null)) checked.set(c.id, { by: 'recorded' });
        continue;
      }
      if (!codes.has(check.id)) codes.set(check.id, await codeHash(check));
      const runs = await proofOf(m.name, c, check, nodeEnv, kept, codes.get(check.id), hashes);
      if (runs) checked.set(c.id, { by: 'kept', runs });
    }
    out.push({ ...m, checked });
  }
  return out;
}

// Where a build records how it found each claim checked (checkedClaims), by the directory it built into: the store of
// kept runs grows while the tests run, so a check of a built site regenerates its pages from what the build found.
export const CHECKED_FILE = join(root, '.cache', 'site-checked.json');
export type CheckedRecord = { out: string; machines: Record<string, Record<string, Checked>> };

function writeCheckedClaims(out: string, machines: readonly MachineClaims[]): void {
  const record: CheckedRecord = { out, machines: Object.fromEntries(machines.map((m) => [m.name, Object.fromEntries(m.checked ?? [])])) };
  mkdirSync(dirname(CHECKED_FILE), { recursive: true });
  writeFileSync(CHECKED_FILE, JSON.stringify(record));
}

// The catalog of every machine that UGM could describe (web/site/catalog.ts).
export function readCatalog(): Catalog {
  return parseCatalog(JSON.parse(readFileSync(join(root, 'catalog.json'), 'utf8')));
}

// ----- served media ----------------------------------------------------------------------------------------------
// Each pinned file of a served medium is kept, once fetched and checked, in the gitignored .cache/served/<sha256>, and
// each upstream file it is taken from in .cache/fetch/<its address without https://>; neither is ever committed.

const servedCache = (sha: string) => join(root, '.cache', 'served', sha);

function writeAtomically(file: string, bytes: Uint8Array): void {
  mkdirSync(dirname(file), { recursive: true });
  const partial = `${file}.${process.pid}.partial`;
  writeFileSync(partial, bytes);
  renameSync(partial, file);
}

// The bytes of an upstream file, from the cache or from its publisher (seven tries within about a minute, since a publisher's
// server can be overloaded for a while), checked against its pin.
async function upstreamBytes(u: Upstream): Promise<Uint8Array> {
  const file = join(root, '.cache', 'fetch', u.url.replace(/^https?:\/\//, ''));
  const ok = (b: Uint8Array) => b.length === u.bytes && sha256(b) === u.sha256;
  if (existsSync(file)) {
    const b = new Uint8Array(readFileSync(file));
    if (ok(b)) return b;
  }
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 7; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 1000 * 2 ** (attempt - 1)));
    try {
      const res = await fetch(u.url);
      if (!res.ok) throw new Error(`${u.url}: HTTP ${res.status}`);
      const b = new Uint8Array(await res.arrayBuffer());
      if (!ok(b)) throw new Error(`${u.url} is not the file pinned (${u.bytes} bytes, SHA-256 ${u.sha256})`);
      writeAtomically(file, b);
      return b;
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError;
}

// One entry of a zip archive, stored or deflated, found through its central directory.
function zipEntry(data: Uint8Array, name: string): Uint8Array {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let end = data.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('not a zip archive');
  for (let at = v.getUint32(end + 16, true), n = v.getUint16(end + 10, true); n > 0; n--) {
    const method = v.getUint16(at + 10, true), packed = v.getUint32(at + 20, true), nameLength = v.getUint16(at + 28, true);
    const local = v.getUint32(at + 42, true);
    if (new TextDecoder().decode(data.subarray(at + 46, at + 46 + nameLength)) === name) {
      const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
      const raw = data.subarray(start, start + packed);
      if (method === 0) return raw.slice();
      if (method === 8) return new Uint8Array(inflateRawSync(raw));
      throw new Error(`${name} is packed by method ${method}`);
    }
    at += 46 + nameLength + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  throw new Error(`the archive holds no ${name}`);
}

// A zip archive of some files of a folder of a zip archive (setup.ts, Step).
function zipPart(data: Uint8Array, folder: string, files: string[]): Uint8Array {
  const all = zipNames(data).filter((n) => n.startsWith(`${folder}/`) && !n.endsWith('/')).map((n) => n.slice(folder.length + 1));
  const none = files.find((f) => !all.some((n) => n === f || (f.endsWith('/') && n.startsWith(f))));
  if (none !== undefined) throw new Error(`the archive's ${folder} holds no ${none}`);
  return zip(all.filter((n) => files.some((f) => n === f || (f.endsWith('/') && n.startsWith(f)))).sort().map((name) => ({ name, bytes: zipEntry(data, `${folder}/${name}`) })));
}

// The function that a module of this repository exports by a name.
function exported(module: string, name: string): (...given: Uint8Array[]) => Uint8Array {
  const f = (createRequire(import.meta.url)(join(root, module)) as Record<string, unknown>)[name];
  if (typeof f !== 'function') throw new Error(`${module} has no function ${name}`);
  return f as (...given: Uint8Array[]) => Uint8Array;
}

// The file that a step of a pinned file makes of the file before it (setup.ts, Step); upstream(id): an upstream file.
async function takeStep(bytes: Uint8Array, st: Step, upstream: (id: string) => Promise<Uint8Array>): Promise<Uint8Array> {
  if ('zip' in st) return zipEntry(bytes, st.zip);
  if ('gzip' in st) return new Uint8Array(gunzipSync(bytes));
  if ('bzip2' in st) return bunzip2(bytes);
  if ('iso' in st) return isoFile(bytes, st.iso);
  if ('fat' in st) {
    const f = readFile(bytes, st.fat);
    if (!f) throw new Error(`the disk image holds no ${st.fat}`);
    return f;
  }
  if ('range' in st) {
    const [offset, length] = st.range;
    if (offset + length > bytes.length) throw new Error(`the file has ${bytes.length} bytes, fewer than ${offset} + ${length}`);
    return bytes.slice(offset, offset + length);
  }
  if ('c_array' in st) return cArray(bytes, st.c_array);
  const other = async (from: string, steps: Step[]): Promise<Uint8Array> => {
    let b = await upstream(from);
    for (const s of steps) b = await takeStep(b, s, upstream);
    return b;
  };
  if ('append' in st) return new Uint8Array(Buffer.concat([bytes, await other(st.append, st.steps ?? [])]));
  if ('tar' in st) return tarFile(bytes, st.tar);
  if ('lzh' in st) return lzhFile(bytes, st.lzh);
  if ('part' in st) return zipPart(bytes, st.part.folder, st.part.files);
  if ('pack' in st) return zip([{ name: st.pack.name, bytes }, ...await Promise.all(st.pack.with.map(async (f) => ({ name: f.name, bytes: await other(f.from, f.steps) })))]);
  if ('code' in st) return exported(st.code.module, st.code.export)(bytes);
  return optionRom(bytes, st.option_rom);
}

// The bytes of a pinned file that UGM's site serves at `path`, or null when it does not serve that very file there.
async function siteBytes(path: string, p: Pinned): Promise<Uint8Array | null> {
  try {
    const res = await fetch(`${ORIGIN}/${APP}${path}`);
    const sent = new Uint8Array(await res.arrayBuffer());
    const b = compressedOnSite(p) ? new Uint8Array(gunzipSync(sent)) : sent;
    return res.ok && b.length === p.bytes && sha256(b) === p.sha256 ? b : null;
  } catch {
    return null;
  }
}

// The bytes of every pinned file of the served media of `setups`, by SHA-256: from the cache, or taken out of their
// upstream files, or, when a publisher gives an upstream file no longer, from UGM's site as it is. Throws when a file is not the one pinned, or when a medium's files do not meet its licences
// (servedProblems).
export async function servedBytes(setups: Setups): Promise<Map<string, Uint8Array>> {
  const out = new Map<string, Uint8Array>();
  const all = Object.values(setups.served).flatMap(pinnedFiles);
  const pathOf = new Map(Object.values(setups.served).flatMap((s) => pinnedFiles(s).map((p) => [p, `${s.dir}/${sitePath(p)}`])));
  const missing: Pinned[] = [];
  for (const p of all) {
    if (out.has(p.sha256)) continue;
    const b = existsSync(servedCache(p.sha256)) ? new Uint8Array(readFileSync(servedCache(p.sha256))) : null;
    if (b && b.length === p.bytes && sha256(b) === p.sha256) out.set(p.sha256, b);
    else missing.push(p);
  }
  // One upstream file at a time, each step's result kept while its upstream file's pinned files are taken.
  for (const from of new Set(missing.map((p) => p.from))) {
    let upstream: Uint8Array;
    try {
      upstream = await upstreamBytes(setups.upstream[from]);
    } catch (e) {
      for (const p of missing.filter((x) => x.from === from && !out.has(x.sha256))) {
        const b = await siteBytes(pathOf.get(p)!, p);
        if (!b) throw e;
        writeAtomically(servedCache(p.sha256), b);
        out.set(p.sha256, b);
      }
      continue;
    }
    const steps = new Map<string, Uint8Array>([['', upstream]]);
    for (const p of missing.filter((x) => x.from === from && !out.has(x.sha256))) {
      let key = '';
      for (const st of p.steps) {
        const next = `${key}\u0000${JSON.stringify(st)}`;
        if (!steps.has(next)) steps.set(next, await takeStep(steps.get(key)!, st, (id) => upstreamBytes(setups.upstream[id])));
        key = next;
      }
      const b = steps.get(key)!;
      if (b.length !== p.bytes || sha256(b) !== p.sha256) throw new Error(`${p.path}, taken from ${from}, has ${b.length} bytes and the SHA-256 ${sha256(b)}, and the file pinned has ${p.bytes} bytes and the SHA-256 ${p.sha256}`);
      writeAtomically(servedCache(p.sha256), b);
      out.set(p.sha256, b);
    }
  }
  const problems = Object.entries(setups.served).flatMap(([id, s]) => servedProblems(id, s, (p) => out.get(p.sha256) ?? null));
  if (problems.length > 0) throw new Error(`machines/${setups.machine}/setups.json:\n${problems.join('\n')}`);
  return out;
}

// The bytes of a served medium of a machine's setups, from the cache that the build fills (servedBytes).
export function servedMedium(setups: Setups, id: string): Uint8Array {
  const f = setups.served[id].file;
  const b = new Uint8Array(readFileSync(servedCache(f.sha256)));
  if (b.length !== f.bytes || sha256(b) !== f.sha256) throw new Error(`.cache/served holds no ${f.path} as pinned`);
  return b;
}

// Every file of the site's served/ directory, by its path from the app's directory: each pinned file, with its
// SHA-256, and each medium's module, with the SHA-256 of the medium whose bytes it holds (servedModule); compressed: by gzip.
export function servedSite(list: Machine[] = machines()): { path: string; sha256: string; module: boolean; compressed: boolean }[] {
  const out = new Map<string, { path: string; sha256: string; module: boolean; compressed: boolean }>();
  for (const m of list) {
    for (const s of Object.values(m.setups?.served ?? {})) {
      for (const p of pinnedFiles(s)) out.set(`${s.dir}/${p.path}`, { path: `${s.dir}/${sitePath(p)}`, sha256: p.sha256, module: false, compressed: compressedOnSite(p) });
      out.set(s.module, { path: s.module, sha256: s.file.sha256, module: true, compressed: compressedOnSite(s.file) });
    }
  }
  return [...out.values()];
}

// Builds the site into `out`, with the articles of `articlesDir`, and with the pictures of its games (pictures.ts) that are
// kept; with makePictures, those that are not are made first, which can take minutes.
export async function build(out = dist, articlesDir?: string, makePictures = false): Promise<void> {
  const given = siteInput(articlesDir); // first, so that an article that is not in the format stops the build
  const input = { ...given, machines: await checkedClaims(given.machines) };
  writeCheckedClaims(out, input.machines);
  rmSync(out, { recursive: true, force: true });
  const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');
  execFileSync(process.execPath, [tsc, '-p', join(root, 'tsconfig.web.json'), '--outDir', join(out, APP)], { stdio: 'inherit' });
  for (const [path, text] of machineModules()) {
    mkdirSync(dirname(join(out, APP, path)), { recursive: true });
    writeFileSync(join(out, APP, path), text);
  }
  const programs = compiledModules();
  mkdirSync(join(out, APP, 'compiled'));
  for (const [key, text] of programs) writeFileSync(join(out, APP, 'compiled', `${key}.js`), text);
  writeFileSync(join(out, APP, 'compiled', 'index.js'), compiledIndex(programs.keys()));
  const list = machines();
  const bytes = new Map<string, Uint8Array>();
  for (const m of list) if (m.setups) for (const [k, v] of await servedBytes(m.setups)) bytes.set(k, v);
  for (const f of servedSite(list)) {
    mkdirSync(dirname(join(out, APP, f.path)), { recursive: true });
    const b = f.compressed ? new Uint8Array(gzipSync(bytes.get(f.sha256)!)) : bytes.get(f.sha256)!;
    writeFileSync(join(out, APP, f.path), f.module ? servedModule(b) : b);
  }
  const pictures = await import('./pictures.ts');
  const shown = pictures.shownGames(list);
  if (makePictures) await pictures.makePictures(shown);
  const kept = shown.filter((s) => existsSync(pictures.keptPicture(s))).map((s) => ({ path: pictures.picturePath(s), bytes: new Uint8Array(readFileSync(pictures.keptPicture(s))) }));
  mkdirSync(join(out, APP, 'pictures'));
  for (const p of kept) {
    mkdirSync(dirname(join(out, APP, p.path)), { recursive: true });
    writeFileSync(join(out, APP, p.path), p.bytes);
  }
  const sizes = pictures.pictureSizes(kept);
  writeFileSync(join(out, APP, 'pictures', 'index.js'), pictures.pictureIndex(sizes));
  for (const { path, bytes } of pictures.iconFiles()) {
    mkdirSync(dirname(join(out, path)), { recursive: true });
    writeFileSync(join(out, path), bytes);
  }
  const version = versionOf(out, input.style);
  for (const [path, text] of sitePages({ ...input, pictures: sizes }, version)) {
    mkdirSync(dirname(join(out, path)), { recursive: true });
    writeFileSync(join(out, path), text);
  }
  writeFileSync(join(out, APP, 'files.json'), releaseFiles(out, version));
  const large = tooLarge(out);
  if (large.length > 0) throw new Error(large.join('\n'));
}

// The version of the site's scripts and style sheets, which their addresses hold (pages.ts, atVersion): it follows from the path
// and the bytes of every script of the app in the built site `dir`, and from the style sheet, so it changes when any of
// them does, and only then.
export function versionOf(dir: string, style: string): string {
  const all = createHash('sha256').update(`${style.length}\n${style}`);
  for (const f of readdirSync(join(dir, APP), { recursive: true }).map((x) => String(x).split(sep).join('/')).filter((x) => x.endsWith('.js')).sort()) {
    const bytes = readFileSync(join(dir, APP, f));
    all.update(`${f}\n${bytes.length}\n`).update(bytes);
  }
  return all.digest('hex').slice(0, 16);
}

// The list of the scripts and style sheets of the built site `dir` that the service worker keeps files by (offline-worker.ts, Files):
// each path from the site's root, with the start of the SHA-256 of its bytes. A module of one machine or game is in one
// of the directories OF_ONE.
const OF_ONE = ['machines', 'sources', 'setups', 'made', 'served', 'compiled'];
export function releaseFiles(dir: string, version: string): string {
  const short = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex').slice(0, 32);
  const of = (paths: string[]) => Object.fromEntries(paths.map((p) => [p, short(readFileSync(join(dir, p)))]));
  const scripts = readdirSync(join(dir, APP), { recursive: true }).map((x) => APP + String(x).split(sep).join('/')).filter((x) => x.endsWith('.js')).sort();
  const part = (p: string) => p !== `${APP}compiled/index.js` && OF_ONE.includes(p.split('/')[1]);
  return JSON.stringify({ version, headers: short(readFileSync(join(dir, '_headers'))), app: of(['style.css', ...scripts.filter((p) => !part(p))]), parts: of(scripts.filter(part)) });
}

// The files under a directory that Cloudflare Pages would refuse, so that the build fails and not the deployment.
export function tooLarge(dir: string, most = MAX_FILE): string[] {
  return readdirSync(dir, { recursive: true }).map(String).sort().flatMap((f) => {
    const s = statSync(join(dir, f));
    return s.isFile() && s.size > most ? [`${f} has ${s.size} bytes, and the site's host takes at most ${most} in one file`] : [];
  });
}

// Not awaited: pictures.ts, which the build loads, imports this module, and would wait for it to end.
if (process.argv[1] === fileURLToPath(import.meta.url)) void build(dist, undefined, process.argv[2] === 'pictures');
