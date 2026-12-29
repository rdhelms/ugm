// What UGM asks both of Microsoft's Windows and of its own description of Windows about files of models (d3dxof.dll): programs made by
// windows-program.ts that have such files in their memory, of templates and data made up for them.

import { halves, joined, words, type Argument, type Program, type Sheet, type There } from './windows-program.ts';

const DATA = words(0x3D82AB44, 0x11CF62DA, 0x200039AB, 0x33E471AF);
const REFERENCE = words(0x3D82AB45, 0x11CF62DA, 0x200039AB, 0x33E471AF);
const id = (n: number): string => `<0000000${n}-1234-5678-9abc-def012345678>`;
const idBytes = (n: number): Uint8Array => joined(words(n), halves(0x1234, 0x5678), Uint8Array.of(0x9A, 0xBC, 0xDE, 0xF0, 0x12, 0x34, 0x56, 0x78));
const text = (s: string): Uint8Array => new TextEncoder().encode(`xof 0302txt 0032\n${s}`);

class Files {
  readonly p: Program;
  readonly reader: There;
  constructor(p: Program) {
    this.p = p;
    this.reader = { at: p.space(4) };
    p.value('DirectXFileCreate', this.reader.at);
  }
  private method(object: There, name: string): number {
    const kind = name.slice(0, name.indexOf('_'));
    return this.p.methods(object, this.p.methodsOf(kind)) + 4 * this.p.placeOf(name);
  }
  tells(object: There, name: string, ...args: Argument[]): There { return this.p.value(this.method(object, name), object, ...args); }
  templates(s: string | Uint8Array): void { const bytes = typeof s === 'string' ? text(s) : s; this.tells(this.reader, 'XFile_RegisterTemplates', bytes, bytes.length); }
  open(s: string | Uint8Array): There {
    const bytes = typeof s === 'string' ? text(s) : s;
    const list = this.p.space(4);
    this.tells(this.reader, 'XFile_CreateEnumObject', words(this.p.data(bytes), bytes.length), 2, list);
    return { at: list };
  }
  // The next datum of a file, or of a datum, as what it is.
  next(from: There, name = 'XList_GetNextDataObject'): There { const at = this.p.space(4); this.tells(from, name, at); return { at }; }
  inside(from: There, kind = DATA): There {
    const [any, at] = [this.next(from, 'XData_GetNextObject'), this.p.space(4)];
    this.p.value(this.p.methods(any, 3), any, kind, at);
    return { at };
  }
  // Tells n bytes of a datum, or of one of its members, and how many there are.
  bytes(datum: There, n: number, member: string | number = 0): There {
    const [size, at] = [this.p.space(4), this.p.space(4)];
    this.tells(datum, 'XData_GetData', member, size, at);
    this.p.copy(size, 4);
    if (n) this.p.copy({ at }, n);
    return { at };
  }
  named(datum: There, kind = 'XData'): void { const [n, to] = [this.p.space(4), this.p.space(64)]; this.p.put(n, words(64)); this.tells(datum, `${kind}_GetName`, to, n); this.p.copy(n, 4); this.p.copy(to, 16); }
  type(datum: There): void { const at = this.p.space(4); this.tells(datum, 'XData_GetType', at); this.p.copy({ at }, 16); }
}

const PAIR = `template Pair { ${id(1)} WORD a; DWORD b; }\n`;
const ALL = `template All { ${id(2)} WORD a; DWORD b; FLOAT c; DOUBLE d; CHAR e; UCHAR f; SWORD g; SDWORD h; STRING i; Pair j; }\n`;
const LISTS = `template Row { ${id(3)} DWORD n; array DWORD v[n]; }\ntemplate Both { ${id(9)} DWORD a; FLOAT b; }\ntemplate Lists { ${id(4)} DWORD n; array Both pairs[n]; DWORD m; array Row rows[m]; array FLOAT f[2][3]; }\n`;
const BOX = `template Box { ${id(5)} DWORD n; [...] }\ntemplate Shut { ${id(6)} DWORD n; }\ntemplate Few { ${id(7)} DWORD n; [Pair] }\n`;
const HERE = PAIR + ALL + LISTS + BOX;
const token = (n: number, s: string): Uint8Array => joined(halves(n), words(s.length), new TextEncoder().encode(s));

const CASES: [string, (f: Files, p: Program) => void][] = [
  ['templates', (f) => { f.templates(HERE); f.templates(HERE); f.templates('template Wrong { <1> }'); f.templates(new Uint8Array(64)); }],
  ['a file without data', (f) => { const list = f.open(PAIR); f.next(list); f.next(list); }],
  ['what is no file of models', (f) => { f.open(new Uint8Array(64)); f.open(joined(new TextEncoder().encode('xof 0302abc 0032 '))); }],
  ['a file that is not there', (f, p) => { f.tells(f.reader, 'XFile_CreateEnumObject', 'nothing.x', 0, p.space(4)); }],
  ['members of every kind', (f, p) => {
    f.templates(HERE);
    const it = f.next(f.open('All { 1; 2; 3.5; -4.25; 65; 200; -7; -8; "text here"; 9; 10;; }'));
    const at = f.bytes(it, 26);
    const last = p.space(4);
    p.call('RtlMoveMemory', last, at, 4);
    p.call('InterlockedExchangeAdd', last, 26);
    const said = p.space(4);
    p.call('RtlMoveMemory', said, { at: last }, 4);
    p.string({ at: said });
    f.bytes(it, 6, 'j');
    f.bytes(it, 4, 'c');
    f.bytes(it, 0, 'z');
  }],
  ...['0.1', '-1.5', '3', '1e3', '-2.5E-2', '.5', '7.', '123456789.125', '0.000001', '+4.0', '1.5f', '0x10', '1.0e3', '1.5e-2', '1E3', '2.5E2', '2.5E+2', '+3', '-.5', '1.#QNAN0', '-1.#IND00', '1.', '00012.5', '5e'].map((n): (typeof CASES)[number] => [`the number ${n}`, (f) => {
    f.templates(`template Real { ${id(8)} FLOAT v; }`);
    f.bytes(f.next(f.open(`Real { ${n}; }`)), 4);
  }]),
  ...['3', '-3', '4294967295', '3.7', '"1"', '0x10'].map((n): (typeof CASES)[number] => [`the whole number ${n}`, (f) => { f.templates(HERE); f.bytes(f.next(f.open(`Shut { ${n}; }`)), 4); }]),
  ['numbers with a fraction', (f) => {
    f.templates(`template Reals { ${id(8)} DWORD n; array FLOAT v[n]; }`);
    f.bytes(f.next(f.open('Reals { 5; 0.1, -1.5, 3.0, 123456789.125, 0.000001; }')), 24);
  }],
  ['lists', (f) => { f.templates(HERE); const it = f.next(f.open('Lists some {\n 2;\n 1;2.0;,\n 3;4.0;;\n 2;\n 2;5,6;,\n 1;7;;\n 1.0,2.0,3.0,4.0,5.0,6.0;\n}')); f.bytes(it, 64); f.bytes(it, 12, 'pairs'); f.named(it); f.type(it); }],
  ['names and numbers of data', (f, p) => {
    f.templates(HERE);
    const list = f.open(`Shut one { ${id(9)} 1; }\nShut { 2; }\nShut two { 3; }`);
    const one = f.next(list);
    f.named(one); f.tells(one, 'XData_GetId', p.tell(16));
    const none = f.next(list);
    f.named(none); f.tells(none, 'XData_GetId', p.space(16));
    const size = p.space(4);
    f.tells(one, 'XData_GetName', 0, size); p.copy(size, 4);
    const to = p.space(4);
    f.tells(list, 'XList_GetDataObjectByName', 'two', to); f.bytes({ at: to }, 4);
    f.tells(list, 'XList_GetDataObjectByName', 'three', p.space(4));
    f.tells(list, 'XList_GetDataObjectById', idBytes(9), to); f.bytes({ at: to }, 4);
    f.tells(list, 'XList_GetDataObjectById', idBytes(3), p.space(4));
  }],
  ['data in others', (f) => {
    f.templates(HERE);
    const list = f.open('Shut last { 7; }\nBox a {\n 1;\n Box b { 2; Shut { 3; } }\n Shut c { 4; }\n { last }\n}\nShut { 5; }');
    f.next(list);
    const a = f.next(list);
    const b = f.inside(a);
    f.bytes(b, 4); f.named(b);
    f.bytes(f.inside(b), 4); f.next(b, 'XData_GetNextObject');
    f.bytes(f.inside(a), 4);
    const last = f.inside(a, REFERENCE);
    f.named(last, 'XRef');
    f.bytes(f.next(last, 'XRef_Resolve'), 4);
    f.next(a, 'XData_GetNextObject');
    f.bytes(f.next(list), 4);
    f.next(list);
  }],
  ['a template that is not there', (f) => { f.templates(HERE); const list = f.open('Shut { 1; }\nThing { 2; }\nShut { 3; }'); f.next(list); f.next(list); f.next(list); }],
  ['a file that breaks off', (f) => { f.templates(HERE); const list = f.open('Shut { 1; }\nLists { 1; 2;'); f.next(list); f.next(list); }],
  ['a text where a number belongs', (f) => { f.templates(HERE); const list = f.open('Shut { "1"; }'); f.next(list); }],
  ['notes and signs between', (f) => { f.templates(HERE); const list = f.open('// a note\nShut { # another\n 1; // more\n }\nPair{2;3;}\nPair {4,5;}'); f.bytes(f.next(list), 4); f.bytes(f.next(list), 6); f.bytes(f.next(list), 6); }],
  ['templates that the file has', (f) => { const list = f.open(`${HERE}Pair { 8; 9; }`); const it = f.next(list); f.bytes(it, 6); f.type(it); }],
  ['the binary form', (f) => {
    const head = new TextEncoder().encode('xof 0302bin 0032');
    f.templates(joined(head, halves(31), token(1, 'Odd'), halves(10, 5), idBytes(9), halves(41), token(1, 'n'), halves(20, 52, 42), token(1, 'v'), halves(14), token(1, 'n'), halves(15, 20, 49), token(1, 's'), halves(20, 11)));
    const list = f.open(joined(head, token(1, 'Odd'), token(1, 'name'), halves(10, 6), words(1, 2), halves(7), words(2), new Uint8Array(Float32Array.of(1.5, -2).buffer), token(2, 'hello'), halves(20, 11)));
    const it = f.next(list);
    f.bytes(it, 12); f.bytes(it, 8, 'v'); f.named(it); f.type(it);
    f.next(list);
  }],
];

export const MODELS: Sheet = {
  name: 'files of models',
  make(p) {
    for (const [name, ask] of CASES) { ask(new Files(p), p); p.end(name); }
  },
};
export const MODELS_ALONE: Sheet[] = CASES.map(([name, ask]) => ({ name: `values ${name}`, make: (p) => { ask(new Files(p), p); p.end(name); } }));
