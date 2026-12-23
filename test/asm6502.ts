// A small two-pass 6502 assembler for the test programs that this project writes (documented opcodes only), and one for
// the HuC6280, with the instructions that it adds.
//
// Syntax, one statement per line, ";" starts a comment:
//   label:                      defines label as the current address (may precede a statement on the same line)
//   NAME = expr                 defines a constant
//   .org expr                   continues at an address
//   .byte expr, ...   .word expr, ...   .fill count, expr
//   mnemonic [operand]          operand: #e, e, e,X, e,Y, (e,X), (e),Y, (e), A; and for the HuC6280's
//                               block moves source,destination,length
// Expressions: numbers ($hex, %binary, decimal), names, <e (low byte), >e (high byte), + - * & | between terms,
// and parentheses only around a whole operand, as in the addressing modes above. Zero-page addressing is chosen
// when the operand's value is known in the first pass and below $100.

type Mode = 'imp' | 'acc' | 'imm' | 'zp' | 'zpx' | 'zpy' | 'abs' | 'abx' | 'aby' | 'ind' | 'izx' | 'izy' | 'rel' | 'zpi' | 'blk';

const OPCODES: Record<string, Partial<Record<Mode, number>>> = {};
function op(name: string, modes: Partial<Record<Mode, number>>): void {
  OPCODES[name] = modes;
}
// The eight groups of ALU instructions share a layout.
for (const [name, base] of [['ORA', 0x00], ['AND', 0x20], ['EOR', 0x40], ['ADC', 0x60], ['STA', 0x80], ['LDA', 0xa0], ['CMP', 0xc0], ['SBC', 0xe0]] as const) {
  const m: Partial<Record<Mode, number>> = { izx: base + 0x01, zp: base + 0x05, abs: base + 0x0d, izy: base + 0x11, zpx: base + 0x15, aby: base + 0x19, abx: base + 0x1d };
  if (name !== 'STA') m.imm = base + 0x09;
  op(name, m);
}
for (const [name, base] of [['ASL', 0x00], ['ROL', 0x20], ['LSR', 0x40], ['ROR', 0x60]] as const) {
  op(name, { acc: base + 0x0a, zp: base + 0x06, abs: base + 0x0e, zpx: base + 0x16, abx: base + 0x1e });
}
op('INC', { zp: 0xe6, abs: 0xee, zpx: 0xf6, abx: 0xfe });
op('DEC', { zp: 0xc6, abs: 0xce, zpx: 0xd6, abx: 0xde });
op('LDX', { imm: 0xa2, zp: 0xa6, abs: 0xae, zpy: 0xb6, aby: 0xbe });
op('LDY', { imm: 0xa0, zp: 0xa4, abs: 0xac, zpx: 0xb4, abx: 0xbc });
op('STX', { zp: 0x86, abs: 0x8e, zpy: 0x96 });
op('STY', { zp: 0x84, abs: 0x8c, zpx: 0x94 });
op('CPX', { imm: 0xe0, zp: 0xe4, abs: 0xec });
op('CPY', { imm: 0xc0, zp: 0xc4, abs: 0xcc });
op('BIT', { zp: 0x24, abs: 0x2c });
op('JMP', { abs: 0x4c, ind: 0x6c });
op('JSR', { abs: 0x20 });
for (const [name, code] of [['BPL', 0x10], ['BMI', 0x30], ['BVC', 0x50], ['BVS', 0x70], ['BCC', 0x90], ['BCS', 0xb0], ['BNE', 0xd0], ['BEQ', 0xf0]] as const) {
  op(name, { rel: code });
}
for (const [name, code] of [
  ['BRK', 0x00], ['PHP', 0x08], ['CLC', 0x18], ['PLP', 0x28], ['SEC', 0x38], ['RTI', 0x40], ['PHA', 0x48], ['CLI', 0x58],
  ['RTS', 0x60], ['PLA', 0x68], ['SEI', 0x78], ['DEY', 0x88], ['TXA', 0x8a], ['TYA', 0x98], ['TXS', 0x9a], ['TAY', 0xa8],
  ['TAX', 0xaa], ['CLV', 0xb8], ['TSX', 0xba], ['INY', 0xc8], ['DEX', 0xca], ['CLD', 0xd8], ['INX', 0xe8], ['NOP', 0xea],
  ['SED', 0xf8],
] as const) {
  op(name, { imp: code });
}

// The HuC6280's own instructions and modes (TST, RMB, SMB, BBR and BBS left out).
const HUC6280: typeof OPCODES = { ...OPCODES };
for (const [name, modes] of Object.entries({
  ORA: { zpi: 0x12 }, AND: { zpi: 0x32 }, EOR: { zpi: 0x52 }, ADC: { zpi: 0x72 }, STA: { zpi: 0x92 }, LDA: { zpi: 0xb2 }, CMP: { zpi: 0xd2 }, SBC: { zpi: 0xf2 },
  INC: { acc: 0x1a }, DEC: { acc: 0x3a }, BIT: { imm: 0x89, zpx: 0x34, abx: 0x3c }, STZ: { zp: 0x64, zpx: 0x74, abs: 0x9c, abx: 0x9e },
  TRB: { zp: 0x14, abs: 0x1c }, TSB: { zp: 0x04, abs: 0x0c }, BRA: { rel: 0x80 }, BSR: { rel: 0x44 },
  ST0: { imm: 0x03 }, ST1: { imm: 0x13 }, ST2: { imm: 0x23 }, TAM: { imm: 0x53 }, TMA: { imm: 0x43 },
  PHY: { imp: 0x5a }, PLY: { imp: 0x7a }, PHX: { imp: 0xda }, PLX: { imp: 0xfa }, SXY: { imp: 0x02 }, SAX: { imp: 0x22 }, SAY: { imp: 0x42 },
  CLA: { imp: 0x62 }, CLX: { imp: 0x82 }, CLY: { imp: 0xc2 }, CSL: { imp: 0x54 }, CSH: { imp: 0xd4 }, SET: { imp: 0xf4 },
  TII: { blk: 0x73 }, TDD: { blk: 0xc3 }, TIN: { blk: 0xd3 }, TIA: { blk: 0xe3 }, TAI: { blk: 0xf3 },
} satisfies typeof OPCODES)) HUC6280[name] = { ...OPCODES[name], ...modes };

const SIZE: Record<Mode, number> = { imp: 1, acc: 1, imm: 2, zp: 2, zpx: 2, zpy: 2, izx: 2, izy: 2, rel: 2, abs: 3, abx: 3, aby: 3, ind: 3, zpi: 2, blk: 7 };

export type Assembled = { bytes: Map<number, number>; labels: Map<string, number> };

// Assembles `source`; returns every byte written, by address, and every label.
export const assemble = (source: string): Assembled => assembleWith(OPCODES, source);
export const assemble6280 = (source: string): Assembled => assembleWith(HUC6280, source);

function assembleWith(opcodes: typeof OPCODES, source: string): Assembled {
  const labels = new Map<string, number>();
  let result: Assembled | null = null;
  const chosen = new Map<number, Mode>(); // the addressing mode chosen for each line in pass 1
  for (const pass of [1, 2]) {
    const bytes = new Map<number, number>();
    let pc = 0;
    const emit = (b: number) => bytes.set(pc++, b & 0xff);
    const lines = source.split('\n');
    lines.forEach((raw, lineNo) => {
      const fail = (msg: string): never => {
        throw new Error(`line ${lineNo + 1}: ${msg}: ${raw.trim()}`);
      };
      // The value of an expression; in pass 1 an unknown name gives null.
      const value = (text: string): number | null => {
        const tokens = text.replace(/\s+/g, '').match(/[<>]?(\$[0-9a-fA-F]+|%[01]+|\d+|[A-Za-z_][A-Za-z0-9_]*)|[-+*&|]/g);
        if (!tokens || tokens.join('') !== text.replace(/\s+/g, '')) fail(`cannot read expression "${text}"`);
        let total = 0;
        let pending = '+';
        let unknown = false;
        for (const tok of tokens!) {
          if ('+-*&|'.includes(tok)) { pending = tok; continue; }
          let t = tok;
          let part: 'lo' | 'hi' | null = null;
          if (t[0] === '<' || t[0] === '>') { part = t[0] === '<' ? 'lo' : 'hi'; t = t.slice(1); }
          let n: number;
          if (t[0] === '$') n = parseInt(t.slice(1), 16);
          else if (t[0] === '%') n = parseInt(t.slice(1), 2);
          else if (/^\d/.test(t)) n = parseInt(t, 10);
          else if (labels.has(t)) n = labels.get(t)!;
          else if (pass === 1) { unknown = true; n = 0; }
          else return fail(`unknown name "${t}"`);
          if (part === 'lo') n &= 0xff;
          if (part === 'hi') n = (n >> 8) & 0xff;
          switch (pending) {
            case '+': total += n; break;
            case '-': total -= n; break;
            case '*': total *= n; break;
            case '&': total &= n; break;
            case '|': total |= n; break;
          }
        }
        return unknown ? null : total;
      };
      let line = raw.replace(/;.*$/, '').trim();
      const labelMatch = /^([A-Za-z_][A-Za-z0-9_]*):\s*(.*)$/.exec(line);
      if (labelMatch) {
        if (pass === 1 && labels.has(labelMatch[1])) fail(`"${labelMatch[1]}" is defined twice`);
        labels.set(labelMatch[1], pc);
        line = labelMatch[2];
      }
      if (line === '') return;
      const constMatch = /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+)$/.exec(line);
      if (constMatch) {
        const v = value(constMatch[2]);
        if (v === null) fail('a constant is defined from names defined later');
        labels.set(constMatch[1], v!);
        return;
      }
      const [word, ...rest] = line.split(/\s+/);
      const operand = rest.join(' ');
      const args = () => operand.split(',').map((a) => a.trim());
      const known = (e: string) => value(e) ?? 0;
      switch (word.toLowerCase()) {
        case '.org': pc = known(operand); return;
        case '.byte': for (const a of args()) emit(known(a)); return;
        case '.word': for (const a of args()) { const v = known(a); emit(v); emit(v >> 8); } return;
        case '.fill': { const [n, v] = args(); for (let i = 0; i < known(n); i++) emit(known(v)); return; }
      }
      const name = word.toUpperCase();
      const modes = opcodes[name] ?? fail(`unknown instruction "${word}"`);
      if (modes.blk !== undefined) {
        const parts = args();
        if (parts.length !== 3) fail('a block move has a source, a destination and a length');
        emit(modes.blk);
        for (const a of parts) { const v = known(a); emit(v); emit(v >> 8); }
        return;
      }
      let mode: Mode;
      let expr = '';
      let m: RegExpExecArray | null;
      if (operand === '') mode = modes.imp !== undefined ? 'imp' : 'acc';
      else if (operand.toUpperCase() === 'A') mode = 'acc';
      else if (operand[0] === '#') { mode = 'imm'; expr = operand.slice(1); }
      else if ((m = /^\((.+),\s*[xX]\)$/.exec(operand))) { mode = 'izx'; expr = m[1]; }
      else if ((m = /^\((.+)\),\s*[yY]$/.exec(operand))) { mode = 'izy'; expr = m[1]; }
      else if ((m = /^\((.+)\)$/.exec(operand))) { mode = modes.zpi !== undefined ? 'zpi' : 'ind'; expr = m[1]; }
      else if (modes.rel !== undefined) { mode = 'rel'; expr = operand; }
      else {
        let index = '';
        expr = operand;
        if ((m = /^(.+),\s*([xXyY])$/.exec(operand))) { expr = m[1]; index = m[2].toLowerCase(); }
        const v = value(expr);
        const zp = v !== null && v < 0x100;
        const pick = (z: Mode, a: Mode): Mode => (zp && modes[z] !== undefined ? z : a);
        mode = pass === 2 ? chosen.get(lineNo)! : index === '' ? pick('zp', 'abs') : index === 'x' ? pick('zpx', 'abx') : pick('zpy', 'aby');
        chosen.set(lineNo, mode);
        if (pass === 2 && v !== null && v >= 0x100 && SIZE[mode] === 2) fail('operand does not fit in zero page');
      }
      const code = modes[mode] ?? fail(`"${name}" has no ${mode} mode`);
      const v = expr === '' ? 0 : value(expr);
      const at = pc;
      emit(code);
      if (mode === 'rel') {
        const offset = v === null ? 0 : v - (at + 2);
        if (pass === 2 && (offset < -128 || offset > 127)) fail('branch target is too far');
        emit(offset);
      } else if (SIZE[mode] === 2) emit(v ?? 0);
      else if (SIZE[mode] === 3) { emit(v ?? 0); emit((v ?? 0) >> 8); }
    });
    result = { bytes, labels };
  }
  return result!;
}

// An iNES file: `prg` is a multiple of 16 KiB, `chr` a multiple of 8 KiB (or empty for CHR RAM). The mapper is
// 0 (NROM) unless given. With `submapper`, the header is NES 2.0 and carries the submapper number, and `prgRam` is
// its byte 10 (the PRG RAM sizes).
export function ines(prg: Uint8Array, chr: Uint8Array, options: { vertical?: boolean; mapper?: number; battery?: boolean; submapper?: number; prgRam?: number } = {}): Uint8Array {
  const mapper = options.mapper ?? 0;
  const nes2 = options.submapper !== undefined;
  const prgUnits = prg.length / 16384;
  const chrUnits = chr.length / 8192;
  if (!Number.isInteger(prgUnits) || !Number.isInteger(chrUnits) || prgUnits > (nes2 ? 0xeff : 0xff) || chrUnits > (nes2 ? 0xeff : 0xff)) {
    throw new Error('PRG must be a multiple of 16 KiB and CHR a multiple of 8 KiB, within the header\'s size fields');
  }
  const header = [0x4e, 0x45, 0x53, 0x1a, prgUnits & 0xff, chrUnits & 0xff,
    ((mapper & 0x0f) << 4) | (options.battery ? 2 : 0) | (options.vertical ? 1 : 0), (mapper & 0xf0) | (nes2 ? 0x08 : 0),
    nes2 ? ((options.submapper! & 0x0f) << 4) | ((mapper >> 8) & 0x0f) : 0, nes2 ? ((chrUnits >> 8) << 4) | (prgUnits >> 8) : 0,
    nes2 ? options.prgRam ?? 0 : 0, 0, 0, 0, 0, 0];
  const file = new Uint8Array(16 + prg.length + chr.length);
  file.set(header, 0);
  file.set(prg, 16);
  file.set(chr, 16 + prg.length);
  return file;
}

// The bytes of an assembled program between `from` and `to` (exclusive); unwritten bytes are `fill`.
export function image(a: Assembled, from: number, to: number, fill = 0xff): Uint8Array {
  const out = new Uint8Array(to - from).fill(fill);
  for (const [at, b] of a.bytes) if (at >= from && at < to) out[at - from] = b;
  return out;
}
