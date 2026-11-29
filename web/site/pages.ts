// The site's static pages, its Atom feed and its headers file, generated at build from the repository: the
// README's own words for the home page, every machine's claims.json for the progress page, the history that git
// holds for the results over time, and articles/ for the articles. Nothing here is specific to one machine: every
// page follows from that data. Every text that comes from the repository reaches the HTML escaped.

import type { Claim, Claims, EvidenceKind } from '../../src/evidence.ts';
import { claimKey, type History, type Point } from './history.ts';
import { blocks, escape, inline, type Article } from './markdown.ts';

// The origin at which the site is served; every absolute URL the site generates starts with it.
export const ORIGIN = 'https://ugm.daventry.io';
export const REPOSITORY = 'https://github.com/rdhelms/ugm';

// The path, below the site's root, of the app and of everything it loads.
export const APP = 'play/';

export type MachineClaims = { name: string; claims: Claims | null }; // null: the directory holds no claims.json

export type SiteInput = {
  readme: string; // README.md
  licence: string; // package.json's licence field
  appPage: string; // web/index.html
  style: string; // web/style.css
  machines: MachineClaims[];
  articles: Article[];
  history: History | null; // null: the build had no git history
};

// ----- policies --------------------------------------------------------------------------------------------------

const POLICY_META = /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/;

// The content security policy that a page declares in its <meta http-equiv="Content-Security-Policy">.
export function declaredPolicy(html: string): string {
  const m = POLICY_META.exec(html);
  if (!m) throw new Error('the page declares no content security policy');
  return m[1];
}

// The policy of the pages that run no script: the app's policy (web/index.html, the single source) with every
// directive that admits a script or a worker set to 'none'.
export function staticPolicy(app: string): string {
  const directives = app.split(';').map((d) => d.trim()).filter(Boolean).map((d) => d.split(/\s+/));
  for (const name of ['script-src', 'worker-src']) {
    const d = directives.find(([k]) => k === name);
    if (d) d.splice(1, d.length - 1, "'none'");
    else directives.push([name, "'none'"]);
  }
  return directives.map((d) => d.join(' ')).join('; ');
}

// Cloudflare Pages' _headers: every response says how its type is to be read, sends no referrer, and forbids every
// proxy to transform it, so that no proxy adds a script to a page (Cloudflare's Web Analytics adds one to the pages of
// a zone that enables it); its caching is Pages' default, public, max-age=0, must-revalidate. The app and
// everything it loads (APP) get the app's policy, which a worker takes from its own response; every other path
// of the site gets the static policy. The rules for the two policies match disjoint paths, since a header that
// two rules give one path is sent with both values, and a browser enforces both policies.
export function headersFile(appPolicy: string, topLevel: string[]): string {
  const rule = (path: string, headers: [string, string][]) => `${path}\n${headers.map(([k, v]) => `  ${k}: ${v}\n`).join('')}`;
  const policy = staticPolicy(appPolicy);
  const paths = topLevel.filter((p) => `${p}/` !== APP).map((p) => (p === 'index.html' ? '/' : p.includes('.') ? `/${p}` : `/${p}/*`));
  return [
    rule('/*', [['X-Content-Type-Options', 'nosniff'], ['Referrer-Policy', 'no-referrer'], ['Cache-Control', 'public, max-age=0, must-revalidate, no-transform']]),
    rule(`/${APP}*`, [['Content-Security-Policy', appPolicy]]),
    ...[...new Set(paths)].sort().map((p) => rule(p, [['Content-Security-Policy', policy]])),
  ].join('\n');
}

// ----- text ------------------------------------------------------------------------------------------------------

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// A date as "28 Nov 2026", and with its time as "28 Nov 2026, 07:34 UTC"; both in UTC.
export const day = (iso: string): string => {
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};
export const moment = (iso: string): string => {
  const d = new Date(iso);
  return `${day(iso)}, ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} UTC`;
};
const utc = (iso: string): string => new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso).toISOString().replace('.000Z', 'Z');
const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;
const short = (hash: string) => hash.slice(0, 7);
const commitUrl = (hash: string) => `${REPOSITORY}/commit/${hash}`;
// The id of a machine's section on the progress page (claim '') and of each of its claims.
const anchor = (machine: string, claim: string) => (claim === '' ? machine : `${machine}--${claim}`).replace(/[^A-Za-z0-9_-]/g, '-');

// ----- the README ------------------------------------------------------------------------------------------------

export type Readme = {
  title: string; // plain text, escaped
  tagline: string; // HTML
  taglineText: string; // plain text, escaped
  sections: Map<string, string[]>; // the lines of each `## ` section, by its heading
};

export function readReadme(text: string): Readme {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const title = /^# (.+)$/.exec(lines[0]);
  if (!title) throw new Error('README.md: the first line is not "# Title"');
  let i = 1;
  while (lines[i]?.trim() === '') i++;
  const tagline: string[] = [];
  for (; i < lines.length && lines[i].trim() !== ''; i++) tagline.push(lines[i].trim());
  const sections = new Map<string, string[]>();
  let current: string[] | null = null;
  for (; i < lines.length; i++) {
    const h = /^## (.+)$/.exec(lines[i]);
    if (h) sections.set(h[1], (current = []));
    else current?.push(lines[i]);
  }
  // The tagline is one paragraph, set in bold as a whole; the page sets it in its own type.
  const tag = tagline.join(' ').replace(/^\*\*([^]*)\*\*$/, '$1');
  return { title: inline(title[1], 'README.md', 'text'), tagline: inline(tag, 'README.md'), taglineText: inline(tag, 'README.md', 'text'), sections };
}

function section(readme: Readme, heading: string): string[] {
  const s = readme.sections.get(heading);
  if (!s) throw new Error(`README.md has no section "## ${heading}"`);
  return s;
}

// The items of the first numbered list of a README section: each item's bold lead (its name), the rest of its
// text, and the items of a `-` list indented under it.
export function principles(lines: string[]): { name: string; text: string; items: string[] }[] {
  const out: { name: string; text: string[]; items: string[][] }[] = [];
  for (const l of lines) {
    const item = /^(\d+)\.\s+(.*)$/.exec(l);
    const sub = /^\s+-\s+(.*)$/.exec(l);
    const more = /^\s+(\S.*)$/.exec(l);
    if (item) out.push({ name: '', text: [item[2]], items: [] });
    else if (out.length === 0) continue;
    else if (sub) out.at(-1)!.items.push([sub[1]]);
    else if (more && out.at(-1)!.items.length > 0) out.at(-1)!.items.at(-1)!.push(more[1]);
    else if (more) out.at(-1)!.text.push(more[1]);
    else if (l.trim() !== '') break;
  }
  return out.map((p) => {
    const text = p.text.join(' ');
    const lead = /^\*\*(.+?)\*\*\s*(.*)$/.exec(text);
    return {
      name: lead ? inline(lead[1].replace(/\.$/, ''), 'README.md') : '',
      text: inline(lead ? lead[2] : text, 'README.md'),
      items: p.items.map((x) => inline(x.join(' '), 'README.md')),
    };
  });
}

// ----- the frame of every page -----------------------------------------------------------------------------------

const LOGO = '<svg class="logo" viewBox="0 0 24 24" aria-hidden="true"><rect class="logo-tile" x="1" y="1" width="22" height="22" rx="6.5"/><rect class="logo-pixel" x="6" y="6" width="5" height="5" rx="1.2"/><rect class="logo-pixel" x="13" y="6" width="5" height="5" rx="1.2"/><rect class="logo-pixel" x="6" y="13" width="5" height="5" rx="1.2"/><rect class="logo-pixel dim" x="13" y="13" width="5" height="5" rx="1.2"/></svg>';

// The site's icon: the logo, in fixed colours, since an icon follows no style sheet.
const FAVICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${LOGO.replace(/^<svg[^>]*>|<\/svg>$/g, '')
  .replace(/class="logo-tile"/g, 'fill="#1d1d1f"').replace(/class="logo-pixel dim"/g, 'fill="#0a66e8"').replace(/class="logo-pixel"/g, 'fill="#ffffff"')}</svg>\n`;

const LINKS: [string, string][] = [[`/${APP}`, 'Play'], ['/progress/', 'Progress'], ['/articles/', 'Articles']];

// The navigation bar at the top of every page; `path` is the page's own path below the root ('' for the home page).
export function navigation(path: string): string {
  const current = (href: string) => (path !== '' && `/${path}`.startsWith(href) ? ' aria-current="page"' : '');
  return `<header class="nav"><nav class="nav-inner" aria-label="Site">
<a class="brand" href="/"${path === '' ? ' aria-current="page"' : ''}>${LOGO}<span>UGM</span></a>
<ul class="nav-links">${LINKS.map(([href, text]) => `<li><a href="${href}"${current(href)}>${text}</a></li>`).join('')}<li><a href="${REPOSITORY}">GitHub</a></li></ul>
</nav></header>`;
}

function footer(licence: string): string {
  return `<footer class="foot"><div class="wrap foot-inner">
<p>UGM’s own code is available under ${escape(licence)}.</p>
<p><a href="/feed.xml">Atom feed</a><span aria-hidden="true"> · </span><a href="${REPOSITORY}">Source on GitHub</a></p>
</div></footer>`;
}

function page(o: { path: string; title: string; description: string; policy: string; licence: string; main: string; bodyClass?: string }): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${o.policy}">
<meta name="description" content="${o.description}">
<meta name="color-scheme" content="light dark">
<title>${o.title}</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/style.css">
<link rel="alternate" type="application/atom+xml" title="UGM" href="/feed.xml">
</head>
<body class="${o.bodyClass ?? 'site'}">
${navigation(o.path)}
<main id="main">
${o.main}
</main>
${footer(o.licence)}
</body>
</html>
`;
}

// ----- evidence --------------------------------------------------------------------------------------------------

// A bar of `passing` out of `total`, drawn as inline SVG.
function bar(passing: number, total: number): string {
  const w = total === 0 ? 0 : (passing / total) * 100;
  return `<svg class="meter" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true"><rect class="meter-track" width="100" height="6" rx="3"/>${w > 0 ? `<rect class="meter-fill${passing === total ? ' full' : ''}" width="${w.toFixed(2)}" height="6" rx="3"/>` : ''}</svg>`;
}

// A claim's result over time as a step chart of the share of units that pass, from its first point to the
// commit that the site was built from. Each point carries its commit, date and result as an SVG title.
export function chart(points: Point[], unit: string, until: string): string {
  const W = 440;
  const H = 128;
  const L = 44;
  const R = 16;
  const T = 14;
  const B = 28;
  const t0 = Date.parse(points[0].date);
  const t1 = Math.max(Date.parse(until), Date.parse(points.at(-1)!.date));
  const span = t1 - t0 || 1;
  const x = (iso: string) => L + ((Date.parse(iso) - t0) / span) * (W - L - R);
  const y = (p: Point) => T + (1 - (p.total === 0 ? 0 : p.passing / p.total)) * (H - T - B);
  const end = x(new Date(t1).toISOString());
  let line = `M${x(points[0].date).toFixed(1)} ${y(points[0]).toFixed(1)}`;
  for (const p of points.slice(1)) line += `H${x(p.date).toFixed(1)}V${y(p).toFixed(1)}`;
  line += `H${end.toFixed(1)}`;
  const base = (H - B).toFixed(1);
  const area = `${line}V${base}H${x(points[0].date).toFixed(1)}Z`;
  const dots = points.map((p) => `<circle class="chart-dot" cx="${x(p.date).toFixed(1)}" cy="${y(p).toFixed(1)}" r="4"><title>${escape(`${p.passing}/${p.total} ${p.unit}s · ${moment(p.date)} · ${short(p.hash)} ${p.subject}`)}</title></circle>`).join('');
  const last = points.at(-1)!;
  const label = `${last.passing}/${last.total}`;
  const summary = points.map((p) => `${p.passing} of ${p.total} on ${moment(p.date)}`).join('; ');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escape(`Passing ${unit}s over time: ${summary}`)}">
<line class="chart-grid" x1="${L}" x2="${W - R}" y1="${T}" y2="${T}"/><line class="chart-grid" x1="${L}" x2="${W - R}" y1="${(T + (H - T - B) / 2).toFixed(1)}" y2="${(T + (H - T - B) / 2).toFixed(1)}"/><line class="chart-axis" x1="${L}" x2="${W - R}" y1="${base}" y2="${base}"/>
<text class="chart-label" x="${L - 8}" y="${T + 4}" text-anchor="end">100%</text><text class="chart-label" x="${L - 8}" y="${(T + (H - T - B) / 2 + 4).toFixed(1)}" text-anchor="end">50%</text><text class="chart-label" x="${L - 8}" y="${H - B + 4}" text-anchor="end">0%</text>
<path class="chart-area" d="${area}"/><path class="chart-line" d="${line}"/>${dots}
<text class="chart-label" x="${L}" y="${H - 8}">${escape(moment(points[0].date))}</text><text class="chart-label" x="${W - R}" y="${H - 8}" text-anchor="end">${escape(moment(new Date(t1).toISOString()))}</text>
<text class="chart-value" x="${(end - 4).toFixed(1)}" y="${(y(last) - 8 < T + 4 ? y(last) + 18 : y(last) - 8).toFixed(1)}" text-anchor="end">${label}</text>
</svg>`;
}

function claimCard(machine: string, c: Claim, history: History | null): string {
  const e = c.expect;
  const points = history?.claims.get(claimKey(machine, c.id)) ?? [];
  const revision = /^[0-9a-f]{40}$/.test(c.source.revision)
    ? `<code title="${escape(c.source.revision)}">${escape(c.source.revision.slice(0, 12))}</code>`
    : `<code>${escape(c.source.revision)}</code>`;
  const sourceUrl = /^https?:\/\//.test(c.source.url) ? `<a href="${escape(c.source.url)}">${escape(c.source.name)}</a>` : escape(c.source.name);
  let past = '';
  if (points.length > 0) {
    const rows = [...points].reverse().map((p) => `<tr><td>${escape(moment(p.date))}</td><td><a href="${commitUrl(p.hash)}"><code>${short(p.hash)}</code></a></td><td class="num">${p.passing}/${p.total}</td><td>${p.boundary ? '<span class="muted">the earliest commit this checkout holds</span>' : escape(p.subject)}</td></tr>`);
    past = `<figure class="history">${chart(points, e.unit, history!.head.date)}
<figcaption>Passing ${escape(e.unit)}s at each commit that changed the claimed result.</figcaption></figure>
<details class="history-table"><summary>${plural(points.length, 'recorded result')}</summary>
<div class="scroll"><table><thead><tr><th>Date</th><th>Commit</th><th>Passing</th><th>Commit message</th></tr></thead><tbody>${rows.join('')}</tbody></table></div></details>`;
  }
  return `<article class="claim" id="${anchor(machine, c.id)}"><div class="claim-main">
<div class="claim-result"><p class="score"><span class="score-n">${e.passing}</span><span class="score-d">/${e.total} ${escape(e.unit)}s pass</span></p>${bar(e.passing, e.total)}</div>
<p class="statement">${escape(c.statement)}</p>
<dl class="facts">
<div><dt>Evidence</dt><dd><span class="kind">${escape(c.evidence)}</span></dd></div>
<div><dt>Source</dt><dd>${sourceUrl}</dd></div>
<div><dt>Revision</dt><dd>${revision}</dd></div>
<div><dt>Licence</dt><dd>${escape(c.source.licence)}</dd></div>
<div><dt>Check</dt><dd><code>${escape(c.check)}</code></dd></div>
<div><dt>Claim</dt><dd><code>${escape(c.id)}</code></dd></div>
</dl></div>
${past ? `<div class="claim-history">${past}</div>` : ''}
</article>`;
}

function historyNote(history: History | null): string {
  if (!history) return '<p class="notice">This build had no git history, so the results over time and the latest commits are not shown.</p>';
  const head = `Built from commit <a href="${commitUrl(history.head.hash)}"><code>${short(history.head.hash)}</code></a> of ${escape(moment(history.head.date))}.`;
  return history.shallow
    ? `<p class="notice">${head} This checkout holds only part of the history, so results from before its earliest commit are not shown.</p>`
    : `<p class="built">${head}</p>`;
}

export function progressPage(input: SiteInput, policy: string): string {
  const claiming = input.machines.filter((m) => (m.claims?.claims.length ?? 0) > 0);
  const all = claiming.flatMap((m) => m.claims!.claims);
  const full = all.filter((c) => c.expect.passing === c.expect.total).length;
  const quiet = input.machines.filter((m) => (m.claims?.claims.length ?? 0) === 0);
  const sections = claiming.map((m) => `<section class="machine" id="${anchor(m.name, '')}">
<div class="machine-head"><h2>${escape(m.name)}</h2><p>${plural(m.claims!.claims.length, 'claim')} · <a href="/${APP}?machine=${encodeURIComponent(m.name)}">Open in Play</a></p></div>
${m.claims!.claims.map((c) => claimCard(m.name, c, input.history)).join('\n')}
</section>`);
  const none = quiet.map((m) => `<li><a href="/${APP}?machine=${encodeURIComponent(m.name)}">${escape(m.name)}</a> <span class="muted">${m.claims?.original ? 'made in UGM' : m.claims ? 'no claims yet' : 'no claims.json'}</span></li>`).join('');
  const recent = input.history?.recent.map((c) => `<li><a href="${commitUrl(c.hash)}"><code>${short(c.hash)}</code></a><span class="commit-subject">${escape(c.subject)}</span><time datetime="${escape(c.date)}">${escape(moment(c.date))}</time></li>`).join('') ?? '';
  const main = `<div class="wrap">
<header class="page-head"><p class="eyebrow">Progress</p><h1>The evidence, claim by claim</h1>
<p class="lede">How closely does each machine in UGM behave like the original? Each one is run against tests made for the original, usually test programs that people wrote to check every detail of a real processor or console. A result such as 9/10 tests means that 9 of the 10 tests pass.</p>
<p class="note">Each claim that a description behaves like the original names the evidence it rests on and the check that reruns it. The repository’s tests rerun every check on every change, and fail when one gives a result other than its claim, so no result here can change without the change showing. <a href="/#words">What the words on this page mean</a></p>
${historyNote(input.history)}</header>
<ul class="stats">
<li><span class="stat-n">${all.length}</span><span class="stat-l">claims</span></li>
<li><span class="stat-n">${full}</span><span class="stat-l">at their full total</span></li>
<li><span class="stat-n">${claiming.length}</span><span class="stat-l">machines making claims</span></li>
</ul>
<div class="scroll overview"><table><thead><tr><th>Machine</th><th>Claim</th><th>Evidence</th><th>Source</th><th class="result-col">Result</th></tr></thead><tbody>${claiming.flatMap((m) => m.claims!.claims.map((c) => `<tr><td>${escape(m.name)}</td><td><a href="#${anchor(m.name, c.id)}"><code>${escape(c.id)}</code></a></td><td><span class="kind">${escape(c.evidence)}</span></td><td>${escape(c.source.name)}</td><td class="result-col"><span class="num">${c.expect.passing}/${c.expect.total} ${escape(c.expect.unit)}s</span>${bar(c.expect.passing, c.expect.total)}</td></tr>`)).join('')}</tbody></table></div>
${sections.join('\n')}
${none ? `<section class="machine quiet" aria-labelledby="no-claims"><div class="machine-head"><h2 id="no-claims">Making no claims</h2><p>A machine made in UGM is the original, so it has nothing to be compared with.</p></div><ul class="chips">${none}</ul></section>` : ''}
${recent ? `<section class="machine" aria-labelledby="recent"><div class="machine-head"><h2 id="recent">Latest commits</h2></div><ol class="commits">${recent}</ol></section>` : ''}
</div>`;
  return page({ path: 'progress/', title: 'Progress · UGM', description: 'Every claim, its evidence, and its result over time.', policy, licence: input.licence, main });
}

// ----- words --------------------------------------------------------------------------------------------------

// The words that the site and the app use, each with its meaning in plain words, for a person who knows nothing
// of how games or computers work inside. The kinds of evidence are typed by EvidenceKind, so a new kind cannot be
// added to src/evidence.ts without its meaning here.
export const EVIDENCE_WORDS: Record<EvidenceKind, string> = {
  corpus: 'A collection of tests made for the original, such as test programs that people wrote to check every detail of a real processor or console.',
  trace: 'A recording of the original running, which the description must reproduce step by step.',
  derivation: 'Derived from the original’s own code, so that the description does what that code does.',
  link: 'A simpler description of the same machine, checked side by side against the detailed description beneath it, which rests on one of the other kinds of evidence.',
};

export const WORDS: [string, string][] = [
  ['Machine', 'Anything that UGM runs: a processor, a console, a computer, the virtual machine inside a game engine, or a game.'],
  ['Description', 'The exact blueprint of a machine, written in UGM’s own language. UGM runs every description, of every machine, on the same engine.'],
  ['Content', 'The data that a machine runs, such as the file of a game cartridge. For a machine made in UGM it comes with the machine; for any other, you supply it yourself.'],
  ['Save state', 'A snapshot of a running machine, which you can return to at any moment.'],
  ['Lens', 'An editor for one part of a machine’s content, such as a picture or a number, which shows it in a form you can read and change.'],
  ['Mod', 'Your changes to a machine’s content, kept apart from it. A mod holds only what you changed, never the game itself.'],
  ['Claim', 'A statement that a description behaves like the original, with the result of the tests that back it. A result of 9/10 tests means that 9 of 10 tests pass.'],
  ['Evidence', 'What a claim rests on. Every claim names one of these kinds, and a check that anyone can rerun.'],
  ['Tick', 'The smallest step of a machine. Each description says what one tick is: one cycle of a processor’s clock, for example, or one frame of a game.'],
  ['Root', 'The part of a description that runs as the whole machine. A description can hold several parts, and some of them can run on their own.'],
  ['Tier', 'A way of running a description. The reference interpreter defines what every description means; the faster tiers, the closure tree and the compiled tier, must give exactly the same results, and are checked against it.'],
];

function wordList(): string {
  const term = (name: string, text: string, id: string) => `<div id="${id}"><dt>${escape(name)}</dt><dd>${escape(text)}</dd></div>`;
  return `<dl class="words">${WORDS.map(([name, text]) => {
    const own = term(name, text, `word-${name.toLowerCase().replace(/\s+/g, '-')}`);
    if (name !== 'Evidence') return own;
    return own.replace('</dd></div>', `</dd><dl class="words-sub">${(Object.keys(EVIDENCE_WORDS) as EvidenceKind[]).map((k) => term(k, EVIDENCE_WORDS[k], `evidence-${k}`)).join('')}</dl></div>`);
  }).join('')}</dl>`;
}

// ----- the home page ---------------------------------------------------------------------------------------------

const IDEA = 'The idea';
const PRINCIPLES = 'What we hold to';

function articleList(articles: Article[]): string {
  return `<ol class="article-list">${articles.map((a) => `<li><a href="/articles/${a.slug}/"><time datetime="${a.date}">${day(a.date)}</time><span class="article-title">${a.titleHtml.replace(/<\/?a\b[^>]*>/g, '')}</span><span class="article-summary">${a.summary}</span></a></li>`).join('')}</ol>`;
}

// What a person can do with UGM, and how it works, in plain words: [title, text, link, link text].
const DO: [string, string, string, string][] = [
  ['Play', 'Pick something from the library. A game made in UGM starts at once. For any other machine, such as an old console, you load a game file you own: UGM comes with none, and your file stays in your browser.', `/${APP}`, 'Open the library'],
  ['Change', 'Where a game offers editors, change its pictures, numbers and other content, and keep your changes as a mod. A mod holds only your changes, so sharing it never shares the game.', `/${APP}`, 'Pick a game to change'],
  ['Make', 'Make a game of your own by editing a copy of anything in the library. Your copy is checked as you type, and kept in your browser until you export it.', `/${APP}`, 'Start from a copy'],
];

const HOW: [string, string][] = [
  ['One machine that becomes any machine', 'Most programs that run old games are each written for one console. UGM is a single engine instead. It reads an exact blueprint of a console, a computer or a game, and runs it. Adding a new machine means writing its blueprint, never writing a new program.'],
  ['Checked against the real thing', 'A blueprint is only worth something if it behaves like the original. Every claim that one does names the tests it rests on, such as test programs written for the real hardware, and those tests are rerun on every change to UGM. Every result is public, passes and failures alike.'],
  ['Your games stay yours', 'You supply your own copies of the games you play, and nothing you load leaves your browser: the site is built so that it cannot send anything anywhere. UGM never comes with a game, or any other content, that it has no right to share.'],
  ['Made here, played the same way', 'A game made in UGM is a blueprint too, so it runs on the same engine as every other machine, and the same tools play it, inspect it and change it.'],
];

export function homePage(input: SiteInput, policy: string): string {
  const readme = readReadme(input.readme);
  const idea = blocks(section(readme, IDEA).join('\n'), 'README.md');
  const list = principles(section(readme, PRINCIPLES));
  const machines = input.machines.length;
  const original = input.machines.filter((m) => m.claims?.original).length;
  const claims = input.machines.reduce((n, m) => n + (m.claims?.claims.length ?? 0), 0);
  const latest = input.articles.slice(0, 3);
  const main = `<section class="hero"><div class="wrap">
<h1 class="display">${readme.title.replace(/\s*(\([^()]+\))$/, ' <span class="muted">$1</span>')}</h1>
<p class="hero-lede"><strong>Play games in your web browser</strong>: games made here, and the games you own for older consoles and computers. Change them, or make your own. There is nothing to install, and nothing you load leaves your browser.</p>
<p class="actions"><a class="button primary" href="/${APP}">Play</a><a class="button" href="#how">How it works</a><a class="button quiet" href="#technical">Technical details</a></p>
</div></section>
<section class="wrap" aria-labelledby="do"><h2 id="do" class="section-title">What you can do</h2>
<ul class="doing">${DO.map(([title, text, href, go]) => `<li><h3>${escape(title)}</h3><p>${escape(text)}</p><a href="${href}">${escape(go)} <span aria-hidden="true">→</span></a></li>`).join('')}</ul></section>
<section class="wrap" aria-labelledby="how"><h2 id="how" class="section-title">How it works, in plain words</h2>
<ol class="how">${HOW.map(([title, text]) => `<li><h3>${escape(title)}</h3><p>${escape(text)}</p></li>`).join('')}</ol></section>
<section class="band"><div class="wrap"><ul class="stats">
<li><span class="stat-n">${machines}</span><span class="stat-l">machines and games in the library</span></li>
<li><span class="stat-n">${original}</span><span class="stat-l">made in UGM</span></li>
<li><span class="stat-n">${claims}</span><span class="stat-l">claims of accuracy, each backed by tests that anyone can rerun</span></li>
</ul><p class="band-more"><a href="/progress/">See every claim and its result</a></p></div></section>
${latest.length ? `<section class="wrap" aria-labelledby="latest"><div class="section-head"><h2 id="latest" class="section-title">Articles</h2><a href="/articles/">All articles</a></div>${articleList(latest)}</section>` : ''}
<section class="wrap"><a class="cta" href="/${APP}"><span class="cta-title">Open the library</span><span class="cta-text">Every machine and game in the library runs here, in this browser, on one engine.</span><span class="cta-go" aria-hidden="true">→</span></a></section>
<div class="technical" id="technical">
<section class="wrap technical-head" aria-labelledby="technical-title"><p class="eyebrow">For the technically minded</p><h2 id="technical-title" class="section-title">Technical details</h2>
<p class="lede">The project’s aim and its rules, word for word from its <a href="${REPOSITORY}#readme">README</a>. Every change to UGM is held to them.</p>
<p class="lede">${readme.tagline}</p></section>
<section class="wrap split" aria-labelledby="idea"><h2 id="idea">${escape(IDEA)}</h2><div class="prose">${idea}</div></section>
<section class="wrap" aria-labelledby="principles"><h2 id="principles" class="section-title">${escape(PRINCIPLES)}</h2>
<ol class="principles">${list.map((p, i) => `<li><div class="principle-name"><span class="principle-n">${i + 1}</span><h3>${p.name}</h3></div><div class="principle-text">${p.text ? `<p>${p.text}</p>` : ''}${p.items.length ? `<ul>${p.items.map((x) => `<li>${x}</li>`).join('')}</ul>` : ''}</div></li>`).join('')}</ol></section>
<section class="wrap" aria-labelledby="words"><h2 id="words" class="section-title">Words used on this site</h2>${wordList()}</section>
</div>`;
  return page({ path: '', title: readme.title, description: readme.taglineText, policy, licence: input.licence, main, bodyClass: 'site home' });
}

// ----- articles --------------------------------------------------------------------------------------------------

export function articlesIndex(input: SiteInput, policy: string): string {
  const main = `<div class="wrap narrow">
<header class="page-head"><p class="eyebrow">Articles</p><h1>Milestones</h1><p class="lede">Essays on what UGM can do, written as it reaches each milestone.</p></header>
${input.articles.length ? articleList(input.articles) : '<p class="empty">No articles yet.</p>'}
</div>`;
  return page({ path: 'articles/', title: 'Articles · UGM', description: 'Essays on UGM’s milestones.', policy, licence: input.licence, main });
}

export function articlePage(input: SiteInput, a: Article, policy: string): string {
  const main = `<article class="wrap narrow article">
<header class="page-head"><p class="eyebrow"><a href="/articles/">Articles</a><span aria-hidden="true"> · </span><time datetime="${a.date}">${day(a.date)}</time></p>
<h1>${a.titleHtml}</h1><p class="lede">${a.summaryHtml}</p></header>
<div class="prose">${a.body}</div>
${input.history ? `<p class="article-source"><a href="${REPOSITORY}/blob/${input.history.head.hash}/${a.file}">The source of this article</a></p>` : ''}
</article>`;
  return page({ path: `articles/${a.slug}/`, title: `${a.title} · UGM`, description: a.summary, policy, licence: input.licence, main });
}

function notFound(input: SiteInput, policy: string): string {
  const main = `<div class="wrap narrow"><header class="page-head"><p class="eyebrow">404</p><h1>Nothing is here</h1><p class="lede">The site has no page at this address.</p></header><p class="actions"><a class="button primary" href="/">Home</a><a class="button" href="/${APP}">Play</a></p></div>`;
  return page({ path: NOT_FOUND, title: 'Not found · UGM', description: 'The site has no page at this address.', policy, licence: input.licence, main });
}

// ----- the feed --------------------------------------------------------------------------------------------------

// The Atom feed: an entry for each article, and one for each change of a claim's result that the history holds
// (a point at a shallow checkout's boundary is no change, so it has no entry).
export function feed(input: SiteInput): string {
  const host = new URL(ORIGIN).host;
  type Entry = { id: string; updated: string; title: string; link: string; summary: string };
  const entries: Entry[] = input.articles.map((a) => ({
    id: `${ORIGIN}/articles/${a.slug}/`,
    updated: utc(a.date),
    title: a.title,
    link: `${ORIGIN}/articles/${a.slug}/`,
    summary: a.summary,
  }));
  for (const m of input.machines) {
    for (const c of m.claims?.claims ?? []) {
      const points = input.history?.claims.get(claimKey(m.name, c.id)) ?? [];
      points.forEach((p, i) => {
        if (p.boundary) return;
        const before = points[i - 1];
        const was = before ? ` (was ${before.passing}/${before.total})` : '';
        entries.push({
          id: `tag:${host},${p.date.slice(0, 10)}:claims/${m.name}/${c.id}/${p.hash}`,
          updated: utc(p.date),
          title: escape(`${m.name}: ${p.passing}/${p.total} ${p.unit}s pass${was} · ${c.id}`),
          link: `${ORIGIN}/progress/#${anchor(m.name, c.id)}`,
          summary: escape(`${before ? 'The claimed result changed' : 'The claim was made'} in commit ${short(p.hash)}, “${p.subject}”. The claim today: ${c.statement}`),
        });
      });
    }
  }
  entries.sort((a, b) => b.updated.localeCompare(a.updated) || a.id.localeCompare(b.id));
  // With no entry and no history there is no date that the repository records; the feed then gives the epoch.
  const updated = entries[0]?.updated ?? (input.history ? utc(input.history.head.date) : '1970-01-01T00:00:00Z');
  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
<title>Universal Game Machine</title>
<subtitle>Articles, and every change of a claim’s result.</subtitle>
<id>${ORIGIN}/</id>
<link rel="self" type="application/atom+xml" href="${ORIGIN}/feed.xml"/>
<link rel="alternate" type="text/html" href="${ORIGIN}/"/>
<updated>${updated}</updated>
<author><name>UGM</name><uri>${REPOSITORY}</uri></author>
${entries.map((e) => `<entry>
<id>${e.id}</id>
<title>${e.title}</title>
<link rel="alternate" type="text/html" href="${e.link}"/>
<updated>${e.updated}</updated>
<summary>${e.summary}</summary>
</entry>`).join('\n')}
</feed>
`;
}

// ----- the whole site --------------------------------------------------------------------------------------------

// Every file of the site that is not one of the app's modules: path in dist/ -> content.
export function sitePages(input: SiteInput): Map<string, string> {
  const app = declaredPolicy(input.appPage);
  const policy = staticPolicy(app);
  const out = new Map<string, string>();
  out.set('index.html', homePage(input, policy));
  out.set(NOT_FOUND, notFound(input, policy));
  out.set('style.css', input.style);
  out.set('favicon.svg', FAVICON);
  out.set('progress/index.html', progressPage(input, policy));
  out.set('articles/index.html', articlesIndex(input, policy));
  for (const a of input.articles) out.set(`articles/${a.slug}/index.html`, articlePage(input, a, policy));
  out.set('feed.xml', feed(input));
  if (!input.appPage.includes(NAV_MARK)) throw new Error(`web/index.html has no ${NAV_MARK}`);
  out.set(`${APP}index.html`, input.appPage.replace(NAV_MARK, navigation(APP)));
  const topLevel = [...new Set([...out.keys(), '_headers'].map((p) => p.split('/')[0]))].filter((p) => p !== '_headers');
  out.set('_headers', headersFile(app, topLevel));
  return out;
}

const NOT_FOUND = '404.html';

// Where web/index.html takes the site's navigation bar.
export const NAV_MARK = '<!-- site navigation -->';
