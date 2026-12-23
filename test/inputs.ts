// The files that a process and every process it started read, as the operating system saw them: read from the output of
// strace, which runs a test file (test/run.ts) and records each of its system calls that names a file. So the inputs of
// a test file are found with no list to keep, whichever way it reads them: an import, node:fs, a child process, a
// compiler, or the browser through the page's server.

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { resolve, sep } from 'node:path';

// How strace is run: every system call that names a file, and those that list a directory, of the process and of every
// process and thread it starts (-ff), each in a file of its own (`out` with its id appended), with the time of each
// call (-ttt) and the paths of the descriptors it uses (-y). The kernel stops the traced processes at those calls
// alone (--seccomp-bpf), so the rest of what they do runs at full speed.
export const straceArguments = (out: string): string[] => ['-ff', '--seccomp-bpf', '-ttt', '-y', '-qq', '-e', 'trace=%file,getdents64', '-e', 'signal=none', '-o', out];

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

// The inputs of the processes whose strace outputs (one text for each process or thread) are given: each path that
// `within` holds and that they saw before any of them wrote it, with what they saw there. When the inputs cannot be
// known, the reason: a call that cannot be read, a relative path with no known directory, or a file read and then
// written over.
export function inputsOf(traces: readonly string[], within: (path: string) => boolean): Map<string, Seen> | string {
  const calls: { at: number; call: string; paths: string[]; rest: string; error: string | null }[] = [];
  for (const trace of traces) {
    let cwd: string | null = null;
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
        if (/<unfinished \.\.\.>$|= \?$/.test(tail)) continue;
        return `no result: ${line}`;
      }
      if (result[1] === '?') continue;
      const args = tail.slice(0, result.index);
      const paths: string[] = [];
      if (call === 'getdents64') {
        const fd = /^\d+<((?:[^>\\]|\\.)*)>/.exec(args);
        if (!fd) return `no path: ${line}`;
        paths.push(unescape(fd[1]));
      } else {
        for (const p of (call === 'execve' || call === 'execveat' ? args.replace(/", \[.*$/, '"') : args).matchAll(/(?:(?:(AT_FDCWD)|\d+)<((?:[^>\\]|\\.)*)>, )?"((?:[^"\\]|\\.)*)"(\.\.\.)?/g)) {
          const directory = p[2] === undefined ? null : unescape(p[2]);
          if (p[1] !== undefined) cwd = directory;
          const path = unescape(p[3]);
          if (p[4] !== undefined) return `a path cut short: ${line}`;
          if (path === '') continue; // the descriptor itself, which was opened by its path
          if (path.startsWith('/')) paths.push(resolve(path));
          else if (directory ?? cwd) paths.push(resolve((directory ?? cwd)!, path));
          else return `a relative path of no known directory: ${line}`;
          if (call === 'symlink' && paths.length === 1) paths.pop(); // what the link names is only text
          if (call === 'readlink' || call === 'readlinkat' || call === 'symlinkat') break; // what follows is what the link names
        }
        if (call === 'chdir' && result[2] === undefined) cwd = paths[0] ?? cwd;
      }
      calls.push({ at: Number(at), call, paths, rest: args, error: result[2] ?? null });
    }
  }
  calls.sort((a, b) => a.at - b.at);
  const seen = new Map<string, Seen>();
  const written = new Set<string>();
  const own = (path: string): boolean => {
    for (let p = path; p !== ''; p = p.slice(0, p.lastIndexOf(sep))) if (written.has(p)) return true;
    return false;
  };
  const strength: Record<Seen, number> = { absent: 0, directory: 1, list: 2, file: 2 };
  for (const { call, paths, rest, error } of calls) {
    const writes = CREATING.has(call) || REMOVING.has(call) || (call.startsWith('open') && /\bO_(?:WRONLY|RDWR|CREAT|TRUNC|APPEND)\b/.test(rest));
    for (const path of paths) {
      if (!within(path) || own(path)) continue;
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
