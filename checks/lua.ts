// Lua programs on machines/lua, for the checks of it: Lua's own test suite (https://www.lua.org/tests, MIT), fetched at
// test time and never stored here, and a program's run and its compiled functions as data.

import type { CheckEnv } from '../src/evidence.ts';
import type { Executor } from '../src/executor.ts';
import { elaborate, type Design } from '../src/index.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';

const SUITE = 'https://www.lua.org/tests/lua-5.3.4-tests.tar.gz';
const SUITE_SHA256 = 'b80771238271c72565e5a1183292ef31bd7166414cd0d43a8eb79845fa7f599f';
const FILES = ['webassembly/float', 'lua/elementary', 'lua/library', 'lua/pico8', 'lua/luajit', 'lua/lua', 'lua/bench'].map((f) => `machines/${f}.ugm`);

// `library`: a library to use in place of Lua's own.
export async function luaDesign(env: Pick<CheckEnv, 'text'>, library?: string, root = 'lua_bench'): Promise<Design> {
  const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
  if (library !== undefined) {
    sources[2].text = `const LIBRARY_BYTES: u32 = ${library.length - 1};\nconst LIBRARY: u8[LIBRARY_BYTES] = [${[...latin1.encode(library.slice(0, -1))].join(', ')}];\nconst LIBRARY_LAST_BYTES: u32 = 1;\nconst LIBRARY_LAST: u8[LIBRARY_LAST_BYTES] = [${library.charCodeAt(library.length - 1)}];\n`;
  }
  return elaborate(sources, root);
}

// Text whose characters are the bytes of a file.
export const latin1 = {
  encode: (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0)),
  decode: (b: Uint8Array): string => {
    let s = '';
    for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
    return s;
  },
};

// The files of a .tar.gz with a given SHA-256, by the last part of their names.
export async function untar(gz: Uint8Array, digest: string): Promise<Map<string, Uint8Array>> {
  if (sha256(gz) !== digest) throw new Error('the archive is not the one that this check was made with');
  const tar = new Uint8Array(await new Response(new Blob([gz as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  const files = new Map<string, Uint8Array>();
  for (let at = 0; at + 512 <= tar.length && tar[at] !== 0;) {
    const field = (from: number, n: number): string => latin1.decode(tar.subarray(at + from, at + from + n)).split('\0')[0];
    const size = parseInt(field(124, 12), 8);
    if (field(156, 1) === '0') files.set(field(0, 100).split('/').pop()!, tar.subarray(at + 512, at + 512 + size));
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}
export async function suiteFile(env: CheckEnv, name: string): Promise<string> {
  const file = (await untar(await env.fetch(SUITE), SUITE_SHA256)).get(`${name}.lua`);
  if (!file) throw new Error(`the suite has no ${name}.lua`);
  return latin1.decode(file);
}

const ENDED = 17n;
const SLICE = 4096;

export class LuaRun {
  readonly m: Executor;
  readonly ended: boolean;
  private readonly val: number;
  private readonly tag: number;
  private readonly inside: string;

  // `inside`: where the bench is in the design, if it is not the design's root: the name of its instance and a point.
  constructor(design: Design, program: string, ticks: number, inside = '') {
    this.inside = inside;
    const m = (this.m = wasm(design));
    const doing = `${inside}doing`;
    this.val = m.memSlot(`${inside}val`);
    this.tag = m.memSlot(`${inside}tag`);
    m.writeMemory(m.memSlot(`${inside}program`), Uint32Array.from(latin1.encode(program)));
    m.setInput('length', BigInt(program.length));
    for (let t = 0; t < ticks && m.reg(doing) !== ENDED; t += SLICE) m.run(SLICE, [], () => false);
    this.ended = m.reg(doing) === ENDED;
  }

  get printed(): string {
    const text = this.m.memSlot(`${this.inside}text`);
    return latin1.decode(Uint8Array.from({ length: Number(this.m.reg(`${this.inside}text_n`)) }, (_, i) => Number(this.m.memValue(text, i))));
  }
  // The error that ended the program, or null.
  get error(): string | null {
    if (!this.ended) return 'no end';
    if (this.m.reg(`${this.inside}vm.has_failed`) === 0n) return null;
    const kind = this.m.memValue(this.tag, 1);
    return (kind & 0x1en) === 16n ? this.string(this.low(1)) : `an error value of kind ${kind}`;
  }

  word(at: number): bigint { return this.m.memValue(this.val, at); }
  low(at: number): number { return Number(this.word(at) & 0xffffffffn); }
  string(at: number): string {
    return latin1.decode(Uint8Array.from({ length: this.low(at + 1) }, (_, i) => Number((this.word(at + 3 + (i >> 3)) >> BigInt((i & 7) * 8)) & 255n)));
  }

  // A compiled function, as the original's luac writes one (test/lua-original.ts reads that).
  proto(p: number): Compiled {
    const info = this.word(p + 7);
    const list = (at: number): number[] => {
      const v = this.low(p + at);
      return Array.from({ length: Math.max(0, Number(this.word(v) & 0xffffffn) - 1) }, (_, i) => v + 1 + i);
    };
    const pairs = (at: number): [number, bigint][] => list(at).flatMap((e, i, all) => (i % 2 === 0 ? [[this.low(e), this.word(all[i + 1])] as [number, bigint]] : []));
    const code = list(1).slice(0, Number((info >> 32n) & 0xffffffn)).map((e) => this.word(e));
    return {
      lines: [this.low(p + 8), Number(this.word(p + 8) >> 32n)],
      parameters: Number(info & 255n), vararg: Number((info >> 8n) & 1n), registers: Number((info >> 16n) & 255n),
      code: code.map((c) => [Number(c & 0xffffffffn), Number(c >> 32n)]),
      constants: list(2).map((e) => {
        const kind = Number(this.m.memValue(this.tag, e));
        return kind === 0 ? 'nil' : kind === 1 ? `boolean ${this.word(e)}` : kind === 3 ? `integer ${this.word(e)}` : kind === 4 ? `float ${this.word(e)}` : `string ${this.string(this.low(e))}`;
      }),
      upvalues: pairs(4).map(([name, from]) => [this.string(name), Number(from)]),
      locals: pairs(5).map(([name, range]) => [this.string(name), Number(range & 0xffffffffn), Number(range >> 32n)]),
      functions: list(3).map((e) => this.proto(this.low(e))),
    };
  }
}

export type Compiled = {
  lines: [number, number];
  parameters: number; vararg: number; registers: number;
  code: [number, number][]; // each instruction and its line
  constants: string[];
  upvalues: [string, number][]; // the number: its place, and 256 for a register of the function around it
  locals: [string, number, number][];
  functions: Compiled[];
};
