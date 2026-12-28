// The operations that a fn may say it computes ("same_as", syntax.ts), by the names of WebAssembly's instructions: the
// widths of their operands and of their result, and their code. The operands and results of those that begin with f are
// the bits of numbers of IEEE 754, and a result that is no number is the one NAN here.

import type { Width } from './ir.ts';

export type Instruction = { params: Width[]; result: Width; code: number };

const both = (bits: 32 | 64, codes: Record<string, number>, params: number, result: Width = bits): [string, Instruction][] =>
  Object.entries(codes).map(([name, code]) => [`f${bits}.${name}`, { params: Array<Width>(params).fill(bits), result, code }]);

export const INSTRUCTIONS: ReadonlyMap<string, Instruction> = new Map([
  ...both(32, { add: 0x92, sub: 0x93, mul: 0x94, div: 0x95, min: 0x96, max: 0x97 }, 2),
  ...both(64, { add: 0xa0, sub: 0xa1, mul: 0xa2, div: 0xa3, min: 0xa4, max: 0xa5 }, 2),
  ...both(32, { eq: 0x5b, ne: 0x5c, lt: 0x5d, gt: 0x5e, le: 0x5f, ge: 0x60 }, 2, 1),
  ...both(64, { eq: 0x61, ne: 0x62, lt: 0x63, gt: 0x64, le: 0x65, ge: 0x66 }, 2, 1),
  ...both(32, { ceil: 0x8d, floor: 0x8e, trunc: 0x8f, nearest: 0x90, sqrt: 0x91 }, 1),
  ...both(64, { ceil: 0x9b, floor: 0x9c, trunc: 0x9d, nearest: 0x9e, sqrt: 0x9f }, 1),
  ['i32.clz', { params: [32], result: 6, code: 0x67 }],
  ['i64.clz', { params: [64], result: 7, code: 0x79 }],
  ['f64.promote_f32', { params: [32], result: 64, code: 0xbb }],
  ['f32.demote_f64', { params: [64], result: 32, code: 0xb6 }],
]);
export const NAN: Record<number, bigint> = { 32: 0x7fc00000n, 64: 0x7ff8000000000000n };
