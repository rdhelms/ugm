// The 6800 (machines/m6800, root m6800_bench) against MAME's (src/devices/cpu/m6800, BSD-3-Clause) at MAME_REVISION. The corpus
// is UGM's own: this file makes the cases from a pseudo-random sequence. A case is an instruction with other registers,
// condition codes and bytes behind it, in a memory of pseudo-random bytes, now and then with an interrupt line active. Both
// processors run it, and with it the interrupt that follows and, after a CLI or a TAP that lets none follow, the next instruction.
// Compared are the registers, the cycles that it took and every write, with its address and in its order. The unit of the result
// is the opcode: each that Motorola defines. Each has the SHA-256 of its cases as MAME gives them, driven by
// test/m6800-oracle.cpp; test/m6800.test.ts compiles MAME's at that revision (fetched at test time, never stored here) and
// requires that it gives exactly these hashes. The check runs the cases on the WebAssembly tier.
//
// Not compared: what a cycle without a write does on the bus, which MAME's does not say, the two highest bits of the condition
// codes, which are always 1 in the processor and not in MAME's, and a reset.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { Executor } from '../src/executor.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';

export const FILES = ['machines/m6800/bench.ugm', 'machines/m6800/m6800.ugm'];
const CASES = 64; // of each unit
export const RESULT = 53; // the bytes of a case's result: the registers, the cycles, the number of writes, and up to 14 writes

const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, k) => from + k);
const columns = (from: number, to: number, low: number[]): number[] => range(from, to).flatMap((high) => low.map((l) => 16 * high + l));
const CHANGES = [0, 3, 4, 6, 7, 8, 9, 10, 12, 13, 15];
export const OPCODES: readonly number[] = [
  0x01, ...range(0x06, 0x11), 0x16, 0x17, 0x19, 0x1b, 0x20, ...range(0x22, 0x37), 0x39, 0x3b, 0x3e, 0x3f,
  ...columns(4, 5, CHANGES), ...columns(6, 7, [...CHANGES, 14]),
  ...columns(8, 15, [0, 1, 2, 4, 5, 6, 8, 9, 10, 11, 14]), ...columns(9, 11, [7, 15]), ...columns(13, 15, [7, 15]), ...columns(8, 11, [12]), 0x8d, 0xad, 0xbd,
].sort((x, y) => x - y);
const [TAP, CLI, RTI, WAI] = [0x06, 0x0e, 0x3b, 0x3e];
const PLAIN = [0x01, 0x08, 0x0c, 0x10, 0x1b, 0x4a, 0x5c]; // what may follow a CLI or a TAP

export type Case = { a: number; b: number; x: number; s: number; pc: number; cc: number; lines: number; code: number[] }; // lines: bit 0 NMI, 1 IRQ

function sequence(seed: number): (n: number) => number {
  let s = seed >>> 0;
  return (n) => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s % n;
  };
}

export function memory(): Uint8Array {
  const next = sequence(0x6800);
  return Uint8Array.from({ length: 0x10000 }, () => next(256));
}

const EDGES = [0, 1, 0x7f, 0x80, 0xff, 0x7fff, 0x8000, 0xffff];

export function cases(op: number): Case[] {
  const next = sequence((op + 1) * 0x9e3779b1);
  const word = (): number => (next(4) === 0 ? EDGES[next(8)] : next(0x10000));
  const byte = (): number => (next(4) === 0 ? EDGES[next(5)] : next(256));
  return Array.from({ length: CASES }, (): Case => {
    const lines = op === TAP || op === RTI ? 0 : op === WAI ? 1 + next(3) : next(4) === 0 ? 1 + next(3) : 0;
    return {
      a: byte(), b: byte(), x: word(), s: word(), pc: next(0x10000), cc: 0xc0 | (op === WAI && lines === 2 ? next(0x40) & 0x2f : next(0x40)), lines,
      code: [op, op === TAP || op === CLI ? PLAIN[next(PLAIN.length)] : byte(), byte()],
    };
  });
}

// A case as test/m6800-oracle.cpp reads it.
export const caseBytes = (c: Case): number[] => [c.a, c.b, c.x & 0xff, c.x >> 8, c.s & 0xff, c.s >> 8, c.pc & 0xff, c.pc >> 8, c.cc, c.lines, ...c.code];

export class Runner {
  private readonly m: Executor;
  private readonly image = memory();
  private readonly ram: number;
  private readonly slot: Record<'addr' | 'rw' | 'dout' | 'sync', number>;

  constructor(m: Executor) {
    this.m = m;
    this.ram = m.memSlot('ram');
    const at = (name: string): number => m.signalSlot(`cpu.${name}`);
    this.slot = { addr: at('addr'), rw: at('rw'), dout: at('dout'), sync: at('sync') };
    m.writeMemory(this.ram, Uint32Array.from(this.image));
  }

  run(c: Case): Uint8Array {
    const { m, ram, slot, image } = this;
    m.design.regs.forEach((r, i) => m.setRegValue(i, r.init));
    const set = (name: string, v: number): void => m.setReg(`cpu.${name}`, BigInt(v));
    const get = (name: string): number => Number(m.reg(`cpu.${name}`));
    for (const r of ['a', 'b', 'x', 's', 'pc'] as const) set(r, c[r]);
    (['c', 'v', 'z', 'n', 'i', 'h'] as const).forEach((l, k) => set(l, (c.cc >> k) & 1));
    set('st', 0);
    set('ab', c.pc);
    set('live', 1);
    m.setInput('nmi', BigInt(c.lines & 1));
    m.setInput('irq', BigInt(c.lines >> 1));
    const changed = c.code.map((b, k) => {
      const at = (c.pc + k) & 0xffff;
      m.setMemValue(ram, at, BigInt(b));
      return at;
    });
    const writes: number[] = [];
    let cycles = 0;
    let more = c.code[0] === TAP || (c.code[0] === CLI && (c.cc & 0x10) !== 0) ? 2 : 1;
    m.settle();
    do {
      if (!m.signalNumber(slot.rw)) {
        const at = m.signalNumber(slot.addr);
        writes.push(at & 0xff, at >> 8, m.signalNumber(slot.dout));
        changed.push(at);
      }
      m.clock();
      m.settle();
      cycles++;
      if (m.signalNumber(slot.sync)) more--;
    } while (more > 0 && cycles < 40);
    for (const at of changed) m.setMemValue(ram, at, BigInt(image[at]));
    const cc = (['c', 'v', 'z', 'n', 'i', 'h'] as const).reduce((v, l, k) => v | (get(l) << k), 0xc0);
    const [x, s, pc] = [get('x'), get('s'), get('pc')];
    const out = new Uint8Array(RESULT);
    out.set([get('a'), get('b'), x & 0xff, x >> 8, s & 0xff, s >> 8, pc & 0xff, pc >> 8, cc, cycles, writes.length / 3, ...writes]);
    return out;
  }
}

// What MAME gives for each opcode of OPCODES: the SHA-256 of its cases' results, its first 8 bytes in hexadecimal digits.
export const MAME_SAW: readonly string[] = [
  '6d6b0e9f34b587c5', '50b25f6f59874446', '6caa726a572ab553', '62c8693cce35733e', '8e5b11bfe0283a56', 'b14635495e9a94ee', 'c44fd5691ab892c3',
  'b06df777fddde7a1', '8bd6da8a802d4504', '678d193552282f90', 'e14f2e5259273be0', 'fff2ef24c16c3466', '172dac658afc9d0b', '48ecf92cb640f6d4',
  '9c3753449296c3bb', '644f3b8f7c2b3f67', '984f2b133f1c9740', '5bbb1d026f8c6ab3', '75e45c725c056eb4', '66a52c1a67809345', '3d6f3a8ce029b2f1',
  'baf9a117bdeed863', 'fcb7a08c8b978a31', '7a281c787f4e647c', '7d427a4bc1e81cae', '1c12c670d3485fca', '0dd182d7ccaf2352', '805bdde390ae8837',
  '7ef9a036bce12254', '5f2c00fc1e9a6827', 'cd63529740607674', '5dc26d0143ac6b9c', 'e6c4579fe2be4bd4', '20512349893cd55c', '6b4572df0c9c3721',
  'f089ab77d9dd0c2b', '77d15752db475ede', '88828479fbd089b0', 'a243e1bc8efc81b7', 'a3ba26ead2c2688e', '22a718af5fe8872d', '18a3674397e6fedc',
  '49d3f1f69e2cdca9', '757dc101fe3b5888', '4c34650cf09a7ae9', '727cebb911965df9', '72219660024ef2a2', '961420b500f36c45', 'a9c04a3edad36ed1',
  'a56918f853c576d4', '3470af8ec923021e', 'c358674a02616e07', '444119ca48226eaa', '52ffc7049658cdef', '23dad187dc08332d', 'e8fb72204a9f013d',
  'f2db9fdb35e93284', 'aafb8645265e1b9d', 'ca9d778c32228d0b', '8861f66a9ceea5d9', '2fd745ed4cad7c8f', '242700ddf321ed05', '68a7c803f3deaaa1',
  '568b45d42ab55f6a', '9158045f8a22a036', '242cb673c391d6af', 'ea35d78d3f29fbb3', 'fb29d9f83978a1f1', '8f8f3436c16d8d85', '459fe3c276b166ca',
  '7d4c07e5e6809c41', '895cb0f1baf02906', '08da10b7486e11e5', 'be831f25811aceed', 'b88a20d6fbc4c3cb', 'b83853d8cf362b70', 'a235a498e6431a19',
  '68081537ddfbd8c4', '811bf08ea4a0bddb', '47cb177c53acc873', 'fb11b92a2ef1e255', 'bc0c0d2be807090f', '157d4b6cb8993a80', 'c360cd7118c4d1f2',
  'ea0c80087bc5fbdc', 'd3834b1ddf78b1fe', '231b7645eee3db28', '32dfc804bedc7153', '2408628d7ab06b90', '7b5e7a64e4a60855', '8f91fa0559ee35fc',
  'e71ef0b61f9113fe', '98c9d46e1b341798', '9b7a73e52fee5cec', 'aeb112a97f790b8d', '3f2a69778191b314', 'b877fafe280a9e2f', 'c937f632c45c9ce0',
  '5d57e84792bfd886', '6fb9f503efae9e67', '4dd486b36427449f', '24180ce4ec4da74c', '43bc0488d244ce51', 'b87775c7053b0cf1', '846b26a7a1ebb728',
  '929d23638e25d3a2', 'bb900924975072a2', '803e2a9b4f46b878', '902d4f50ce2f5cc3', 'bdea30e27db42106', '7fccd99b642b24ba', '4ce865d7f46ceb62',
  '6a8938d50b47848c', '16946e5378a9210a', 'd84d4ec0fe1a4d5f', 'ed41b38cc27a62ff', 'de979123fe2e0376', '009e00dde8c72804', '77acd7267f3a4dcc',
  '2e05878d32ad90e2', '62ba5704c96a937d', '134bd4e598fb5028', '041c8a13411ef62a', '873bc308985244e7', 'af2d8a5649b05142', 'c5610f83ce93955f',
  'aa67263db4bec7c8', '301e5f9bef5f02f4', '8e8bfa41bf8dd1b3', '175ffbf0141e79bc', '3fed25843fccfcbc', '9776fd187761b750', '9efb5ded08518716',
  '08bf4cc6b622c44c', '1b246ec01d2d347e', '90dcf4282caf1ed6', '0aa6a7d2ffe53692', '816488f08b1a9ccb', 'af4807d19c79d95d', '7fdd175cdd07ff7d',
  '5d8c60596725e326', 'cf10aa4bd2953f8e', '995d124aa3e115a9', '5bbaf8c512a4d444', '33569cb64506522f', 'b6de9e91c749a2ca', 'dc0d0c74ff438dcb',
  'a1cae4c3646e6c0e', '201c405b9284ab90', '91af677178c39b02', '98202e521d763592', 'cf2007baf97b0994', '93f1d4e60fd3381d', '61bd5e141f4c3e36',
  'bd30dfe814a0956b', '35de7ab097598321', 'eacf9c68856d0541', '27f54963255aba23', 'af9d8e0f6e9e4c01', 'faa02680a3c76d04', '77da3f0a336015ba',
  'da4016a9bf433918', '992efd449f36a887', 'c64d7ad033d127dd', '123f9d39f882a919', '989ba235d71ac53f', '86f8f1b94e576607', '4ca1e0c7e5fb066f',
  'f06b4e5762d457a4', '98f2113c3ec17041', '011565104945d194', '7891206da9a58d36', 'efe9aa7f3094f16c', '2fa0163253c43f30', '4b19089f038c62ca',
  '868a51ab5ba13195', 'b79027c4933c1fc2', '1603941c3be5a5ac', '9f16e3e5875cfed5', '39fb234699384bf1', '3c3e9f906bd2b667', '48bc9ef592d2aeec',
  'e165884805a49202', '0ee752c221ca1359', '0fa30ce564c5f3e2', 'd2c9191a3e1ed550', 'fd5116427b196be3', '72b0bb49e9607415', 'a466aad4e6838698',
  '9fe32d10dec8a200', '810a4a7b7965c0a3', '1c37e2ec4d39712c', 'b1084d3c1c47d746', '181b0935bad97b39', '4d3b88eaeea5f896', '04be0c50df09d0e8',
  '231f7a5bbb89f5f0',
];
export const digest = (results: readonly Uint8Array[]): string => {
  const all = new Uint8Array(RESULT * results.length);
  results.forEach((r, k) => all.set(r, RESULT * k));
  return sha256(all).slice(0, 16);
};

export const m6800Mame: Check = {
  id: 'm6800-mame',
  machine: 'm6800',
  async run(env: CheckEnv): Promise<CheckResult> {
    const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'm6800_bench');
    const runner = new Runner(wasm(design));
    const items = OPCODES.map((op, k): ItemResult => {
      const saw = digest(cases(op).map((c) => runner.run(c)));
      return { id: op.toString(16).toUpperCase().padStart(2, '0'), passed: Number(saw === MAME_SAW[k]), total: 1, failures: saw === MAME_SAW[k] ? [] : [`the cases give ${saw}, MAME ${MAME_SAW[k]}`] };
    });
    return { check: 'm6800-mame', unit: 'opcode', items };
  },
};
