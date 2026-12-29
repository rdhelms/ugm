// A small assembler for the SH-2 (Hitachi's SH7604), whose instructions the SH-4 has too, for UGM's own programs of the machines that
// have one: a program is built by calling one method per instruction, and `bytes()` gives its machine code from `origin`,
// big-endian, or little-endian if `little`. Labels may be used before they are placed. A constant that no instruction holds
// goes to the next `pool()`. Encodings: Hitachi's SH-1/SH-2 Programming Manual.

export type Size = 'b' | 'w' | 'l';
const SIZE: Record<Size, number> = { b: 0, w: 1, l: 2 };

// Instructions without an operand.
const PLAIN = { nop: 0x0009, rts: 0x000b, rte: 0x002b, sleep: 0x001b, clrt: 0x0008, sett: 0x0018, clrmac: 0x0028, div0u: 0x0019 } as const;
// Of one register, Rn.
const ONE = {
  dt: 0x4010, shll: 0x4000, shlr: 0x4001, shll2: 0x4008, shlr2: 0x4009, shll8: 0x4018, shlr8: 0x4019, shll16: 0x4028, shlr16: 0x4029,
  shal: 0x4020, shar: 0x4021, rotl: 0x4004, rotr: 0x4005, rotcl: 0x4024, rotcr: 0x4025, movt: 0x0029, cmppz: 0x4011, cmppl: 0x4015,
  jmp: 0x402b, jsr: 0x400b, braf: 0x0023, bsrf: 0x0003, tas: 0x401b,
  ldcSr: 0x400e, ldcGbr: 0x401e, ldcVbr: 0x402e, stcSr: 0x0002, stcGbr: 0x0012, stcVbr: 0x0022, ldsPr: 0x402a, stsPr: 0x002a, stsMach: 0x000a, stsMacl: 0x001a,
  pushPr: 0x4022, popPr: 0x4026,
} as const;
// Of two, Rm and Rn.
const TWO = {
  mov: 0x6003, add: 0x300c, addc: 0x300e, sub: 0x3008, subc: 0x300a, neg: 0x600b, not: 0x6007, and: 0x2009, or: 0x200b, xor: 0x200a, tst: 0x2008,
  cmpeq: 0x3000, cmphs: 0x3002, cmpge: 0x3003, cmphi: 0x3006, cmpgt: 0x3007, extub: 0x600c, extuw: 0x600d, extsb: 0x600e, extsw: 0x600f,
  swapb: 0x6008, swapw: 0x6009, xtrct: 0x200d, mull: 0x0007, muluw: 0x200e, mulsw: 0x200f, dmuls: 0x300d, dmulu: 0x3005, div0s: 0x2007, div1: 0x3004,
} as const;
// Of a byte and R0.
const BYTE = { tst: 0xc800, and: 0xc900, xor: 0xca00, or: 0xcb00, cmpeq: 0x8800 } as const;
const BRANCH = { bra: 0xa000, bsr: 0xb000, bt: 0x8900, bf: 0x8b00, bts: 0x8d00, bfs: 0x8f00 } as const;

export class AsmSh2 {
  private words: (number | (() => number))[] = [];
  private labels = new Map<string, number>();
  private waiting: { v: number | string; label: string }[] = [];
  private pools = 0;
  private slot = -1; // the address of the instruction that a branch before it takes along
  readonly origin: number;
  readonly little: boolean;

  constructor(origin = 0, little = false) {
    this.origin = origin;
    this.little = little;
  }

  // The address of the next word.
  get here(): number { return this.origin + 2 * this.words.length; }

  label(name: string): this {
    if (this.labels.has(name)) throw new Error(`label ${name} is placed twice`);
    this.labels.set(name, this.here);
    return this;
  }

  // A number, or a label's address, once every label is placed.
  value(v: number | string): number {
    if (typeof v === 'number') return v;
    const at = this.labels.get(v);
    if (at === undefined) throw new Error(`label ${v} is not placed`);
    return at;
  }

  private word(w: number | (() => number)): this { this.words.push(w); return this; }

  dcw(...ws: number[]): this { for (const w of ws) this.word(w & 0xffff); return this; }
  dcl(...ls: (number | string)[]): this {
    const [first, second] = this.little ? [0, 16] : [16, 0];
    for (const l of ls) this.word(() => (this.value(l) >>> first) & 0xffff).word(() => (this.value(l) >>> second) & 0xffff);
    return this;
  }
  // Bytes, an even count of them.
  dcb(...bs: number[]): this {
    if (bs.length % 2) throw new Error('an odd count of bytes');
    for (let i = 0; i < bs.length; i += 2) this.word(this.little ? bs[i] | (bs[i + 1] << 8) : (bs[i] << 8) | bs[i + 1]);
    return this;
  }
  // Zero words up to an address.
  org(at: number): this {
    if (at < this.here || at % 2 !== 0) throw new Error(`org ${at.toString(16)} is behind ${this.here.toString(16)} or odd`);
    while (this.here < at) this.word(0);
    return this;
  }

  op(name: keyof typeof PLAIN): this {
    this.word(PLAIN[name]);
    if (name === 'rts' || name === 'rte') this.slot = this.here;
    return this;
  }
  one(name: keyof typeof ONE, n: number): this {
    this.word(ONE[name] | (n << 8));
    if (name === 'jmp' || name === 'jsr' || name === 'braf' || name === 'bsrf') this.slot = this.here;
    return this;
  }
  two(name: keyof typeof TWO, m: number, n: number): this { return this.word(TWO[name] | (n << 8) | (m << 4)); }
  byte(name: keyof typeof BYTE, v: number): this { return this.word(BYTE[name] | (v & 0xff)); }
  // MOV #v,Rn and ADD #v,Rn, v from -128 to 127.
  movi(v: number, n: number): this { return this.word(0xe000 | (n << 8) | this.small(v)); }
  addi(v: number, n: number): this { return this.word(0x7000 | (n << 8) | this.small(v)); }
  private small(v: number): number {
    if (v < -128 || v > 127) throw new Error(`${v} does not fit a signed byte`);
    return v & 0xff;
  }
  // Any number, or a label's address: MOV #v,Rn, or MOV.L @(disp,PC),Rn from the next pool.
  set(v: number | string, n: number): this {
    if (typeof v === 'number' && (v | 0) >= -128 && (v | 0) <= 127) return this.movi(v | 0, n);
    if (this.slot === this.here) throw new Error(`${v} cannot come from a pool in a branch's delay slot`);
    const label = `pool${this.pools}:${typeof v === 'number' ? v >>> 0 : v}`;
    if (!this.waiting.some((w) => w.label === label)) this.waiting.push({ v, label });
    const at = this.here;
    return this.word(() => 0xd000 | (n << 8) | this.away(this.value(label) - (((at + 4) & ~3) >>> 0), 4, 0xff));
  }
  // The constants that wait, behind a branch that is always taken.
  pool(): this {
    if (this.waiting.length && this.here % 4) this.word(PLAIN.nop);
    for (const w of this.waiting) this.label(w.label).dcl(w.v);
    this.waiting = [];
    this.pools++;
    return this;
  }
  private away(bytes: number, unit: number, most: number): number {
    if (bytes < 0 || bytes % unit || bytes / unit > most) throw new Error(`a distance of ${bytes} bytes does not fit`);
    return bytes / unit;
  }

  // MOV.x @Rm,Rn, @Rm+,Rn, @(R0,Rm),Rn; Rm,@Rn, Rm,@-Rn, Rm,@(R0,Rn).
  load(s: Size, m: number, n: number): this { return this.word(0x6000 | (n << 8) | (m << 4) | SIZE[s]); }
  loadPost(s: Size, m: number, n: number): this { return this.word(0x6004 | (n << 8) | (m << 4) | SIZE[s]); }
  loadIndex(s: Size, m: number, n: number): this { return this.word(0x000c | (n << 8) | (m << 4) | SIZE[s]); }
  store(s: Size, m: number, n: number): this { return this.word(0x2000 | (n << 8) | (m << 4) | SIZE[s]); }
  storePre(s: Size, m: number, n: number): this { return this.word(0x2004 | (n << 8) | (m << 4) | SIZE[s]); }
  storeIndex(s: Size, m: number, n: number): this { return this.word(0x0004 | (n << 8) | (m << 4) | SIZE[s]); }
  // MOV.x @(disp,Rm),Rn and Rm,@(disp,Rn), disp in bytes; a byte or a word is in R0.
  loadAt(s: Size, disp: number, m: number, n = 0): this {
    if (s === 'l') return this.word(0x5000 | (n << 8) | (m << 4) | this.away(disp, 4, 15));
    if (n !== 0) throw new Error('a byte or a word at a distance is loaded to R0');
    return this.word(0x8400 | (SIZE[s] << 8) | (m << 4) | this.away(disp, 1 << SIZE[s], 15));
  }
  storeAt(s: Size, disp: number, n: number, m = 0): this {
    if (s === 'l') return this.word(0x1000 | (n << 8) | (m << 4) | this.away(disp, 4, 15));
    if (m !== 0) throw new Error('a byte or a word at a distance is stored from R0');
    return this.word(0x8000 | (SIZE[s] << 8) | (n << 4) | this.away(disp, 1 << SIZE[s], 15));
  }
  // MOV.x @(disp,GBR),R0 and R0,@(disp,GBR), disp in bytes.
  loadGbr(s: Size, disp: number): this { return this.word(0xc400 | (SIZE[s] << 8) | this.away(disp, 1 << SIZE[s], 255)); }
  storeGbr(s: Size, disp: number): this { return this.word(0xc000 | (SIZE[s] << 8) | this.away(disp, 1 << SIZE[s], 255)); }

  // A branch to a label. After BRA, BSR, BT/S and BF/S comes the instruction in their delay slot.
  b(name: keyof typeof BRANCH, target: string): this {
    const at = this.here;
    const long = name === 'bra' || name === 'bsr';
    if (long || name === 'bts' || name === 'bfs') this.slot = at + 2;
    return this.word(() => {
      const by = (this.value(target) - (at + 4)) / 2;
      const most = long ? 2048 : 128;
      if (by < -most || by >= most) throw new Error(`${target} is too far away for ${name}`);
      return BRANCH[name] | (by & (2 * most - 1));
    });
  }

  // A conditional branch as far as BRA goes.
  far(name: 'bt' | 'bf', target: string): this {
    this.word(BRANCH[name === 'bt' ? 'bf' : 'bt'] | 1);
    return this.b('bra', target).op('nop');
  }

  bytes(): Uint8Array {
    if (this.waiting.length) throw new Error('constants wait for a pool');
    return Uint8Array.from(this.words.flatMap((w) => { const v = typeof w === 'number' ? w : w(); return this.little ? [v & 0xff, v >> 8] : [v >> 8, v & 0xff]; }));
  }
}
