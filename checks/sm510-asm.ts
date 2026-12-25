// An assembler for the instructions of machines/sm510 that UGM's own programs use, by MAME's names of them. Beside
// instructions a line may hold `page N`, a label that ends in a colon, and a comment after a semicolon. A page has 63 places, which
// the program counter visits in the order of a shift register, and a program that is longer than its page is refused.

const COMMON: Record<string, number> = {
  LBL: 0x5f, RC: 0x66, SC: 0x67, COMA: 0x0a, TB: 0x51, INCB: 0x64, DECB: 0x6c, TIS: 0x58, WR: 0x62, WS: 0x63,
};
const OWN: Record<string, number>[] = [
  { ATBP: 0x01, ATFC: 0x60, ATR: 0x61, KTA: 0x6a, ATL: 0x59, TAL: 0x5e, TL: 0x70 },
  { ATBP: 0x6035, ATFC: 0x6033, KTA: 0x50, ATL: 0x59, TAL: 0x5e, TL: 0x70, ATX: 0x5c, PRE: 0x61, SME: 0x6031, RME: 0x6030, FAST: 0x6036, PTW: 0x6d },
  { ATBP: 0x6035, ATFC: 0x6033, KTA: 0x50, ATL: 0x59, TAL: 0x5e, TL: 0x70, ATX: 0x5c, PRE: 0x61, SME: 0x6031, RME: 0x6030, FAST: 0x6036, PTW: 0x6d },
  { ATR: 0x01, KTA: 0x6a, TAL: 0x50, TW: 0x5c },
];
// Those whose opcode has the operand in its lowest bits.
const INNER: Record<string, [opcode: number, bits: number]> = { RM: [0x04, 2], SM: [0x0c, 2], EXC: [0x10, 2], EXCI: [0x14, 2], LDA: [0x18, 2], EXCD: [0x1c, 2], TMI: [0x54, 2], LAX: [0x20, 4] };

export function assembleSM510(source: string, model: number): Uint8Array {
  const rom = new Uint8Array(4096);
  const labels = new Map<string, number>();
  const lines = source.split('\n').map((l) => l.replace(/;.*/, '').trim()).filter((l) => l !== '');
  for (const second of [false, true]) {
    let [page, at, used] = [0, 0, 0];
    const put = (byte: number): void => {
      if (used++ === 63) throw new Error(`the page ${page} is full`);
      rom[64 * page + at] = byte;
      at = (((at >> 1) ^ at) & 1 ? 0 : 32) | at >> 1;
    };
    const place = (name: string): number => {
      const v = labels.get(name) ?? (second ? NaN : 64 * page);
      if (Number.isNaN(v)) throw new Error(`no label ${name}`);
      return v;
    };
    for (const line of lines) {
      const [word, operand] = line.split(/\s+/);
      if (word.endsWith(':')) { labels.set(word.slice(0, -1), 64 * page + at); continue; }
      if (word === 'page') { [page, at, used] = [Number(operand), 0, 0]; continue; }
      if (word === 'T') {
        if (place(operand) >> 6 !== page) throw new Error(`${operand} is on another page`);
        put(0x80 | place(operand) & 63);
      } else if (word === 'TL' && word in OWN[model]) { put(0x70 | place(operand) >> 6 & 15); put(place(operand) >> 10 << 6 | place(operand) & 63); }
      else if (word in INNER) {
        const [opcode, bits] = INNER[word];
        if (!(Number(operand) < 2 ** bits)) throw new Error(`${line}: the operand is too large`);
        put(opcode | Number(operand));
      } else {
        const opcode = OWN[model][word] ?? COMMON[word];
        if (opcode === undefined) throw new Error(`${word} is no instruction of the chip ${model}`);
        if (opcode > 255) put(opcode >> 8);
        put(opcode & 255);
        if (word === 'LBL' || word === 'PRE') put(Number(operand));
      }
    }
  }
  return rom;
}
