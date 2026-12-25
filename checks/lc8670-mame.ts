// The instructions of the LC86K87 (machines/lc8670) against MAME's (src/devices/cpu/lc8670, BSD-3-Clause) at
// MAME_REVISION. The corpus is UGM's own: this file makes it from a pseudo-random sequence. A unit is the 16 opcodes of
// one high digit, each PLACES times in each of the two ROMs of ROUNDS: an instruction at a place of its own in the ROM,
// with other bytes in the registers and an operand in RAM, in the display's memory or in one of the registers of
// REGISTERS. After each are compared PC, ACC, PSW, B, C, TRL, TRH, SP, the instruction's cycles and, after JMPF, where the
// program goes on; and after a unit the RAM and the display's memory.
//
// MAME's is not followed, and not compared, where two other sources (Marcus Comstedt's pages and libevmu, see about.json)
// contradict it: OV after ADD, ADDC, SUB and SUBC, which it leaves 0 when two positive numbers overflow; AC after ADDC and
// SUBC, for which it takes the new carry instead of the old; and the 2 cycles of MOV #i8,d9, where it has 1. Nor are
// STF, HALT, the timers and the interrupts here: checks/vmu-test-card.ts has them.
//
// Each unit has the SHA-256 of this as MAME gives it, driven by test/lc8670-oracle.cpp; test/lc8670.test.ts compiles
// MAME's at that revision (fetched at test time, never stored here) and requires that it gives exactly these hashes.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';

export const PLACES = 80;
export const ROUNDS = 2;
export const RESULT = 11; // the bytes compared after an instruction
const REGISTERS = [0x100, 0x101, 0x102, 0x103, 0x104, 0x105, 0x106, 0x113, 0x115, 0x11a, 0x11c]; // these keep what is written
const UNITS = Array.from({ length: 16 }, (_, high) => high);

function sequence(seed: number): (n: number) => number {
  let s = seed >>> 0;
  return (n) => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s % n;
  };
}

// An instruction: its opcode is at `pc`, and before it `cell` of the RAM is given `points`.
export type Step = { pc: number; state: number[]; cell: number; points: number };
export type Unit = { high: number; ram: Uint8Array; xram: Uint8Array; steps: Step[] };
export type Round = { rom: Uint8Array; flash: Uint8Array; units: Unit[] };

const parity = (v: number): number => [0, 1, 2, 3, 4, 5, 6, 7].reduce((p, k) => p ^ (v >> k), 0) & 1;

export const rounds: readonly Round[] = Array.from({ length: ROUNDS }, (_, round) => {
  const next = sequence((round + 1) * 0x9e3779b1);
  const bytes = (n: number): Uint8Array => Uint8Array.from({ length: n }, () => next(256));
  for (let i = 0; i < 8; i++) next(2);
  const rom = bytes(65536);
  const flash = bytes(131072);
  const units = UNITS.map((high): Unit => ({
    high, ram: bytes(512), xram: bytes(0xc6),
    steps: Array.from({ length: 16 * PLACES }, (_, k): Step => {
      const low = k % 16;
      const pc = 3 * (16 * PLACES * high + k);
      const psw = next(256) & 0xfe;
      const bank = next(4);
      // Where the operand is, by which bit of the opcode says that it lies above the RAM.
      const above = low >= 8 ? high & 1 : low < 4 ? low & 1 : (low >> 1) & 1;
      let at = next(256);
      if (above) {
        do at = next(3) ? 0x180 + next(128) : REGISTERS[next(REGISTERS.length)]; while (bank === 2 && at > 0x185 && (at & 15) < 12);
      }
      rom[pc] = 16 * high + low;
      if (low === 1 ? next(4) === 0 : low !== 0 && (low < 4 || low >= 8) && !(low >= 8 && high < 4)) rom[pc + 1] = at & 255;
      // PUSH and POP have their operand's upper bit in the opcode, too.
      if (low === 0 && (high === 6 || high === 7)) rom[pc + 1] = next(256);
      if (low === 1 && (high === 6 || high === 7)) rom[pc + 1] = at & 255;
      const a = low === 1 && next(4) === 0 ? rom[pc + 1] : next(256);
      return {
        pc, state: [a, psw, next(8) ? next(256) : 0, next(256), next(256), next(256), next(256), next(16), bank, next(2)],
        cell: ((psw & 2) << 7) | ((psw >> 1) & 12) | (low & 3), points: at & 255,
      };
    }),
  }));
  return { rom, flash, units };
});

// What of PSW is compared after an opcode.
export const compared = (opcode: number): number => ((opcode & 15) === 0 || (opcode & 8) ? 0xff : [0, 0, 0, 0, 0, 0, 0, 0, 0xfb, 0xbb, 0xfb, 0xbb][opcode >> 4] || 0xff);

// What MAME gives for each unit: the first 8 bytes, in hexadecimal digits, of the SHA-256 of its results in all rounds.
export const MAME_SAW: readonly string[] = [
  '76a34d021dbcb12f', '27a3da2a779c02b2', '690e67d8fee375fd', 'f8d9176a5da78eec', 'cd1ca7f62bb30e1f', '87c3280bffb2004b', 'eede34802f0e882e', 'b51a2cfeea349ae7',
  '1b54e4b48bfefedf', 'a81561b0fa9821e6', 'b868a1afc6cf05f2', '827706d2c874d34b', '52eb23fffdf423c6', '1aab10d5fdf27c91', '22a89d6cdac966c7', '8e1b7c54c7334326',
];
const UNIT_BYTES = 16 * PLACES * RESULT + 512 + 0xc6;
export const digests = (results: Uint8Array): string[] => UNITS.map((u) => sha256(Uint8Array.from(rounds.flatMap((_, r) => [...results.subarray((16 * r + u) * UNIT_BYTES, (16 * r + u + 1) * UNIT_BYTES)]))).slice(0, 16));

const STATE = ['a', 'psw', 'b', 'c', 'trl', 'trh', 'sp', 'ext', 'xbnk', 'fpr'];
// Where the display's 198 bytes are in the machine's memory.
const XRAM = Array.from({ length: 0xc6 }, (_, k) => (k < 0xc0 ? (k >= 0x60 ? 128 : 0) + 16 * Math.floor((k % 0x60) / 12) + (k % 12) : 256 + k - 0xc0));

export async function lc8670Results(env: CheckEnv): Promise<Uint8Array> {
  const m = wasm(elaborate([{ file: 'machines/lc8670/lc8670.ugm', text: await env.text('machines/lc8670/lc8670.ugm') }], 'lc8670'));
  const slots = new Map(m.design.regs.map((r, i) => [r.path, i]));
  const set = (name: string, v: number): void => m.setRegValue(slots.get(name)!, BigInt(v));
  const signal = (name: string): number => Number(m.reg(name));
  const results = new Uint8Array(ROUNDS * 16 * UNIT_BYTES);
  let at = 0;
  m.setInput('port_3', 255n);
  m.setInput('port_7', 2n);
  m.setInput('cycle', 1n);
  for (const { rom, flash, units } of rounds) {
    m.writeMemory(m.memSlot('rom'), Uint32Array.from(rom));
    m.writeMemory(m.memSlot('flash'), Uint32Array.from(flash));
    for (const unit of units) {
      const ram = Uint32Array.from(unit.ram);
      const xram = new Uint32Array(512);
      XRAM.forEach((to, k) => { xram[to] = unit.xram[k]; });
      m.writeMemory(m.memSlot('xram'), xram);
      m.writeMemory(m.memSlot('ram'), ram);
      for (const { pc, state, cell, points } of unit.steps) {
        m.design.regs.forEach((r, i) => m.setRegValue(i, r.init));
        set('btcr', 0);
        STATE.forEach((name, k) => set(name, state[k]));
        set('pc', pc);
        m.copyMemory(m.memSlot('ram'), ram);
        ram[cell] = points;
        m.writeMemory(m.memSlot('ram'), ram);
        let cycles = 0;
        do {
          m.settle();
          m.clock();
          cycles++;
        } while (signal('left') !== 0 && cycles < 9);
        const a = signal('a');
        const opcode = rom[pc];
        const to = signal('pc');
        results.set([to & 255, to >> 8, a, (signal('psw') | parity(a)) & compared(opcode), signal('b'), signal('c'), signal('trl'), signal('trh'), signal('sp'), cycles, opcode === 0x21 ? signal('page') : 0], at);
        at += RESULT;
      }
      m.copyMemory(m.memSlot('ram'), ram);
      results.set(ram, at);
      m.copyMemory(m.memSlot('xram'), xram);
      results.set(XRAM.map((k) => xram[k]), at + 512);
      at += 512 + 0xc6;
    }
  }
  return results;
}

export const lc8670Mame: Check = {
  id: 'lc8670-mame',
  machine: 'lc8670',
  async run(env: CheckEnv): Promise<CheckResult> {
    const items = digests(await lc8670Results(env)).map((got, k): ItemResult => {
      const ok = got === MAME_SAW[k];
      const digit = k.toString(16).toUpperCase();
      return { id: `${digit}0 to ${digit}F`, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['what it does differs from what MAME\'s does'] };
    });
    return { check: this.id, unit: 'group of opcodes', items };
  },
};
