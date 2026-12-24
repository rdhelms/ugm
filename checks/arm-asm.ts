// A small two-pass assembler for the 32-bit instructions of the ARM7TDMI, for the programs that this project writes.
//
// Syntax, one statement per line, ";" starts a comment:
//   label:                      defines label as the current address (may precede a statement on the same line)
//   NAME = expr                 defines a constant
//   .org expr                   continues at an address
//   .byte expr, ...  .half expr, ...  .word expr, ...  .align (to the next multiple of 4)
//   .pool                       the constants that `LDR rd, =expr` asked for since the last .pool
//   mnemonic operands           as ARM writes them, without coprocessors: `ADDEQS r0, r1, r2, LSL #3`,
//                               `LDRH r0, [r1, #4]!`, `STMFD sp!, {r0-r3, lr}`, `MSR SPSR, r0`, `SWI 3`; a condition
//                               comes after the whole name: `LDRHNE`
// Expressions: numbers ($hex, decimal), names, and + - * & | << >> between terms, from left to right, in 32 bits.

const CONDITIONS = 'EQ NE CS CC MI PL VS VC HI LS GE LT GT LE AL'.split(' ');
const DATA = 'AND EOR SUB RSB ADD ADC SBC RSC TST TEQ CMP CMN ORR MOV BIC MVN'.split(' '); // opcodes 0 to 15
const SHIFTS = ['LSL', 'LSR', 'ASR', 'ROR'];
const NAMES = ['MRS', 'MSR', 'MUL', 'MLA', 'LDRSB', 'LDRSH', 'LDRH', 'STRH', 'LDRB', 'STRB', 'LDR', 'STR', 'LDMFD', 'LDMIA', 'STMFD', 'STMIA', 'SWI', 'BX', 'BL', 'B'];
const FORMS = new Map<string, { name: string; cond: number; flags: boolean }>();
for (const name of [...NAMES].reverse().concat(DATA)) {
  for (const [cond, c] of [...CONDITIONS, ''].entries()) {
    FORMS.set(name + c, { name, cond: Math.min(cond, 14), flags: false });
    if (DATA.includes(name) || name === 'MUL' || name === 'MLA') FORMS.set(`${name}${c}S`, { name, cond: Math.min(cond, 14), flags: true });
  }
}

// The bytes of `source` from the address `origin` on, `length` of them, 0 where it puts none.
export function assembleArm(source: string, origin: number, length: number): Uint8Array {
  const names = new Map<string, number>();
  let out = new Uint8Array(length);
  for (const pass of [1, 2]) {
    out = new Uint8Array(length);
    let at = origin;
    let pool: { place: number; value: number }[] = [];
    source.split('\n').forEach((raw, n) => {
      const fail = (why: string): Error => new Error(`line ${n + 1}: ${why}: ${raw.trim()}`);
      const put = (value: number, bytes: number, where = at): void => {
        for (let k = 0; k < bytes; k++) {
          const place = where + k - origin;
          if (place < 0 || place >= length) throw fail(`no room at ${at.toString(16)}`);
          out[place] = value >>> (8 * k);
        }
        if (where === at) at += bytes;
      };
      const term = (t: string): number => {
        if (/^\$[0-9a-f]+$/i.test(t)) return parseInt(t.slice(1), 16);
        if (/^\d+$/.test(t)) return Number(t);
        const v = names.get(t);
        if (v === undefined && pass === 2) throw fail(`no ${t}`);
        return v ?? 0;
      };
      const value = (e: string): number => {
        const terms = e.trim().match(/<<|>>|[-+*&|]|\$?\w+/g) ?? [];
        let v = terms[0] === '-' ? 0 : term(terms.shift() ?? '');
        for (let k = 0; k < terms.length; k += 2) {
          const r = term(terms[k + 1] ?? '');
          v = terms[k] === '+' ? v + r : terms[k] === '-' ? v - r : terms[k] === '*' ? v * r : terms[k] === '&' ? v & r : terms[k] === '|' ? v | r : terms[k] === '<<' ? v << r : v >>> r;
        }
        return v;
      };
      const register = (t: string): number => {
        const special = ['sp', 'lr', 'pc'].indexOf(t);
        const k = special >= 0 ? 13 + special : /^r(\d|1[0-5])$/.test(t) ? Number(t.slice(1)) : -1;
        if (k < 0) throw fail(`${t} is no register`);
        return k;
      };
      let text = raw.replace(/;.*/, '').trim();
      const label = text.match(/^(\w+):\s*/);
      if (label) {
        names.set(label[1], at);
        text = text.slice(label[0].length);
      }
      if (text === '') return;
      const constant = text.match(/^(\w+)\s*=\s*(.+)$/);
      if (constant) {
        names.set(constant[1], value(constant[2]));
        return;
      }
      const [, word, rest] = text.match(/^(\S+)\s*(.*)$/)!;
      const list = rest.split(/,(?![^[{]*[\]}])/).map((x) => x.trim()).filter((x) => x !== '');
      if (word === '.org') { at = value(rest); return; }
      if (word === '.align') { at = (at + 3) & ~3; return; }
      if (word === '.byte' || word === '.half' || word === '.word') {
        for (const e of list) put(value(e), { '.byte': 1, '.half': 2, '.word': 4 }[word]);
        return;
      }
      if (word === '.pool') {
        for (const p of pool) {
          const distance = at - p.place - 8;
          if (distance > 4095) throw fail(`the constant of ${p.place.toString(16)} is too far`);
          put((out[p.place - origin] | (out[p.place - origin + 1] << 8) | (out[p.place - origin + 2] << 16) | (out[p.place - origin + 3] << 24)) | distance, 4, p.place);
          put(p.value, 4);
        }
        pool = [];
        return;
      }
      const form = FORMS.get(word);
      if (!form) throw fail(`no instruction ${word}`);
      const { name, flags } = form;
      const emit = (code: number): void => put(((form.cond << 28) | code) >>> 0, 4);
      // Operand 2 of a data instruction: #expr, or a register, shifted or not.
      const operand = (parts: string[]): number => {
        if (parts[0]?.startsWith('#')) {
          const v = value(parts[0].slice(1)) >>> 0;
          for (let turn = 0; turn < 16; turn++) {
            const b = turn === 0 ? v : ((v << (2 * turn)) | (v >>> (32 - 2 * turn))) >>> 0;
            if (b < 256) return (1 << 25) | (turn << 8) | b;
          }
          throw fail(`${parts[0]} cannot be an immediate`);
        }
        const m = register(parts[0] ?? '');
        if (parts[1] === undefined) return m;
        const [kind, by] = parts[1].split(/\s+/);
        const shift = SHIFTS.indexOf(kind) << 5;
        return by.startsWith('#') ? m | shift | ((value(by.slice(1)) & 31) << 7) : m | shift | 16 | (register(by) << 8);
      };
      if (DATA.includes(name)) {
        const op = DATA.indexOf(name);
        const tests = op >= 8 && op <= 11;
        const alone = name === 'MOV' || name === 'MVN';
        const d = tests ? 0 : register(list[0]);
        const first = tests ? register(list[0]) : alone ? 0 : register(list[1]);
        emit((op << 21) | (flags || tests ? 1 << 20 : 0) | (first << 16) | (d << 12) | operand(list.slice(tests || alone ? 1 : 2)));
        return;
      }
      switch (name) {
        case 'B': case 'BL': {
          emit((name === 'BL' ? 0x0b000000 : 0x0a000000) | (((value(rest) - at - 8) >> 2) & 0xffffff));
          return;
        }
        case 'BX': emit(0x012fff10 | register(rest)); return;
        case 'SWI': emit(0x0f000000 | value(rest)); return;
        case 'MRS': emit(0x010f0000 | (list[1] === 'SPSR' ? 1 << 22 : 0) | (register(list[0]) << 12)); return;
        case 'MSR': emit(0x0129f000 | (list[0] === 'SPSR' ? 1 << 22 : 0) | register(list[1])); return;
        case 'MUL': emit(0x90 | (flags ? 1 << 20 : 0) | (register(list[0]) << 16) | (register(list[2]) << 8) | register(list[1])); return;
        case 'MLA': emit(0x00200090 | (flags ? 1 << 20 : 0) | (register(list[0]) << 16) | (register(list[3]) << 12) | (register(list[2]) << 8) | register(list[1])); return;
        case 'LDMFD': case 'LDMIA': case 'STMFD': case 'STMIA': {
          const base = list[0].replace('!', '');
          const [, inside, user] = list[1].match(/^\{(.*)\}(\^?)$/) ?? [];
          let set = 0;
          for (const part of inside.split(',').map((x) => x.trim())) {
            const [from, to] = part.split('-').map(register);
            for (let k = from; k <= (to ?? from); k++) set |= 1 << k;
          }
          emit((name.startsWith('L') ? 0x08100000 : 0x08000000) | (name === 'STMFD' ? 1 << 24 : 1 << 23) | (user ? 1 << 22 : 0) | (list[0].endsWith('!') ? 1 << 21 : 0) | (register(base) << 16) | set);
          return;
        }
        default: { // loads and stores of one register
          const d = register(list[0]) << 12;
          const small = /H|SB/.test(name);
          const load = name.startsWith('L') ? 1 << 20 : 0;
          if (list[1].startsWith('=')) {
            pool.push({ place: at, value: value(list[1].slice(1)) });
            emit(0x059f0000 | d);
            return;
          }
          const place = list[1].match(/^\[([^\]]*)\](!?)$/);
          if (!place) throw fail(`${list[1]} is no place`);
          const inside = place[1].split(',').map((x) => x.trim());
          const after = list.length > 2;
          const [base, ...offset] = after ? [inside[0], ...list.slice(2)] : inside;
          let code = d | load | (register(base) << 16) | (after ? 0 : 1 << 24) | (place[2] ? 1 << 21 : 0);
          const immediate = offset[0] === undefined ? 0 : offset[0].startsWith('#') ? value(offset[0].slice(1)) : null;
          if (immediate === null || immediate >= 0) code |= 1 << 23;
          const size = Math.abs(immediate ?? 0);
          if (size > (small ? 255 : 4095)) throw fail(`${size} is too far`);
          if (small) {
            const kind = name.endsWith('SB') ? 0xd0 : name.endsWith('SH') ? 0xf0 : 0xb0;
            emit(code | kind | (immediate === null ? register(offset[0]) : (1 << 22) | ((size & 0xf0) << 4) | (size & 15)));
          } else {
            emit(code | (1 << 26) | (name.endsWith('B') ? 1 << 22 : 0) | (immediate === null ? (1 << 25) | operand(offset) : size));
          }
        }
      }
    });
    if (pool.length > 0) throw new Error('the last .pool is missing');
  }
  return out;
}
