// The 6800, the processor of the MC6801 and MC6803, and Hitachi's of the HD6301 and HD63701 (machines/m6800, root m6800_bench), against MAME's
// (src/devices/cpu/m6800, BSD-3-Clause) at MAME_REVISION. The corpus is UGM's own: this file makes the cases from a
// pseudo-random sequence. A case is an instruction with registers, condition codes and, now and then, changes of the
// interrupt lines, in a memory whose other bytes are instructions too. Both run CYCLES cycles from it, and give
// for each instruction that starts in them its cycle and the registers at that time, and each write between two of those,
// with its address and byte. (MAME runs an instruction at once: it has no bus cycles to compare, and leaves out the reads whose byte
// the processor drops.) The unit of the result is the opcode of one of the three processors, or `reset`, whose cases start
// with a reset. Each has the SHA-256 of what its cases give in MAME, driven by test/m6800-oracle.cpp;
// test/m6800.test.ts compiles MAME's at that revision (fetched at test time, never stored here) and requires that it gives
// exactly these hashes. The check runs the cases on the WebAssembly tier.
//
// Opcodes that Motorola leaves undefined are not compared: a case that comes to one, in bytes that it has written, ends there.
// The HD6301 has an interrupt for its undefined opcodes, which are compared as the others are.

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

OF.push(range(0, 255));

// For the 6800, the MC6801 and the HD6301, 1 for each opcode that is compared.
export const DEFINED = OF.map((all) => Uint8Array.from({ length: 256 }, (_, b) => (all.includes(b) ? 1 : 0)));

type Kind = 0 | 1 | 2;
const KINDS = ['MC6800', 'MC6801', 'HD6301'];
type Unit = { name: string; kind: Kind; opcode: number | null }; // null: a reset
export const UNITS: Unit[] = ([0, 1, 2] as const).flatMap((kind) =>
  [...OF[kind], null].map((opcode) => ({ name: `${KINDS[kind]} ${opcode === null ? 'reset' : hex(opcode)}`, kind, opcode })));

export type Case = {
  kind: Kind; a: number; b: number; x: number; s: number; pc: number; cc: number; reset: number;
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
    const waits = unit.opcode === 0x3e || (unit.kind === 2 && unit.opcode === 0x1a);
    // Of the lines NMI changes, or IRQ rises, or both rise at once: MAME looks at the lines before RTI, and not in its last cycle.
    const which = next(3);
    const lines = Array.from({ length: waits || next(3) === 0 ? (which === 0 ? 1 + next(3) : 1) : 0 }, (): [number, number] => [next(40), which === 0 ? next(2) : which + 1]);
    // MAME looks at the lines once more between a reset and the first instruction.
    if (unit.kind === 2 && unit.opcode === null) for (const line of lines) line[0] += 2;
    lines.sort((l, r) => l[0] - r[0]);
    return {
      kind: unit.kind, a: d >> 8, b: d & 0xff, x, s, pc: next(0x10000), cc: next(0x40), reset: unit.opcode === null ? 1 : 0,
      code: [unit.opcode ?? 0x01, FILL[next(FILL.length)], FILL[next(FILL.length)]], lines: lines.filter(([c], j) => lines.findIndex(([o]) => o === c) === j),
    };
  });
}

// A case as test/m6800-oracle.cpp reads it.
export function caseBytes(c: Case): number[] {
  const word = (v: number): number[] => [v & 0xff, v >> 8];
  return [c.kind, c.a, c.b, ...word(c.x), ...word(c.s), ...word(c.pc), c.cc, c.reset, c.code.length, ...c.code, c.lines.length, ...c.lines.flat()];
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
        if (!DEFINED[c.kind][m.signalNumber(slot.din)]) break;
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
  'd47805d7bbefeab2', 'aaef787d49de4864', '6c723c5c2f05d377', 'ab7f61b6bdc6360c', '4604e233a4254401', '4f3e0effbf20c296',
  '747986f830f564c6', '3b921deed5ced5e8', 'd3da71b17586e468', '5785604d37fcc74b', '0246b986b1de5d3d', '2b47e264dfbb7613',
  '8536d363c1e1a624', '65721b4a04eaa3dd', 'b841fba13e986628', 'e8c56da871b0dfd8', '2a37ea801580350e', 'b59a0cc2ed7cb43c',
  '93d9be5c432578e8', '5d42ad3622483b0b', '628cfac6e41106ef', '57c750300f90dd9b', 'ed2f2d9e45bcc07b', 'add4b11adc79d439',
  'd2160ae51ca60296', '6426991d86bac08c', '6ba021215fd034cd', '743d9c2b6b228b91', 'afbcdca25384d61e', '8323b10c433feb9d',
  '2ab0a34bb10947c1', '47b7026aafeb3f0c', 'a9efee7903d142fb', 'a7996a55d1212890', '707f12b47bdc264d', 'ea4006edf8ef45b5',
  '6cf0a492463a8c5a', '103a5e2103f67439', 'deb3b0a4ea9080d5', '321c5f0b2ecbb68c', 'a438edf09b951eda', '16224a8450bfa3f7',
  '4971a8c8b9ff8090', '6e4aed100c9ef7d4', '79a0a49f00a7c1cf', '7008d5499ed1567f', '8435535cc4430e60', 'bc9e19da01e90e7e',
  '76b1079bc788b8f0', '2764b938b8a2f4d5', 'a3f946014a95b332', '5bc13848b27f3564', 'b9c1578d0daab8d1', '1df54a447f82c011',
  '463a80a8b46a45d3', '7d104cc8d1f23189', '89f54030ecd660cd', '6a37ad50da438d23', '054cc95ad0afd60b', 'c1f0ae1b901e84d2',
  '7d26fc90703722a3', '001ee4b993ff6d9a', '6b9670f264140703', '1f7d346774cd2da5', 'ec4c07d328d15ed0', 'e2c2a51b3e2d3a67',
  'e6842ead3974c636', '421239df16c9a4b6', '50ff97ffe7a84a6d', '523e35bc18f0be7a', '9a829bea0a2b3e85', 'ead0ef4f505681ba',
  'e14829c3bb7f57e3', '3dffbe7ca1a2ddce', '50a02b72834d9853', 'f4721c7c424c1128', '7f288c38e676cdc9', '79d00746d97e45ff',
  'c47f52d9b587f12e', 'a7fe1a0756e29121', '3a9dc8e0d1eccc65', '87cf84faa79677a7', '5f84cd3923767273', 'b80bac5b0245f578',
  '8e3a772641693b99', '94e74b186ab9eb91', '6d821969ed961bcc', 'fd53d525e2155acf', 'cac5767b7a447a92', 'fc51ffc6f33e8a9c',
  '5bbcafc2be7de546', '7984b307721fb329', '3d141aaf3526a411', '3a2bacbfdb1541c5', 'b06f3e320ce1796e', '9e0996d52e788fa5',
  '73c965e9cd075ec2', '48954561e9b8525e', '380167d34c0d58bd', '05f16a952952a3e7', '8b41a110f96f74c4', '6d43a300197dcd42',
  '797eb225b56cba48', 'c762c93dc879c3cc', '9f65b90f0b4312f9', '05b4c871c2fae78f', 'd910bd4bd53e2d96', '2f93e52ad3f1b705',
  'd106dddb0548f545', 'e40f6f54982f0df3', '27c4bb9f79e89795', '0e3d8db96e0619f3', '5699e4356b345c5a', '1573396bd7a77c7b',
  'e2746b9d8a3b7fde', '9aa3a547abc6ac4d', '03a15f867a43fc82', '1a621fae6b577902', '50e0576721384dd5', 'ec9b4169b323d27d',
  '145786a1f831089c', '96311cb490ffd5f6', 'b16129631f028079', '12ce732fa3ff8ed4', 'c9776b3884f7e087', 'a410b6d6d0c86360',
  '5bd15819094453a4', 'ccfb168fd5cb4f89', '32bd6fc091f28b6c', '98de7ecd28e87bc4', 'f4d2e8a4af24a04b', '97a8120311fd6348',
  '648a813f93845dc9', '38a439dc81b7f38a', 'eef2577c0551d66b', '5bc9807a01c564d2', '7b0b5030be0cd366', '7f37cc3eae8bb8d7',
  'af37988587b1497e', 'e9776f3f4e9b3d14', 'e96223d4c9c744c1', 'd1232474ab975649', '671d2f73e73017ec', 'bf0a80b5ca179948',
  'a0a70529f8620861', '411ffc587bad9947', '6928c1316c4c88ff', '688082da878b7eb7', 'e75adcafbda89e3d', '3edbf4fd7e3cbb0b',
  '18e04ddf3502835b', '1783f6c29f38da0c', '752c45156dc50154', '2cc976f46f938637', 'db11a46b06561234', 'e6d649b072ede74d',
  'a77743800a081bda', 'bfbdb7c87fdcf3a5', '59a1c54e4ea3d555', 'ed140da23ba1e94d', '653f141474889f83', '2eb226cd9580bab5',
  '2e8815794f260cbb', 'aa6ba11adb2c2bc8', '694169de25c07606', '1755eab4c9f1da06', 'f6ff323abc4b1e16', 'cea260bdba85e9e0',
  '3a9703642341d8ef', '6e94472c5ab2bea4', '1f1c8c7ec14c89d9', '473d8c56ab6f1a31', '4ee8de652e0ef257', 'e2ce1e164508a76d',
  '9e8b93dcea974d2d', '35d67fb332709a5c', '0b146ad87b909287', '2079e9bd763f72fb', '43e55ab4661fd909', 'cd1347d1c359d088',
  '26d6545f9c8b0db7', '4133c5fe974c0239', 'b7c1c9a84b1752d2', '9c9187793b6c2a06', '868a2a450beaa664', 'eabaa6808578a6ca',
  'e184daaa24232b51', 'ea5b1173411c5343', '642b50b3e10e31b0', 'e7ff5aa59f38dac7', '9d7e710e26e62d5e', '0bd864c607f91ef9',
  'c2efc7819a89ffcb', '03e440cd13fda5c7', '98aae20a4657bea9', 'ec5e0c300fe7dd4b', 'c54429f89b5e1846', '34b1cc51f321a3b8',
  'fb325e8ef7f5d9d0', 'ee94d0ca1692e761', '1fdfb3ac2452c027', '25a710d88797cdf6', 'de61b76fd7380c5a', '0e9eb51d353dd956',
  '3156738c9f4655eb', '12b8e796cfd1fc5b', 'e219209c68628f9c', 'e9926f7e5a9f23f8', '918d74fcf1075133', 'f995d7cd2adc17c0',
  'ea5432c24ebb96f5', 'ddbfa53d59b8ac00', '98dab74815a2894d', '179291a22d3d3ce6', 'e8ad60552b4dec87', 'ebcc0fe5f3c718a5',
  '3a96cee47430fdc3', 'f9164055ad509bbf', '90708065ff669644', '7790cb4f17a56113', '8eb38db946ced392', '878eff065d636d65',
  'be7abe951d50edc8', '8285dd9afeba1551', 'd4a9a8c9bfbb6a15', '76c79ed734e8bfc5', '5ac58ca676717fa5', 'f12f415ee3ba2675',
  '09594b1e00b6aa67', '3b5e9bba20c25700', '4c7afa610854d45c', '2ad8ccb3a33dd9c4', 'a7f416553cc34b5f', '3be1243a32cdafa8',
  '5d6638bec1173c84', '1ee72b09aa0a544f', '4fd181d8958177b3', '33dfb565e6d087e4', '2e7437e3cc338af0', '33acd257318ebfd0',
  'c9fcce76caa95952', 'eeb0e3f49b655f28', '5fdafb40efb6a6bc', '9bde27f58dca35ca', '7485671da38137d1', '8f021d0c5f63b9aa',
  '714f8a221765a36a', 'afd5d3daeeb95145', '25606e441b5eff2a', '8ee7ff871037218d', '5b69cb80a86a3d88', 'd089447e426c436e',
  '4fb554eae75fec04', '2f23740047e3754d', 'f237e114c388c4d7', '39df9ed369fddcb2', '2d80cc64a97e2921', 'adc89b3de52d7d69',
  '65904a9de5e541be', '812c5e3718edcd18', 'd0ac2d543bbbad6f', 'e9f9fd07e845b645',
];

export const m6800Mame: Check = {
  id: 'm6800-mame',
  machine: 'm6800',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const runners = ['MC6801 = 0', 'MC6801 = 1', 'MC6801 = 1, HD6301 = 1'].map((k) => new Runner(wasm(elaborate(sources, `m6800_bench(${k})`))));
    const items = UNITS.map((unit, k): ItemResult => {
      const ok = digest(joined(cases(unit).map((c) => runners[unit.kind].run(c)))) === MAME_SAW[k];
      return { id: unit.name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['it differs from MAME\'s'] };
    });
    return { check: 'm6800-mame', unit: 'opcode', items };
  },
};
