// Checks that neither the repository nor the built site can carry a game, firmware, key, or other third-party
// content, that the site can send nothing anywhere, and that every dependency's licence permits its use.
//
// Content that a person supplies never enters the repository or the build: the app keeps it in the browser.
// The repository holds content only by provenance: a machine directory (machines/<m>/) holds its .ugm sources,
// claims.json and lenses.json, and any other file in it is content, which is allowed only when claims.json says
// the machine is original and lenses.json names the file as the content of one of the root's storages
// (declaredContent in web/build.ts). Every other file is source text of a reasonable size with no embedded blob
// of data, and the built site holds exactly the files built from the repository.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { compiledIndex, compiledModules, declaredContent, machines, machinesModule } from '../web/build.ts';
import { root } from './load.ts';

const dist = join(root, 'dist');
const MAX_BYTES = 512 * 1024;
const MAX_ENCODED_RUN = 512; // characters in one unbroken run of base64 or hexadecimal digits
const MAX_NUMBER_LIST = 2048; // numbers in one list
// Extensions of files that hold games, disk or tape images, firmware, or archives that could contain them.
const CONTENT_EXTENSIONS = new Set([
  '7z', 'a26', 'a52', 'a78', 'adf', 'atr', 'bin', 'cab', 'cas', 'cdi', 'chd', 'col', 'crt', 'cso', 'cue', 'd64',
  'd71', 'd81', 'dmg', 'dsk', 'fds', 'g64', 'gb', 'gba', 'gbc', 'gcm', 'gen', 'gg', 'gz', 'hex', 'img', 'int',
  'ipf', 'iso', 'jag', 'lnx', 'lzh', 'mdf', 'n64', 'nds', 'nes', 'ngc', 'ngp', 'nsp', 'pak', 'pbp', 'pce', 'prg',
  'rar', 'rom', 'rvz', 'sav', 'sfc', 'sg', 'smc', 'sms', 'srm', 'st', 'sna', 't64', 'tap', 'tar', 'tgz', 'tzx',
  'v64', 'vb', 'vec', 'wad', 'wbfs', 'ws', 'wsc', 'xci', 'xz', 'z64', 'z80', 'zip', 'zst',
]);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

// The reasons a file could carry content that is not source text written for this project; empty when none.
function concerns(name: string, bytes: Uint8Array): string[] {
  const out: string[] = [];
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : '';
  if (CONTENT_EXTENSIONS.has(ext)) out.push(`.${ext} is a content file extension`);
  if (bytes.length > MAX_BYTES) out.push(`${bytes.length} bytes is larger than ${MAX_BYTES}`);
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

const isDescriptionFile = (name: string) => name.endsWith('.ugm') || name === 'claims.json' || name === 'lenses.json';

// The reasons a file of the repository (by its path from the repository root) must not be there; `declared` holds
// the paths of the original content that machine directories declare.
function repositoryConcerns(path: string, bytes: Uint8Array, declared: Set<string>): string[] {
  if (declared.has(path)) return bytes.length > MAX_BYTES ? [`${bytes.length} bytes is larger than ${MAX_BYTES}`] : [];
  const parts = path.split('/');
  if (parts[0] === 'machines' && !(parts.length === 3 && isDescriptionFile(parts[2]))) {
    return ['content that no original machine declares in its lenses.json'];
  }
  return concerns(path, bytes);
}

// The paths of the content that original machines declare, and the declared paths that do not exist.
function declaredPaths(): { declared: Set<string>; missing: string[] } {
  const declared = new Set<string>();
  const missing: string[] = [];
  for (const m of machines()) {
    const d = declaredContent(join(root, 'machines', m.name), m.sources);
    for (const file of Object.values(d?.files ?? {})) {
      const path = `machines/${m.name}/${file}`;
      if (existsSync(join(root, path))) declared.add(path);
      else missing.push(path);
    }
  }
  return { declared, missing };
}

test('the content checks catch the shapes in which content travels', () => {
  const text = (s: string) => new TextEncoder().encode(s);
  const one = (name: string, bytes: Uint8Array) => {
    const c = concerns(name, bytes);
    assert.equal(c.length, 1, c.join('; '));
    return c[0];
  };
  assert.match(one('game.nes', text('x')), /extension/);
  assert.match(one('blob.ts', Uint8Array.from([0x4e, 0x45, 0x53, 0x1a, 0xff, 0xfe])), /not UTF-8/);
  assert.match(one('blob.ts', text('const a = "\u0000";')), /control/);
  assert.match(one('blob.ts', text(`const a = "${'QUJD'.repeat(200)}";`)), /encoded/);
  assert.match(one('big.ts', text('// x\n'.repeat(MAX_BYTES))), /larger/);
  const table = Array.from({ length: 4096 }, (_, i) => `0x${(i & 0xff).toString(16)}`).join(', ');
  assert.match(one('rom.ugm', text(`const ROM: u8[4096] = [${table}];`)), /numbers/);
  assert.deepEqual(concerns('square.ugm', readFileSync(join(root, 'machines/square/square.ugm'))), []);

  // In a machine directory, only declared original content is allowed, whatever its name or bytes.
  const declared = new Set(['machines/x/cart.bin']);
  const bytes = Uint8Array.from([0, 1, 2, 0xff]);
  assert.deepEqual(repositoryConcerns('machines/x/cart.bin', bytes, declared), []);
  assert.match(repositoryConcerns('machines/x/game.bin', bytes, declared).join(), /no original machine declares/);
  assert.match(repositoryConcerns('machines/x/notes.txt', text('x'), declared).join(), /no original machine declares/);
  assert.match(repositoryConcerns('machines/x/sub/cart.bin', bytes, declared).join(), /no original machine declares/);
  assert.match(repositoryConcerns('assets/cart.bin', bytes, declared).join(), /extension/);
  assert.deepEqual(repositoryConcerns('machines/x/x.ugm', text('component x { reg r: u1; }'), declared), []);
});

test('the repository holds content only where it is original and declared', () => {
  // The files git holds or would add: everything except what .gitignore excludes (dependencies, the build, caches).
  const listed = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' });
  const paths = listed.split('\0').filter((f) => f !== '' && existsSync(join(root, f)));
  assert.ok(paths.includes('README.md'));
  const { declared, missing } = declaredPaths();
  assert.deepEqual(missing, [], 'lenses.json names content that does not exist');
  const found = paths.flatMap((f) => repositoryConcerns(f, readFileSync(join(root, f)), declared).map((c) => `${f}: ${c}`));
  assert.deepEqual(found, []);
});

test('the built site holds exactly the files built from the repository', () => {
  const built = files(dist).map((f) => relative(dist, f)).sort();
  const programs = compiledModules();
  const sources = ['src', 'web'].flatMap((d) => files(join(root, d)).map((f) => relative(root, f)));
  const expected = [
    'index.html',
    'machines.js',
    'web/style.css',
    ...sources.filter((f) => f.endsWith('.ts') && !['web/build.ts', 'web/serve.ts'].includes(f)).map((f) => f.replace(/\.ts$/, '.js')),
    'compiled/index.js',
    ...[...programs.keys()].map((k) => `compiled/${k}.js`),
  ].sort();
  assert.deepEqual(built, expected);
  assert.equal(readFileSync(join(dist, 'index.html'), 'utf8'), readFileSync(join(root, 'web/index.html'), 'utf8'));
  assert.equal(readFileSync(join(dist, 'web/style.css'), 'utf8'), readFileSync(join(root, 'web/style.css'), 'utf8'));
  // machines.js holds the descriptions of machines/ and nothing else.
  assert.equal(readFileSync(join(dist, 'machines.js'), 'utf8'), machinesModule());
  // compiled/ holds exactly the compiled tier's programs generated from those descriptions.
  for (const [key, text] of programs) assert.equal(readFileSync(join(dist, 'compiled', `${key}.js`), 'utf8'), text);
  assert.equal(readFileSync(join(dist, 'compiled', 'index.js'), 'utf8'), compiledIndex(programs.keys()));
  // machines.js is exempt: it equals the module built from the repository, whose files the check above admits.
  const found = files(dist).filter((f) => relative(dist, f) !== 'machines.js').flatMap((f) => fileConcerns(dist, f));
  assert.deepEqual(found, []);
});

test('the built site can send nothing anywhere', () => {
  const html = readFileSync(join(dist, 'index.html'), 'utf8');
  const csp = /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(html)?.[1] ?? '';
  const directives = new Map(csp.split(';').map((d) => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v.join(' ')]));
  assert.equal(directives.get('default-src'), "'none'");
  assert.equal(directives.get('connect-src'), "'none'");
  assert.equal(directives.get('form-action'), "'none'");
  for (const [k, v] of directives) assert.ok(v === "'none'" || v === "'self'", `${k} ${v}`);
  // The worker takes no policy from the page, so no built file may use any way of reaching the network.
  const network = /\bfetch\s*\(|\bXMLHttpRequest\b|\bWebSocket\b|\bWebTransport\b|\bEventSource\b|\bsendBeacon\b|\bRTCPeerConnection\b|\bimportScripts\b|\bhttps?:\/\/|\bwss?:\/\//;
  // machines.js is exempt: the check above holds it to exactly one exported JSON value of description texts.
  const code = files(dist).filter((f) => relative(dist, f) !== 'machines.js');
  const found = code.filter((f) => network.test(readFileSync(f, 'utf8'))).map((f) => relative(dist, f));
  assert.deepEqual(found, []);
});

test('every dependency has a licence that permits its use', () => {
  const PERMISSIVE = new Set(['MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', '0BSD', 'MIT OR Apache-2.0']);
  const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')) as { packages: Record<string, { license?: string }> };
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { dependencies?: object };
  assert.equal(pkg.dependencies, undefined, 'the site ships no third-party code');
  const bad = Object.entries(lock.packages).filter(([, p]) => !PERMISSIVE.has(p.license ?? '')).map(([k, p]) => `${k || 'ugm'}: ${p.license}`);
  assert.deepEqual(bad, []);
});
