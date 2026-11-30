// A machine's setups: the ways a person sets the machine up to play, each saying how the content of its media
// storages is made from files the person supplies and from media that UGM's own code makes. A setup is data, read by
// code: machines/<machine>/setups.json, which belongs to its machine's directory because every fact in it is true of
// that machine and the software it names. UGM supplies none of the files: the person does, and the page keeps them in
// the browser (README, "Legal by construction"). The media that UGM makes are UGM's own work, under UGM's licence, so
// UGM serves them: the build runs the code that makes them, and the page gets their bytes with the setups. The page
// (app.ts) and the checks make a setup's storages with the same function, makeStorages.
//
// setups.json:
//   machine   the directory's name
//   files     the files a person supplies, by an id: `name` (the publisher's file name), `about` (what it is, and its
//             licence, in plain words), `from` (the publisher's page where a person gets it), `bytes` and `sha256`
//             (the file, exactly; a file that differs is refused)
//   made      the media that UGM's own code makes, by an id: `name`, `about` (what it is, in plain words), `module` (a
//             TypeScript file of this repository, by its path from the repository's root) and `export` (the name of
//             that module's export: a function that takes no arguments and returns the medium's bytes)
//   setups    each: `name`, `about` (plain words), `roots` (the root components it sets up), `command` (when the
//             setup runs a command that the person gives: what to ask for; else absent), and `storages`: for each
//             media storage it fills, by name, exactly one of
//               file    a file's id: its content; with `entry`, the content of that entry of the file, a zip archive
//               made    a made medium's id: its bytes
//               folder  true: a blank floppy disk of the storage's size (fat.ts), holding the files of a folder the
//                       person opens: every file whose path is made of DOS names, in the order of their paths, and
//                       none of the others, which are listed as left out
//             and optionally `write`: text files written onto the content's FAT file system, by path; "{command}"
//             in a text stands for the command the person gives ("" when none).

import { allFiles, blankFloppy, isDosName, writeFile } from './fat.ts';
import { unzip } from './zip.ts';
import { sha256 } from '../src/sha256.ts';

export type SetupFile = { name: string; about: string; from: string; bytes: number; sha256: string };
export type MadeFile = { name: string; about: string; module: string; export: string; base64: string }; // base64: its bytes
export type StorageSource = { file: string | null; made: string | null; entry: string | null; folder: boolean; write: Record<string, string> };
export type Setup = { name: string; about: string; roots: string[]; command: string | null; storages: Record<string, StorageSource> };
export type Setups = { machine: string; files: Record<string, SetupFile>; made: Record<string, MadeFile>; setups: Setup[] };
export type FolderFile = { path: string; bytes: Uint8Array }; // path: from the folder, with "/" between names

// make(module, name): the bytes that the export `name` of `module` (a path from the repository's root) returns.
export function parseSetups(data: unknown, file: string, make: (module: string, name: string) => Uint8Array): Setups {
  const fail = (why: string): never => { throw new Error(`${file}: ${why}`); };
  const obj = (v: unknown, what: string, keys: string[]): Record<string, unknown> => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return fail(`${what} is not an object`);
    for (const k of Object.keys(v)) if (!keys.includes(k)) fail(`${what} has an unknown field "${k}"`);
    return v as Record<string, unknown>;
  };
  const text = (v: unknown, what: string): string => (typeof v === 'string' && v.trim() !== '' ? v : fail(`${what} is not a non-empty string`));
  const o = obj(data, 'setups.json', ['machine', 'files', 'made', 'setups']);
  const files: Record<string, SetupFile> = {};
  for (const [id, f] of Object.entries(obj(o.files, 'files', Object.keys(o.files ?? {})))) {
    const x = obj(f, `file ${id}`, ['name', 'about', 'from', 'bytes', 'sha256']);
    if (!Number.isSafeInteger(x.bytes) || (x.bytes as number) <= 0) fail(`file ${id}: bytes is not a positive whole number`);
    if (typeof x.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(x.sha256)) fail(`file ${id}: sha256 is not 64 lowercase hexadecimal digits`);
    if (!/^https:\/\//.test(text(x.from, `file ${id}: from`))) fail(`file ${id}: from is not an https address`);
    files[id] = { name: text(x.name, `file ${id}: name`), about: text(x.about, `file ${id}: about`), from: x.from as string, bytes: x.bytes as number, sha256: x.sha256 as string };
  }
  const made: Record<string, MadeFile> = {};
  for (const [id, m] of Object.entries(obj(o.made ?? {}, 'made', Object.keys(o.made ?? {})))) {
    if (id in files) fail(`made ${id}: a file has the same id`);
    const x = obj(m, `made ${id}`, ['name', 'about', 'module', 'export']);
    const module = text(x.module, `made ${id}: module`);
    // UGM's own code: a TypeScript file of the repository, and not in node_modules, which holds the code of others.
    if (!/^[A-Za-z0-9_-]+(\/[A-Za-z0-9_.-]+)*\.ts$/.test(module) || module.split('/').some((p) => p === '..' || p === 'node_modules')) fail(`made ${id}: module is not a path of a TypeScript file of this repository`);
    const name = text(x.export, `made ${id}: export`);
    const bytes = make(module, name);
    if (!(bytes instanceof Uint8Array) || bytes.length === 0) fail(`made ${id}: ${module}'s ${name}() returns no bytes`);
    let binary = '';
    for (const b of bytes) binary += String.fromCharCode(b);
    made[id] = { name: text(x.name, `made ${id}: name`), about: text(x.about, `made ${id}: about`), module, export: name, base64: btoa(binary) };
  }
  if (!Array.isArray(o.setups) || o.setups.length === 0) fail('setups is not a non-empty list');
  const setups = (o.setups as unknown[]).map((s, i): Setup => {
    const x = obj(s, `setup ${i}`, ['name', 'about', 'roots', 'command', 'storages']);
    const roots = Array.isArray(x.roots) && x.roots.length > 0 ? x.roots.map((r) => text(r, `setup ${i}: a root`)) : fail(`setup ${i}: roots is not a non-empty list`);
    const storages: Record<string, StorageSource> = {};
    for (const [name, v] of Object.entries(obj(x.storages, `setup ${i}: storages`, Object.keys(x.storages ?? {})))) {
      const at = `setup ${i}: storage ${name}`;
      const y = obj(v, at, ['file', 'made', 'entry', 'folder', 'write']);
      if ([y.file, y.made, y.folder].filter((z) => z !== undefined).length !== 1) fail(`${at} has not exactly one of file, made and folder`);
      if (y.made !== undefined && !(text(y.made, `${at}: made`) in made)) fail(`${at}: no made medium "${y.made}"`);
      if (y.folder !== undefined && y.folder !== true) fail(`${at}: folder is not true`);
      if (y.file !== undefined && !(text(y.file, `${at}: file`) in files)) fail(`${at}: no file "${y.file}"`);
      if (y.entry !== undefined && y.file === undefined) fail(`${at}: entry without file`);
      const write: Record<string, string> = {};
      for (const [path, t] of Object.entries(obj(y.write ?? {}, `${at}: write`, Object.keys(y.write ?? {})))) {
        if (!path.split('/').every(isDosName)) fail(`${at}: "${path}" is not a path of DOS names`);
        if (typeof t !== 'string') fail(`${at}: the text of ${path} is not a string`);
        write[path] = t as string;
      }
      storages[name] = { file: (y.file as string) ?? null, made: (y.made as string) ?? null, entry: y.entry === undefined ? null : text(y.entry, `${at}: entry`), folder: y.folder === true, write };
    }
    const command = x.command === undefined ? null : text(x.command, `setup ${i}: command`);
    const uses = Object.values(storages).some((st) => Object.values(st.write).some((t) => t.includes('{command}')));
    if ((command !== null) !== uses) fail(`setup ${i}: it has a command exactly when a text it writes holds {command}`);
    return { name: text(x.name, `setup ${i}: name`), about: text(x.about, `setup ${i}: about`), roots, command, storages };
  });
  if (new Set(setups.map((x) => x.name)).size !== setups.length) fail('two setups have the same name');
  return { machine: text(o.machine, 'machine'), files, made, setups };
}

// Whether `bytes` is the file `f`, exactly.
export const isFile = (f: SetupFile, bytes: Uint8Array): boolean => bytes.length === f.bytes && sha256(bytes) === f.sha256;

// The folder's files that a FAT disk holds (each name of the path a DOS name), in the order of their paths, and the
// paths of the others.
export function folderFiles(folder: FolderFile[]): { kept: FolderFile[]; left: string[] } {
  const key = (f: FolderFile) => f.path.toUpperCase();
  const sorted = [...folder].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  return {
    kept: sorted.filter((f) => f.path.split('/').every(isDosName)),
    left: sorted.filter((f) => !f.path.split('/').every(isDosName)).map((f) => f.path),
  };
}

// The content of each storage of a setup. supplied(id): the bytes of a file of setups.json, as the person supplied
// it, or null when they have not; sizes: each storage's size in bytes (HostInfo.media). Throws, naming what is
// missing or does not fit, when the content cannot be made.
export async function makeStorages(setups: Setups, setup: Setup, supplied: (id: string) => Uint8Array | null, folder: FolderFile[] | null, command: string, sizes: Record<string, number>): Promise<Record<string, Uint8Array>> {
  const out: Record<string, Uint8Array> = {};
  const enc = new TextEncoder();
  for (const [name, src] of Object.entries(setup.storages)) {
    const size = sizes[name];
    if (size === undefined) throw new Error(`the machine has no storage "${name}"`);
    let bytes: Uint8Array;
    if (src.file !== null) {
      const f = setups.files[src.file];
      const given = supplied(src.file);
      if (!given) throw new Error(`${f.name} is not supplied`);
      if (!isFile(f, given)) throw new Error(`the file supplied as ${f.name} is not the one this setup names (${f.bytes} bytes, SHA-256 ${f.sha256})`);
      if (src.entry === null) bytes = given;
      else {
        const e = (await unzip(given)).files.find((x) => x.name === src.entry);
        if (!e) throw new Error(`${f.name} holds no ${src.entry}`);
        bytes = e.bytes;
      }
    } else if (src.made !== null) {
      bytes = Uint8Array.from(atob(setups.made[src.made].base64), (ch) => ch.charCodeAt(0));
    } else {
      if (!folder) throw new Error('no folder is opened');
      bytes = blankFloppy(size);
      for (const f of folderFiles(folder).kept) bytes = writeFile(bytes, f.path, f.bytes);
    }
    for (const [path, text] of Object.entries(src.write)) bytes = writeFile(bytes, path, enc.encode(text.replaceAll('{command}', command)));
    if (bytes.length > size) throw new Error(`${name} holds ${size} bytes; its content is ${bytes.length}`);
    out[name] = bytes;
  }
  return out;
}

// What a disk made by makeStorages holds, for showing a person: its number of files and their bytes.
export function diskSummary(img: Uint8Array): { files: number; bytes: number } {
  const all = allFiles(img);
  return { files: all.length, bytes: all.reduce((s, f) => s + f.size, 0) };
}
