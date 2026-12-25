// An assembler for the instructions of machines/hmcs40 that UGM's own programs use, by MAME's names of them. Beside instructions
// a line may hold `page N`, a label that ends in a colon, and a comment after a semicolon. A page has 64 places, which the program
// counter visits in the order of a shift register, and a program that is longer than its page is refused.

const PLAIN: Record<string, number> = { SED: 0x090, RED: 0x290, TD: 0x094, TI0: 0x1a3, TI1: 0x1a1, RTN: 0x3a7 };
const WITH_PIN: Record<string, number> = { SEDD: 0x0d0, REDD: 0x2d0, LAR: 0x0c0, LRA: 0x2c0 }; // the number in the lowest bits
const WITH_DIGIT: Record<string, number> = { LAI: 0x070, LYI: 0x150, AI: 0x080 }; // the digit in the lowest bits, the lowest one first
const TO: Record<string, number> = { BR: 0x1c0, CAL: 0x3c0 }; // BR in its page, CAL in the page 0

// The words, two bytes each, the low one first, for a ROM of `words`.
export function assembleHMCS40(source: string, words: number): Uint8Array {
  const rom = new Uint8Array(2 * words);
  const labels = new Map<string, number>();
  const lines = source.split('\n').map((l) => l.replace(/;.*/, '').trim()).filter((l) => l !== '');
  for (const second of [false, true]) {
    let [page, at, used] = [0, 0x3f, 0];
    for (const line of lines) {
      const [word, operand] = line.split(/\s+/);
      if (word.endsWith(':')) { labels.set(word.slice(0, -1), 64 * page + at); continue; }
      if (word === 'page') { [page, at, used] = [Number(operand), 0x3f, 0]; continue; }
      let code = PLAIN[word];
      if (word in WITH_PIN) code = WITH_PIN[word] | Number(operand);
      else if (word in WITH_DIGIT) code = WITH_DIGIT[word] | [0, 1, 2, 3].reduce((all, b) => all | ((Number(operand) >> b) & 1) << (3 - b), 0);
      else if (word in TO) {
        const to = labels.get(operand) ?? (second ? NaN : 64 * (word === 'CAL' ? 0 : page));
        if (to >> 6 !== (word === 'CAL' ? 0 : page) || Number.isNaN(to)) throw new Error(`${line}: no such label there`);
        code = TO[word] | to & 63;
      }
      if (code === undefined) throw new Error(`${line} is no instruction`);
      if (used++ === 64) throw new Error(`the page ${page} is full`);
      rom.set([code & 255, code >> 8], 2 * (64 * page + at));
      at = (at & 31) << 1 | (at === 0x1f ? 1 : at === 0x3f ? 0 : ((at >> 5) ^ (at >> 4) ^ 1) & 1);
    }
  }
  return rom;
}
