// The COP410L (machines/cop400, root cop400) against this file's own account of National Semiconductor's data sheet
// (TL/DD/6919, https://pccomponents.com/datasheets/NATI-COP411L.PDF): its table III with the notes, its description of
// SIO and EN, its descriptions of JID and LQID, and its notes on skipped instructions.
//
// The cases are UGM's own, from a pseudo-random sequence: eight instructions in a row, of which the first is the unit's,
// with ROM, RAM, registers and pins. After each cycle are compared the address that the next one reads and all registers,
// SO, SK and the ports; and after the case the RAM. The check runs on the WebAssembly tier. The cases contain only codes
// that the data sheet defines, and no jump to the last place of a page, which it does not allow for JP and JSRP.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { Executor } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';

export const COP410_FILES = ['machines/cop400/cop400.ugm'];
const CASES = 400; // of each unit

// How each instruction is written, with its codes: one byte or two, and the values of its operand.
type Form = { name: string; codes: (value: number, at: number) => number[]; values?: number[] };
const upTo = (n: number): number[] => Array.from({ length: n }, (_, k) => k);
const plain = (name: string, ...codes: number[]): Form => ({ name, codes: () => codes });
const each = (name: string, codes: number[][]): Form => ({ name, codes: (v) => codes[v], values: upTo(codes.length) });
const register = (name: string, low: number): Form => ({ name, codes: (r) => [16 * r + low], values: upTo(4) });
export const FORMS: Form[] = [
  plain('ASC', 0x30), plain('ADD', 0x31), { name: 'AISC', codes: (y) => [0x50 + y], values: upTo(16).slice(1) }, plain('CLRA', 0x00), plain('COMP', 0x40),
  plain('NOP', 0x44), plain('RC', 0x32), plain('SC', 0x22), plain('XOR', 0x02), plain('JID', 0xff),
  { name: 'JMP', codes: (a) => [0x60 + (a >> 8), a & 255], values: upTo(512) },
  { name: 'JSR', codes: (a) => [0x68 + (a >> 8), a & 255], values: upTo(512) },
  // `at` is the address after the instruction, whose page decides.
  { name: 'JP', codes: (a, at) => [(at >> 7) % 4 === 1 ? 0x80 + (a & 127) : 0xc0 + (a & 63)], values: upTo(512).filter((a) => a % 64 !== 63) },
  { name: 'JSRP', codes: (a) => [0x80 + (a & 63)], values: upTo(63).map((a) => 128 + a) },
  plain('RET', 0x48), plain('RETSK', 0x49), plain('CAMQ', 0x33, 0x3c), register('LD', 5), plain('LQID', 0xbf),
  each('RMB', [[0x4c], [0x45], [0x42], [0x43]]), each('SMB', [[0x4d], [0x47], [0x46], [0x4b]]),
  { name: 'STII', codes: (y) => [0x70 + y], values: upTo(16) }, register('X', 6), plain('XAD', 0x23, 0xbf), register('XDS', 7), register('XIS', 4),
  plain('CAB', 0x50), plain('CBA', 0x4e),
  // The operand is 16 * r + d, where d is 0 or 9 to 15.
  { name: 'LBI', codes: (b) => [(b & 0x30) + ((b + 15) & 15)], values: upTo(64).filter((b) => b % 16 === 0 || b % 16 > 8) },
  { name: 'LEI', codes: (y) => [0x33, 0x60 + y], values: upTo(16) },
  plain('SKC', 0x20), plain('SKE', 0x21), plain('SKGZ', 0x33, 0x21), each('SKGBZ', [[0x33, 0x01], [0x33, 0x11], [0x33, 0x03], [0x33, 0x13]]),
  each('SKMBZ', [[0x01], [0x11], [0x03], [0x13]]), plain('ING', 0x33, 0x2a), plain('INL', 0x33, 0x2e), plain('OBD', 0x33, 0x3e), plain('OMG', 0x33, 0x3a),
  plain('XAS', 0x4f),
];

type Pins = { l: number; g: number };
class Account {
  pc = 0; sa = 0; sb = 0; a = 0; b = 0; c = 0; en = 0; q = 0; g = 0; d = 0; sio = 0; skl = 1; so = 0;
  ram: number[] = [];
  skipping = false;
  afterLbi = false;
  levels = [0, 0, 0, 0]; // of SI, the newest last
  // One cycle for each entry of what an instruction does, after which SIO moves.
  *instruction(rom: (a: number) => number, pins: () => Pins & { si: number }): Generator<void> {
    const name = this.named(rom);
    const { form, value } = name;
    const length = form.codes(value, 0).length;
    if (this.skipping) {
      this.skipping = false;
      for (let k = 0; k < length; k++) { this.next(); this.shift(pins().si); yield; }
      return;
    }
    if (length === 2) { this.next(); this.shift(pins().si); yield; }
    this.next();
    const wasLbi = this.afterLbi;
    this.afterLbi = form.name === 'LBI';
    if (form.name === 'JID' || form.name === 'LQID') {
      const back = this.pc;
      if (form.name === 'LQID') { this.sb = this.sa; this.sa = back; }
      this.pc = (this.pc & 256) + 16 * this.a + this.m;
      const found = rom(this.pc);
      this.shift(pins().si);
      yield;
      if (form.name === 'JID') this.pc = (this.pc & 256) + found;
      else { this.q = found; this.pc = back; this.sa = this.sb; }
    } else if (!(wasLbi && this.afterLbi)) this.act(form.name, value, pins());
    this.shift(pins().si);
    yield;
  }
  private named(rom: (a: number) => number): { form: Form; value: number } {
    const found = decode(rom, this.pc);
    if (!found) throw new Error('no such code');
    return found;
  }
  private next(): void { this.pc = (this.pc + 1) % 512; }
  private get digit(): number { return 8 * (this.b >> 4) + (this.b % 8); }
  private get m(): number { return this.ram[this.digit]; }
  private set m(v: number) { this.ram[this.digit] = v; }
  private shift(si: number): void {
    this.so = this.en & 8 ? (this.en & 1 ? 1 : this.sio >> 3) : 0;
    this.levels = [...this.levels.slice(1), si];
    if (!(this.en & 1)) this.sio = ((this.sio * 2) % 16) + si;
    else if (this.levels.join('') === '1100') this.sio = (this.sio + 15) % 16;
  }
  private act(name: string, v: number, pins: Pins): void {
    const call = (): void => { this.sb = this.sa; this.sa = this.pc; };
    const back = (): void => { this.pc = this.sa; this.sa = this.sb; };
    const move = (step: number): void => {
      const digit = (this.b % 16) + step;
      this.skipping = digit < 0 || digit > 15;
      this.b = (this.b & 0x30) + ((digit + 16) % 16);
    };
    const swap = (): void => { [this.a, this.m] = [this.m, this.a]; };
    const lines = pins.l & (this.en & 4 ? this.q : 255);
    const does: Record<string, () => void> = {
      ASC: () => { const sum = this.a + this.c + this.m; this.a = sum % 16; this.c = sum > 15 ? 1 : 0; this.skipping = sum > 15; },
      ADD: () => { this.a = (this.a + this.m) % 16; },
      AISC: () => { this.skipping = this.a + v > 15; this.a = (this.a + v) % 16; },
      CLRA: () => { this.a = 0; }, COMP: () => { this.a = 15 - this.a; }, NOP: () => {}, RC: () => { this.c = 0; }, SC: () => { this.c = 1; },
      XOR: () => { this.a ^= this.m; },
      JMP: () => { this.pc = v; }, JSR: () => { call(); this.pc = v; }, JSRP: () => { call(); this.pc = v; },
      JP: () => { const size = this.pc >> 7 === 1 ? 128 : 64; this.pc = this.pc - (this.pc % size) + (v % size); },
      RET: back, RETSK: () => { back(); this.skipping = true; },
      CAMQ: () => { this.q = 16 * this.a + this.m; },
      LD: () => { this.a = this.m; this.b ^= 16 * v; }, X: () => { swap(); this.b ^= 16 * v; },
      XDS: () => { swap(); move(-1); this.b ^= 16 * v; }, XIS: () => { swap(); move(1); this.b ^= 16 * v; },
      RMB: () => { this.m &= 15 - 2 ** v; }, SMB: () => { this.m |= 2 ** v; },
      STII: () => { this.m = v; move(1); this.skipping = false; },
      XAD: () => { [this.a, this.ram[31]] = [this.ram[31], this.a]; },
      CAB: () => { this.b = (this.b & 0x30) + this.a; }, CBA: () => { this.a = this.b % 16; },
      LBI: () => { this.b = v; }, LEI: () => { this.en = v; },
      SKC: () => { this.skipping = this.c === 1; }, SKE: () => { this.skipping = this.a === this.m; },
      SKGZ: () => { this.skipping = (pins.g & this.g) === 0; }, SKGBZ: () => { this.skipping = ((pins.g & this.g) >> v) % 2 === 0; },
      SKMBZ: () => { this.skipping = (this.m >> v) % 2 === 0; },
      ING: () => { this.a = pins.g & this.g; }, INL: () => { this.m = lines >> 4; this.a = lines % 16; },
      OBD: () => { this.d = this.b % 16; }, OMG: () => { this.g = this.m; },
      XAS: () => { [this.a, this.sio] = [this.sio, this.a]; this.skl = this.c; },
    };
    does[name]();
  }
}
// What the codes mean, in the two pages for subroutines and elsewhere.
const MEANINGS = [128, 0].map((after) => new Map(FORMS.filter((form) => form.name !== 'JSRP' || after === 0)
  .flatMap((form) => (form.values ?? [0]).map((value) => [form.codes(value, after).join(), { form, value }] as const))));
function decode(rom: (a: number) => number, at: number): { form: Form; value: number } | undefined {
  const meanings = MEANINGS[((at + 1) % 512) >> 7 === 1 ? 0 : 1];
  return meanings.get(`${rom(at)}`) ?? meanings.get(`${rom(at)},${rom(at + 1)}`);
}

function sequence(seed: number): (n: number) => number {
  let s = seed >>> 0 || 1;
  return (n) => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s % n; };
}

// Where the description has the chip's 32 digits: eight to a register, of 16 places.
const PLACES = Array.from({ length: 32 }, (_, k) => (k >> 3) * 16 + k % 8);

function runCase(m: Executor, first: Form, next: (n: number) => number): string | null {
  const rom = Array.from({ length: 512 }, () => next(256));
  const written = new Set<number>();
  const s = new Account();
  [s.pc, s.sa, s.sb, s.a, s.b, s.c, s.en, s.q] = [next(512), next(512), next(512), next(16), next(64), next(2), next(16), next(256)];
  [s.g, s.d, s.sio, s.skl] = [next(16), next(16), next(16), next(2)];
  s.ram = Array.from({ length: 32 }, () => next(16));
  if (first.name === 'JSRP' && (s.pc + 1) >> 7 === 1) s.pc ^= 256;
  m.design.regs.forEach((x, i) => m.setRegValue(i, x.init));
  const registers = (): Record<string, number> => ({
    pc: s.pc, sa: s.sa, sb: s.sb, a: s.a, br: s.b >> 4, bd: s.b % 16, c: s.c, en: s.en, q: s.q, port_g: s.g, port_d: s.d, sio: s.sio, skl: s.skl });
  for (const [name, v] of Object.entries(registers())) m.setReg(name, BigInt(v));
  const all = new Uint32Array(128);
  s.ram.forEach((v, k) => { all[PLACES[k]] = v; });
  m.writeMemory(m.memSlot('ram'), all);
  m.setInput('clock_enable', 1n);
  m.setInput('reset', 0n);
  let si = next(2);
  const read = (a: number): number => rom[a % 512];
  const trail: string[] = [];
  for (let count = 0; count < 8; count++) {
    // The instruction is put where the program has come to, if nothing was written there.
    const form = count === 0 ? first : FORMS[next(FORMS.length)];
    const fits = !(form.name === 'JSRP' && ((s.pc + 1) % 512) >> 7 === 1);
    const values = form.values ?? [0];
    const codes = form.codes(values[next(values.length)], (s.pc + 1) % 512);
    if (fits && codes.every((_, k) => !written.has((s.pc + k) % 512))) codes.forEach((code, k) => { rom[(s.pc + k) % 512] = code; });
    const found = decode(read, s.pc);
    if (!found) return null;
    found.form.codes(found.value, 0).forEach((_, k) => written.add((s.pc + k) % 512));
    const name = found.form.name;
    trail.push(name);
    let now = { l: next(256), g: next(16), si };
    const cycles = s.instruction(read, () => now);
    for (;;) {
      if (!next(3)) si = 1 - si;
      now = { l: next(256), g: next(16), si };
      if (cycles.next().done) break;
      m.setInput('l_in', BigInt(now.l));
      m.setInput('g_in', BigInt(now.g));
      m.setInput('si', BigInt(now.si));
      m.settle();
      m.setInput('rom', BigInt(read(Number(m.signal('pc_out')))));
      m.clock();
      m.settle();
      const wrong = Object.entries(registers()).filter(([k, v]) => Number(m.reg(k)) !== v).map(([k, v]) => `${k} is ${Number(m.reg(k))}, not ${v}`);
      const outputs: Record<string, number> = { pc_out: s.pc, l: s.q, l_driven: (s.en >> 2) & 1, g: s.g, d: s.d, so: s.so, sk: s.skl };
      for (const [k, v] of Object.entries(outputs)) if (Number(m.signal(k)) !== v) wrong.push(`${k} is ${Number(m.signal(k))}, not ${v}`);
      if (wrong.length > 0) return `${trail.join(', ')}: ${wrong.join(', ')}`;
    }
  }
  m.copyMemory(m.memSlot('ram'), all);
  const ram = PLACES.map((at) => all[at]);
  return ram.join() === s.ram.join() ? null : `${trail.join(', ')}: RAM ${ram.join(' ')}, not ${s.ram.join(' ')}`;
}

export const cop410DataSheet: Check = {
  id: 'cop410-data-sheet',
  machine: 'cop400',
  async run(env: CheckEnv): Promise<CheckResult> {
    const files = await Promise.all(COP410_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const m = wasm(elaborate(files, 'cop400'));
    const next = sequence(0x51a3e0b9);
    const items: ItemResult[] = FORMS.map((form) => {
      const failures = Array.from({ length: CASES }, () => runCase(m, form, next)).filter((x) => x !== null);
      return { id: form.name, passed: CASES - failures.length, total: CASES, failures: failures.slice(0, 3) };
    });
    return { check: this.id, unit: 'instruction', items };
  },
};
