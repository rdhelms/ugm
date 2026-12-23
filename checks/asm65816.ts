// A two-pass 65C816 assembler, for the test programs that this project writes for the SNES. It takes the instruction
// set of the W65C816S data sheet (Western Design Center).
//
// Syntax, one statement per line; ";" starts a comment:
//   label:                      defines label as the current address (may precede a statement on the same line)
//   NAME = expr                 defines a constant
//   .org expr                   continues at a 24-bit address
//   .a8 .a16 .i8 .i16           the size of later immediate operands: of the accumulator's instructions (ADC AND BIT
//                               CMP EOR LDA ORA SBC) and of the index registers' (CPX CPY LDX LDY)
//   .byte expr, ...   .word expr, ...   .long expr, ...   .fill count, expr
//   mnemonic[.b|.w|.l] [operand]
// Operands: #e, e, e,X, e,Y, (e), (e,X), (e),Y, [e], [e],Y, e,S, (e,S),Y, A, and for MVN and MVP "source,destination"
// (bank numbers). The suffix chooses the operand's width: .b direct page, .w absolute, .l long. Without it, an
// operand whose value is known in the first pass is direct page below $100, absolute below $10000, and long above,
// as far as the instruction has that mode; one known only later is absolute. JMP and JSR take the bank of the
// current address; JML and JSL are long.
// Expressions: numbers ($hex, %binary, decimal), names, "*" alone (the current address), <e (bits 0-7), >e (bits
// 8-15), ^e (bits 16-23), and + - * & | between terms, without parentheses.

type Mode =
  | 'imp' | 'acc' | 'imm' | 'dp' | 'dpx' | 'dpy' | 'abs' | 'abx' | 'aby' | 'long' | 'longx' | 'ind' | 'indx'
  | 'indy' | 'indl' | 'indly' | 'absind' | 'absindx' | 'absindl' | 'sr' | 'sriy' | 'rel' | 'rell' | 'move';

const OPCODES: Record<string, Partial<Record<Mode, number>>> = {};
const op = (name: string, modes: Partial<Record<Mode, number>>) => {
  OPCODES[name] = { ...OPCODES[name], ...modes };
};
// The eight groups of accumulator instructions share a layout.
for (const [name, base] of [['ORA', 0x00], ['AND', 0x20], ['EOR', 0x40], ['ADC', 0x60], ['STA', 0x80], ['LDA', 0xa0], ['CMP', 0xc0], ['SBC', 0xe0]] as const) {
  const m: Partial<Record<Mode, number>> = {
    indx: base + 0x01, sr: base + 0x03, dp: base + 0x05, indl: base + 0x07, abs: base + 0x0d, long: base + 0x0f,
    indy: base + 0x11, ind: base + 0x12, sriy: base + 0x13, dpx: base + 0x15, indly: base + 0x17, aby: base + 0x19,
    abx: base + 0x1d, longx: base + 0x1f,
  };
  if (name !== 'STA') m.imm = base + 0x09;
  op(name, m);
}
for (const [name, base] of [['ASL', 0x00], ['ROL', 0x20], ['LSR', 0x40], ['ROR', 0x60]] as const) {
  op(name, { acc: base + 0x0a, dp: base + 0x06, abs: base + 0x0e, dpx: base + 0x16, abx: base + 0x1e });
}
op('INC', { acc: 0x1a, dp: 0xe6, abs: 0xee, dpx: 0xf6, abx: 0xfe });
op('DEC', { acc: 0x3a, dp: 0xc6, abs: 0xce, dpx: 0xd6, abx: 0xde });
op('LDX', { imm: 0xa2, dp: 0xa6, abs: 0xae, dpy: 0xb6, aby: 0xbe });
op('LDY', { imm: 0xa0, dp: 0xa4, abs: 0xac, dpx: 0xb4, abx: 0xbc });
op('STX', { dp: 0x86, abs: 0x8e, dpy: 0x96 });
op('STY', { dp: 0x84, abs: 0x8c, dpx: 0x94 });
op('STZ', { dp: 0x64, dpx: 0x74, abs: 0x9c, abx: 0x9e });
op('CPX', { imm: 0xe0, dp: 0xe4, abs: 0xec });
op('CPY', { imm: 0xc0, dp: 0xc4, abs: 0xcc });
op('BIT', { imm: 0x89, dp: 0x24, abs: 0x2c, dpx: 0x34, abx: 0x3c });
op('TSB', { dp: 0x04, abs: 0x0c });
op('TRB', { dp: 0x14, abs: 0x1c });
op('JMP', { abs: 0x4c, absind: 0x6c, absindx: 0x7c, long: 0x5c, absindl: 0xdc });
op('JML', { long: 0x5c, absindl: 0xdc });
op('JSR', { abs: 0x20, absindx: 0xfc, long: 0x22 });
op('JSL', { long: 0x22 });
op('PEA', { abs: 0xf4 });
op('PEI', { ind: 0xd4 }); // PEI (d)
op('PER', { rell: 0x62 });
op('BRL', { rell: 0x82 });
op('MVP', { move: 0x44 });
op('MVN', { move: 0x54 });
op('REP', { imm: 0xc2 });
op('SEP', { imm: 0xe2 });
op('BRK', { imp: 0x00, imm: 0x00 });
op('COP', { imm: 0x02 });
op('WDM', { imp: 0x42, imm: 0x42 });
for (const [name, code] of [['BPL', 0x10], ['BMI', 0x30], ['BVC', 0x50], ['BVS', 0x70], ['BRA', 0x80], ['BCC', 0x90], ['BCS', 0xb0], ['BNE', 0xd0], ['BEQ', 0xf0]] as const) {
  op(name, { rel: code });
}
for (const [name, code] of [
  ['PHP', 0x08], ['PHD', 0x0b], ['CLC', 0x18], ['TCS', 0x1b], ['PLP', 0x28], ['PLD', 0x2b], ['SEC', 0x38], ['TSC', 0x3b],
  ['RTI', 0x40], ['PHA', 0x48], ['PHK', 0x4b], ['CLI', 0x58], ['PHY', 0x5a], ['TCD', 0x5b], ['RTS', 0x60], ['PLA', 0x68],
  ['RTL', 0x6b], ['SEI', 0x78], ['PLY', 0x7a], ['TDC', 0x7b], ['DEY', 0x88], ['TXA', 0x8a], ['PHB', 0x8b], ['TYA', 0x98],
  ['TXS', 0x9a], ['TXY', 0x9b], ['TAY', 0xa8], ['TAX', 0xaa], ['PLB', 0xab], ['CLV', 0xb8], ['TSX', 0xba], ['TYX', 0xbb],
  ['INY', 0xc8], ['DEX', 0xca], ['WAI', 0xcb], ['CLD', 0xd8], ['PHX', 0xda], ['STP', 0xdb], ['INX', 0xe8], ['NOP', 0xea],
  ['XBA', 0xeb], ['SED', 0xf8], ['PLX', 0xfa], ['XCE', 0xfb],
] as const) {
  op(name, { imp: code });
}

// Operand bytes by mode (immediates: by the register's size).
const SIZE: Record<Exclude<Mode, 'imm'>, number> = {
  imp: 0, acc: 0, dp: 1, dpx: 1, dpy: 1, ind: 1, indx: 1, indy: 1, indl: 1, indly: 1, sr: 1, sriy: 1, rel: 1,
  abs: 2, abx: 2, aby: 2, absind: 2, absindx: 2, absindl: 2, rell: 2, move: 2, long: 3, longx: 3,
};
const ACCUMULATOR = new Set(['ADC', 'AND', 'BIT', 'CMP', 'EOR', 'LDA', 'ORA', 'SBC']);
const INDEX = new Set(['CPX', 'CPY', 'LDX', 'LDY']);

export type Assembled65816 = { bytes: Map<number, number>; labels: Map<string, number> };

// Assembles `source`; returns every byte written, by 24-bit address, and every label.
export function assemble65816(source: string): Assembled65816 {
  const labels = new Map<string, number>();
  let result: Assembled65816 | null = null;
  const chosen = new Map<number, Mode>(); // the mode chosen for each line in pass 1
  for (const pass of [1, 2]) {
    const bytes = new Map<number, number>();
    let pc = 0;
    let a16 = false;
    let i16 = false;
    const emit = (b: number) => {
      bytes.set(pc, b & 0xff);
      pc = (pc + 1) & 0xffffff;
    };
    const emitN = (v: number, n: number) => {
      for (let k = 0; k < n; k++) emit(v >> (8 * k));
    };
    source.split('\n').forEach((raw, lineNo) => {
      const fail = (msg: string): never => {
        throw new Error(`line ${lineNo + 1}: ${msg}: ${raw.trim()}`);
      };
      // The value of an expression; in pass 1 a name not yet defined gives null.
      const value = (text: string): number | null => {
        const t0 = text.replace(/\s+/g, '');
        if (t0 === '*') return pc;
        const tokens = t0.match(/[<>^]?(\$[0-9a-fA-F]+|%[01]+|\d+|[A-Za-z_][A-Za-z0-9_]*)|[-+*&|]/g);
        if (!tokens || tokens.join('') !== t0) fail(`cannot read expression "${text}"`);
        let total = 0;
        let pending = '+';
        let unknown = false;
        for (const tok of tokens!) {
          if ('+-*&|'.includes(tok)) { pending = tok; continue; }
          let t = tok;
          let part = '';
          if ('<>^'.includes(t[0])) { part = t[0]; t = t.slice(1); }
          let n: number;
          if (t[0] === '$') n = parseInt(t.slice(1), 16);
          else if (t[0] === '%') n = parseInt(t.slice(1), 2);
          else if (/^\d/.test(t)) n = parseInt(t, 10);
          else if (labels.has(t)) n = labels.get(t)!;
          else if (pass === 1) { unknown = true; n = 0; }
          else return fail(`unknown name "${t}"`);
          if (part === '<') n &= 0xff;
          if (part === '>') n = (n >> 8) & 0xff;
          if (part === '^') n = (n >> 16) & 0xff;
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
      const operand = rest.join(' ').trim();
      const args = () => operand.split(',').map((a) => a.trim());
      const known = (e: string) => value(e) ?? 0;
      switch (word.toLowerCase()) {
        case '.org': pc = known(operand) & 0xffffff; return;
        case '.a8': a16 = false; return;
        case '.a16': a16 = true; return;
        case '.i8': i16 = false; return;
        case '.i16': i16 = true; return;
        case '.byte': for (const a of args()) emit(known(a)); return;
        case '.word': for (const a of args()) emitN(known(a), 2); return;
        case '.long': for (const a of args()) emitN(known(a), 3); return;
        case '.fill': { const [n, v] = args(); for (let k = 0; k < known(n); k++) emit(known(v)); return; }
      }
      const [base, suffix = ''] = word.toUpperCase().split('.');
      if (!['', 'B', 'W', 'L'].includes(suffix)) fail(`unknown width ".${suffix.toLowerCase()}"`);
      const modes = OPCODES[base] ?? fail(`unknown instruction "${word}"`);
      let mode: Mode;
      let expr = '';
      let expr2 = '';
      let m: RegExpExecArray | null;
      // Picks direct page, absolute or long by the suffix, or else by the value.
      const width = (dp: Mode | null, abs: Mode | null, long: Mode | null, e: string): Mode => {
        if (pass === 2) return chosen.get(lineNo)!;
        const v = value(e);
        const can = (x: Mode | null): x is Mode => x !== null && modes[x] !== undefined;
        let pick: Mode | null = null;
        if (suffix === 'B') pick = dp;
        else if (suffix === 'W') pick = abs;
        else if (suffix === 'L') pick = long;
        else if (v !== null && v < 0x100 && can(dp)) pick = dp;
        else if ((v === null || v < 0x10000 || ((base === 'JMP' || base === 'JSR') && ((v ^ pc) & 0xff0000) === 0)) && can(abs)) pick = abs;
        else if (can(long)) pick = long;
        else pick = can(abs) ? abs : dp;
        if (!can(pick)) fail(`"${base}" has no such mode`);
        return pick!;
      };
      if (operand === '') mode = modes.imp !== undefined ? 'imp' : 'acc';
      else if (operand.toUpperCase() === 'A' && modes.acc !== undefined) mode = 'acc';
      else if (operand[0] === '#') { mode = 'imm'; expr = operand.slice(1); }
      else if (modes.move !== undefined) { mode = 'move'; [expr, expr2] = args(); }
      else if (modes.rel !== undefined) { mode = 'rel'; expr = operand; }
      else if (modes.rell !== undefined) { mode = 'rell'; expr = operand; }
      else if ((m = /^\((.+),\s*[sS]\),\s*[yY]$/.exec(operand))) { mode = 'sriy'; expr = m[1]; }
      else if ((m = /^\((.+),\s*[xX]\)$/.exec(operand))) { expr = m[1]; mode = width('indx', 'absindx', null, expr); }
      else if ((m = /^\((.+)\),\s*[yY]$/.exec(operand))) { mode = 'indy'; expr = m[1]; }
      else if ((m = /^\((.+)\)$/.exec(operand))) { expr = m[1]; mode = width('ind', 'absind', null, expr); }
      else if ((m = /^\[(.+)\],\s*[yY]$/.exec(operand))) { mode = 'indly'; expr = m[1]; }
      else if ((m = /^\[(.+)\]$/.exec(operand))) { expr = m[1]; mode = width('indl', 'absindl', null, expr); }
      else if ((m = /^(.+),\s*[sS]$/.exec(operand))) { mode = 'sr'; expr = m[1]; }
      else if ((m = /^(.+),\s*[xX]$/.exec(operand))) { expr = m[1]; mode = width('dpx', 'abx', 'longx', expr); }
      else if ((m = /^(.+),\s*[yY]$/.exec(operand))) { expr = m[1]; mode = width('dpy', 'aby', null, expr); }
      else { expr = operand; mode = width('dp', 'abs', 'long', expr); }
      chosen.set(lineNo, mode);
      const code = modes[mode] ?? fail(`"${base}" has no ${mode} mode`);
      const v = expr === '' ? 0 : value(expr) ?? 0;
      const at = pc;
      emit(code);
      if (mode === 'imm') {
        const n = ACCUMULATOR.has(base) ? (a16 ? 2 : 1) : INDEX.has(base) ? (i16 ? 2 : 1) : 1;
        emitN(v, n);
      } else if (mode === 'rel') {
        const offset = v - (at + 2);
        if (pass === 2 && (offset < -128 || offset > 127 || ((v ^ at) & 0xff0000) !== 0)) fail('branch target is too far');
        emit(offset);
      } else if (mode === 'rell') {
        emitN(v - (at + 3), 2);
      } else if (mode === 'move') {
        emit(known(expr2)); // the destination bank comes first
        emit(v);
      } else {
        if (pass === 2 && SIZE[mode] === 1 && (v < 0 || v > 0xff)) fail('operand does not fit in one byte');
        if (pass === 2 && SIZE[mode] === 2 && (base === 'JMP' || base === 'JSR') && (mode === 'abs' || mode === 'absindx') && ((v ^ at) & 0xff0000) !== 0 && v > 0xffff) {
          fail('JMP and JSR stay in the current bank');
        }
        emitN(v, SIZE[mode]);
      }
    });
    result = { bytes, labels };
  }
  return result!;
}

// The layouts of a cartridge's ROM: each gives the image's offset of the byte at a 24-bit address where the ROM
// answers, or undefined where the layout has none.
// - lorom: 32 KiB a bank, at 8000-FFFF.
// - hirom: 64 KiB a bank, at 0000-FFFF of banks 40-7D and C0-FF, and its upper half at 8000-FFFF of 00-3F and 80-BF.
// - exlorom, exhirom: the same with the first 4 MiB in banks 80-FF and the rest in banks 00-7D.
export type Layout = 'lorom' | 'hirom' | 'exlorom' | 'exhirom';
export function romOffset(layout: Layout, at: number): number | undefined {
  const bank = at >> 16;
  const low = at & 0xffff;
  if (bank === 0x7e || bank === 0x7f) return undefined;
  const rest = layout.startsWith('ex') && bank < 0x80 ? 0x400000 : 0;
  if (layout.endsWith('lorom')) return low < 0x8000 ? undefined : rest + ((bank & 0x7f) << 15) + (low & 0x7fff);
  return low < 0x8000 && (bank & 0x40) === 0 ? undefined : rest + ((bank & 0x3f) << 16) + low;
}

// A cartridge image in a layout from an assembled program: whole banks, to the last bank written. Unwritten bytes are
// 0xFF.
export function cartridgeImage(a: Assembled65816, layout: Layout): Uint8Array {
  const placed: [number, number][] = [];
  let last = 0;
  for (const [at, b] of a.bytes) {
    const o = romOffset(layout, at);
    if (o === undefined) throw new Error(`byte at $${at.toString(16)} is outside the cartridge's ROM`);
    placed.push([o, b]);
    last = Math.max(last, o);
  }
  const bank = layout.endsWith('lorom') ? 0x8000 : 0x10000;
  const out = new Uint8Array(Math.ceil((last + 1) / bank) * bank).fill(0xff);
  for (const [o, b] of placed) out[o] = b;
  return out;
}
