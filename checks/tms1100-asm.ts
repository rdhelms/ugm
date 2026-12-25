// An assembler for the TMS1100 (machines/tms1000), in Texas Instruments' names for the instructions. A line is
// `page C,P`, from which on the code goes to page P of chapter C, from its first place on in the program counter's order; or
// `name:`, which an instruction may follow on the same line; or an instruction with its operand, a number, or a name of
// the same page. `GO name` is the two instructions that reach a name on another page, in the chapter that the chapter buffer
// has. After `;` comes a comment.

const PLAIN: Record<string, number> = {
  MNEA: 0x00, ALEM: 0x01, YNEA: 0x02, XMA: 0x03, DYN: 0x04, IYC: 0x05, AMAAC: 0x06, DMAN: 0x07, TKA: 0x08, COMX: 0x09, TDO: 0x0a, COMC: 0x0b,
  RSTR: 0x0c, SETR: 0x0d, KNEZ: 0x0e, RETN: 0x0f, TAY: 0x20, TMA: 0x21, TMY: 0x22, TYA: 0x23, TAMDYN: 0x24, TAMIYC: 0x25, TAMZA: 0x26, TAM: 0x27,
  SAMAN: 0x3c, CPAIZ: 0x3d, IMAC: 0x3e, MNEZ: 0x3f, CLA: 0x7f,
};
// The first code and the number of bits of the operand, which is written with its bits reversed. AAC adds 1 to 15.
const OPERAND: Record<string, [number, number]> = {
  LDP: [0x10, 4], LDX: [0x28, 3], SBIT: [0x30, 2], RBIT: [0x34, 2], TBIT1: [0x38, 2], TCY: [0x40, 4], YNEC: [0x50, 4], TCMIY: [0x60, 4], AAC: [0x70, 4],
};
const reversed = (v: number, bits: number): number => Array.from({ length: bits }, (_, k) => ((v >> k) & 1) << (bits - 1 - k)).reduce((a, b) => a | b, 0);

// The places of a page, in the order in which the program counter goes through them.
const ORDER: number[] = [0];
while (ORDER.length < 64) {
  const at = ORDER.at(-1)!;
  ORDER.push(((at << 1) & 63) | (at === 0x1f ? 1 : at === 0x3f ? 0 : 1 ^ (at >> 5) ^ ((at >> 4) & 1)));
}

export function assembleTMS1100(source: string): Uint8Array {
  const rom = new Uint8Array(2048);
  const names = new Map<string, number>();
  for (const pass of [1, 2]) {
    let [page, used] = [0, 0];
    source.split('\n').forEach((whole, number) => {
      const fail = (why: string): never => { throw new Error(`line ${number + 1}: ${why}: ${whole.trim()}`); };
      const put = (code: number): void => {
        if (used === 64) fail('the page is full');
        rom[64 * page + ORDER[used++]] = code;
      };
      let line = whole.replace(/;.*/, '').trim();
      const start = /^page (\d+),(\d+)$/.exec(line);
      if (start) { [page, used] = [16 * Number(start[1]) + Number(start[2]), 0]; return; }
      const label = /^(\w+):\s*/.exec(line);
      if (label) { names.set(label[1], 64 * page + ORDER[used]); line = line.slice(label[0].length); }
      if (line === '') return;
      const [, name, operand] = /^(\S+)\s*(.*)$/.exec(line)!;
      const target = (): number => names.get(operand) ?? (pass === 1 ? 64 * page : fail('no such name'));
      if (name in PLAIN) put(PLAIN[name]);
      else if (name in OPERAND) {
        const [code, bits] = OPERAND[name];
        const value = Number(operand) - (name === 'AAC' ? 1 : 0);
        if (operand === '' || !(value >= 0 && value < 1 << bits) || (name === 'AAC' && value === 15)) fail('no such operand');
        put(code + reversed(value, bits));
      } else if (name === 'BR' || name === 'CALL') {
        if (target() >> 6 !== page) fail('on another page');
        put((name === 'BR' ? 0x80 : 0xc0) + (target() & 63));
      } else if (name === 'GO') {
        put(0x10 + reversed((target() >> 6) & 15, 4));
        put(0x80 + (target() & 63));
      } else fail('no such instruction');
    });
  }
  return rom;
}
