// An assembler for NEC's uPD7725 (machines/upd7725), for the programs that checks build. A program is a list of items:
// a string is a label for the next instruction, and the functions below make the instructions, by NEC's names for the
// sources, destinations and operations. A jump's target is a label.

const SOURCES = ['trb', 'a', 'b', 'tr', 'dp', 'rp', 'ro', 'sgn', 'dr', 'drnf', 'sr', 'sim', 'sil', 'k', 'l', 'mem'];
const DESTINATIONS = ['non', 'a', 'b', 'tr', 'dp', 'rp', 'dr', 'sr', 'sol', 'som', 'k', 'klr', 'klm', 'l', 'trb', 'mem'];
const CONDITIONS: Record<string, number> = {
  jnca: 0x080, jca: 0x082, jncb: 0x084, jcb: 0x086, jnza: 0x088, jza: 0x08a, jnzb: 0x08c, jzb: 0x08e,
  jnova0: 0x090, jova0: 0x092, jnovb0: 0x094, jovb0: 0x096, jnova1: 0x098, jova1: 0x09a, jnovb1: 0x09c, jovb1: 0x09e,
  jnsa0: 0x0a0, jsa0: 0x0a2, jnsb0: 0x0a4, jsb0: 0x0a6, jnsa1: 0x0a8, jsa1: 0x0aa, jnsb1: 0x0ac, jsb1: 0x0ae,
  jdpl0: 0x0b0, jdpln0: 0x0b1, jdplf: 0x0b2, jdplnf: 0x0b3, jnsiak: 0x0b4, jsiak: 0x0b6, jnsoak: 0x0b8, jsoak: 0x0ba,
  jnrqm: 0x0bc, jrqm: 0x0be, jmp: 0x100, hjmp: 0x101, call: 0x140, hcall: 0x141,
};

type Item = string | number | { condition: number; to: string };
const index = (names: string[], name: string): number => {
  if (!names.includes(name)) throw new Error(`the uPD7725 has no "${name}"`);
  return names.indexOf(name);
};

// OP, with the move from `src` to `dst`, and by default no operation and the pointers left alone: `alu` (bits 19..16)
// on accumulator `acc` (0 A, 1 B) with the operand `p` (0 the RAM's word, 1 the bus, 2 M, 3 N); `dpl`, `dph` and `rpdcr`
// change DP and RP.
export type Operation = { alu?: number; acc?: number; p?: number; dpl?: number; dph?: number; rpdcr?: number };
export const move = (dst: string, src: string, o: Operation = {}): number =>
  ((o.p ?? 1) << 20) | ((o.alu ?? 0) << 16) | ((o.acc ?? 0) << 15) | ((o.dpl ?? 0) << 13) | ((o.dph ?? 0) << 9) | ((o.rpdcr ?? 0) << 8) |
  (index(SOURCES, src) << 4) | index(DESTINATIONS, dst);
// RT: the same, then the return.
export const back = (dst: string, src: string, o: Operation = {}): number => (1 << 22) | move(dst, src, o);
export const load = (dst: string, value: number): number => ((3 << 22) | ((value & 0xffff) << 6) | index(DESTINATIONS, dst)) >>> 0;
export const jump = (condition: string, to: string): Item => ({ condition: CONDITIONS[condition], to });
export const JMPSO = 2 << 22;

// The program's 2048 instructions and the table's 1024 words as the chip's 8 KiB file, least significant byte first,
// and the address of each label.
export function assembleUpd7725(items: Item[], table: number[]): { bytes: Uint8Array; labels: Map<string, number> } {
  const labels = new Map<string, number>();
  let at = 0;
  for (const i of items) if (typeof i === 'string') labels.set(i, at); else at++;
  if (at > 2048 || table.length > 1024) throw new Error('more than the uPD7725 holds');
  const bytes = new Uint8Array(0x2000);
  at = 0;
  for (const i of items) {
    if (typeof i === 'string') continue;
    let word: number;
    if (typeof i === 'number') word = i;
    else {
      const to = labels.get(i.to);
      if (to === undefined || i.condition === undefined) throw new Error(`a jump to "${i.to}" that the program lacks`);
      word = (2 << 22) | (i.condition << 13) | (to << 2);
    }
    bytes.set([word & 0xff, (word >> 8) & 0xff, (word >>> 16) & 0xff], at * 3);
    at++;
  }
  table.forEach((w, k) => bytes.set([w & 0xff, w >> 8], 0x1800 + k * 2));
  return { bytes, labels };
}
