// A small two-pass 8048 assembler for the programs that this project writes.
//
// Syntax, one statement per line, ";" starts a comment:
//   label:                      defines label as the current address (may precede a statement on the same line)
//   NAME = expr                 defines a constant
//   .org expr                   continues at an address
//   .byte expr, ...
//   mnemonic operands           as Intel writes them, for the UPI-41's own instructions too: `MOV A, #expr`, `MOVX @R0, A`, `DJNZ R5, label`, `JMP label`.
//                               A jump that stays in its page of 256 bytes is an error if it leaves it.
// Expressions: numbers ($hex, decimal), names, and + - * & | << >> between terms, from left to right.

// The opcodes, by how they are written: `#` stands for a byte that follows, `page` for a place in the page of that byte,
// and `far` for one of 2,048 places, whose upper bits are in the opcode.
const FORMS = new Map<string, number>();
const form = (text: string, opcode: number): void => { FORMS.set(text, opcode); };
const REGISTERS = ['@R0', '@R1', ...Array.from({ length: 8 }, (_, k) => `R${k}`)];
REGISTERS.forEach((r, k) => {
  const low = k < 2 ? k : 6 + k;
  for (const [name, high] of [['ADD', 6], ['ADDC', 7], ['ORL', 4], ['ANL', 5], ['XRL', 0xd], ['MOV', 0xf], ['XCH', 2]] as const) form(`${name} A,${r}`, (high << 4) | low);
  form(`MOV ${r},A`, 0xa0 | low);
  form(`MOV ${r},#`, 0xb0 | low);
  form(`INC ${r}`, 0x10 | low);
  if (k < 2) { form(`XCHD A,${r}`, 0x30 | low); form(`MOVX A,${r}`, 0x80 | low); form(`MOVX ${r},A`, 0x90 | low); }
  else { form(`DEC ${r}`, 0xc0 | low); form(`DJNZ ${r},page`, 0xe0 | low); }
});
for (let k = 0; k < 8; k++) { form(`JB${k} page`, (k << 5) | 0x12); }
for (let p = 4; p < 8; p++) { form(`MOVD A,P${p}`, 8 + p); form(`MOVD P${p},A`, 0x38 + p); form(`ORLD P${p},A`, 0x88 + p); form(`ANLD P${p},A`, 0x98 + p); }
for (const [text, opcode] of Object.entries({
  'NOP': 0x00, 'OUTL BUS,A': 0x02, 'ADD A,#': 0x03, 'JMP far': 0x04, 'EN I': 0x05, 'DEC A': 0x07, 'INS A,BUS': 0x08, 'IN A,P1': 0x09, 'IN A,P2': 0x0a,
  'ADDC A,#': 0x13, 'CALL far': 0x14, 'DIS I': 0x15, 'JTF page': 0x16, 'INC A': 0x17, 'MOV A,#': 0x23, 'EN TCNTI': 0x25, 'JNT0 page': 0x26, 'CLR A': 0x27,
  'DIS TCNTI': 0x35, 'JT0 page': 0x36, 'CPL A': 0x37, 'OUTL P1,A': 0x39, 'OUTL P2,A': 0x3a, 'MOV A,T': 0x42, 'ORL A,#': 0x43, 'STRT CNT': 0x45, 'JNT1 page': 0x46,
  'SWAP A': 0x47, 'ANL A,#': 0x53, 'STRT T': 0x55, 'JT1 page': 0x56, 'DA A': 0x57, 'MOV T,A': 0x62, 'STOP TCNT': 0x65, 'RRC A': 0x67, 'ENT0 CLK': 0x75, 'JF1 page': 0x76,
  'RR A': 0x77, 'RET': 0x83, 'CLR F0': 0x85, 'JNI page': 0x86, 'ORL BUS,#': 0x88, 'ORL P1,#': 0x89, 'ORL P2,#': 0x8a, 'RETR': 0x93, 'CPL F0': 0x95, 'JNZ page': 0x96, 'CLR C': 0x97,
  'ANL BUS,#': 0x98, 'ANL P1,#': 0x99, 'ANL P2,#': 0x9a, 'MOVP A,@A': 0xa3, 'CLR F1': 0xa5, 'CPL C': 0xa7, 'JMPP @A': 0xb3, 'CPL F1': 0xb5, 'JF0 page': 0xb6, 'SEL RB0': 0xc5,
  'JZ page': 0xc6, 'MOV A,PSW': 0xc7, 'XRL A,#': 0xd3, 'SEL RB1': 0xd5, 'MOV PSW,A': 0xd7, 'MOVP3 A,@A': 0xe3, 'SEL MB0': 0xe5, 'JNC page': 0xe6, 'RL A': 0xe7, 'SEL MB1': 0xf5,
  'JC page': 0xf6, 'RLC A': 0xf7,
  // The UPI-41's own.
  'OUT DBB,A': 0x02, 'IN A,DBB': 0x22, 'JOBF page': 0x86, 'MOV STS,A': 0x90, 'JNIBF page': 0xd6, 'EN DMA': 0xe5, 'EN FLAGS': 0xf5,
})) form(text, opcode);

// What an assembler with this syntax gives its instructions to: `at` is where the instruction starts, and names have their values in pass 2.
export type Statement = { name: string; operands: string[]; at: number; pass: number; put: (...bytes: number[]) => void; value: (e: string) => number; fail: (why: string) => Error };

// The bytes of `source` from address 0 on, `length` of them, 0 where it puts none.
export function assembleWith(instruction: (s: Statement) => void, source: string, length: number): Uint8Array {
  const names = new Map<string, number>();
  let out = new Uint8Array(length);
  for (const pass of [1, 2]) {
    out = new Uint8Array(length);
    let at = 0;
    source.split('\n').forEach((raw, n) => {
      const fail = (why: string): Error => new Error(`line ${n + 1}: ${why}: ${raw.trim()}`);
      const put = (...bytes: number[]): void => {
        for (const b of bytes) {
          if (at >= length) throw fail(`no room at ${at}`);
          out[at++] = b;
        }
      };
      const term = (t: string): number => {
        if (/^\$[0-9a-f]+$/i.test(t)) return parseInt(t.slice(1), 16);
        if (/^\d+$/.test(t)) return Number(t);
        const v = names.get(t);
        if (v === undefined && pass === 2) throw fail(`no ${t}`);
        return v ?? 0;
      };
      const value = (e: string): number => {
        const parts = e.trim().match(/<<|>>|[-+*&|]|\$?\w+/g) ?? [];
        let v = parts[0] === '-' ? 0 : term(parts.shift() ?? '');
        for (let k = 0; k < parts.length; k += 2) {
          const r = term(parts[k + 1] ?? '');
          v = parts[k] === '+' ? v + r : parts[k] === '-' ? v - r : parts[k] === '*' ? v * r : parts[k] === '&' ? v & r : parts[k] === '|' ? v | r : parts[k] === '<<' ? v << r : v >> r;
        }
        return v;
      };
      let line = raw.replace(/;.*/, '').trim();
      const label = /^(\w+):\s*/.exec(line);
      if (label) { names.set(label[1], at); line = line.slice(label[0].length); }
      const constant = /^(\w+)\s*=\s*(.*)$/.exec(line);
      if (constant) { names.set(constant[1], value(constant[2])); return; }
      if (line === '') return;
      const [, word, rest] = /^(\S+)\s*(.*)$/.exec(line)!;
      const name = word.toUpperCase();
      if (name === '.ORG') { at = value(rest); return; }
      if (name === '.BYTE') { put(...rest.split(',').map(value)); return; }
      const operands = rest === '' ? [] : rest.split(',').map((x) => x.trim());
      instruction({ name, operands, at, pass, put, value, fail });
    });
  }
  return out;
}

export const assemble8048 = (source: string, length: number): Uint8Array => assembleWith(({ name, operands, at, pass, put, value, fail }) => {
  const last = operands.at(-1) ?? '';
  const plain = [name, operands.join(',').toUpperCase()].filter((x) => x).join(' ');
  if (FORMS.has(plain)) return put(FORMS.get(plain)!);
  const written = (as: string): number | undefined => FORMS.get(`${name} ${[...operands.slice(0, -1).map((x) => x.toUpperCase()), as].join(',')}`);
  if (last.startsWith('#')) {
    const opcode = written('#');
    if (opcode !== undefined) return put(opcode, value(last.slice(1)) & 0xff);
  }
  const near = written('page');
  if (near !== undefined) {
    const to = value(last);
    if (pass === 2 && to >> 8 !== (at + 1) >> 8) throw fail(`${to} is in another page than ${at + 1}`);
    return put(near, to & 0xff);
  }
  const far = written('far');
  if (far === undefined) throw fail('no such instruction');
  const to = value(last);
  put(far | ((to >> 3) & 0xe0), to & 0xff);
}, source, length);
