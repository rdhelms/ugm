// Reading and rewriting class files (The Java Virtual Machine Specification, chapter 4): what a class declares, for a program that
// is compiled against it, and the same class without what only debuggers read, and with some of its
// methods in other hands.

export type Constant = { tag: number; at: number; a: number; b: number; text: string };
export type Attribute = { name: string; at: number; size: number };
export type Member = { flags: number; name: string; type: string; attributes: Attribute[] };
export type ClassInfo = { bytes: Uint8Array; name: string; flags: number; up: string | null; interfaces: string[]; fields: Member[]; methods: Member[]; attributes: Attribute[]; constants: Constant[] };

const UTF8 = 1, LONG = 5, DOUBLE = 6, CLASS = 7, METHOD = 10, NAME_AND_TYPE = 12;
const NATIVE = 256, STATIC = 8;

export function utf8(b: Uint8Array, from: number, n: number): string {
  let s = '';
  for (let i = from; i < from + n;) {
    const c = b[i];
    if (c < 0x80) { s += String.fromCharCode(c); i++; } else if (c < 0xe0) { s += String.fromCharCode((c & 31) << 6 | b[i + 1] & 63); i += 2; } else { s += String.fromCharCode((c & 15) << 12 | (b[i + 1] & 63) << 6 | b[i + 2] & 63); i += 3; }
  }
  return s;
}

export function readClass(bytes: Uint8Array): ClassInfo {
  const two = (a: number): number => bytes[a] << 8 | bytes[a + 1];
  const four = (a: number): number => (two(a) << 16 | two(a + 2)) >>> 0;
  if (four(0) !== 0xcafebabe) throw new Error('no class file');
  const constants: Constant[] = [];
  let at = 10;
  for (let i = 1, n = two(8); i < n; i++) {
    const tag = bytes[at];
    const c: Constant = { tag, at, a: 0, b: 0, text: '' };
    constants[i] = c;
    if (tag === UTF8) { c.text = utf8(bytes, at + 3, two(at + 1)); at += 3 + two(at + 1); } else if (tag === LONG || tag === DOUBLE) { at += 9; i++; } else if (tag === CLASS || tag === 8) { c.a = two(at + 1); at += 3; } else if (tag === 3 || tag === 4) at += 5;
    else if (tag >= 9 && tag <= 12) { c.a = two(at + 1); c.b = two(at + 3); at += 5; } else throw new Error(`a constant of kind ${tag}`);
  }
  const className = (k: number): string => constants[constants[k].a].text;
  const flags = two(at);
  const name = className(two(at + 2));
  const up = two(at + 4) ? className(two(at + 4)) : null;
  const interfaces = Array.from({ length: two(at + 6) }, (_, i) => className(two(at + 8 + i * 2)));
  at += 8 + interfaces.length * 2;
  const attributes = (): Attribute[] => {
    const n = two(at);
    at += 2;
    return Array.from({ length: n }, () => {
      const a = { name: constants[two(at)].text, at: at + 6, size: four(at + 2) };
      at += 6 + a.size;
      return a;
    });
  };
  const members = (): Member[] => {
    const n = two(at);
    at += 2;
    return Array.from({ length: n }, () => {
      const m: Member = { flags: two(at), name: constants[two(at + 2)].text, type: constants[two(at + 4)].text, attributes: [] };
      at += 6;
      m.attributes = attributes();
      return m;
    });
  };
  const fields = members();
  const methods = members();
  return { bytes, name, flags, up, interfaces, fields, methods, attributes: attributes(), constants };
}

// The types of a method's parameters.
export const parameters = (type: string): string[] => type.slice(1, type.indexOf(')')).match(/\[*([BCDFIJSZ]|L[^;]*;)/g) ?? [];

// What carries a method out instead of its own code: a method with a number of the machine's, or a static method of the class
// `of`, whose first parameter is the object if this one is not static.
export type Instead = { at: number } | { of: string; type: string };

// The length of the instruction at `at` of the code that begins at `from`.
// By the instruction's number; 0: it is not always the same.
const LENGTHS = '1111111111111111232332222211111111111111111111111111112222211111111111111111111111111111111111111111111111111111111111111111111111113111111111111111111113333333333333333200111111333333355323113311043355';
function lengthOf(b: Uint8Array, at: number, from: number): number {
  const op = b[at];
  const four = (a: number): number => b[a] << 24 | b[a + 1] << 16 | b[a + 2] << 8 | b[a + 3];
  if (op === 0xaa || op === 0xab) {
    const p = at + 4 - ((at - from) & 3);
    return op === 0xab ? p + 8 + four(p + 4) * 8 - at : p + 12 + (four(p + 8) - four(p + 4) + 1) * 4 - at;
  }
  if (op === 0xc4) return b[at + 1] === 0x84 ? 6 : 4;
  return Number(LENGTHS[op]);
}

// The class with only what a machine needs to run it, and with `instead` for some of its methods, by their names with their types.
export function rewritten(c: ClassInfo, instead: ReadonlyMap<string, Instead> = new Map()): Uint8Array {
  const { bytes, constants } = c;
  const two = (a: number): number => bytes[a] << 8 | bytes[a + 1];
  const four = (a: number): number => (two(a) << 16 | two(a + 2)) >>> 0;
  const place = new Map<string, number>();
  constants.forEach((k, i) => { if (k.tag === UTF8 && !place.has(k.text)) place.set(k.text, i); });
  // The constants that are still named, in the order that they had: some instructions have a byte for the number of one.
  const used = new Uint8Array(constants.length);
  const use = (i: number): void => {
    if (!i || used[i]) return;
    used[i] = 1;
    const k = constants[i];
    if (k.tag >= CLASS) { use(k.a); if (k.tag >= 9) use(k.b); }
  };
  // The attributes, beside the code, that are kept, and which of their words are numbers of constants; what comes after a word that counts comes that often.
  const LISTS: Record<string, { counted: boolean; constants: boolean[] }> = {
    ConstantValue: { counted: false, constants: [true] }, At: { counted: false, constants: [false] }, Signature: { counted: false, constants: [true] }, EnclosingMethod: { counted: false, constants: [true, true] },
    Exceptions: { counted: true, constants: [true] }, InnerClasses: { counted: true, constants: [true, true, true, false] },
  };
  const isConstant = (a: Attribute, word: number): boolean => {
    const { counted, constants: c } = LISTS[a.name];
    return counted ? word > 0 && c[(word - 1) % c.length] : c[word];
  };
  const kept = (m: Member): Attribute[] => m.attributes.filter((a) => (a.name === 'Code' && !instead.has(m.name + m.type)) || a.name in LISTS);
  const useAll = (a: Attribute): void => { use(place.get(a.name)!); for (let i = 0; i < a.size / 2; i++) if (isConstant(a, i)) use(two(a.at + i * 2)); };
  const operands = (from: number, n: number, visit: (at: number, wide: boolean) => void): void => {
    for (let at = from; at < from + n; at += lengthOf(bytes, at, from)) {
      const op = bytes[at];
      if (op === 0x12) visit(at + 1, false);
      else if (op === 0x13 || op === 0x14 || (op >= 0xb2 && op <= 0xb9) || op === 0xbb || op === 0xbd || op === 0xc0 || op === 0xc1 || op === 0xc5) visit(at + 1, true);
      else if (op === 0xba) throw new Error('invokedynamic');
    }
  };
  let at = 10;
  for (const k of constants) if (k) at = Math.max(at, k.at + (k.tag === UTF8 ? 3 + two(k.at + 1) : k.tag === LONG || k.tag === DOUBLE ? 9 : k.tag === CLASS || k.tag === 8 ? 3 : 5));
  const head = at; // the flags of the class
  use(two(head + 2));
  use(two(head + 4));
  c.interfaces.forEach((_, i) => { use(two(head + 8 + i * 2)); });
  for (const m of [...c.fields, ...c.methods]) {
    use(place.get(m.name)!);
    use(place.get(m.type)!);
    for (const a of kept(m)) {
      if (a.name !== 'Code') { useAll(a); continue; }
      use(place.get(a.name)!);
      const n = four(a.at + 4);
      operands(a.at + 8, n, (i, wide) => { use(wide ? two(i) : bytes[i]); });
      for (let i = 0, t = a.at + 8 + n; i < two(t); i++) use(two(t + 2 + i * 8 + 6));
    }
  }
  const own = c.attributes.filter((a) => a.name in LISTS);
  own.forEach(useAll);
  const number = new Uint16Array(constants.length);
  let count = 1;
  const pool: number[] = [];
  const u2 = (out: number[], v: number): void => { out.push(v >> 8 & 255, v & 255); };
  const u4 = (out: number[], v: number): void => { u2(out, v >>> 16); u2(out, v & 65535); };
  const wide = (k: Constant): number => (k.tag === LONG || k.tag === DOUBLE ? 2 : 1);
  constants.forEach((k, i) => { if (used[i]) { number[i] = count; count += wide(k); } });
  constants.forEach((k, i) => {
    if (!used[i]) return;
    pool.push(k.tag);
    if (k.tag >= CLASS) { u2(pool, number[k.a]); if (k.tag >= 9) u2(pool, number[k.b]); } else for (let j = k.at + 1, end = j + (k.tag === UTF8 ? 2 + two(j) : wide(k) * 4); j < end; j++) pool.push(bytes[j]);
  });
  // Those that are new.
  const more = new Map<string, number>();
  const add = (key: string, write: () => void): number => {
    let n = more.get(key);
    if (n === undefined) { write(); n = count++; more.set(key, n); }
    return n;
  };
  const text = (s: string): number => (used[place.get(s) ?? 0] ? number[place.get(s)!] : add(`"${s}`, () => { pool.push(UTF8); const b = new TextEncoder().encode(s); u2(pool, b.length); pool.push(...b); }));
  const pair = (tag: number, a: number, b?: number): number => add(`${tag}.${a}.${b}`, () => { pool.push(tag); u2(pool, a); if (b !== undefined) u2(pool, b); });

  const body: number[] = [];
  const list = (a: Attribute): void => {
    u2(body, number[place.get(a.name)!]);
    u4(body, a.size);
    for (let i = 0; i < a.size / 2; i++) { const v = two(a.at + i * 2); u2(body, isConstant(a, i) ? number[v] : v); }
  };
  u2(body, c.flags);
  u2(body, number[two(head + 2)]);
  u2(body, number[two(head + 4)]);
  u2(body, c.interfaces.length);
  c.interfaces.forEach((_, i) => { u2(body, number[two(head + 8 + i * 2)]); });
  for (const members of [c.fields, c.methods]) {
    u2(body, members.length);
    for (const m of members) {
      const other = members === c.methods ? instead.get(m.name + m.type) : undefined;
      const attributes = kept(m);
      u2(body, !other ? m.flags : 'at' in other ? m.flags | NATIVE : m.flags & ~NATIVE);
      u2(body, number[place.get(m.name)!]);
      u2(body, number[place.get(m.type)!]);
      u2(body, attributes.length + (other ? 1 : 0));
      for (const a of attributes) {
        if (a.name !== 'Code') { list(a); continue; }
        u2(body, number[place.get(a.name)!]);
        const n = four(a.at + 4);
        const code = bytes.slice(a.at + 8, a.at + 8 + n);
        operands(a.at + 8, n, (i, isWide) => {
          const to = number[isWide ? two(i) : bytes[i]];
          const p = i - a.at - 8;
          if (isWide) { code[p] = to >> 8; code[p + 1] = to & 255; } else code[p] = to;
        });
        const catches = a.at + 8 + n;
        const size = two(catches);
        u4(body, 12 + n + size * 8);
        u4(body, four(a.at));
        u4(body, n);
        for (const v of code) body.push(v);
        u2(body, size);
        for (let i = 0; i < size; i++) {
          const from = catches + 2 + i * 8;
          u2(body, two(from)); u2(body, two(from + 2)); u2(body, two(from + 4)); u2(body, number[two(from + 6)]);
        }
        u2(body, 0);
      }
      if (other && 'at' in other) { u2(body, text('At')); u4(body, 2); u2(body, other.at); } else if (other) {
        // Loads its arguments, calls the other method, and gives what that gives.
        const code: number[] = [];
        let slot = 0;
        for (const p of [...(m.flags & STATIC ? [] : ['L']), ...parameters(m.type)]) {
          code.push('J' === p ? 0x16 : 'F' === p ? 0x17 : 'D' === p ? 0x18 : p.length > 1 || p === 'L' ? 0x19 : 0x15, slot);
          slot += p === 'J' || p === 'D' ? 2 : 1;
        }
        code.push(0xb8);
        u2(code, pair(METHOD, pair(CLASS, text(other.of)), pair(NAME_AND_TYPE, text(m.name), text(other.type))));
        const result = m.type.slice(m.type.indexOf(')') + 1);
        code.push(result === 'V' ? 0xb1 : result === 'J' ? 0xad : result === 'F' ? 0xae : result === 'D' ? 0xaf : result.length > 1 ? 0xb0 : 0xac);
        u2(body, text('Code'));
        u4(body, 12 + code.length);
        u2(body, slot + 2);
        u2(body, slot);
        u4(body, code.length);
        body.push(...code);
        u2(body, 0);
        u2(body, 0);
      }
    }
  }
  u2(body, own.length);
  own.forEach(list);
  const out: number[] = [0xca, 0xfe, 0xba, 0xbe, 0, 0, 0, 49];
  u2(out, count);
  const all = new Uint8Array(out.length + pool.length + body.length);
  all.set(out);
  all.set(pool, out.length);
  all.set(body, out.length + pool.length);
  return all;
}
