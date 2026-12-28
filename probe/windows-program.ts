// Makes programs for Windows, for the checks that ask the same things of Microsoft's Windows and of UGM's description of it. A
// program made here is a file as Windows loads it (PE, for the i386) that holds a list of calls and a few instructions which make
// them one after another. It writes what it is to tell to the file OUT in the folder where it starts, and ends.
//
// What a program tells is divided into cases. After the last call of each case the program writes that case's bytes, so
// that a call that stops the program leaves what the cases before it told.

const BASE = 0x400000;
const PAGE = 0x1000;
const PLACE = BASE + PAGE;                             // where the file's own bytes come to be
const ROOM = PLACE + 0x200000;                         // memory that the file does not hold, zero when the program starts
const ROOM_BYTES = 0x400000;
export const OUT = 'out.bin';

// An argument of a call: a number; a text, for its address, with a zero after it; bytes, for their address; or what the program
// finds in its memory at an address when it makes the call.
export type There = { at: number };
export type Argument = number | string | Uint8Array | There;
// A part of what a case tells that need not be the same to the last bit (windows-near.ts), and what is there: dots of a picture, 4
// bytes each, of which the last means nothing; numbers of one byte each; real numbers of 4 bytes or of 8.
export type Near = { at: number; n: number; as: 'dots' | 'bytes' | 'reals' | 'doubles' };
export type Case = { name: string; from: number; to: number; tidy?: (told: Uint8Array) => Uint8Array; near: Near[] };

export const wide = (text: string): Uint8Array => new Uint8Array(Uint16Array.from([...text, '\0'], (c) => c.charCodeAt(0)).buffer);
export const words = (...v: number[]): Uint8Array => new Uint8Array(Uint32Array.from(v, (x) => x >>> 0).buffer);
export const halves = (...v: number[]): Uint8Array => new Uint8Array(Uint16Array.from(v, (x) => x & 0xFFFF).buffer);
export const joined = (...parts: Uint8Array[]): Uint8Array => Uint8Array.from(parts.flatMap((p) => [...p]));

// The library that has each function, from the list of machines/windows-pc/api.ugm, where `Name*` stands for NameA and NameW.
export function libraries(api: string): Map<string, string> {
  const out = new Map([['TransparentBlt', 'MSIMG32'], ['AlphaBlend', 'MSIMG32']]);
  let library = '';
  for (const [, row] of api.matchAll(/^    "(.*)",?$/gm)) {
    for (const [, owner, name, either] of row.matchAll(/([A-Z0-9_]+):|([\w?@$]+)(\*?),/g)) {
      if (owner) library = owner;
      else for (const end of either ? ['A', 'W'] : ['']) if (!out.has(name + end)) out.set(name + end, library);
    }
  }
  return out;
}

const le = (v: number, n = 4): number[] => Array.from({ length: n }, (_, i) => Math.floor((v >>> 0) / 2 ** (8 * i)) & 255);

export class Program {
  readonly cases: Case[] = [];
  private readonly bytes: number[] = [];
  private near: Near[] = [];                           // of the case that has begun
  private readonly texts = new Map<string, number>();
  private readonly calls: number[] = [];
  private readonly functions = new Map<string, number>(); // the place, in memory, of each function's address
  private readonly told: number;
  private room = ROOM;
  private tells: number;
  private begun = 0;                                   // where the next case's begins
  private readonly zero: number;
  private readonly log: number;                        // where the next message goes, where they end, and what of its two numbers is kept
  private readonly file: There;
  private readonly libraries: Map<string, string>;
  // The address of a window procedure that notes each message and leaves it to DefWindowProcA.
  readonly notes: number;

  constructor(libraries: Map<string, string>) {
    this.libraries = libraries;
    this.zero = this.space(4);
    this.log = this.space(16);
    this.told = this.space(0x200000);
    this.tells = this.told;
    this.bytes.push(...new Array<number>(256).fill(0));  // the instructions
    this.notes = PLACE + 128;
    this.file = this.call('CreateFileA', OUT, 0x40000000, 0, 0, 2, 0x80, 0);
  }

  // Memory of n bytes that is zero until the program writes there.
  space(n: number): number {
    const at = this.room;
    this.room += (n + 15) & ~15;
    if (this.room > ROOM + ROOM_BYTES) throw new Error('a program that needs more memory than it has');
    return at;
  }
  // The address of some bytes of the file.
  data(bytes: Uint8Array): number {
    while (this.bytes.length % 4) this.bytes.push(0);
    const at = PLACE + this.bytes.length;
    for (const b of bytes) this.bytes.push(b);
    return at;
  }
  text(text: string): number {
    const at = this.texts.get(text) ?? this.data(Uint8Array.from([...text, '\0'], (c) => c.charCodeAt(0)));
    this.texts.set(text, at);
    return at;
  }
  // The address of a function or a variable of a library, as an argument.
  address(name: string): There { return { at: this.function(name) }; }
  // The address of a routine with these instructions, in memory, as a call takes it.
  routine(...code: number[]): number { return this.data(words(this.data(Uint8Array.from(code)))); }
  private function(name: string): number {
    if (!this.libraries.has(name)) throw new Error(`no library has ${name}`);
    const at = this.functions.get(name) ?? this.data(words(0, 0)); // a table of one address: where its name is until Windows writes the address
    this.functions.set(name, at);
    return at;
  }
  // A call of the function whose address is in memory at `target`, or that has the name, whose result goes to `to`: as it is, or,
  // with `unlike`, as 0 when it equals what is in memory there and as 1 when not.
  private add(target: string | number, to: number, unlike: number, args: Argument[]): void {
    this.calls.push(typeof target === 'number' ? target : this.function(target), args.length);
    for (const a of [...args].reverse()) {
      if (typeof a === 'number') this.calls.push(0, a);
      else if (typeof a === 'string') this.calls.push(0, this.text(a));
      else if (a instanceof Uint8Array) this.calls.push(0, this.data(a));
      else this.calls.push(1, a.at);
    }
    this.calls.push(to, unlike);
  }

  // Calls a function; what it gives can be an argument of later calls.
  call(target: string | number, ...args: Argument[]): There {
    const at = this.space(4);
    this.add(target, at, 0, args);
    return { at };
  }
  // n bytes of what the program tells, for a function to write to.
  tell(n: number, as?: Near['as']): number {
    const at = this.tells;
    if (as) this.near.push({ at: at - this.told - this.begun, n, as });
    this.tells += (n + 3) & ~3;
    if (this.tells > this.told + 0x200000) throw new Error('a program that tells more than it can');
    return at;
  }
  // Calls a function and tells what it gives; whether it gives something other than 0; whether it gives something else than before.
  value(target: string | number, ...args: Argument[]): There {
    const at = this.tell(4);
    this.add(target, at, 0, args);
    return { at };
  }
  truth(target: string | number, ...args: Argument[]): void { this.add(target, this.tell(4), this.zero, args); }
  differs(from: There, target: string | number, ...args: Argument[]): void { this.add(target, this.tell(4), from.at, args); }
  // Tells n bytes of memory as they are at this moment; a text of at most n characters.
  copy(from: Argument, n: number, as?: Near['as']): void { this.call('RtlMoveMemory', this.tell(n, as), from, n); }
  string(from: Argument, n = 64): void { this.call('lstrcpynA', this.tell(n), from, n); }
  put(to: Argument, bytes: Uint8Array): void { this.call('RtlMoveMemory', to, bytes, bytes.length); }
  // Tells the messages that `notes` gets from here on, up to n: of each its number and what the mask leaves of its two arguments.
  messages(n: number, mask = 0): void {
    const at = this.tell(n * 12);
    this.put(this.log, words(at, at + n * 12, mask));
  }
  // The address of a function for SetWindowsHookEx that notes in the same way what it is asked about, 0x10000 more than its code,
  // and gives 0.
  hook(): There {
    const code = this.data(Uint8Array.from([
      0xA1, ...le(this.log), 0x3B, 0x05, ...le(this.log + 4), 0x73, 0x2D, // mov eax, [log]; cmp eax, [log + 4]; jae leave
      0x8B, 0x4C, 0x24, 0x04, 0x81, 0xC1, ...le(0x10000), 0x89, 0x08, // mov ecx, [esp + 4]; add ecx, 0x10000; mov [eax], ecx
      0x8B, 0x4C, 0x24, 0x08, 0x23, 0x0D, ...le(this.log + 8), 0x89, 0x48, 0x04, // the first argument, masked, to [eax + 4]
      0x8B, 0x4C, 0x24, 0x0C, 0x23, 0x0D, ...le(this.log + 8), 0x89, 0x48, 0x08, // the second to [eax + 8]
      0x83, 0x05, ...le(this.log), 0x0C,               // add dword [log], 12
      0x31, 0xC0, 0xC2, 0x0C, 0x00,                    // leave: xor eax, eax; ret 12
    ]));
    return { at: this.data(words(code)) };
  }
  // The addresses of the methods of a COM object, in memory from the address that this gives.
  methods(object: There, n: number): number {
    const table = this.call('InterlockedExchangeAdd', object, 0);
    const at = this.space(n * 4);
    this.call('RtlMoveMemory', at, table, n * 4);
    return at;
  }
  // How many methods an object has of a kind that api.ugm names, such as D3Device, and the place of one, such as D3Device_Clear, among
  // them: api.ugm has them in order, after the three that every object has.
  methodsOf(kind: string): number { return 3 + [...this.libraries.keys()].filter((name) => name.startsWith(`${kind}_`)).length; }
  placeOf(method: string): number {
    const kind = method.slice(0, method.indexOf('_') + 1);
    const at = [...this.libraries.keys()].filter((name) => name.startsWith(kind)).indexOf(method);
    if (at < 0) throw new Error(`no object has ${method}`);
    return 3 + at;
  }
  // Ends a case: what was told since the case before it belongs to it.
  end(name: string, tidy?: Case['tidy']): void {
    const from = this.begun;
    const written = this.cases.at(-1)?.to ?? 0;
    const to = this.tells - this.told;
    if (this.cases.some((c) => c.name === name)) throw new Error(`two cases are named ${name}`);
    this.cases.push({ name, from, to, tidy, near: this.near });
    this.near = [];
    this.begun = to;
    if (to > written) this.call('WriteFile', this.file, this.told + written, to - written, this.space(4), 0);
  }

  // Leaves out what was told since the last case: it is not what a case compares.
  drop(): void { this.begun = this.tells - this.told; this.near = []; }

  build(): Uint8Array {
    this.call('CloseHandle', this.file);
    this.call('ExitProcess', 0);
    const procedure = this.function('DefWindowProcA');
    const calls = this.data(words(...this.calls, 0));
    // esi: the next word of the list; ebp: the stack between calls.
    const run = [
      0xBE, ...le(calls), 0x89, 0xE5,                  // mov esi, calls; mov ebp, esp
      0xAD, 0x85, 0xC0, 0x75, 0x01, 0xC3,              // next: lodsd; test eax, eax; jnz +1; ret
      0x89, 0xC7, 0xAD, 0x89, 0xC1, 0xE3, 0x0E,        // mov edi, eax; lodsd; mov ecx, eax; jecxz made
      0xAD, 0x89, 0xC2, 0xAD, 0x85, 0xD2, 0x74, 0x02,  // argument: lodsd; mov edx, eax; lodsd; test edx, edx; jz +2
      0x8B, 0x00, 0x50, 0xE2, 0xF3,                    // mov eax, [eax]; push eax; loop argument
      0x90, 0xAD, 0x89, 0xC3, 0xFF, 0x17,              // made: nop; lodsd; mov ebx, eax; call [edi]
      0x89, 0xEC, 0x89, 0x03, 0xAD, 0x85, 0xC0, 0x74, 0xD7, // mov esp, ebp; mov [ebx], eax; lodsd; test eax, eax; jz next
      0x8B, 0x13, 0x2B, 0x10, 0xF7, 0xDA, 0x19, 0xD2,  // mov edx, [ebx]; sub edx, [eax]; neg edx; sbb edx, edx
      0xF7, 0xDA, 0x89, 0x13, 0xEB, 0xC9,              // neg edx; mov [ebx], edx; jmp next
    ];
    const notes = [
      0xA1, ...le(this.log), 0x3B, 0x05, ...le(this.log + 4), 0x73, 0x27, // mov eax, [log]; cmp eax, [log + 4]; jae leave
      0x8B, 0x4C, 0x24, 0x08, 0x89, 0x08,              // mov ecx, [esp + 8]; mov [eax], ecx
      0x8B, 0x4C, 0x24, 0x0C, 0x23, 0x0D, ...le(this.log + 8), 0x89, 0x48, 0x04, // the first argument, masked, to [eax + 4]
      0x8B, 0x4C, 0x24, 0x10, 0x23, 0x0D, ...le(this.log + 8), 0x89, 0x48, 0x08, // the second to [eax + 8]
      0x83, 0x05, ...le(this.log), 0x0C,               // add dword [log], 12
      0xFF, 0x25, ...le(procedure),                    // leave: jmp [DefWindowProcA]
    ];
    run.forEach((b, i) => { this.bytes[i] = b; });
    notes.forEach((b, i) => { this.bytes[128 + i] = b; });

    // The functions, by library: their addresses go where the calls look for them, which is a table of their own for each.
    const tables: number[] = [];
    for (const [name, at] of this.functions) {
      const hint = this.data(joined(halves(0), Uint8Array.from([...name, '\0'], (c) => c.charCodeAt(0)))) - BASE;
      const names = this.data(words(hint, 0)) - BASE;
      words(hint).forEach((b, i) => { this.bytes[at - PLACE + i] = b; });
      tables.push(names, 0, 0, this.text(`${this.libraries.get(name)}.dll`) - BASE, at - BASE);
    }
    const imports = this.data(words(...tables, 0, 0, 0, 0, 0)) - BASE;
    while (this.bytes.length % 512) this.bytes.push(0);

    const n = this.bytes.length;
    if (n > ROOM - PLACE) throw new Error('a program that is longer than it can be');
    const size = ROOM + ROOM_BYTES - PLACE;
    const directories = new Array<number>(32).fill(0);
    directories[2] = imports;
    directories[3] = tables.length * 4 + 20;
    const head = [
      0x4D, 0x5A, ...new Array<number>(58).fill(0), ...le(64), 0x50, 0x45, 0, 0,
      ...le(0x14C, 2), ...le(1, 2), ...le(0), ...le(0), ...le(0), ...le(224, 2), ...le(0x10F, 2), // an i386 program that is loaded at BASE
      ...le(0x10B, 2), 0, 0, ...le(n), ...le(n), ...le(size - n), ...le(PLACE - BASE), ...le(PLACE - BASE), ...le(PLACE - BASE),
      ...le(BASE), ...le(PAGE), ...le(512), ...le(4, 2), ...le(0, 2), ...le(0, 2), ...le(0, 2), ...le(4, 2), ...le(0, 2), ...le(0),
      ...le(PLACE - BASE + size), ...le(512), ...le(0), ...le(2, 2), ...le(0, 2), // a program with windows
      ...le(0x100000), ...le(PAGE), ...le(0x100000), ...le(PAGE), ...le(0), ...le(16), ...directories.flatMap((d) => le(d)),
      ...[...'.ugm\0\0\0\0'].map((c) => c.charCodeAt(0)), ...le(size), ...le(PLACE - BASE), ...le(n), ...le(512), ...le(0), ...le(0), ...le(0), ...le(0xE0000060),
    ];
    return Uint8Array.from([...head, ...new Array<number>(512 - head.length).fill(0), ...this.bytes]);
  }
}

// A program with a name.
export type Sheet = { name: string; make: (p: Program) => void };

// ----- chance ---------------------------------------------------------------------------------------------------------------------

export type Chance = { below(n: number): number; from(a: number, b: number): number; one<T>(of: readonly T[]): T };
export function chance(seed: number): Chance {         // a 32-bit xorshift, so that the programs are the same on every host
  let x = (seed * 0x9E3779B1 ^ 0x5EED1234) >>> 0 || 1;
  const next = (): number => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>>= 0);
  };
  for (let i = 0; i < 8; i++) next();
  const below = (n: number): number => Math.floor(next() / 2 ** 32 * n);
  return { below, from: (a, b) => a + below(b - a + 1), one: (of) => of[below(of.length)] };
}
export const noise = (seed: number, n: number): Uint8Array => {
  const c = chance(seed);
  return Uint8Array.from({ length: n }, () => c.below(256));
};
