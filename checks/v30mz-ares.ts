// The V30MZ (machines/v30mz, root v30mz_bench) against that of ares (https://github.com/ares-emulator/ares, ISC) at
// revision ARES_REVISION. The corpus is UGM's own: this file makes the cases from a pseudo-random sequence. A case is an
// instruction with registers, flags, interrupt requests and, now and then, prefixes, in a memory whose other bytes are
// instructions too: around it ones that push every register, elsewhere any of those that ares does as machines/v30mz
// does. Both processors run CLOCKS clocks from each, and every byte that they move, of code, data or ports, is compared:
// its clock, its direction, its address and its value. The unit of the result is the opcode, and each has the SHA-256 of
// the bytes of its cases as ares gives them, driven by test/v30mz-ares-oracle.cpp; test/v30mz-ares.test.ts compiles
// ares at that revision (fetched at test time, never stored here) and requires that it gives exactly these hashes. The
// check runs the cases on the WebAssembly tier.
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
  '42fb10d7ca35606b', '4339acc7fc68bc0d', '0bddcf63e261192f', '3ce16e173dda8ead', '18208d1483c6b1f5', '3fbf33473f8c2803',
  '63ff2ce1cf6f3127', '6d4e5d544c4cc82d', '89ba577310714167', 'c0349ed10ed872b7', '380a9a7b556e078c', 'a7edb2c3d271168e',
  '1acff2cc1bfbde92', '5c007278450af5ca', '61d3af316b204a6f', 'fb8a5d07e58b1d4b', 'b426501eaf46e3b4', '2ebce2f86a28dc43',
  '21379888237bc803', '991089eb07859390', '83df3edca457cb10', 'fe20674ae3c29041', 'ab1a90c401aa03d5', '34921ebbc2242fed',
  '792988c0cb1b9753', '8dc2b3c699706d81', 'f79398dd6d6852c3', '782160b47b4da2a5', '7c9f8d988281f335', '39fda24779fe8921',
  '87035793623b0ad9', '401a7b121e135eea', '943b5c1bd0825d0d', '36817967bc30fcfe', 'e96976edcd530a82', '74d323492961e32f',
  '02c29e38cc1af5d1', 'eb00a895018a1f9f', '73cae2fdb7d79933', '82f95b72005d16a5', '0893174acdbdb45f', '83e9c49edae86434',
  '569aa1b1e95da0f4', 'aff145e3f8681f39', 'bf9b6f503ed529cf', '9970b5662dadcde6', '9591213ba7d87d92', '61da8eac2eff0efe',
  '993653118762fa8d', '933c04e97cac7c29', '1becf27cad6070d7', 'a07adc911ea7f782', '2dbe34798bc34e88', '60f077411807642e',
  'bece33d13f0af0f0', '25a29df897a85106', '0743d6096720df8b', 'c0000bb10df942b3', '048ea3401e56c5ae', '3a6bf877687d64fc',
  '18a7fbba3c0ab021', '74c2529cdacbe383', '6cb07e68233a7e6f', 'fff822d92f292e7b', '3a1d62c5b5a2d46d', '159b66cb99a5d931',
  '6ab56f20e454476c', '83763ee03ca0f1e4', '2cb19658755c5c89', '925e9bd9162cc135', '218bedd71404271e', 'b87acf3bc0dcb9f9',
  'cdbadacc0e230ca4', '3e55b17890557b00', '50aabd8950bc9700', 'afd5333d8a963d02', '3a59c4b243f82428', 'f9c1b4bf0dfe8dc8',
  'b3d07ef5dc13f90b', 'c899bc6ac4600e1e', '8c16ed0de8e3686c', 'bf211c94d0843701', '3bb80fe79acb49c6', '4ebca69c2335c40d',
  'c8c7ebd3b0397322', '656156fb9aa4ec95', '4d77afcd11219440', '7684ca33b8aa0738', '752e5096e09e4ef5', '128cc13a03fce248',
  '4a161a29d7ef9c67', 'fad509c8f2e2f4fe', '06c9472eff38075f', '45667cacd9e5ec59', '6ea1f9a464d352e1', '54c738531e0f8e4e',
  'd690b868bd797811', '05f2e776813e2699', 'c0fc2f48239ae920', '44418e3a137d201a', '1b1148cc0efe1ea7', 'fcf88c2c23c014b4',
  '338ebe32f2fe0028', 'b2bb0fcce500cb4a', '038ffe0dfc93c5ab', 'e5fd80b8cb33dd24', 'd573241d3c00a9c2', 'be3091f72837de4f',
  '5ca42f17065e7a28', '3ddf87c72ab01196', 'c7d7ade45b3005b3', '897096894709c004', '058e1b5b97f02e70', '06e858bc8b0abf7e',
  '4f8827ae15774ec8', '9cf8adaf7ece7b91', '90380e4f271113bb', '14785cffedb6e11f', '58f31d1f28136b77', '6635f8ba9015bf56',
  '5e8edfb311a09011', '09fa19a6282ec1a8', 'a6623c669e2d1f76', '7cbf7674a3b5dd4c', 'ac34a5e6a43c95ff', '5ba179fdf15c834b',
  '377b959b8ee36876', '4596b265abe444c4', '5c49d7c4a69d6718', 'd4bd3feb4525f3bb', 'dc9580578ddf1b49', '35724e46dc82ccc5',
  '4f4560adea1deb7a', 'd4ea4c496e08d45f', '8ae5c11302b66fb3', '05feef7ec258272d', '3dc7184dbe92595a', 'c2765384641b0e1b',
  '0b57bebee2edbf3a', 'df86720ef7939205', '870085cf778a9713', '3c5644a7a587635b', '7353349c4ec7b32e', '9770b252a96641f9',
  '6aca0fc583d6e158', '6d8b194aa48762de', '7cde6f8b04d8700f', '5148fec8ff92a2c9', 'c35bc633ceb238b0', 'a0a369ae84c22f9a',
  '69fed8b42ea4110c', 'aafc661962d95a08', '6cd145e23243e8a7', '204afeca2430bcd7', '3b5b7a63e22e3ff0', 'b25b20f8c62e8914',
  '5cdfd5e7bb09e1f6', '47388314f59c3aed', '0d37574ee32627dd', 'a6cff9b68fc3f118', 'c135d6eac104ac73', '4d13d7ae93aa721d',
  'afaa9b77ee4105b1', 'f2a7414d9b6e6d64', 'a8b38b06fa1a91fa', '7b236835de5ea747', 'e9732e1662c0ca9a', '8f8bc3fc5eb2233f',
  '95b4de598ce6920d', '661a37c206493f79', '1a13f0fbab29c6cd', 'eedda186e7302cb1', '8fe1d877aebe4252', 'd7272087e8f62d64',
  '555e6f53977aa324', 'ff2aaafc702cc496', 'e5b10d5f9ccab677', 'cbe93c03f0115d0a', '7216d54952a304e5', '4ec87f54ef9b5d4b',
  '3b15b95ef5e5b238', 'd286941075407c7a', '321a847e5dd12c2c', '11e9e880eaa4699b', '80842f1b206f52fb', '81dc3aa23cb783bc',
  'a74909ba9f6d9a31', 'b90669130761efab', '0e938951af73c48d', 'f4220972117bdc7b', 'cacfae08f6ee0811', '523509b4c56074c0',
  'e6ab839e22a81748', 'dd892e1e460c1c0a', '0d733d531f03d6b1', '0c9c965ea71ead80', '2d98245b8c101da4', 'c9abc6442432fffb',
  '566568bdcdf4923f', '559915511519f26c', '95b1e37dbb41fed3', '3a3dc82a071fbee5', '573f9d8651a306e9', '85d296fb3d243fb4',
  'e3c746e774b4f599', '4a5a622fc5b0232d', 'ec7b298036982864', 'da80a350ab3fdb1d', '7e0e6a63646c7e95', 'cc87386850cd8b7b',
  '06eb26aeb63f9a2a', 'ec04ae40acd73777', '5e91f661a01b37f0', '7f3daa130440e801', '1fa8afa584c7a06c', '18753fb97ddca591',
  '796223fb83f02661', '434155e2420ab618', 'd6da1ef826e470ec', '81e304653465ed45', '05ee0ad74c5f0c21', '562effff8d84e311',
  '85548760bec62249', '00ae18937da8dd53', 'bb98925644d2d7e1', 'f16e7cfffe28dbf6', 'd43b06c7b9c6dcc1', '5fb1ca6f0c82cbce',
  'e6d75b99e6fbcea4', 'ba1e72b22330a879', '0d12b81da8f3a8b6', '0edbdac6e7ed7ec2', '7d670579bffe1423', 'ac9013ea7ae4e9a5',
  'dc7ebca54e225363', '3fd6c716a8907262', 'eb91da5d7bb52baa', 'bd2baf1efd87ef1f', '43f05a431c8e2c7e', '38941952ac00b2c7',
  '0c07a2872d08940a', '02a71ded2dae26ee', 'ee55b6fe16848dfb', '032acccee66c229a', 'f98df3d291e2da83', '31f1e665dd91985d',
  '688ee6a2342c3f8d', 'd1d6ec3bbf3f4c9d', '01af3c8c9f85cd62', '5fdaf9194563bff3', '03fc9ef373b6dc1d', '045e56de8effa577',
  'c949dfe8837e05d0', 'ea81e239d779d283', '8ad0070a04c9c753',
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
