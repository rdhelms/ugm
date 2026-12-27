// The site's static pages, its Atom feed and its headers file, generated at build from the repository: the
// README's own words for the home page, every machine's claims.json for the progress page, the history that git
// holds for the results over time, and articles/ for the articles. Nothing here is specific to one machine: every
// page follows from that data. Every text that comes from the repository reaches the HTML escaped.

import type { Claim, Claims, EvidenceKind, OriginKind, Runs } from '../../src/evidence.ts';
import { claimKey, type History } from './history.ts';
import { blocks, escape, inline, type Article } from './markdown.ts';
import { choicesAmong } from '../genres.ts';
import { byKind, claimAnchor, claimsUrl, pictureOf, playAddress, playedOf, readyToPlay, wordsFor, type About, type Listing, type Pictures, type Shelf } from '../listing.ts';
import { HOST_KINDS, sizeText, type HostKind, type Part, type viewsOf } from '../diagram.ts';
import { figureOf, type Graph } from '../drawing.ts';
import { TIERS } from '../protocol.ts';
import { directoryLevel, gameClaims, gameLevel, partsDescribed, type Catalog, type CatalogEntry, type Directory } from './catalog.ts';
import { KIND_WORDS, KINDS, LEVEL_CLASS, LEVEL_WORDS, LEVELS, type Level } from '../grid.ts';
import { issueLink, REPOSITORY, TITLES } from '../issues.ts';

export { REPOSITORY };

// The origin at which the site is served; every absolute URL the site generates starts with it.
export const ORIGIN = 'https://ugm.daventry.io';

// The path, below the site's root, of the app and of everything it loads.
export const APP = 'play/';

// The path of the page of every machine, below which each machine has its own.
const MACHINES = 'machines/';

// claims null: the directory holds no claims.json. about and shelf null: the directory holds no description.
export type Drawing = ReturnType<typeof viewsOf>;
// runs: its runs.json, null when it has none; basis: the basis of its sources now (runBasis), null when it has none.
// checked: how each of its claims that is checked at the commit the site is built from is checked, by claim id; a claim
// it does not hold is not checked at that commit.
export type MachineClaims = { name: string; claims: Claims | null; runs?: Runs | null; basis?: string | null; checked?: ReadonlyMap<string, Checked>; about: About | null; shelf: Shelf | null; drawing?: Drawing | null };

// How a claim is checked at the commit the site is built from: by kept runs of its check whose code and every file
// read are that commit's and whose results give the claim (test/kept.ts, proofOf), each named by the CI run that ran
// it and that run's commit (null: a run outside CI, which names no commit); or by its recorded run from a person's own
// copy (runs.json), made on the description as it is at that commit, whose result gives the claim.
export type Checked = { by: 'kept'; runs: ({ commit: string; run: string } | null)[] } | { by: 'recorded' };

export type SiteInput = {
  readme: string; // README.md
  licence: string; // package.json's licence field
  library: Listing[]; // what the library shows of each machine
  pictures: Pictures; // the pictures of games that the site holds
  appPage: string; // web/index.html
  style: string; // web/style.css
  machines: MachineClaims[];
  articles: Article[];
  history: History | null; // null: the build had no git history
  catalog: Catalog; // catalog.json
};

// ----- policies --------------------------------------------------------------------------------------------------

export const POLICY_META = /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/;

// The content security policy that a page declares in its <meta http-equiv="Content-Security-Policy">.
export function declaredPolicy(html: string): string {
  const m = POLICY_META.exec(html);
  if (!m) throw new Error('the page declares no content security policy');
  return m[1];
}

// The policy of the pages that run no script: the app's policy (web/index.html, the single source) with every
// directive that admits a script or a worker, or a connection (which the app makes only to play together), set to
// 'none'.
export function staticPolicy(app: string): string {
  const directives = app.split(';').map((d) => d.trim()).filter(Boolean).map((d) => d.split(/\s+/));
  for (const name of ['script-src', 'worker-src', 'connect-src']) {
    const d = directives.find(([k]) => k === name);
    if (d) d.splice(1, d.length - 1, "'none'");
    else directives.push([name, "'none'"]);
  }
  return directives.map((d) => d.join(' ')).join('; ');
}

// The policy of a page that runs its own script and nothing else: the static policy with scripts from the site's own
// origin. It admits no worker and no connection: the page can send nothing anywhere.
export function scriptedPolicy(app: string): string {
  return staticPolicy(app).replace("script-src 'none'", "script-src 'self'");
}

// Cloudflare Pages' _headers: every response says how its type is to be read, sends no referrer, and, but for scripts
// and style sheets, forbids every proxy to transform it, so that no proxy adds a script to a page (Cloudflare's Web
// Analytics adds one to the pages of a zone that enables it). Compressing is a transformation too, so Cloudflare sends
// compressed only what does not forbid it: scripts and style sheets, which are most of what the app loads. A response's caching is Pages' default, public, max-age=0, must-revalidate. The app and
// everything it loads, by its own address (APP) or by that of a version (AT), get the app's policy, which a worker takes from its own response; the top-level paths in
// `scripted` get the scripted policy; every other path of the site gets the static policy. A header that
// two rules give one path is sent with both values, and a browser enforces both policies, so the rules for these policies
// match disjoint paths. The service worker (web/offline-worker.ts) alone has a policy that lets it load the site's own files, which it answers
// the pages with, and nothing else; it may answer every page of the site, and not only those beside its script.
export function headersFile(appPolicy: string, topLevel: string[], scripted: string[] = []): string {
  // null: the header, as an earlier rule gives it, is not sent.
  const rule = (path: string, headers: [string, string | null][]) => `${path}\n${headers.map(([k, v]) => (v === null ? `  ! ${k}\n` : `  ${k}: ${v}\n`)).join('')}`;
  const caching = 'public, max-age=0, must-revalidate';
  const pathOf = (p: string) => (p === 'index.html' ? '/' : p.includes('.') ? `/${p}` : `/${p}/*`);
  const paths = [...new Set(topLevel.filter((p) => `${p}/` !== APP))].sort();
  return [
    rule('/*', [['X-Content-Type-Options', 'nosniff'], ['Referrer-Policy', 'no-referrer'], ['Cache-Control', `${caching}, no-transform`]]),
    ...['/*.js', '/*.css', '/*.json'].map((p) => rule(p, [['Cache-Control', null], ['Cache-Control', caching]])),
    ...[`/${APP}*`, `${AT}*`].map((p) => rule(p, [['Content-Security-Policy', appPolicy]])),
    rule(`/${APP}web/offline-worker.js`, [['Content-Security-Policy', null], ['Content-Security-Policy', staticPolicy(appPolicy).replace("connect-src 'none'", "connect-src 'self'")], ['Service-Worker-Allowed', '/']]),
    ...paths.map((p) => rule(pathOf(p), [['Content-Security-Policy', scripted.includes(p) ? scriptedPolicy(appPolicy) : staticPolicy(appPolicy)]])),
  ].join('\n');
}

// ----- versions --------------------------------------------------------------------------------------------------

// A browser may keep a script or a style sheet for hours (Cloudflare tells it to keep each for four, whatever _headers
// says) and use it beside a newer page, or beside newer scripts, that it does not fit. So the address by which a page
// names one starts with /at/<version>/, the version of the site's scripts and style sheets (build.ts, versionOf), and what
// a script loads by an address relative to its own, workers included, has the same start. When any script or style sheet
// changes, each has a new address, for which a browser has kept nothing. The site's files stand at their own addresses
// alone: _redirects has the host answer /at/<any version>/<path> with the file at /<path> as it is now, so a page that was
// opened before a release can still load what it has not loaded yet.
const AT = '/at/';
export const redirectsFile = (): string => `${AT}:version/* /:splat 200\n`;

// A page with each script and style sheet that it names at its address of the version. A page names each by its path from
// the site's root.
export const atVersion = (html: string, version: string): string =>
  html.replace(/(<script\b[^>]*? src="|<link rel="stylesheet" href=")\/(?!\/)/g, `$1${AT}${version}/`);

// ----- text ------------------------------------------------------------------------------------------------------

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// A date as "28 Nov 2026", in UTC.
export const day = (iso: string): string => {
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};
const utc = (iso: string): string => new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso).toISOString().replace('.000Z', 'Z');
const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;
const short = (hash: string) => hash.slice(0, 7);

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

// What a browser needs to install the site as an app of the device (web/offline.ts), which opens the library.
const ICONS = [180, 192, 512].map((size) => ({ path: `${APP}icons/${size}.png`, size }));
const manifestFile = (): string => `${JSON.stringify({
  name: 'Universal Game Machine', short_name: 'UGM', description: 'Play games of many machines, change them, and make your own.',
  id: `/${APP}`, start_url: `/${APP}`, scope: '/', display: 'standalone', background_color: '#fbfbfd', theme_color: '#fbfbfd',
  icons: ICONS.map(({ path, size }) => ({ src: `/${path}`, sizes: `${size}x${size}`, type: 'image/png', purpose: 'any maskable' })),
}, null, 2)}\n`;

// The icons of the app, by their paths: the logo's shapes on a ground of its tile's colour that fills the icon, since each device cuts icons
// to a shape of its own.
export const appIcons = (): { path: string; size: number; rgba: Uint8Array }[] => ICONS.map(({ path, size }) => {
  const shapes = [...FAVICON.matchAll(/<rect fill="#([0-9a-f]{6})" x="(.+?)" y="(.+?)" width="(.+?)" height="(.+?)" rx="(.+?)"\/>/g)].map((m) => ({ colour: [0, 2, 4].map((k) => parseInt(m[1].slice(k, k + 2), 16)), of: m.slice(2).map(Number) }));
  const [ground, ...marks] = shapes;
  const rgba = new Uint8Array(4 * size * size);
  const FINE = 4; // each pixel is the mean of FINE x FINE points
  for (let p = 0; p < size * size; p++) {
    const sum = [0, 0, 0];
    for (let q = 0; q < FINE * FINE; q++) {
      const x = ((p % size) + ((q % FINE) + 0.5) / FINE) * (24 / size), y = (Math.floor(p / size) + (Math.floor(q / FINE) + 0.5) / FINE) * (24 / size);
      const on = marks.find(({ of: [left, top, width, height, r] }) => {
        const dx = Math.abs(x - left - width / 2) - width / 2, dy = Math.abs(y - top - height / 2) - height / 2;
        return dx <= 0 && dy <= 0 && Math.hypot(Math.max(0, dx + r), Math.max(0, dy + r)) <= r;
      }) ?? ground;
      on.colour.forEach((c, k) => { sum[k] += c; });
    }
    rgba.set([...sum.map((c) => Math.round(c / FINE ** 2)), 255], 4 * p);
  }
  return { path, size, rgba };
});

const LINKS: [string, string][] = [[`/${APP}`, 'Play'], ['/progress/', 'Progress'], ['/contribute/', 'Contribute'], ['/articles/', 'Articles']];

// The navigation bar at the top of every page; `path` is the page's own path below the root ('' for the home page).
export function navigation(path: string): string {
  const current = (href: string) => (path !== '' && `/${path}`.startsWith(href) ? ' aria-current="page"' : '');
  return `<header class="nav"><nav class="nav-inner" aria-label="Site">
<a class="brand" href="/" aria-label="UGM"${path === '' ? ' aria-current="page"' : ''}>${LOGO}<span>UGM</span></a>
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

// Where a claim's expected results come from, in the words of ORIGIN_WORDS.
function originLine(c: Claim): string {
  const source = /^https?:\/\//.test(c.source.url) ? `<a href="${escape(c.source.url)}">${escape(c.source.name)}</a>` : escape(c.source.name);
  return `Tests: ${source}. Expected results: ${escape(ORIGIN_WORDS[c.source.origin.kind].charAt(0).toLowerCase() + ORIGIN_WORDS[c.source.origin.kind].slice(1))}.`;
}

// Whether a claim is checked at the commit the site is built from, and by which runs (Checked). A claim judged by a
// recorded run that is checked says nothing here: rerunBy says that its recorded run is current.
function checkedLine(m: MachineClaims, c: Claim): string {
  const k = m.checked?.get(c.id);
  const recorded = m.runs?.runs.some((r) => r.check === c.check) ?? false;
  if (!k) return `<p class="claim-unchecked"><strong>Not checked at the commit this site was built from.</strong>${recorded ? '' : ' No run of its check on that commit’s code and files is kept yet; every check reruns each night.'}</p>`;
  if (k.by === 'recorded') return '';
  const seen = new Set<string>();
  const runs = k.runs.filter((r) => { const key = JSON.stringify(r); return seen.has(key) ? false : (seen.add(key), true); });
  const words = runs.map((r) => r === null ? 'a run outside CI'
    : `CI run <a href="${REPOSITORY}/actions/runs/${encodeURIComponent(r.run)}">${escape(r.run)}</a> of commit <a href="${REPOSITORY}/commit/${encodeURIComponent(r.commit)}"><code>${escape(r.commit.slice(0, 7))}</code></a>`);
  const list = words.length === 1 ? words[0] : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
  return `<p class="claim-checked">Checked by ${list}, on the code and files of the commit this site was built from.</p>`;
}

// Who reruns a claim's check, said only when it is not CI: a check with a recorded run reads a person's own copy of a
// game, so anyone with their own copy reruns it, and the run is current or due to be rerun.
function rerunBy(m: MachineClaims, c: Claim): string {
  const run = m.runs?.runs.find((r) => r.check === c.check);
  if (!run) return '';
  const state = run.basis === m.basis
    ? 'its recorded run was made on the description as it is now'
    : '<strong>its recorded run was made on an earlier description</strong>, so it is due to be rerun';
  return `<p class="claim-rerun">Rerun by anyone with their own copy of the game, whose files the check names by their SHA-256; ${state}.</p>`;
}

// Claims, each with its statement, its result and where its expected results come from, and a link to the claims file
// that states every detail of them. Each claim's item is the target of its anchor (claimAnchor).
function claimList(m: MachineClaims, claims: readonly Claim[]): string {
  const items = claims.map((c) => `<li id="${claimAnchor(c.id)}"><p class="claim-result"><span class="num">${c.expect.passing}/${c.expect.total} ${escape(c.expect.unit)}s pass</span>${bar(c.expect.passing, c.expect.total)}</p>
<p class="claim-statement">${escape(c.statement)}</p><p class="claim-from">${originLine(c)}</p>${checkedLine(m, c)}${rerunBy(m, c)}</li>`).join('');
  return `<ul class="claim-list">${items}</ul>
<p class="claims-more"><a href="${REPOSITORY}/blob/main/machines/${encodeURIComponent(m.name)}/claims.json">Every detail on GitHub</a></p>`;
}

// A tile's claims, for its panel: how many there are and how many state their full total, with a link to where its
// claims page shows them (the first of them, when they are some of a directory's claims). Hidden in the wall; the
// script copies it into the panel. The claims themselves are on the claims page, so that the progress page's size
// does not grow with the words of the claims.
function claimLink(m: MachineClaims, claims: readonly Claim[]): string {
  if (claims.length === 0) return '';
  const full = claims.filter((c) => c.expect.passing === c.expect.total).length;
  const all = claims.length === (m.claims?.claims.length ?? 0);
  return `<div class="claims"><h3>${claims.length === 1 ? 'Its claim' : `Its ${claims.length} claims`}</h3><p class="claims-tally">${full} of ${claims.length} at ${claims.length === 1 ? 'its' : 'their'} full total</p>
<p class="claims-more"><a href="${claimsUrl(m.name, all ? undefined : claims[0].id)}">Each claim, with its result and evidence</a></p></div>`;
}

// A directory's claims page: every claim of the directory, in the order of its claims.json.
export function claimsPage(input: SiteInput, m: MachineClaims, policy: string): string {
  const name = m.about?.name ?? m.name;
  const claims = m.claims!.claims;
  const main = `<div class="wrap">
<header class="page-head"><p class="eyebrow">Claims</p><h1>${escape(name)}</h1><p class="lede">${claims.length === 1 ? 'Its claim' : `Its ${claims.length} claims`}, each with its result and the evidence that it rests on.</p>
<p class="actions"><a class="button" href="/progress/#grid-${encodeURIComponent(m.name)}">Its tile in the progress grid</a></p></header>
<section class="claims-page">${claimList(m, claims)}</section>
</div>`;
  return page({ path: claimsPath(m.name), title: `Claims of ${escape(name)} · UGM`, description: `The claims of ${escape(name)}, each with its result and the evidence that it rests on.`, policy, licence: input.licence, main });
}

export const claimsPath = (name: string): string => `claims/${name}/`;

// ----- the grid of every machine and game ---------------------------------------------------------------------------
//
// The progress page opens with every entry of the catalog (catalog.ts) and the games made for each, as one wall of
// small named tiles whose colour is their level, as the repository shows it: a machine's tile, then a tile for each of
// its games. What is known about a machine (its claims, its parts, its games' levels) is in the page beside its tile,
// for the panel that the script (web/progress.ts) opens on it; the script also adds searching, filtering and sorting.

export const directoryOf = (m: MachineClaims): Directory => ({ name: m.name, claims: m.claims, described: m.about !== null, checked: new Set(m.checked?.keys() ?? []) });

// The levels as the grid shows them, from the most done; `made` stands apart.
const SHOWN_LEVELS: Level[] = ['verified', 'tested', 'described', 'none'];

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

// A game's tile, followed by its claims: those of its own directory, or else those of its machine that name it.
function gameTile(g: { title: string; machine: string | null }, e: CatalogEntry, input: SiteInput, dirs: ReadonlyMap<string, Directory>): string {
  const level = gameLevel(g, dirs.get(e.id), dirs);
  const own = g.machine !== null ? input.machines.find((x) => x.name === g.machine) : undefined;
  const machine = input.machines.find((x) => x.name === e.id);
  const claims = own ? claimLink(own, own.claims?.claims ?? []) : machine ? claimLink(machine, gameClaims(dirs.get(e.id), g.title)) : '';
  return `<li><button class="g ${LEVEL_CLASS[level]}"${g.machine ? ` data-dir="${escape(g.machine)}"` : ''}>${escape(g.title)}</button>${claims}</li>`;
}

// A machine's tile: its kind, year, maker and level; what has been done about it (its claims, or how many of its parts
// are described); and its games, with how many of them can run and how many are tested and verified.
function machineCard(e: CatalogEntry, input: SiteInput, dirs: ReadonlyMap<string, Directory>): string {
  const d = dirs.get(e.id);
  const level = directoryLevel(d);
  const m = input.machines.find((x) => x.name === e.id);
  const parts = e.parts.length ? `${partsDescribed(e, dirs)}/${e.parts.length}` : '';
  const data = [`data-id="${e.id}"`, `data-kind="${e.kind}"`, e.parts.length ? `data-partids="${e.parts.join(' ')}"` : '', e.year !== null ? `data-year="${e.year}"` : '', `data-maker="${escape(e.maker)}"`,
    level !== 'none' ? `data-dir="${e.id}"` : '', m?.drawing ? 'data-drawn' : '',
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
${facts ? `<p class="mc-facts">${facts}</p>` : ''}${m ? claimLink(m, claims) : ''}${parts ? `<p class="mc-parts">${partsDescribed(e, dirs)} of ${plural(e.parts.length, 'part')} described</p>` : ''}${games ? `<p class="mc-sub">${games}</p>
<ul class="gs">${e.games.map((g) => gameTile(g, e, input, dirs)).join('')}</ul>` : ''}</article>`;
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
  // Every tile at once, machines and games together, from the most done; the tiles not yet begun come last.
  const all = zero();
  for (const l of LEVELS) all[l] = t.machines[l] + t.games[l];
  const tiles = LEVELS.reduce((n, l) => n + all[l], 0);
  const filled = tiles - all.none;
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
  return `<header class="atlas-head">
<div class="atlas-title"><p class="eyebrow">Progress</p><h1>Every machine, every game, one language</h1>
<p class="atlas-sub">How far UGM has come, one tile at a time. Each tile is a machine or a game.</p>
<p class="atlas-links"><a href="/contribute/">How to help</a></p></div>
<figure class="atlas-map"><figcaption><strong>${filled}</strong> of ${tiles} tiles filled in so far</figcaption>
<div class="minimap" id="minimap"></div>
<details class="atlas-key"><summary>What the colours mean</summary>${legendList()}</details></figure>
</header>
<div class="atlas-tools" id="atlas-tools" hidden>
<p class="atlas-search"><input type="search" id="atlas-q" placeholder="Search machines and games" aria-label="Search machines and games" autocomplete="off" spellcheck="false"></p>
<div class="atlas-row"><span class="atlas-label">Show</span><div class="toggles" role="group" aria-label="Levels">${[...SHOWN_LEVELS, 'made' as Level].map((l) => `<button class="toggle-chip" aria-pressed="true" data-level="${l}"><span class="swatch ${LEVEL_CLASS[l]}" aria-hidden="true"></span>${escape(LEVEL_WORDS[l].machine)}<span class="chip-n">${all[l]}</span></button>`).join('')}</div></div>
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
  const main = `<div class="wrap wide">
${grid(input)}
</div>`;
  return page({ path: 'progress/', title: 'Progress · UGM', description: 'Every machine and game that UGM could describe, what is done for each, and the claims that back it.', policy, licence: input.licence, main, script: 'web/progress.js', bodyClass: 'site progress' });
}

// ----- contributing ----------------------------------------------------------------------------------------------
//
// How anyone can help: test a game they own, write a description or a check, or add to the catalog. The page runs no
// script.

export function contributePage(input: SiteInput, policy: string): string {
  const t = tallies(input);
  const machinesTotal = SHOWN_LEVELS.reduce((n, l) => n + t.machines[l], 0);
  const near = closest(input, 3);
  const ways: [string, string, string][] = [
    ['game', 'Test a game you own', 'Run your own copy in Play, then report how it went. Your files stay with you.'],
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

<section class="contribute-section" aria-labelledby="describe"><h2 id="describe" class="section-title">Describe a machine, or write a check</h2>
<p class="section-lede">A machine is supported by writing its description in UGM’s one language, never by writing a new emulator. Its claims of accuracy name their evidence, and checks rerun them each night.</p>
<ol class="steps">
<li>Pick a tile in <a href="/progress/">the grid</a>.${near.length ? ` The machines closest to described need the least new work: ${near.map((e) => `<a href="/progress/#grid-${e.id}">${escape(e.name)}</a>`).join(', ')}.` : ''}</li>
<li><a href="${escape(issueLink('take-on', TITLES.takeOn('')))}">Open a Take on issue</a>, so that others can join you instead of starting the same work. That issue is where the effort is coordinated, and it is closed when the effort ends.</li>
<li>Get the code and run every check:
<pre tabindex="0"><code>git clone ${REPOSITORY}.git
cd ugm
npm ci
npm test</code></pre></li>
<li>Read the <a href="${REPOSITORY}#readme">README</a>. Its rules bind every change. A new machine is a directory of <code>machines/</code> holding its description, its <code>about.json</code> and its <code>claims.json</code>; nothing in the core changes for it.</li>
<li>Open a pull request. It is accepted when <code>npm test</code> passes and every claim it makes names evidence that anyone can rerun.</li>
</ol>
<p class="note">If you own the original machine, what it does is the strongest evidence. Record what it shows when it runs a published test program, and write a claim whose expected results are that recording: a check reruns the claim each night, and a machine whose claims pass in full on results from the original is verified.</p>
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
  return page({ path: 'contribute/', title: 'Contribute · UGM', description: 'How anyone can help UGM describe every game machine: test a game you own, write a description or a check, or add to the grid.', policy, licence: input.licence, main, bodyClass: 'site contribute' });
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
  'simulated-from-die-netlist': 'Simulated from the original’s transistor netlist, traced from photographs of its chip; not recorded from the original',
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
    const sub = (words: Record<string, string>, prefix: string) => own.replace('</dd></div>', `<dl class="words-sub">${Object.keys(words).map((k) => term(k, words[k], `${prefix}-${k}`)).join('')}</dl></dd></div>`);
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
  ['Play a game you own', 'Open its file, or a .zip of it, and UGM finds the machine that plays it: a console, a handheld, a computer or an arcade board. The file stays in your browser.', `/${APP}#open-game`, 'Open a game'],
  ['Change a game while it plays', 'Choose Change beside a running game. Paint on its pictures, rewrite its words and its music, or find its score or its lives and change the rule behind them.', `/${APP}#ready`, 'Pick a game to change'],
  ['Make a game', 'Start from a small game and make it yours: draw its tiles, paint its levels, and change its rules while it runs. It’s kept in your browser, and you can give it to a friend by a link.', `/${APP}#make-game`, 'Pick one to start from'],
  ['See how a machine works', 'Every machine here is drawn from its own description. See which chips it has and how they connect, then look inside it while a game runs.', `/${MACHINES}`, 'See the machines'],
];

// How UGM differs from what came before it: [title, text].
const DIFFERENT: [string, string][] = [
  ['Machines are written down, not programmed', 'An emulator is a program, usually written for one system, and even an emulator that runs many systems has separate code for each of them. In UGM, each system is a description in one language, and the engine contains nothing specific to any system. Adding a system never means writing a new emulator.'],
  ['Every accuracy claim can be rerun', 'Emulators usually describe their accuracy in compatibility lists and notes. Each of UGM’s claims names its evidence, such as a test suite, where the results that the evidence expects come from, such as the original hardware or another emulator, and a check that reruns it each night. The results are public, including the tests that fail.'],
  ['Old and new games share one set of tools', 'Game engines make new games, and emulators run old ones. A game made in UGM is a description, just as a console is, so the same tools play, inspect, and modify both.'],
  ['One machine, described at more than one level', 'A processor can be described cycle by cycle, and again instruction by instruction. UGM runs the two descriptions side by side to check that they agree, and the most detailed description stays the ground truth.'],
];

const playLink = (machine: string, game?: string) => `/${APP}${playAddress(machine, game)}`;

// UGM's own diagram (ugmGraph).
function layers(input: SiteInput, claims: number): string {
  return `<figure class="ugm-drawing" aria-labelledby="how">
<div class="dg-frame">${figureOf(ugmGraph(input, claims), 'ugm', 'How UGM is built: descriptions are elaborated into one Design, which one runtime runs in any of three tiers, reaching the hosts only through the host boundary; every claim of accuracy is rerun as evidence.', (h) => h)}</div>
<figcaption class="layers-caption"><p>Each machine is drawn the same way, from its own description. <a href="/${MACHINES}">See how each one is built</a></p>
<p class="layers-evidence-line"><span>${claims}</span> claims, each rerun each night. <a href="/progress/">See every result</a></p></figcaption>
</figure>`;
}

// A picture of a game in the frame of its card, in the shape that its machine's display gave it. The page's policy allows no
// style of an element's own, so an SVG image gives it the shape.
function framedPicture({ width, height }: { width: number; height: number }, path: string): string {
  return `<span class="card-frame whole" aria-hidden="true"><svg class="now-picture" viewBox="0 0 ${width} ${height}"><image href="/${APP}${path}" width="${width}" height="${height}" preserveAspectRatio="none"/></svg></span>`;
}

// How well a machine is known, by what the catalog lists: how many games were made for it, and how many machines have it as a part.
function knownFor(catalog: Catalog): (machine: Listing) => number {
  const n = new Map(catalog.machines.map((e) => [e.id, e.games.length]));
  for (const part of catalog.machines.flatMap((e) => e.parts)) n.set(part, (n.get(part) ?? 0) + 1);
  return (m) => n.get(m.name) ?? 0;
}
const bestKnown = (input: SiteInput, list: readonly Listing[]): Listing[] => {
  const known = knownFor(input.catalog);
  return [...list].sort((a, b) => known(b) - known(a));
};

// Some of the games that the library offers ready to play, each started by one press: one for each machine, from the best
// known of them. A build that has pictures of some games shows those. Below them, links to those of one genre each, and to those
// for more than one player.
const NOW = 8;
function playNow(input: SiteInput): string {
  const ready = readyToPlay(bestKnown(input, input.library)).map(({ machine, game }) => {
    const path = pictureOf(machine.name, game?.id ?? machine.name);
    return { machine, game, path, size: input.pictures[path] };
  });
  if (ready.length === 0) return '';
  const pictured = ready.filter((r) => r.size);
  return `<section class="wrap now" aria-labelledby="now"><div class="section-head"><h2 id="now" class="section-title">Play one now</h2><a href="/${APP}#ready">All ${ready.length} games</a></div>
<ul class="now-games">${(pictured.length > 0 ? pictured : ready).slice(0, NOW).map(({ machine, game, path, size }) =>
    `<li><a class="card" href="${escape(playLink(machine.name, game?.id))}">${size ? framedPicture(size, path) : ''}<h3>${escape((game ?? machine.about).name)}</h3><span class="kicker${game ? '' : ' original'}">${game ? escape(machine.about.name) : 'Made in UGM'}</span></a></li>`).join('')}</ul>
<ul class="toggles choices" aria-label="Games by what they are like to play">${choicesAmong(readyToPlay(input.library).map(playedOf)).map(({ choice, words, n }) => `<li><a class="toggle-chip" href="/${APP}?ready=${choice}#ready">${escape(words)} <span class="chip-n">${n}</span></a></li>`).join('')}</ul>
</section>`;
}

// How many machines of each kind UGM has, with the names of the best known.
const NAMED = 3;
function kindsOfMachines(input: SiteInput): string {
  return `<ul class="kind-tiles">${byKind(input.library).map(({ kind, of }) =>
    `<li><a href="/${MACHINES}#${kind}"><span class="kind-n">${of.length}</span><span class="kind-name">${escape(wordsFor(kind)[of.length === 1 ? 0 : 1])}</span><span class="kind-known">${bestKnown(input, of).slice(0, NAMED).map((m) => escape(m.about.name)).join(', ')}${of.length > NAMED ? ' and more' : ''}</span></a></li>`).join('')}</ul>`;
}

// The home page's opening line, which is also its description for search engines and link previews: the first sentence of the
// README's tagline, so that the two say the same.
const lead = (readme: Readme): string => readme.taglineText.split(/(?<=\.)\s+/)[0];

export function homePage(input: SiteInput, policy: string): string {
  const readme = readReadme(input.readme);
  const idea = blocks(section(readme, IDEA).join('\n'), 'README.md');
  const list = principles(section(readme, PRINCIPLES));
  const claims = input.machines.reduce((n, m) => n + (m.claims?.claims.length ?? 0), 0);
  const latest = input.articles.slice(0, 3);
  const main = `<section class="hero"><div class="wrap">
<h1 class="display">${readme.title.replace(/\s*(\([^()]+\))$/, ' <span class="muted">$1</span>')}</h1>
<p class="hero-lede"><strong>${lead(readme)}</strong> Consoles, computers, arcade boards and new games are all written in it, and one engine runs them. Play them, change them, and make your own, in this browser with nothing to install.</p>
<p class="actions"><a class="button primary" href="/${APP}">Play</a><a class="button" href="/${APP}#open-game">Open your own game</a><a class="button quiet" href="#how">How it works</a></p>
</div></section>
${playNow(input)}
<section class="wrap" aria-labelledby="do"><h2 id="do" class="section-title">What you can do here</h2>
<ul class="doing">${DO.map(([title, text, href, go]) => `<li><h3>${escape(title)}</h3><p>${escape(text)}</p><a href="${href}">${escape(go)} <span aria-hidden="true">→</span></a></li>`).join('')}</ul>
<p class="easier">Every game can be made easier to play. Slow it down, let one press of a button last until the next, soften its flashing, or move its colours apart: open a game, and see Controls and The picture below it.</p></section>
<section class="wrap" aria-labelledby="machines"><div class="section-head"><h2 id="machines" class="section-title">${input.library.length} machines, one language</h2><a href="/${MACHINES}">All machines</a></div>
${kindsOfMachines(input)}</section>
<section class="wrap" aria-labelledby="how"><h2 id="how" class="section-title">How it works</h2>
<p class="section-lede">Every machine in UGM runs through the same layers. Nothing in the engine is specific to one console or one game.</p>
${layers(input, claims)}</section>
<section class="wrap" aria-labelledby="different"><h2 id="different" class="section-title">What’s different</h2>
<ol class="how">${DIFFERENT.map(([title, text]) => `<li><h3>${escape(title)}</h3><p>${escape(text)}</p></li>`).join('')}</ol></section>
${latest.length ? `<section class="wrap" aria-labelledby="latest"><div class="section-head"><h2 id="latest" class="section-title">Articles</h2><a href="/articles/">All articles</a></div>${articleList(latest)}</section>` : ''}
<div class="technical" id="technical">
<section class="wrap technical-head" aria-labelledby="technical-title"><h2 id="technical-title" class="section-title">Technical details</h2>
<p class="lede">The project’s goals and rules, copied from its <a href="${REPOSITORY}#readme">README</a>.</p>
<p class="lede">${readme.tagline}</p></section>
<section class="wrap split" aria-labelledby="idea"><h2 id="idea">${escape(IDEA)}</h2><div class="prose">${idea}</div></section>
<section class="wrap" aria-labelledby="principles"><h2 id="principles" class="section-title">${escape(PRINCIPLES)}</h2>
<ol class="principles">${list.map((p, i) => `<li><div class="principle-name"><span class="principle-n">${i + 1}</span><h3>${p.name}</h3></div><div class="principle-text">${p.text ? `<p>${p.text}</p>` : ''}${p.items.length ? `<ul>${p.items.map((x) => `<li>${x}</li>`).join('')}</ul>` : ''}</div></li>`).join('')}</ol></section>
<section class="wrap" aria-labelledby="words"><h2 id="words" class="section-title">Glossary</h2>${wordList()}</section>
</div>`;
  return page({ path: '', title: readme.title, description: lead(readme), policy, licence: input.licence, main, bodyClass: 'site home' });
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

// The most entries that the feed holds, so that its size does not grow with the history: the articles page and the
// claims pages hold the rest.
export const FEED_ENTRIES = 100;

// The Atom feed: the latest of an entry for each article and one for each change of a claim's result that the history
// holds (a point at a shallow checkout's boundary is no change, so it has no entry).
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
          link: `${ORIGIN}${claimsUrl(m.name, c.id)}`,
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
<subtitle>The latest articles and changes of a claim’s result.</subtitle>
<id>${ORIGIN}/</id>
<link rel="self" type="application/atom+xml" href="${ORIGIN}/feed.xml"/>
<link rel="alternate" type="text/html" href="${ORIGIN}/"/>
<updated>${updated}</updated>
<author><name>UGM</name><uri>${REPOSITORY}</uri></author>
${entries.slice(0, FEED_ENTRIES).map((e) => `<entry>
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

export const machinePath = (name: string): string => `${MACHINES}${name}/`;

// The page that lists every machine, by kind: each with its maker, its year and, for one that games were made for, some of them,
// and a link to its own page.
export function machinesPage(input: SiteInput, policy: string): string {
  const kinds = byKind(input.library);
  const row = (m: Listing) => {
    const of = [m.listed?.maker, m.listed?.year].filter((x) => x !== null && x !== undefined).join(' · ');
    return `<li><a href="/${machinePath(m.name)}">${escape(m.about.name)}</a>${of ? `<span>${escape(of)}</span>` : ''}${m.known.length ? `<span class="index-known">${escape(m.known.join(', '))}</span>` : ''}</li>`;
  };
  const order = (a: Listing, b: Listing): number => a.about.name.localeCompare(b.about.name, 'en', { numeric: true });
  const main = `<div class="wrap">
<header class="page-head"><h1>The machines</h1><p class="lede">All ${input.library.length} are described in one language. Choose one to see how it is built. The games named with it are some of those made for it.</p>
<p class="actions"><a class="button" href="/${APP}">Find the machine for a game</a></p></header>
<nav class="toggles kinds" aria-label="Kinds of machine">${kinds.map(({ kind, of }) => `<a class="toggle-chip" href="#${kind}">${escape(wordsFor(kind)[1])}<span class="chip-n">${of.length}</span></a>`).join('')}</nav>
${kinds.map(({ kind, of }) => `<section class="index-kind" aria-labelledby="${kind}"><h2 id="${kind}" class="section-title">${escape(wordsFor(kind)[1])}</h2>
<ul class="index">${[...of].sort(order).map(row).join('')}</ul></section>`).join('\n')}
</div>`;
  return page({ path: MACHINES, title: 'Machines · UGM', description: `Every machine that UGM describes: ${input.library.length} consoles, handhelds, computers, arcade boards, chips and games.`, policy, licence: input.licence, main });
}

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

// The games of a machine: those that UGM offers ready to play on it, and some of those that were made for it; and for a part, the
// machines that have it.
function madeFor(input: SiteInput, m: MachineClaims): string {
  const { games, partOf } = m.about!;
  const ready = input.library.find((x) => x.name === m.name)?.games ?? [];
  const line = (label: string, items: string[], after = '') => (items.length ? `<div><dt>${label}</dt><dd>${items.join(', ')}${after}</dd></div>` : '');
  const lines = line('Ready to play', ready.map((g) => `<a href="${escape(playLink(m.name, g.id))}">${escape(g.name)}</a>`))
    + line('Games made for it', games.map(escape), '. Bring your own copy of one. A name here does not say that it was tried in UGM.')
    + line('Used in', partOf.map(escape));
  return lines && `<dl class="made-for">${lines}</dl>`;
}

export function machinePage(input: SiteInput, m: MachineClaims, policy: string): string {
  const d = m.drawing!;
  const about = m.about!;
  const top = d.views.find((v) => v.part === d.top);
  const chain: Part[] = [];
  for (let p: Part | undefined = d.root; p && p !== d.top; p = p.children[0]) chain.push(p);
  const links = [m.shelf !== 'inspect' ? `<a class="button primary" href="${playLink(m.name)}">${m.shelf === 'ready' ? 'Play' : 'Open'}</a>` : '',
    (m.claims?.claims.length ?? 0) > 0 ? `<a class="button" href="${claimsUrl(m.name)}">Test results</a>` : ''].filter(Boolean).join('');
  const clock = top?.graph.note ? `<p class="dg-note">Its clock runs at ${escape(top.graph.note)}.</p>` : '';
  const main = `<div class="wrap">
<header class="page-head"><p class="eyebrow"><a href="/${MACHINES}">Machines</a></p><h1>${escape(about.name)}</h1><p class="lede">${escape(about.summary)}</p>${links ? `<p class="actions">${links}</p>` : ''}${madeFor(input, m)}</header>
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
      { from: 'runtime', to: 'evidence', both: false, tip: 'claims rerun each night' },
    ],
    nodes: [
      { id: 'descriptions', kind: 'group', side: 'in', title: 'Descriptions', detail: 'one language', tip: 'Every machine, written as a description in one language', children: [
        { id: 'systems', kind: 'part', title: 'Systems', detail: n(count('supply'), 'machine'), tip: 'Consoles, computers and virtual machines that run games a person supplies', href: `/${MACHINES}` },
        { id: 'made', kind: 'part', title: 'Made in UGM', detail: n(count('ready', true), 'game'), tip: 'Games made in UGM, ready to play', href: `/${MACHINES}#made` },
        { id: 'parts', kind: 'part', title: 'Parts', detail: n(count('inspect'), 'part'), tip: 'Processors and other parts, run and inspected on their own', href: `/${MACHINES}#processor` },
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

// Every file of the site that is not one of the app's modules: path in dist/ -> content. version: that of the site's
// scripts and style sheets (atVersion).
export function sitePages(input: SiteInput, version: string): Map<string, string> {
  const app = declaredPolicy(input.appPage);
  const policy = staticPolicy(app);
  const scripted = scriptedPolicy(app);
  const out = new Map<string, string>();
  out.set('index.html', homePage(input, policy));
  out.set(`${MACHINES}index.html`, machinesPage(input, policy));
  out.set(NOT_FOUND, notFound(input, policy));
  out.set('style.css', input.style);
  out.set('favicon.svg', FAVICON);
  out.set('manifest.webmanifest', manifestFile());
  out.set('progress/index.html', progressPage(input, scripted));
  out.set('contribute/index.html', contributePage(input, policy));
  out.set('articles/index.html', articlesIndex(input, policy));
  for (const a of input.articles) out.set(`articles/${a.slug}/index.html`, articlePage(input, a, policy));
  for (const m of input.machines) if (m.about && m.drawing) out.set(`${machinePath(m.name)}index.html`, machinePage(input, m, policy));
  for (const m of input.machines) if ((m.claims?.claims.length ?? 0) > 0) out.set(`${claimsPath(m.name)}index.html`, claimsPage(input, m, policy));
  out.set('feed.xml', feed(input));
  if (!input.appPage.includes(NAV_MARK)) throw new Error(`web/index.html has no ${NAV_MARK}`);
  out.set(`${APP}index.html`, input.appPage.replace(NAV_MARK, navigation(APP)));
  for (const [path, text] of out) if (path.endsWith('.html')) out.set(path, atVersion(text, version));
  const topLevel = [...new Set([...out.keys()].map((p) => p.split('/')[0]))];
  out.set('_headers', headersFile(app, topLevel, SCRIPTED));
  out.set('_redirects', redirectsFile());
  return out;
}

const NOT_FOUND = '404.html';

// The top-level paths whose pages run their own script (scriptedPolicy).
export const SCRIPTED = ['progress'];

// Where web/index.html takes the site's navigation bar.
export const NAV_MARK = '<!-- site navigation -->';
