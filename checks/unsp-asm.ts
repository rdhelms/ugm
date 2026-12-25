// An assembler for the instructions of machines/unsp that UGM's own programs use, written as Sunplus writes them: `r1 = 5`, `r1 += r2`,
// `r1 = [0x2810]`, `[r2++] = r1`, `r1 = r1 lsr 4`, `cmp r1, 5`, `jne label`, `call label`, `push r1, r4`, `retf`. `D:[r2]` is in the data segment. Beside
// instructions a line may hold `at N`, from where on the program goes on, `.dw` with words, a label that ends in a colon, and a comment after a semicolon.
// A value is a number, a label, or `label >> 16`, the label's segment.

const REGISTERS = ['sp', 'r1', 'r2', 'r3', 'r4', 'bp', 'sr', 'pc'];
const SIGNS: Record<string, number> = { '+=': 0, '-=': 2, '^=': 8, '=': 9, '|=': 10, '&=': 11 };
const JUMPS = ['jb', 'jae', 'jge', 'jl', 'jne', 'je', 'jpl', 'jmi', 'jbe', 'ja', 'jle', 'jg', 'jvc', 'jvs', 'jmp'];
const SHIFTS: Record<string, number> = { asr: 0x120, lsl: 0x140, lsr: 0x160, rol: 0x180, ror: 0x1a0 };
const PLAIN: Record<string, number> = { retf: 0x9a90, reti: 0x9a98, 'int off': 0xf140, 'int irq': 0xf141, nop: 0xf165 };

export function assembleUnsp(source: string, words: number): Uint16Array {
  const labels = new Map<string, number>();
  const out = new Uint16Array(words);
  const lines = source.split('\n').map((l) => l.replace(/;.*/, '').trim()).filter((l) => l !== '');
  for (const second of [false, true]) {
    let at = 0;
    const value = (t: string): number => {
      const high = /^(.*?)\s*>>\s*16$/.exec(t);
      if (high) return value(high[1]!) >>> 16;
      const n = /^-?(0x[0-9a-f]+|\d+)$/i.test(t) ? Number(t.replace('-', '')) * (t.startsWith('-') ? -1 : 1) : labels.get(t);
      if (n === undefined && second) throw new Error(`no label ${t}`);
      return n ?? 0;
    };
    const push = (...v: number[]): void => { for (const w of v) out[at++] = w; };
    const register = (t: string): number => {
      const n = REGISTERS.indexOf(t);
      if (n < 0) throw new Error(`${t} is no register`);
      return n;
    };
    // The bits of an operand [r] in any of its ways, or null.
    const behind = (t: string): number | null => {
      const m = /^(D:)?\[(\+\+)?(\w+)(\+\+|--)?\]$/.exec(t);
      if (!m || !REGISTERS.includes(m[3]!)) return null;
      return 3 << 6 | (m[1] ? 4 << 3 : 0) | (m[2] ? 3 : m[4] === '++' ? 2 : m[4] === '--' ? 1 : 0) << 3 | register(m[3]!);
    };
    const work = (kind: number, rd: number, t: string): void => {
      const shift = /^(\w+) (asr|lsl|lsr|rol|ror) ([1-4])$/.exec(t);
      const place = behind(t);
      if (shift) push(kind << 12 | rd << 9 | SHIFTS[shift[2]!]! | (Number(shift[3]) - 1) << 3 | register(shift[1]!));
      else if (place !== null) push(kind << 12 | rd << 9 | place);
      else if (t.startsWith('[')) push(kind << 12 | rd << 9 | 4 << 6 | 2 << 3 | rd, value(t.slice(1, -1)));
      else if (REGISTERS.includes(t)) push(kind << 12 | rd << 9 | 4 << 6 | register(t));
      else push(kind << 12 | rd << 9 | 4 << 6 | 1 << 3 | rd, value(t));
    };
    for (const line of lines) {
      const [word, ...others] = line.split(/\s+/) as [string, ...string[]];
      const rest = others.join(' ');
      if (word.endsWith(':')) labels.set(word.slice(0, -1), at);
      else if (word === 'at') {
        if (at > value(rest)) throw new Error(`the program is past ${rest}`);
        at = value(rest);
      } else if (word === '.dw') push(...rest.split(',').map((t) => value(t.trim())));
      else if (line in PLAIN) push(PLAIN[line]!);
      else if (JUMPS.includes(word)) {
        const far = value(rest) - at - 1;
        if (second && Math.abs(far) > 63) throw new Error(`${rest} is too far for ${word}`);
        push(JUMPS.indexOf(word) << 12 | 7 << 9 | (far < 0 ? 1 << 6 : 0) | Math.abs(far) & 63);
      } else if (word === 'call' || word === 'goto') push((word === 'call' ? 0xf040 : 0xfe80) | value(rest) >>> 16, value(rest));
      else if (word === 'cmp' || word === 'test') {
        const [a, b] = rest.split(/,\s*/) as [string, string];
        work(word === 'cmp' ? 4 : 12, register(a), b);
      } else if (word === 'push' || word === 'pop') {
        const [a, b] = rest.split(/,\s*/).map(register) as [number, number];
        push(word === 'push' ? 0xd000 | b << 9 | 2 << 6 | b - a + 1 << 3 : 0x9000 | a - 1 << 9 | 2 << 6 | b - a + 1 << 3);
      } else {
        const m = /^(.+?) (\S?=) (.+)$/.exec(line);
        if (!m || !(m[2]! in SIGNS)) throw new Error(`${line} is no instruction`);
        const place = behind(m[1]!);
        if (place !== null) push(0xd000 | register(m[3]!) << 9 | place);
        else if (m[1]!.startsWith('[')) push(0xd000 | register(m[3]!) << 9 | 4 << 6 | 3 << 3 | register(m[3]!), value(m[1]!.slice(1, -1)));
        else work(SIGNS[m[2]!]!, register(m[1]!), m[3]!);
      }
    }
  }
  return out;
}
