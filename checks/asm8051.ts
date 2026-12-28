// An assembler for the 8051, for the programs that this project writes, with the syntax of checks/asm8048.ts and the
// mnemonics and operands as Intel writes them: `MOV A, #expr`, `MOV 0x20, R3`, `MOVX @DPTR, A`, `CJNE A, #expr, label`,
// `JB bit, label`. A direct address is an expression, in which the registers with an address have their names; so is a
// bit's, which can also be written as byte.number.

import { assembleWith, type Statement } from './asm8048.ts';

const BYTES: Record<string, number> = {
  P0: 0x80, SP: 0x81, DPL: 0x82, DPH: 0x83, PCON: 0x87, TCON: 0x88, TMOD: 0x89, TL0: 0x8a, TL1: 0x8b, TH0: 0x8c, TH1: 0x8d, P1: 0x90,
  SCON: 0x98, SBUF: 0x99, P2: 0xa0, IE: 0xa8, P3: 0xb0, IP: 0xb8, PSW: 0xd0, ACC: 0xe0, B: 0xf0,
};
const BITS: Record<string, number> = {
  IT0: 0x88, IE0: 0x89, IT1: 0x8a, IE1: 0x8b, TR0: 0x8c, TF0: 0x8d, TR1: 0x8e, TF1: 0x8f, EX0: 0xa8, ET0: 0xa9, EX1: 0xaa, ET1: 0xab, ES: 0xac, EA: 0xaf, PX0: 0xb8, PT0: 0xb9, PX1: 0xba, PT1: 0xbb, PS: 0xbc,
};

// The instructions by how they are written: # a byte, ## two, d a direct address, b a bit's, /b the bit's opposite, r a jump of 127 bytes
// at most, a one to an address of 11 bits, l one of 16.
const FORMS = new Map<string, number>();
const form = (text: string, opcode: number): void => { FORMS.set(text, opcode); };
const OPERANDS: [string, number][] = [['d', 5], ['@R0', 6], ['@R1', 7], ...Array.from({ length: 8 }, (_, k): [string, number] => [`R${k}`, 8 + k])];
for (const [name, row] of [['ADD', 2], ['ADDC', 3], ['ORL', 4], ['ANL', 5], ['XRL', 6], ['SUBB', 9]] as const) {
  for (const [text, column] of [['#', 4] as [string, number], ...OPERANDS]) form(`${name} A,${text}`, row << 4 | column);
}
for (const [text, column] of OPERANDS) {
  form(`INC ${text}`, column);
  form(`DEC ${text}`, 0x10 | column);
  form(`MOV ${text},#`, 0x70 | column);
  form(`MOV d,${text}`, 0x80 | column);
  if (column > 5) { form(`MOV ${text},d`, 0xa0 | column); form(`CJNE ${text},#,r`, 0xb0 | column); }
  form(`XCH A,${text}`, 0xc0 | column);
  form(`MOV A,${text}`, 0xe0 | column);
  form(`MOV ${text},A`, 0xf0 | column);
  if (column === 5 || column > 7) form(`DJNZ ${text},r`, 0xd0 | column);
}
for (const [text, opcode] of Object.entries({
  'NOP': 0x00, 'AJMP a': 0x01, 'LJMP l': 0x02, 'RR A': 0x03, 'INC A': 0x04, 'JBC b,r': 0x10, 'ACALL a': 0x11, 'LCALL l': 0x12, 'RRC A': 0x13, 'DEC A': 0x14,
  'JB b,r': 0x20, 'RET': 0x22, 'RL A': 0x23, 'JNB b,r': 0x30, 'RETI': 0x32, 'RLC A': 0x33, 'JC r': 0x40, 'ORL d,A': 0x42, 'ORL d,#': 0x43, 'JNC r': 0x50,
  'ANL d,A': 0x52, 'ANL d,#': 0x53, 'JZ r': 0x60, 'XRL d,A': 0x62, 'XRL d,#': 0x63, 'JNZ r': 0x70, 'ORL C,b': 0x72, 'JMP @A+DPTR': 0x73, 'MOV A,#': 0x74,
  'SJMP r': 0x80, 'ANL C,b': 0x82, 'MOVC A,@A+PC': 0x83, 'DIV AB': 0x84, 'MOV d,d': 0x85, 'MOV DPTR,##': 0x90, 'MOV b,C': 0x92, 'MOVC A,@A+DPTR': 0x93,
  'ORL C,/b': 0xa0, 'MOV C,b': 0xa2, 'INC DPTR': 0xa3, 'MUL AB': 0xa4, 'ANL C,/b': 0xb0, 'CPL b': 0xb2, 'CPL C': 0xb3, 'CJNE A,#,r': 0xb4, 'CJNE A,d,r': 0xb5,
  'PUSH d': 0xc0, 'CLR b': 0xc2, 'CLR C': 0xc3, 'SWAP A': 0xc4, 'POP d': 0xd0, 'SETB b': 0xd2, 'SETB C': 0xd3, 'DA A': 0xd4, 'XCHD A,@R0': 0xd6, 'XCHD A,@R1': 0xd7,
  'MOVX A,@DPTR': 0xe0, 'MOVX A,@R0': 0xe2, 'MOVX A,@R1': 0xe3, 'CLR A': 0xe4, 'MOVX @DPTR,A': 0xf0, 'MOVX @R0,A': 0xf2, 'MOVX @R1,A': 0xf3, 'CPL A': 0xf4,
})) form(text, opcode);
const FIXED = new Set(['A', 'C', 'AB', 'DPTR', '@DPTR', '@A+DPTR', '@A+PC', ...OPERANDS.slice(1).map(([text]) => text)]);

function instruction({ name, operands, at, pass, put, value, fail }: Statement): void {
  const kinds = operands.map((x) => (FIXED.has(x.toUpperCase()) ? [x.toUpperCase()] : x.startsWith('#') ? ['#', '##'] : x.startsWith('/') ? ['/b'] : ['d', 'b', 'r', 'a', 'l']));
  const ways = kinds.reduce<string[][]>((all, some) => all.flatMap((way) => some.map((k) => [...way, k])), [[]]);
  const way = ways.find((w) => FORMS.has([name, w.join(',')].filter((x) => x).join(' ')));
  if (!way) throw fail('no such instruction');
  let opcode = FORMS.get([name, way.join(',')].filter((x) => x).join(' '))!;
  const place = (text: string): number => {
    const known = BYTES[text.trim().toUpperCase()];
    return known ?? value(text) & 0xff;
  };
  const size = 1 + way.reduce((n, k) => n + ({ '#': 1, '##': 2, d: 1, b: 1, '/b': 1, r: 1, a: 1, l: 2 }[k] ?? 0), 0);
  let bytes = way.flatMap((k, i): number[] => {
    const text = operands[i].replace(/^[#/]/, '');
    if (k === '#') return [value(text) & 0xff];
    if (k === '##') return [(value(text) >> 8) & 0xff, value(text) & 0xff];
    if (k === 'd') return [place(text)];
    if (k === 'b' || k === '/b') {
      const [byte, bit] = text.split('.');
      if (bit === undefined) return [BITS[text.toUpperCase()] ?? value(text) & 0xff];
      const base = place(byte);
      return [(base >= 0x80 ? base : (base - 0x20) << 3) + Number(bit)];
    }
    if (k === 'r') {
      const by = value(text) - (at + size);
      if (pass === 2 && (by < -128 || by > 127)) throw fail(`${by} bytes are too far`);
      return [by & 0xff];
    }
    if (k === 'l') return [(value(text) >> 8) & 0xff, value(text) & 0xff];
    if (k === 'a') {
      const to = value(text);
      if (pass === 2 && to >> 11 !== (at + 2) >> 11) throw fail(`${to} is in another part of 2,048 bytes than ${at + 2}`);
      opcode |= (to >> 3) & 0xe0;
      return [to & 0xff];
    }
    return [];
  });
  if (way.join() === 'd,d') bytes = [bytes[1], bytes[0]]; // the only one whose source comes first
  put(opcode, ...bytes);
}

export const assemble8051 = (source: string, length: number): Uint8Array => assembleWith(instruction, source, length);
