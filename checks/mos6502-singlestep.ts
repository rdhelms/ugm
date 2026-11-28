// Reruns the SingleStepTests 65x02 corpus (https://github.com/SingleStepTests/65x02, MIT licence) for the NMOS
// 6502 against machines/mos6502 on the reference interpreter. Each case gives the processor registers and the RAM
// before and after one instruction, and the address, data and direction of every bus cycle. The unit of the
// result is the opcode: an opcode passes when all of its cases pass.

import { elaborate, Machine, type Design } from '../src/index.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';

export const CORPUS_REVISION = '2f6980a2d95757486c7bee24355c360e40e2a224';
const FILES = ['machines/mos6502/mos6502.ugm', 'machines/mos6502/bench.ugm'];
const JAM = new Set([0x02, 0x12, 0x22, 0x32, 0x42, 0x52, 0x62, 0x72, 0x92, 0xb2, 0xd2, 0xf2]); // opcodes that stop the processor

type State = { pc: number; s: number; a: number; x: number; y: number; p: number; ram: [number, number][] };
type Case = { name: string; initial: State; final: State; cycles: [number, number, 'read' | 'write'][] };

const hex = (op: number): string => op.toString(16).padStart(2, '0');
const url = (op: number): string => `https://raw.githubusercontent.com/SingleStepTests/65x02/${CORPUS_REVISION}/6502/v1/${hex(op)}.json`;

export const mos6502SingleStep: Check = {
  id: 'mos6502-singlesteptests',
  machine: 'mos6502',
  async run(env: CheckEnv): Promise<CheckResult> {
    const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'mos6502_bench');
    // Fetch every file first (eight at a time), then parse and run one file at a time.
    const queue = Array.from({ length: 256 }, (_, op) => op);
    const fetchAll = async (): Promise<void> => {
      for (let op = queue.shift(); op !== undefined; op = queue.shift()) await env.fetch(url(op));
    };
    await Promise.all(Array.from({ length: 8 }, fetchAll));
    const bench = new Bench(design);
    const items: ItemResult[] = [];
    for (let op = 0; op < 256; op++) {
      const cases = JSON.parse(new TextDecoder().decode(await env.fetch(url(op)))) as Case[];
      const item: ItemResult = { id: hex(op), passed: 0, total: cases.length, failures: [] };
      for (const c of cases) {
        const f = bench.run(c, JAM.has(op));
        if (f === null) item.passed++;
        else if (item.failures.length < 3) item.failures.push(f);
      }
      items.push(item);
    }
    return { check: this.id, unit: 'opcode', items };
  },
};

class Bench {
  private readonly m: Machine;
  private readonly slots: Record<'pc' | 's' | 'a' | 'x' | 'y' | 'n' | 'v' | 'd' | 'i' | 'z' | 'c' | 'ab', number>;
  private readonly ram: bigint[];
  private readonly addr: number;
  private readonly rw: number;
  private readonly data: number;
  private readonly sync: number;

  constructor(design: Design) {
    const m = (this.m = new Machine(design));
    const reg = (name: string) => m.regSlot(`cpu.${name}`);
    this.slots = {
      pc: reg('pc'), s: reg('s'), a: reg('a'), x: reg('x'), y: reg('y'),
      n: reg('n'), v: reg('v'), d: reg('d'), i: reg('i'), z: reg('z'), c: reg('c'), ab: reg('ab'),
    };
    this.ram = m.mems[m.memSlot('ram.m')];
    this.addr = m.signalSlot('cpu.addr');
    this.rw = m.signalSlot('cpu.rw');
    this.data = m.signalSlot('data');
    this.sync = m.signalSlot('cpu.sync');
  }

  // Runs one case; returns null when it passes, or the first difference. Unless `halts`, the instruction must
  // end at an instruction boundary: the cycle after the listed ones fetches an opcode.
  run(c: Case, halts = false): string | null {
    const m = this.m;
    const r = m.regs;
    const k = this.slots;
    m.design.regs.forEach((reg, i) => (r[i] = reg.init));
    const p = c.initial.p;
    r[k.pc] = BigInt(c.initial.pc);
    r[k.ab] = BigInt(c.initial.pc); // at an instruction boundary the next cycle reads the opcode at pc
    r[k.s] = BigInt(c.initial.s);
    r[k.a] = BigInt(c.initial.a);
    r[k.x] = BigInt(c.initial.x);
    r[k.y] = BigInt(c.initial.y);
    r[k.n] = BigInt((p >> 7) & 1);
    r[k.v] = BigInt((p >> 6) & 1);
    r[k.d] = BigInt((p >> 3) & 1);
    r[k.i] = BigInt((p >> 2) & 1);
    r[k.z] = BigInt((p >> 1) & 1);
    r[k.c] = BigInt(p & 1);
    const touched = new Set<number>();
    for (const [a, v] of c.initial.ram) {
      this.ram[a] = BigInt(v);
      touched.add(a);
    }
    try {
      const failure = this.check(c, touched, halts);
      return failure === null ? null : `${c.name}: ${failure}`;
    } finally {
      for (const a of touched) this.ram[a] = 0n;
      for (const [a] of c.final.ram) this.ram[a] = 0n;
    }
  }

  private check(c: Case, touched: Set<number>, halts: boolean): string | null {
    const m = this.m;
    const r = m.regs;
    const k = this.slots;
    for (let i = 0; i < c.cycles.length; i++) {
      m.step();
      const got: [number, number, string] = [Number(m.sigs[this.addr]), Number(m.sigs[this.data]), m.sigs[this.rw] === 1n ? 'read' : 'write'];
      touched.add(got[0]);
      const want = c.cycles[i];
      if (got[0] !== want[0] || got[1] !== want[1] || got[2] !== want[2]) {
        return `cycle ${i + 1}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`;
      }
    }
    m.settle();
    if (!halts && m.sigs[this.sync] !== 1n) return (`after ${c.cycles.length} cycles the next cycle is not an opcode fetch`);
    // Bits 5 and 4 of P are not stored in the processor (they exist only in the copies that PHP, BRK and
    // interrupts push, which the bus cycles check), so P is compared without them.
    const pf = Number(r[k.n] << 7n | r[k.v] << 6n | r[k.d] << 3n | r[k.i] << 2n | r[k.z] << 1n | r[k.c]);
    const got = { pc: Number(r[k.pc]), s: Number(r[k.s]), a: Number(r[k.a]), x: Number(r[k.x]), y: Number(r[k.y]), p: pf };
    const want = { ...c.final, p: c.final.p & 0xcf };
    for (const key of ['pc', 's', 'a', 'x', 'y', 'p'] as const) {
      if (got[key] !== want[key]) return (`final ${key}: expected ${want[key]}, got ${got[key]}`);
    }
    for (const [a, v] of c.final.ram) {
      if (Number(this.ram[a]) !== v) return (`final ram[${a}]: expected ${v}, got ${this.ram[a]}`);
    }
    return null;
  }
}
