// Checks that the built site holds only what is built from the repository, that it can send nothing anywhere,
// and that every dependency's licence permits its use. (Which content the repository itself may hold is one
// check of the core's: a machine's original content, declared by provenance.)
//
// Content that a person supplies never enters the build: the app keeps it in the browser.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { compiledIndex, compiledModules, machinesModule } from '../web/build.ts';
import { root } from './load.ts';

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
function concerns(name: string, bytes: Uint8Array): string[] {
  const out: string[] = [];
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
