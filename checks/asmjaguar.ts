// A small assembler for the two RISC processors of the Atari Jaguar, for UGM's own programs: a program is built by calling one
// method per instruction, and `bytes()` gives its machine code, big-endian, from `origin`. Labels may be used before they
// are placed. Encodings: Atari's Software Reference Manual for Tom and Jerry.

// Of two registers, the first the source; JUMP's second is a condition.
const TWO = {
  add: 0, addc: 1, sub: 4, subc: 5, and: 9, or: 10, xor: 11, mult: 16, imult: 17, imultn: 18, imacn: 20, div: 21, sh: 23, sha: 26, ror: 28, cmp: 30,
  move: 34, moveta: 36, movefa: 37, loadb: 39, loadw: 40, load: 41, mtoi: 55, normi: 56,
} as const;
// Of one register, which the second field holds.
const ONE = { neg: 8, not: 12, resmac: 19, abs: 22 } as const;
// Of a number and a register: from 1 to 32, or from 0 to 31.
const QUICK = { addq: 2, addqt: 3, subq: 6, subqt: 7, shrq: 25, sharq: 27, rorq: 29 } as const;
const NUMBER = { btst: 13, bset: 14, bclr: 15, moveq: 35 } as const;
const STORE = { storeb: 45, storew: 46, store: 47 } as const;
const CONDITION = { always: 0, ne: 1, eq: 2, cc: 4, cs: 8, pl: 20, mi: 24 } as const;

export class AsmJaguar {
  private words: (number | (() => number))[] = [];
  private labels = new Map<string, number>();
  readonly origin: number;

  constructor(origin: number) {
    this.origin = origin;
  }

  // The address of the next word.
  get here(): number { return this.origin + 2 * this.words.length; }

  label(name: string): this {
    if (this.labels.has(name)) throw new Error(`label ${name} is placed twice`);
    this.labels.set(name, this.here);
    return this;
  }

  private value(v: number | string): number {
    if (typeof v === 'number') return v;
    const at = this.labels.get(v);
    if (at === undefined) throw new Error(`label ${v} is not placed`);
    return at;
  }

  private code(op: number, first: number, second: number): this {
    if (first < 0 || first > 31 || second < 0 || second > 31) throw new Error(`${first} or ${second} does not fit 5 bits`);
    this.words.push((op << 10) | (first << 5) | second);
    return this;
  }

  two(name: keyof typeof TWO, from: number, to: number): this { return this.code(TWO[name], from, to); }
  one(name: keyof typeof ONE, to: number): this { return this.code(ONE[name], 0, to); }
  quick(name: keyof typeof QUICK, v: number, to: number): this {
    if (v < 1 || v > 32) throw new Error(`${v} is not from 1 to 32`);
    return this.code(QUICK[name], v & 31, to);
  }
  // SHLQ holds 32 less the number.
  shlq(v: number, to: number): this { return this.code(24, 32 - v, to); }
  number(name: keyof typeof NUMBER, v: number, to: number): this { return this.code(NUMBER[name], v, to); }
  // Any number, or a label's address: MOVEI, whose lower half comes first.
  set(v: number | string, to: number): this {
    this.code(38, 0, to);
    this.words.push(() => this.value(v) & 0xffff, () => this.value(v) >>> 16);
    return this;
  }
  // STORE from,(at)
  store(name: keyof typeof STORE, from: number, at: number): this { return this.code(STORE[name], at, from); }
  nop(): this { return this.code(57, 0, 0); }

  // A jump on a condition; the instruction after it is done too.
  jr(when: keyof typeof CONDITION, target: string): this {
    const at = this.here;
    this.words.push(() => {
      const by = (this.value(target) - (at + 2)) / 2;
      if (by < -16 || by > 15) throw new Error(`${target} is too far away`);
      return (53 << 10) | ((by & 31) << 5) | CONDITION[when];
    });
    return this;
  }
  jump(when: keyof typeof CONDITION, by: number): this { return this.code(52, by, CONDITION[when]); }

  // Zero words up to an address.
  org(at: number): this {
    if (at < this.here || at % 2 !== 0) throw new Error(`org ${at.toString(16)} is behind ${this.here.toString(16)} or odd`);
    while (this.here < at) this.words.push(0);
    return this;
  }

  // The code, padded to a whole number of long words.
  bytes(): Uint8Array {
    const words = this.words.map((w) => (typeof w === 'number' ? w : w()));
    if (words.length % 2) words.push(57 << 10);
    return Uint8Array.from(words.flatMap((w) => [w >> 8, w & 0xff]));
  }
}
