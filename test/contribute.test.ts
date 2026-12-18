// Checks of what people contribute through: the catalog behind the progress grid (catalog.json, web/site/catalog.ts)
// and the issue forms that the pages and the app fill in (.github/ISSUE_TEMPLATE, web/issues.ts).

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readCatalog, siteInput } from '../web/build.ts';
import { catalogProblems, directoryLevel, gameLevel, levelOfClaims, parseCatalog, type Directory } from '../web/site/catalog.ts';
import { directoryOf } from '../web/site/pages.ts';
import { ISSUE_FORMS, issueLink, issueSearch, REPOSITORY } from '../web/issues.ts';
import type { Claim, Claims } from '../src/evidence.ts';
import { root } from './load.ts';

const entry = (id: string, over: Record<string, unknown> = {}) => ({ id, name: id.toUpperCase(), kind: 'console', maker: 'M', parts: [], games: [], ...over });

test('the catalog is validated: its fields, kinds, ids, parts and titles', () => {
  const good = { machines: [entry('cpu', { kind: 'processor' }), entry('box', { year: 1990, parts: ['cpu'], games: ['A', { title: 'B', machine: 'b' }] })] };
  const parsed = parseCatalog(good);
  assert.deepEqual(parsed.machines[1].games, [{ title: 'A', machine: null }, { title: 'B', machine: 'b' }]);
  assert.equal(parsed.machines[0].year, null);
  const refused = (data: unknown, why: RegExp) => assert.throws(() => parseCatalog(data), why);
  refused({ machines: [entry('a', { extra: 1 })] }, /unknown field "extra"/);
  refused({ machines: [entry('a', { kind: 'toaster' })] }, /kind is not one of/);
  refused({ machines: [entry('A')] }, /lower-case letters/);
  refused({ machines: [entry('a'), entry('a')] }, /listed twice/);
  refused({ machines: [entry('a', { parts: ['b'] })] }, /its part "b" is not in the catalog/);
  refused({ machines: [entry('a', { parts: ['a'] })] }, /names itself as a part/);
  refused({ machines: [entry('a', { games: ['X', 'X'] })] }, /lists the game "X" twice/);
  refused({ machines: [entry('a', { year: 1066 })] }, /year is not a year/);
  refused({ machines: [entry('a', { name: ' A' })] }, /without surrounding spaces/);
});

const claim = (passing: number, origin: string, game?: string): Claim => ({
  id: `c${passing}${origin}`, subject: 's', statement: 's', evidence: 'corpus', check: 'k', expect: { unit: 'u', total: 2, passing },
  source: { name: 'n', url: 'u', revision: 'r', licence: 'l', origin: { kind: origin, url: 'o' } }, ...(game ? { game } : {}),
} as Claim);
const dir = (name: string, claims: Claim[] | null, original = false): Directory => ({ name, described: true, claims: claims === null ? null : { machine: name, original, claims } as Claims });

test('a level follows only from the repository: none, described, tested, verified, made', () => {
  assert.equal(directoryLevel(undefined), 'none');
  assert.equal(directoryLevel({ name: 'a', described: false, claims: null }), 'none');
  assert.equal(directoryLevel(dir('a', null)), 'described');
  assert.equal(directoryLevel(dir('a', [])), 'described');
  assert.equal(directoryLevel(dir('a', [], true)), 'made');
  // Verified: every claim passes in full and is checked at the site's commit, and the expected results of one at
  // least come from the original itself.
  const all = (...cs: Claim[]) => new Set(cs.map((c) => c.id));
  const full = claim(2, 'checked-on-original');
  assert.equal(levelOfClaims([full], all(full)), 'verified');
  assert.equal(levelOfClaims([full]), 'tested', 'a claim not checked at the commit');
  const pair = [claim(2, 'generated-by-implementation'), claim(2, 'recorded-from-original')];
  assert.equal(levelOfClaims(pair, all(...pair)), 'verified');
  assert.equal(levelOfClaims(pair, all(pair[1])), 'tested', 'one claim of two not checked at the commit');
  assert.equal(levelOfClaims([claim(1, 'checked-on-original')], all(claim(1, 'checked-on-original'))), 'tested');
  assert.equal(levelOfClaims([claim(2, 'generated-by-implementation')], all(claim(2, 'generated-by-implementation'))), 'tested');
  assert.equal(levelOfClaims([claim(2, 'simulated-from-die-netlist')], all(claim(2, 'simulated-from-die-netlist'))), 'tested', 'a simulation of a netlist traced from the die is not the original');
  // A game takes its own directory's level, or that of the claims about it, or its machine's description.
  const box = { ...dir('box', [claim(2, 'checked-on-original', 'A')]), checked: all(claim(2, 'checked-on-original', 'A')) };
  const dirs = new Map([['box', box], ['b', dir('b', [], true)]]);
  assert.equal(gameLevel({ title: 'A', machine: null }, box, dirs), 'verified');
  assert.equal(gameLevel({ title: 'C', machine: null }, box, dirs), 'described');
  assert.equal(gameLevel({ title: 'C', machine: null }, undefined, dirs), 'none');
  assert.equal(gameLevel({ title: 'B', machine: 'b' }, box, dirs), 'made');
});

test('the catalog and machines/ agree', () => {
  const catalog = readCatalog();
  const machines = siteInput().machines;
  assert.deepEqual(catalogProblems(catalog, machines.map((m) => ({ ...directoryOf(m), about: m.about }))), []);
  // Each mismatch is reported.
  const one = parseCatalog({ machines: [entry('box', { name: 'Box', games: ['A', { title: 'G', machine: 'g' }] })] });
  const about = (name: string, games: string[] = []) => ({ name, games });
  const problems = catalogProblems(one, [
    { ...dir('box', [claim(2, 'checked-on-original', 'Z')]), about: about('Other', ['A', 'Y']) },
    { ...dir('stray', null), about: about('Stray') },
    { ...dir('made', [], true), about: about('Made') },
  ]);
  assert.deepEqual(problems, [
    'catalog.json: the game box: G names machines/g, which does not exist',
    'catalog.json: "box" is named "Box", and machines/box/about.json names it "Other"',
    'catalog.json: "box" has no game "Y", which machines/box/about.json names',
    'machines/box/claims.json: the claim "c2checked-on-original" names the game "Z", which "box" does not list',
    'catalog.json: machines/stray is neither an entry nor a game',
  ]);
});

// The ids of a form's fields, read from its YAML: each `id:` line of the form's body.
const formIds = (text: string) => [...text.matchAll(/^\s+id:\s*([a-z-]+)\s*$/gm)].map((m) => m[1]);
const FORMS_DIR = join(root, '.github', 'ISSUE_TEMPLATE');

test('each issue form has exactly the fields that the links fill in, and a form that names files asks for none of them', () => {
  const forms = readdirSync(FORMS_DIR).filter((f) => f !== 'config.yml').map((f) => f.replace(/\.yml$/, '')).sort();
  assert.deepEqual(forms, Object.keys(ISSUE_FORMS).sort());
  for (const [form, fields] of Object.entries(ISSUE_FORMS)) {
    const text = readFileSync(join(FORMS_DIR, `${form}.yml`), 'utf8');
    // A form that names files adds one field that no link fills: the person's own confirmation that they attach none.
    const namesFiles = (fields as readonly string[]).includes('files');
    assert.deepEqual(formIds(text), namesFiles ? [...fields, 'legal'] : [...fields], form);
    if (namesFiles) assert.match(text, /Never attach/, form);
  }
});

test('a link to a form fills in only its own fields, and leaves out empty ones', () => {
  const link = new URL(issueLink('game-report', 'Game report: A & B on C', { game: 'A & B', machine: 'C', what: '', ...({ chips: 'x' } as object) }));
  assert.equal(`${link.origin}${link.pathname}`, `${REPOSITORY}/issues/new`);
  assert.deepEqual([...link.searchParams], [['template', 'game-report.yml'], ['title', 'Game report: A & B on C'], ['game', 'A & B'], ['machine', 'C']]);
  assert.deepEqual([...new URL(issueSearch('Say "hi"')).searchParams], [['q', 'is:issue "Say hi"']]);
});
