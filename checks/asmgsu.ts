// An assembler for the Super FX (machines/gsu), for the test programs that checks build. It takes Argonaut's mnemonics
// one to a line, with `label:` lines and `;` comments: registers as r0 to r15, numbers in decimal or as $hex, a memory
// operand in parentheses, a label where an address is taken. A prefix that an instruction needs (ALT1, ALT2, ALT3) is
// assembled with it; TO, FROM and WITH are written as they are.

const PLAIN: Record<string, number[]> = {
  stop: [0x00], nop: [0x01], cache: [0x02], lsr: [0x03], rol: [0x04], loop: [0x3c], alt1: [0x3d], alt2: [0x3e], alt3: [0x3f],
  plot: [0x4c], rpix: [0x3d, 0x4c], swap: [0x4d], color: [0x4e], cmode: [0x3d, 0x4e], not: [0x4f], merge: [0x70], sbk: [0x90],
  sex: [0x95], asr: [0x96], div2: [0x3d, 0x96], ror: [0x97], lob: [0x9e], fmult: [0x9f], lmult: [0x3d, 0x9f], hib: [0xc0],
  getc: [0xdf], ramb: [0x3e, 0xdf], romb: [0x3f, 0xdf], getb: [0xef], getbh: [0x3d, 0xef], getbl: [0x3e, 0xef], getbs: [0x3f, 0xef],
};
const BRANCH = ['bra', 'blt', 'bge', 'bne', 'beq', 'bpl', 'bmi', 'bcc', 'bcs', 'bvc', 'bvs']; // from 05
const REGISTER: Record<string, number[]> = {
  to: [0x10], with: [0x20], jmp: [0x90], ljmp: [0x3d, 0x90], from: [0xb0], inc: [0xd0], dec: [0xe0],
};
// The prefixes of an operation with a register, and of the same with a number.
const EITHER: Record<string, { op: number; register?: number[]; number?: number[] }> = {
  add: { op: 0x50, register: [], number: [0x3e] }, adc: { op: 0x50, register: [0x3d], number: [0x3f] },
  sub: { op: 0x60, register: [], number: [0x3e] }, sbc: { op: 0x60, register: [0x3d] }, cmp: { op: 0x60, register: [0x3f] },
  and: { op: 0x70, register: [], number: [0x3e] }, bic: { op: 0x70, register: [0x3d], number: [0x3f] },
  mult: { op: 0x80, register: [], number: [0x3e] }, umult: { op: 0x80, register: [0x3d], number: [0x3f] },
  or: { op: 0xc0, register: [], number: [0x3e] }, xor: { op: 0xc0, register: [0x3d], number: [0x3f] },
  link: { op: 0x90, number: [] },
};

export function assembleGsu(source: string, origin: number): number[] {
  const labels = new Map<string, number>();
  let bytes: number[] = [];
  for (const pass of [1, 2]) {
    bytes = [];
    for (const line of source.split('\n')) {
      const text = line.replace(/;.*/, '').trim();
      if (text === '') continue;
      const label = /^(\w+):$/.exec(text);
      if (label) { labels.set(label[1], origin + bytes.length); continue; }
      const [, name, rest] = /^(\w+)\s*(.*)$/.exec(text)!;
      const args = rest === '' ? [] : rest.split(',').map((a) => a.trim());
      const fail = (): never => { throw new Error(`the Super FX assembler does not know "${text}"`); };
      const reg = (a: string): number => { const m = /^r(\d+)$/.exec(a); return m && Number(m[1]) < 16 ? Number(m[1]) : fail(); };
      const num = (a: string): number => {
        const t = a.replace('#', '');
        if (/^\$[0-9a-f]+$/i.test(t)) return parseInt(t.slice(1), 16);
        if (/^-?\d+$/.test(t)) return Number(t);
        return labels.get(t) ?? (pass === 1 ? 0 : fail());
      };
      const word = (n: number): number[] => [n & 0xff, (n >> 8) & 0xff];
      const inner = (a: string): string => /^\((.*)\)$/.exec(a)?.[1] ?? fail();
      if (PLAIN[name]) bytes.push(...PLAIN[name]);
      else if (REGISTER[name]) { const r = reg(args[0]); bytes.push(...REGISTER[name].slice(0, -1), REGISTER[name].at(-1)! | r); }
      else if (EITHER[name]) {
        const e = EITHER[name];
        const isRegister = /^r\d+$/.test(args[0]);
        bytes.push(...((isRegister ? e.register : e.number) ?? fail()), e.op | (isRegister ? reg(args[0]) : num(args[0]) & 15));
      } else if (BRANCH.includes(name)) bytes.push(5 + BRANCH.indexOf(name), (num(args[0]) - (origin + bytes.length + 2)) & 0xff);
      else if (name === 'move') bytes.push(0x20 | reg(args[1]), 0x10 | reg(args[0]));
      else if (name === 'moves') bytes.push(0x20 | reg(args[0]), 0xb0 | reg(args[1]));
      else if (name === 'ibt') bytes.push(0xa0 | reg(args[0]), num(args[1]) & 0xff);
      else if (name === 'iwt') bytes.push(0xf0 | reg(args[0]), ...word(num(args[1])));
      else if (name === 'lms') bytes.push(0x3d, 0xa0 | reg(args[0]), num(inner(args[1])) >> 1);
      else if (name === 'sms') bytes.push(0x3e, 0xa0 | reg(args[1]), num(inner(args[0])) >> 1);
      else if (name === 'lm') bytes.push(0x3d, 0xf0 | reg(args[0]), ...word(num(inner(args[1]))));
      else if (name === 'sm') bytes.push(0x3e, 0xf0 | reg(args[1]), ...word(num(inner(args[0]))));
      else if (name === 'ldw') bytes.push(0x40 | reg(inner(args[0])));
      else if (name === 'ldb') bytes.push(0x3d, 0x40 | reg(inner(args[0])));
      else if (name === 'stw') bytes.push(0x30 | reg(inner(args[0])));
      else if (name === 'stb') bytes.push(0x3d, 0x30 | reg(inner(args[0])));
      else fail();
    }
  }
  return bytes;
}
