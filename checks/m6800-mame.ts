// The 6800, and the processor of the MC6801 and MC6803 (machines/m6800, root m6800_bench), against MAME's
// (src/devices/cpu/m6800, BSD-3-Clause) at MAME_REVISION. The corpus is UGM's own: this file makes the cases from a
// pseudo-random sequence. A case is an instruction with registers, condition codes and, now and then, changes of the
// interrupt lines, in a memory whose other bytes are instructions too. Both processors run CYCLES cycles from it, and give
// for each instruction that starts in them its cycle and the registers at that time, and each write between two of those,
// with its address and byte. (MAME runs an instruction at once: it has no bus cycles to compare, and leaves out the reads whose byte
// the processor drops.) The unit of the result is the opcode of one of the two processors, or `reset`, whose cases start
// with a reset. Each has the SHA-256 of what its cases give in MAME, driven by test/m6800-oracle.cpp;
// test/m6800.test.ts compiles MAME's at that revision (fetched at test time, never stored here) and requires that it gives
// exactly these hashes. The check runs the cases on the WebAssembly tier.
//
// Opcodes that Motorola leaves undefined are not compared: a case that comes to one, in bytes that it has written, ends there.

import { elaborate } from '../src/elaborate.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { Executor } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';

const FILES = ['machines/m6800/bench.ugm', 'machines/m6800/m6800.ugm'];
export const CYCLES = 60;
const CASES = 64; // of each unit

const hex = (v: number): string => v.toString(16).toUpperCase().padStart(2, '0');
const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, k) => from + k);
const each = (rows: number[], columns: number[]): number[] => rows.flatMap((r) => columns.map((c) => 16 * r + c));

const BOTH = [
  0x01, ...range(0x06, 0x11), 0x16, 0x17, 0x19, 0x1b, 0x20, ...range(0x22, 0x37), 0x39, 0x3b, 0x3e, 0x3f,
  ...each([4, 5, 6, 7], [0, 3, 4, 6, 7, 8, 9, 10, 12, 13, 15]), 0x6e, 0x7e,
  ...each(range(8, 15), [0, 1, 2, 4, 5, 6, 8, 9, 10, 11, 14]), ...each([9, 10, 11, 13, 14, 15], [7, 15]), 0x8c, 0x9c, 0xac, 0xbc, 0x8d, 0xad, 0xbd,
];
const MC6801 = [0x04, 0x05, 0x21, 0x38, 0x3a, 0x3c, 0x3d, ...each(range(8, 15), [3]), 0x9d, 0xcc, 0xdc, 0xec, 0xfc, 0xdd, 0xed, 0xfd];
const OF = [BOTH, [...BOTH, ...MC6801]].map((all) => all.sort((a, b) => a - b));

// For the 6800 and then the MC6801, 1 for each opcode that Motorola defines.
export const DEFINED = OF.map((all) => Uint8Array.from({ length: 256 }, (_, b) => (all.includes(b) ? 1 : 0)));

type Unit = { name: string; mc6801: 0 | 1; opcode: number | null }; // null: a reset
export const UNITS: Unit[] = ([0, 1] as const).flatMap((mc6801) =>
  [...OF[mc6801], null].map((opcode) => ({ name: `${mc6801 ? 'MC6801' : 'MC6800'} ${opcode === null ? 'reset' : hex(opcode)}`, mc6801, opcode })));

export type Case = {
  mc6801: number; a: number; b: number; x: number; s: number; pc: number; cc: number; reset: number;
  code: number[]; // at pc
  lines: [cycle: number, lines: number][]; // from the end of that cycle on, the lines: bit 0 NMI, 1 IRQ
};

function sequence(seed: number): (n: number) => number {
  let s = seed >>> 0;
  return (n) => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s % n;
  };
}

// The bytes that fill the memory and the operands: any sequence of them is defined, and none of them stops the processor.
const FILL = BOTH.filter((b) => b !== 0x3e);

export function memory(): Uint8Array {
  const next = sequence(0x6800);
  return Uint8Array.from({ length: 0x10000 }, () => FILL[next(FILL.length)]);
}

const EDGES = [0, 1, 0x7f, 0x80, 0xff, 0x7fff, 0x8000, 0xffff];

export function cases(unit: Unit): Case[] {
  const next = sequence((UNITS.indexOf(unit) + 1) * 0x9e3779b1);
  const word = (): number => (next(4) === 0 ? EDGES[next(8)] : next(0x10000));
  return Array.from({ length: CASES }, (): Case => {
    const [d, x, s] = [word(), word(), word()];
    const waits = unit.opcode === 0x3e;
    // Of the lines NMI changes, or IRQ rises, or both rise at once: MAME looks at the lines before RTI, and not in its last cycle.
    const which = next(3);
    const lines = Array.from({ length: waits || next(3) === 0 ? (which === 0 ? 1 + next(3) : 1) : 0 }, (): [number, number] => [next(40), which === 0 ? next(2) : which + 1]);
    lines.sort((l, r) => l[0] - r[0]);
    return {
      mc6801: unit.mc6801, a: d >> 8, b: d & 0xff, x, s, pc: next(0x10000), cc: next(0x40), reset: unit.opcode === null ? 1 : 0,
      code: [unit.opcode ?? 0x01, FILL[next(FILL.length)], FILL[next(FILL.length)]], lines: lines.filter(([c], j) => lines.findIndex(([o]) => o === c) === j),
    };
  });
}

// A case as test/m6800-oracle.cpp reads it.
export function caseBytes(c: Case): number[] {
  const word = (v: number): number[] => [v & 0xff, v >> 8];
  return [c.mc6801, c.a, c.b, ...word(c.x), ...word(c.s), ...word(c.pc), c.cc, c.reset, c.code.length, ...c.code, c.lines.length, ...c.lines.flat()];
}

export class Runner {
  private readonly m: Executor;
  private readonly image = memory();
  private readonly changed = new Set<number>();
  private readonly ram: number;
  private readonly slot: Record<'addr' | 'rw' | 'din' | 'dout' | 'sync', number>;
  private readonly regs: number[];

  constructor(m: Executor) {
    this.m = m;
    this.ram = m.memSlot('ram');
    const at = (name: string): number => m.signalSlot(`cpu.${name}`);
    this.slot = { addr: at('addr'), rw: at('rw'), din: at('din'), dout: at('dout'), sync: at('sync') };
    this.regs = ['pc', 'a', 'b', 'x', 's', 'cc'].map((r) => m.design.regs.findIndex((x) => x.path === `cpu.${r}`));
    m.writeMemory(this.ram, Uint32Array.from(this.image));
  }

  // For each instruction that starts: 0, its cycle, PC (the low byte first), A, B, X, S and the condition codes; for each
  // write before the last of those: 1, its address and its byte.
  run(c: Case): Uint8Array {
    const { m, ram, slot, changed } = this;
    for (const a of changed) m.setMemValue(ram, a, BigInt(this.image[a]));
    changed.clear();
    m.design.regs.forEach((r, i) => m.setRegValue(i, r.init));
    const drive = (lines: number): void => (['nmi', 'irq'] as const).forEach((l, k) => m.setInput(l, BigInt((lines >> k) & 1)));
    drive(0);
    m.setInput('res', BigInt(c.reset));
    let pc = c.pc;
    if (c.reset) {
      m.settle();
      m.clock();
      m.setInput('res', 0n);
      pc = (this.image[0xfffe] << 8) | this.image[0xffff];
    } else {
      m.setReg('cpu.state', 0n);
      m.setReg('cpu.pc', BigInt(pc));
      m.setReg('cpu.cc', BigInt(c.cc));
    }
    for (const r of ['a', 'b', 'x', 's'] as const) m.setReg(`cpu.${r}`, BigInt(c[r]));
    c.code.forEach((b, k) => {
      const a = (pc + k) & 0xffff;
      m.setMemValue(ram, a, BigInt(b));
      changed.add(a);
    });
    const out: number[] = [];
    let whole = 0;
    for (let t = 0; t < CYCLES; t++) {
      const line = c.lines.find(([at]) => at === t);
      if (line) drive(line[1]);
      m.settle();
      if (m.signalNumber(slot.sync)) {
        const [at, a, b, x, s, cc] = this.regs.map((i) => Number(m.regValue(i)));
        out.push(0, t, at & 0xff, at >> 8, a, b, x & 0xff, x >> 8, s & 0xff, s >> 8, 0xc0 | cc);
        whole = out.length;
        if (!DEFINED[c.mc6801][m.signalNumber(slot.din)]) break;
      }
      if (!m.signalNumber(slot.rw)) {
        const a = m.signalNumber(slot.addr);
        out.push(1, a & 0xff, a >> 8, m.signalNumber(slot.dout));
        changed.add(a);
      }
      m.clock();
    }
    return Uint8Array.from(out.slice(0, whole));
  }
}

export const digest = (b: Uint8Array): string => sha256(b).slice(0, 16);
export const joined = (parts: Uint8Array[]): Uint8Array => Uint8Array.from(parts.flatMap((p) => [p.length & 0xff, p.length >> 8, ...p]));

// What MAME gives for each unit of UNITS: the first 8 bytes, in hexadecimal digits, of the SHA-256 of what its cases give.
export const MAME_SAW: readonly string[] = [
  'd3317b69e3832ca9', 'e0b4e5f693da9d3e', '3925f6c887b0980d', 'fc9893bdb410aa32', '15a5e8ae8dc19010', '4ae0a613a9b56e9a',
  '7c6c5e383d0864c5', '519f40e8c62b4d87', 'd0e4907759391f71', '7100fd2915285365', 'b9b6aade8d922e59', 'ff68e3cce6dda0f6',
  'ea56b30ae2bd423a', 'ca8dfffa90842ddf', '951405c8182db00e', '69ecf42349b8042c', '57e823cfc0465cfe', 'd722a26b97ce5378',
  '3a98a704bd799b98', 'c509f39e4d1847e5', '328a2034590afb82', 'c3fd7e446e477a22', 'b4b9e167cea9b3ca', 'ef9071ac8617e22c',
  'fb474fd228da8313', '01e8a25e5ef9ac65', '0abb18c31f64bb0b', '6631a8d154fbddc0', '88d2c1e6d7e970eb', 'c389df0672076776',
  '431869c4a25265e0', '00413f7e80561510', '96e061eca0bbe5a4', 'c9b89fe6df5e0002', '7f66e97514ccb044', '6765bd504331a443',
  '077eee5148403386', 'be0a86fca9857486', '63c66da80c88d5bc', '32e92bbcfef5d3d5', 'cbc7a4684aa2274f', '88ded2774fc3e8fc',
  'a6e1d6d956d1dedb', 'c0e86a7e7688bbce', '080f35eb62ffa1a2', '96f25189d8458ef5', 'cb64b9f58686f333', 'a9f6d5613cbc29b8',
  'e2eb81cd6120ae78', '4d622e3f4f987b7b', '1dfbf48099bb550b', 'ab4fd04df3aebbd4', '6873e07874583ca2', 'ae961a40ac28d4d2',
  'f4dcb3da1ac54045', '069bc0955fc88a19', '9a7708268c3e08f0', 'b1dd337d95c76ac8', '3a5ba164eb556235', '2b9a7d582d6446a3',
  'c17e77d1c738130a', '80de704a30b4e02e', 'e65033840ad0fdf3', 'abb1f7a122bc28b5', '25d676b9440945d6', '7892e4822668067b',
  '3656e29d2d44e49f', '19b360330abc4154', '06e6ac41a5d2ffd0', '95960290dc5a6362', 'de017ab63262bf60', '60adbe35aacdf339',
  'f72af65e454b7e00', 'd9add293de030f42', 'b37078f3c036a929', '2b8e26efeda6fde9', '61d90e14ceb2b69b', 'bbb744aa7e585503',
  '5c535f7dc59a07b2', 'fb37e9d3c2670857', 'acff121e1f25d57c', '640f66faa98c3718', 'd41dee6b78aaa1ca', '8a6301da3fb83860',
  'b9b3ad681b593dcb', 'dc3b8f892d54839b', '1dfe88224d7e5897', 'd2c73bda437b5ad1', '0df027aa39542569', '8122544eb309afbd',
  '9862823b7bbad8e3', '2f228bef79e5cf78', '91dc7a1134c0de56', 'f12a240ddc0242be', '4eb76fc5009284e6', 'a6368e7742b133ee',
  'a8308cf4f71319a0', 'a2bec565e4a3e6f3', 'a2bac35fb7c7e875', '6d4956cd23678799', 'f85fbf69525162f9', 'cd7a694130a498de',
  '1c7e419cffc40e16', '918e0351e6a92347', '1ff223b8aa99c164', 'd1d18ef637cf80c5', 'cec7c22185c37d23', '66449bd9b9713b7f',
  '5bec72d597f3d1d6', 'df78bea4ab0c247a', 'c5d984b81acbe462', '5c608ee07f814eca', '78b1d36209d9c7ad', '5151aaecee9ff219',
  '3ada4e98704806d0', '63b007d9fe1674b0', 'e2a57a0e0b202524', 'aa87e984a196432c', '5f26d63a49407389', 'a483a8dd9a0dff63',
  'c72079963ba852a2', 'e4916f02f132a5c6', 'cc72d68b867dd3b2', '519f8eeb9ac32e93', '026a3ab5b7157e93', '93f2b7cc53a0679c',
  '9bb6ed8003256787', '9b6c74722143f7e0', '148936d72d92c1cb', '385515c9d16fdef3', '78db95ff053e38dc', '62bcd4033a16f18e',
  'ae536c3096eda01c', '54020b0d734f68f4', 'e345845a1845610d', '084406143636cf53', '22bc987ef7888903', '82cc6ff08a407dce',
  '6346e958f8854b88', '0b6303cd30aacbf5', '203dd791d6985339', '9ddb154395f9a1c9', 'cfc256e0271f1280', '624fe3ec18823c80',
  'ccad6b94080d5ff1', 'ca86acb50e3cf7b2', '3165c2842f03162a', 'e414d0dd89aee6f8', '72d1ea7bf526495c', '1ae4b0f5d398b5e4',
  'd960ad5e3a01ba8b', '305cf0347399ce69', '1d589fc755e0f501', '7a285d6b4b5bf3f5', 'd58f38293867c5dc', '8d0a398de3da4eb3',
  'ec57f0eb27d4934f', '31a5abbcd99bfd15', '24564e8b4c7759c7', 'aa47786772cd9838', '26729959d9ef208e', '70003a1b126d20c7',
  'b8cc46ec1d1f4f1f', 'fb27c990b4552fdb', '8bdf63d8dcf86bd3', '38b1394dc3aaaf33', 'b7f58ee96f7aea8e', 'a765c79e7c4522ba',
  'c904a227d8d8fa69', '67b3e1ec4e0bf873', '31f5ad7e7445cfcf', '90c656bed637d789', '336f44a735f1d69e', '682665e7264fa26f',
  'b9e53b0958aaaa4a', '6efc029e8f04cf2f', '732469b847365f1c', 'd4f90031c1aede63', '0d5bc7af6dffcb69', '93b2cd6c8fc4f32c',
  'ca177496c20b3cf4', '0bec329203526c42', '2051b01039bb7378', '56a3b7df76e92689', '5dad02c878514814', 'e67fa89b68632250',
  '9953256a73819298', 'a3242f6ca783c2dc', '76df4c36067028c0', '9889b7b213b54c1a', '410ea611b32a4e04', '4a3b6ade99179d85',
  '817848a8c5169f4c', '65dc84d913da8a1b', 'b64daad327fce20e', '9efa0f1d821d8a8e', 'ba3264fb3a68c197', 'acd28666da31b840',
  '6aa4f6e380f9d22d', '9027b1fe1bf157a2', '7c3e9789c265cb92', '3928d0e32c1b837e', '78ef0823ea200e6b', 'fb191bd2bb1fe817',
  'ae4ec1833dc1105e', 'a03f305b5693afc8', '0ee3228ddc0d36af', 'b8f1a575a7f85b59', '7304a0e2f4027e92', '10f8e52b725acf3e',
  'ac4a43cdd9b4a39c', '5aa6ce52f7dea1d7', 'fb8f92dd5f25121a', '63cf369b0b69a119', 'f685878b6e120d46', '32ad73133a45bce9',
  '5840ee8e00dc7c8d', '4d5a29cebc8c5432', '0712e47594826c9b', '9e6f1bb0363bf70b', '2e6b6d3e98190150', '71b0b605410a80ba',
  '0cff85a05a1a8679', '37dd05acec0aeb66', 'f255a876e9f3c3bb', '4bf8d1bfdf713f2c', '2b4fae16a0cfbadd', '052771e046838c5c',
  '874054ac5b749af0', 'cd9bd9a5455367cc', '7bd10b9b2d18500a', 'ae54559de8013135', 'a6839a2ff3dd0c49', '7d5944d9073db812',
  '15b5113d48b28190', '54d4c475218f649a', 'b0417e0a51d358f1', 'b3822a7b41db0597', 'ce31d385445d1f5c', '87d8558554f8527a',
  'ccc01ade41d2c085', '6157c66d575636d1', '5b13b1b4b71f961b', '9568f3e09e14dc0f', '1d57b85683ab3446', '4e8390ec14d9b6b8',
  'd7aa624427bba026', 'b009ffa296602e12', '89fc646c573fef38', '9dd31736b294541f', '7e8bc2f478a270df', '08c451b1c0711cb4',
  'b6b55b975669f37b', '74c2f69282c60279', 'c674acabd78340d8', '93e8e198924825fb', '438ae3b7426e86d8', 'b4ba4f48eaca1a90',
  'efccd38dfaf22e18', '07ebf4e883afd581', '5b2a069724256350', 'd571ea5def78dd91', 'e568e096d0ce8228', '19fdb9ded6d17dd8',
  'e02947042fc48868', '6cc3d1a4e5754172', '31f8cc3c0e0892cb', '7a183f452fe1fa5d', 'b52c869014288b48', 'c28d79da83a5e239',
  'a668461f98f96722', 'd7f37f1d94b641f1', '38476e2677ad18d6', '1603d6514801963d', '8bdd492cb40186f3', '5c752185c7eb5c45',
  '6296810b1f7c2cd4', '3ec8d9780d36089b', '46a14f39fe41d93c', '1b34ef9463542ff9', '39d89997594d1c3e', 'df19b24ed7a76d13',
  'cd59c52f524dbb51', '69f1af9c5c59bbf0', '489ca6b3f758da82', '3ad2b3d6cd84d4c8', '52a791b5ec43c8d8', '6d0321571f039d1a',
  '4ecf3f44ea7d2e9f', '33e18ebafeda9e9b', 'd5957b40fd4464ab', 'edbc7d968619abd2', 'b921f9c719327af1', '2465d771362f1047',
  '124c9b5083dc0de0', '4a8c7aa81a49a51a', '3faf9fba2a408772', '2c730dbb9a12b390', '843300118d93bef4', 'ef00ba9bd9bdee78',
  '491bf86d227e5fc9', '5b1e806896080d7d', 'fef8f60aed6565d8', 'dbc12a382e191d74', '4fec630733a84273', '169b863702640a34',
  'f61da70addb2a307', '3d730e4d40738c6b', '412a75554abe14a4', '1e76f41137f84963', 'f651af2b48ede41b', 'ba113762929a8438',
  '9f6d5b1827704021', '8ef6f2a307491878', 'fe9bb52714373f56', '309e34df07e165de', 'ec3cfbb8b13f6f3a', '50d9db4f4471d384',
  'ab8b0e8dd74eb550', '70c7d0e243a2ae37', '4943878d8a0e8d54', 'abf0fb03e4fbbf39', 'a8ff7f99323cd90f', '7aa2f26e6676ee88',
  '6028848668c89a3b', 'c9a0d746d8799dc1', '7af542e53005ae75', 'c714c193097c0c8f', '3cde219de6474cb2', '94833768e4dd58ab',
  '72786de0d7627f9c', 'dcbe1b4c59609dc3', 'e7a51dd3980c3867', '28387a386077ac9c', 'd293fd5980880280', '1d1365166e3023b9',
  '7e890936531f0a2f', 'c5d66876f8ab6b35', '938653c56ee75cec', '543e9e084ac17f86', '291cb423a6157f2a', '686cb9ede9e7011e',
  '1679868e9ffb33b3', '1c57e52809a845e0', 'c60af5cce3987931', '7b8027068a7096cd', 'fbc4505c2876efc9', '37c0998515796143',
  '6e578fbc89c0f8b3', '36e501069c8e540a', '0de3a6dfa93a38c4', '401ca5f28fd01514', 'c5a0d02805815c0d', 'e1eb52273568533a',
  '50f2bbf27109d21d', '4812b557d4348230', 'b538649c26fff907', '15be20e769dbbd0f', '4d9027fce833d758', '40425e15b01502f1',
  '5d58460eea8b7912', 'f9a689a9d230638a', 'd1a384cabd7e5146', 'a751ca469a7f84c3', '7c7d8bf98995a9c4', '7da9ee4b1e806461',
  'd2cf105e15778c2f', '8b3c022bcb2194ba', '9bc6531d656c3f0d', 'ad07692233b777f2', 'c95b71bb6d45d45b', '2a514a0046bd4047',
  '42f024a4641cf126', 'a8fc4cbb8655da02', '24dd20511344e6b4', '06a749cadb7e6a1a', 'fc4ea3d2c80b06dd', '9034e239581c2863',
  'c4ca4fd63e648bb4', 'e7b9148b153eb697', '3edfde386597adfb', '79f517826bbb81b3', 'af7dd48cbfee267e', '7e97fe5908579fde',
  'e06aaee35de50053', '35f0dddb4ca6911c', '8ec9e9bb5bd53414', 'beaf66f894d1988b', '28dae6c68042d94b', 'd314bd8ea20e770e',
  '0d5739c2328a803d', '6933dbafe9642bad', 'e57054c00d0a1baf', '68e6fa02e3b68c0f', '8fe3cabef06ed97d', 'f77a57f2e03ad421',
  '324f11b46b63ac34', 'b785e7558f20ba0c', 'f88013af21b9caca', 'de85c42355f75f28', '9af5d240f06f87cf', '680aedc856a473d7',
  'c26abc6b703d3f69', 'ef6d1f4969a9b400', 'ef55ef17c7613d27', 'c3eee488eb39e72b', '5f238b3bbca92015', 'e6317f22c639ac8f',
  '72243ddad8462c01', 'f0e1c59f39e64a23', '0c544bfb3930c222', 'b096cba081201407', 'a545fa78adb93fc3', '3fcb9120c5742e08',
  'd47805d7bbefeab2', 'aaef787d49de4864', '6c723c5c2f05d377', 'ab7f61b6bdc6360c', '4604e233a4254401',
];

export const m6800Mame: Check = {
  id: 'm6800-mame',
  machine: 'm6800',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const runners = [0, 1].map((k) => new Runner(wasm(elaborate(sources, `m6800_bench(MC6801 = ${k})`))));
    const items = UNITS.map((unit, k): ItemResult => {
      const ok = digest(joined(cases(unit).map((c) => runners[unit.mc6801].run(c)))) === MAME_SAW[k];
      return { id: unit.name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['it differs from MAME\'s'] };
    });
    return { check: 'm6800-mame', unit: 'opcode', items };
  },
};
