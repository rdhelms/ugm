// An assembler for 8086/8088 code, written as TypeScript calls rather than parsed from text: for ROMs and test
// programs that this project writes itself. It knows the instructions its programs use; anything else throws.
//
// Operands: a register by name ('ax', 'al', 'es', ...); a number (an immediate, or a port); a memory operand from
// mem(), such as mem('bx+si', 4) or mem('', 0x449, 'es') for [es:0449h]; a label by its name where a jump or call
// takes one. Labels may be used before they are defined; build() resolves them.

const R16 = ['ax', 'cx', 'dx', 'bx', 'sp', 'bp', 'si', 'di'];
const R8 = ['al', 'cl', 'dl', 'bl', 'ah', 'ch', 'dh', 'bh'];
const SREG = ['es', 'cs', 'ss', 'ds'];
const BASES: Record<string, number> = { 'bx+si': 0, 'bx+di': 1, 'bp+si': 2, 'bp+di': 3, si: 4, di: 5, bp: 6, bx: 7 };
const ALU: Record<string, number> = { add: 0, or: 1, adc: 2, sbb: 3, and: 4, sub: 5, xor: 6, cmp: 7 };
const JCC: Record<string, number> = {
  jo: 0x70, jno: 0x71, jb: 0x72, jc: 0x72, jae: 0x73, jnc: 0x73, je: 0x74, jz: 0x74, jne: 0x75, jnz: 0x75, jbe: 0x76,
  ja: 0x77, js: 0x78, jns: 0x79, jl: 0x7C, jge: 0x7D, jle: 0x7E, jg: 0x7F, jcxz: 0xE3, loop: 0xE2,
};

export type Mem = { k: 'mem'; base: string; disp: number; seg: string | null; size: 1 | 2 | null };
export type Operand = string | number | Mem;

export function mem(base: string, disp = 0, seg: string | null = null, size: 1 | 2 | null = null): Mem {
  if (base !== '' && !(base in BASES)) throw new Error(`no addressing by "${base}"`);
  return { k: 'mem', base, disp, seg, size };
}

export const byte = (m: Mem): Mem => ({ ...m, size: 1 });
export const word = (m: Mem): Mem => ({ ...m, size: 2 });

const isMem = (o: Operand): o is Mem => typeof o === 'object';
const isImm = (o: Operand): o is number => typeof o === 'number';
const r16 = (o: Operand): number => (typeof o === 'string' ? R16.indexOf(o) : -1);
const r8 = (o: Operand): number => (typeof o === 'string' ? R8.indexOf(o) : -1);
const sreg = (o: Operand): number => (typeof o === 'string' ? SREG.indexOf(o) : -1);

export class Asm {
  readonly bytes: number[] = [];
  protected readonly labels = new Map<string, number>();
  protected readonly fixups: { at: number; label: string; kind: 'rel8' | 'rel16' | 'abs16'; from: number }[] = [];

  readonly origin: number;

  constructor(origin = 0) {
    this.origin = origin;
  }

  get here(): number {
    return this.bytes.length;
  }

  label(name: string): this {
    if (this.labels.has(name)) throw new Error(`label "${name}" is defined twice`);
    this.labels.set(name, this.here);
    return this;
  }

  // Where a label that has been set is.
  at(name: string): number {
    const to = this.labels.get(name);
    if (to === undefined) throw new Error(`no label "${name}"`);
    return to;
  }

  db(...v: number[]): this {
    for (const b of v) this.bytes.push(b & 0xFF);
    return this;
  }

  dw(...v: number[]): this {
    for (const w of v) this.db(w & 0xFF, (w >> 8) & 0xFF);
    return this;
  }

  // The offset of a label (with the origin added), as a 16-bit word.
  dwLabel(name: string): this {
    this.fixups.push({ at: this.here, label: name, kind: 'abs16', from: 0 });
    return this.dw(0);
  }

  protected prefix(m: Operand): void {
    if (isMem(m) && m.seg !== null) this.db(0x26 + sreg(m.seg) * 8);
  }

  // The ModR/M byte (and displacement) for register field `reg` and operand `o`.
  protected modrm(reg: number, o: Operand): void {
    if (!isMem(o)) {
      const n = r16(o) >= 0 ? r16(o) : r8(o);
      if (n < 0) throw new Error(`"${String(o)}" is not a register`);
      this.db(0xC0 | (reg << 3) | n);
      return;
    }
    if (o.base === '') {
      this.db((reg << 3) | 6).dw(o.disp);
      return;
    }
    const rm = BASES[o.base];
    if (o.disp === 0 && rm !== 6) this.db((reg << 3) | rm);
    else if (o.disp >= -128 && o.disp <= 127) this.db(0x40 | (reg << 3) | rm, o.disp);
    else this.db(0x80 | (reg << 3) | rm).dw(o.disp);
  }

  protected width(a: Operand, b?: Operand): 1 | 2 {
    if (r16(a) >= 0 || (b !== undefined && r16(b) >= 0)) return 2;
    if (r8(a) >= 0 || (b !== undefined && r8(b) >= 0)) return 1;
    const m = isMem(a) ? a : b !== undefined && isMem(b) ? b : null;
    if (m?.size) return m.size;
    throw new Error('the size of the operation is not known: use byte() or word()');
  }

  mov(dst: Operand, src: Operand): this {
    if (sreg(dst) >= 0) {
      this.prefix(src);
      this.db(0x8E);
      this.modrm(sreg(dst), src);
      return this;
    }
    if (sreg(src) >= 0) {
      this.prefix(dst);
      this.db(0x8C);
      this.modrm(sreg(src), dst);
      return this;
    }
    if (isImm(src)) {
      if (r16(dst) >= 0) return this.db(0xB8 + r16(dst)).dw(src);
      if (r8(dst) >= 0) return this.db(0xB0 + r8(dst), src);
      const w = this.width(dst);
      this.prefix(dst);
      this.db(w === 2 ? 0xC7 : 0xC6);
      this.modrm(0, dst);
      return w === 2 ? this.dw(src) : this.db(src);
    }
    const w = this.width(dst, src);
    if (isMem(src)) {
      this.prefix(src);
      this.db(w === 2 ? 0x8B : 0x8A);
      this.modrm(w === 2 ? r16(dst) : r8(dst), src);
    } else {
      this.prefix(dst);
      this.db(w === 2 ? 0x89 : 0x88);
      this.modrm(w === 2 ? r16(src) : r8(src), dst);
    }
    return this;
  }

  // ADD OR ADC SBB AND SUB XOR CMP.
  alu(op: string, dst: Operand, src: Operand): this {
    const n = ALU[op];
    if (n === undefined) throw new Error(`no operation "${op}"`);
    const w = this.width(dst, src);
    if (isImm(src)) {
      if (dst === 'al') return this.db(n * 8 + 4, src);
      if (dst === 'ax') return this.db(n * 8 + 5).dw(src);
      this.prefix(dst);
      if (w === 2 && src >= -128 && src <= 127) {
        this.db(0x83);
        this.modrm(n, dst);
        return this.db(src);
      }
      this.db(w === 2 ? 0x81 : 0x80);
      this.modrm(n, dst);
      return w === 2 ? this.dw(src) : this.db(src);
    }
    if (isMem(src)) {
      this.prefix(src);
      this.db(n * 8 + (w === 2 ? 3 : 2));
      this.modrm(w === 2 ? r16(dst) : r8(dst), src);
    } else {
      this.prefix(dst);
      this.db(n * 8 + (w === 2 ? 1 : 0));
      this.modrm(w === 2 ? r16(src) : r8(src), dst);
    }
    return this;
  }

  add(d: Operand, s: Operand): this { return this.alu('add', d, s); }
  or(d: Operand, s: Operand): this { return this.alu('or', d, s); }
  and(d: Operand, s: Operand): this { return this.alu('and', d, s); }
  sub(d: Operand, s: Operand): this { return this.alu('sub', d, s); }
  xor(d: Operand, s: Operand): this { return this.alu('xor', d, s); }
  cmp(d: Operand, s: Operand): this { return this.alu('cmp', d, s); }

  test(a: Operand, imm: number): this {
    if (a === 'al') return this.db(0xA8, imm);
    if (a === 'ax') return this.db(0xA9).dw(imm);
    const w = this.width(a);
    this.prefix(a);
    this.db(w === 2 ? 0xF7 : 0xF6);
    this.modrm(0, a);
    return w === 2 ? this.dw(imm) : this.db(imm);
  }

  inc(o: Operand): this {
    if (r16(o) >= 0) return this.db(0x40 + r16(o));
    this.prefix(o);
    this.db(this.width(o) === 2 ? 0xFF : 0xFE);
    this.modrm(0, o);
    return this;
  }

  dec(o: Operand): this {
    if (r16(o) >= 0) return this.db(0x48 + r16(o));
    this.prefix(o);
    this.db(this.width(o) === 2 ? 0xFF : 0xFE);
    this.modrm(1, o);
    return this;
  }

  // RCL, RCR, SHL and SHR (sel 2, 3, 4, 5) by 1 or by CL.
  protected shift(sel: number, o: Operand, by: 1 | 'cl'): this {
    const w = this.width(o);
    this.prefix(o);
    this.db((by === 'cl' ? 0xD2 : 0xD0) + (w === 2 ? 1 : 0));
    this.modrm(sel, o);
    return this;
  }

  shl(o: Operand, by: 1 | 'cl' = 1): this { return this.shift(4, o, by); }
  shr(o: Operand, by: 1 | 'cl' = 1): this { return this.shift(5, o, by); }
  rcl(o: Operand, by: 1 | 'cl' = 1): this { return this.shift(2, o, by); }
  rcr(o: Operand, by: 1 | 'cl' = 1): this { return this.shift(3, o, by); }

  // MUL (unsigned): of AX by a 16-bit operand, or of AL by an 8-bit one.
  mul(o: Operand): this {
    const w = this.width(o);
    this.prefix(o);
    this.db(w === 2 ? 0xF7 : 0xF6);
    this.modrm(4, o);
    return this;
  }

  // DIV (unsigned): of DX:AX by a 16-bit operand (quotient in AX, remainder in DX), or of AX by an 8-bit one.
  div(o: Operand): this {
    const w = this.width(o);
    this.prefix(o);
    this.db(w === 2 ? 0xF7 : 0xF6);
    this.modrm(6, o);
    return this;
  }

  xchg(a: string, b: string): this {
    if (a === 'ax' && r16(b) >= 0) return this.db(0x90 + r16(b));
    const w = r16(a) >= 0 ? 2 : 1;
    this.db(w === 2 ? 0x87 : 0x86);
    this.modrm(w === 2 ? r16(a) : r8(a), b);
    return this;
  }

  push(o: string): this {
    if (r16(o) >= 0) return this.db(0x50 + r16(o));
    if (sreg(o) >= 0) return this.db(0x06 + sreg(o) * 8);
    throw new Error(`no PUSH of "${o}"`);
  }

  pop(o: string): this {
    if (r16(o) >= 0) return this.db(0x58 + r16(o));
    if (sreg(o) >= 0 && o !== 'cs') return this.db(0x07 + sreg(o) * 8);
    throw new Error(`no POP of "${o}"`);
  }

  out(port: number | 'dx', src: 'al' | 'ax'): this {
    if (port === 'dx') return this.db(src === 'al' ? 0xEE : 0xEF);
    return this.db(src === 'al' ? 0xE6 : 0xE7, port);
  }

  in(dst: 'al' | 'ax', port: number | 'dx'): this {
    if (port === 'dx') return this.db(dst === 'al' ? 0xEC : 0xED);
    return this.db(dst === 'al' ? 0xE4 : 0xE5, port);
  }

  int(n: number): this { return this.db(0xCD, n); }
  iret(): this { return this.db(0xCF); }
  ret(): this { return this.db(0xC3); }
  retf(n?: number): this { return n === undefined ? this.db(0xCB) : this.db(0xCA).dw(n); }
  pushf(): this { return this.db(0x9C); }
  popf(): this { return this.db(0x9D); }
  cld(): this { return this.db(0xFC); }
  cli(): this { return this.db(0xFA); }
  sti(): this { return this.db(0xFB); }
  stc(): this { return this.db(0xF9); }
  clc(): this { return this.db(0xF8); }
  rep(): this { return this.db(0xF3); }
  stosb(): this { return this.db(0xAA); }
  stosw(): this { return this.db(0xAB); }
  lodsb(): this { return this.db(0xAC); }
  lodsw(): this { return this.db(0xAD); }
  movsb(): this { return this.db(0xA4); }
  movsw(): this { return this.db(0xA5); }
  cbw(): this { return this.db(0x98); }
  es(): this { return this.db(0x26); }
  cs(): this { return this.db(0x2E); }

  // A conditional jump or LOOP, to a label within -128..127 bytes.
  j(cond: string, label: string): this {
    const op = JCC[cond];
    if (op === undefined) throw new Error(`no jump "${cond}"`);
    this.db(op, 0);
    this.fixups.push({ at: this.here - 1, label, kind: 'rel8', from: this.here });
    return this;
  }

  jmp(label: string): this {
    this.db(0xE9).dw(0);
    this.fixups.push({ at: this.here - 2, label, kind: 'rel16', from: this.here });
    return this;
  }

  call(label: string): this {
    this.db(0xE8).dw(0);
    this.fixups.push({ at: this.here - 2, label, kind: 'rel16', from: this.here });
    return this;
  }

  // A far JMP or CALL to the address that a doubleword of memory holds, and the loads of a register and ES or DS from one.
  jmpFar(m: Mem): this { return this.far(0xFF, 5, m); }
  callFar(m: Mem): this { return this.far(0xFF, 3, m); }
  les(r: string, m: Mem): this { return this.far(0xC4, r16(r), m); }
  lds(r: string, m: Mem): this { return this.far(0xC5, r16(r), m); }
  protected far(op: number, reg: number, m: Mem): this {
    this.prefix(m);
    this.db(op);
    this.modrm(reg, m);
    return this;
  }

  build(): Uint8Array {
    for (const f of this.fixups) {
      const to = this.labels.get(f.label);
      if (to === undefined) throw new Error(`no label "${f.label}"`);
      if (f.kind === 'rel8') {
        const d = to - f.from;
        if (d < -128 || d > 127) throw new Error(`the jump to "${f.label}" is ${d} bytes, beyond a short jump`);
        this.bytes[f.at] = d & 0xFF;
      } else {
        const v = f.kind === 'rel16' ? to - f.from : to + this.origin;
        this.bytes[f.at] = v & 0xFF;
        this.bytes[f.at + 1] = (v >> 8) & 0xFF;
      }
    }
    return new Uint8Array(this.bytes);
  }
}
