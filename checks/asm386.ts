// The assembler of checks/asm86.ts for programs written as text, with the instructions that the 80186 to the 80386 add to 16-bit
// code: for longer programs of this project's own.
//
// A line is a label with a colon, or an instruction with its operands, or both; from a semicolon on it is a comment. An
// operand is a register, a number (decimal, hexadecimal as 0x1F, or a character as 'A'), the name of a constant, a label
// (its offset), sums and differences of these, or a place in memory: [es:bx+si+4], after `byte` or `word` where nothing else says
// its size. `db` and `dw` take numbers, and `db` text in double quotes too. Conditional jumps reach the whole segment.

import { Asm, mem, type Mem, type Operand } from './asm86.ts';

const WORDS = ['ax', 'cx', 'dx', 'bx', 'sp', 'bp', 'si', 'di'];
const BYTES = ['al', 'cl', 'dl', 'bl', 'ah', 'ch', 'dh', 'bh'];
const SEGMENTS = ['es', 'cs', 'ss', 'ds'];
const REGISTERS = new Set([...WORDS, ...BYTES, ...SEGMENTS]);
const CONDITIONS = ['jo', 'jno', 'jb', 'jae', 'je', 'jne', 'jbe', 'ja', 'js', 'jns', 'jp', 'jnp', 'jl', 'jge', 'jle', 'jg'];
const ALIASES: Record<string, string> = { jc: 'jb', jnc: 'jae', jz: 'je', jnz: 'jne' };
const PLAIN: Record<string, number[]> = {
  pusha: [0x60], popa: [0x61], hlt: [0xf4], std: [0xfd], nop: [0x90], xlat: [0xd7], cwd: [0x99], cmc: [0xf5], stosb: [0xaa], stosw: [0xab],
  lodsb: [0xac], lodsw: [0xad], movsb: [0xa4], movsw: [0xa5], scasb: [0xae], scasw: [0xaf], cmpsb: [0xa6], cmpsw: [0xa7], cbw: [0x98], rep: [0xf3],
  repne: [0xf2], cld: [0xfc], cli: [0xfa], sti: [0xfb], stc: [0xf9], clc: [0xf8], iret: [0xcf], ret: [0xc3], retf: [0xcb], pushf: [0x9c], popf: [0x9d],
  insb: [0x6c], outsb: [0x6e], insw: [0x6d], outsw: [0x6f],
};
const SHIFTS: Record<string, number> = { rol: 0, ror: 1, rcl: 2, rcr: 3, shl: 4, shr: 5, sar: 7 };
const UNARY: Record<string, number> = { not: 2, neg: 3, mul: 4, imul: 5, div: 6, idiv: 7 };
const ALU = new Set(['add', 'or', 'adc', 'sbb', 'and', 'sub', 'xor', 'cmp']);

type LabelledMem = Mem & { label?: string };
type Value = { number: number; label: string | null };

export class Asm386 extends Asm {
  private readonly constants: Record<string, number>;

  constructor(origin: number, constants: Record<string, number> = {}) {
    super(origin);
    this.constants = constants;
  }

  // A sum of numbers, constants and at most one label.
  private value(text: string): Value {
    let number = 0;
    let label: string | null = null;
    for (const [, sign, word] of text.replace(/\s+/g, '').matchAll(/([+-]?)('.'|[^+-]+)/g)) {
      const w = word!;
      const n = /^\d/.test(w) ? Number(w) : w.startsWith("'") ? w.charCodeAt(1) : this.constants[w];
      if (n !== undefined && Number.isNaN(n)) throw new Error(`"${w}" is not a number`);
      if (n !== undefined) number += sign === '-' ? -n : n;
      else if (label === null && sign !== '-' && /^[a-z_]\w*$/i.test(w)) label = w;
      else throw new Error(`"${text}" is not a value`);
    }
    return { number, label };
  }

  // The 16 bits of a value, the label's offset added where it has one.
  private word(v: Value): this {
    if (v.label !== null) {
      // build() writes the label's offset in place of the number.
      if (v.number !== 0) throw new Error(`"${v.label}": a label and a number in one value`);
      this.fixups.push({ at: this.here, label: v.label, kind: 'abs16', from: 0 });
    }
    return this.dw(v.number);
  }

  protected override modrm(reg: number, o: Operand): void {
    const label = typeof o === 'object' ? (o as LabelledMem).label : undefined;
    super.modrm(reg, o);
    if (label !== undefined) this.fixups.push({ at: this.here - 2, label, kind: 'abs16', from: 0 });
  }

  private operand(text: string): Operand | Value {
    const place = /^(?:(byte|word|far)\s+)?\[(?:(es|cs|ss|ds):)?([^\]]*)\]$/.exec(text);
    if (place === null) return REGISTERS.has(text) ? text : this.value(text);
    const parts = place[3]!.replace(/\s+/g, '').split(/(?=[+-])/);
    const bases = parts.map((p) => p.replace('+', '')).filter((p) => ['bx', 'bp', 'si', 'di'].includes(p));
    const v = this.value(parts.filter((p) => !['bx', 'bp', 'si', 'di'].includes(p.replace('+', ''))).join('') || '0');
    // With a label, and with BP alone as the base, the displacement has 16 bits, so that build() finds its place.
    const m: LabelledMem = mem(bases.join('+'), v.number, place[2] ?? null, place[1] === 'byte' ? 1 : place[1] === 'word' ? 2 : null);
    if (v.label !== null) {
      m.label = v.label;
      // build() adds the label's offset to nothing, so the sum of both is not taken.
      if (v.number !== 0) throw new Error(`"${text}": a label and a number in one place`);
      if (bases.length > 0) m.disp = 0x4000;
    }
    return m;
  }

  private jumpTo(op: number[], label: string): this {
    this.db(...op).dw(0);
    this.fixups.push({ at: this.here - 2, label, kind: 'rel16', from: this.here });
    return this;
  }

  private instruction(name: string, texts: string[]): void {
    if (name === 'db' || name === 'dw') {
      for (const t of texts) {
        if (t.startsWith('"')) this.db(...[...t.slice(1, -1)].map((c) => c.charCodeAt(0)));
        else if (name === 'dw') this.word(this.value(t));
        else this.db(this.value(t).number);
      }
      return;
    }
    const plain = PLAIN[name];
    if (plain !== undefined) {
      this.db(...plain);
      if (texts.length > 0) this.instruction(texts[0]!, []);
      return;
    }
    const condition = CONDITIONS.indexOf(ALIASES[name] ?? name);
    if (condition >= 0) { this.jumpTo([0x0f, 0x80 + condition], texts[0]!); return; }
    if (name === 'loop' || name === 'jcxz') { this.j(name, texts[0]!); return; }

    const args = texts.map((t) => this.operand(t));
    const isValue = (o: Operand | Value | undefined): o is Value => typeof o === 'object' && 'number' in o;
    const [a, b] = args;
    if (name === 'jmp' || name === 'call') {
      if (isValue(a)) {
        if (texts[0]!.includes(':')) throw new Error('a far jump takes its address from memory');
        this.jumpTo([name === 'jmp' ? 0xe9 : 0xe8], a.label!);
        return;
      }
      const far = texts[0]!.startsWith('far');
      this.prefix(a!);
      this.db(0xff);
      this.modrm((name === 'jmp' ? 4 : 2) + (far ? 1 : 0), a!);
      return;
    }
    if (name === 'int') { this.db(0xcd, (a as Value).number); return; }
    if (name === 'push' && isValue(a)) { this.db(0x68).word(a); return; }
    if ((name === 'push' || name === 'pop') && typeof a === 'object') {
      this.prefix(a as Mem);
      this.db(name === 'push' ? 0xff : 0x8f);
      this.modrm(name === 'push' ? 6 : 0, a as Mem);
      return;
    }
    if (name === 'push') { this.push(a as string); return; }
    if (name === 'pop') { this.pop(a as string); return; }
    if (name === 'out') { this.out(isValue(a) ? a.number : 'dx', b as 'al' | 'ax'); return; }
    if (name === 'in') { this.in(a as 'al' | 'ax', isValue(b) ? b.number : 'dx'); return; }
    if (name === 'inc') { this.inc(a as Operand); return; }
    if (name === 'dec') { this.dec(a as Operand); return; }
    if (name === 'les' || name === 'lds') { this.far(name === 'les' ? 0xc4 : 0xc5, WORDS.indexOf(a as string), b as Mem); return; }
    if (name === 'lea') { this.db(0x8d); this.modrm(WORDS.indexOf(a as string), b as Mem); return; }
    if (name === 'xchg') {
      const m = typeof a === 'object' ? a as Mem : b as Operand;
      const r = (typeof a === 'object' ? b : a) as string;
      this.prefix(m);
      this.db(WORDS.includes(r) ? 0x87 : 0x86);
      this.modrm((WORDS.includes(r) ? WORDS : BYTES).indexOf(r), m);
      return;
    }
    if (name === 'movzx' || name === 'movsx') {
      this.prefix(b as Operand);
      this.db(0x0f, name === 'movzx' ? 0xb6 : 0xbe);
      this.modrm(WORDS.indexOf(a as string), b as Operand);
      return;
    }
    const unary = UNARY[name];
    if (unary !== undefined) {
      this.prefix(a as Operand);
      this.db(this.width(a as Operand) === 2 ? 0xf7 : 0xf6);
      this.modrm(unary, a as Operand);
      return;
    }
    const shift = SHIFTS[name];
    if (shift !== undefined) {
      const w = this.width(a as Operand) === 2 ? 1 : 0;
      this.prefix(a as Operand);
      this.db((b === 'cl' ? 0xd2 : 0xc0) + w);
      this.modrm(shift, a as Operand);
      if (isValue(b)) this.db(b.number);
      return;
    }
    if (name === 'test' && !isValue(b)) {
      this.prefix(a as Operand);
      this.db(this.width(a as Operand, b as Operand) === 2 ? 0x85 : 0x84);
      this.modrm((WORDS.includes(b as string) ? WORDS : BYTES).indexOf(b as string), a as Operand);
      return;
    }
    if (name === 'test') { this.test(a as Operand, (b as Value).number); return; }
    if (name === 'mov' || ALU.has(name)) {
      if (isValue(b) && b.label !== null) {
        // The immediate's 16 bits are the instruction's last two bytes.
        if (name === 'mov') this.mov(a as Operand, 0x4000);
        else this.alu(name, a as Operand, 0x4000);
        this.bytes.length -= 2;
        this.word(b);
        return;
      }
      const from = isValue(b) ? b.number : b as Operand;
      if (name === 'mov') this.mov(a as Operand, from);
      else this.alu(name, a as Operand, from);
      return;
    }
    throw new Error(`no instruction "${name}"`);
  }

  text(source: string): this {
    for (const [n, raw] of source.split('\n').entries()) {
      let line = /^(?:"[^"]*"|'.'|[^;"])*/.exec(raw)![0].trim();
      try {
        const label = /^([a-z_]\w*):\s*/i.exec(line);
        if (label !== null) {
          this.label(label[1]!);
          line = line.slice(label[0].length);
        }
        if (line === '') continue;
        const [, name, rest] = /^(\w+)\s*(.*)$/.exec(line)!;
        this.instruction(name!, rest === '' ? [] : rest!.match(/"[^"]*"|'.'|\[[^\]]*\]|[^,"'[]+(?:\[[^\]]*\]|'.')?[^,]*/g)!.map((t) => t.trim()).filter((t) => t !== ''));
      } catch (e) {
        throw new Error(`line ${n + 1}, "${raw.trim()}": ${(e as Error).message}`);
      }
    }
    return this;
  }
}
