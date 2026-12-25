// The 6809 (machines/m6809, root m6809_bench) against MAME's (src/devices/cpu/m6809, BSD-3-Clause) at MAME_REVISION. The
// corpus is UGM's own: this file makes the cases from a pseudo-random sequence. A case is an instruction with registers,
// condition codes and, now and then, changes of the interrupt lines, in a memory whose other bytes are instructions
// too, and is followed by pushes of every register. Both processors run CYCLES cycles from it, and every cycle is
// compared: its address, its direction and its byte (a cycle in which the processor needs no memory reads FFFFh). The
// unit of the result is the opcode with its prefix, and `reset`, whose cases start with a reset. Each has the SHA-256
// of the bytes of its cases as MAME gives them, driven by test/m6809-oracle.cpp; test/m6809.test.ts compiles MAME's at
// that revision (fetched at test time, never stored here) and requires that it gives exactly these hashes. The check
// runs the cases on the WebAssembly tier.
//
// Not compared, because machines/m6809 follows a source whose text says that it was checked on the processor, and MAME
// differs from it: opcode 18, prefixes before an opcode that does not use them, the overflow flag after DAA, the
// condition codes N, Z and V after a store to an immediate operand, and prefix 11 with opcodes C3, D3, E3 and F3 (XADDU)
// where U is below FF00h.

import { elaborate } from '../src/elaborate.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { Executor } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';

export const FILES = ['machines/m6809/bench.ugm', 'machines/m6809/m6809.ugm'];
export const CYCLES = 60;
const CASES = 64; // of each unit

const hex = (v: number): string => v.toString(16).toUpperCase().padStart(2, '0');
const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, k) => from + k);
const columns = (...low: number[]): number[] => low.flatMap((l) => [0x80, 0x90, 0xa0, 0xb0].map((h) => h + l));

// The opcodes that use the prefix 10, and those that use 11.
const PAGE_10 = [...range(0x20, 0x2f), 0x3e, 0x3f, 0x87, 0xc7, ...columns(0x3, 0xc, 0xe, 0xf), ...columns(0x3, 0xe, 0xf).map((o) => o + 0x40)];
const PAGE_11 = [0x3e, 0x3f, 0x87, 0xc7, 0x8f, 0xcf, ...columns(0x3, 0xc), ...columns(0x3).map((o) => o + 0x40)];
const OPCODES: readonly number[][] = [
  ...range(0, 0xff).filter((op) => ![0x10, 0x11, 0x18].includes(op)).map((op) => [op]),
  ...PAGE_10.map((op) => [0x10, op]), ...PAGE_11.map((op) => [0x11, op]),
];
export const UNITS: readonly string[] = [...OPCODES.map((o) => o.map(hex).join(' ')), 'reset'];

// With this seed no case comes, among the bytes that it has pushed, to an opcode that is not compared.
const SEED = 1;

export type Case = {
  a: number; b: number; x: number; y: number; u: number; s: number; pc: number; dp: number; cc: number;
  armed: number; // S has been loaded, so that the processor takes non-maskable interrupts
  reset: number; // the case starts with a reset
  code: number[]; // at pc
  lines: [cycle: number, lines: number][]; // from the end of that cycle on, the lines: bit 0 NMI, 1 FIRQ, 2 IRQ
};

export function sequence(seed: number): (n: number) => number {
  let s = seed >>> 0;
  return (n) => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s % n;
  };
}

// The bytes that fill the memory and the operands: any sequence of them does in MAME what it does in machines/m6809, and
// none of them stops the processor.
const LEFT_OUT = [0x10, 0x11, 0x13, 0x14, 0x15, 0x18, 0x19, 0x3c, 0x87, 0x8f, 0xc7, 0xcd, 0xcf];
const FILL = range(0, 0xff).filter((b) => !LEFT_OUT.includes(b));
const PUSH_ALL = [0x34, 0xff];

export function memory(): Uint8Array {
  const next = sequence(0x6809);
  return Uint8Array.from({ length: 0x10000 }, () => FILL[next(FILL.length)]);
}

const EDGES = [0, 1, 0x7f, 0x80, 0xff, 0x7fff, 0x8000, 0xffff];

export function cases(unit: string): Case[] {
  const k = UNITS.indexOf(unit);
  const opcode = OPCODES[k] ?? [0x12];
  const op = opcode.at(-1)!;
  const next = sequence(k * 0x9e3779b1 + SEED);
  const word = (): number => (next(4) === 0 ? EDGES[next(8)] : next(0x10000));
  return Array.from({ length: CASES }, (): Case => {
    const [d, x, y, s] = [word(), word(), word(), word()];
    const u = opcode[0] === 0x11 && (op & 0x4f) === 0x43 ? 0xff00 | next(0x100) : word();
    const code = [...opcode, FILL[next(FILL.length)]];
    // The codes that this unit's own instruction leaves differently from MAME's are cleared.
    const cleared = op === 0x19 ? 0xfd : [0x87, 0xc7, 0x8f, 0xcf].includes(op) ? 0xf1 : null;
    const wide = (op & 0x0f) === 0x0f;
    if (cleared !== null) {
      if (op === 0x19) code.pop();
      if (wide && op !== 0x19) code.push(0x12);
      code.push(0x1c, cleared);
    } else {
      code.push(FILL[next(FILL.length)], ...(next(2) ? [FILL[next(FILL.length)]] : []));
    }
    for (let n = 0; n < 4; n++) code.push(...PUSH_ALL);
    // MAME takes interrupts between the cycles of its test mode, and between an instruction and what clears its codes.
    const still = cleared !== null || ([0x14, 0x15, 0xcd].includes(op) && opcode.length === 1);
    const waits = op === 0x13 || op === 0x3c;
    const lines = Array.from({ length: still ? 0 : waits || next(3) === 0 ? 1 + next(3) : 0 }, (): [number, number] => [next(24), next(8)]);
    lines.sort((l, r) => l[0] - r[0]);
    return {
      a: d >> 8, b: d & 0xff, x, y, u, s, pc: next(0x10000), dp: next(0x100), cc: next(0x100), armed: next(4) ? 1 : 0,
      reset: unit === 'reset' ? 1 : 0, code, lines: lines.filter(([c], j) => lines.findIndex(([o]) => o === c) === j),
    };
  });
}

// A case as test/m6809-oracle.cpp reads it.
export function caseBytes(c: Case): number[] {
  const word = (v: number): number[] => [v & 0xff, v >> 8];
  return [c.a, c.b, ...word(c.x), ...word(c.y), ...word(c.u), ...word(c.s), ...word(c.pc), c.dp, c.cc, c.armed, c.reset,
    c.code.length, ...c.code, c.lines.length, ...c.lines.flat()];
}

export class Runner {
  private readonly m: Executor;
  private readonly image: Uint8Array;
  private readonly last: number | null; // a signal whose value after a case's cycles is added to them
  private readonly changed = new Set<number>();
  private readonly ram: number;
  private readonly slot: Record<'addr' | 'rw' | 'din' | 'dout', number>;

  constructor(m: Executor, image = memory(), last?: string) {
    this.m = m;
    this.image = image;
    this.last = last === undefined ? null : m.signalSlot(last);
    this.ram = m.memSlot('ram');
    const at = (name: string): number => m.signalSlot(`cpu.${name}`);
    this.slot = { addr: at('addr'), rw: at('rw'), din: at('din'), dout: at('dout') };
    m.writeMemory(this.ram, Uint32Array.from(this.image));
  }

  // For each cycle: the address (the low byte first), the byte moved, and 1 for a read or 0 for a write.
  run(c: Case): Uint8Array {
    const { m, ram, slot, changed } = this;
    for (const a of changed) m.setMemValue(ram, a, BigInt(this.image[a]));
    changed.clear();
    m.design.regs.forEach((r, i) => m.setRegValue(i, r.init));
    const set = (name: string, v: number): void => m.setReg(`cpu.${name}`, BigInt(v));
    const drive = (lines: number): void => (['nmi', 'firq', 'irq'] as const).forEach((l, k) => m.setInput(l, BigInt((lines >> k) & 1)));
    const codes = (cc: number): void => (['c', 'v', 'z', 'n', 'i', 'h', 'f', 'e'] as const).forEach((l, k) => set(l, (cc >> k) & 1));
    drive(0);
    for (const r of ['a', 'b', 'x', 'y', 'u', 's', 'pc'] as const) set(r, c[r]);
    m.setInput('res', BigInt(c.reset));
    if (c.reset) {
      m.settle();
      m.clock();
      m.setInput('res', 0n);
    } else {
      set('st', 0);
      set('ab', c.pc);
      set('live', 1);
      set('pc', (c.pc + 1) & 0xffff);
    }
    set('dp', c.dp);
    codes(c.cc);
    set('nmi_armed', c.armed);
    c.code.forEach((b, k) => {
      const a = (c.pc + k) & 0xffff;
      m.setMemValue(ram, a, BigInt(b));
      changed.add(a);
    });
    const out = new Uint8Array(4 * CYCLES);
    for (let t = 0; t < CYCLES; t++) {
      const line = c.lines.find(([at]) => at === t);
      if (line) drive(line[1]);
      m.settle();
      const a = m.signalNumber(slot.addr);
      const rw = m.signalNumber(slot.rw);
      out.set([a & 0xff, a >> 8, m.signalNumber(rw ? slot.din : slot.dout), rw], 4 * t);
      if (!rw) changed.add(a);
      m.clock();
    }
    if (this.last !== null) {
      m.settle();
      return Uint8Array.from([...out, m.signalNumber(this.last)]);
    }
    return out;
  }
}

// What MAME gives for each unit of UNITS: the SHA-256 of its cases' cycles, its first 8 bytes in hexadecimal digits.
export const MAME_SAW: readonly string[] = [
  'e0fa6db0d2be88f1', '9488152960c19b9a', 'a8e1008174cd547f', 'b1f0fd021906fc3a', 'f6f9d836262c73ee', '2328a5f5838910e6',
  '93136f9a0650f2ce', 'de50ffca01056baa', '5c7f3eca61132a22', '455a1a37e15ca94f', '9eb2bd3d99a5d8e3', 'c22082e462aa45f7',
  'bd18f60d67bfbff7', 'e40b2cbdcf02edeb', 'cc7ff7760201dc44', 'e299c7de31e7116c', '47b55e37e6f0aa3a', '1fb973b1f30c1e2e',
  '346f64a95d021aa2', '32f25fa88c7f1383', '191e6d20cb4e85e1', 'a4418125e986686d', '6a795b195236871b', '0578cb7de18e1153',
  '22e375114b013be5', '65d651fe89ba81a8', '2b49f4df674f164e', '4fffe5c9a30475af', '3488dd595095fcb1', 'cf0c2cba60e1d6e7',
  'aadb83bbe9e10458', '5831631096efdd44', '9d1e00865bc2c20a', '631ad717cec6ee23', '95846623fc04ba69', 'eafb0eddb79968be',
  '626b4ea9e664c84e', '5b74126aee30b6f3', '791e2156dbc827df', '56fd1d7be9295289', '898821af577beaac', '1715660dedc95312',
  '7af4d1d4ed746a87', '8cec971741ed5097', 'd7a351198232ef02', '0cd0f5e649072257', '99a9fe907cae18ca', 'ce18a256dace63a0',
  '3d7925bfd26c9c0f', 'f7c676e1d7b33fea', '41c120bb79801ea1', '796849b7547d5b4d', '12159eb4b5efc4b5', '70419e7ce5d148fb',
  'e146db3aaf7ade5b', '99e987af4c1d98b1', '8b6b589f11369de4', '19fdd47d1d6c659b', 'dcce22608a831d10', 'a521815235ef2dd4',
  '6bc627ff75b6998d', '9a4c49101fdf371b', 'b8690069192deb27', 'ab0bf7339ce9f74b', 'b65bfa980017be54', '6a00d9c267da9e76',
  '66198fa3fbd7f1ee', '144cfb7a23bbea2e', '9e4b181e70ddaae6', 'aefeb9086e43ad76', '9ff94a826be5cddf', '5ebd6e5deacf77d4',
  '853e9de72a675284', '996981c937eb19f1', 'e642b451443c2288', '5b023be79e4c4708', '2d4b964dfa68a2d4', '21e3c2b52054dfce',
  '5c8520844d5e705d', '70141b771ed2f593', '51a704bee17e7744', 'ea5a95e1c165317d', '3c283d347e96bbb1', 'b815b7aca4b1881e',
  '7ef373822357e5d5', '9d92e87ac5558e1c', '3e906ee8dd4921c0', 'e787190360d1b2de', '291f9d3c06c04929', 'a875540972289f99',
  '54dfeb0bba23e88c', '6d342976cdebc3f2', '690208f54e36d4da', '841c5138b3c2dfcb', '7891d91a351dccae', 'a718a65259a32abb',
  '58400ce917d1c5bd', 'd0886e61f290fa32', '86dd59f2749fe2c3', '7ee929a5af84068e', 'bbcf6ca558664400', 'bd3bec352820fcef',
  'd76c483b9f6a8219', '2f558c3cfddc8117', '52add45c6081af96', 'cde863cc6629a19a', '6e1bb814ae7fa1ff', '158a1cf62366ee8e',
  'a89fdd2cc51ea94e', 'b93b6bbf5540ea86', '163e4a2843e83de4', '1683b68581ddb0bc', 'e2b276659a493852', 'a2ebe742014eadc7',
  'a604897daa15957e', '5276592831056875', 'f26e1a960c44d745', 'b454573bc74b473e', '4439a828e83e89d7', '9de132e9aa005fd6',
  '6bed314e82378bb9', '7631be54b5e81352', '6d565debef0a0143', '68ea53f9d00dc8c6', '2b8925b4873f1dcb', '0ffa6d0064cbc31b',
  'e744656ba00b68c3', '7837d18793af755b', '97d6539a082d7301', '52772cc1816492e8', '0ea0cee72641c2d3', '23c9356b8f02eca4',
  '82a15697466f7b1f', 'aad5bb7045de981d', '9d98389bbae6bb59', '888cb8b6184c3bf2', '5e90b2bd26abfb05', 'd42b03d9f49c5475',
  '87fe35614e515e92', 'ec5742973aab37aa', '466480f39cce739c', 'b8ae316b68beb1e5', 'b33f639715f08a13', '98bf39922788dcce',
  '9e58338268180cb9', '5a857b354db040d2', 'cd27cca5b484e851', '6a094f06f7066145', 'bef70338135017c9', '5c170dad261478fd',
  'adb3695b88eaa923', 'f5aa030d154661e2', '8c6e8d093ff8bf46', '7f2e6694a0dc1a73', '482b93d840d88090', 'c839d2990fc89d04',
  '927727f6f073a744', '3239b4c500baeea9', 'f1a6897301c1d011', 'ade55f75deda2b4e', '7d37bab09d507895', 'd4693de23b50c40b',
  '00b9b297b2695e62', 'f7c1a8061223bcba', '011107c4508e6ff4', '74ffc22fb517a908', '9859059c4a34cc06', '6a888ff5b0ca4780',
  'd0fc65bd72dff045', 'a61e97c396932c3f', 'ccb38b844b1c7c8e', '58b91f6689a39f78', '7745b2ce2253e465', '66ad5122dad29d40',
  '979a8ef9eace287b', 'a900c34c8a2b0ea5', '0b1b6260daa45263', '9f7afc9865e6e7ee', '5c2d6fb9d8b9aa22', '3224fe68c13dad7b',
  '872977757fc77020', '23180064f709f7c8', '6e3714ef3471f673', 'b695baa524d78e25', 'd40b1a5c85725ad5', '225ff87c8d88aea9',
  '0066689878cd2dcc', '9c4d434124d03b2e', '6374df9bb9b404b2', '031ce1c72e08ec5d', '9ff603ef5a662ce3', 'c22fb2919af0cc6c',
  '77e8c4c6e903e20a', '7b7cf27d75859d0c', 'd172e66d9429b74b', 'eb91dd875e35255c', '2682ac19a617e4dd', '62124951dfdc6a1a',
  '1f71b52794e6e7c9', '14e0486787afb2cd', 'd7efc938bc4cab98', '1b6afb659bb1fabf', 'a0c62feebe3dc911', '3c3aa7d4b29811ed',
  '6cfd39f11a7ac3d0', '2a44b238396fa882', '0cb277b78b1a5efd', '1281dba8f10a1b11', '09180389313a1d59', '37a5d83b6144bc81',
  '59822e968adbff73', '1bd5e39a0bddf239', '3f01a10b357d364d', '725062e920313070', '17821d15f8310cab', 'e34cdc6a42ec44dd',
  '2d59a994ae96c334', 'f8ec4da920dae303', 'b197e3c30303f907', 'a9bf817f6f9631ca', '1fed6247ae5bc7f8', '7eec9512a226917a',
  '418fe13622f9782b', '04aa0f5875ff859e', '923f05624223c9be', 'a600151f65afb4ba', 'e7339864440ba0fa', 'ce047c643a1ba3cc',
  '71f667f914c9b160', '1a6bd992522ef87f', '6b9494a49d2e0cf9', 'd0d2acfbbdfb5f5d', '7639f2183e9c98f4', '0b38bc6c109d7e9d',
  'e66a4e91170c2088', '94e0918f506cc7bc', '943717e5f896caa0', '2d43576f5fa14531', '24c64ae2437c636f', 'c7e04a1b23ef7077',
  '7557ba5efc1fea1b', '0ef46fe4631a2630', 'a98984997ab50b0e', '4dbe7dd88222ebb9', '227b8ce31b7f82fc', 'd19c25ab1d70dd09',
  'ac216e45321a39c2', 'd27cdab9c1585e5c', '208e9441eaf1dd4d', '10ba62c0b86be390', '7ea5a259a7d538b4', '1cfd85053431d640',
  'c6ba68f2b05b93af', '7048309ac0355b1b', 'f5dcb658ea72e961', '4596f4092a7294ee', '1c11f33b3dfdbd92', '65493d563a04da42',
  '360223239b02b19f', 'e26ef1c1a08c6b01', '50ab8e76f8785c49', '99145c803633f0b3', 'f25827664926bfa0', '852a1ce274fbbc74',
  'aad6587add0c4e70', '89c3f903d19b13fc', 'e80ad078c0e86f9b', '628899d829754880', '5051a2f41d0f38db', '8ba574c7b114a137',
  '94236f397a364279', '68c9882b58eb0c9f', 'a083f2e4cc5f5bd6', '6a4edb436c8960c6', '154ca9c8a8b36cbe', '6a1d74ba16138d4d',
  'f3c25d989d07f474', '67e69fdbbc908721', '5589a7a707ff0ced', 'dbbc4029636f0d23', '9f17bba9c6653d63', '7928a7fef1b6bfca',
  'f1eeb76be2a98b47', '7e92699824448182', 'b264cb7dbb124eb9', '7a1036f5756d05c4', '469f5f73557f68a4', '99614be90d416f45',
  '1a7f90534d53e63a', 'c828812ae0403011', '56f30728972fc100', '3ea5142e7ec765c8', 'f58e08c418fb1a11', 'c079f082dfce6b9a',
  '573e4ce1dd20ea5e', 'd35ce81eff2b8e66', '16e821cad4b5505d', '37fa0477f67b2a2c', 'd30614c45a473ccf', 'ea7e2b17f294d705',
  '7164a90a1aab178a', '656d83b9c016a854', '65c74d346ff1316d', '1e227a9baa0d782a', '83d136222d53999a', '526b389c6e10a0cb',
  'b6e86edbf93a1f50', 'cebd2359416625ec', '7f6b73aca8f3238f', '811bed8dbe7d2729', '7c79613957158dd9', '822e3917a5b6eae7',
  '251e2a24374d8f63', '061cb8b284ec5207', '793610e2ce85c684', '083ac2732d6050c4', '54f33077735faf71', '94c6b6d6a4bbb02f',
  'b162c8c446a3dbb4', '0f3361b746c5186e',
];
export const digest = (b: Uint8Array): string => sha256(b).slice(0, 16);
export const joined = (parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((at, p) => { out.set(p, at); return at + p.length; }, 0);
  return out;
};

export const m6809Mame: Check = {
  id: 'm6809-mame',
  machine: 'm6809',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const runner = new Runner(wasm(elaborate(sources, 'm6809_bench')));
    const items = UNITS.map((unit, k): ItemResult => {
      const ok = digest(joined(cases(unit).map((c) => runner.run(c)))) === MAME_SAW[k];
      return { id: unit, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['its cycles differ from those of MAME\'s'] };
    });
    return { check: 'm6809-mame', unit: 'opcode', items };
  },
};
