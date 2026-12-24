// The ways to play the files that a person opens: which setup of which machine takes them (setup.ts, `known_by`). What a
// machine's files are like is said by its own setups.json, so nothing here knows any machine.

import { meets, type Conditions, type FolderFile, type Setup, type Setups } from './setup.ts';

export type OpenedFile = { name: string; bytes: Uint8Array }; // name: with its folders, when it came with some
// setup: a setup of the machine. gives: the file for each of the setup's storages that a file was found for. folder:
// whether the files together are the folder that the setup takes. checked: how many bytes of the files' content the
// rules that found it fix, so that a rule that reads more of a file counts for more than one that reads its name.
export type Way = { machine: string; setup: Setup; gives: Record<string, OpenedFile>; folder: boolean; checked: number };
export type Machine = { name: string; setups: Setups | null };

const fixedBytes = (c: Conditions): number => c.at.reduce((n, p) => n + p.hex[0].length / 2, 0) + (c.holds ? c.holds.hex.length / 2 : 0);

// How many bytes the rule that reads most of the file fixes, of the rules that the file meets; null when it meets none.
const checkedBy = (rules: Conditions[], f: OpenedFile): number | null =>
  rules.reduce<number | null>((most, c) => (fixedBytes(c) > (most ?? -1) && meets(c, f.name, f.bytes) ? fixedBytes(c) : most), null);

// The setup's storages that take a file of a game's, which the person gives for each game.
export const gameStorages = (setup: Setup): string[] => Object.entries(setup.storages).filter(([, s]) => s.given !== null && !s.sameForEveryGame).map(([name]) => name);

// Every way to play the files. A setup with one storage that is known by rules can be played with each file that meets
// them. A setup with several takes a file for each: all of them must be found, except for the optional ones. Where two
// ways take the same file, only the one whose rules fix more of it is a way, and both are when they fix equally much; of
// the setups of one machine that take the same files equally, the first is.
export function waysToPlay(files: OpenedFile[], machines: Machine[]): Way[] {
  const all: Way[] = [];
  for (const m of machines) for (const setup of m.setups?.setups ?? []) {
    const known = Object.entries(setup.storages).filter(([, s]) => s.given !== null && s.knownBy.length > 0);
    const found = known.map(([, s]) => files.map((file) => ({ file, checked: checkedBy(s.knownBy, file) })).filter((x): x is { file: OpenedFile; checked: number } => x.checked !== null)
      .sort((a, b) => b.checked - a.checked));
    if (known.length === 1) for (const x of found[0]) all.push({ machine: m.name, setup, gives: { [known[0][0]]: x.file }, folder: false, checked: x.checked });
    else if (known.length > 1) {
      const gives: Record<string, OpenedFile> = {};
      let checked = 0;
      known.forEach(([name], i) => {
        const x = found[i].find((y) => !Object.values(gives).includes(y.file));
        if (x) { gives[name] = x.file; checked += x.checked; }
      });
      if (known.every(([name, s]) => name in gives || s.optional)) all.push({ machine: m.name, setup, gives, folder: false, checked });
    }
    const folders = Object.values(setup.storages).filter((s) => s.folder !== null).flatMap((s) => s.knownBy);
    const checked = files.map((f) => checkedBy(folders, f)).filter((n) => n !== null);
    if (checked.length > 0) all.push({ machine: m.name, setup, gives: {}, folder: true, checked: Math.max(...checked) });
  }
  const share = (a: Way, b: Way) => a.folder || b.folder || Object.values(a.gives).some((f) => Object.values(b.gives).includes(f));
  const best = all.filter((w) => !all.some((x) => x.checked > w.checked && share(x, w)));
  return best.filter((w, i) => !best.slice(0, i).some((x) => x.machine === w.machine && share(x, w)));
}

// A way for each machine that takes one file of a game, for a file that no rule knows: the machine's first setup that
// takes such a file.
export function anyWays(file: OpenedFile, machines: Machine[]): Way[] {
  return machines.flatMap((m) => {
    const setup = m.setups?.setups.find((s) => gameStorages(s).length === 1);
    return setup ? [{ machine: m.name, setup, gives: { [gameStorages(setup)[0]]: file }, folder: false, checked: 0 }] : [];
  });
}

// The files of a zip archive that are the game's, not those that a Mac adds beside them.
export const ownEntries = (entries: OpenedFile[]): OpenedFile[] => entries.filter((e) => !/(^|\/)(__MACOSX\/|\._|\.DS_Store$)/.test(e.name));

// The commands that a folder's files offer, for a setup that runs one: its programs, at the folder's top.
export const commandsOf = (files: FolderFile[]): string[] => files.map((f) => f.path).filter((p) => /^[^/]+\.(exe|com|bat)$/i.test(p)).sort();

// What to call a game, from the name of its file: without its folders and the ending that says what kind of file it is.
export const gameName = (file: string): string => {
  const own = file.split(/[/\\]/).at(-1)!;
  return own.replace(/(?<=.)\.[A-Za-z0-9]{1,6}$/, '').replace(/_/g, ' ').trim() || own;
};
