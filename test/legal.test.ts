// Checks that the built site holds only what is built from the repository, that it can send nothing anywhere,
// and that every dependency's licence permits its use. (Which content the repository itself may hold is one
// check of the core's: a machine's original content, declared by provenance.)
//
// Content that a person supplies never enters the build: the app keeps it in the browser.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { compiledIndex, compiledModules, machinesModule, siteInput } from '../web/build.ts';
import { APP, declaredPolicy, sitePages, staticPolicy } from '../web/site/pages.ts';
import { headerRules, headersFor } from '../web/serve.ts';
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

const MACHINES = `${APP}machines.js`;

test('the built site holds exactly the files built from the repository', () => {
  const built = files(dist).map((f) => relative(dist, f)).sort();
  const programs = compiledModules();
  const pages = sitePages(siteInput());
  const sources = ['src', 'web'].flatMap((d) => files(join(root, d)).map((f) => relative(root, f)));
  const browserCode = (f: string) => f.endsWith('.ts') && !['web/build.ts', 'web/serve.ts'].includes(f) && !f.startsWith('web/site/');
  const expected = [
    ...pages.keys(),
    MACHINES,
    ...sources.filter(browserCode).map((f) => `${APP}${f.replace(/\.ts$/, '.js')}`),
    `${APP}compiled/index.js`,
    ...[...programs.keys()].map((k) => `${APP}compiled/${k}.js`),
  ].sort();
  assert.deepEqual(built, expected);
  // The pages, the feed, the style sheet and _headers are exactly what web/site/pages.ts generates from the
  // repository; the app's page is web/index.html with the site's navigation and nothing else added.
  for (const [path, text] of pages) assert.equal(readFileSync(join(dist, path), 'utf8'), text, path);
  assert.equal(readFileSync(join(dist, 'style.css'), 'utf8'), readFileSync(join(root, 'web/style.css'), 'utf8'));
  const app = readFileSync(join(root, 'web/index.html'), 'utf8').split('<!-- site navigation -->');
  assert.equal(app.length, 2);
  const page = readFileSync(join(dist, APP, 'index.html'), 'utf8');
  assert.ok(page.startsWith(app[0]) && page.endsWith(app[1]));
  assert.match(page.slice(app[0].length, page.length - app[1].length), /^<header class="nav">[^]*<\/header>$/);
  assert.ok(!/<script/.test(page.slice(app[0].length, page.length - app[1].length)));
  // machines.js holds the descriptions of machines/ and nothing else.
  assert.equal(readFileSync(join(dist, MACHINES), 'utf8'), machinesModule());
  // compiled/ holds exactly the compiled tier's programs generated from those descriptions.
  for (const [key, text] of programs) assert.equal(readFileSync(join(dist, APP, 'compiled', `${key}.js`), 'utf8'), text);
  assert.equal(readFileSync(join(dist, APP, 'compiled', 'index.js'), 'utf8'), compiledIndex(programs.keys()));
  // machines.js is exempt: it equals the module built from the repository, whose files the check above admits.
  const found = files(dist).filter((f) => relative(dist, f) !== MACHINES).flatMap((f) => fileConcerns(dist, f));
  assert.deepEqual(found, []);
});

test('the built site can send nothing anywhere', () => {
  // The app's policy, the single source of every policy of the site.
  const app = declaredPolicy(readFileSync(join(root, 'web/index.html'), 'utf8'));
  const directives = new Map(app.split(';').map((d) => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v.join(' ')]));
  assert.equal(directives.get('default-src'), "'none'");
  assert.equal(directives.get('connect-src'), "'none'");
  assert.equal(directives.get('form-action'), "'none'");
  for (const [k, v] of directives) assert.ok(v === "'none'" || v === "'self'", `${k} ${v}`);
  const scriptless = staticPolicy(app);
  assert.match(scriptless, /(^|; )script-src 'none'(;|$)/);
  assert.match(scriptless, /(^|; )worker-src 'none'(;|$)/);
  // Every path of the site gets one policy from _headers: the app's for the app and everything it loads (a worker
  // takes its policy from its own response), the scriptless one for the rest. Each page declares the same policy.
  const rules = headerRules(readFileSync(join(dist, '_headers'), 'utf8'));
  const url = (f: string) => `/${relative(dist, f).split(sep).join('/')}`.replace(/(^|\/)index\.html$/, '$1');
  for (const f of files(dist).filter((f) => !relative(dist, f).startsWith('_'))) {
    const inApp = relative(dist, f).startsWith(APP);
    const headers = headersFor(rules, url(f));
    assert.equal(headers['content-security-policy'], inApp ? app : scriptless, url(f));
    assert.equal(headers['x-content-type-options'], 'nosniff', url(f));
    assert.equal(headers['referrer-policy'], 'no-referrer', url(f));
    // A proxy may not rewrite a response, so nothing can add a script that the policy would then have to block.
    assert.match(headers['cache-control'] ?? '', /(^|, )no-transform(,|$)/, url(f));
    if (f.endsWith('.html')) {
      const html = readFileSync(f, 'utf8');
      assert.equal(declaredPolicy(html), inApp ? app : scriptless, url(f));
      // In a page, an absolute URL appears only as the target of a link that the person follows.
      for (const tag of html.matchAll(/<[^>]*>/g)) {
        if (/\b(https?|wss?):\/\//i.test(tag[0])) assert.match(tag[0], /^<a href="https?:\/\/[^"]*"[^<>]*>$/, `${url(f)}: ${tag[0]}`);
      }
      if (!inApp) assert.ok(!/<script/i.test(html), url(f));
    }
  }
  // The worker takes no policy from the page, so no script may use any way of reaching the network.
  const network = /\bfetch\s*\(|\bXMLHttpRequest\b|\bWebSocket\b|\bWebTransport\b|\bEventSource\b|\bsendBeacon\b|\bRTCPeerConnection\b|\bimportScripts\b|\bhttps?:\/\/|\bwss?:\/\//;
  // machines.js is exempt: the check above holds it to exactly one exported JSON value of description texts.
  const code = files(dist).filter((f) => f.endsWith('.js') && relative(dist, f) !== MACHINES);
  assert.ok(code.length > 0);
  const found = code.filter((f) => network.test(readFileSync(f, 'utf8'))).map((f) => relative(dist, f));
  assert.deepEqual(found, []);
  // Besides scripts and pages, the site holds _headers, its icon, the feed (which no page loads) and its style sheet.
  assert.deepEqual(files(dist).filter((f) => !/\.(js|html)$/.test(f)).map((f) => relative(dist, f)).sort(), ['_headers', 'favicon.svg', 'feed.xml', 'style.css']);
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
