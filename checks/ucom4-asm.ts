// An assembler for the instructions of machines/ucom4 that UGM's own programs use, by MAME's names of them. Beside instructions
// a line may hold `at N`, from where on the program goes on, a label that ends in a colon, and a comment after a semicolon.

const PLAIN: Record<string, number> = { NOP: 0x00, TIT: 0x03, OP: 0x0e, INC: 0x0d, IP: 0x32, IA: 0x40, RT: 0x48 };
const WITH_DIGIT: Record<string, number> = { LDZ: 0x80, LI: 0x90 };

export function assembleUCOM4(source: string): Uint8Array {
  const labels = new Map<string, number>();
  let rom: number[] = [];
  for (const second of [false, true]) {
    rom = [];
    for (const line of source.split('\n').map((l) => l.replace(/;.*/, '').trim()).filter((l) => l !== '')) {
      const [word, operand] = line.split(/\s+/);
      if (word.endsWith(':')) { labels.set(word.slice(0, -1), rom.length); continue; }
      if (word === 'at') { if (rom.length > Number(operand)) throw new Error(`the program is past ${operand}`); while (rom.length < Number(operand)) rom.push(0); continue; }
      const to = labels.get(operand) ?? 0;
      if (second && ['JCP', 'JMP', 'CAL'].includes(word) && !labels.has(operand)) throw new Error(`no label ${operand}`);
      if (word === 'JCP') {
        if (second && to >> 6 !== rom.length >> 6) throw new Error(`${operand} is on another page`);
        rom.push(0xc0 | to & 63);
      } else if (word === 'JMP' || word === 'CAL') rom.push((word === 'JMP' ? 0xa0 : 0xa8) | to >> 8, to & 255);
      else if (word in WITH_DIGIT) rom.push(WITH_DIGIT[word] | Number(operand));
      else if (word in PLAIN) rom.push(PLAIN[word]);
      else throw new Error(`${line} is no instruction`);
    }
  }
  return Uint8Array.from(rom);
}
