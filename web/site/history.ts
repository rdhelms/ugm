// The history of the repository that the site shows, read from git at build: each claim's result at each commit
// that changed it, and the latest commits.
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
  recent: Commit[]; // the latest commits that are not merges, newest first
};

export const claimKey = (machine: string, id: string): string => `${machine}/${id}`;

const RECENT = 12;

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
  const recent = commits(git('log', '--no-merges', `-${RECENT}`, FORMAT));
  const claims = new Map<string, Point[]>();
  for (const machine of machines) {
    const path = `machines/${machine}/claims.json`;
    const changes = commits(git('log', '--no-merges', '--date-order', '--reverse', FORMAT, '--', path));
    for (const c of changes) {
      let text: string;
      try {
        text = git('show', `${c.hash}:${path}`);
      } catch {
        continue; // the commit removed the file
      }
      for (const r of results(text)) {
        const key = claimKey(machine, r.id);
        const points = claims.get(key) ?? [];
        const last = points.at(-1);
        if (!last || last.passing !== r.passing || last.total !== r.total || last.unit !== r.unit) {
          points.push({ ...c, ...r, boundary: boundary.has(c.hash) });
        }
        claims.set(key, points);
      }
    }
  }
  return { head, shallow, claims, recent };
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
