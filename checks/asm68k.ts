// A small 68000 assembler for UGM's own programs (the Genesis's wiring program and test card): a program is built by
// calling one method per instruction, and `bytes()` gives its machine code, big-endian, from `origin`. Labels may be
// used before they are placed; branches take 16-bit displacements. Encodings: the Motorola M68000 Family
// Programmer's Reference Manual (M68000PM/AD).

export type Size = 'b' | 'w' | 'l';

// An operand (effective address): its mode, register, and the extension words that follow the opcode.
export type Ea = { mode: number; reg: number; ext: (a: Asm68k, size: Size) => number[] };

export const d = (n: number): Ea => ({ mode: 0, reg: n, ext: () => [] });
export const an = (n: number): Ea => ({ mode: 1, reg: n, ext: () => [] });
export const ind = (n: number): Ea => ({ mode: 2, reg: n, ext: () => [] });
export const post = (n: number): Ea => ({ mode: 3, reg: n, ext: () => [] });
export const pre = (n: number): Ea => ({ mode: 4, reg: n, ext: () => [] });
export const disp = (offset: number, n: number): Ea => ({ mode: 5, reg: n, ext: () => [offset & 0xffff] });
// An absolute long address, or a label's.
export const abs = (at: number | string): Ea => ({ mode: 7, reg: 1, ext: (a) => { const v = a.value(at); return [(v >>> 16) & 0xffff, v & 0xffff]; } });
// An immediate value, or a label's address.
export const imm = (v: number | string): Ea => ({
  mode: 7, reg: 4, ext: (a, size) => { const x = a.value(v); return size === 'l' ? [(x >>> 16) & 0xffff, x & 0xffff] : size === 'b' ? [x & 0xff] : [x & 0xffff]; },
});

const SIZE: Record<Size, number> = { b: 0, w: 1, l: 2 };
const MOVE_SIZE: Record<Size, number> = { b: 1, w: 3, l: 2 };
const CONDITIONS = { t: 0, f: 1, hi: 2, ls: 3, cc: 4, cs: 5, ne: 6, eq: 7, vc: 8, vs: 9, pl: 10, mi: 11, ge: 12, lt: 13, gt: 14, le: 15 };
export type Condition = keyof typeof CONDITIONS;

export class Asm68k {
  private words: (number | (() => number))[] = [];
  private labels = new Map<string, number>();
  private resolving = false;

  readonly origin: number;

  constructor(origin = 0) {
    this.origin = origin;
  }

  // The address of the next word.
  get here(): number { return this.origin + 2 * this.words.length; }

  label(name: string): this {
    if (this.labels.has(name)) throw new Error(`label ${name} is placed twice`);
    this.labels.set(name, this.here);
    return this;
  }

  // A number, or a label's address (0 until it is placed: the words that use it are made again by bytes()).
  value(v: number | string): number {
    if (typeof v === 'number') return v;
    const at = this.labels.get(v);
    if (at === undefined && this.resolving) throw new Error(`label ${v} is not placed`);
    return at ?? 0;
  }

  // Words whose values may depend on labels placed later.
  private emit(make: () => number[]): this {
    const n = make().length;
    const at = this.words.length;
    let cache: number[] | null = null;
    for (let k = 0; k < n; k++) this.words.push(() => { if (k === 0 || cache === null) cache = make(); if (cache.length !== n) throw new Error(`an instruction at ${(this.origin + 2 * at).toString(16)} changed its length`); return cache[k]; });
    return this;
  }

  private ea(e: Ea): number { return (e.mode << 3) | e.reg; }

  dcw(...ws: (number | string)[]): this { for (const w of ws) this.emit(() => [this.value(w) & 0xffff]); return this; }
  dcl(...ls: (number | string)[]): this { for (const l of ls) this.emit(() => { const v = this.value(l); return [(v >>> 16) & 0xffff, v & 0xffff]; }); return this; }
  // Bytes, padded with 0 to a whole number of words.
  dcb(bytes: ArrayLike<number>): this {
    for (let i = 0; i < bytes.length; i += 2) this.dcw(((bytes[i] & 0xff) << 8) | ((i + 1 < bytes.length ? bytes[i + 1] : 0) & 0xff));
    return this;
  }
  // Zero words up to an address.
  org(at: number): this {
    if (at < this.here || at % 2 !== 0) throw new Error(`org ${at.toString(16)} is behind ${this.here.toString(16)} or odd`);
    while (this.here < at) this.words.push(0);
    return this;
  }

  move(size: Size, src: Ea, dst: Ea): this {
    return this.emit(() => [(MOVE_SIZE[size] << 12) | (dst.reg << 9) | (dst.mode << 6) | this.ea(src), ...src.ext(this, size), ...dst.ext(this, size)]);
  }
  moveq(v: number, n: number): this { return this.emit(() => [0x7000 | (n << 9) | (v & 0xff)]); }
  lea(src: Ea, n: number): this { return this.emit(() => [0x41c0 | (n << 9) | this.ea(src), ...src.ext(this, 'l')]); }
  clr(size: Size, e: Ea): this { return this.emit(() => [0x4200 | (SIZE[size] << 6) | this.ea(e), ...e.ext(this, size)]); }
  tst(size: Size, e: Ea): this { return this.emit(() => [0x4a00 | (SIZE[size] << 6) | this.ea(e), ...e.ext(this, size)]); }
  addq(size: Size, v: number, e: Ea): this { return this.emit(() => [0x5000 | ((v & 7) << 9) | (SIZE[size] << 6) | this.ea(e), ...e.ext(this, size)]); }
  subq(size: Size, v: number, e: Ea): this { return this.emit(() => [0x5100 | ((v & 7) << 9) | (SIZE[size] << 6) | this.ea(e), ...e.ext(this, size)]); }
  // ADD, SUB, AND, OR, CMP <ea>,Dn.
  private toD(op: number, size: Size, src: Ea, n: number): this { return this.emit(() => [op | (n << 9) | (SIZE[size] << 6) | this.ea(src), ...src.ext(this, size)]); }
  add(size: Size, src: Ea, n: number): this { return this.toD(0xd000, size, src, n); }
  sub(size: Size, src: Ea, n: number): this { return this.toD(0x9000, size, src, n); }
  and(size: Size, src: Ea, n: number): this { return this.toD(0xc000, size, src, n); }
  or(size: Size, src: Ea, n: number): this { return this.toD(0x8000, size, src, n); }
  cmp(size: Size, src: Ea, n: number): this { return this.toD(0xb000, size, src, n); }
  // ADDA.L <ea>,An.
  adda(src: Ea, n: number): this { return this.emit(() => [0xd1c0 | (n << 9) | this.ea(src), ...src.ext(this, 'l')]); }
  // ORI, ANDI, SUBI, ADDI, EORI, CMPI #v,<ea>.
  private immOp(op: number, size: Size, v: number, e: Ea): this { return this.emit(() => [op | (SIZE[size] << 6) | this.ea(e), ...imm(v).ext(this, size), ...e.ext(this, size)]); }
  ori(size: Size, v: number, e: Ea): this { return this.immOp(0x0000, size, v, e); }
  andi(size: Size, v: number, e: Ea): this { return this.immOp(0x0200, size, v, e); }
  subi(size: Size, v: number, e: Ea): this { return this.immOp(0x0400, size, v, e); }
  addi(size: Size, v: number, e: Ea): this { return this.immOp(0x0600, size, v, e); }
  eori(size: Size, v: number, e: Ea): this { return this.immOp(0x0a00, size, v, e); }
  cmpi(size: Size, v: number, e: Ea): this { return this.immOp(0x0c00, size, v, e); }
  // BTST #bit,<ea>.
  btst(bit: number, e: Ea): this { return this.emit(() => [0x0800 | this.ea(e), bit & 0xff, ...e.ext(this, 'b')]); }
  // BSET and BCLR #bit,<ea>.
  bset(bit: number, e: Ea): this { return this.emit(() => [0x08c0 | this.ea(e), bit & 0xff, ...e.ext(this, 'b')]); }
  bclr(bit: number, e: Ea): this { return this.emit(() => [0x0880 | this.ea(e), bit & 0xff, ...e.ext(this, 'b')]); }
  not(size: Size, e: Ea): this { return this.emit(() => [0x4600 | (SIZE[size] << 6) | this.ea(e), ...e.ext(this, size)]); }
  // MOVEM.L of D0 to D7 and A0 to A6 to the stack, and from it.
  push(): this { return this.emit(() => [0x48e7, 0xfffe]); }
  pop(): this { return this.emit(() => [0x4cdf, 0x7fff]); }
  // LSL and LSR of Dn by 1..8.
  lsl(size: Size, count: number, n: number): this { return this.emit(() => [0xe108 | ((count & 7) << 9) | (SIZE[size] << 6) | n]); }
  lsr(size: Size, count: number, n: number): this { return this.emit(() => [0xe008 | ((count & 7) << 9) | (SIZE[size] << 6) | n]); }
  swap(n: number): this { return this.emit(() => [0x4840 | n]); }
  // MULU and DIVU <ea>,Dn.
  mulu(src: Ea, n: number): this { return this.emit(() => [0xc0c0 | (n << 9) | this.ea(src), ...src.ext(this, 'w')]); }
  divu(src: Ea, n: number): this { return this.emit(() => [0x80c0 | (n << 9) | this.ea(src), ...src.ext(this, 'w')]); }
  // MOVE SR,<ea> and MOVE <ea>,SR.
  moveFromSr(dst: Ea): this { return this.emit(() => [0x40c0 | this.ea(dst), ...dst.ext(this, 'w')]); }
  moveToSr(src: Ea): this { return this.emit(() => [0x46c0 | this.ea(src), ...src.ext(this, 'w')]); }
  stop(sr: number): this { return this.emit(() => [0x4e72, sr & 0xffff]); }
  nop(): this { return this.emit(() => [0x4e71]); }
  rts(): this { return this.emit(() => [0x4e75]); }
  rte(): this { return this.emit(() => [0x4e73]); }
  jmp(e: Ea): this { return this.emit(() => [0x4ec0 | this.ea(e), ...e.ext(this, 'l')]); }
  jsr(e: Ea): this { return this.emit(() => [0x4e80 | this.ea(e), ...e.ext(this, 'l')]); }
  // Bcc, BRA and BSR to a label, with a 16-bit displacement.
  b(cond: Condition | 'ra' | 'sr', target: string): this {
    const c = cond === 'ra' ? 0 : cond === 'sr' ? 1 : CONDITIONS[cond];
    const at = this.here;
    return this.emit(() => [0x6000 | (c << 8), (this.value(target) - (at + 2)) & 0xffff]);
  }
  // DBcc Dn to a label (DBRA is DBF).
  db(cond: Condition, n: number, target: string): this {
    const at = this.here;
    return this.emit(() => [0x50c8 | (CONDITIONS[cond] << 8) | n, (this.value(target) - (at + 2)) & 0xffff]);
  }

  // The machine code, big-endian.
  bytes(): Uint8Array {
    this.resolving = true;
    const out = new Uint8Array(this.words.length * 2);
    this.words.forEach((w, i) => {
      const v = typeof w === 'number' ? w : w();
      out[2 * i] = (v >> 8) & 0xff;
      out[2 * i + 1] = v & 0xff;
    });
    this.resolving = false;
    return out;
  }
}
