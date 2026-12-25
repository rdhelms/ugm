// A program for the Amiga 1200 that runs a list of pseudo-random 68020 instructions, each from registers, flags and
// memory of its own, and logs all that each leaves behind; and one that runs every opcode. The check m68020-puae
// (checks/amiga1200-puae.ts) runs them. Encodings: the Motorola M68000 Family Programmer's Reference Manual (M68000PM/AD).
//
// The program is a start-up ROM. Its handler of every exception writes one record of RECORD bytes to the chip RAM: D0 to
// D7, A0 to A7, USP, MSP, ISP, the first 16 bytes of the exception's frame, SR, and a sum over the area that the
// instruction's operands and the stacks lie in. An instruction that raises no exception itself is followed by TRAP #15,
// or, where it jumps, comes to TRAP #14.
//
// What the manual calls reserved, and what would write outside the area, is left out.

import { Asm68k, abs, an, d, disp, imm, ind, post, type Ea } from './asm68k.ts';

const ROM = 0xf80000;
const ROM_BYTES = 0x80000;
export const LOG = 0x20000; // the first record
export const RECORD = 100;
const AREA = 0x10000;
const AREA_BYTES = 256;
const POINTERS = 12; // long words at the start of the area that point into it
const TRAPS = 224; // from here on, the area holds TRAP #14
const TEMPORARY = 0x8000;
const NEXT = 0x8080; // the next record of the list, and of the log
const STACK = 0x9f00;
export const DONE = 0x8088; // 1 once the list has ended
const LISTED = 0xf82000;

const LONG = 0xffffffff;
const EDGES = [0, 1, 2, 0x7f, 0x80, 0xff, 0x100, 0x7fff, 0x8000, 0xffff, 0x10000, 0x7fffffff, 0x80000000, 0x80000001, 0xffffff80, 0xffff8000, 0xfffffffe, LONG];

type Operand = { mode: number; reg: number; ext: number[]; at: number };
type Modes = { dn?: boolean; an?: boolean; steps?: 'both' | 'up' | 'down'; pc?: boolean; imm?: boolean };
const ALL: Modes = { dn: true, an: true, steps: 'both', pc: true, imm: true };
const DATA: Modes = { ...ALL, an: false };
const ALTERABLE: Modes = { dn: true, steps: 'both' };
const MEMORY: Modes = { steps: 'both' };
const CONTROL: Modes = { pc: true };

export class Instructions {
  private s: number;
  private readonly dpool: number[] = [];
  private readonly apool: number[] = [];
  private readonly spool: number[] = [];
  private readonly area = new Uint8Array(AREA_BYTES);
  private readonly pointers: number[] = [];
  // The registers that the instruction in the making starts from.
  private d: number[] = [];
  private a: number[] = [];
  private supervisor = true;
  private stack = 0; // the bits S and M of SR
  private at = 0; // the address of the next word
  private code: number[] = [];
  readonly listing: { at: number; code: number[]; sr: number; d: number[]; a: number[] }[] = [];

  constructor(seed: number) {
    this.s = (seed * 2654435761 + 12345) >>> 0;
    for (let k = 0; k < 512; k++) this.dpool.push(this.value());
    for (let k = 0; k < 256; k++) this.apool.push(AREA + 48 + this.random(160));
    for (let k = 0; k < 128; k++) this.spool.push(AREA + 100 + this.random(100) & (this.random(4) ? ~1 : ~0));
    for (let k = 0; k < AREA_BYTES; k++) this.area[k] = k >= TRAPS ? 0x4e : this.random(5) ? this.random(256) : this.random(2) * 255;
    for (let k = 0; k < POINTERS; k++) {
      const to = AREA + (k < 9 ? 64 + this.random(140) : TRAPS + 2 * this.random(12));
      this.pointers.push(to);
      for (let b = 0; b < 4; b++) this.area[4 * k + b] = (to >>> (24 - 8 * b)) & 255;
    }
  }

  private random(n: number): number {
    let s = this.s;
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    this.s = s;
    return s % n;
  }
  private word(): number { return this.random(65536); }
  private long(): number { return ((this.word() << 16) | this.word()) >>> 0; }
  private value(): number {
    switch (this.random(6)) {
      case 0: return EDGES[this.random(EDGES.length)];
      case 1: return (this.random(64) - 32) >>> 0;
      case 2: return ((this.random(2) * 0xffff << 16) | this.word()) >>> 0;
      case 3: return this.random(40);
      default: return this.long();
    }
  }
  private pick<T>(from: T[]): T { return from[this.random(from.length)]; }

  // What is added to where a jump goes: now and then 1, which is an address error.
  private odd(): number { return this.random(8) ? 0 : 1; }

  // An index register's part of an extension word, and its value scaled.
  private index(): { bits: number; value: number } {
    const r = this.random(16);
    const long = this.random(2);
    const scale = this.random(4);
    const v = r < 8 ? this.d[r] : this.a[r - 8];
    return { bits: (r << 12) | (long << 11) | (scale << 9), value: ((long ? v : (v << 16) >> 16) << scale) >>> 0 };
  }

  // An operand of `bytes` bytes within the area, or at a TRAP for a jump. `before` is how many words of the instruction come
  // before its extension words.
  private operand(modes: Modes, bytes: number, before: number, jump = false): Operand {
    const kinds: (() => Operand | null)[] = [];
    const inside = (at: number): boolean => jump ? at >= AREA + TRAPS && at < AREA + TRAPS + 24 : at >= AREA && at + bytes <= AREA + AREA_BYTES;
    const target = (): number => jump ? AREA + TRAPS + 2 * this.random(12) + this.odd() : AREA + this.random(AREA_BYTES - bytes + 1);
    const checked = (o: Operand): Operand | null => inside(o.at) ? o : null;
    const signed = (v: number): number => v | 0;
    const long = (v: number): number[] => [(v >>> 16) & 0xffff, v & 0xffff];
    const indexed = (mode: number, reg: number, base: number): Operand | null => {
      const x = this.index();
      if (this.random(3) === 0) {
        const at = target();
        const by = signed(at - base - x.value);
        return by >= -128 && by < 128 ? { mode, reg, ext: [x.bits | (by & 255)], at } : null;
      }
      const noBase = this.random(4) === 0;
      const noIndex = this.random(4) === 0;
      const from = ((noBase ? 0 : base) >>> 0);
      const by = noIndex ? 0 : x.value;
      // A displacement as its size, 1 none, 2 a word, 3 a long word, and its words; now and then longer than it need be.
      const sized = (v: number): [number, number[]] => {
        const n = signed(v);
        const least = n === 0 ? 1 : n >= -32768 && n < 32768 ? 2 : 3;
        const size = this.random(4) ? least : 3;
        return [size, size === 1 ? [] : size === 2 ? [n & 0xffff] : long(n)];
      };
      const at = target();
      const high = this.random(8) ? 0 : this.random(256) * 0x1000000;
      const bits = x.bits | 0x100 | (noBase ? 0x80 : 0) | (noIndex ? 0x40 : 0);
      const kind = noIndex ? this.random(2) : this.random(3);
      if (kind === 0) {
        const [size, words] = sized(at - from - by + high);
        return { mode, reg, ext: [bits | (size << 4), ...words], at };
      }
      const p = this.random(POINTERS);
      const [size, words] = sized(AREA + 4 * p - from - (kind === 1 ? by : 0));
      const [outer, more] = sized(at - this.pointers[p] - (kind === 2 ? by : 0) + high);
      return { mode, reg, ext: [bits | (size << 4) | (kind === 2 ? 4 : 0) | outer, ...words, ...more], at };
    };
    const r = this.random(8);
    const step = bytes === 1 && r === 7 ? 2 : bytes;
    if (modes.dn) kinds.push(() => ({ mode: 0, reg: r, ext: [], at: 0 }), () => ({ mode: 0, reg: r, ext: [], at: 0 }));
    if (modes.an && bytes > 1) kinds.push(() => ({ mode: 1, reg: r, ext: [], at: 0 }));
    kinds.push(() => checked({ mode: 2, reg: r, ext: [], at: this.a[r] }));
    if (modes.steps === 'both' || modes.steps === 'up') kinds.push(() => {
      const o = checked({ mode: 3, reg: r, ext: [], at: this.a[r] });
      if (o) this.a[r] += step;
      return o;
    });
    if (modes.steps === 'both' || modes.steps === 'down') kinds.push(() => {
      const o = checked({ mode: 4, reg: r, ext: [], at: this.a[r] - step });
      if (o) this.a[r] -= step;
      return o;
    });
    kinds.push(() => {
      const at = target();
      const by = signed(at - this.a[r]);
      return by >= -32768 && by < 32768 ? { mode: 5, reg: r, ext: [by & 0xffff], at } : null;
    });
    for (let k = 0; k < 4; k++) kinds.push(() => indexed(6, r, this.a[r]));
    kinds.push(() => {
      const at = target();
      return { mode: 7, reg: 1, ext: long(at + (this.random(4) ? 0 : this.random(256) * 0x1000000)), at };
    });
    if (modes.pc) {
      const pc = this.at + 2 * (this.code.length + before);
      kinds.push(() => indexed(7, 3, pc), () => indexed(7, 3, pc));
      // What the ROM holds there is read.
      if (!jump) kinds.push(() => ({ mode: 7, reg: 2, ext: [this.random(0x800)], at: pc }), () => {
        const n = this.d.findIndex((v) => v < 0x1000);
        return n < 0 ? null : { mode: 7, reg: 3, ext: [(n << 12) | 0x800 | this.random(128)], at: pc };
      });
    }
    if (modes.imm) kinds.push(() => ({ mode: 7, reg: 4, ext: bytes === 4 ? long(this.value()) : bytes === 1 ? [this.word()] : [this.value() & 0xffff], at: 0 }));
    for (;;) {
      const o = this.pick(kinds)();
      if (o) return o;
    }
  }
  // An instruction of the opcode `op` with the operand's mode and register in bits 5..0, with `words` after the opcode.
  private withEa(op: number, modes: Modes, bytes: number, words: number[] = [], jump = false): Operand {
    const o = this.operand(modes, bytes, 1 + words.length, jump);
    this.code.push(op | (o.mode << 3) | o.reg, ...words, ...o.ext);
    return o;
  }
  // The number of an address register that may be given any value.
  private anyA(): number { return this.supervisor ? this.random(7) : this.random(8); }

  private make(): void {
    const r = this.random(8);
    const q = this.random(8);
    const sz = this.random(3);
    const bytes = 1 << sz;
    const cc = this.random(16);
    const immediate = (size: number): number[] => { const v = this.value(); return size === 2 ? [v >>> 16, v & 0xffff] : size === 1 ? [v & 0xffff] : [this.word()]; };
    const out = this.code;
    const forms: [number, () => void][] = [
      [14, () => { // MOVE and MOVEA
        const source = this.operand(ALL, bytes, 1);
        if (sz !== 0 && this.random(6) === 0) {
          out.push(((sz === 1 ? 3 : 2) << 12) | (this.anyA() << 9) | 0x40 | (source.mode << 3) | source.reg, ...source.ext);
          return;
        }
        const to = this.operand(ALTERABLE, bytes, 1 + source.ext.length);
        out.push(([1, 3, 2][sz] << 12) | (to.reg << 9) | (to.mode << 6) | (source.mode << 3) | source.reg, ...source.ext, ...to.ext);
      }],
      [6, () => { // ADD SUB AND OR CMP <ea>,Dn
        const op = this.pick([0xd000, 0x9000, 0xc000, 0x8000, 0xb000]);
        this.withEa(op | (r << 9) | (sz << 6), op === 0xc000 || op === 0x8000 ? DATA : ALL, bytes);
      }],
      [4, () => void this.withEa(this.pick([0xd100, 0x9100, 0xc100, 0x8100]) | (r << 9) | (sz << 6), MEMORY, bytes)],
      [2, () => void this.withEa(0xb100 | (r << 9) | (sz << 6), ALTERABLE, bytes)],
      [3, () => { const l = this.random(2); this.withEa(this.pick([0xd0c0, 0x90c0, 0xb0c0]) | (this.anyA() << 9) | (l << 8), ALL, l ? 4 : 2); }],
      [5, () => { const op = this.pick([0x0000, 0x0200, 0x0400, 0x0600, 0x0a00]); this.withEa(op | (sz << 6), ALTERABLE, bytes, immediate(sz)); }],
      [2, () => void this.withEa(0x0c00 | (sz << 6), { dn: true, steps: 'both', pc: true }, bytes, immediate(sz))],
      [2, () => void out.push(this.pick([0x003c, 0x023c, 0x0a3c]), this.word())],
      [2, () => void out.push(this.pick([0x007c, 0x027c, 0x0a7c]), this.word())],
      [4, () => void this.withEa(0x5000 | (r << 9) | (this.random(2) << 8) | (sz << 6), { dn: true, an: true, steps: 'both' }, bytes)],
      [5, () => void this.withEa(this.pick([0x4000, 0x4200, 0x4400, 0x4600]) | (sz << 6), ALTERABLE, bytes)],
      [2, () => void this.withEa(0x4a00 | (sz << 6), ALL, bytes)],
      [2, () => void this.withEa(0x50c0 | (cc << 8), ALTERABLE, 1)],
      [2, () => { // DBcc over TRAP #15
        out.push(0x50c8 | (cc << 8) | r, 4 + this.odd(), 0x4e4f);
      }],
      [2, () => { const n = this.random(3); out.push(0x50f8 | (cc << 8) | [4, 2, 3][n], ...(n === 0 ? [] : n === 1 ? [this.word()] : [this.word(), this.word()])); }],
      [2, () => void this.withEa(0x4800, ALTERABLE, 1)],
      [1, () => void this.withEa(0x4ac0, ALTERABLE, 1)],
      [3, () => void this.withEa(this.pick([0xc0c0, 0xc1c0]) | (r << 9), DATA, 2)],
      [4, () => void this.withEa(this.pick([0x80c0, 0x81c0]) | (r << 9), DATA, 2)],
      [4, () => void this.withEa(0x4c00, DATA, 4, [(r << 12) | (this.random(4) << 10) | q])],
      [5, () => void this.withEa(0x4c40, DATA, 4, [(r << 12) | (this.random(4) << 10) | q])],
      [2, () => { const l = this.random(2); this.withEa((l ? 0x4100 : 0x4180) | (r << 9), DATA, l ? 4 : 2); }],
      [3, () => void this.withEa(0x00c0 | (sz << 9), CONTROL, 2 * bytes, [(this.random(16) << 12) | (this.random(2) << 11)])],
      [3, () => { const op = this.random(4); const n = this.random(2); this.bit(0x0100 | (r << 9) | (op << 6), op, n === 0 ? null : this.random(256)); }],
      [6, () => void out.push(0xe000 | (r << 9) | (this.random(2) << 8) | (sz << 6) | (this.random(2) << 5) | (this.random(4) << 3) | q)],
      [2, () => void this.withEa(0xe0c0 | (this.random(8) << 8), MEMORY, 2)],
      [8, () => this.bitField()],
      [3, () => void this.withEa(0x41c0 | (r << 9), CONTROL, 1)],
      [1, () => void this.withEa(0x4840, CONTROL, 1)],
      [1, () => void this.withEa(0x4ec0, CONTROL, 2, [], true)],
      [1, () => void this.withEa(0x4e80, CONTROL, 2, [], true)],
      [3, () => { // Bcc, BRA and BSR over TRAP #15 to TRAP #14
        const n = this.random(3);
        const op = 0x6000 | (cc << 8);
        const odd = this.odd();
        if (n === 0) out.push(op | (2 + odd), 0x4e4f); else if (n === 1) out.push(op, 4 + odd, 0x4e4f); else out.push(op | 0xff, 0, 6 + odd, 0x4e4f);
        out.push(0x4e4e);
      }],
      [1, () => void this.withEa(this.pick([0x40c0, 0x42c0]), ALTERABLE, 2)],
      [2, () => void this.withEa(this.pick([0x44c0, 0x46c0]), DATA, 2)],
      [2, () => { const n = this.random(3); this.withEa(0x0ac0 | (n << 9), MEMORY, 1 << n, [(r << 6) | q]); }],
      [1, () => { // CAS2 at two registers' addresses
        const n = 1 + this.random(2);
        const c = this.random(8);
        out.push(0x0cfc | (n === 2 ? 0x200 : 0), 0x8000 | (this.random(7) << 12) | (r << 6) | c, 0x8000 | (this.random(7) << 12) | (q << 6) | ((c + 1) & 7));
      }],
      [2, () => { // MOVEM to memory
        const l = this.random(2);
        const mask = this.random(2) ? this.word() : 1 << this.random(16);
        this.withEa((l ? 0x48c0 : 0x4880), { steps: 'down' }, 2, [mask]);
      }],
      [2, () => { // MOVEM from memory
        const l = this.random(2);
        const mask = (this.random(2) ? this.word() : 1 << this.random(16)) & (this.supervisor ? 0x7fff : 0xffff);
        this.withEa((l ? 0x4cc0 : 0x4c80), { steps: 'up', pc: true }, l ? 64 : 32, [mask]);
      }],
      [1, () => void out.push(0x0108 | (r << 9) | (this.random(4) << 6) | this.random(7), this.random(48) - 24 & 0xffff)],
      [2, () => void out.push(0xb108 | (this.random(7) << 9) | (sz << 6) | this.random(7))],
      [4, () => void out.push(this.pick([0xd100, 0x9100]) | (this.random(7) << 9) | (sz << 6) | (this.random(2) << 3) | this.random(7))],
      [4, () => void out.push(this.pick([0xc100, 0x8100]) | (this.random(7) << 9) | (this.random(2) << 3) | this.random(7))],
      [2, () => void out.push(this.pick([0x8140, 0x8180]) | (this.random(7) << 9) | (this.random(2) << 3) | this.random(7), this.word())],
      [1, () => void out.push(0x7000 | (r << 9) | this.random(256))],
      [1, () => void out.push(0x4840 | r)],
      [2, () => void out.push(this.pick([0x4880, 0x48c0, 0x49c0]) | r)],
      [2, () => { const k = this.random(3); out.push([0xc140, 0xc148, 0xc188][k] | ((k === 1 ? this.random(7) : r) << 9) | (k === 0 ? q : this.random(7))); }],
      [1, () => void out.push(0x4e60 | (this.random(2) << 3) | this.random(7))],
      [1, () => void out.push(0x4e71)],
      [1, () => void (this.random(2) ? out.push(0x4e50 | this.random(7), this.random(40) - 20 & 0xffff) : out.push(0x4808 | this.random(7), ...((v: number) => [(v >> 16) & 0xffff, v & 0xffff])(this.random(40) - 20)))],
      [1, () => void out.push(0x4e58 | this.random(7))],
      [1, () => void out.push(0x4e40 | this.random(16))],
      [1, () => void out.push(0x4e76)],
      [1, () => void out.push(this.pick([0x4afc, 0xa000 | this.random(4096), 0xf000 | this.random(4096)]))],
      [2, () => this.control()],
      [2, () => { const n = this.random(3); const x = this.random(this.supervisor ? 15 : 16); this.withEa(0x0e00 | (n << 6), MEMORY, 1 << n, [(x << 12) | (this.random(2) << 11)]); }],
      [2, () => this.back()],
    ];
    let n = this.random(forms.reduce((sum, [weight]) => sum + weight, 0));
    for (const [weight, form] of forms) {
      n -= weight;
      if (n < 0) return form();
    }
  }

  // BTST BCHG BCLR BSET by a register, or by a number.
  private bit(op: number, kind: number, n: number | null): void {
    const modes = kind === 0 ? (n === null ? DATA : { dn: true, steps: 'both', pc: true } as Modes) : ALTERABLE;
    if (n === null) this.withEa(op, modes, 1); else this.withEa(0x0800 | (kind << 6), modes, 1, [n]);
  }

  private bitField(): void {
    const kind = this.random(8);
    const changes = kind === 2 || kind === 4 || kind === 6 || kind === 7;
    const widthInRegister = this.random(2);
    const rw = this.random(8);
    let offset = this.random(32);
    let word = (this.random(8) << 12) | (widthInRegister << 5) | (widthInRegister ? rw : this.random(32));
    const small = this.d.findIndex((v) => (v | 0) >= -400 && (v | 0) < 400);
    if (this.random(3) === 0) {
      this.code.push(0xe8c0 | (kind << 8) | this.random(8), word | (this.random(2) ? 0x800 | (this.random(8) << 6) : offset << 6));
      return;
    }
    if (small >= 0 && this.random(2)) {
      offset = this.d[small] | 0;
      word |= 0x800 | (small << 6);
    } else {
      word |= offset << 6;
    }
    for (;;) {
      const s = this.s;
      const before = this.code.length;
      const o = this.withEa(0xe8c0 | (kind << 8), changes ? {} : CONTROL, 1, [word]);
      const first = o.at + (offset >> 3);
      if (o.at > 0x100000 || (first >= AREA && first + 5 <= AREA + AREA_BYTES)) return;
      this.code.length = before;
      this.s = s;
      this.random(2);
    }
  }

  // MOVEC, of the registers that change nothing in what follows; the vector base is only read.
  private control(): void {
    const x = this.random(this.supervisor ? 15 : 16) << 12;
    if (this.random(2)) this.code.push(0x4e7a, x | this.pick([0, 1, 2, 0x800, 0x801, 0x802, 0x803, 0x804]));
    else this.code.push(0x4e7b, x | this.pick([0, 1, 0x802]), 0x4e7a, x | this.pick([0, 1, 0x802]));
  }

  // RTS RTD RTR RTE from what was pushed before.
  private back(): void {
    const out = this.code;
    const to = AREA + TRAPS + 2 * this.random(12) + this.odd();
    const pushLong = (v: number): void => void out.push(0x2f3c, v >>> 16, v & 0xffff);
    const pushWord = (v: number): void => void out.push(0x3f3c, v);
    const n = this.random(4);
    let throwaway = false; // the first of two frames, which is to leave the same stack in use
    if (n === 3) {
      const format = this.pick([0, 0, 2, 2, 1, 3, 9]);
      for (let k = { 2: 4, 9: 12 }[format] ?? 0; k > 0; k -= 4) pushLong(this.long());
      throwaway = format === 1;
      if (throwaway) { pushWord(0x0080); pushLong(to); pushWord(this.status()); }
      pushWord((format << 12) | 0x80);
    }
    pushLong(to);
    if (n >= 2) pushWord(n === 2 ? this.word() : throwaway ? (this.status() & 0x0fff) | this.stack : this.status());
    out.push([0x4e75, 0x4e74, 0x4e77, 0x4e73][n], ...(n === 1 ? [this.random(32) & 0xfffe] : []));
  }

  private status(): number {
    let sr = 0x2700 | this.random(32);
    if (this.random(5) === 0) sr &= ~0x2000;
    if (this.random(4) === 0) sr |= 0x1000;
    if (this.random(8) === 0) sr |= 0x8000;
    if (this.random(8) === 0) sr |= 0x4000;
    if (this.random(4) === 0) sr = (sr & 0xf8ff) | (this.random(8) << 8);
    return sr;
  }

  // The start-up ROM that runs `count` instructions, with the cache on or off.
  rom(count: number, cacr: number): Uint8Array {
    const a = new Asm68k(ROM);
    const LOG_AT = NEXT + 4;
    const dpool = 0xf80800;
    const apool = dpool + 4 * this.dpool.length;
    const spool = apool + 4 * this.apool.length;
    const area = spool + 4 * this.spool.length;
    const movemTo = (mask: number, e: Ea): void => void a.dcw(0x48c0 | (e.mode << 3) | e.reg, mask, ...e.ext(a, 'l'));
    const movemFrom = (mask: number, e: Ea): void => void a.dcw(0x4cc0 | (e.mode << 3) | e.reg, mask, ...e.ext(a, 'l'));
    const toControl = (n: number, r: number): void => void a.dcw(0x4e7b, 0x8000 | (r << 12) | n);
    const fromControl = (n: number, r: number): void => void a.dcw(0x4e7a, 0x8000 | (r << 12) | n);
    a.dcl(STACK, 'start').org(ROM + 0x100).label('start');
    a.move('b', imm(3), abs(0xbfe201)).move('b', imm(0), abs(0xbfe001));
    a.move('w', imm(0x7fff), abs(0xdff09a)).move('w', imm(0x7fff), abs(0xdff096));
    a.lea(abs(8), 0).move('w', imm(61), d(0)).label('vectors').move('l', imm('handler'), post(0)).db('f', 0, 'vectors');
    a.move('l', imm(LISTED), abs(NEXT)).move('l', imm(LOG), abs(LOG_AT)).clr('l', abs(DONE));
    a.lea(abs(AREA + AREA_BYTES), 0).moveq(31, 0).label('beyond').clr('l', post(0)).db('f', 0, 'beyond');
    a.moveq(cacr, 0).dcw(0x4e7b, 0x0002);
    a.label('next').lea(abs(STACK), 7).move('l', abs(NEXT), an(5)).tst('w', ind(5)).b('eq', 'done');
    a.lea(abs(area), 0).lea(abs(AREA), 1);
    for (let k = 0; k < AREA_BYTES; k += 32) { movemFrom(0x00ff, post(0)); movemTo(0x00ff, ind(1)); a.lea(disp(32, 1), 1); }
    a.moveq(0, 0).move('w', post(5), d(0));
    a.moveq(0, 1).move('w', post(5), d(1)).moveq(0, 2).move('w', post(5), d(2)).move('w', post(5), d(3));
    // D0: the instruction's bytes; A5: the instruction
    a.move('l', an(5), an(4)).adda(d(0), 4).move('l', an(4), abs(NEXT));
    a.lea(abs(spool), 0).adda(d(2), 0).move('l', post(0), an(1)).dcw(0x4e61); // MOVE A1,USP
    a.move('l', post(0), an(1));
    toControl(0x803, 1);
    a.move('l', post(0), an(7)).subq('l', 8, an(7)).move('w', d(3), ind(7)).move('l', an(5), disp(2, 7)).clr('w', disp(6, 7));
    a.lea(abs(dpool), 0).adda(d(1), 0);
    movemFrom(0x00ff, ind(0));
    movemTo(0x00ff, abs(TEMPORARY));
    a.move('w', disp(-6, 5), d(1)).andi('l', 0x3fc, d(1)).lea(abs(apool), 0).adda(d(1), 0);
    movemFrom(0x7f00, ind(0));
    movemTo(0x7f00, abs(TEMPORARY + 32));
    movemFrom(0x7fff, abs(TEMPORARY));
    a.rte();

    a.label('handler');
    movemTo(0x7fff, abs(TEMPORARY));
    a.moveFromSr(abs(TEMPORARY + 64)).move('l', abs(LOG_AT), an(6));
    movemFrom(0x3fff, abs(TEMPORARY));
    movemTo(0x3fff, ind(6));
    a.move('l', abs(TEMPORARY + 56), disp(56, 6)).move('l', an(7), disp(60, 6));
    fromControl(0x800, 0); a.move('l', an(0), disp(64, 6));
    fromControl(0x803, 0); a.move('l', an(0), disp(68, 6));
    fromControl(0x804, 0); a.move('l', an(0), disp(72, 6));
    for (let k = 0; k < 16; k += 4) a.move('l', disp(k, 7), disp(76 + k, 6));
    a.clr('l', disp(92, 6)).move('w', abs(TEMPORARY + 64), disp(94, 6));
    a.lea(abs(AREA), 0).moveq(0, 0).move('w', imm(AREA_BYTES / 4 - 1), d(1)).label('sum').add('l', post(0), 0).lsl('l', 1, 0).b('cc', 'even').addq('l', 5, d(0)).label('even').db('f', 1, 'sum');
    a.move('l', d(0), disp(96, 6)).lea(disp(RECORD, 6), 6).move('l', an(6), abs(LOG_AT)).moveToSr(imm(0x2700)).b('ra', 'next');
    a.label('done').move('l', imm(1), abs(DONE)).label('end').b('ra', 'end');

    const rom = new Uint8Array(ROM_BYTES);
    rom.set(a.bytes());
    const put = (at: number, words: number[]): void => words.forEach((v, k) => rom.set([(v >> 8) & 255, v & 255], at - ROM + 2 * k));
    const longs = (at: number, values: number[]): void => put(at, values.flatMap((v) => [v >>> 16, v & 0xffff]));
    longs(dpool, this.dpool);
    longs(apool, this.apool);
    longs(spool, this.spool);
    rom.set(this.area, area - ROM);
    let at = LISTED;
    for (let k = 0; k < count; k++) {
      const from = 4 * this.random(this.dpool.length - 8);
      const stacks = 4 * this.random(this.spool.length - 3);
      const sr = this.status();
      this.supervisor = (sr & 0x2000) !== 0;
      this.stack = sr & 0x3000;
      this.d = this.dpool.slice(from / 4, from / 4 + 8);
      const as = (from & 0x3fc) / 4 % (this.apool.length);
      if (as + 7 > this.apool.length) { k--; continue; }
      this.a = this.apool.slice(as, as + 7);
      this.a.push(this.spool[stacks / 4 + (this.supervisor ? (sr & 0x1000 ? 1 : 2) : 0)]);
      const start = { d: [...this.d], a: [...this.a] };
      this.at = at + 8;
      this.code = [];
      this.make();
      this.code.push(0x4e4f, 0x4e4e);
      put(at, [2 * this.code.length, from, stacks, sr, ...this.code]);
      this.listing.push({ at: this.at, code: this.code, sr, ...start });
      at += 8 + 2 * this.code.length;
    }
    if (at + 2 > ROM + ROM_BYTES) throw new Error('the list does not fit the ROM');
    return rom;
  }
}

// ----- which opcodes there are -----

const FIELD = 0x10000; // the instructions and their operands lie in the middle of 1 KiB of TRAP #15
export const VECTORS = 0x40000; // for each opcode in supervisor mode, then for each in user mode, the vector's number
const NOT_RUN = [0x4e70, 0x4e72]; // RESET and STOP
// Nor are the branches to themselves, 6xFE, and what reads at the absolute long address 4E4F4E4F, where nothing answers.

// A start-up ROM that runs every opcode once in either mode, but for NOT_RUN, followed by words 4E4F, which are both its
// extension words and TRAP #15, and logs the vector that it comes to. D0 to D7 are 0; A0 to A6 point into the field.
export function opcodesRom(): Uint8Array {
  const a = new Asm68k(ROM);
  const COUNT = NEXT;
  a.dcl(STACK, 'start').org(ROM + 0x100).label('start');
  a.move('b', imm(3), abs(0xbfe201)).move('b', imm(0), abs(0xbfe001));
  a.move('w', imm(0x7fff), abs(0xdff09a)).move('w', imm(0x7fff), abs(0xdff096)).clr('l', abs(DONE));
  a.lea(abs(8), 0).move('w', imm(61), d(0)).label('vectors').move('l', imm('handler'), post(0)).db('f', 0, 'vectors');
  // What opcodes read and write elsewhere: around 4E4F, and that far beyond the field.
  a.lea(abs(0x4000), 0).move('w', imm(0xfff), d(0)).label('low').clr('l', post(0)).db('f', 0, 'low');
  a.lea(abs(FIELD), 0).move('w', imm(0x2fff), d(0)).label('far').clr('l', post(0)).db('f', 0, 'far');
  a.lea(abs(VECTORS), 0).move('w', imm(0x7fff), d(0)).label('none').clr('l', post(0)).db('f', 0, 'none');
  a.move('l', imm(0), abs(COUNT)).lea(abs(FIELD), 0).move('w', imm(255), d(0)).label('field').move('l', imm(0x4e4f4e4f), post(0)).db('f', 0, 'field');
  a.label('next').lea(abs(FIELD + 0x140), 0).move('w', imm(19), d(0)).move('l', imm(0x4e4f4e4f), d(1));
  a.label('clean').move('l', d(1), post(0)).move('l', d(1), post(0)).move('l', d(1), post(0)).move('l', d(1), post(0)).db('f', 0, 'clean');
  a.move('l', abs(COUNT), d(0));
  for (const op of NOT_RUN) a.cmpi('w', op, d(0)).b('eq', 'after');
  a.move('w', d(0), d(1)).andi('w', 0xf0ff, d(1)).cmpi('w', 0x60fe, d(1)).b('eq', 'after');
  a.move('w', d(0), d(1)).andi('w', 0x3f, d(1)).cmpi('w', 0x39, d(1)).b('eq', 'after');
  a.move('w', d(0), abs(FIELD + 0x200));
  a.lea(abs(FIELD + 0x1c0), 0).dcw(0x4e60).lea(abs(FIELD + 0x1c0), 7).lsr('l', 8, 0).lsr('l', 8, 0).lsl('l', 8, 0).lsl('l', 5, 0).eori('w', 0x2700, d(0));
  a.move('w', imm(0x4f), disp(-2, 7)).clr('w', disp(-2, 7)).move('l', imm(FIELD + 0x200), disp(-6, 7)).move('w', d(0), disp(-8, 7)).subq('l', 8, an(7));
  for (let n = 0; n < 8; n++) a.moveq(0, n);
  for (let n = 0; n < 7; n++) a.lea(abs(FIELD + 0x240), n);
  a.rte();
  a.label('handler').move('w', disp(6, 7), abs(TEMPORARY)).moveToSr(imm(0x2700)).lea(abs(STACK), 7);
  a.move('w', abs(TEMPORARY), d(0)).andi('w', 0xfff, d(0)).lsr('w', 2, 0).move('l', abs(COUNT), d(1)).lea(abs(VECTORS), 0).adda(d(1), 0).move('b', d(0), ind(0));
  a.moveq(0, 0).dcw(0x4e7b, 0x0801, 0x4e7b, 0x0002);
  a.label('after').addq('l', 1, abs(COUNT)).cmpi('l', 0x20000, abs(COUNT)).b('ne', 'next');
  a.move('l', imm(1), abs(DONE)).label('end').b('ra', 'end');
  const rom = new Uint8Array(ROM_BYTES);
  rom.set(a.bytes());
  return rom;
}
