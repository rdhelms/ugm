// Checks of the site's generation (web/site/): the Markdown of articles, the README's parts, the claims' history
// from git, and the pages, feed and headers made from them.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { articles, checkedClaims, drawings, machines, partsProblems, siteInput, versionOf } from '../web/build.ts';
import { CHECKS } from '../checks/index.ts';
import { codeHash, keep, keptName } from './kept.ts';
import { elaborate } from '../src/index.ts';
import { HOST_KINDS, viewsOf } from '../web/diagram.ts';
import { figureOf } from '../web/drawing.ts';
import { TIERS } from '../web/protocol.ts';
import { choicesAmong, choicesOf, parsePlayed, playedWords } from '../web/genres.ts';
import { comparedInFull, comparedShort, labelsFor, parseAbout, readyToPlay, shelfOf, type Listing } from '../web/listing.ts';
import { claimKey, readHistory, type History } from '../web/site/history.ts';
import { blocks, escape, inline, MarkdownError, parseArticle } from '../web/site/markdown.ts';
import { claimsPage, declaredPolicy, EVIDENCE_WORDS, feed, FEED_ENTRIES, headersFile, homePage, machinePath, principles, progressPage, readReadme, scriptedPolicy, sitePages, staticPolicy, ugmGraph, type SiteInput } from '../web/site/pages.ts';
import { EVIDENCE_KINDS, ORIGIN_KINDS } from '../src/evidence.ts';
import { headerRules, headersFor, rewriteRules } from '../web/serve.ts';
import type { Claim, Claims } from '../src/evidence.ts';
import { FROM_ORIGINAL } from '../web/site/catalog.ts';
import { sha256 } from '../src/sha256.ts';
import { root } from './load.ts';

const ARTICLE = `# Levels, *linked*

The first paragraph is the **summary**, with a [link](https://example.org/a?b=1&c=2).

## What <changed>

Text with \`<code>\` and *emphasis* and a literal \\*star\\*.
It continues on a second line.

- one
- two, which
  continues
1. first

3. third

### A heading

> quoted *text*
>
> second paragraph

\`\`\`
<script>alert("x")</script>
  indented & kept
\`\`\`

## What <changed>
`;

test('an article renders to HTML in which every character of its source is escaped', () => {
  const a = parseArticle('2026-11-28-levels-linked.md', ARTICLE);
  assert.equal(a.date, '2026-11-28');
  assert.equal(a.slug, 'levels-linked');
  assert.equal(a.title, 'Levels, linked');
  assert.equal(a.titleHtml, 'Levels, <em>linked</em>');
  assert.equal(a.summary, 'The first paragraph is the summary, with a link.');
  assert.equal(a.summaryHtml, 'The first paragraph is the <strong>summary</strong>, with a <a href="https://example.org/a?b=1&amp;c=2">link</a>.');
  assert.equal(a.body, [
    '<h2 id="what-changed">What &lt;changed&gt;</h2>',
    '<p>Text with <code>&lt;code&gt;</code> and <em>emphasis</em> and a literal *star*. It continues on a second line.</p>',
    '<ul><li>one</li><li>two, which continues</li></ul>',
    '<ol><li>first</li></ol>',
    '<ol start="3"><li>third</li></ol>',
    '<h3 id="a-heading">A heading</h3>',
    '<blockquote><p>quoted <em>text</em></p>\n<p>second paragraph</p></blockquote>',
    '<pre tabindex="0"><code>&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;\n  indented &amp; kept</code></pre>',
    '<h2 id="what-changed-2">What &lt;changed&gt;</h2>',
  ].join('\n'));
});

test('inline markup: links, code spans and unmatched markers', () => {
  assert.equal(inline('[`a.ugm`](machines/a.ugm) and [x](/play/#y)'), '<a href="machines/a.ugm"><code>a.ugm</code></a> and <a href="/play/#y">x</a>');
  assert.equal(inline('a * b ** c [d] (e) `f'), 'a * b ** c [d] (e) `f');
  assert.equal(inline('<b onclick="x">&amp;</b>'), '&lt;b onclick=&quot;x&quot;&gt;&amp;amp;&lt;/b&gt;');
  assert.equal(inline('**a *b* c**'), '<strong>a <em>b</em> c</strong>');
  assert.equal(inline('**[a](#b)**', 'x', 'text'), 'a');
});

test('what the format leaves out is refused with its file and line', () => {
  const refused = (name: string, text: string, why: RegExp) => assert.throws(() => parseArticle(name, text), (e: Error) => e instanceof MarkdownError && why.test(e.message));
  refused('notes.md', '# T\n\nS\n', /YYYY-MM-DD-slug\.md/);
  refused('2026-02-30-x.md', '# T\n\nS\n', /not a date/);
  refused('2026-01-01-Upper.md', '# T\n\nS\n', /YYYY-MM-DD-slug\.md/);
  refused('2026-01-01-x.md', 'T\n\nS\n', /:1: the first line/);
  refused('2026-01-01-x.md', '# T\n\n## H\n', /:3: the title is followed by the summary/);
  refused('2026-01-01-x.md', '# T\n\nS\n\n#### deep\n', /2026-01-01-x\.md:5: .*## and ###/);
  refused('2026-01-01-x.md', '# T\n\nS\n\n# Again\n', /:5: /);
  refused('2026-01-01-x.md', '# T\n\nS\n\n![a](b.png)\n', /:5: images/);
  refused('2026-01-01-x.md', '# T\n\nS\n\n[a](javascript:alert(1))\n', /:5: the link target/);
  refused('2026-01-01-x.md', '# T\n\nS\n\n```\ncode\n', /:5: the code block is not closed/);
  refused('2026-01-01-x.md', '# T\n\nS\n\n- a\n  - b\n', /:6: lists do not nest/);
  assert.equal(blocks('a\n\n\nb', 'f'), '<p>a</p>\n<p>b</p>');
});

test('the articles of a directory, newest first; none when it is empty or absent', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ugm-articles-'));
  try {
    assert.deepEqual(articles(dir), []);
    assert.deepEqual(articles(join(dir, 'absent')), []);
    writeFileSync(join(dir, '2026-01-02-b.md'), '# B\n\nSummary b.\n');
    writeFileSync(join(dir, '2026-03-01-a.md'), '# A\n\nSummary a.\n');
    writeFileSync(join(dir, '2026-01-02-a.md'), '# A2\n\nSummary a2.\n');
    assert.deepEqual(articles(dir).map((a) => `${a.date}-${a.slug}`), ['2026-03-01-a', '2026-01-02-a', '2026-01-02-b']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the home page takes the tagline and the principles from the README', () => {
  const readme = readReadme('# Name (N)\n\n**A tagline\nin two lines.**\n\n## Rules\n\n1. **First.** Its text,\n   continued.\n2. **Second.**\n   - a\n   - b, which\n     continues\n\nAfter.\n');
  assert.equal(readme.title, 'Name (N)');
  assert.equal(readme.tagline, 'A tagline in two lines.');
  assert.deepEqual(principles(readme.sections.get('Rules')!), [
    { name: 'First', text: 'Its text, continued.', items: [] },
    { name: 'Second', text: '', items: ['a', 'b, which continues'] },
  ]);
});

const VERSION = '0123456789abcdef';
const POLICY = "default-src 'none'; script-src 'self'; worker-src 'self'; style-src 'self'; connect-src 'none'";

test('the headers file gives the app its policy, the scripted pages theirs, and every other path the policy without scripts, on disjoint paths', () => {
  const scriptless = staticPolicy(POLICY);
  assert.equal(scriptless, "default-src 'none'; script-src 'none'; worker-src 'none'; style-src 'self'; connect-src 'none'");
  assert.equal(staticPolicy("default-src 'none'"), "default-src 'none'; script-src 'none'; worker-src 'none'; connect-src 'none'");
  assert.equal(staticPolicy("default-src 'none'; connect-src wss://rooms.example"), "default-src 'none'; connect-src 'none'; script-src 'none'; worker-src 'none'");
  assert.equal(scriptedPolicy(POLICY), "default-src 'none'; script-src 'self'; worker-src 'none'; style-src 'self'; connect-src 'none'");
  const rules = headerRules(headersFile(POLICY, ['index.html', 'play', 'progress', 'articles', 'feed.xml'], ['progress']));
  const csp = (path: string) => headersFor(rules, path)['content-security-policy'];
  assert.equal(csp('/play/'), POLICY);
  assert.equal(csp('/play/web/runner.js'), POLICY);
  assert.equal(csp(`/at/${VERSION}/play/web/runner.js`), POLICY);
  // The service worker may load the site's own files, and answers every page of the site.
  assert.equal(csp('/play/web/offline-worker.js'), scriptless.replace("connect-src 'none'", "connect-src 'self'"));
  assert.equal(headersFor(rules, '/play/web/offline-worker.js')['service-worker-allowed'], '/');
  assert.equal(csp('/'), scriptless);
  assert.equal(csp('/progress/'), scriptedPolicy(POLICY));
  assert.equal(csp('/articles/'), scriptless);
  assert.equal(csp('/feed.xml'), scriptless);
  assert.equal(headersFor(rules, '/anything')['x-content-type-options'], 'nosniff');
  assert.equal(headersFor(rules, '/anything')['referrer-policy'], 'no-referrer');
  assert.equal(headersFor(rules, '/anything')['cache-control'], 'public, max-age=0, must-revalidate, no-transform');
  for (const path of ['/style.css', '/play/web/app.js', `/at/${VERSION}/style.css`, `/at/${VERSION}/play/web/app.js`]) assert.equal(headersFor(rules, path)['cache-control'], 'public, max-age=0, must-revalidate', path);
  // A header that two rules give one path is sent with both values, as Cloudflare Pages sends it.
  assert.deepEqual(headersFor(headerRules('/*\n  A: 1\n/x\n  A: 2\n'), '/x'), { a: '1, 2' });
  assert.deepEqual(headersFor(headerRules('/*\n  A: 1\n  B: 1\n/x\n  ! A\n  A: 2\n'), '/x'), { b: '1', a: '2' });
});

const claims = (passing: number): Claims => ({
  machine: 'cpu',
  original: false,
  claims: [{
    id: 'opcodes', subject: 'cpu', statement: 'Every <opcode> passes.', evidence: 'corpus',
    source: { name: 'Tests & more', url: 'https://example.org/t', revision: 'a'.repeat(40), licence: 'MIT', origin: { kind: 'generated-by-implementation', from: 'Emu <1>', url: 'https://example.org/how' } },
    check: 'cpu-tests', expect: { unit: 'opcode', total: 4, passing },
  }],
});

const listing = (name: string, of: Partial<Listing>): Listing => ({ name, listed: null, known: [], about: { name, summary: 'S.', starts: [] }, played: null, original: false, compared: '', shelf: 'supply', drives: [], setUp: false, games: [], offered: [], ...of });
const served = (id: string): Listing['games'][number] => ({ id, served: id, name: id[0].toUpperCase() + id.slice(1), setup: 's', about: 'A.', genres: ['puzzle'], players: 1, command: '', values: {}, picture: { at: 1, press: [] } });
const LIBRARY = [
  listing('console', { listed: { kind: 'console', maker: 'Maker', year: 1983 }, known: ['Known & loved'], about: { name: 'Console', summary: 'It plays.', starts: [] }, games: [served('one'), served('two')] }),
  listing('cpu', { listed: { kind: 'processor', maker: 'Maker', year: null }, about: { name: 'A <processor>', summary: 'It runs.', starts: [] }, shelf: 'inspect' }),
  listing('game', { about: { name: 'Game', summary: 'Made here.', starts: [] }, original: true, shelf: 'ready' }),
];

// What the site is generated from, without articles, read once: it takes every machine's Design.
let given: SiteInput | null = null;
const realInput = (): SiteInput => (given ??= siteInput(join(tmpdir(), 'no-articles-here')));

function fixtureInput(history: History | null, arts = [parseArticle('2026-11-27-first.md', '# First\n\nThe summary.\n\nBody.\n')]): SiteInput {
  const real = realInput();
  const cpu = { id: 'cpu', name: 'A processor', kind: 'processor' as const, maker: 'Maker', year: null, parts: [], games: [{ title: 'Game <X>', machine: null }] };
  return { ...real, library: LIBRARY, catalog: { machines: [...real.catalog.machines, cpu] }, machines: [
    { name: 'cpu', claims: claims(4), about: { machine: 'cpu', name: 'A <processor>', summary: 'It runs.', games: [], partOf: ['A & B'], parts: {}, starts: [], played: null, picture: null, derivedFrom: [] }, shelf: 'inspect' },
    { name: 'game', claims: { machine: 'game', original: true, claims: [] }, about: { machine: 'game', name: 'Game', summary: 'Made here.', games: [], partOf: [], parts: {}, starts: [], played: null, picture: null, derivedFrom: [] }, shelf: 'ready' },
  ], articles: arts, history };
}

const point = (hash: string, date: string, passing: number, boundary = false) => ({ hash, date, subject: `commit ${hash}`, passing, total: 4, unit: 'opcode', boundary });
const HISTORY: History = {
  head: { hash: 'f'.repeat(40), date: '2026-11-28T12:00:00+00:00', subject: 'head' },
  shallow: false,
  claims: new Map([[claimKey('cpu', 'opcodes'), [point('1'.repeat(40), '2026-11-26T10:00:00+00:00', 1), point('2'.repeat(40), '2026-11-28T09:30:00+00:00', 4)]]]),
};

test('each directory\'s claims are on its claims page, with each claim\'s result and where its expected results come from, and its tile links there', () => {
  const html = claimsPage(fixtureInput(HISTORY), fixtureInput(HISTORY).machines[0], 'p');
  assert.doesNotMatch(html, /claim by claim/);
  const list = html.match(/<ul class="claim-list">[^]*?<\/ul>/)![0];
  assert.match(list, /<li id="claim-opcodes">/);
  assert.match(list, /<span class="num">4\/4 opcodes pass<\/span>/);
  assert.match(list, /<p class="claim-statement">Every &lt;opcode&gt; passes\.<\/p>/);
  assert.match(list, /<p class="claim-from">Tests: <a href="https:\/\/example\.org\/t">Tests &amp; more<\/a>\. Expected results: generated by another implementation, not by the original\.<\/p>/);
  assert.match(html, /<a href="https:\/\/github\.com\/rdhelms\/ugm\/blob\/main\/machines\/cpu\/claims\.json">Every detail on GitHub<\/a>/);
  assert.doesNotMatch(list, /claim-rerun/); // its check reads no person's own copy
  // The tile says how many claims there are, and links to the page; the claims' words are not in the progress page.
  const tile = progressPage(fixtureInput(HISTORY), 'p').match(/<article class="mc[^"]*" id="grid-cpu"[^]*?<\/article>/)![0].match(/<div class="claims">[^]*?<\/div>/)![0];
  assert.match(tile, /<h3>Its claim<\/h3><p class="claims-tally">1 of 1 at its full total<\/p>/);
  assert.match(tile, /<a href="\/claims\/cpu\/">/);
  assert.doesNotMatch(progressPage(fixtureInput(HISTORY), 'p'), /Every &lt;opcode&gt;/);
  assert.ok(sitePages(fixtureInput(HISTORY), VERSION).has('claims/cpu/index.html'));
  // A game's tile links to the first claim of its machine that names it.
  const named: SiteInput = { ...fixtureInput(null), machines: fixtureInput(null).machines.map((m) => (m.name === 'cpu' ? { ...m, claims: { ...m.claims!, claims: [...m.claims!.claims, { ...m.claims!.claims[0], id: 'boots', statement: 'It boots.', game: 'Game <X>' }] } } : m)) };
  const game = progressPage(named, 'p').match(/<button class="g [^"]*">Game &lt;X&gt;<\/button>(<div class="claims">[^]*?<\/div>)/)![1];
  assert.match(game, /<h3>Its claim<\/h3>[^]*<a href="\/claims\/cpu\/#claim-boots">/);
});

test('the app names what a machine was compared with, from the origin of each of its claims', () => {
  const claim = (kind: Claim['source']['origin']['kind'], passing = 2, url = 'https://example.org/t'): Claim =>
    ({ id: 'c', subject: 's', statement: 't', evidence: 'corpus', source: { name: 'n', url, revision: 'r', licence: 'l', origin: { kind, url: 'o' } }, check: 'k', expect: { unit: 'test', total: 2, passing } });
  const tiers = claim('generated-by-implementation', 2, 'checks/tiers.ts');
  assert.deepEqual([comparedShort([]), comparedInFull([])], ['Not tested yet', 'Not tested yet.']);
  assert.deepEqual([comparedShort([tiers]), comparedInFull([tiers])], ['Compared only with UGM itself', '1 claim, at its full total, compared with UGM’s own reference interpreter.']);
  const emulated = [tiers, claim('generated-by-implementation', 1), claim('generated-by-implementation')];
  assert.equal(comparedShort(emulated), 'Compared with other implementations');
  assert.equal(comparedInFull(emulated), '3 claims, 2 at their full total: 2 compared with other implementations, such as emulators, and 1 with UGM’s own reference interpreter.');
  assert.equal(comparedShort([claim('written-from-specification'), claim('checked-on-original'), claim('recorded-from-original')]), 'Compared with the original and specifications');
  // The original is named only where a claim's origin is the original, and the claims of UGM's tiers are all known as such.
  for (const m of machines()) {
    const kinds = m.claims.map((c) => c.source.origin.kind);
    assert.equal(/the original\b/.test(comparedShort(m.claims)), kinds.some((k) => FROM_ORIGINAL.includes(k)), m.name);
    for (const c of m.claims) assert.equal(c.source.url === 'checks/tiers.ts', /^UGM's reference interpreter/.test(c.source.origin.from ?? ''), `${m.name}: ${c.id}`);
  }
});

test('a claim says whether it is checked at the commit the site is built from, by which CI runs of which commits, and is verified only when checked', () => {
  const input = fixtureInput(null);
  const fromOriginal = (m: SiteInput['machines'][number]) => ({ ...m, claims: { ...m.claims!, claims: m.claims!.claims.map((c) => ({ ...c, source: { ...c.source, origin: { kind: 'checked-on-original' as const, url: 'o' } } })) } });
  const withChecked = (checked: SiteInput['machines'][number]['checked']): SiteInput => ({ ...input, machines: input.machines.map((m) => (m.name === 'cpu' ? { ...fromOriginal(m), checked } : m)) });
  const card = (i: SiteInput) => progressPage(i, 'p').match(/<article class="mc[^"]*" id="grid-cpu"[^]*?<\/article>/)![0] + claimsPage(i, i.machines.find((m) => m.name === 'cpu')!, 'p');
  const unchecked = card(withChecked(undefined));
  assert.match(unchecked, /<p class="claim-unchecked"><strong>Not checked at the commit this site was built from\.<\/strong> No run of its check on that commit’s code and files is kept yet; every check reruns each night\.<\/p>/);
  assert.doesNotMatch(unchecked, /claim-checked|class="mc l3"/);
  const runs = [{ commit: 'a'.repeat(40), run: '12' }, { commit: 'a'.repeat(40), run: '12' }, { commit: 'b'.repeat(40), run: '34' }];
  const checked = card(withChecked(new Map([['opcodes', { by: 'kept' as const, runs }]])));
  assert.match(checked, /<p class="claim-checked">Checked by CI run <a href="https:\/\/github\.com\/rdhelms\/ugm\/actions\/runs\/12">12<\/a> of commit <a href="https:\/\/github\.com\/rdhelms\/ugm\/commit\/a{40}"><code>a{7}<\/code><\/a> and CI run <a href="[^"]*\/actions\/runs\/34">34<\/a> of commit <a href="[^"]*\/commit\/b{40}"><code>b{7}<\/code><\/a>, on the code and files of the commit this site was built from\.<\/p>/);
  assert.match(checked, /class="mc l3"/);
  assert.doesNotMatch(checked, /claim-unchecked/);
  assert.match(card(withChecked(new Map([['opcodes', { by: 'kept' as const, runs: [null] }]]))), /Checked by a run outside CI, on the code/);
});

test('the build checks a claim only by a kept run of its check whose code and every file read are those of the checkout and whose result gives the claim', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ugm-kept-'));
  try {
    // A real claim, whose check is whole (not divided) and reads no person's own copy.
    const real = realInput().machines;
    const m = real.find((x) => x.claims?.claims.some((c) => CHECKS.some((k) => k.id === c.check && !k.divide && !k.own)))!;
    const c = m.claims!.claims.find((x) => CHECKS.some((k) => k.id === x.check && !k.divide && !k.own))!;
    const check = CHECKS.find((k) => k.id === c.check)!;
    const code = (await codeHash(check))!;
    const file = `machines/${m.name}/claims.json`;
    const text = readFileSync(join(root, file), 'utf8');
    const read = { kind: 'text' as const, name: file, sha256: sha256(new TextEncoder().encode(text)) };
    const items = (passing: number) => Array.from({ length: c.expect.total }, (_, k) => ({ id: `u${k}`, passed: k < passing ? 1 : 0, total: 1, failures: [] }));
    const gives = { check: check.id, unit: c.expect.unit, items: items(c.expect.passing) };
    const status = async () => (await checkedClaims([m], dir))[0].checked!.get(c.id);
    assert.equal(await status(), undefined, 'no kept run');
    keep(keptName(check.id), { code, units: null, inputs: [read], result: { ...gives, items: items(c.expect.passing === 0 ? 1 : c.expect.passing - 1) }, proved: { commit: 'c'.repeat(40), run: '5' } }, dir);
    assert.equal(await status(), undefined, 'a kept run whose result does not give the claim');
    rmSync(join(dir, keptName(check.id)), { recursive: true });
    keep(keptName(check.id), { code, units: null, inputs: [{ ...read, sha256: '0'.repeat(64) }], result: gives, proved: { commit: 'c'.repeat(40), run: '5' } }, dir);
    assert.equal(await status(), undefined, 'a kept run on a file read as it is not now');
    keep(keptName(check.id), { code: '0'.repeat(64), units: null, inputs: [read], result: gives, proved: { commit: 'c'.repeat(40), run: '5' } }, dir);
    assert.equal(await status(), undefined, 'a kept run on other code');
    keep(keptName(check.id), { code, units: null, inputs: [read], result: gives, proved: { commit: 'd'.repeat(40), run: '6' } }, dir);
    assert.deepEqual(await status(), { by: 'kept', runs: [{ commit: 'd'.repeat(40), run: '6' }] });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a claim whose check has a recorded run from a person\'s own copy says whether that run is current', () => {
  const input = fixtureInput(null);
  const run = { check: 'cpu-tests', basis: 'a'.repeat(64), own: ['b'.repeat(64)], unit: 'opcode', items: [] };
  const withRun = (basis: string): SiteInput => ({ ...input, machines: input.machines.map((m) => (m.name === 'cpu' ? { ...m, runs: { machine: 'cpu', runs: [run] }, basis } : m)) });
  const claims = (i: SiteInput) => claimsPage(i, i.machines.find((m) => m.name === 'cpu')!, 'p');
  assert.match(claims(withRun('a'.repeat(64))), /<p class="claim-rerun">Rerun by anyone with their own copy of the game, whose files the check names by their SHA-256; its recorded run was made on the description as it is now\.<\/p>/);
  assert.match(claims(withRun('c'.repeat(64))), /<strong>its recorded run was made on an earlier description<\/strong>, so it is due to be rerun/);
});

test('the feed has an entry for each article and each change of a claim\'s result, with absolute URLs', () => {
  const xml = feed(fixtureInput(HISTORY));
  const entries = [...xml.matchAll(/<entry>[^]*?<\/entry>/g)].map((m) => m[0]);
  assert.equal(entries.length, 3);
  assert.match(entries[0], /<title>cpu: 4\/4 opcodes pass \(was 1\/4\) · opcodes<\/title>/);
  assert.match(entries[0], /<id>tag:ugm\.daventry\.io,2026-11-28:claims\/cpu\/opcodes\/2{40}<\/id>/);
  assert.match(entries[0], /<updated>2026-11-28T09:30:00Z<\/updated>/);
  assert.match(entries[0], /href="https:\/\/ugm\.daventry\.io\/claims\/cpu\/#claim-opcodes"/);
  assert.match(entries[0], /Every &lt;opcode&gt; passes\./);
  assert.match(entries[1], /<id>https:\/\/ugm\.daventry\.io\/articles\/first\/<\/id>[^]*<updated>2026-11-27T00:00:00Z<\/updated>/);
  assert.match(entries[2], /<title>cpu: 1\/4 opcodes pass · opcodes<\/title>/);
  assert.match(xml, /<feed xmlns="http:\/\/www\.w3\.org\/2005\/Atom">\n<title>[^]*<updated>2026-11-28T09:30:00Z<\/updated>/);
  // A point at a shallow checkout's boundary is the result the claim already had, not a change.
  const shallow: History = { ...HISTORY, shallow: true, claims: new Map([[claimKey('cpu', 'opcodes'), [point('2'.repeat(40), '2026-11-28T09:30:00+00:00', 4, true)]]]) };
  assert.equal([...feed(fixtureInput(shallow)).matchAll(/<entry>/g)].length, 1);
  // A longer history leaves the feed at its latest entries.
  const points = Array.from({ length: FEED_ENTRIES + 20 }, (_, i) => point(String(i).padStart(40, '0'), new Date(Date.UTC(2026, 10, 28, 0, i)).toISOString(), i % 5));
  const long = feed(fixtureInput({ ...HISTORY, claims: new Map([[claimKey('cpu', 'opcodes'), points]]) }));
  const ids = [...long.matchAll(/<id>tag:[^<]*\/(\d{40})<\/id>/g)].map((m) => Number(m[1]));
  assert.deepEqual(ids, Array.from({ length: FEED_ENTRIES }, (_, i) => FEED_ENTRIES + 19 - i));
  assert.match(feed(fixtureInput(null, [])), /<updated>1970-01-01T00:00:00Z<\/updated>\n<author>/);
});

test('the site builds with no articles and no history; each page declares the policy that _headers gives it', () => {
  const pages = sitePages(fixtureInput(null, []), VERSION);
  assert.deepEqual([...pages.keys()].sort(), ['404.html', '_headers', '_redirects', 'articles/index.html', 'claims/cpu/index.html', 'contribute/index.html', 'favicon.svg', 'feed.xml', 'index.html', 'machines/index.html', 'manifest.webmanifest', 'play/index.html', 'progress/index.html', 'style.css']);
  assert.match(pages.get('articles/index.html')!, /No articles yet\./);
  const rules = headerRules(pages.get('_headers')!);
  for (const [path, text] of pages) {
    if (!path.endsWith('.html')) continue;
    const url = `/${path}`.replace(/index\.html$/, '');
    assert.equal(declaredPolicy(text), headersFor(rules, url)['content-security-policy'], path);
  }
  const withArticle = sitePages(fixtureInput(HISTORY), VERSION);
  assert.match(withArticle.get('articles/first/index.html')!, /<h1>First<\/h1><p class="lede">The summary\.<\/p>/);
  assert.match(withArticle.get('index.html')!, /href="\/articles\/first\/"/);
});

test('every page names its scripts and style sheets at addresses of the version, which the host answers with the files themselves', () => {
  const pages = sitePages(fixtureInput(HISTORY), VERSION);
  const rewritten = rewriteRules(pages.get('_redirects')!);
  for (const [path, html] of pages) {
    if (!path.endsWith('.html')) continue;
    const named = [...html.matchAll(/<script\b[^>]*>|<link rel="stylesheet"[^>]*>/g)].map((t) => /(?:src|href)="([^"]*)"/.exec(t[0])![1]);
    const files = [...(path === 'play/index.html' ? ['/play/web/app.js'] : path === 'progress/index.html' ? ['/play/web/progress.js'] : []), '/style.css'];
    assert.deepEqual([...named].sort(), files.map((f) => `/at/${VERSION}${f}`).sort(), path);
    assert.deepEqual(named.map(rewritten).sort(), [...files].sort(), path);
  }
  assert.equal(rewritten('/play/'), '/play/');
  assert.equal(rewritten('/articles/at/x'), '/articles/at/x');
  assert.throws(() => rewriteRules('/a /b 301'), /_redirects/);
});

test('the version of the scripts and style sheets changes when one of them changes, and when nothing else does', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ugm-version-'));
  try {
    const write = (path: string, text: string) => { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), text); };
    write('play/web/app.js', 'a');
    write('play/machines.js', 'b');
    write('play/index.html', 'page');
    const first = versionOf(dir, 'style');
    assert.match(first, /^[0-9a-f]{16}$/);
    write('play/index.html', 'another page');
    write('articles/index.html', 'page');
    assert.equal(versionOf(dir, 'style'), first);
    assert.notEqual(versionOf(dir, 'another style'), first);
    write('play/machines.js', 'c');
    const second = versionOf(dir, 'style');
    assert.notEqual(second, first);
    rmSync(join(dir, 'play/machines.js'));
    write('play/machines/x.js', 'c');
    assert.ok(![first, second].includes(versionOf(dir, 'style')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the contribute page runs no script, every link within it has its target, and it tells an owner of an original machine how to make what it does evidence', () => {
  const html = sitePages(fixtureInput(null, []), VERSION).get('contribute/index.html')!;
  assert.doesNotMatch(html, /<script|<form/);
  for (const [, id] of html.matchAll(/href="#([^"]+)"/g)) assert.match(html, new RegExp(`id="${id}"`), id);
  assert.match(html, /If you own the original machine, what it does is the strongest evidence\. Record what it shows when it runs a published test program, and write a claim whose expected results are that recording/);
});

test('the history of a claim comes from the commits that change it; a shallow checkout marks its boundary', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ugm-history-'));
  try {
    const repo = join(dir, 'repo');
    mkdirSync(join(repo, 'machines', 'cpu'), { recursive: true });
    const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
    const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    git(repo, 'init', '-q', '-b', 'main');
    const commit = (passing: number | null, day: number, message: string) => {
      const path = join(repo, 'machines', 'cpu', 'claims.json');
      if (passing !== null) writeFileSync(path, JSON.stringify({ ...claims(passing), claims: claims(passing).claims.map((c) => ({ ...c, statement: message })) }));
      else writeFileSync(join(repo, 'other.txt'), message);
      git(repo, 'add', '-A');
      const date = `2026-11-${String(day).padStart(2, '0')}T10:00:00+00:00`;
      execFileSync('git', ['commit', '-q', '-m', message], { cwd: repo, env: { ...env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } });
    };
    commit(1, 20, 'claim made');
    commit(1, 21, 'same result');
    commit(null, 22, 'unrelated');
    commit(3, 23, 'better');
    commit(null, 24, 'unrelated again');
    const full = readHistory(repo, ['cpu'])!;
    assert.equal(full.shallow, false);
    assert.equal(full.head.subject, 'unrelated again');
    assert.deepEqual(full.claims.get('cpu/opcodes')!.map((p) => [p.subject, p.passing, p.total, p.boundary]), [['claim made', 1, 4, false], ['better', 3, 4, false]]);

    const clone = join(dir, 'clone');
    execFileSync('git', ['clone', '-q', '--depth', '2', `file://${repo}`, clone], { stdio: 'ignore' });
    const shallow = readHistory(clone, ['cpu'])!;
    assert.equal(shallow.shallow, true);
    assert.deepEqual(shallow.claims.get('cpu/opcodes')!.map((p) => [p.subject, p.passing, p.boundary]), [['better', 3, true]]);

    assert.equal(readHistory(join(dir), ['cpu']), null); // no repository
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the library\'s shelf for a description follows from what its first root shows and needs', () => {
  assert.equal(shelfOf({ video: [], media: [] }, {}), 'inspect');
  assert.equal(shelfOf({ video: [{}], media: [] }, {}), 'ready');
  assert.equal(shelfOf({ video: [{}], media: [{ name: 'cart', optional: false }] }, { cart: 1 }), 'ready');
  assert.equal(shelfOf({ video: [{}], media: [{ name: 'cart', optional: false }, { name: 'disk', optional: false }] }, { cart: 1 }), 'supply');
  assert.equal(shelfOf({ video: [{}], media: [{ name: 'cart', optional: false }, { name: 'disk', optional: true }] }, { cart: 1 }), 'ready');
  assert.equal(shelfOf({ video: [{}], media: [{ name: 'cart', optional: true }, { name: 'disk', optional: true }] }, {}, true), 'supply');
});

test('an about.json gives a machine\'s name, summary, games, and the machines it is part of, its parts, the games that new ones start from, the works it derives from, and nothing else', () => {
  assert.deepEqual(parseAbout({ machine: 'm', name: 'M', summary: 'S.' }, 'f'), { machine: 'm', name: 'M', summary: 'S.', games: [], partOf: [], parts: {}, starts: [], played: null, picture: null, derivedFrom: [] });
  const d = { name: 'X', url: 'https://x', revision: 'r', licence: 'MIT', notice: 'Copyright X', licenceText: 'licences/x-MIT.txt' };
  assert.deepEqual(parseAbout({ machine: 'm', name: 'M', summary: 'S.', derivedFrom: [d] }, 'f').derivedFrom, [d]);
  assert.throws(() => parseAbout({ machine: 'm', name: 'M', summary: 'S.', derivedFrom: [{ ...d, notice: '' }] }, 'f'), /derivedFrom/);
  assert.deepEqual(parseAbout({ machine: 'm', name: 'M', summary: 'S.', parts: { c: { name: 'C', about: 'Does.', members: { x: 'X' } } } }, 'f').parts, { c: { name: 'C', about: 'Does.', members: { x: 'X' } } });
  assert.throws(() => parseAbout({ machine: 'm', name: 'M', summary: 'S.', parts: { c: { name: 'C' } } }, 'f'), /parts\.c\.about is not a non-empty string/);
  assert.throws(() => parseAbout({ machine: 'm', name: 'M', summary: 'S.', parts: { c: { name: 'C', about: 'A.', note: 'N' } } }, 'f'), /parts\.c: unknown field "note"/);
  assert.deepEqual(parseAbout({ machine: 'm', name: 'M', summary: 'S.', games: ['G'], partOf: ['P'] }, 'f').games, ['G']);
  assert.throws(() => parseAbout({ machine: 'm', name: 'M' }, 'f'), /f: summary is not a non-empty string/);
  assert.throws(() => parseAbout({ machine: 'm', name: 'M', summary: 'S.', games: [''] }, 'f'), /games is not a list/);
  assert.throws(() => parseAbout({ machine: 'm', name: 'M', summary: 'S.', title: 'T' }, 'f'), /unknown field "title"/);
  assert.deepEqual(parseAbout({ machine: 'm', name: 'M', summary: 'S.', template: true }, 'f').starts, [{ id: 'm', name: 'M', summary: 'S.', picture: null, content: {} }]);
  const start = { id: 'a', name: 'A', summary: 'T.', content: { content: 'a.bin' } };
  assert.deepEqual(parseAbout({ machine: 'm', name: 'M', summary: 'S.', template: [start] }, 'f').starts, [{ ...start, picture: null }]);
  assert.throws(() => parseAbout({ machine: 'm', name: 'M', summary: 'S.', template: [start, start] }, 'f'), /two games of one id/);
  assert.throws(() => parseAbout({ machine: 'm', name: 'M', summary: 'S.', template: [{ ...start, id: 'A B' }] }, 'f'), /template\[0\]\.id/);
  assert.throws(() => parseAbout({ machine: 'm', name: 'M', summary: 'S.', template: 'yes' }, 'f'), /template is not true or a list/);
});

test('every directory of machines/ has an about.json that names it', () => {
  for (const m of machines()) assert.equal(m.about.machine, m.name);
});

test('the home page says what UGM is in plain words first, then the README\'s own words, and the meaning of every kind of evidence', () => {
  const html = homePage(fixtureInput(null), 'p');
  // How many machines of each kind there are, with their names, each kind leading to its place on the page of every machine.
  assert.match(html, /<h2 id="machines" class="section-title">3 machines, one language<\/h2>/);
  assert.match(html, /<a href="\/machines\/#processor"><span class="kind-n">1<\/span><span class="kind-name">Processor<\/span><span class="kind-known">A &lt;processor&gt;<\/span><\/a>/);
  const readme = readReadme(realInput().readme);
  assert.ok(html.indexOf('id="how"') < html.indexOf('id="technical"'));
  assert.ok(html.indexOf('id="technical"') < html.lastIndexOf(readme.tagline)); // the first is the page's description
  for (const name of ['The idea', 'What we hold to']) assert.ok(html.indexOf(`>${name}</h2>`) > html.indexOf('id="technical"'), name);
  assert.deepEqual(Object.keys(EVIDENCE_WORDS).sort(), [...EVIDENCE_KINDS].sort());
  for (const kind of EVIDENCE_KINDS) assert.match(html, new RegExp(`id="evidence-${kind}"`));
  for (const kind of ORIGIN_KINDS) assert.match(html, new RegExp(`id="origin-${kind}"`));
});

test('the home page offers a game of each machine to play at once, with its picture where the site has one', () => {
  const input = fixtureInput(null);
  const offered = (html: string) => [...html.matchAll(/<li><a class="card" href="([^"]*)">(<span class="card-frame[^]*?<\/span>)?<h3>([^<]*)<\/h3><span class="[^"]*">([^<]*)<\/span><\/a><\/li>/g)].map(([, href, picture, name, on]) => [href, picture !== undefined, name, on]);
  const own = ['/play/?machine=game', false, 'Game', 'Made in UGM'];
  const first = ['/play/?machine=console&amp;play=one', false, 'One', 'Console'];
  const second = ['/play/?machine=console&amp;play=two', false, 'Two', 'Console'];
  assert.deepEqual(offered(homePage(input, 'p')), [own, first, second]);
  const pictured = homePage({ ...input, pictures: { 'pictures/console/two.png': { width: 1280, height: 960 } } }, 'p');
  assert.deepEqual(offered(pictured), [[second[0], true, second[2], second[3]]]);
  assert.match(pictured, /<svg class="now-picture" viewBox="0 0 1280 960"><image href="\/play\/pictures\/console\/two\.png" width="1280" height="960" preserveAspectRatio="none"\/><\/svg>/);
  assert.match(pictured, />All 3 games<\/a>/);
  assert.doesNotMatch(pictured, /\sstyle=/); // which the page's policy refuses
});

test('what is ready to play is in turns, a game of each machine before the second of any, and a game of several machines once', () => {
  const machine = (name: string, games: string[], shelf: Listing['shelf'] = 'supply', start = false) => listing(name, { shelf, about: { name, summary: 'S.', starts: start ? [{ id: name, name, summary: 'S.', module: null }] : [] }, games: games.map((g) => served(g)) });
  const list = [machine('a', ['x', 'y']), machine('b', ['x', 'z']), machine('own', [], 'ready'), machine('start', [], 'ready', true), machine('none', [])];
  assert.deepEqual(readyToPlay(list).map((r) => [r.machine.name, r.game?.id ?? null]), [['own', null], ['a', 'x'], ['b', 'z'], ['a', 'y']]);
});

test('the page of every machine lists each under its kind, and leads to its own page', () => {
  const html = sitePages(fixtureInput(null), VERSION).get('machines/index.html')!;
  assert.deepEqual([...html.matchAll(/<h2 id="([^"]*)" class="section-title">([^<]*)</g)].map((m) => m.slice(1)), [['console', 'Consoles'], ['processor', 'Processors'], ['made', 'Made in UGM']]);
  assert.match(html, /<li><a href="\/machines\/console\/">Console<\/a><span>Maker · 1983<\/span><span class="index-known">Known &amp; loved<\/span><\/li>/);
});

// ----- diagrams --------------------------------------------------------------------------------------------------

test('every about.json names each component of its directory\'s own sources, and only members that they declare', () => {
  assert.deepEqual(partsProblems(), []);
});

test('every machine\'s diagram is a pure function of its Design, builds, and names every part of its top', () => {
  const all = machines();
  const abouts = all.map((m) => m.about);
  for (const m of all) {
    const labels = labelsFor(m.sources, abouts);
    const once = viewsOf(elaborate(m.sources, m.roots[0]), labels);
    const again = viewsOf(elaborate(m.sources, m.roots[0]), labels);
    assert.deepEqual(JSON.stringify(once.views.map((v) => v.graph)), JSON.stringify(again.views.map((v) => v.graph)), m.name);
    const top = once.views.find((v) => v.part === once.top);
    assert.ok(top, `${m.name} has a view of its top`);
    const svg = figureOf(top.graph, m.name, m.name, (h) => `#${h}`);
    assert.equal(figureOf(top.graph, m.name, m.name, (h) => `#${h}`), svg, m.name);
    const text = svg.replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'");
    for (const c of once.top.children) {
      assert.ok(labels[c.component], `${m.name}: an about.json names component ${c.component}`);
      assert.ok(text.includes(`data-path="${c.path}"`), `${m.name}: the diagram draws ${c.path}`);
      const label = c.title.split(' ')[0];
      assert.ok(text.includes(label), `${m.name}: the diagram names ${c.title}`);
    }
    for (const v of once.views) assert.ok(v.graph.edges.length <= 400, `${m.name}: a drawing has ${v.graph.edges.length} connections, more than an eye can follow`);
    const undrawn = once.top.memories.filter((mem) => !text.includes(`data-path="${mem.path}"`));
    if (undrawn.length > 0) assert.ok(once.top.memories.length > 64 && text.includes(`${undrawn.length} smaller memories`), `${m.name}: the diagram draws or counts ${undrawn[0].path}`);
    // Every instance of the Design is somewhere in the parts tree.
    const count = (p: typeof once.root): number => 1 + p.children.reduce((n, c) => n + count(c), 0);
    assert.equal(count(once.root), elaborate(m.sources, m.roots[0]).instances.length, m.name);
  }
});

test('the NES\'s diagram connects its chips as the board does, and the host boundary at its edge', () => {
  const nes = drawings().get('nes')!;
  const top = nes.views.find((v) => v.part === nes.top)!.graph;
  const joined = (a: string, b: string) => top.edges.some((e) => (e.from === a && e.to === b) || (e.both && e.from === b && e.to === a));
  assert.ok(joined('cpu', 'ppu') && joined('cpu', 'ram') && joined('cpu', 'cart') && joined('ppu', 'cart') && joined('ppu', 'tv'));
  assert.ok(joined('tv', 'host:video:screen') && joined('host:media:cartridge', 'cart') && joined('host:pads:pad1', 'port1'));
  assert.ok(!joined('ppu', 'ram'), 'the picture processor does not reach the work memory');
  assert.equal(top.nodes.find((n) => n.id === 'ppu')!.title, 'Picture processor (2C02)');
});

test('the host kinds of the diagrams are every kind of thing that crosses the host boundary', () => {
  const host = elaborate(machines()[0].sources, machines()[0].roots[0]).host;
  assert.deepEqual(Object.keys(HOST_KINDS).sort(), Object.keys(host).filter((k) => k !== 'inputs' && k !== 'outputs').sort());
});

test('UGM\'s own diagram draws every tier and every host kind, and each machine has a page with its diagram', () => {
  const input = realInput();
  const svg = figureOf(ugmGraph(input, 1), 'ugm', 'UGM', (h) => h);
  for (const t of TIERS) assert.ok(svg.toLowerCase().includes(t.name.toLowerCase()), t.name);
  for (const k of Object.values(HOST_KINDS)) assert.ok(svg.includes(k.name), k.name);
  const pages = sitePages(input, VERSION);
  assert.ok(pages.get('index.html')!.includes('class="diagram dg-across"'));
  // The home page lists no machine by itself: a list that grows with the machines puts all that follows it out of reach on a phone.
  assert.doesNotMatch(pages.get('index.html')!, /href="\/machines\/[^"#]/);
  for (const m of input.machines) {
    const html = pages.get(`${machinePath(m.name)}index.html`);
    assert.ok(html, m.name);
    assert.ok(html.includes('class="diagram dg-across"') && html.includes('class="diagram dg-down"'), m.name);
    assert.ok(!/\sstyle=/.test(html), `${m.name}: no inline style, which the policy refuses`);
    assert.ok(pages.get('machines/index.html')!.includes(`href="/${machinePath(m.name)}"`), `the page of every machine links to ${m.name}'s page`);
    for (const x of [...m.about!.games, ...m.about!.partOf]) assert.ok(html.includes(escape(x)), `${m.name}'s page names ${x}`);
  }
});

test('a game says its genres and, when more than one person can play it, how many; a choice finds the games that fit it', () => {
  const fail = (why: string): never => { throw new Error(why); };
  const parse = (o: object) => parsePlayed(o, 'game', fail);
  assert.deepEqual(parse({ genres: ['puzzle'] }), { genres: ['puzzle'], players: 1 });
  const two = parse({ genres: ['strategy', 'action'], players: 2 });
  assert.equal(playedWords(two), 'Strategy · Action · up to 2 players');
  assert.throws(() => parse({}), /genres is not a non-empty list/);
  assert.throws(() => parse({ genres: [] }), /genres is not a non-empty list/);
  assert.throws(() => parse({ genres: ['action', 'action'] }), /different genres/);
  assert.throws(() => parse({ genres: ['racing'] }), /"racing" is not one of the genres/);
  for (const players of [1, 2.5, '2']) assert.throws(() => parse({ genres: ['action'], players }), /players is not a whole number above 1/);
  assert.deepEqual(choicesOf(two), ['action', 'strategy', 'players']);
  assert.deepEqual(choicesOf(null), []);
  assert.deepEqual(choicesAmong([two, null, parse({ genres: ['action'] })]).map(({ choice, n }) => [choice, n]), [['action', 2], ['strategy', 1], ['players', 1]]);
  const about = { machine: 'm', name: 'M', summary: 'S.' };
  assert.deepEqual(parseAbout({ ...about, genres: ['puzzle'] }, 'f').played, { genres: ['puzzle'], players: 1 });
  assert.throws(() => parseAbout({ ...about, players: 2 }, 'f'), /genres is not/);
});
