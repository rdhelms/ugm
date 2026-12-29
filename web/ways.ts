// The ways to play the files that a person opens: which setup of which machine takes them (setup.ts, `known_by`). What a
// machine's files are like is said by its own setups.json, so nothing here knows any machine.

import { parseRoot } from '../src/elaborate.ts';
import type { FileBytes } from './files.ts';
import { bears, setsIn, type Sets, type SetFound } from './sets.ts';
import { isFile, meets, type Conditions, type Setup, type Setups } from './setup.ts';

// name: with its folders, when it came with some. archive: the name of the archive that it came in. holds: of an archive,
// the files that it holds, once they are read.
export type OpenedFile = { name: string; bytes: FileBytes; archive?: string; holds?: OpenedFile[] };
// setup: a setup of the machine. gives: the file for each of the setup's storages that a file was found for. folder:
// whether the files together, but for those given, are the folder that the setup takes. checked: how many bytes of the files' content the
// rules that found it fix, so that a rule that reads more of a file counts for more than one that reads its name.
// disks: the game's other disks, in their order, when the file given is its first (`disksOf`). instead: the ways of the
// machines that yield to this one (setup.ts, `yields_to`). set: the set of the machine's sets.json that the files are,
// whose ROMs fill the storages when the way is taken (sets.ts, contentOf).
export type Way = { machine: string; setup: Setup; gives: Record<string, OpenedFile>; disks: OpenedFile[]; folder: boolean; checked: number; instead: Way[]; set?: { all: Sets; found: SetFound } };
// drives: the names of the storages whose media a person changes while the machine runs.
export type Machine = { name: string; setups: Setups | null; drives: string[] };

const fixedBytes = (c: Conditions): number => [...c.at, ...c.onDisc].reduce((n, p) => n + p.hex[0].length / 2, 0) + c.holds.reduce((n, h) => n + h.hex.length / 2, 0) + (c.discHolds?.length ?? 0)
  + (c.zipHolds !== null && typeof c.zipHolds === 'object' ? fixedBytes(c.zipHolds) : 0);

// How many bytes the rule that reads most of the file fixes, of the rules that the file meets; null when it meets none.
export const checkedBy = (rules: Conditions[], f: OpenedFile): number | null =>
  rules.reduce<number | null>((most, c) => (fixedBytes(c) > (most ?? -1) && meets(c, f.name, f.bytes, f.holds) ? fixedBytes(c) : most), null);

// The part of a file's name that says which of a game's disks it is, such as "(Disk 2 of 3)", "Side B" or "_d1": a word for
// it, and a number, a letter or both, before the file's extension.
const WHICH = /(?<![a-z])(?!(?<=\.)[^.]*$)(?:disk|disc|cd|diskette|floppy|side|tape|cassette|d|s)[\s_.-]*(?:(\d{1,2})(?!\d)(?:([a-z])(?![a-z0-9]))?|([a-z])(?![a-z0-9]))(?:\s*of\s*\d{1,2})?/gi;
const which = (name: string): string => [...name.matchAll(WHICH)].map(([, n, side, letter]) => `${(n ?? '').padStart(2, '0')}${side ?? letter ?? ''}`.toLowerCase()).join(' ');

const collator = new Intl.Collator('en', { numeric: true });
export const byName = (a: OpenedFile, b: OpenedFile): number => collator.compare(a.name, b.name);

// The files in groups, each the disks of one game in their order: those whose names differ only in which disk they say they
// are.
function disksOf(files: OpenedFile[]): OpenedFile[][] {
  const groups = new Map<string, OpenedFile[]>();
  for (const f of files) {
    const key = f.name.replace(WHICH, '#').toLowerCase();
    groups.set(key, [...(groups.get(key) ?? []), f]);
  }
  return [...groups.values()].flatMap((g) => (new Set(g.map((f) => which(f.name))).size < g.length ? g.map((f) => [f]) : [g.sort((a, b) => collator.compare(which(a.name), which(b.name)))]));
}

// The files that a way takes.
export const filesOf = (w: Way): OpenedFile[] => [...(w.set?.found.files ?? []), ...Object.values(w.gives), ...w.disks];

// The setup's storages that take a file of a game's, which the person gives for each game.
export const gameStorages = (setup: Setup): string[] => Object.entries(setup.storages).filter(([, s]) => s.given !== null && !s.sameForEveryGame).map(([name]) => name);

// What a setup asks the person for: a file for one of its storages. storage: that one, or the first of those that the ROMs of a
// game's set fill. name and more: what it is, and what tells it from other files, in plain words. from: its publisher's page,
// for a file that is published. own: it is the machine's, and serves every game.
export type Asked = { storage: string; name: string; more: string; from: string | null; own: boolean; optional: boolean; ofSet: boolean };
export function asksOf(all: Setups, setup: Setup): Asked[] {
  const out: Asked[] = [];
  for (const [storage, st] of Object.entries(setup.storages)) {
    if (st.file !== null) {
      const { name, about, from } = all.files[st.file];
      if (!out.some((a) => a.name === name)) out.push({ storage, name, more: about, from, own: true, optional: false, ofSet: false });
    }
    if (st.given === null || (st.ofSet && out.some((a) => a.ofSet))) continue;
    const [, name, inside, after] = /^(.*?) \((.*)\)(.*)$/.exec(st.given) ?? ['', st.given, '', ''];
    out.push({ storage, name, more: inside + after, from: null, own: st.sameForEveryGame, optional: st.optional, ofSet: st.ofSet });
  }
  return out;
}

// Which of the files are the machine's own ones that the setup asks for, of those storages that lack theirs (`lacks`, which also
// names those that lack a game's file). A file that a rule knows by its content fits a storage better than one known by its
// name, and that better than one known by its size, and a game's file that is known by its name alone fits no better than one
// known by its size. A file is a storage's when it fits no other as well, and every other file that
// fits the storage as well fits another one too.
// unsure: a file that this does not tell, with the storages that it may be for. rest: the files that are none of the machine's
// own.
export function sortFiles(all: Setups, setup: Setup, lacks: readonly string[], files: readonly OpenedFile[]): { own: Record<string, OpenedFile>; unsure: { file: OpenedFile; storages: string[] }[]; rest: OpenedFile[] } {
  const ofMachine = (storage: string): boolean => setup.storages[storage].file !== null || setup.storages[storage].sameForEveryGame;
  const fits = (file: OpenedFile, storage: string): number => {
    const st = setup.storages[storage];
    if (st.file !== null) return isFile(all.files[st.file], file.bytes) ? 4 : 0;
    const met = st.knownBy.filter((c) => meets(c, file.name, file.bytes, file.holds));
    return Math.max(0, ...met.map((c) => (fixedBytes(c) > 0 ? 3 : c.named !== null && st.sameForEveryGame ? 2 : 1)));
  };
  const own: Record<string, OpenedFile> = {};
  for (;;) {
    const left = files.filter((f) => !Object.values(own).includes(f));
    const pairs = left.flatMap((file) => lacks.filter((s) => !(s in own)).map((storage) => ({ file, storage, fit: fits(file, storage) }))).filter((p) => p.fit > 0);
    // A game may have several files, so a storage that takes a game's is no other file's rival.
    type Pair = (typeof pairs)[number];
    const rivals = (p: Pair, q: Pair) => p !== q && (p.file === q.file || (p.storage === q.storage && ofMachine(p.storage)));
    const best = pairs.filter((p) => !pairs.some((q) => rivals(p, q) && q.fit > p.fit));
    const only = (file: OpenedFile) => best.filter((p) => p.file === file).length === 1;
    const sure = best.find((p) => ofMachine(p.storage) && only(p.file) && !best.some((q) => rivals(p, q) && only(q.file)));
    if (sure) {
      own[sure.storage] = sure.file;
      continue;
    }
    const mayBe = left.map((file) => ({ file, storages: best.filter((p) => p.file === file).map((p) => p.storage) })).filter((x) => x.storages.some(ofMachine));
    return { own, unsure: mayBe, rest: left.filter((f) => !mayBe.some((x) => x.file === f)) };
  }
}

// Every way to play the files. A setup with one storage that is known by rules can be played with each file that meets
// them. A setup with several takes a file for each: all of them must be found, except for the optional ones. Where two
// ways take the same file, only the one whose rules fix more of it is a way, and both are when they fix equally much; of
// the setups of one machine that take the same files equally, the first is, and of two machines of which one yields to
// the other, the other's is, with the yielding one's beside it (`instead`). The sets of one machine that the files are
// (setsIn) are each a way, of the setup that has the set's root, and a set takes every file of an archive that bears its
// name.
export function waysToPlay(files: OpenedFile[], machines: Machine[]): Way[] {
  const all: Way[] = [];
  for (const m of machines) for (const setup of m.setups?.setups ?? []) {
    if (Object.values(setup.storages).some((s) => s.ofSet)) {
      const sets = m.setups!.sets!;
      for (const found of setsIn(sets, files)) if (setup.roots.includes(parseRoot(found.set.root).name)) all.push({ machine: m.name, setup, gives: {}, disks: [], folder: false, checked: found.checked, instead: [], set: { all: sets, found } });
    }
    const known = Object.entries(setup.storages).filter(([, s]) => s.given !== null && !s.sameForEveryGame && s.knownBy.length > 0);
    const found = known.map(([, s]) => files.map((file) => ({ file, checked: checkedBy(s.knownBy, file) })).filter((x): x is { file: OpenedFile; checked: number } => x.checked !== null)
      .sort((a, b) => b.checked - a.checked));
    const folders = Object.values(setup.storages).filter((s) => s.folder !== null).flatMap((s) => s.knownBy);
    const inFolder = files.map((f) => checkedBy(folders, f)).filter((n) => n !== null);
    if (inFolder.length > 0) {
      // A game's folder, with its discs beside its other files.
      const gives: Record<string, OpenedFile> = {};
      const disks: OpenedFile[] = [];
      known.forEach(([name], i) => {
        const [first, ...others] = disksOf(found[i].map((x) => x.file)).flat();
        if (first) gives[name] = first;
        if (m.drives.includes(name)) disks.push(...others);
      });
      const checked = Math.max(...inFolder, ...found.flat().filter((x) => Object.values(gives).includes(x.file)).map((x) => x.checked));
      all.push({ machine: m.name, setup, gives, disks, folder: true, checked, instead: [] });
    } else if (known.length === 1) {
      const [name] = known[0];
      const files = found[0].map((x) => x.file);
      for (const [first, ...disks] of m.drives.includes(name) ? disksOf(files) : files.map((f) => [f])) {
        all.push({ machine: m.name, setup, gives: { [name]: first }, disks, folder: false, checked: Math.min(...[first, ...disks].map((f) => found[0].find((x) => x.file === f)!.checked)), instead: [] });
      }
    }
    else if (known.length > 1) {
      const gives: Record<string, OpenedFile> = {};
      let checked = 0;
      known.forEach(([name], i) => {
        const x = found[i].find((y) => !Object.values(gives).includes(y.file));
        if (x) { gives[name] = x.file; checked += x.checked; }
      });
      if (known.every(([name, s]) => name in gives || s.optional)) all.push({ machine: m.name, setup, gives, disks: [], folder: false, checked, instead: [] });
    }
  }
  const inside = (a: Way, b: Way) => a.set !== undefined && filesOf(b).some((f) => bears(f) === a.set!.found.set.name);
  const share = (a: Way, b: Way) => !(a.set && b.set && a.machine === b.machine) && (a.folder || b.folder || inside(a, b) || inside(b, a) || filesOf(a).some((f) => filesOf(b).includes(f)));
  const best = all.filter((w) => !all.some((x) => x.checked > w.checked && share(x, w)));
  const first = best.filter((w, i) => !best.slice(0, i).some((x) => x.machine === w.machine && share(x, w)));
  const yields = (w: Way, to: Way) => machines.find((m) => m.name === w.machine)!.setups!.yieldsTo.includes(to.machine) && share(w, to);
  return first.filter((w) => !first.some((x) => yields(w, x))).map((w) => ({ ...w, instead: first.filter((x) => yields(x, w)) }));
}

// The ways that each give another disk to the same drive, as one way: all of them are the disks of one game, which starts
// with the first by name. Null when that is not what the ways are.
export function asOneGame(ways: Way[], machines: Machine[]): Way | null {
  const [w] = ways;
  if (ways.length < 2 || ways.some((x) => x.setup !== w.setup || x.folder || x.set)) return null;
  const [name, ...more] = Object.keys(w.gives);
  if (more.length > 0 || !machines.find((m) => m.name === w.machine)!.drives.includes(name)) return null;
  const [first, ...disks] = ways.flatMap(filesOf).sort(byName);
  return { ...w, gives: { [name]: first }, disks };
}

// A way for each machine that takes one file of a game, for a file that no rule knows: the machine's first setup that
// takes such a file.
export function anyWays(file: OpenedFile, machines: Machine[]): Way[] {
  return machines.flatMap((m) => {
    const setup = m.setups?.setups.find((s) => gameStorages(s).length === 1);
    return setup ? [{ machine: m.name, setup, gives: { [gameStorages(setup)[0]]: file }, disks: [], folder: false, checked: 0, instead: [] }] : [];
  });
}

// The files of a zip archive that are the game's, not those that a Mac adds beside them.
export const ownEntries = (entries: OpenedFile[]): OpenedFile[] => entries.filter((e) => !/(^|\/)(__MACOSX\/|\._|\.DS_Store$)/.test(e.name));

// The commands that a folder's files offer, and those of a disc, whose paths start with its drive ("D:/"), for a setup that
// runs one: the programs at the top of either, and when all of
// those are for something other than playing, or there are none, also the others, by their DOS paths. The likeliest to
// start the game come first, by their names alone: those that say that they start or show something or that are called as
// the game is, then batch files, which people write to start programs, then the others; those that say that they install, set
// up, explain or help, last.
const STARTS = /^(start|play|run|go|game)|demo\.[^.]*$/i;
const HELPS = /inst|setup|config|cfg|^read|help|manual|^order|regist|patch|update|test|check|what|exists|size|view|dos4gw|cwsdpmi|dosbox|driver|sound|mouse|joy/i;
export function commandsOf(files: { path: string }[], game = ''): string[] {
  const bare = (s: string) => s.replace(/\.[^.]*$/, '').replace(/[^A-Za-z0-9]/g, '').toLowerCase();
  const called = (p: string) => bare(p).length > 1 && bare(game).startsWith(bare(p));
  const rank = (path: string) => {
    const p = path.split('/').at(-1)!;
    return called(p) ? 0 : HELPS.test(p) ? 3 : STARTS.test(p) ? 0 : /\.bat$/i.test(p) ? 1 : 2;
  };
  const programs = files.map((f) => f.path).filter((p) => /\.(exe|com|bat)$/i.test(p)).sort().sort((a, b) => rank(a) - rank(b));
  const deep = (p: string) => p.replace(/^[A-Z]:\//, '').includes('/');
  const top = programs.filter((p) => !deep(p));
  return (top.some((p) => rank(p) < 3) ? top : [...top, ...programs.filter(deep)]).map((p) => p.replaceAll('/', '\\'));
}

// What to call a game, from the name of its file: without its folders and the ending that says what kind of file it is.
export const gameName = (file: string): string => {
  const own = file.split(/[/\\]/).at(-1)!;
  return own.replace(/(?<=.)\.[A-Za-z0-9]{1,6}$/, '').replace(/_/g, ' ').trim() || own;
};
// What to call a game of several disks, from the name of its first: also without the part that says which disk it is.
export const gameOfDisks = (file: string): string => {
  const own = file.split(/[/\\]/).at(-1)!;
  const bare = own.replace(WHICH, '').replace(/\(\s*\)|\[\s*\]/g, '').replace(/[\s_,-]+(?=\.[^.]*$|$)/, '');
  return gameName(/^(\.|$)/.test(bare) ? own : bare);
};
