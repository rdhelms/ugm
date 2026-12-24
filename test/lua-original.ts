// The original Lua (https://www.lua.org, MIT), for the tests that compare UGM's checks with it: its source is fetched at
// test time, never stored in this repository, and compiled by the host's C compiler.

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { untar, type Compiled } from '../checks/lua.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';

const SOURCE = 'https://www.lua.org/ftp/lua-5.3.6.tar.gz';
const SOURCE_SHA256 = 'fc5fd69bb8736323f026672b1b7235da613d7177e72558893a0bdcd320466d60';
export const FOLDER = join(root, '.cache', 'lua', '5.3.6');

// Lua's files on this host, or null when it has no C compiler.
export async function luaSource(): Promise<string | null> {
  if (spawnSync('cc', ['--version']).status !== 0) return null;
  mkdirSync(FOLDER, { recursive: true });
  for (const [name, bytes] of await untar(await nodeEnv.fetch(SOURCE), SOURCE_SHA256)) if (/\.[ch]$/.test(name)) writeFileSync(join(FOLDER, name), bytes);
  return FOLDER;
}
// The library that TIC-80 has, that of Lua 5.2 beside its own; and, so that a run gives the same each time, no seed of hashes.
export const OPTIONS = ['-O1', '-w', '-std=gnu99', '-DLUA_COMPAT_5_2', '-Dluai_makeseed()=0'];
const CORE = ['lapi', 'lcode', 'lctype', 'ldebug', 'ldo', 'ldump', 'lfunc', 'lgc', 'llex', 'lmem', 'lobject', 'lopcodes', 'lparser', 'lstate', 'lstring', 'ltable', 'ltm', 'lundump', 'lvm', 'lzio', 'lauxlib'];
const LIBRARIES = ['lbaselib', 'lbitlib', 'lcorolib', 'ldblib', 'liolib', 'lmathlib', 'loslib', 'lstrlib', 'ltablib', 'lutf8lib', 'loadlib', 'linit'];

async function program(name: 'lua' | 'luac', parts: string[]): Promise<string | null> {
  const from = await luaSource();
  if (from === null) return null;
  const exe = join(from, name);
  if (!existsSync(exe)) {
    const partial = `${exe}.${process.pid}`;
    execFileSync('cc', [...OPTIONS, '-o', partial, ...[...parts, name].map((f) => join(from, `${f}.c`)), '-lm']);
    renameSync(partial, exe);
  }
  return exe;
}

// What the original prints for a program, with its error's message if one ends it.
export async function lua(): Promise<((text: string) => string) | null> {
  const exe = await program('lua', [...CORE, ...LIBRARIES]);
  return exe === null ? null : ((text) => {
    // A program of machines/lua has the name "program" in messages.
    const cwd = join(FOLDER, String(process.pid));
    mkdirSync(cwd, { recursive: true });
    writeFileSync(join(cwd, 'program'), text, 'latin1');
    const run = spawnSync(exe, ['program'], { cwd, encoding: 'latin1', maxBuffer: 1 << 28 });
    return run.stdout + run.stderr;
  });
}

// What the original's compiler gives for a program.
export async function luac(): Promise<((text: string) => Compiled) | null> {
  const exe = await program('luac', CORE);
  return exe === null ? null : ((text) => {
    const out = `${exe}.${process.pid}.out`;
    execFileSync(exe, ['-o', out, '-'], { input: Buffer.from(text, 'latin1') });
    return undump(execFileSync('cat', [out]));
  });
}
function undump(b: Buffer): Compiled {
  let at = 34; // after the header, whose sizes are those of a computer of 64 bits, and the number of upvalues
  const byte = (): number => b[at++];
  const int = (): number => b.readInt32LE((at += 4) - 4);
  const long = (): bigint => b.readBigInt64LE((at += 8) - 8);
  const string = (): string => {
    let n = byte();
    if (n === 255) n = Number(long());
    return n === 0 ? '' : b.toString('latin1', at, (at += n - 1));
  };
  const list = <T>(one: () => T): T[] => Array.from({ length: int() }, one);
  const read = (): Compiled => {
    string();
    const lines: [number, number] = [int(), int()];
    const [parameters, vararg, registers] = [byte(), byte() ? 1 : 0, byte()];
    const code = list(int).map((c) => c >>> 0);
    const constants = list(() => {
      const kind = byte();
      if (kind === 0) return 'nil';
      if (kind === 1) return `boolean ${byte()}`;
      if (kind === 3) return `float ${BigInt.asUintN(64, long())}`;
      return kind === 19 ? `integer ${BigInt.asUintN(64, long())}` : `string ${string()}`;
    });
    const places = list(() => byte() * 256 + byte());
    const functions = list(read);
    const at_lines = list(int);
    const locals = list(() => [string(), int(), int()] as [string, number, number]);
    const names = list(string);
    return {
      lines, parameters, vararg, registers, code: code.map((c, i) => [c, at_lines[i]]), constants,
      upvalues: places.map((p, i) => [names[i], p]), locals, functions,
    };
  };
  return read();
}
