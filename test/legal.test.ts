// Checks that the built site holds only what is built from the repository and the third-party media that machines'
// setups name as served, that it can send nothing anywhere, that every served file is the file pinned and comes with
// what its licence asks for (its licence's text, its notice, and, where the licence asks for it, its complete source),
// and that every dependency's licence permits its use. (Which content the repository itself may hold is one check of
// the core's: a machine's original content, declared by provenance.)
//
// Content that a person supplies never enters the build: the app keeps it in the browser.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { basename, dirname, join, relative, sep } from 'node:path';
import { checkedClaims, CHECKED_FILE, compiledIndex, compiledModules, dist as distDir, machines, machineModules, releaseFiles, servedSite, siteInput, versionOf, type CheckedRecord } from '../web/build.ts';
import { compressedOnSite, flat, LICENCES, servedModule, servedProblems, sitePath, type Pinned, type Served } from '../web/setup.ts';
import type { Derived } from '../web/listing.ts';
import { iconFiles, keptPicture, pictureIndex, picturePath, pictureSizes, shownGames } from '../web/pictures.ts';
import { blankFloppy, writeFile } from '../web/fat.ts';
import { sha256 } from '../src/sha256.ts';
import { APP, atVersion, declaredPolicy, POLICY_META, SCRIPTED, scriptedPolicy, sitePages, staticPolicy } from '../web/site/pages.ts';
import { ROOMS } from '../web/together.ts';
import { REPOSITORY } from '../web/issues.ts';
import { headerRules, headersFor } from '../web/serve.ts';
import { root } from './load.ts';
import { neverHeldIndex } from './fetched.ts';

const dist = join(root, 'dist');
const MAX_BYTES = 512 * 1024;
const MAX_ENCODED_RUN = 512; // characters in one unbroken run of base64 or hexadecimal digits
const MAX_NUMBER_LIST = 2048; // numbers in one list
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

// The reasons a built file could carry data that is not code built from the repository; empty when none.
function concerns(name: string, bytes: Uint8Array, most = MAX_BYTES): string[] {
  const out: string[] = [];
  if (bytes.length > most) out.push(`${bytes.length} bytes is larger than ${most}`);
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return [...out, 'not UTF-8 text'];
  }
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) out.push('holds control characters');
  const run = new RegExp(`[A-Za-z0-9+/=_-]{${MAX_ENCODED_RUN},}`).exec(text);
  if (run) out.push(`holds a run of ${run[0].length} encoded-data characters`);
  for (const list of text.matchAll(/[[{(]([^\][{}()]*)[\]})]/g)) {
    const numbers = list[1].match(/\b(0x[0-9a-f_]+|0b[01_]+|\d+'[dhb][0-9a-f_]+|\d+)\b/gi)?.length ?? 0;
    if (numbers > MAX_NUMBER_LIST) out.push(`holds a list of ${numbers} numbers`);
  }
  return out;
}

const fileConcerns = (base: string, path: string): string[] =>
  concerns(path, readFileSync(path)).map((c) => `${relative(base, path)}: ${c}`);

test('the checks of built files catch the shapes in which data travels', () => {
  const text = (s: string) => new TextEncoder().encode(s);
  const one = (name: string, bytes: Uint8Array) => {
    const c = concerns(name, bytes);
    assert.equal(c.length, 1, c.join('; '));
    return c[0];
  };
  assert.match(one('blob.ts', Uint8Array.from([0x4e, 0x45, 0x53, 0x1a, 0xff, 0xfe])), /not UTF-8/);
  assert.match(one('blob.ts', text('const a = "\u0000";')), /control/);
  assert.match(one('blob.ts', text(`const a = "${'QUJD'.repeat(200)}";`)), /encoded/);
  assert.match(one('big.ts', text('// x\n'.repeat(MAX_BYTES))), /larger/);
  const table = Array.from({ length: 4096 }, (_, i) => `0x${(i & 0xff).toString(16)}`).join(', ');
  assert.match(one('rom.ugm', text(`const ROM: u8[4096] = [${table}];`)), /numbers/);
  assert.deepEqual(concerns('square.ugm', readFileSync(join(root, 'machines/square/square.ugm'))), []);
});

// The modules that hold the descriptions of machines/, by their paths in the built site.
const DESCRIPTIONS = new Map([...machineModules()].map(([path, text]) => [`${APP}${path}`, text]));
const isDescription = (f: string) => DESCRIPTIONS.has(relative(dist, f).split(sep).join('/'));

// The types of a PNG image's chunks, in order, which must fill the file to its end.
function pngChunks(b: Uint8Array): string[] {
  assert.deepEqual([...b.slice(0, 8)], [0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]);
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const out: string[] = [];
  let at = 8;
  for (; at < b.length; at += 12 + v.getUint32(at)) out.push(String.fromCharCode(...b.slice(at + 4, at + 8)));
  assert.equal(at, b.length);
  return out;
}

const served = servedSite();
const isServed = (f: string) => served.some((g) => `${APP}${g.path}` === relative(dist, f).split(sep).join('/'));
// The pictures of the games that the library shows (web/pictures.ts). A build holds those that were made before it, so the
// site may hold any of them.
const pictures = new Map(shownGames(machines()).map((s) => [`${APP}${picturePath(s)}`, s]));
const isPicture = (f: string) => pictures.has(relative(dist, f).split(sep).join('/'));
// The icons of the app, by which a browser installs it.
const icons = new Map(iconFiles().map(({ path, bytes }) => [path, bytes]));
const isIcon = (f: string) => icons.has(relative(dist, f).split(sep).join('/'));

test('the built site holds exactly the files built from the repository, the served media, and pictures of its games', async () => {
  const built = files(dist).map((f) => relative(dist, f).split(sep).join('/')).sort();
  const programs = compiledModules();
  // The claims as the build found them checked, each of which is checked now too: the store of kept runs only grows.
  const record = JSON.parse(readFileSync(CHECKED_FILE, 'utf8')) as CheckedRecord;
  assert.equal(record.out, distDir, `${CHECKED_FILE} records a build into another directory`);
  const now = await checkedClaims(siteInput().machines);
  for (const m of now) for (const id of Object.keys(record.machines[m.name] ?? {})) assert.ok(m.checked?.has(id), `the build found ${m.name}'s claim ${id} checked, and it is not checked now`);
  const version = versionOf(dist, readFileSync(join(root, 'web/style.css'), 'utf8'));
  const pictured = built.filter((f) => pictures.has(f)).map((f) => ({ file: f, path: f.slice(APP.length), bytes: new Uint8Array(readFileSync(join(dist, f))) }));
  const pages = sitePages({ ...siteInput(), pictures: pictureSizes(pictured), machines: now.map((m) => ({ ...m, checked: new Map(Object.entries(record.machines[m.name] ?? {})) })) }, version);
  const sources = ['src', 'web'].flatMap((d) => files(join(root, d)).map((f) => relative(root, f)));
  // The browser's code: every TypeScript file of src/ and web/ except those that tsconfig.web.json leaves out of it.
  const notBrowser = (JSON.parse(readFileSync(join(root, 'tsconfig.web.json'), 'utf8')) as { exclude: string[] }).exclude;
  const browserCode = (f: string) => f.endsWith('.ts') && !notBrowser.some((x) => f === x || f.startsWith(`${x}/`));
  const expected = [
    ...pages.keys(),
    ...DESCRIPTIONS.keys(),
    ...sources.filter(browserCode).map((f) => `${APP}${f.replace(/\.ts$/, '.js')}`),
    `${APP}compiled/index.js`,
    ...[...programs.keys()].map((k) => `${APP}compiled/${k}.js`),
    ...served.map((f) => `${APP}${f.path}`),
    `${APP}pictures/index.js`,
    `${APP}files.json`,
    ...icons.keys(),
    ...built.filter((f) => pictures.has(f)),
  ].sort();
  assert.deepEqual(built, expected);
  // Each picture is a PNG image that holds nothing besides, the one that is kept where one is, and index.js names them.
  for (const { file, bytes } of pictured) {
    assert.deepEqual(pngChunks(bytes).filter((c) => c !== 'PLTE'), ['IHDR', 'pHYs', 'IDAT', 'IEND'], file);
    const kept = keptPicture(pictures.get(file)!);
    if (existsSync(kept)) assert.equal(sha256(bytes), sha256(new Uint8Array(readFileSync(kept))), file);
  }
  assert.equal(readFileSync(join(dist, APP, 'pictures/index.js'), 'utf8'), pictureIndex(pictureSizes(pictured)));
  // The list of the release's files is what the build makes of them, and the app's icons are the logo as it draws it.
  assert.equal(readFileSync(join(dist, APP, 'files.json'), 'utf8'), releaseFiles(dist, version));
  for (const [path, bytes] of icons) assert.equal(sha256(new Uint8Array(readFileSync(join(dist, path)))), sha256(bytes), path);
  // served/ holds exactly the pinned files of the served media, and each medium's module holds exactly its bytes.
  for (const f of served) {
    const bytes = readFileSync(join(dist, APP, f.path));
    if (f.module) assert.equal(bytes.toString('utf8'), servedModule(readFileSync(join(dist, APP, served.find((g) => !g.module && g.sha256 === f.sha256)!.path))), f.path);
    else assert.equal(sha256(f.compressed ? gunzipSync(bytes) : bytes), f.sha256, f.path);
  }
  // The pages, the feed, the style sheet, _headers and _redirects are exactly what web/site/pages.ts generates from the
  // repository; the app's page is web/index.html with the site's navigation, and its script and style sheet at their addresses of
  // the version, and nothing else added.
  for (const [path, text] of pages) assert.equal(readFileSync(join(dist, path), 'utf8'), text, path);
  assert.equal(readFileSync(join(dist, 'style.css'), 'utf8'), readFileSync(join(root, 'web/style.css'), 'utf8'));
  const app = atVersion(readFileSync(join(root, 'web/index.html'), 'utf8'), version).split('<!-- site navigation -->');
  assert.equal(app.length, 2);
  const page = readFileSync(join(dist, APP, 'index.html'), 'utf8');
  assert.ok(page.startsWith(app[0]) && page.endsWith(app[1]));
  assert.match(page.slice(app[0].length, page.length - app[1].length), /^<header class="nav">[^]*<\/header>$/);
  assert.ok(!/<script/.test(page.slice(app[0].length, page.length - app[1].length)));
  // The modules of the descriptions hold those of machines/ and nothing else.
  for (const [path, text] of DESCRIPTIONS) assert.ok(readFileSync(join(dist, path), 'utf8') === text, path);
  // compiled/ holds exactly the compiled tier's programs generated from those descriptions.
  for (const [key, text] of programs) assert.equal(readFileSync(join(dist, APP, 'compiled', `${key}.js`), 'utf8'), text);
  assert.equal(readFileSync(join(dist, APP, 'compiled', 'index.js'), 'utf8'), compiledIndex(programs.keys()));
  // The modules of the descriptions are exempt: they equal those built from the repository, whose files the check above admits; and
  // so are the served files, each of which the check above holds to the file pinned or the module of its bytes, and the
  // pictures. A program of compiled/, which the check above holds to the one generated from those files, may be longer than
  // they are, so its length alone is no concern.
  const isProgram = (f: string) => programs.has(basename(f, '.js')) && dirname(f) === join(dist, APP, 'compiled');
  const found = files(dist).filter((f) => !isDescription(f) && !isServed(f) && !isPicture(f) && !isIcon(f))
    .flatMap((f) => (isProgram(f) ? concerns(f, readFileSync(f), Infinity).map((c) => `${relative(dist, f)}: ${c}`) : fileConcerns(dist, f)));
  assert.deepEqual(found, []);
});

test('the built site holds no part of a file that checks fetch and the project never holds (NEVER_HELD, test/fetched.ts)', async () => {
  const held = await neverHeldIndex();
  const found = files(dist).flatMap((f) => { const part = held(readFileSync(f)); return part ? [`${relative(dist, f)} holds ${part}`] : []; });
  assert.deepEqual(found, []);
});

test('the built site can send nothing anywhere but to UGM\'s rooms service, and only from the app', () => {
  // The app's policy, the single source of every policy of the site.
  const app = declaredPolicy(readFileSync(join(root, 'web/index.html'), 'utf8'));
  // Exactly this policy: nothing may be fetched or sent (connect-src, form-action) but a WebSocket to the rooms service,
  // which the app opens only to play together (web/together.ts), and scripts come only from the site itself.
  // 'wasm-unsafe-eval' lets the page's own scripts compile WebAssembly (the WebAssembly tier, src/wasm.ts); it admits no
  // other evaluation of code.
  assert.equal(app, "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; style-src 'self'; img-src 'self'; manifest-src 'self'; connect-src wss://ugm-rooms.daventry.io; media-src 'none'; object-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'");
  assert.ok(ROOMS.startsWith('wss://ugm-rooms.daventry.io/'));
  const scriptless = staticPolicy(app);
  assert.match(scriptless, /(^|; )script-src 'none'(;|$)/);
  assert.match(scriptless, /(^|; )worker-src 'none'(;|$)/);
  assert.match(scriptless, /(^|; )connect-src 'none'(;|$)/);
  // The policy of the pages that run their own script: scripts from the site only, no worker, and the rest as strict as
  // the app's.
  const scripted = scriptedPolicy(app);
  assert.equal(scripted, scriptless.replace("script-src 'none'", "script-src 'self'"));
  // Every path of the site gets one policy from _headers: the app's for the app and everything it loads (a worker
  // takes its policy from its own response), the scripted one for the pages of SCRIPTED, the scriptless one for the
  // rest. Each page declares the same policy. The service worker alone may load files, from the site's own origin and from
  // nowhere else, which every page may do too, by its scripts, style sheets and images.
  const rules = headerRules(readFileSync(join(dist, '_headers'), 'utf8'));
  const OFFLINE = `${APP}web/offline-worker.js`;
  const url = (f: string) => `/${relative(dist, f).split(sep).join('/')}`.replace(/(^|\/)index\.html$/, '$1');
  for (const f of files(dist).filter((f) => !relative(dist, f).startsWith('_'))) {
    const inApp = relative(dist, f).startsWith(APP);
    const isScripted = SCRIPTED.includes(relative(dist, f).split(sep)[0]);
    const policy: string = url(f) === `/${OFFLINE}` ? scriptless.replace("connect-src 'none'", "connect-src 'self'") : inApp ? app : isScripted ? scripted : scriptless;
    const headers = headersFor(rules, url(f));
    assert.equal(headers['content-security-policy'], policy, url(f));
    assert.equal(headers['x-content-type-options'], 'nosniff', url(f));
    assert.equal(headers['referrer-policy'], 'no-referrer', url(f));
    // A proxy may not rewrite a response, so nothing can add a script that the policy would then have to block. Scripts,
    // style sheets and the list of them may be, so that they are sent compressed: a page takes them from this site alone, over HTTPS.
    if (/\.(js|css|json)$/.test(f)) assert.doesNotMatch(headers['cache-control'] ?? '', /no-transform/, url(f));
    else assert.match(headers['cache-control'] ?? '', /(^|, )no-transform(,|$)/, url(f));
    if (f.endsWith('.html')) {
      const html = readFileSync(f, 'utf8');
      assert.equal(declaredPolicy(html), policy, url(f));
      // In a page, an absolute URL appears only as the target of a link that the person follows.
      for (const tag of html.matchAll(/<[^>]*>/g)) {
        if (/\b(https?|wss?):\/\//i.test(tag[0]) && !POLICY_META.test(tag[0])) assert.match(tag[0], /^<a href="https?:\/\/[^"]*"[^<>]*>$/, `${url(f)}: ${tag[0]}`);
      }
      // A scripted page loads exactly one script, a module of the app's own code; every other page outside the app
      // loads none.
      const scripts = [...html.matchAll(/<script\b[^>]*>/gi)].map((t) => t[0]);
      if (isScripted) {
        assert.equal(scripts.length, 1, url(f));
        assert.match(scripts[0], new RegExp(`^<script type="module" src="/at/[0-9a-f]{16}/${APP}web/[a-z]+\\.js">$`), url(f));
      } else if (!inApp) assert.deepEqual(scripts, [], url(f));
    }
  }
  // The worker takes no policy from the page, so no script may use any way of reaching the network, nor hold an address
  // on it, but three. The repository's address, in web/issues.js, from which the scripts make links to its issue forms
  // that a person follows (web/issues.ts). And web/together.js, the page's part of playing together, which holds the
  // rooms service's address and nothing else, and reaches the network only by a WebSocket to it and by WebRTC
  // connections to the browsers it introduces. And web/offline-worker.js, which loads the site's files, as its policy above
  // confines it to, by no other way than fetch, never with a body or a method of its own, and holds no address.
  const network = /\bfetch\s*\(|\bXMLHttpRequest\b|\bWebSocket\b|\bWebTransport\b|\bEventSource\b|\bsendBeacon\b|\bRTCPeerConnection\b|\bimportScripts\b|\bhttps?:\/\/|\bwss?:\/\//;
  const ISSUES = `${APP}web/issues.js`;
  const addresses = [...readFileSync(join(dist, ISSUES), 'utf8').matchAll(/\b(https?|wss?):\/\/[^'"`\s]*/g)].map((a) => a[0]);
  assert.deepEqual(addresses, [REPOSITORY]);
  const TOGETHER = `${APP}web/together.js`;
  const together = readFileSync(join(dist, TOGETHER), 'utf8');
  assert.deepEqual([...together.matchAll(/\b(https?|wss?):\/\/[^'"`\s]*/g)].map((a) => a[0]), [ROOMS]);
  assert.deepEqual([...new Set([...together.matchAll(/\b(fetch\s*\(|XMLHttpRequest|WebSocket|WebTransport|EventSource|sendBeacon|RTCPeerConnection|importScripts)/g)].map((a) => a[0]))].sort(), ['RTCPeerConnection', 'WebSocket']);
  const offline = readFileSync(join(dist, OFFLINE), 'utf8');
  assert.deepEqual([...new Set([...offline.matchAll(new RegExp(network, 'g'))].map((a) => a[0]))], ['fetch(']);
  assert.doesNotMatch(offline, /\b(method|body)\s*:/);
  const withoutRepository = (f: string) => { const t = readFileSync(f, 'utf8'); return relative(dist, f).split(sep).join('/') === ISSUES ? t.replace(`'${REPOSITORY}'`, "''") : t; };
  // The modules of the descriptions are exempt: the check above holds them to exactly the descriptions' texts; and so
  // are the modules of served media, each held to exactly one exported string of base64.
  const code = files(dist).filter((f) => f.endsWith('.js') && !isDescription(f) && relative(dist, f).split(sep).join('/') !== TOGETHER && relative(dist, f).split(sep).join('/') !== OFFLINE && !isServed(f));
  assert.ok(code.length > 0);
  const found = code.filter((f) => network.test(withoutRepository(f))).map((f) => relative(dist, f));
  assert.deepEqual(found, []);
  // Besides scripts and pages, the site holds _headers and _redirects, its icon, what a browser installs it by, the list of its scripts, the feed (which no page loads), its style sheet, the
  // pictures of its games, and the served files, which a person downloads by following a link.
  assert.deepEqual(files(dist).filter((f) => !/\.(js|html)$/.test(f) && !isServed(f) && !isPicture(f) && !isIcon(f)).map((f) => relative(dist, f)).sort(), ['_headers', '_redirects', 'favicon.svg', 'feed.xml', 'manifest.webmanifest', 'play/files.json', 'style.css']);
  // The icon is an image and nothing more.
  assert.ok(!/<script|<style|<foreignObject|\bon[a-z]+=|href=/i.test(readFileSync(join(dist, 'favicon.svg'), 'utf8')));
});

test('every dependency has a licence that permits its use', () => {
  const PERMISSIVE = new Set(['MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', '0BSD', 'MIT OR Apache-2.0']);
  const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')) as { packages: Record<string, { license?: string }> };
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { dependencies?: object };
  assert.equal(pkg.dependencies, undefined, 'the site ships no third-party code');
  const bad = Object.entries(lock.packages).filter(([, p]) => !PERMISSIVE.has(p.license ?? '')).map(([k, p]) => `${k || 'ugm'}: ${p.license}`);
  assert.deepEqual(bad, []);
});

test('every served medium on the site is the file pinned, and comes with its licence, its notice and its source as its licences ask', () => {
  let count = 0;
  for (const m of machines()) {
    for (const [id, s] of Object.entries(m.setups?.served ?? {})) {
      count++;
      const read = (p: Pinned) => { try { const b = readFileSync(join(dist, APP, s.dir, sitePath(p))); return new Uint8Array(compressedOnSite(p) ? gunzipSync(b) : b); } catch { return null; } };
      assert.deepEqual(servedProblems(id, s, read), [], `${m.name}: ${id}`);
      for (const p of s.parts) assert.ok(p.notice.length > 0 && p.licenceFiles.length > 0, `${id}: ${p.name}`);
    }
  }
  assert.ok(count > 0);
});

test('the rule of served media rejects a file not pinned, a licence UGM does not know, a missing licence text or source, and files of a disk that not exactly one part holds', () => {
  const enc = (t: string) => new TextEncoder().encode(t);
  const gpl = enc('GNU GENERAL PUBLIC LICENSE\n   Version 2, June 1991\n...');
  const mit = enc('Permission is hereby granted, free of charge, ... The above copyright notice and this permission notice shall be included ...');
  let disk = blankFloppy(737280);
  disk = writeFile(writeFile(disk, 'KERNEL.SYS', enc('k')), 'BIN/TOOL.COM', enc('t'));
  const files = new Map<string, Uint8Array>([['disk.img', disk], ['GPL.txt', gpl], ['MIT.txt', mit], ['src.zip', enc('source')]]);
  const pin = (path: string): Pinned => ({ path, from: 'u', steps: [], bytes: files.get(path)!.length, sha256: sha256(files.get(path)!) });
  const part = (over: Partial<Served['parts'][number]>): Served['parts'][number] =>
    ({ name: 'kernel', licence: 'GPL-2.0-or-later', notice: 'n', licenceFiles: [pin('GPL.txt')], source: [pin('src.zip')], holds: ['KERNEL.SYS'], bootSector: true, ...over });
  const medium = (parts: Served['parts']): Served => ({ name: 'm', about: 'm', file: pin('disk.img'), parts, dir: 'd', module: 'd.js' });
  const tool = part({ name: 'tool', licence: 'MIT', licenceFiles: [pin('MIT.txt')], source: [], holds: ['BIN/TOOL.COM'], bootSector: false });
  const read = (p: Pinned) => files.get(p.path) ?? null;
  assert.deepEqual(servedProblems('m', medium([part({}), tool]), read), []);
  assert.deepEqual(servedProblems('m', medium([part({}), tool]), (p) => (p.path === 'src.zip' ? enc('other') : read(p))), ['served m: src.zip is not the file pinned (6 bytes, SHA-256 ' + sha256(enc('source')) + ')']);
  assert.deepEqual(servedProblems('m', medium([part({}), tool]), (p) => (p.path === 'MIT.txt' ? null : read(p))), ['served m: MIT.txt is missing', 'served m: tool: no licence file holds the text of the MIT License']);
  assert.deepEqual(servedProblems('m', medium([part({ source: [] }), tool]), read), ['served m: kernel: the GNU General Public License, version 2 or any later version asks for its source, and none is given']);
  assert.deepEqual(servedProblems('m', medium([part({ licenceFiles: [pin('MIT.txt')] }), tool]), read), ['served m: kernel: no licence file holds the text of the GNU General Public License, version 2 or any later version']);
  assert.deepEqual(servedProblems('m', medium([part({ licence: 'Proprietary' }), tool]), read), ['served m: kernel: UGM knows no licence "Proprietary"']);
  assert.deepEqual(servedProblems('m', medium([part({})]), read), ['served m: BIN/TOOL.COM is held by 0 parts, not 1']);
  assert.deepEqual(servedProblems('m', medium([part({ holds: ['KERNEL.SYS', 'BIN/TOOL.COM', 'GONE.SYS'] }), tool]), read), ['served m: BIN/TOOL.COM is held by 2 parts, not 1', 'served m: a part holds GONE.SYS, which the disk does not']);
  assert.deepEqual(servedProblems('m', medium([part({ bootSector: false }), tool]), read), ['served m: not exactly one part holds the boot sector']);
});

// The reasons a machine's attribution of the works its descriptions derive from falls short; empty when none. A
// description's comments that say "derived from" or name a licence UGM knows cite a third-party work, and then the
// machine's about.json lists the work in derivedFrom, under every licence the comments name. Each entry's licence is
// one UGM knows, and its licence text is a file under licences/ that holds that licence's text.
function derivedProblems(machine: string, comments: string, derived: Derived[], read: (path: string) => string | null): string[] {
  const out: string[] = [];
  const named = Object.keys(LICENCES).filter((id) => new RegExp(`(^|[^\\w-])${id.replace(/[.+]/g, '\\$&')}($|[^\\w-])`).test(comments));
  if ((/\bderived from\b/i.test(comments) || named.length > 0) && derived.length === 0) out.push(`${machine}: its descriptions cite a third-party work, and its about.json has no derivedFrom entry`);
  for (const id of named) if (derived.length > 0 && !derived.some((d) => d.licence === id)) out.push(`${machine}: its descriptions name ${id}, and no derivedFrom entry is under it`);
  for (const d of derived) {
    const licence = LICENCES[d.licence];
    if (!licence) { out.push(`${machine}: ${d.name}: UGM knows no licence "${d.licence}"`); continue; }
    const text = d.licenceText.startsWith('licences/') ? read(d.licenceText) : null;
    if (text === null) out.push(`${machine}: ${d.name}: ${d.licenceText} is not a file under licences/`);
    else if (!licence.phrases.every((p) => flat(text).includes(flat(p)))) out.push(`${machine}: ${d.name}: ${d.licenceText} does not hold the text of ${licence.name}`);
  }
  return out;
}

const readRepository = (path: string) => (existsSync(join(root, path)) ? readFileSync(join(root, path), 'utf8') : null);

test('every machine whose descriptions derive from a third-party work lists it, with a licence UGM knows and its licence text', () => {
  const dir = join(root, 'machines');
  const problems: string[] = [];
  let entries = 0;
  for (const m of readdirSync(dir).filter((d) => existsSync(join(dir, d, 'about.json'))).sort()) {
    const comments = readdirSync(join(dir, m)).filter((f) => f.endsWith('.ugm')).sort()
      .flatMap((f) => readFileSync(join(dir, m, f), 'utf8').split('\n').filter((l) => l.trimStart().startsWith('//'))).join('\n');
    const derived = (JSON.parse(readFileSync(join(dir, m, 'about.json'), 'utf8')) as { derivedFrom?: Derived[] }).derivedFrom ?? [];
    entries += derived.length;
    problems.push(...derivedProblems(m, comments, derived, readRepository));
  }
  assert.deepEqual(problems, []);
  assert.ok(entries > 0);
});

test('the rule of derived works rejects a citation without an entry, a licence named without an entry under it, a licence UGM does not know, and a missing or wrong licence text', () => {
  const mit = 'Permission is hereby granted, free of charge, ... The above copyright notice and this permission notice shall be included ...';
  const read = (p: string) => ({ 'licences/x-MIT.txt': mit, 'licences/x-other.txt': 'other' } as Record<string, string>)[p] ?? null;
  const entry = (over: Partial<Derived>): Derived => ({ name: 'X', url: 'u', revision: 'r', licence: 'MIT', notice: 'n', licenceText: 'licences/x-MIT.txt', ...over });
  assert.deepEqual(derivedProblems('m', '// Derived from X (MIT, revision r)', [entry({})], read), []);
  assert.deepEqual(derivedProblems('m', '// An original description.', [], read), []);
  assert.deepEqual(derivedProblems('m', '// Derived from X.', [], read), ['m: its descriptions cite a third-party work, and its about.json has no derivedFrom entry']);
  assert.deepEqual(derivedProblems('m', '// From X (BSD-3-Clause).', [], read), ['m: its descriptions cite a third-party work, and its about.json has no derivedFrom entry']);
  assert.deepEqual(derivedProblems('m', '// Derived from X (MIT) and Y (BSD-3-Clause).', [entry({})], read), ['m: its descriptions name BSD-3-Clause, and no derivedFrom entry is under it']);
  assert.deepEqual(derivedProblems('m', '// Derived from X.', [entry({ licence: 'Proprietary' })], read), ['m: X: UGM knows no licence "Proprietary"']);
  assert.deepEqual(derivedProblems('m', '// Derived from X.', [entry({ licenceText: 'licences/gone.txt' })], read), ['m: X: licences/gone.txt is not a file under licences/']);
  assert.deepEqual(derivedProblems('m', '// Derived from X.', [entry({ licenceText: 'machines/m/x-MIT.txt' })], read), ['m: X: machines/m/x-MIT.txt is not a file under licences/']);
  assert.deepEqual(derivedProblems('m', '// Derived from X.', [entry({ licenceText: 'licences/x-other.txt' })], read), ['m: X: licences/x-other.txt does not hold the text of the MIT License']);
});

// The Game Boy's boot program leaves its own ® tile in VRAM, and those bytes are Nintendo's: machines/dmg places in
// power-on VRAM only tile data that it unpacks from the cartridge's header. So with a cartridge whose header logo is
// all zero, VRAM's tile data (0x8000-0x97FF, in each bank) holds nothing but zero after power-on, on the DMG and on the
// CGB (whose boot program here is the description's own).
test('the Game Boy\'s power-on tile data holds only what comes from the cartridge', async () => {
  const { elaborate } = await import('../src/elaborate.ts');
  const { Session } = await import('../src/host.ts');
  const { compiled } = await import('../src/compile.ts');
  const { FILES } = await import('../checks/game-boy-test-roms.ts');
  const rom = new Uint8Array(0x8000);
  rom.set([0x18, 0xfe], 0x100); // jr -2 at the entry point
  for (const model of ['dmg', 'cgb']) {
    const s = new Session(elaborate(FILES.map((f) => ({ file: f, text: readFileSync(join(root, f), 'utf8') })), model), compiled);
    s.load('cartridge', rom);
    s.run(2 * 70224);
    const vram = s.machine.memSlot('board.ppu.vram');
    const tileData = Array.from({ length: 0x1800 }, (_, i) => i).flatMap((i) => (model === 'cgb' ? [i, 0x2000 + i] : [i]));
    const nonzero = tileData.filter((i) => s.machine.memValue(vram, i) !== 0n);
    assert.deepEqual(nonzero.slice(0, 8), [], `${model}: tile data is not zero at ${nonzero.length} addresses`);
  }
});
