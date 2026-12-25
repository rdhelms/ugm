// A small assembler for the processors of the Nintendo 64, the VR4300 and the signal processor (machines/vr4300, machines/rcp),
// for UGM's own programs: a program is built by calling one method per instruction, and `words()` gives its machine code from
// `origin`. Labels may be used before they are placed. The instruction after a branch or a jump runs before its target does.
// Encodings: the MIPS R4000 user's manual, and for the vector unit the table in machines/rcp/rsp.ugm.

// Registers by their usual names.
export const R = {
  zero: 0, at: 1, v0: 2, v1: 3, a0: 4, a1: 5, a2: 6, a3: 7, t0: 8, t1: 9, t2: 10, t3: 11, t4: 12, t5: 13, t6: 14, t7: 15,
  s0: 16, s1: 17, s2: 18, s3: 19, s4: 20, s5: 21, s6: 22, s7: 23, t8: 24, t9: 25, k0: 26, k1: 27, gp: 28, sp: 29, fp: 30, ra: 31,
} as const;

// rd, rs, rt; of a shift by a register rd, rt, rs.
const THREE = {
  addu: 0x21, subu: 0x23, and: 0x24, or: 0x25, xor: 0x26, nor: 0x27, slt: 0x2a, sltu: 0x2b, daddu: 0x2d, dsubu: 0x2f,
} as const;
const SHIFT_BY = { sllv: 0x04, srlv: 0x06, srav: 0x07 } as const;
const SHIFT = { sll: 0x00, srl: 0x02, sra: 0x03, dsll: 0x38, dsrl: 0x3a, dsll32: 0x3c, dsrl32: 0x3e, dsra32: 0x3f } as const;
const IMMEDIATE = { addiu: 0x09, slti: 0x0a, sltiu: 0x0b, andi: 0x0c, ori: 0x0d, xori: 0x0e, daddiu: 0x19 } as const;
const MEMORY = {
  lb: 0x20, lh: 0x21, lw: 0x23, lbu: 0x24, lhu: 0x25, lwu: 0x27, ld: 0x37, sb: 0x28, sh: 0x29, sw: 0x2b, sd: 0x3f, cache: 0x2f,
  lwc1: 0x31, ldc1: 0x35, swc1: 0x39, sdc1: 0x3d,
} as const;
const BRANCH = { beq: 0x04, bne: 0x05, blez: 0x06, bgtz: 0x07 } as const;
const HILO = { mult: 0x18, multu: 0x19, div: 0x1a, divu: 0x1b } as const;
// Coprocessor 0 of the VR4300.
export const COP0 = { index: 0, entryLo0: 2, entryLo1: 3, pageMask: 5, wired: 6, count: 9, entryHi: 10, compare: 11, status: 12, cause: 13, epc: 14, config: 16, tagLo: 28, tagHi: 29 } as const;
// Floating point, in numbers of 32 bits: fd = fs op ft, and those with one operand; `toInt` rounds towards 0.
const FLOAT = { add: 0x00, sub: 0x01, mul: 0x02, div: 0x03, abs: 0x05, neg: 0x07, floor: 0x0f, toInt: 0x0d, toLong: 0x09, less: 0x3c } as const;
// The vector unit's instructions of two operands, by their code.
const VECTOR = {
  vmulf: 0x00, vmudl: 0x04, vmudm: 0x05, vmudn: 0x06, vmudh: 0x07, vmacf: 0x08, vmadl: 0x0c, vmadm: 0x0d, vmadn: 0x0e, vmadh: 0x0f, vadd: 0x10, vsub: 0x11,
  vaddc: 0x14, vsar: 0x1d, vlt: 0x20, vge: 0x23, vmrg: 0x27, vand: 0x28, vor: 0x2a, vxor: 0x2c,
} as const;
// Loads and stores of the vector unit: their code, and the bytes that their offset counts.
const PART = { b: [0, 1], s: [1, 2], l: [2, 4], d: [3, 8], q: [4, 16] } as const;

type Value = number | string;

export class AsmMips {
  private list: (number | (() => number))[] = [];
  private labels = new Map<string, number>();
  readonly origin: number;

  constructor(origin: number) { this.origin = origin >>> 0; }

  get here(): number { return this.origin + 4 * this.list.length; }
  label(name: string): this {
    if (this.labels.has(name)) throw new Error(`label ${name} is placed twice`);
    this.labels.set(name, this.here);
    return this;
  }
  value(v: Value): number {
    if (typeof v === 'number') return v >>> 0;
    const at = this.labels.get(v);
    if (at === undefined) throw new Error(`label ${v} is not placed`);
    return at >>> 0;
  }
  word(...ws: (Value | (() => number))[]): this { for (const w of ws) this.list.push(typeof w === 'function' ? w : typeof w === 'string' ? () => this.value(w) : w >>> 0); return this; }
  // Zero words up to an address.
  org(at: number): this {
    if (at < this.here || at % 4) throw new Error(`org ${at.toString(16)} is behind ${this.here.toString(16)} or not a word's address`);
    while (this.here < at) this.word(0);
    return this;
  }
  words(): number[] { return this.list.map((w) => (typeof w === 'function' ? w() : w) >>> 0); }
  bytes(): Uint8Array { return Uint8Array.from(this.words().flatMap((w) => [w >>> 24, (w >>> 16) & 255, (w >>> 8) & 255, w & 255])); }

  private fits(v: number, low: number, high: number): number {
    if (!Number.isInteger(v) || v < low || v > high) throw new Error(`${v} does not fit from ${low} to ${high}`);
    return v & 0xffff;
  }

  nop(): this { return this.word(0); }
  op(name: keyof typeof THREE, rd: number, rs: number, rt: number): this { return this.word((rs << 21) | (rt << 16) | (rd << 11) | THREE[name]); }
  shiftBy(name: keyof typeof SHIFT_BY, rd: number, rt: number, rs: number): this { return this.word((rs << 21) | (rt << 16) | (rd << 11) | SHIFT_BY[name]); }
  shift(name: keyof typeof SHIFT, rd: number, rt: number, by: number): this { return this.word((rt << 16) | (rd << 11) | (this.fits(by, 0, 31) << 6) | SHIFT[name]); }
  imm(name: keyof typeof IMMEDIATE, rt: number, rs: number, v: number): this {
    const signed = !['andi', 'ori', 'xori'].includes(name);
    return this.word((IMMEDIATE[name] << 26) | (rs << 21) | (rt << 16) | this.fits(v, signed ? -32768 : 0, signed ? 32767 : 65535));
  }
  lui(rt: number, v: number): this { return this.word((0x0f << 26) | (rt << 16) | this.fits(v, 0, 65535)); }
  move(rd: number, rs: number): this { return this.op('or', rd, rs, 0); }
  // Any number of 32 bits, or a label's address.
  li(rt: number, v: Value): this {
    if (typeof v === 'number') {
      const s = v | 0;
      if (s >= -32768 && s <= 32767) return this.imm('addiu', rt, 0, s);
      this.lui(rt, s >>> 16);
      return s & 0xffff ? this.imm('ori', rt, rt, s & 0xffff) : this;
    }
    return this.word(() => (0x0f << 26) | (rt << 16) | (this.value(v) >>> 16), () => (0x0d << 26) | (rt << 21) | (rt << 16) | (this.value(v) & 0xffff));
  }
  // A load, a store or CACHE (rt: which operation) at `offset` from register `base`.
  mem(name: keyof typeof MEMORY, rt: number, offset: number, base: number): this { return this.word((MEMORY[name] << 26) | (base << 21) | (rt << 16) | this.fits(offset, -32768, 32767)); }

  private away(at: number, to: Value): number { return this.fits((this.value(to) - at - 4) / 4, -32768, 32767); }
  b(name: keyof typeof BRANCH, rs: number, rt: number, to: Value): this { const at = this.here; return this.word(() => (BRANCH[name] << 26) | (rs << 21) | (rt << 16) | this.away(at, to)); }
  // Taken when the register is not negative; `bltz` when it is.
  bgez(rs: number, to: Value): this { const at = this.here; return this.word(() => (0x01 << 26) | (rs << 21) | (1 << 16) | this.away(at, to)); }
  bltz(rs: number, to: Value): this { const at = this.here; return this.word(() => (0x01 << 26) | (rs << 21) | this.away(at, to)); }
  j(to: Value): this { return this.word(() => (0x02 << 26) | ((this.value(to) >>> 2) & 0x3ffffff)); }
  jal(to: Value): this { return this.word(() => (0x03 << 26) | ((this.value(to) >>> 2) & 0x3ffffff)); }
  jr(rs: number): this { return this.word((rs << 21) | 0x08); }
  jalr(rs: number): this { return this.word((rs << 21) | (31 << 11) | 0x09); }
  break(): this { return this.word(0x0d); }

  hilo(name: keyof typeof HILO, rs: number, rt: number): this { return this.word((rs << 21) | (rt << 16) | HILO[name]); }
  mflo(rd: number): this { return this.word((rd << 11) | 0x12); }
  mfhi(rd: number): this { return this.word((rd << 11) | 0x10); }
  // Coprocessor 0: on the signal processor `cd` is the number of one of its registers for the DMA or the drawing chip.
  mfc0(rt: number, cd: number): this { return this.word((0x10 << 26) | (rt << 16) | (cd << 11)); }
  mtc0(rt: number, cd: number): this { return this.word((0x10 << 26) | (4 << 21) | (rt << 16) | (cd << 11)); }
  eret(): this { return this.word(0x42000018); }

  // Floating point: `less` sets the flag that `bc1` looks at, and `ofInt` makes a number of an integer.
  float(name: keyof typeof FLOAT, fd: number, fs: number, ft = 0): this { return this.word((0x11 << 26) | (16 << 21) | (ft << 16) | (fs << 11) | (fd << 6) | FLOAT[name]); }
  ofInt(fd: number, fs: number): this { return this.word((0x11 << 26) | (20 << 21) | (fs << 11) | (fd << 6) | 0x20); }
  mtc1(rt: number, fs: number): this { return this.word((0x11 << 26) | (4 << 21) | (rt << 16) | (fs << 11)); }
  mfc1(rt: number, fs: number): this { return this.word((0x11 << 26) | (rt << 16) | (fs << 11)); }
  ctc1(rt: number, fs: number): this { return this.word((0x11 << 26) | (6 << 21) | (rt << 16) | (fs << 11)); }
  bc1(taken: boolean, to: Value): this { const at = this.here; return this.word(() => (0x11 << 26) | (8 << 21) | ((taken ? 1 : 0) << 16) | this.away(at, to)); }

  // The vector unit: vd = vs op vt, `e` chooses vt's elements; and loads and stores of a part of vt from element `at` on.
  v(name: keyof typeof VECTOR, vd: number, vs: number, vt: number, e = 0): this { return this.word((0x12 << 26) | (1 << 25) | (e << 21) | (vt << 16) | (vs << 11) | (vd << 6) | VECTOR[name]); }
  private part(load: boolean, size: keyof typeof PART, vt: number, at: number, offset: number, base: number): this {
    const [code, unit] = PART[size];
    return this.word(((load ? 0x32 : 0x3a) << 26) | (base << 21) | (vt << 16) | (code << 11) | (at << 7) | (this.fits(offset / unit, -64, 63) & 0x7f));
  }
  vload(size: keyof typeof PART, vt: number, at: number, offset: number, base: number): this { return this.part(true, size, vt, at, offset, base); }
  vstore(size: keyof typeof PART, vt: number, at: number, offset: number, base: number): this { return this.part(false, size, vt, at, offset, base); }
  mtc2(rt: number, vd: number, at: number): this { return this.word((0x12 << 26) | (4 << 21) | (rt << 16) | (vd << 11) | (at << 7)); }
  mfc2(rt: number, vs: number, at: number): this { return this.word((0x12 << 26) | (rt << 16) | (vs << 11) | (at << 7)); }
}
