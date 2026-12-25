// The history of the repository that the site shows, read from git at build: each claim's result at each commit
// that changed it.
//
// A claim's history is read from the commits that are not merges and that change its machine's claims.json, in
// the order of their commit dates: at each, the result that the file then claimed (expect.passing of
// expect.total). A point is kept where the result differs from the claim's point before it, or where the claim first
// appears. A checkout with shallow history holds no commits before its boundary, so a point at a boundary commit is
// the result that the claim already had there, not a change (`boundary`).

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

export type Commit = { hash: string; date: string; subject: string }; // date: ISO 8601, as git gives it
export type Point = Commit & { passing: number; total: number; unit: string; boundary: boolean };

export type History = {
  head: Commit;
  shallow: boolean; // the checkout holds only part of the history
  claims: Map<string, Point[]>; // by claimKey(machine, claim id), oldest first
};

export const claimKey = (machine: string, id: string): string => `${machine}/${id}`;

// The repository's history, or null when `root` holds no git repository that git can read.
export function readHistory(root: string, machines: string[]): History | null {
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  let shallow: boolean;
  try {
    shallow = git('rev-parse', '--is-shallow-repository').trim() === 'true';
    git('rev-parse', '--verify', 'HEAD');
  } catch {
    return null;
  }
  const boundary = new Set<string>();
  if (shallow) {
    const file = git('rev-parse', '--path-format=absolute', '--git-path', 'shallow').trim();
    if (existsSync(file)) for (const h of readFileSync(file, 'utf8').split('\n')) if (h) boundary.add(h);
  }
  const commits = (out: string): Commit[] =>
    out.split('\n').filter(Boolean).map((l) => {
      const [hash, date, ...subject] = l.split('\t');
      return { hash, date, subject: subject.join('\t') };
    });
  const FORMAT = '--format=%H%x09%cI%x09%s';
  const head = commits(git('log', '-1', FORMAT))[0];
  // One git process lists every commit that changed a claims.json, with the content that it gave the file, and one gives
  // those contents. A process for each machine and each commit takes longer than the rest of the build.
  const listed = git('log', '--no-merges', '--full-history', '--date-order', '--reverse', '--raw', '--no-abbrev', '--no-renames', FORMAT, '--', ...machines.map((m) => `machines/${m}/claims.json`));
  const changes: { commit: Commit; machine: string; blob: string }[] = [];
  let commit = head;
  for (const l of listed.split('\n')) {
    const change = /^:\d+ \d+ \w+ (\w+) [A-Z]\tmachines\/(.*)\/claims\.json$/.exec(l);
    if (!change) [commit] = l === '' ? [commit] : commits(l);
    else if (/[^0]/.test(change[1])) changes.push({ commit, machine: change[2], blob: change[1] }); // all zeros where the commit removed the file
  }
  const contents = blobs(root, [...new Set(changes.map((c) => c.blob))]);
  const claims = new Map<string, Point[]>();
  for (const { commit: c, machine, blob } of changes) {
    for (const r of results(contents.get(blob)!)) {
      const key = claimKey(machine, r.id);
      const points = claims.get(key) ?? [];
      const last = points.at(-1);
      if (!last || last.passing !== r.passing || last.total !== r.total || last.unit !== r.unit) {
        points.push({ ...c, ...r, boundary: boundary.has(c.hash) });
      }
      claims.set(key, points);
    }
  }
  return { head, shallow, claims };
}

// The text of each git blob named, by its hash.
function blobs(root: string, hashes: string[]): Map<string, string> {
  const out = new Map<string, string>();
  const all = execFileSync('git', ['cat-file', '--batch'], { cwd: root, input: hashes.join('\n'), maxBuffer: 1024 * 1024 * 1024, stdio: ['pipe', 'pipe', 'ignore'] });
  let at = 0;
  for (const hash of hashes) {
    const start = all.indexOf('\n', at) + 1; // after the line "<hash> blob <size>"
    const size = Number(all.toString('latin1', at, start).split(' ')[2]);
    out.set(hash, all.toString('utf8', start, start + size));
    at = start + size + 1;
  }
  return out;
}

// The result of each claim in a claims.json as it was at some commit. The file's format has grown since claims
// were first made, so this reads only the fields that every version has, and skips a file it cannot read.
function results(text: string): { id: string; passing: number; total: number; unit: string }[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return [];
  }
  const list = (data as { claims?: unknown }).claims;
  if (!Array.isArray(list)) return [];
  return list.flatMap((c: { id?: unknown; expect?: { passing?: unknown; total?: unknown; unit?: unknown } }) =>
    typeof c?.id === 'string' && Number.isInteger(c.expect?.passing) && Number.isInteger(c.expect?.total)
      ? [{ id: c.id, passing: c.expect!.passing as number, total: c.expect!.total as number, unit: typeof c.expect!.unit === 'string' ? c.expect!.unit : '' }]
      : []);
}
