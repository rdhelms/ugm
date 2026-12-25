// The processor µ'nSP (machines/unsp) against veesem's (src/core/spg200/cpu.cc, ISC) at VEESEM_REVISION. The corpus is UGM's own: this
// file makes it from a pseudo-random sequence. A unit is the instructions with one value of the upper four bits. In its run the processor
// gets STEPS instructions, whatever the address, three of four of the unit's and each one that veesem knows, with other levels of the interrupts;
// what else it reads is a number that follows from how many instructions and accesses there were. After each instruction or interrupt are compared
// its cycles, all registers, the bits that were shifted out, what the interrupts are set to, and every access: where, and what was written.
//
// Each unit has the SHA-256 of this as veesem gives it, driven by test/unsp-oracle.cpp; test/vsmile.test.ts compiles veesem's at that
// revision (fetched at test time, never stored here), and requires that it gives exactly these hashes. The check runs the corpus on the
// WebAssembly tier.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';

export const VEESEM_REVISION = '42fb8f07e7418f16ccfb7364127aef2217dda641';
const FILE = 'machines/unsp/unsp.ugm';
export const STEPS = 6000;
export const RECORD = 24;
const UNITS = 16;

function sequence(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s;
  };
}

// Whether veesem knows an instruction: it ends its run at any other.
function known(op: number): boolean {
  const [kind, rd, mode, n, rs] = [op >> 12, (op >> 9) & 7, (op >> 6) & 7, (op >> 3) & 7, op & 7];
  if (kind === 15) {
    if (mode === 0 || mode === 4) return rd !== 7 && rs !== 7 && n === 1;
    if (mode === 1 || (mode === 2 && rd === 7)) return true;
    if (mode === 5) return [0, 1, 2, 3, 4, 5, 8, 9, 12, 14, 32, 37, 40, 48, 56].includes(op & 63);
    return rd !== 7 && rs !== 7;
  }
  if (rd === 7 && mode < 2) return true;
  if (kind === 5 || kind === 7 || kind === 14) return false;
  if (mode === 2) return kind === 9 || kind === 13;
  if (kind === 13) return mode === 0 || mode === 3 || mode === 7 || (mode === 4 && n === 3);
  return true;
}

export type Step = [opcode: number, irq: number, fiq: number];
export const runs: readonly Step[][] = Array.from({ length: UNITS }, (_, unit) => {
  const next = sequence((unit + 1) * 0x9e3779b1);
  return Array.from({ length: STEPS }, (): Step => {
    let op: number;
    do {
      const v = next();
      op = v >>> 30 ? unit << 12 | (v & 0xfff) : v & 0xffff;
    } while (!known(op));
    const v = next();
    return [op, (v & 15) === 0 ? 1 << (v >> 4 & 7) | (v >> 8 & 0xff & v >> 16) : 0, Number((v >>> 24 & 31) === 0)];
  });
});
// What the processor reads as access k of step i, but for the instruction itself.
export const given = (i: number, k: number): number => (Math.imul(i * 64 + k + 1, 0x9e3779b1) >>> 13) & 0xffff;
const mix = (sum: number, v: number): number => Math.imul(sum ^ v, 0x01000193) >>> 0;

// What veesem gives for each unit: the first 8 bytes, in hexadecimal digits, of the SHA-256 of its results.
export const VEESEM_SAW: readonly string[] = [
  '8331b6703c81d2fa', 'e5ee319880a32df3', '8f2d933d8dce7e06', 'e723e8dde035a153', 'b443b9c1b394ec95', 'dd52a366991bccc5',
  'b32d16c9b65fe59f', '0eecd1b9c8da1ef5', '6e54539b7dab435d', '81bbfe951a2b3b76', '151c3ba97c6c77d6', '6fc9117c92116c46',
  'be6a4d894edfd866', 'b87e3465f6666ec9', 'dfae7d9aec78f305', '8e7c5284626385f2',
];
export const digests = (results: Uint8Array): string[] => Array.from({ length: UNITS }, (_, k) => sha256(results.subarray(k * RECORD * STEPS, (k + 1) * RECORD * STEPS)).slice(0, 16));

export async function resultsOf(env: Pick<CheckEnv, 'text'>): Promise<Uint8Array> {
  const m = wasm(elaborate([{ file: FILE, text: await env.text(FILE) }], 'unsp'));
  const results = new Uint8Array(UNITS * STEPS * RECORD);
  const out = new DataView(results.buffer);
  const r = new Uint32Array(8);
  runs.forEach((steps, unit) => {
    m.setInput('go', 1n);
    m.setInput('data', 0n);
    m.setInput('set_segment', 0n);
    m.setInput('irq', 0n);
    m.setInput('fiq', 0n);
    m.setInput('reset', 1n);
    m.settle();
    m.clock();
    m.setInput('reset', 0n);
    m.settle();
    m.clock(); // the vector of the reset
    steps.forEach(([opcode, irq, fiq], i) => {
      m.setInput('irq', BigInt(irq));
      m.setInput('fiq', BigInt(fiq));
      let accesses = 0x811c9dc5, reads = 0, cycles = 0;
      while (cycles === 0) {
        m.settle();
        const starts = m.reg('state') === 0n && m.signal('interrupts') === 0n;
        const idle = m.reg('state') === 0n && !starts;
        const write = m.signal('write') === 1n;
        if (!write && !idle) m.setInput('data', BigInt(starts ? opcode : given(i, reads)));
        m.settle();
        if (!idle) accesses = mix(mix(accesses, Number(m.signal('address'))), write ? 0x10000 | Number(m.signal('value')) : reads);
        if (!write && !idle) reads++;
        cycles = Number(m.signal('cycles'));
        m.clock();
      }
      m.copyMemory(m.memSlot('r'), r);
      const at = RECORD * (unit * STEPS + i);
      r.forEach((v, k) => out.setUint16(at + 2 * k, v, true));
      const last = Number(m.reg('shifted'));
      results[at + 16] = last & 255;
      results[at + 17] = last >> 8;
      results[at + 18] = Number(m.reg('in_irq') | m.reg('in_fiq') << 1n | m.reg('irq_on') << 2n | m.reg('fiq_on') << 3n | m.reg('moving') << 4n);
      results[at + 19] = cycles;
      out.setUint32(at + 20, accesses, true);
    });
  });
  return results;
}

export const unspVeesem: Check = {
  id: 'unsp-veesem',
  machine: 'unsp',
  async run(env: CheckEnv): Promise<CheckResult> {
    const items = digests(await resultsOf(env)).map((got, k): ItemResult => {
      const ok = got === VEESEM_SAW[k];
      return { id: `the instructions ${k.toString(16).toUpperCase()}000 to ${k.toString(16).toUpperCase()}FFF`, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['what it does differs from what veesem\'s does'] };
    });
    return { check: this.id, unit: 'group of instructions', items };
  },
};
