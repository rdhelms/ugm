// The files that a process and every process it started read, as the operating system saw them: read from the output of
// strace, which runs a test file (test/run.ts) and records each of its system calls that names a file. So the inputs of
// a test file are found with no list to keep, whichever way it reads them: an import, node:fs, a child process, a
// compiler, or the browser through the page's server.

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { resolve, sep } from 'node:path';

// How strace is run: every system call that names a file, and those that list a directory or move to one, of the process
// and of every process and thread it starts (-ff), each in a file of its own (`out` with its id appended), with the time
// of each call (-ttt) and the paths of the descriptors it uses (-y). The kernel stops the traced processes at those calls
// alone (--seccomp-bpf), so the rest of what they do runs at full speed.
export const straceArguments = (out: string): string[] => ['-ff', '--seccomp-bpf', '-ttt', '-y', '-qq', '-e', 'trace=%file,getdents64,fchdir', '-e', 'signal=none', '-o', out];

// What a process saw at a path: a file (its content), a directory it listed (the names in it), a directory it only
// found there, or nothing.
export type Seen = 'file' | 'list' | 'directory' | 'absent';

const unescape = (s: string): string =>
  s.includes('\\')
    ? Buffer.from(s.replace(/\\([0-7]{1,3}|x[0-9a-f]{2}|.)/g, (_, e: string) => {
      if (/^[0-7]/.test(e)) return String.fromCharCode(parseInt(e, 8));
      if (/^x[0-9a-f]{2}$/.test(e)) return String.fromCharCode(parseInt(e.slice(1), 16));
      return ({ n: '\n', t: '\t', r: '\r', v: '\v', f: '\f' } as Record<string, string>)[e] ?? e;
    }), 'latin1').toString('utf8')
    : s;

const CREATING = new Set(['mkdir', 'mkdirat', 'creat', 'mknod', 'mknodat', 'symlink', 'symlinkat', 'link', 'linkat', 'rename', 'renameat', 'renameat2', 'truncate']);
const REMOVING = new Set(['unlink', 'unlinkat', 'rmdir']);
// What reads no file and changes none's content: a browser's sandbox mounts file systems of its own, for one.
const NO_CONTENT = new Set(['mount', 'umount', 'umount2', 'pivot_root', 'chroot', 'chmod', 'fchmodat', 'fchmodat2', 'chown', 'lchown', 'fchownat', 'utime', 'utimes', 'utimensat', 'futimesat', 'statfs', 'inotify_add_watch']);

type Call = { at: number; call: string; path: string; writes: boolean; error: string | null };

// The inputs of the processes whose strace outputs (one text for each process or thread) are given: each path that
// `within` holds and that they saw before any of them wrote it, with what they saw there. When the inputs cannot be
// known, the reason: a call that cannot be read, a relative path with no known directory, or a file read and then
// written over. Each text is read once, and only the first of the calls that do the same to the same path is kept, since
// a path that nothing had written at a later one had not been written at the first either: so a build whose system calls
// take gigabytes to write down takes no more memory than the paths it names.
export function inputsOf(traces: Iterable<string>, within: (path: string) => boolean): Map<string, Seen> | string {
  const first = new Map<string, Call>();
  for (const trace of traces) {
    let cwd: string | null = null;
    // The calls whose path is relative to the process's directory, made before any call gave that directory, such as the
    // start of a program: the next call that gives it tells it, unless the process changed its directory in between.
    let untold: { path: string; line: string; add: (path: string) => void }[] = [];
    const add = (at: number, call: string, path: string, writes: boolean, error: string | null): void => {
      if (!within(path)) return;
      const key = `${call} ${writes} ${error} ${path}`;
      const before = first.get(key);
      if (before === undefined || at < before.at) first.set(key, { at, call, path, writes, error });
    };
    const unknown = (line: string): string => `a relative path of no known directory: ${line}`;
    for (const line of trace.split('\n')) {
      const m = /^([\d.]+) (\w+)\((.*)$/.exec(line);
      // The last line of a process that was killed in a call, whose name strace gives as ??? when it could not read it.
      if (line.endsWith(' <detached ...>') || /^[\d.]+ \?\?\?\(.*\)\s+= \?$/.test(line)) continue;
      if (!m) {
        if (line === '' || /^[\d.]+ (?:\+\+\+|---)/.test(line)) continue;
        return `no system call: ${line}`;
      }
      const [, at, call, tail] = m;
      const result = /\)\s+= (-?\d+|0x[0-9a-f]+|\?)(?:<.*>(?:\(deleted\))?)?(?: (E[A-Z0-9]+) \(.*\))?(?: \(.*\))?$/.exec(tail);
      // A call cut off by the end of its process did nothing that the process saw.
      if (!result) {
        if (/<unfinished \.\.\.>$|= \?(?: <unavailable>)?$/.test(tail)) continue;
        return `no result: ${line}`;
      }
      if (result[1] === '?') continue;
      const args = tail.slice(0, result.index);
      const error = result[2] ?? null;
      const writes = CREATING.has(call) || REMOVING.has(call) || (call.startsWith('open') && /\bO_(?:WRONLY|RDWR|CREAT|TRUNC|APPEND)\b/.test(args));
      const put = (path: string): void => add(Number(at), call, path, writes, error);
      if (call === 'getdents64' || call === 'fchdir') {
        const fd = /^\d+<((?:[^>\\]|\\.)*)>/.exec(args);
        if (!fd) return `no path: ${line}`;
        if (call === 'getdents64') put(unescape(fd[1]));
        else if (error === null) {
          if (untold.length > 0) return unknown(untold[0].line);
          cwd = unescape(fd[1]);
        }
      } else {
        const paths: (string | null)[] = []; // null: not told yet
        let text = call === 'symlink' || call === 'symlinkat'; // what comes first is what the link names, which is only text
        for (const p of (call === 'execve' || call === 'execveat' ? args.replace(/", \[.*$/, '"') : args).matchAll(/(?:(?:(AT_FDCWD)|\d+)<((?:[^>\\]|\\.)*)>, )?"((?:[^"\\]|\\.)*)"(\.\.\.)?/g)) {
          const directory = p[2] === undefined ? null : unescape(p[2]);
          if (p[1] !== undefined && directory !== null) {
            cwd = directory;
            for (const u of untold) u.add(resolve(cwd, u.path));
            untold = [];
          }
          if (text) {
            text = false;
            continue;
          }
          const path = unescape(p[3]);
          if (p[4] !== undefined) return `a path cut short: ${line}`;
          if (path === '') continue; // the descriptor itself, which was opened by its path
          if (path.startsWith('/')) paths.push(resolve(path));
          else if (directory ?? cwd) paths.push(resolve((directory ?? cwd)!, path));
          else paths.push(null);
          const last = paths.at(-1)!;
          if (last === null) untold.push({ path, line, add: put });
          else put(last);
          if (call === 'readlink' || call === 'readlinkat') break; // what follows is what the link names
        }
        if (call === 'chdir' && error === null) {
          if (untold.length > 0) return unknown(line);
          cwd = paths[0] ?? cwd;
        }
      }
    }
    if (untold.length > 0) return unknown(untold[0].line);
  }
  const seen = new Map<string, Seen>();
  const written = new Set<string>();
  const own = (path: string): boolean => {
    for (let p = path; p !== ''; p = p.slice(0, p.lastIndexOf(sep))) if (written.has(p)) return true;
    return false;
  };
  const strength: Record<Seen, number> = { absent: 0, directory: 1, list: 2, file: 2 };
  for (const { call, path, writes, error } of [...first.values()].sort((a, b) => a.at - b.at)) {
    if (own(path)) continue;
    if (writes) {
      if (error !== null) continue; // nothing was written, and what a later call sees is an input of its own
      const before = seen.get(path);
      if (before !== undefined && before !== 'absent') return `${path} was read and then written`;
      written.add(path);
      continue;
    }
    if (NO_CONTENT.has(call)) continue;
    if (error !== null && error !== 'ENOENT' && error !== 'ENOTDIR') {
      if (error === 'EINVAL' && call.startsWith('readlink')) continue; // not a link, which the calls that open it see too
      return `${call} of ${path} failed with ${error}`;
    }
    const what: Seen = error !== null ? 'absent' : call === 'getdents64' ? 'list' : kindOf(path);
    if (error === null && what === 'absent') return `another process removed ${path}`;
    const before = seen.get(path);
    if (before === undefined || strength[what] > strength[before]) seen.set(path, what);
  }
  return seen;
}

const kindOf = (path: string): Seen => {
  const s = statSync(path, { throwIfNoEntry: false });
  return s === undefined ? 'absent' : s.isDirectory() ? 'directory' : 'file';
};

// What is at a path now, of the kind that was seen there: the SHA-256 of the file's content or of the directory's names
// (its first 16 digits), or the kind itself. What was not of that kind any more gives the kind that it is now.
export function stateOf(path: string, seen: Seen): string {
  const now = kindOf(path);
  const hash = (data: string | Uint8Array): string => createHash('sha256').update(data).digest('hex').slice(0, 16);
  if (now === 'file' && seen !== 'absent') return hash(readFileSync(path));
  if (now === 'directory' && seen === 'list') {
    return hash(JSON.stringify(readdirSync(path, { withFileTypes: true }).map((e) => (e.isDirectory() ? `${e.name}/` : e.name)).sort()));
  }
  return now;
}
