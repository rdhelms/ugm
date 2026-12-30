// WebAssembly test scripts (.wast files, as the WebAssembly specification's test suite has them), read into the
// commands that a check carries out. The modules and the constants in a script are turned into WebAssembly's binary
// format by the WebAssembly Binary Toolkit (npm package wabt, Apache-2.0), used only when a check runs.

export type Value = { type: 'i32' | 'i64' | 'f32' | 'f64' | 'funcref' | 'externref'; bits: bigint | 'nan' | 'any' };
// bits: a number's bits, or a reference as machines/webassembly holds it (0: null, else 1 more than its number);
// 'nan': any result that is not a number; 'any': any reference but null.

export type Action = { get: boolean; module: string | null; name: Uint8Array; args: Value[] };
export type Command =
  | { k: 'module'; line: number; id: string | null; bytes: Uint8Array }
  | { k: 'register'; line: number; id: string | null; as: string }
  | { k: 'action'; line: number; action: Action }
  | { k: 'return'; line: number; action: Action; results: Value[] }
  | { k: 'trap'; line: number; action: Action; why: string } // assert_trap or assert_exhaustion
  | { k: 'module-trap'; line: number; bytes: Uint8Array; why: string }
  | { k: 'unlinkable'; line: number; bytes: Uint8Array; why: string } // a module that is not given what it imports
  | { k: 'refused'; line: number; what: string }; // a module that is not to be decoded: invalid or malformed

// An S-expression: an atom or a string, or a list; with its place in the source.
type Sexp = { at: number; end: number; atom?: string; text?: Uint8Array; list?: Sexp[] };

function read(source: string): Sexp[] {
  let p = 0;
  const space = (): void => {
    for (;;) {
      if (/\s/.test(source[p] ?? '')) p++;
      else if (source.startsWith(';;', p)) while (p < source.length && source[p] !== '\n') p++;
      else if (source.startsWith('(;', p)) {
        let depth = 0;
        do {
          if (source.startsWith('(;', p)) { depth++; p += 2; }
          else if (source.startsWith(';)', p)) { depth--; p += 2; }
          else p++;
        } while (depth > 0 && p < source.length);
      } else return;
    }
  };
  const string = (): Uint8Array => {
    const out: number[] = [];
    p++;
    while (source[p] !== '"') {
      if (source[p] !== '\\') {
        const c = String.fromCodePoint(source.codePointAt(p)!);
        out.push(...new TextEncoder().encode(c));
        p += c.length;
        continue;
      }
      const c = source[p + 1];
      const plain: Record<string, number> = { n: 10, t: 9, r: 13, '"': 34, "'": 39, '\\': 92 };
      if (c === 'u') {
        const close = source.indexOf('}', p);
        out.push(...new TextEncoder().encode(String.fromCodePoint(parseInt(source.slice(p + 3, close).replaceAll('_', ''), 16))));
        p = close + 1;
      } else if (c in plain) {
        out.push(plain[c]);
        p += 2;
      } else {
        out.push(parseInt(source.slice(p + 1, p + 3), 16));
        p += 3;
      }
    }
    p++;
    return Uint8Array.from(out);
  };
  const one = (): Sexp => {
    const at = p;
    if (source[p] === '"') { const text = string(); return { at, end: p, text }; }
    if (source[p] === '(') {
      const list: Sexp[] = [];
      p++;
      for (space(); source[p] !== ')'; space()) {
        if (p >= source.length) throw new Error('a list of the script does not end');
        list.push(one());
      }
      p++;
      return { at, end: p, list };
    }
    while (p < source.length && !/[\s()";]/.test(source[p])) p++;
    if (p === at) throw new Error(`unexpected "${source[p]}"`);
    return { at, end: p, atom: source.slice(at, p) };
  };
  const out: Sexp[] = [];
  for (space(); p < source.length; space()) out.push(one());
  return out;
}

type Wabt = Awaited<ReturnType<typeof import('wabt')>>;
let toolkit: Promise<Wabt> | null = null;

const binary = (wabt: Wabt, name: string, text: string): Uint8Array => {
  const m = wabt.parseWat(name, new TextEncoder().encode(text), { mutable_globals: true, sat_float_to_int: true, sign_extension: true, multi_value: true, bulk_memory: true, reference_types: true });
  try {
    m.resolveNames();
    return m.toBinary({ write_debug_names: false }).buffer;
  } finally {
    m.destroy();
  }
};

// The bits of numbers as the script writes them: each is the value of a global of one module.
function numbers(wabt: Wabt, consts: { type: string; text: string }[]): bigint[] {
  if (consts.length === 0) return [];
  const m = binary(wabt, 'constants', `(module ${consts.map((c) => `(global ${c.type} (${c.type}.const ${c.text}))`).join('\n')})`);
  let p = 8;
  const uleb = (): number => {
    let v = 0;
    for (let s = 0; ; s += 7) { const b = m[p++]; v += (b & 0x7f) * 2 ** s; if (b < 128) return v; }
  };
  const sleb = (): bigint => {
    let v = 0n;
    for (let s = 0n; ; s += 7n) {
      const b = m[p++];
      v |= BigInt(b & 0x7f) << s;
      if (b < 128) return b & 0x40 ? v - (1n << (s + 7n)) : v;
    }
  };
  while (m[p] !== 6) { p++; const n = uleb(); p += n; }
  p++;
  uleb();
  if (uleb() !== consts.length) throw new Error('the constants are not all there');
  return consts.map(({ type }) => {
    p += 3; // its type, that it does not change, and the instruction
    const v = new DataView(m.buffer, m.byteOffset + p);
    let bits: bigint;
    if (type === 'f32') { bits = BigInt(v.getUint32(0, true)); p += 4; }
    else if (type === 'f64') { bits = v.getBigUint64(0, true); p += 8; }
    else bits = BigInt.asUintN(type === 'i32' ? 32 : 64, sleb());
    p++; // end
    return bits;
  });
}

const tools = (): Promise<Wabt> => (toolkit ??= import('wabt').then((w) => w.default()));

// A module written in the text format, in the binary format.
export const assemble = async (name: string, text: string): Promise<Uint8Array> => binary(await tools(), name, text);

export async function readScript(name: string, source: string): Promise<Command[]> {
  const wabt = await tools();
  const top = read(source);
  const lineAt = (at: number): number => source.slice(0, at).split('\n').length;
  const consts: { type: string; text: string; into: Value }[] = [];
  const value = (e: Sexp): Value => {
    const [op, arg] = e.list!;
    const [type, what] = op.atom!.split('.');
    if (type === 'ref') {
      if (what === 'null') return { type: arg.atom === 'extern' ? 'externref' : 'funcref', bits: 0n };
      const t = what === 'extern' ? 'externref' : 'funcref';
      return { type: t, bits: arg ? BigInt(arg.atom!) + 1n : 'any' };
    }
    const v: Value = { type: type as Value['type'], bits: 'nan' };
    if (!arg.atom!.startsWith('nan:canonical') && !arg.atom!.startsWith('nan:arithmetic')) consts.push({ type, text: arg.atom!, into: v });
    return v;
  };
  const action = (e: Sexp): Action => {
    const [op, ...rest] = e.list!;
    const id = rest[0].atom ?? null;
    if (id !== null) rest.shift();
    return { get: op.atom === 'get', module: id, name: rest[0].text!, args: rest.slice(1).map(value) };
  };
  const moduleOf = (e: Sexp): { id: string | null; bytes: Uint8Array } => {
    const rest = e.list!.slice(1);
    const id = rest[0]?.atom?.startsWith('$') ? rest.shift()!.atom! : null;
    const form = rest[0]?.atom;
    const text = (): Uint8Array => {
      const parts = rest.slice(1).map((x) => x.text!);
      const out = new Uint8Array(parts.reduce((n, x) => n + x.length, 0));
      parts.reduce((n, x) => { out.set(x, n); return n + x.length; }, 0);
      return out;
    };
    if (form === 'binary') return { id, bytes: text() };
    if (form === 'quote') return { id, bytes: binary(wabt, name, `(module ${new TextDecoder().decode(text())})`) };
    return { id, bytes: binary(wabt, name, source.slice(e.at, e.end)) };
  };
  const COMMANDS = new Set(['module', 'register', 'invoke', 'get', 'assert_return', 'assert_trap', 'assert_exhaustion', 'assert_invalid', 'assert_malformed', 'assert_unlinkable']);
  // A script of no commands is the fields of one module.
  if (!top.some((e) => COMMANDS.has(e.list?.[0]?.atom ?? ''))) return [{ k: 'module', line: 1, id: null, bytes: binary(wabt, name, `(module ${source})`) }];
  const out = top.map((e): Command => {
    const line = lineAt(e.at);
    const [op, ...rest] = e.list!;
    switch (op.atom) {
      case 'module': return { k: 'module', line, ...moduleOf(e) };
      case 'register': return { k: 'register', line, as: new TextDecoder().decode(rest[0].text!), id: rest[1]?.atom ?? null };
      case 'invoke': case 'get': return { k: 'action', line, action: action(e) };
      case 'assert_return': return { k: 'return', line, action: action(rest[0]), results: rest.slice(1).map(value) };
      case 'assert_trap': case 'assert_exhaustion': {
        const why = new TextDecoder().decode(rest[1].text!);
        return rest[0].list![0].atom === 'module' ? { k: 'module-trap', line, bytes: moduleOf(rest[0]).bytes, why } : { k: 'trap', line, action: action(rest[0]), why };
      }
      case 'assert_unlinkable': return { k: 'unlinkable', line, bytes: moduleOf(rest[0]).bytes, why: new TextDecoder().decode(rest[1].text!) };
      case 'assert_invalid': case 'assert_malformed': return { k: 'refused', line, what: op.atom };
      default: throw new Error(`${name}:${line}: unknown command "${op.atom}"`);
    }
  });
  numbers(wabt, consts).forEach((bits, i) => { consts[i].into.bits = bits; });
  return out;
}
