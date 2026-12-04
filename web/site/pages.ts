// The site's static pages, its Atom feed and its headers file, generated at build from the repository: the
// README's own words for the home page, every machine's claims.json for the progress page, the history that git
// holds for the results over time, and articles/ for the articles. Nothing here is specific to one machine: every
// page follows from that data. Every text that comes from the repository reaches the HTML escaped.

import type { Claim, Claims, EvidenceKind, Origin, OriginKind, Runs } from '../../src/evidence.ts';
import { claimKey, type History, type Point } from './history.ts';
import { blocks, escape, inline, type Article } from './markdown.ts';
import type { About, Shelf } from '../listing.ts';
import { HOST_KINDS, sizeText, type HostKind, type Part, type viewsOf } from '../diagram.ts';
import { figureOf, type Graph } from '../drawing.ts';
import { TIERS } from '../protocol.ts';
import { directoryLevel, gameClaims, gameLevel, partsDescribed, type Catalog, type CatalogEntry, type Directory } from './catalog.ts';
import { KIND_WORDS, KINDS, LEVEL_CLASS, LEVEL_WORDS, type Level } from '../grid.ts';
import { issueLink, REPOSITORY, TITLES } from '../issues.ts';

export { REPOSITORY };

// The origin at which the site is served; every absolute URL the site generates starts with it.
export const ORIGIN = 'https://ugm.daventry.io';

// The path, below the site's root, of the app and of everything it loads.
export const APP = 'play/';

// claims null: the directory holds no claims.json. about and shelf null: the directory holds no description.
export type Drawing = ReturnType<typeof viewsOf>;
// runs: its runs.json, null when it has none; basis: the basis of its sources now (runBasis), null when it has none.
export type MachineClaims = { name: string; claims: Claims | null; runs?: Runs | null; basis?: string | null; about: About | null; shelf: Shelf | null; drawing?: Drawing | null };

export type SiteInput = {
  readme: string; // README.md
  licence: string; // package.json's licence field
  appPage: string; // web/index.html
  style: string; // web/style.css
  machines: MachineClaims[];
  articles: Article[];
  history: History | null; // null: the build had no git history
  catalog: Catalog; // catalog.json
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

// The policy of a page that runs its own script and nothing else: the static policy with scripts from the site's own
// origin. It admits no worker and, like every policy of the site, lets the page send nothing anywhere.
export function scriptedPolicy(app: string): string {
  return staticPolicy(app).replace("script-src 'none'", "script-src 'self'");
}

// Cloudflare Pages' _headers: every response says how its type is to be read, sends no referrer, and forbids every
// proxy to transform it, so that no proxy adds a script to a page (Cloudflare's Web Analytics adds one to the pages of
// a zone that enables it); its caching is Pages' default, public, max-age=0, must-revalidate. The app and
// everything it loads (APP) get the app's policy, which a worker takes from its own response; the top-level paths in
// `scripted` get the scripted policy; every other path of the site gets the static policy. The rules for the two policies match disjoint paths, since a header that
// two rules give one path is sent with both values, and a browser enforces both policies.
export function headersFile(appPolicy: string, topLevel: string[], scripted: string[] = []): string {
  const rule = (path: string, headers: [string, string][]) => `${path}\n${headers.map(([k, v]) => `  ${k}: ${v}\n`).join('')}`;
  const pathOf = (p: string) => (p === 'index.html' ? '/' : p.includes('.') ? `/${p}` : `/${p}/*`);
  const paths = [...new Set(topLevel.filter((p) => `${p}/` !== APP))].sort();
  return [
    rule('/*', [['X-Content-Type-Options', 'nosniff'], ['Referrer-Policy', 'no-referrer'], ['Cache-Control', 'public, max-age=0, must-revalidate, no-transform']]),
    rule(`/${APP}*`, [['Content-Security-Policy', appPolicy]]),
    ...paths.map((p) => rule(pathOf(p), [['Content-Security-Policy', scripted.includes(p) ? scriptedPolicy(appPolicy) : staticPolicy(appPolicy)]])),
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

const LINKS: [string, string][] = [[`/${APP}`, 'Play'], ['/progress/', 'Progress'], ['/contribute/', 'Contribute'], ['/articles/', 'Articles']];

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

// script: the path of the module that the page runs, below the app's directory (APP), for a page whose policy is the
// scripted policy.
function page(o: { path: string; title: string; description: string; policy: string; licence: string; main: string; bodyClass?: string; script?: string }): string {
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
<link rel="alternate" type="application/atom+xml" title="UGM" href="/feed.xml">${o.script ? `\n<script type="module" src="/${APP}${o.script}"></script>` : ''}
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

// Where a claim's expected results come from, in the words of ORIGIN_WORDS, with what the origin names and a link to
// the text that it rests on.
function originDetail(o: Origin): string {
  const named = o.from !== undefined ? `: ${escape(o.from)}` : o.kind === 'generated-by-implementation' ? ', which its publisher does not name' : '';
  const where = /^https?:\/\//.test(o.url) ? `<a href="${escape(o.url)}">${o.kind === 'description-beneath' ? 'the description' : 'the publisher’s text'}</a>` : `<code>${escape(o.url)}</code>`;
  return `<span class="origin">${escape(ORIGIN_WORDS[o.kind])}</span>${named} (${where})`;
}

// Who reruns a claim's check: the checks on every change, or, when the check has a recorded run (it reads a person's
// own copy of a game), anyone with their own copy, with whether that run is current.
function rerunBy(m: MachineClaims, c: Claim): string {
  const run = m.runs?.runs.find((r) => r.check === c.check);
  if (!run) return 'The checks, on every change';
  const state = run.basis === m.basis
    ? 'its recorded run was made on the description as it is now'
    : '<strong>its recorded run was made on an earlier description</strong>, so it is due to be rerun';
  return `Anyone with their own copy of the game, whose files the check names by their SHA-256; ${state}`;
}

function claimCard(m: MachineClaims, c: Claim, history: History | null): string {
  const machine = m.name;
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
<div><dt>Expected results</dt><dd>${originDetail(c.source.origin)}</dd></div>
<div><dt>Source</dt><dd>${sourceUrl}</dd></div>
<div><dt>Revision</dt><dd>${revision}</dd></div>
<div><dt>Licence</dt><dd>${escape(c.source.licence)}</dd></div>
<div><dt>Check</dt><dd><code>${escape(c.check)}</code></dd></div>
<div><dt>Rerun by</dt><dd>${rerunBy(m, c)}</dd></div>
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

// ----- the grid of every machine and game ---------------------------------------------------------------------------
//
// The progress page opens with every entry of the catalog (catalog.ts) and the games made for each, as one wall of
// small named tiles whose colour is their level, as the repository shows it: a machine's tile, then a tile for each of
// its games. What is known about a machine (its claims, its parts, its games' levels) is in the page beside its tile,
// for the panel that the script (web/progress.ts) opens on it; the script also adds searching, filtering and sorting.

export const directoryOf = (m: MachineClaims): Directory => ({ name: m.name, claims: m.claims, described: m.about !== null });

// The levels as the grid shows them, from the most done; `made` stands apart.
const SHOWN_LEVELS: Level[] = ['verified', 'tested', 'described', 'none'];

// A bar of counts by level, drawn as inline SVG (the policy admits no style attribute).
function levelBar(counts: Record<Level, number>, label: string): string {
  const total = SHOWN_LEVELS.reduce((n, l) => n + counts[l], 0) || 1;
  let x = 0;
  const segs = SHOWN_LEVELS.filter((l) => counts[l] > 0).map((l) => {
    const w = (counts[l] / total) * 1000;
    const r = `<rect class="seg ${LEVEL_CLASS[l]}" x="${x.toFixed(1)}" width="${w.toFixed(1)}" height="16"><title>${counts[l]} ${escape(LEVEL_WORDS[l].machine.toLowerCase())}</title></rect>`;
    x += w;
    return r;
  });
  return `<svg class="level-bar" viewBox="0 0 1000 16" preserveAspectRatio="none" role="img" aria-label="${escape(label)}">${segs.join('')}</svg>`;
}

type Tallies = { machines: Record<Level, number>; games: Record<Level, number> };
const zero = (): Record<Level, number> => ({ none: 0, described: 0, tested: 0, verified: 0, made: 0 });

// The catalog's tallies by level: of its entries, and of its games (the games made in UGM among them).
export function tallies(input: SiteInput): Tallies {
  const dirs = new Map(input.machines.map((m) => [m.name, directoryOf(m)]));
  const t: Tallies = { machines: zero(), games: zero() };
  for (const e of input.catalog.machines) {
    t.machines[directoryLevel(dirs.get(e.id))]++;
    for (const g of e.games) t.games[gameLevel(g, dirs.get(e.id), dirs)]++;
  }
  t.games.made += input.machines.filter((m) => m.about && m.claims?.original).length;
  return t;
}

function gameTile(g: { title: string; machine: string | null }, e: CatalogEntry, dirs: ReadonlyMap<string, Directory>): string {
  const own = g.machine !== null ? dirs.get(g.machine) : undefined;
  const level = gameLevel(g, dirs.get(e.id), dirs);
  const claims = own ? own.claims?.claims ?? [] : gameClaims(dirs.get(e.id), g.title);
  const at = claims.length > 0 ? ` data-at="${own ? anchor(own.name, '') : anchor(e.id, claims[0].id)}"` : '';
  return `<li><button class="g ${LEVEL_CLASS[level]}"${g.machine ? ` data-dir="${escape(g.machine)}"` : ''}${at}>${escape(g.title)}</button></li>`;
}

// A machine's tile: its kind, year, maker and level; what has been done about it (its claims, or how many of its parts
// are described); and its games, with how many of them can run and how many are tested and verified.
function machineCard(e: CatalogEntry, input: SiteInput, dirs: ReadonlyMap<string, Directory>): string {
  const d = dirs.get(e.id);
  const level = directoryLevel(d);
  const m = input.machines.find((x) => x.name === e.id);
  const parts = e.parts.length ? `${partsDescribed(e, dirs)}/${e.parts.length}` : '';
  const data = [`data-id="${e.id}"`, `data-kind="${e.kind}"`, e.parts.length ? `data-partids="${e.parts.join(' ')}"` : '', e.year !== null ? `data-year="${e.year}"` : '', `data-maker="${escape(e.maker)}"`,
    level !== 'none' ? `data-dir="${e.id}"` : '', m?.drawing ? 'data-drawn' : '', (d?.claims?.claims.length ?? 0) > 0 ? `data-at="${anchor(e.id, '')}"` : '',
    parts ? `data-parts="${parts}"` : '', m && m.shelf === 'inspect' ? 'data-inspect' : ''].filter(Boolean).join(' ');
  const top = [escape(KIND_WORDS[e.kind][0]), e.year !== null ? String(e.year) : ''].filter(Boolean).join(' · ');
  const claims = d?.claims?.claims ?? [];
  const full = claims.filter((c) => c.expect.passing === c.expect.total).length;
  const facts = level === 'none' ? '' : claims.length === 0 ? 'Runs in Play · no claims yet'
    : `Runs in Play · ${plural(claims.length, 'claim')}, ${full === claims.length ? (claims.length === 1 ? 'at its' : 'all at their') : `${full} at their`} full total`;
  const levels = e.games.map((g) => gameLevel(g, d, dirs));
  const count = (l: Level) => levels.filter((x) => x === l).length;
  const run = levels.length - count('none');
  const games = e.games.length === 0 ? '' : [plural(e.games.length, 'game'), run > 0 ? `${run === levels.length && run > 1 ? 'all' : run} can run in Play` : '',
    count('tested') ? `${count('tested')} tested` : '', count('verified') ? `${count('verified')} verified` : ''].filter(Boolean).join(' · ');
  return `<article class="mc ${LEVEL_CLASS[level]}" id="grid-${e.id}" ${data}>
<button class="mt ${LEVEL_CLASS[level]}"><span class="mt-top"><span class="mt-kind">${top}</span>${level === 'none' ? '' : `<span class="badge">${escape(LEVEL_WORDS[level].machine)}</span>`}</span><span class="mt-name">${escape(e.name)}</span><span class="mt-meta">${escape(e.maker)}</span></button>
${facts ? `<p class="mc-facts">${facts}</p>` : ''}${parts ? `<p class="mc-parts">${partsDescribed(e, dirs)} of ${plural(e.parts.length, 'part')} described</p>` : ''}${games ? `<p class="mc-sub">${games}</p>
<ul class="gs">${e.games.map((g) => gameTile(g, e, dirs)).join('')}</ul>` : ''}</article>`;
}

// The entries not yet described whose parts are most described: the closest to being described.
export function closest(input: SiteInput, n: number): CatalogEntry[] {
  const dirs = new Map(input.machines.map((m) => [m.name, directoryOf(m)]));
  return input.catalog.machines
    .filter((e) => directoryLevel(dirs.get(e.id)) === 'none' && e.parts.length > 0 && partsDescribed(e, dirs) > 0)
    .map((e) => ({ e, share: partsDescribed(e, dirs) / e.parts.length }))
    .sort((a, b) => b.share - a.share || b.e.games.length - a.e.games.length)
    .slice(0, n)
    .map((x) => x.e);
}

function legendList(): string {
  return `<ul class="level-legend">${[...SHOWN_LEVELS, 'made' as Level].map((l) => `<li><span class="swatch ${LEVEL_CLASS[l]}" aria-hidden="true"></span><span><strong>${escape(LEVEL_WORDS[l].machine)}</strong>${l === 'none' || l === 'described' ? ` <span class="muted">(a game: ${escape(LEVEL_WORDS[l].game.toLowerCase())})</span>` : ''}. ${escape(LEVEL_WORDS[l].means)}</span></li>`).join('')}</ul>`;
}

function grid(input: SiteInput): string {
  const dirs = new Map(input.machines.map((m) => [m.name, directoryOf(m)]));
  const t = tallies(input);
  const machinesTotal = SHOWN_LEVELS.reduce((n, l) => n + t.machines[l], 0);
  const gamesTotal = SHOWN_LEVELS.reduce((n, l) => n + t.games[l], 0);
  const describedMachines = machinesTotal - t.machines.none;
  const runnableGames = gamesTotal - t.games.none;
  const made = input.machines.filter((m) => m.about && m.claims?.original);
  const kinds = KINDS.map((k) => {
    const entries = input.catalog.machines.filter((e) => e.kind === k);
    if (entries.length === 0) return '';
    const done = entries.filter((e) => directoryLevel(dirs.get(e.id)) !== 'none').length;
    return `<h2 class="kind-head" data-kind="${k}">${escape(KIND_WORDS[k][1])} <span>${done} of ${entries.length} described</span></h2>
${entries.map((e) => machineCard(e, input, dirs)).join('\n')}`;
  }).join('\n');
  const madeCard = made.length ? `<h2 class="kind-head" data-kind="made">Made in UGM <span>${made.length} games</span></h2>
<article class="mc lm" id="grid-made" data-kind="made"><div class="mt lm"><span class="mt-name">Games made in UGM</span><span class="mt-meta">Ready to play, and to start your own game from</span></div>
<ul class="gs">${made.map((m) => `<li><button class="g lm" data-dir="${m.name}">${escape(m.about!.name)}</button></li>`).join('')}</ul></article>` : '';
  const kindButtons = [...KINDS.filter((k) => input.catalog.machines.some((e) => e.kind === k)).map((k) => [k, KIND_WORDS[k][1]]), ...(made.length ? [['made', 'Made in UGM']] : [])];
  const decades = [...new Set(input.catalog.machines.flatMap((e) => (e.year !== null ? [Math.floor(e.year / 10) * 10] : [])))].sort();
  const tallyLine = (counts: Record<Level, number>, words: Partial<Record<Level, string>>) =>
    `<p class="tally-levels">${(['verified', 'tested', 'described'] as Level[]).filter((l) => counts[l] > 0).map((l) => `<span><span class="swatch ${LEVEL_CLASS[l]}" aria-hidden="true"></span>${counts[l]} ${escape(words[l] ?? LEVEL_WORDS[l].machine.toLowerCase())}</span>`).join('')}</p>`;
  return `<header class="atlas-head">
<div class="atlas-title"><p class="eyebrow">Progress</p><h1>Every Machine, Every Game, One Language</h1>
<p class="lede">Each tile below is a machine or a game that UGM could describe: ${machinesTotal} machines, from consoles to the chips inside them, and ${gamesTotal + t.games.made} games. Its colour shows how far it has come. Pick a tile, and help fill in the grid.</p>
<p class="actions"><a class="button primary" href="/contribute/">How to help</a><a class="button" href="#evidence">See the evidence</a></p></div>
<div class="atlas-tally">
<figure class="tally"><figcaption><span class="tally-n">${describedMachines}</span><span class="tally-l">of ${machinesTotal} machines described</span></figcaption>${levelBar(t.machines, `Machines: ${SHOWN_LEVELS.map((l) => `${t.machines[l]} ${LEVEL_WORDS[l].machine.toLowerCase()}`).join(', ')}`)}${tallyLine(t.machines, {})}</figure>
<figure class="tally"><figcaption><span class="tally-n">${runnableGames}</span><span class="tally-l">of ${gamesTotal} games can run in Play</span></figcaption>${levelBar(t.games, `Games: ${SHOWN_LEVELS.map((l) => `${t.games[l]} ${LEVEL_WORDS[l].game.toLowerCase()}`).join(', ')}`)}${tallyLine(t.games, { described: 'can run' })}</figure>
<p class="tally-made"><span class="swatch lm" aria-hidden="true"></span>${plural(t.games.made, 'game')} made in UGM, ready to play</p>
<details class="atlas-key"><summary>What the colours mean</summary>${legendList()}</details>
</div></header>
<div class="atlas-tools" id="atlas-tools" hidden>
<p class="atlas-search"><input type="search" id="atlas-q" placeholder="Search machines and games" aria-label="Search machines and games" autocomplete="off" spellcheck="false"></p>
<div class="atlas-row"><span class="atlas-label">Show</span><div class="toggles" role="group" aria-label="Levels">${[...SHOWN_LEVELS, 'made' as Level].map((l) => `<button class="toggle-chip" aria-pressed="true" data-level="${l}"><span class="swatch ${LEVEL_CLASS[l]}" aria-hidden="true"></span>${escape(LEVEL_WORDS[l].machine)}</button>`).join('')}</div></div>
<div class="atlas-row"><span class="atlas-label">Kinds</span><div class="toggles" role="group" aria-label="Kinds">${kindButtons.map(([k, w]) => `<button class="toggle-chip" aria-pressed="false" data-kind="${k}">${escape(w)}</button>`).join('')}</div></div>
<div class="atlas-row"><label class="field">Tiles <select id="atlas-show"><option value="all">All</option><option value="machines">Machines</option><option value="games">Games</option></select></label>
<label class="field">Years <select id="atlas-era"><option value="">Any</option>${decades.map((d) => `<option value="${d}">${d}s</option>`).join('')}</select></label>
<label class="field">Order <select id="atlas-sort"><option value="kind">By kind</option><option value="old">Oldest first</option><option value="new">Newest first</option><option value="name">By name</option><option value="near">Closest to done</option></select></label>
<span id="atlas-count" class="atlas-count" aria-live="polite"></span></div>
</div>
<div class="atlas" id="atlas">
${kinds}
${madeCard}
</div>
<p class="atlas-missing"><a href="${REPOSITORY}/edit/main/catalog.json" class="cta"><span class="cta-title">Is something missing?</span><span class="cta-text">Every tile comes from catalog.json in the repository. Add a machine or a game to it, and the grid grows.</span><span class="cta-go" aria-hidden="true">→</span></a></p>
<aside class="atlas-detail" id="atlas-detail" hidden aria-labelledby="detail-name"></aside>`;
}

export function progressPage(input: SiteInput, policy: string): string {
  const claiming = input.machines.filter((m) => (m.claims?.claims.length ?? 0) > 0);
  const all = claiming.flatMap((m) => m.claims!.claims);
  const full = all.filter((c) => c.expect.passing === c.expect.total).length;
  const quiet = input.machines.filter((m) => (m.claims?.claims.length ?? 0) === 0);
  const sections = claiming.map((m) => `<section class="machine" id="${anchor(m.name, '')}">
<div class="machine-head"><h2>${escape(m.name)}</h2><p>${plural(m.claims!.claims.length, 'claim')} · <a href="/${APP}?machine=${encodeURIComponent(m.name)}">Open in Play</a></p></div>
${m.claims!.claims.map((c) => claimCard(m, c, input.history)).join('\n')}
</section>`);
  const none = quiet.map((m) => `<li><a href="/${APP}?machine=${encodeURIComponent(m.name)}">${escape(m.name)}</a> <span class="muted">${m.claims?.original ? 'made in UGM' : m.claims ? 'no claims yet' : 'no claims.json'}</span></li>`).join('');
  const recent = input.history?.recent.map((c) => `<li><a href="${commitUrl(c.hash)}"><code>${short(c.hash)}</code></a><span class="commit-subject">${escape(c.subject)}</span><time datetime="${escape(c.date)}">${escape(moment(c.date))}</time></li>`).join('') ?? '';
  const main = `<div class="wrap wide">
${grid(input)}
</div>
<div class="wrap">
<section class="evidence-head" aria-labelledby="evidence"><h2 id="evidence" class="section-title">The evidence, claim by claim</h2>
<p class="lede">How closely does each machine match the original? Each one is run against tests, and this part of the page shows the results. 9/10 tests means 9 of the 10 tests pass.</p>
<p class="note">Each claim lists its evidence, where the results its tests expect come from (checked on the original, or generated by another implementation, say), and the check that reruns it. The checks run on every change and fail if a result differs from its claim, so a result here can only change when its claim is updated to match. A check whose evidence needs a game that UGM may not distribute is rerun by people who own the game; its claim shows its recorded run, and says whether that run was made on the description as it is now. <a href="/#words">Glossary</a></p>
${historyNote(input.history)}</section>
<ul class="stats">
<li><span class="stat-n">${all.length}</span><span class="stat-l">claims</span></li>
<li><span class="stat-n">${full}</span><span class="stat-l">at their full total</span></li>
<li><span class="stat-n">${claiming.length}</span><span class="stat-l">machines making claims</span></li>
</ul>
<div class="scroll overview"><table><thead><tr><th>Machine</th><th>Claim</th><th>Evidence</th><th>Source</th><th>Expected results</th><th class="result-col">Result</th></tr></thead><tbody>${claiming.flatMap((m) => m.claims!.claims.map((c) => `<tr><td>${escape(m.name)}</td><td><a href="#${anchor(m.name, c.id)}"><code>${escape(c.id)}</code></a></td><td><span class="kind">${escape(c.evidence)}</span></td><td>${escape(c.source.name)}</td><td><span class="origin">${escape(ORIGIN_WORDS[c.source.origin.kind])}</span></td><td class="result-col"><span class="num">${c.expect.passing}/${c.expect.total} ${escape(c.expect.unit)}s</span>${bar(c.expect.passing, c.expect.total)}</td></tr>`)).join('')}</tbody></table></div>
${sections.join('\n')}
${none ? `<section class="machine quiet" aria-labelledby="no-claims"><div class="machine-head"><h2 id="no-claims">Making no claims</h2><p>A machine made in UGM is the original, so it has nothing to be compared with.</p></div><ul class="chips">${none}</ul></section>` : ''}
${recent ? `<section class="machine" aria-labelledby="recent"><div class="machine-head"><h2 id="recent">Latest commits</h2></div><ol class="commits">${recent}</ol></section>` : ''}
</div>`;
  return page({ path: 'progress/', title: 'Progress · UGM', description: 'Every machine and game that UGM could describe, what is done for each, and every claim with its evidence.', policy, licence: input.licence, main, script: 'web/progress.js', bodyClass: 'site progress' });
}

// ----- contributing ----------------------------------------------------------------------------------------------
//
// How anyone can help: test a game they own, tell about a machine they own, write a description or a check, or add
// to the catalog. The page's script (web/contribute.ts) fingerprints a person's files in their browser and fills in
// the form of a machine owner's report; the page sends nothing anywhere.

const field = (id: string, label: string, hint: string, area = false) =>
  `<label class="form-field" for="${id}"><span class="form-label">${escape(label)}</span><span class="form-hint">${escape(hint)}</span>${area ? `<textarea id="${id}" rows="3"></textarea>` : `<input id="${id}" class="text"${id === 'owner-machine' ? ' list="catalog-names" autocomplete="off"' : ''}>`}</label>`;

export function contributePage(input: SiteInput, policy: string): string {
  const t = tallies(input);
  const machinesTotal = SHOWN_LEVELS.reduce((n, l) => n + t.machines[l], 0);
  const near = closest(input, 3);
  const ways: [string, string, string][] = [
    ['game', 'Test a game you own', 'Run your own copy in Play, then report how it went. Your files stay with you.'],
    ['machine', 'Tell us about a machine you own', 'What is on its board, and what it does when it runs a test program: the ground truth that descriptions are checked against.'],
    ['describe', 'Describe a machine, or write a check', 'For people and for AI agents: every description and claim is accepted on the same checks.'],
    ['catalog', 'Add to the grid', 'A machine or a game that the grid is missing is one line of catalog.json away.'],
  ];
  const main = `<div class="wrap">
<header class="page-head"><p class="eyebrow">Contribute</p><h1>Help describe every game machine ever made</h1>
<p class="lede">No small team could describe every console, computer and arcade board, and check each one against the original. Many people can. ${machinesTotal - t.machines.none} of ${machinesTotal} machines in the grid are described so far; ${t.games.none} games are waiting for their machine.</p>
<p class="actions"><a class="button primary" href="/progress/">See what is left</a><a href="${REPOSITORY}" class="button">The repository</a></p></header>
<ul class="ways">${ways.map(([id, title, text]) => `<li><a href="#${id}"><span class="way-title">${escape(title)}</span><span class="way-text">${escape(text)}</span></a></li>`).join('')}</ul>

<section class="contribute-section" aria-labelledby="game"><h2 id="game" class="section-title">Test a game you own</h2>
<ol class="steps">
<li><a href="/progress/?show=games&amp;level=described">Find your game in the grid</a>. A game whose machine is described runs in Play now.</li>
<li>Open its machine in Play and load your own copy. It stays in your browser.</li>
<li>Play, and compare what you see with what you remember, or better, with the original machine.</li>
<li>Open <strong>Report how it ran</strong> under the game. It fills in a report with the fingerprints of your files (their SHA-256, never the files themselves) and opens it on GitHub, where you send it.</li>
</ol>
<p class="note">A report is not evidence by itself. It tells the project where to look, and the fingerprints let anyone with the same files rerun what you did. When a check runs those files and its result is recorded, the game’s tile turns tested.</p></section>

<section class="contribute-section" aria-labelledby="machine"><h2 id="machine" class="section-title">Tell us about a machine you own</h2>
<p class="section-lede">An original machine is the ground truth. What is printed on its chips, what its crystals run at, and what it does when it runs a published test program are the facts that every description is checked against. Results recorded on the original can become evidence that the checks rerun on every change.</p>
<form class="owner-form" id="owner-form" hidden>
${field('owner-machine', 'Machine', 'As the grid names it, if it is there.')}
${field('owner-model', 'Model and revision', 'The model number, and the board’s revision if it is printed on it.')}
${field('owner-region', 'Region', 'For example NTSC (North America), PAL (Europe) or Japan.')}
${field('owner-chips', 'Chips on the board', 'The markings on each chip, one per line.', true)}
${field('owner-clocks', 'Crystals and clocks', 'The frequencies printed on them, and any you measured, with how.', true)}
${field('owner-tests', 'Tests you ran on it, and what it did', 'The test program, its address and version, and the results your machine showed. You can attach photos or recordings on GitHub.', true)}
<div class="form-field"><span class="form-label">Fingerprints of your dumps</span><span class="form-hint">Choose the files you dumped from it, such as its BIOS or ROMs. They are read here, in your browser, only to compute their SHA-256; the report holds the fingerprints and never the files.</span>
<p class="row"><label class="button small">Choose files…<input id="owner-files" type="file" multiple></label> <button type="button" class="button small quiet" id="owner-clear" disabled>Clear</button></p>
<pre id="owner-prints" class="prints" hidden></pre></div>
<p class="row"><a class="button primary" id="owner-open" href="#">Open the report on GitHub</a> <button type="button" class="button" id="owner-copy">Copy the report</button> <span id="owner-status" class="muted" aria-live="polite"></span></p>
<p class="note">This page cannot send anything anywhere. What you enter goes to GitHub only when you open the report there and send it yourself.</p>
</form>
<noscript><p><a href="${escape(issueLink('machine-owner', TITLES.machineOwner('')))}" class="button primary">Open the form on GitHub</a></p></noscript>
<datalist id="catalog-names">${input.catalog.machines.map((e) => `<option value="${escape(e.name)}">`).join('')}</datalist></section>

<section class="contribute-section" aria-labelledby="describe"><h2 id="describe" class="section-title">Describe a machine, or write a check</h2>
<p class="section-lede">A machine is supported by writing its description in UGM’s one language, never by writing a new emulator. Its claims of accuracy name their evidence, and checks rerun them on every change.</p>
<ol class="steps">
<li>Pick a tile in <a href="/progress/">the grid</a>.${near.length ? ` The machines closest to described need the least new work: ${near.map((e) => `<a href="/progress/#grid-${e.id}">${escape(e.name)}</a>`).join(', ')}.` : ''}</li>
<li><a href="${escape(issueLink('take-on', TITLES.takeOn('')))}">Open a Take on issue</a>, so that others can join you instead of starting the same work. That issue is where the effort is coordinated, and it is closed when the effort ends.</li>
<li>Get the code and run every check:
<pre><code>git clone ${REPOSITORY}.git
cd ugm
npm ci
npm test</code></pre></li>
<li>Read the <a href="${REPOSITORY}#readme">README</a>. Its rules bind every change. A new machine is a directory of <code>machines/</code> holding its description, its <code>about.json</code> and its <code>claims.json</code>; nothing in the core changes for it.</li>
<li>Open a pull request. It is accepted when <code>npm test</code> passes and every claim it makes names evidence that anyone can rerun.</li>
</ol>
<p class="note">AI agents are welcome under the same rules: their work is accepted only when it passes the same checks as anyone’s. The repository’s CLAUDE.md, also read as AGENTS.md, points every agent at the README. Give your agent the Take on issue as its task.</p></section>

<section class="contribute-section" aria-labelledby="catalog"><h2 id="catalog" class="section-title">Add to the grid</h2>
<p class="section-lede">Every tile comes from <a href="${REPOSITORY}/blob/main/catalog.json"><code>catalog.json</code></a>. Add a machine, a part, or a game under the machine it was made for, and the grid grows. What UGM has done about a tile is never written there: it follows from the descriptions and their claims.</p>
<p class="actions"><a href="${REPOSITORY}/edit/main/catalog.json" class="button">Edit catalog.json on GitHub</a></p></section>

<section class="contribute-section" aria-labelledby="never"><h2 id="never" class="section-title">What UGM can never take</h2>
<ul class="never">
<li>A game, ROM, BIOS, firmware or key that you do not have the right to share. Fingerprints name them instead.</li>
<li>Anything that gets around copy protection or any other technical protection measure.</li>
<li>Photos, recordings or text that are not yours. Share your own under CC0 or CC BY 4.0.</li>
<li>Third-party code whose licence does not permit it, or without what its licence asks for.</li>
</ul></section>
</div>`;
  return page({ path: 'contribute/', title: 'Contribute · UGM', description: 'How anyone can help UGM describe every game machine: test a game you own, tell about a machine you own, or write a description.', policy, licence: input.licence, main, script: 'web/contribute.js', bodyClass: 'site contribute' });
}

// ----- words --------------------------------------------------------------------------------------------------

// The words that the site and the app use, each with its meaning in plain words, for a person who knows nothing
// of how games or computers work inside. The kinds of evidence are typed by EvidenceKind, so a new kind cannot be
// added to src/evidence.ts without its meaning here.
export const EVIDENCE_WORDS: Record<EvidenceKind, string> = {
  corpus: 'A set of tests, each with the results it expects, such as test programs for a processor or console. Where the expected results come from is stated separately, as the claim’s expected results.',
  trace: 'A recording of the original running. The description has to reproduce it step by step.',
  derivation: 'Taken from the original’s own code.',
  link: 'A simpler description of a machine, run side by side with the detailed one to check that the two agree. The detailed one is backed by one of the other kinds.',
};

// Where the expected results of a claim's evidence come from, typed by OriginKind as EVIDENCE_WORDS is by
// EvidenceKind.
export const ORIGIN_WORDS: Record<OriginKind, string> = {
  'recorded-from-original': 'Recorded from the original running',
  'checked-on-original': 'Checked on the original by the tests’ publisher',
  'generated-by-implementation': 'Generated by another implementation, not by the original',
  'written-from-specification': 'Written from a specification of the original',
  'derived-from-original-code': 'Derived from the original’s own code',
  'description-beneath': 'The detailed description in UGM that the simpler one is linked to',
  'not-stated': 'Not stated by the tests’ publisher',
};

export const WORDS: [string, string][] = [
  ['Machine', 'Anything UGM can run: a processor, a console, a computer, the virtual machine inside a game engine, or a game.'],
  ['Description', 'The code that defines a machine, written in UGM’s own language. Every description runs on the same engine.'],
  ['Content', 'The data a machine runs, like the file from a game cartridge. Games made in UGM come with theirs. For other machines, you load it yourself.'],
  ['Save state', 'A snapshot of a running machine that you can go back to.'],
  ['Lens', 'An editor for one part of a game’s content, like a picture or a number.'],
  ['Mod', 'Your edits to a game’s content, saved separately from the game. A mod doesn’t include the game.'],
  ['Claim', 'A statement that a description behaves like the original, along with the test results behind it. 9/10 tests means 9 of the 10 tests pass.'],
  ['Evidence', 'What a claim is based on. Each claim names one of these kinds, and a check that anyone can rerun.'],
  ['Expected results', 'Where the results that a claim’s tests expect come from, as the tests’ publisher states it. Each claim names one of these.'],
  ['Tick', 'The smallest step a machine takes. Each description defines its own, such as one clock cycle of a processor or one frame of a game.'],
  ['Root', 'The part of a description that runs as the whole machine. Some descriptions have more than one part that can run on its own.'],
  ['Tier', 'A way of running a description. The reference interpreter defines what a description means. The faster tiers (the closure tree, the compiled tier and the WebAssembly tier) have to produce exactly the same results, and are tested against it.'],
];

function wordList(): string {
  const term = (name: string, text: string, id: string) => `<div id="${id}"><dt>${escape(name)}</dt><dd>${escape(text)}</dd></div>`;
  return `<dl class="words">${WORDS.map(([name, text]) => {
    const own = term(name, text, `word-${name.toLowerCase().replace(/\s+/g, '-')}`);
    const sub = (words: Record<string, string>, prefix: string) => own.replace('</dd></div>', `</dd><dl class="words-sub">${Object.keys(words).map((k) => term(k, words[k], `${prefix}-${k}`)).join('')}</dl></div>`);
    if (name === 'Evidence') return sub(EVIDENCE_WORDS, 'evidence');
    if (name === 'Expected results') return sub(ORIGIN_WORDS, 'origin');
    return own;
  }).join('')}</dl>`;
}

// ----- the home page ---------------------------------------------------------------------------------------------

const IDEA = 'The idea';
const PRINCIPLES = 'What we hold to';

function articleList(articles: Article[]): string {
  return `<ol class="article-list">${articles.map((a) => `<li><a href="/articles/${a.slug}/"><time datetime="${a.date}">${day(a.date)}</time><span class="article-title">${a.titleHtml.replace(/<\/?a\b[^>]*>/g, '')}</span><span class="article-summary">${a.summary}</span></a></li>`).join('')}</ol>`;
}

// What a person can do with UGM: [title, text, link, link text].
const DO: [string, string, string, string][] = [
  ['Play games', 'Games made in UGM start right away. To play a game made for another machine, such as an old console, load a copy of that game that you own. UGM doesn’t include games made for other machines.', `/${APP}`, 'Go to the library'],
  ['Modify games', 'Some games let you edit their pictures, numbers, and other content on the page. Your edits are saved as a mod. A mod contains only your edits, not the game, so you can share it without sharing the game.', `/${APP}`, 'Pick a game'],
  ['Make games', 'Start from a copy of anything in the library: open it, choose Edit a copy, and edit its code. UGM checks the code as you type and shows where each error is. Your copy is saved in your browser, and you can export it as files.', `/${APP}`, 'Go to the library'],
];

// How UGM differs from what came before it: [title, text].
const DIFFERENT: [string, string][] = [
  ['Machines are written down, not programmed', 'An emulator is a program, usually written for one system, and even an emulator that runs many systems has separate code for each of them. In UGM, each system is a description in one language, and the engine contains nothing specific to any system. Adding a system never means writing a new emulator.'],
  ['Every accuracy claim can be rerun', 'Emulators usually describe their accuracy in compatibility lists and notes. Each of UGM’s claims names its evidence, such as a test suite, where the results that the evidence expects come from, such as the original hardware or another emulator, and a check that reruns it on every change. The results are public, including the tests that fail.'],
  ['Old and new games share one set of tools', 'Game engines make new games, and emulators run old ones. A game made in UGM is a description, just as a console is, so the same tools play, inspect, and modify both.'],
  ['One machine, described at more than one level', 'A processor can be described cycle by cycle, and again instruction by instruction. UGM runs the two descriptions side by side to check that they agree, and the most detailed description stays the ground truth.'],
];

const names = (list: MachineClaims[]) => list.map((m) => m.about!.name);
const playLink = (m: MachineClaims) => `/${APP}?machine=${encodeURIComponent(m.name)}`;

// UGM's own diagram (ugmGraph), with the machines that each kind of description holds beneath it.
function layers(input: SiteInput, claims: number): string {
  const described = input.machines.filter((m) => m.about && m.shelf);
  const systems = described.filter((m) => m.shelf === 'supply');
  const made = described.filter((m) => m.claims?.original && m.shelf === 'ready');
  const parts = described.filter((m) => m.shelf === 'inspect');
  const chip = (m: MachineClaims, kind: string) => `<li class="chip${kind}">${m.drawing ? `<a href="/${machinePath(m.name)}">${escape(m.about!.name)}</a>` : escape(m.about!.name)}</li>`;
  const group = (label: string, list: MachineClaims[], kind = '') => (list.length ? `<div class="layer-group"><p class="layer-group-label">${escape(label)}</p><ul class="chips-row">${list.map((m) => chip(m, kind)).join('')}</ul></div>` : '');
  return `<figure class="ugm-drawing" aria-labelledby="how">
<div class="dg-frame">${figureOf(ugmGraph(input, claims), 'ugm', 'How UGM is built: descriptions are elaborated into one Design, which one runtime runs in any of three tiers, reaching the hosts only through the host boundary; every claim of accuracy is rerun as evidence.', (h) => h)}</div>
<figcaption class="layers-caption"><p>Each machine is drawn the same way, from its own description. Select one to see how it is built.</p>
${group('Systems', systems)}${group('Made in UGM', made, ' made')}${group('Parts', parts, ' part')}
<p class="layers-evidence-line"><span>${claims}</span> claims, each rerun on every change. <a href="/progress/">See every result</a></p></figcaption>
</figure>`;
}

// The machines in the repository, with what their about.json says: the games made in UGM, the systems that run
// games a person supplies (with well-known games made for them), and the parts (with the machines that use them).
function gamesAndSystems(input: SiteInput): string {
  const described = input.machines.filter((m) => m.about && m.shelf);
  const made = described.filter((m) => m.claims?.original && m.shelf === 'ready');
  const systems = described.filter((m) => m.shelf === 'supply');
  const parts = described.filter((m) => m.shelf === 'inspect');
  const list = (items: string[]) => `<ul class="title-list">${items.map((x) => `<li>${escape(x)}</li>`).join('')}</ul>`;
  const card = (m: MachineClaims, body: string, links: string) => `<li><h4>${escape(m.about!.name)}</h4><p>${escape(m.about!.summary)}</p>${body}<p class="machine-links">${links}</p></li>`;
  const results = (m: MachineClaims) => [m.drawing ? `<a href="/${machinePath(m.name)}">How it is built</a>` : '',
    (m.claims?.claims.length ?? 0) > 0 ? `<a href="/progress/#${anchor(m.name, '')}">Test results</a>` : ''].filter(Boolean).join('<span aria-hidden="true"> · </span>');
  return `<div class="catalog">
${made.length ? `<section aria-labelledby="made"><h3 id="made">Made in UGM</h3><p class="catalog-note">Included with UGM, and ready to play.</p>
<ul class="machine-cards">${made.map((m) => card(m, '', [`<a href="${playLink(m)}">Play</a>`, results(m)].filter(Boolean).join('<span aria-hidden="true"> · </span>'))).join('')}</ul></section>` : ''}
${systems.length ? `<section aria-labelledby="systems"><h3 id="systems">Systems: bring your own games</h3><p class="catalog-note">A game named here was made for that system. No game has been checked one by one. How closely UGM matches each system is measured by its tests.</p>
<ul class="machine-cards">${systems.map((m) => card(m, m.about!.games.length ? `<p class="title-head">Games made for it include</p>${list(m.about!.games)}` : '', [`<a href="${playLink(m)}">Open</a>`, results(m)].filter(Boolean).join('<span aria-hidden="true"> · </span>'))).join('')}</ul></section>` : ''}
${parts.length ? `<section aria-labelledby="parts"><h3 id="parts">Parts, and the machines that use them</h3><p class="catalog-note">Each part can be run and inspected on its own. A machine named here is described in UGM only if it is listed above.</p>
<ul class="machine-cards">${parts.map((m) => card(m, m.about!.partOf.length ? `<p class="title-head">Used in</p>${list(m.about!.partOf)}` : '', results(m))).join('')}</ul></section>` : ''}
</div>`;
}

// The home page's first sentence, which is also its description for search engines and link previews.
const LEAD = 'One engine for playing, modifying, and making any game, past or future.';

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
<p class="hero-lede"><strong>${escape(LEAD)}</strong> Consoles, computers, and the games made in UGM are each written down as a description in one language, and UGM runs every description the same way. For each machine not made in UGM, tests that anyone can rerun show how closely UGM matches the original. You can use it in this browser now, with nothing to install.</p>
<p class="actions"><a class="button primary" href="/${APP}">Play</a><a class="button" href="#how">How it works</a><a class="button quiet" href="#technical">Technical details</a></p>
</div></section>
<section class="wrap" aria-labelledby="how"><h2 id="how" class="section-title">How it works</h2>
<p class="section-lede">Every machine in UGM runs through the same layers. Nothing in the engine is specific to one console or one game.</p>
${layers(input, claims)}</section>
<section class="wrap" aria-labelledby="different"><h2 id="different" class="section-title">What’s different</h2>
<ol class="how">${DIFFERENT.map(([title, text]) => `<li><h3>${escape(title)}</h3><p>${escape(text)}</p></li>`).join('')}</ol></section>
<section class="wrap" aria-labelledby="games"><h2 id="games" class="section-title">Games and systems</h2>
${gamesAndSystems(input)}</section>
<section class="wrap" aria-labelledby="do"><h2 id="do" class="section-title">What you can do here</h2>
<ul class="doing">${DO.map(([title, text, href, go]) => `<li><h3>${escape(title)}</h3><p>${escape(text)}</p><a href="${href}">${escape(go)} <span aria-hidden="true">→</span></a></li>`).join('')}</ul></section>
<section class="band"><div class="wrap"><ul class="stats">
<li><span class="stat-n">${machines}</span><span class="stat-l">machines in the library</span></li>
<li><span class="stat-n">${original}</span><span class="stat-l">made in UGM</span></li>
<li><span class="stat-n">${claims}</span><span class="stat-l">accuracy claims</span></li>
</ul><p class="band-more"><a href="/progress/">See the test results</a></p></div></section>
${latest.length ? `<section class="wrap" aria-labelledby="latest"><div class="section-head"><h2 id="latest" class="section-title">Articles</h2><a href="/articles/">All articles</a></div>${articleList(latest)}</section>` : ''}
<section class="wrap"><a class="cta" href="/${APP}"><span class="cta-title">Open the library</span><span class="cta-text">Everything in it runs in your browser.</span><span class="cta-go" aria-hidden="true">→</span></a></section>
<div class="technical" id="technical">
<section class="wrap technical-head" aria-labelledby="technical-title"><h2 id="technical-title" class="section-title">Technical details</h2>
<p class="lede">The project’s goals and rules, copied from its <a href="${REPOSITORY}#readme">README</a>.</p>
<p class="lede">${readme.tagline}</p></section>
<section class="wrap split" aria-labelledby="idea"><h2 id="idea">${escape(IDEA)}</h2><div class="prose">${idea}</div></section>
<section class="wrap" aria-labelledby="principles"><h2 id="principles" class="section-title">${escape(PRINCIPLES)}</h2>
<ol class="principles">${list.map((p, i) => `<li><div class="principle-name"><span class="principle-n">${i + 1}</span><h3>${p.name}</h3></div><div class="principle-text">${p.text ? `<p>${p.text}</p>` : ''}${p.items.length ? `<ul>${p.items.map((x) => `<li>${x}</li>`).join('')}</ul>` : ''}</div></li>`).join('')}</ol></section>
<section class="wrap" aria-labelledby="words"><h2 id="words" class="section-title">Glossary</h2>${wordList()}</section>
</div>`;
  return page({ path: '', title: readme.title, description: escape(LEAD), policy, licence: input.licence, main, bodyClass: 'site home' });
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

// ----- machines --------------------------------------------------------------------------------------------------

export const machinePath = (name: string): string => `machines/${name}/`;
const partAnchor = (path: string): string => `part-${(path || 'root').replace(/[^A-Za-z0-9_-]/g, '-')}`;

const LEGEND: [string, string][] = [
  ['part', 'A part. A number in its corner counts the parts inside it; select it to see them.'],
  ['memory', 'A memory, with its size.'],
  ['host', 'What crosses the host boundary: pictures, sound, buttons, keys, media and saves.'],
  ['edge', 'A connection: what one side computes is read by the other. Point at it to see the signals.'],
];

function legend(): string {
  const swatch = (k: string) => `<svg class="dg-swatch" viewBox="0 0 28 16" aria-hidden="true">${k === 'edge'
    ? '<path class="dg-edge" d="M2 8H24"/><path class="dg-arrow" d="M20 4.5L26 8L20 11.5z"/>'
    : `<g class="dg-${k}"><rect class="dg-box" x="1" y="2" width="26" height="12" rx="${k === 'host' ? 6 : k === 'memory' ? 2 : 4}"/></g>`}</svg>`;
  return `<ul class="dg-legend">${LEGEND.map(([k, t]) => `<li>${swatch(k)}<span>${escape(t)}</span></li>`).join('')}</ul>`;
}

function stateText(p: Part): string {
  const bits = p.bits;
  const regs = p.registers > 0 ? `${plural(p.registers, 'register')}` : '';
  const total = bits >= 8192 ? sizeText(8, Math.round(bits / 8)) : plural(bits, 'bit');
  return bits > 0 ? `${regs ? `${regs}; ` : ''}${total} of its own state` : '';
}

// One part of a machine, and the parts inside it, as a list that a person opens part by part. The page runs no
// script: a part opens when it is the page's target (its heading's link, or its box in a drawing), and the parts
// that hold it open with it.
function partItem(p: Part, d: Drawing, machine: string, up: string): string {
  const view = d.views.find((v) => v.part === p);
  const named = p.name && p.name !== p.component ? `${p.name} · ${p.component}` : p.component;
  const state = stateText(p);
  const id = partAnchor(p.path);
  return `<li class="part" id="${id}"><a class="part-head" href="#${id}"><span class="part-title">${escape(p.title)}</span><code class="part-name">${escape(named)}</code>${p.about ? `<span class="part-about">${escape(p.about)}</span>` : ''}</a>
<div class="part-body">${view ? figureOf(view.graph, `${machine}-${id}`, `Inside ${p.title}`, (h) => `#${partAnchor(h)}`) : ''}${state ? `<p class="part-state">${escape(state)}</p>` : ''}${p.children.length ? `<ul class="parts">${p.children.map((c) => partItem(c, d, machine, id)).join('')}</ul>` : ''}<p class="part-close"><a href="#${up}">Close</a></p></div></li>`;
}

export function machinePage(input: SiteInput, m: MachineClaims, policy: string): string {
  const d = m.drawing!;
  const about = m.about!;
  const top = d.views.find((v) => v.part === d.top);
  const chain: Part[] = [];
  for (let p: Part | undefined = d.root; p && p !== d.top; p = p.children[0]) chain.push(p);
  const links = [m.shelf !== 'inspect' ? `<a class="button primary" href="${playLink(m)}">${m.shelf === 'ready' ? 'Play' : 'Open'}</a>` : '',
    (m.claims?.claims.length ?? 0) > 0 ? `<a class="button" href="/progress/#${anchor(m.name, '')}">Test results</a>` : ''].filter(Boolean).join('');
  const clock = top?.graph.note ? `<p class="dg-note">Its clock runs at ${escape(top.graph.note)}.</p>` : '';
  const main = `<div class="wrap">
<header class="page-head"><p class="eyebrow">Machine</p><h1>${escape(about.name)}</h1><p class="lede">${escape(about.summary)}</p>${links ? `<p class="actions">${links}</p>` : ''}</header>
<section class="machine-section" aria-labelledby="built"><h2 id="built" class="section-title">How it is built</h2>
<p class="section-lede"><strong>${escape(d.top.title)}.</strong>${d.top.about ? ` ${escape(d.top.about)}` : ''}${chain.length ? ` Its description, <code>${escape(d.root.component)}</code>, holds it${chain.length > 1 ? ` inside ${chain.slice(1).map((p) => `<code>${escape(p.component)}</code>`).join(', ')}` : ''}.` : ''} The drawing is made from the description itself.</p>
<figure class="dg-frame">${top ? figureOf(top.graph, `${m.name}-top`, `How the ${about.name} is built`, (h) => `#${partAnchor(h)}`) : ''}${clock}</figure>
${legend()}</section>
${d.top.children.length ? `<section class="machine-section" aria-labelledby="parts"><h2 id="parts" class="section-title">Its parts</h2><p class="section-lede">Open a part to see what it holds.</p>
<ul class="parts">${d.top.children.map((c) => partItem(c, d, m.name, 'parts')).join('')}</ul></section>` : ''}
</div>`;
  return page({ path: machinePath(m.name), title: `${escape(about.name)} · UGM`, description: escape(about.summary), policy, licence: input.licence, main });
}

// ----- UGM's own diagram -----------------------------------------------------------------------------------------

// UGM drawn in the language of the machines' diagrams: descriptions, elaboration, the tiers of the runtime (from
// protocol.ts), the host boundary (its kinds from diagram.ts), the hosts, and the evidence beside them.
export function ugmGraph(input: SiteInput, claims: number): Graph {
  const described = input.machines.filter((m) => m.about && m.shelf);
  const count = (shelf: Shelf, original?: boolean) => described.filter((m) => m.shelf === shelf && (original === undefined || (m.claims?.original ?? false) === original)).length;
  const n = (k: number, unit: string) => plural(k, unit);
  return {
    note: '',
    edges: [
      { from: 'descriptions', to: 'elaboration', both: false, tip: 'source text' },
      { from: 'elaboration', to: 'runtime', both: false, tip: 'one flat, checked Design' },
      { from: 'runtime', to: 'boundary', both: true, tip: 'pixels, sound and saves out · buttons, keys, media and time in' },
      { from: 'boundary', to: 'hosts', both: true, tip: 'the only way in or out' },
      { from: 'runtime', to: 'evidence', both: false, tip: 'claims rerun on every change' },
    ],
    nodes: [
      { id: 'descriptions', kind: 'group', side: 'in', title: 'Descriptions', detail: 'one language', tip: 'Every machine, written as a description in one language', children: [
        { id: 'systems', kind: 'part', title: 'Systems', detail: n(count('supply'), 'machine'), tip: 'Consoles, computers and virtual machines that run games a person supplies', href: '#systems' },
        { id: 'made', kind: 'part', title: 'Made in UGM', detail: n(count('ready', true), 'game'), tip: 'Games made in UGM, ready to play', href: '#made' },
        { id: 'parts', kind: 'part', title: 'Parts', detail: n(count('inspect'), 'part'), tip: 'Processors and other parts, run and inspected on their own', href: '#parts' },
      ] },
      { id: 'elaboration', kind: 'stage', title: 'Elaboration', detail: 'names, widths, one Design', tip: 'Resolves every name, checks every width, and flattens the parts into one Design' },
      { id: 'runtime', kind: 'group', title: 'One runtime', detail: 'three tiers, one meaning', tip: 'Every way of running a Design gives the same states and outputs', children:
        TIERS.map((t) => ({ id: `tier-${t.choice}`, kind: 'stage' as const, title: t.name[0].toUpperCase() + t.name.slice(1), detail: '', tip: t.about })) },
      { id: 'evidence', kind: 'part', title: 'Evidence', detail: n(claims, 'claim'), tip: 'Each claim rests on tests for the original, a recording of it, or its own code', href: '/progress/' },
      { id: 'boundary', kind: 'group', title: 'The host boundary', detail: 'the only way in or out', tip: 'The single interface between the runtime and the world', children:
        (Object.keys(HOST_KINDS) as HostKind[]).map((k) => ({ id: `host-${k}`, kind: 'host' as const, icon: k, title: HOST_KINDS[k].name, detail: k, tip: HOST_KINDS[k].about })) },
      { id: 'hosts', kind: 'group', side: 'out', title: 'Hosts', detail: 'programs that use UGM', tip: 'Your game files stay with the host', children: [
        { id: 'site', kind: 'part', title: 'This website', detail: 'play/', tip: 'Runs every machine in your browser', href: `/${APP}` },
        { id: 'tests', kind: 'part', title: 'The tests', detail: 'npm test', tip: 'Run every claim' },
        { id: 'other', kind: 'part', title: 'Any other program', detail: '', tip: 'Anything that drives the host boundary' },
      ] },
    ],
  };
}

// ----- the whole site --------------------------------------------------------------------------------------------

// Every file of the site that is not one of the app's modules: path in dist/ -> content.
export function sitePages(input: SiteInput): Map<string, string> {
  const app = declaredPolicy(input.appPage);
  const policy = staticPolicy(app);
  const scripted = scriptedPolicy(app);
  const out = new Map<string, string>();
  out.set('index.html', homePage(input, policy));
  out.set(NOT_FOUND, notFound(input, policy));
  out.set('style.css', input.style);
  out.set('favicon.svg', FAVICON);
  out.set('progress/index.html', progressPage(input, scripted));
  out.set('contribute/index.html', contributePage(input, scripted));
  out.set('articles/index.html', articlesIndex(input, policy));
  for (const a of input.articles) out.set(`articles/${a.slug}/index.html`, articlePage(input, a, policy));
  for (const m of input.machines) if (m.about && m.drawing) out.set(`${machinePath(m.name)}index.html`, machinePage(input, m, policy));
  out.set('feed.xml', feed(input));
  if (!input.appPage.includes(NAV_MARK)) throw new Error(`web/index.html has no ${NAV_MARK}`);
  out.set(`${APP}index.html`, input.appPage.replace(NAV_MARK, navigation(APP)));
  const topLevel = [...new Set([...out.keys(), '_headers'].map((p) => p.split('/')[0]))].filter((p) => p !== '_headers');
  out.set('_headers', headersFile(app, topLevel, SCRIPTED));
  return out;
}

const NOT_FOUND = '404.html';

// The top-level paths whose pages run their own script (scriptedPolicy).
export const SCRIPTED = ['progress', 'contribute'];

// Where web/index.html takes the site's navigation bar.
export const NAV_MARK = '<!-- site navigation -->';
