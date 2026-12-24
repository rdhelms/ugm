// The V30MZ (machines/v30mz, root v30mz_bench) against that of ares (https://github.com/ares-emulator/ares, ISC) at
// revision ARES_REVISION. The corpus is UGM's own: this file makes the cases from a pseudo-random sequence. A case is an
// instruction with registers, flags, interrupt requests and, now and then, prefixes, in a memory whose other bytes are
// instructions too: around it ones that push every register, elsewhere any of those that ares does as machines/v30mz
// does. Both processors run CLOCKS clocks from each, and every byte that they move, of code, data or ports, is compared:
// its clock, its direction, its address and its value. The unit of the result is the opcode, and each has the SHA-256 of
// the bytes of its cases as ares gives them, driven by test/v30mz-ares-oracle.cpp; test/v30mz-ares.test.ts compiles
// ares at that revision (fetched at test time, never stored here), with its clocks changed to those of machines/v30mz
// (test/v30mz-ares-changes.ts; checks/wonderswan-programs.ts checks those clocks), and requires that it gives exactly
// these hashes. The check runs the cases on the WebAssembly tier.
//
// Not compared, because machines/v30mz follows what WSCpuTest's README says that a console did, or an opcode is not one
// of ares's, or C++ leaves the order of ares's accesses open: the flags after a division, AAM and opcode 82, and a case
// of one of them from its first use of the table of interrupts on; opcode F1; far calls and jumps whose operand is a
// register; and opcodes 69 and 6B with an operand in memory.

import { elaborate } from '../src/elaborate.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { Executor } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';

export const ARES_REVISION = '99a40a48677075c4b6b120ef69c656fe48fbed98';
export const FILES = ['machines/v30mz/bench.ugm', 'machines/v30mz/v30mz.ugm'];
export const CLOCKS = 120;
const CASES = 96; // of each opcode
export const BASE = 0x40; // the number of interrupt line 0's vector

const hex = (v: number): string => v.toString(16).toUpperCase().padStart(2, '0');
export const OPCODES: readonly string[] = Array.from({ length: 256 }, (_, op) => hex(op)).filter((op) => op !== 'F1');

// The registers in the order of a case's bytes: AX, CX, DX, BX, SP, BP, SI, DI, ES, CS, SS, DS, IP and the flags.
export type Case = { registers: number[]; requests: number; code: number[]; unflagged: boolean };

function sequence(seed: number): (n: number) => number {
  let s = seed >>> 0;
  return (n) => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s % n;
  };
}

// The opcodes that no byte is but the first of a case's instruction.
const LEFT_OUT = [0x69, 0x6b, 0x82, 0xd4, 0xf1, 0xf6, 0xf7, 0xfe, 0xff];
const ELSEWHERE = Array.from({ length: 256 }, (_, b) => b).filter((b) => !LEFT_OUT.includes(b));
// PUSHA, PUSHF and pushes of the segments; without PUSHF for a case whose flags are not compared.
const PUSHES = [0x60, 0x9c, 0x06, 0x0e, 0x1e, 0x16, 0x90, 0x40];
const PUSHES_BUT_FLAGS = [0x60, 0x90, 0x06, 0x0e, 0x1e, 0x16, 0x90, 0x98];
const STRINGS = [0x6c, 0x6d, 0x6e, 0x6f, 0xa4, 0xa5, 0xa6, 0xa7, 0xaa, 0xab, 0xac, 0xad, 0xae, 0xaf];
const PREFIXES = [0x26, 0x2e, 0x36, 0x3e, 0xf0, 0xf2, 0xf3];

// The memory that each case starts with: code in the 64 KiB from each odd multiple of 10000h.
export function memory(): Uint8Array {
  const next = sequence(0x563330);
  const out = new Uint8Array(1 << 20);
  for (let a = 0; a < out.length; a++) {
    out[a] = a & 0x10000 ? (a & 0x80000 ? PUSHES_BUT_FLAGS : PUSHES)[a & 7] : ELSEWHERE[next(ELSEWHERE.length)];
  }
  return out;
}

const EDGES = [0, 1, 0x7f, 0x80, 0xff, 0x7fff, 0x8000, 0xffff];

export function cases(op: number): Case[] {
  const next = sequence(op * 0x9e3779b1 + 1);
  const out: Case[] = [];
  while (out.length < CASES) {
    const modrm = ELSEWHERE[next(ELSEWHERE.length)];
    const field = (modrm >> 3) & 7;
    if (op >= 0xfe && modrm >= 0xc0 && (field === 3 || field === 5)) continue;
    if ((op === 0x69 || op === 0x6b) && modrm < 0xc0) continue;
    const unflagged = op === 0xd4 || op === 0x82 || ((op === 0xf6 || op === 0xf7) && field >= 6);
    const word = () => (!unflagged && next(4) === 0 ? EDGES[next(8)] : next(65536));
    const registers = Array.from({ length: 13 }, word);
    const string = STRINGS.includes(op);
    if (next(2) === 0) registers[1] = next(12);
    registers[9] = (unflagged ? 0x8000 : 0) | [0x1000, 0x3000, 0x5000, 0x7000][next(4)];
    registers.push((next(16) === 0 ? 0x100 : 0) | (next(65536) & 0x8ed5));
    const code: number[] = [];
    if (string ? next(4) !== 0 : next(4) === 0) {
      for (let n = next(8) === 0 ? 1 + next(20) : 1; n > 0; n--) code.push(string && next(4) !== 0 ? 0xf2 + next(2) : PREFIXES[next(7)]);
    }
    code.push(op, modrm);
    if (PREFIXES.includes(op) && next(2) === 0) code[code.length - 1] = STRINGS[next(STRINGS.length)];
    for (let k = 0; k < 6; k++) code.push(unflagged ? 0x50 + next(8) : ELSEWHERE[next(ELSEWHERE.length)]);
    out.push({ registers, requests: next(8) === 0 ? 1 << next(8) : 0, code, unflagged });
  }
  return out;
}

// What a run gives for each byte moved: its clock, its kind (0 read, 1 written, 2 read from a port, 3 written to one),
// its address and its value.
export type Moved = [clock: number, kind: number, address: number, value: number];

// The bytes of a unit's cases. A case whose flags are not compared ends where it reads the table of interrupts.
export function bytes(op: number, moved: readonly Moved[][]): Uint8Array {
  const out: number[] = [];
  cases(op).forEach((c, k) => {
    const end = c.unflagged ? moved[k].findIndex(([, kind, address]) => kind === 0 && address < 0x400) : -1;
    for (const [clock, kind, address, value] of end < 0 ? moved[k] : moved[k].slice(0, end)) {
      out.push(clock, kind, address & 0xff, (address >> 8) & 0xff, address >> 16, value);
    }
    out.push(0xff, 0xff);
  });
  return new Uint8Array(out);
}

export class Runner {
  private readonly m: Executor;
  private readonly image = memory();
  private readonly changed = new Set<number>();
  private readonly slot: Record<'ram' | 'r' | 's', number>;
  private readonly signal: Record<'ends' | 'code' | 'addr' | 'wide' | 'store' | 'io' | 'din' | 'dout', number>;

  constructor(m: Executor) {
    this.m = m;
    this.slot = { ram: m.memSlot('ram'), r: m.memSlot('cpu.r'), s: m.memSlot('cpu.s') };
    const at = (name: string): number => m.signalSlot(`cpu.${name}`);
    this.signal = { ends: at('ends'), code: at('code'), addr: at('addr'), wide: at('wide'), store: at('store'), io: at('io'), din: at('din'), dout: at('dout') };
    m.writeMemory(this.slot.ram, Uint32Array.from(this.image));
  }

  run(c: Case): Moved[] {
    const { m, slot, signal, changed } = this;
    for (const a of changed) m.setMemValue(slot.ram, a, BigInt(this.image[a]));
    changed.clear();
    m.design.regs.forEach((r, i) => m.setRegValue(i, r.init));
    const [ip, flags] = c.registers.slice(12);
    m.writeMemory(slot.r, Uint32Array.from(c.registers.slice(0, 8)));
    m.writeMemory(slot.s, Uint32Array.from(c.registers.slice(8, 12)));
    const set = (name: string, v: number): void => m.setReg(`cpu.${name}`, BigInt(v));
    set('ip', ip);
    set('fetch_at', ip);
    for (const [name, bit] of [['cf', 0], ['pf', 2], ['af', 4], ['zf', 6], ['sf', 7], ['tf', 8], ['if_', 9], ['df', 10], ['vf', 11], ['md', 15]] as const) set(name, (flags >> bit) & 1);
    set('requests', c.requests);
    set('base', BASE);
    c.code.forEach((b, k) => {
      const a = c.registers[9] * 16 + ((ip + k) & 0xffff);
      m.setMemValue(slot.ram, a, BigInt(b));
      changed.add(a);
    });
    const count = m.regSlot('cpu.count');
    const out: Moved[] = [];
    for (let t = 0; t <= CLOCKS; t++) {
      m.settle();
      const ends = m.signalNumber(signal.ends) === 1;
      const code = m.signalNumber(signal.code) === 1;
      if (ends || code) {
        const address = m.signalNumber(signal.addr);
        const store = ends && m.signalNumber(signal.store) === 1;
        const kind = (ends && m.signalNumber(signal.io) === 1 ? 2 : 0) + (store ? 1 : 0);
        const value = m.signalNumber(store ? signal.dout : signal.din);
        out.push([t, kind, address, value & 0xff]);
        // Of two bytes of code, a queue with room for one takes the first.
        if (m.signalNumber(signal.wide) === 1 && !(code && m.regValue(count) === 15n)) out.push([t, kind, address + 1, value >> 8]);
        if (kind === 1) changed.add(address).add((address + 1) & 0xfffff);
      }
      m.clock();
    }
    return out;
  }
}

// What ares gives for each opcode of OPCODES: the SHA-256 of `bytes`, its first 8 bytes in hexadecimal digits.
export const ARES_SAW: readonly string[] = [
  '582bfdffea9fea68', '734cb82f9547cfd2', 'e13523dab68c9979', '529ebecd9ef882e2', '8c2a76237aea0fa0', '1cff417b2852f2f0',
  'e5cf0e12a26de453', '66b2f6f611a5b651', '99f8b0f6e1c3b449', '735e92823121a05f', '22d3076262f1e993', '64e05e0b2df336b5',
  '9622583dc4dc682b', '13b171b70eb86a8d', '6388ce4507154cfe', '0402349d28d567c3', '0b1b11e708a5818f', 'd99a2d93fe2f1df4',
  'df60423c79b7a2c5', '1b9f5afcbf1154d8', 'aa7b1ab2bf977f3f', '14f1b8d4b59435c2', 'c614e99a8a626f08', '099980df9e090a5c',
  'f33a49fce1b614e4', '8f5b629dccf79263', '7338326e7c99926b', '6aed2384cd251cd4', '902b838cac723576', 'a1a17215c97fc435',
  '72ade81913d5053f', '14319d2a141dcfd3', '060853340ecf56f0', 'c47e83aade77e3c9', '1fcf893b6f7cea88', '71135bd62dda9e92',
  'a6c6dba55aa515e1', 'c031273b0d44c4bf', '5e1b544357e5219e', '1c8bb8a2f65cb4ba', 'f2c07827da4d75d4', 'c75a83ada68a0b70',
  'ddf80d80ea05d230', 'f2843857e2ab852d', 'a7c12ff234f35044', '9a51df44941dec79', 'aed9ffe461b2317a', '0c1ae8dae30f80c4',
  'ea2de6a008908058', '5e329f50132e3ef8', '30427bcae52ea551', 'a9c0787a8c47a3e2', '4c3d00e34bf49549', '786ca72d64bf9f99',
  '505477e3f13c5b89', '7d93348b9176eb0e', '35d9d133d5e36838', 'd251674bfc8cba2f', 'ffd820dea71a6bcc', '83d8c506442ff8a4',
  'e26369e02cffdcbe', '5ea96abdfa123474', '85f8242bd9b165c3', 'aa81f5ff9305a600', '4ca3d65849a712fc', 'd7cb2dc0b81d5142',
  'b8d468499750346e', '0fb8f6dc8f8f2b4e', 'e47f40868c901e3e', '6d5a749a66ef93ea', 'fd7a9b716f1482ad', '65427f69f27961c5',
  '0275d973c2ea2ac4', '4efe63a1da12840e', 'c203da485f7c77ce', '754559b33db60c59', 'b06e398030f05b64', 'c5cbe2247e16f223',
  '0d173df3da8a8912', '47df5a76bcf5896e', '78311ac4d5b20d5a', 'cdedfec7d539bdc7', '572a37c754021864', 'c73fa5a73e792c31',
  'a8a8ca54e1e4930a', '5efd610f09584a21', 'f4d219134049db9e', '8e048c4e48dd3d10', 'd4aaf5a660b26a97', '16c3efa2d1904ea1',
  '08cba784610a1bf1', 'e0996711a0fc0904', '1e3b281b19498cc0', '23d8d3994e073782', 'c3c5c22e4ea0b8ba', '065da90847d86ef7',
  'a051964ad62b2d8e', 'd3f8f5a1ba3193eb', 'f138c642f5c57713', '9e99fcfb880c48cb', '9e7a0a75ebd9ce79', '213100ebfad85e25',
  '02f635712a290f6a', '2308da3369230316', '175278052ebc13c4', '2cb9dee21e823889', '85b91cc273361f48', '153dc3d7acbc152f',
  '705d9d07d17f9e5d', 'ecb95921872179e1', 'b7db14d769572d33', 'd0a7a8a89906917e', '0f9fe358bed6c198', '97683dccdb541be0',
  '31f71396604fffd8', '6536c70bc41323f5', 'c6058d5004182aa3', '6418a931a16eddf4', '54e6da726f02bc4b', 'e1f97c9040f55c2a',
  '48e66ccb4d3a2f24', '93a7198a0f4c6529', '934a01f8529b690b', '0fec65ada40e8ccf', 'a5a5e2b1993ee2e7', '723b43f179a35f50',
  '0415134b81b86d8d', 'ad105088d2c03623', '08528841d7ed56f8', '3086ce9e8d5a738b', '0979257a5bea3c8b', '63cd084432f615be',
  '4238d96acd8d2b90', '446088f3182897f1', 'df0637a1d069058b', '1a40644b4530c675', '75418f77661f5f93', 'd1b8d57ac45a8a65',
  'c3b0388084e6da93', 'b493c2b9ee3c5116', '1f3834934d49dd0c', 'a54f18c512c32493', '8e0fc7002118d8f2', 'b147e15bb5e6eb1f',
  '2faec1be666fa223', '8edc4cc31533f3ab', '41a224080432a115', '4570810e3ce78cec', 'b23fab7afcfc1692', 'a4d0edd2164dce4b',
  '7871b1785c9e1351', 'a0a9476403ed18bd', '256429d7afdbe199', 'a4eea22c44dcefc3', 'f59b3c95923c2560', 'a13ae01847901de2',
  'a07967e8acd9bb0b', '9123e61281030de6', '80a1b4028ea222f8', 'd554adf8bd745077', '091220640fc532cd', 'a4cc23a9f34c1411',
  '873dfbbe5f8dc742', '852618242a3e38be', '5124cf1c572e3b68', 'cebf61b6ac3c14af', '039d06111fb1059f', 'ca53a1c9efd9cf84',
  'ffc5f8b1dd9bdd27', '1e92f973ff33e6d3', 'bcad3fe1f963227c', '9a75ecedb8079e06', 'cd3ca06bc829fefa', 'ce8eb31480d450b7',
  'd0ab330ef529a6d4', '560f646a9efb61cc', '152b5fa348aa9f5a', '8c08f6e0d3e78b3a', 'e7d846a549c39de7', '0e9a8b790dc42f9c',
  'c3d8895354189307', '04792daf006cb538', 'ae8068a2d368be47', '3df1f187f836d7c9', '60665514c404cb84', '19edd65470afcb2b',
  '77f35981d3c47b81', '3164cff86602c812', '10eacebe91d8ec68', '3e74e9c0ba976cd9', '9aea176ec6d2a395', 'bbbced8af04c6619',
  'c00260e73bd19fbe', '34bb4c6fca12aa9f', '58ce7d7f9119d448', '60ce07261fa75436', 'bec9f2841446641b', '5565ee92ed7da0d3',
  '20fcd0b6d64dfa29', '8fe01053e667a287', '5940abb3e300f9dc', '2bf6e90fcc08822a', 'a3fcde83dd66148c', 'b32e0db310fa8acb',
  '9006b0b622e9198f', 'fe2bd83aed4b3770', '413191e2c5635310', 'eb9ba58a30b2b630', '6783fa281260008e', '8ebf6a26f9f68e9b',
  '772c4687372311bd', '7694aa0a79bbaecd', '5c443b5c024caedf', '07bf86d9b090d893', '33cd1a851f37b9be', '5086783867453b32',
  '42beecbc7af12fc5', '813b643a814e5669', '718243d0ea52a59a', '2475c3b65e62df2a', '44a68deb8f6e3065', '94006e2d5ed80d1d',
  '29e35d3bb6417758', '9e4f94d4a5d1ce05', '9ee1146006256422', '2df1a2e7692a7c86', '79ab03fd1dfb9daf', 'c6f0b61d092b98b8',
  '993e4600c157bc68', '0fd421614b03e06b', '82ae72905d1c13d9', 'f76877b59e316c4d', 'bbdcbf44b27fe756', 'e06d6948e5e80bf1',
  '33175606b6c6a343', '5dafb8e86225ad47', '199c4a2611dff07b', 'a05978193c039407', '71e3903b97a54d6d', '5f83791d5185678d',
  '22892a746e155b4e', 'cb5bc43fdd06c35c', '2a666f35c45f53e5', '27e234c1153ff920', 'a48c486d6815d8da', 'a63ba46a6e98fa57',
  'f64b3000edbd0f59', 'a4383b1fbb183705', '2f3d58320dcf3a28', '8343bb44a45a10a8', 'ef950d7c18e15d84', '1ca95c583db2e199',
  '6fe081af41e44afe', 'a2037794b4f7c083', '52a7b006f882eee8',
];
export const digest = (b: Uint8Array): string => sha256(b).slice(0, 16);

export const v30mzAres: Check = {
  id: 'v30mz-ares',
  machine: 'v30mz',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const runner = new Runner(wasm(elaborate(sources, 'v30mz_bench')));
    const items = OPCODES.map((name, k): ItemResult => {
      const op = Number(`0x${name}`);
      const ok = digest(bytes(op, cases(op).map((c) => runner.run(c)))) === ARES_SAW[k];
      return { id: name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['the bytes that it moves differ from those that ares\'s moves'] };
    });
    return { check: 'v30mz-ares', unit: 'opcode', items };
  },
};
