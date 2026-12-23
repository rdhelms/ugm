// A small two-pass assembler for the MIPS I programs that this project writes for the PlayStation, with its geometry
// unit's instructions (as the general coprocessor 2 instructions).
//
// Syntax, one statement per line, "#" starts a comment:
//   label:                      defines label as the current address (may precede a statement on the same line)
//   NAME = expr                 defines a constant
//   .word expr, ...   .half expr, ...   .fill count (zero bytes)
//   mnemonic operands           registers by name (zero, at, v0, ... ra) or $number; a load's or store's address as
//                               expr(register); a branch's target as an address
// Expressions: numbers (0x.., decimal), names, + and - between them. la register, expr is two instructions, LUI and
// ORI. li register, number is ADDIU or ORI when the number fits in one, and else what la is; nop, move, b, beqz and
// bnez are one instruction. An instruction after a branch is in its delay slot, where two are an error, and one after a
// load does not see the register loaded.

const REGISTERS = 'zero at v0 v1 a0 a1 a2 a3 t0 t1 t2 t3 t4 t5 t6 t7 s0 s1 s2 s3 s4 s5 s6 s7 t8 t9 k0 k1 gp sp fp ra'.split(' ');
const THREE: Record<string, number> = { sllv: 4, srlv: 6, srav: 7, add: 32, addu: 33, sub: 34, subu: 35, and: 36, or: 37, xor: 38, nor: 39, slt: 42, sltu: 43 };
const SHIFT: Record<string, number> = { sll: 0, srl: 2, sra: 3 };
const PAIR: Record<string, number> = { mult: 24, multu: 25, div: 26, divu: 27 };
const FROM: Record<string, number> = { mfhi: 16, mflo: 18 };
const IMMEDIATE: Record<string, number> = { addi: 8, addiu: 9, slti: 10, sltiu: 11, andi: 12, ori: 13, xori: 14 };
const MEMORY: Record<string, number> = { lb: 32, lh: 33, lwl: 34, lw: 35, lbu: 36, lhu: 37, lwr: 38, sb: 40, sh: 41, swl: 42, sw: 43, swr: 46, lwc2: 50, swc2: 58 };
const COPROCESSOR: Record<string, number> = { mfc0: 0x40000000, mtc0: 0x40800000, mfc2: 0x48000000, cfc2: 0x48400000, mtc2: 0x48800000, ctc2: 0x48c00000 };

// The bytes of the program `source`, whose first is at address `origin`, and its labels and constants.
export function assembleR3000(source: string, origin: number): { bytes: Uint8Array; symbols: Map<string, number> } {
  const symbols = new Map<string, number>();
  const out: number[] = [];
  let at = origin;
  let last = false;
  let delay = false; // the statement is in a delay slot
  const value = (text: string): number => {
    let sum = 0;
    for (const m of text.replace(/\s+/g, '').matchAll(/([+-]?)([^+-]+)/g)) {
      const n = /^\d/.test(m[2]) ? Number(m[2]) : symbols.get(m[2]) ?? (last ? NaN : 0);
      if (Number.isNaN(n)) throw new Error(`"${text}" names nothing that is defined`);
      sum += m[1] === '-' ? -n : n;
    }
    return sum;
  };
  const register = (text: string): number => {
    const r = text.startsWith('$') ? Number(text.slice(1)) : REGISTERS.indexOf(text);
    if (!(r >= 0 && r < 32)) throw new Error(`"${text}" is no register`);
    return r;
  };
  const low = (text: string): number => {
    const v = value(text);
    if (v < -32768 || v > 65535) throw new Error(`"${text}" does not fit in 16 bits`);
    return v & 0xffff;
  };
  const put = (v: number, bytes: number): void => {
    if (last) for (let k = 0; k < bytes; k++) out.push((v >>> (8 * k)) & 255);
    at += bytes;
  };
  const branch = (text: string): number => {
    const d = (value(text) - (at + 4)) / 4;
    if (last && (!Number.isInteger(d) || d < -32768 || d > 32767)) throw new Error(`"${text}" is no place that a branch reaches`);
    return d & 0xffff;
  };
  const code = (name: string, a: string[]): void => {
    if (name === '.word') a.forEach((x) => put(value(x), 4));
    else if (name === '.half') a.forEach((x) => put(value(x), 2));
    else if (name === '.fill') for (let n = value(a[0]); n > 0; n--) put(0, 1);
    else if (name === 'nop') put(0, 4);
    else if (name === 'li' || name === 'la') {
      const v = value(a[1]) >>> 0;
      if (name === 'li' && !/^-?\d/.test(a[1])) throw new Error(`"${a[1]}" is no number`);
      if (name === 'li' && (v < 0x8000 || v >= 0xffff8000)) return put(0x24000000 | (register(a[0]) << 16) | (v & 0xffff), 4);
      if (name === 'li' && v < 0x10000) return put(0x34000000 | (register(a[0]) << 16) | v, 4);
      if (delay) throw new Error('two instructions in a delay slot');
      put(0x3c000000 | (register(a[0]) << 16) | (v >>> 16), 4);
      put(0x34000000 | (register(a[0]) << 21) | (register(a[0]) << 16) | (v & 0xffff), 4);
    } else if (name === 'move') put((register(a[1]) << 21) | (register(a[0]) << 11) | 33, 4);
    else if (name === 'b') put(0x10000000 | branch(a[0]), 4);
    else if (name === 'beqz' || name === 'bnez') put((name === 'beqz' ? 0x10000000 : 0x14000000) | (register(a[0]) << 21) | branch(a[1]), 4);
    else if (name === 'beq' || name === 'bne') put((name === 'beq' ? 0x10000000 : 0x14000000) | (register(a[0]) << 21) | (register(a[1]) << 16) | branch(a[2]), 4);
    else if (name === 'blez' || name === 'bgtz') put((name === 'blez' ? 0x18000000 : 0x1c000000) | (register(a[0]) << 21) | branch(a[1]), 4);
    else if (name === 'bltz' || name === 'bgez') put(0x04000000 | (register(a[0]) << 21) | (name === 'bgez' ? 0x10000 : 0) | branch(a[1]), 4);
    else if (name === 'j' || name === 'jal') put((name === 'j' ? 0x08000000 : 0x0c000000) | ((value(a[0]) >>> 2) & 0x3ffffff), 4);
    else if (name === 'jr') put((register(a[0]) << 21) | 8, 4);
    else if (name === 'jalr') put((register(a[1]) << 21) | (register(a[0]) << 11) | 9, 4);
    else if (name === 'syscall') put(12, 4);
    else if (name === 'lui') put(0x3c000000 | (register(a[0]) << 16) | low(a[1]), 4);
    else if (name === 'cop2') put(0x4a000000 | value(a[0]), 4);
    else if (name in THREE) put((register(a[1 + (name.endsWith('v') ? 1 : 0)]) << 21) | (register(a[name.endsWith('v') ? 1 : 2]) << 16) | (register(a[0]) << 11) | THREE[name], 4);
    else if (name in SHIFT) put((register(a[1]) << 16) | (register(a[0]) << 11) | ((value(a[2]) & 31) << 6) | SHIFT[name], 4);
    else if (name in PAIR) put((register(a[0]) << 21) | (register(a[1]) << 16) | PAIR[name], 4);
    else if (name in FROM) put((register(a[0]) << 11) | FROM[name], 4);
    else if (name in IMMEDIATE) put((IMMEDIATE[name] << 26) | (register(a[1]) << 21) | (register(a[0]) << 16) | low(a[2]), 4);
    else if (name in COPROCESSOR) put(COPROCESSOR[name] | (register(a[0]) << 16) | (register(a[1]) << 11), 4);
    else if (name in MEMORY) {
      const m = /^(.*)\((\S+)\)$/.exec(a[1]);
      if (!m) throw new Error(`"${a[1]}" is no address`);
      put((MEMORY[name] << 26) | (register(m[2]) << 21) | (register(a[0]) << 16) | low(m[1]), 4);
    } else throw new Error(`"${name}" is no instruction`);
  };
  for (const pass of [1, 2]) {
    last = pass === 2;
    at = origin;
    delay = false;
    source.split('\n').forEach((line, k) => {
      let rest = line.replace(/#.*/, '').trim();
      try {
        for (let m; (m = /^(\w+):\s*/.exec(rest)); rest = rest.slice(m[0].length)) symbols.set(m[1], at);
        const constant = /^(\w+)\s*=\s*(.*)$/.exec(rest);
        if (constant) symbols.set(constant[1], value(constant[2]));
        else if (rest !== '') {
          const [name, ...operands] = rest.split(/\s+/);
          code(name, operands.join('').split(',').filter((x) => x !== ''));
          delay = /^(b|j)/.test(name) && name !== 'break';
        }
      } catch (e) {
        throw new Error(`line ${k + 1}, "${line.trim()}": ${(e as Error).message}`);
      }
    });
  }
  return { bytes: Uint8Array.from(out), symbols };
}
