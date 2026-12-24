// The CDP1802 (machines/cdp1802, root cdp1802) against this file's own account of Intersil's data sheet of the
// CDP1802AC/3 (FN1441, https://www.renesas.com/en/document/dst/cdp1802ac3-datasheet): its instruction summary with its
// notes, its table of the states, and what it says of interrupts, of devices' accesses and of the reset.
//
// The cases are UGM's own, from a pseudo-random sequence: one instruction, with registers, flags and memory, and what the
// devices ask for while it runs. Of each are compared all registers and flags, what every cycle does (its state, the byte
// read or written with its address, and the device's number), and with them the number of cycles. The check runs on the
// WebAssembly tier. Not compared: code 68, which the data sheet does not define.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { Executor } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';

export const CDP1802_FILES = ['machines/cdp1802/cdp1802.ugm'];
const CASES = 48; // of each code

// The names of 16 codes at a time, or of each code.
const ROWS = [
  'IDL LDN', 'INC', 'DEC', 'BR BQ BZ BDF B1 B2 B3 B4 SKP BNQ BNZ BNF BN1 BN2 BN3 BN4', 'LDA', 'STR',
  'IRX OUT OUT OUT OUT OUT OUT OUT - INP INP INP INP INP INP INP',
  'RET DIS LDXA STXD ADC SDB SHRC SMB SAV MARK REQ SEQ ADCI SDBI SHLC SMBI', 'GLO', 'GHI', 'PLO', 'PHI',
  'LBR LBQ LBZ LBDF NOP LSNQ LSNZ LSNF LSKP LBNQ LBNZ LBNF LSIE LSQ LSZ LSDF', 'SEP', 'SEX',
  'LDX OR AND XOR ADD SD SHR SM LDI ORI ANI XRI ADI SDI SHL SMI',
];
export const NAMES = ROWS.flatMap((row) => { const names = row.split(' '); return Array.from({ length: 16 }, (_, k) => names[Math.min(k, names.length - 1)]); });

type State = { r: number[]; p: number; x: number; d: number; df: number; t: number; ie: number; q: number };
type Asks = { irq: number; dmaIn: number; dmaOut: number; ef: number };

// What the instruction does from its fetch on: the cycles, and the state after them, which `s` becomes.
function account(s: State, at: (a: number) => number, port: number, ef: number): { cycles: string[]; idles: boolean } {
  const cycles: string[] = [];
  const hex = (v: number): string => v.toString(16);
  const read = (register: number, advance = 0, device = 0): number => {
    const a = s.r[register];
    s.r[register] = (a + advance) & 0xffff;
    cycles.push(`execute, reads ${hex(a)}${device ? ` for device ${device}` : ''}`);
    return at(a);
  };
  const write = (register: number, v: number, advance = 0, device = 0): void => {
    const a = s.r[register];
    s.r[register] = (a + advance) & 0xffff;
    cycles.push(`execute, writes ${hex(v)} at ${hex(a)}${device ? ` from device ${device}` : ''}`);
  };
  const inside = (): void => { cycles.push('execute'); };
  const code = at(s.r[s.p]);
  cycles.push(`fetch, reads ${hex(s.r[s.p])}`);
  s.r[s.p] = (s.r[s.p] + 1) & 0xffff;
  const n = code & 15;
  const name = NAMES[code];
  const byName: Record<string, boolean> = {
    BR: true, LBR: true, LSKP: true, BQ: s.q === 1, BNQ: s.q === 0, BZ: s.d === 0, BNZ: s.d !== 0, BDF: s.df === 1, BNF: s.df === 0,
    IE: s.ie === 1, ...Object.fromEntries([0, 1, 2, 3].flatMap((k) => [[`B${k + 1}`, ((ef >> k) & 1) === 1], [`BN${k + 1}`, ((ef >> k) & 1) === 0]])),
  };
  const sum = (v: number, w: number, carry: number): void => { s.d = (v + w + carry) & 255; s.df = v + w + carry > 255 ? 1 : 0; };
  const less = (v: number, w: number, borrow: number): void => { s.d = (v - w - borrow) & 255; s.df = v - w - borrow < 0 ? 0 : 1; };
  const immediate = (): number => read(s.p, 1);
  const viaX = (): number => read(s.x);
  const both: Record<string, (v: () => number, carry: boolean) => void> = {
    OR: (v) => { s.d |= v(); }, AN: (v) => { s.d &= v(); }, XR: (v) => { s.d ^= v(); }, LD: (v) => { s.d = v(); },
    AD: (v, carry) => sum(v(), s.d, carry ? s.df : 0), SD: (v, carry) => less(v(), s.d, carry ? 1 - s.df : 0),
    SM: (v, carry) => { const w = v(); less(s.d, w, carry ? 1 - s.df : 0); },
  };
  const simple: Record<string, () => void> = {
    IDL: () => { read(0); },
    LDN: () => { s.d = read(n); }, LDA: () => { s.d = read(n, 1); }, LDXA: () => { s.d = read(s.x, 1); },
    STR: () => write(n, s.d), STXD: () => write(s.x, s.d, -1),
    INC: () => { s.r[n] = (s.r[n] + 1) & 0xffff; inside(); }, DEC: () => { s.r[n] = (s.r[n] - 1) & 0xffff; inside(); },
    IRX: () => { s.r[s.x] = (s.r[s.x] + 1) & 0xffff; inside(); },
    GLO: () => { s.d = s.r[n] & 255; inside(); }, GHI: () => { s.d = s.r[n] >> 8; inside(); },
    PLO: () => { s.r[n] = (s.r[n] & 0xff00) + s.d; inside(); }, PHI: () => { s.r[n] = (s.r[n] & 255) + 256 * s.d; inside(); },
    SHR: () => { s.df = s.d % 2; s.d >>= 1; inside(); }, SHL: () => { s.df = s.d >> 7; s.d = (s.d * 2) & 255; inside(); },
    SHRC: () => { const low = s.d % 2; s.d = (s.d >> 1) + 128 * s.df; s.df = low; inside(); },
    SHLC: () => { const high = s.d >> 7; s.d = ((s.d * 2) & 255) + s.df; s.df = high; inside(); },
    SEP: () => { s.p = n; inside(); }, SEX: () => { s.x = n; inside(); },
    SEQ: () => { s.q = 1; inside(); }, REQ: () => { s.q = 0; inside(); },
    SAV: () => write(s.x, s.t),
    MARK: () => { s.t = 16 * s.x + s.p; write(2, s.t, -1); s.x = s.p; },
    RET: () => { const v = read(s.x, 1); [s.x, s.p, s.ie] = [v >> 4, v & 15, 1]; },
    DIS: () => { const v = read(s.x, 1); [s.x, s.p, s.ie] = [v >> 4, v & 15, 0]; },
    OUT: () => { read(s.x, 1, n); }, INP: () => { write(s.x, port, 0, n - 8); s.d = port; },
    SKP: () => { read(s.p, 1); },
    NOP: () => { read(s.p); read(s.p); },
  };
  if (simple[name]) simple[name]();
  else if (/^LS/.test(name)) {
    const holds = byName[name === 'LSKP' ? name : name === 'LSIE' ? 'IE' : `B${name.slice(2)}`];
    for (const _ of [1, 2]) read(s.p, holds ? 1 : 0);
  } else if (/^LB/.test(name)) {
    if (byName[name.slice(1)]) {
      const high = read(s.p, 1);
      s.r[s.p] = 256 * high + read(s.p);
    } else for (const _ of [1, 2]) read(s.p, 1);
  } else if (name[0] === 'B') {
    const page = s.r[s.p] & 0xff00;
    const v = read(s.p, 1);
    if (byName[name]) s.r[s.p] = page + v;
  } else {
    // LDX, OR, AND, XOR, ADD, ADC, SD, SDB, SM, SMB, and with I at the end the same of the byte that follows.
    const operation = { LDX: 'LD', LDI: 'LD', OR: 'OR', ORI: 'OR', AND: 'AN', ANI: 'AN', XOR: 'XR', XRI: 'XR' }[name] ?? name.slice(0, 2);
    both[operation](code & 8 ? immediate : viaX, code >> 4 === 7);
  }
  return { cycles, idles: name === 'IDL' };
}

// What follows: the devices' accesses, as many as they ask for, and the interrupt.
const interrupt = (s: State): string => { s.t = 16 * s.x + s.p; [s.x, s.p, s.ie] = [2, 1, 0]; return 'interrupt'; };

function sequence(seed: number): (n: number) => number {
  let s = seed >>> 0 || 1;
  return (n) => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s % n; };
}

const SMALL = ['p', 'x', 'd', 'df', 't', 'ie'] as const;
const STATES = ['fetch', 'execute', 'device', 'interrupt'];
class Runner {
  private readonly m: Executor;
  constructor(m: Executor) { this.m = m; }
  see(name: string): number { return Number(this.m.signal(name)); }
  set(name: string, v: number): void { this.m.setInput(name, BigInt(v)); }
  start(s: State): void {
    const { m } = this;
    m.design.regs.forEach((x, i) => m.setRegValue(i, x.init));
    m.setReg('st', 0n);
    m.setReg('level', BigInt(s.q));
    for (const name of SMALL) m.setReg(name, BigInt(s[name]));
    m.writeMemory(m.memSlot('r'), Uint32Array.from(s.r));
    this.set('clock_enable', 1);
    this.set('reset', 0);
  }
  state(): State {
    const r = new Uint32Array(16);
    this.m.copyMemory(this.m.memSlot('r'), r);
    const reg = (name: string): number => Number(this.m.reg(name));
    return { r: [...r], p: reg('p'), x: reg('x'), d: reg('d'), df: reg('df'), t: reg('t'), ie: reg('ie'), q: this.see('q') };
  }
  cycle(at: (a: number) => number, port: number, asks: Asks): string {
    const { m } = this;
    this.set('irq', asks.irq);
    this.set('dma_in', asks.dmaIn);
    this.set('dma_out', asks.dmaOut);
    this.set('ef', asks.ef);
    m.settle();
    const [a, state, n] = [this.see('addr'), STATES[this.see('state')], this.see('n')];
    const brought = this.see('wr') === 1 && (n !== 0 || state === 'device');
    this.set('din', brought ? port : at(a));
    m.settle();
    const what = this.see('rd') ? `, reads ${a.toString(16)}${n ? ` for device ${n}` : ''}`
      : this.see('wr') ? `, writes ${this.see('dout').toString(16)} at ${a.toString(16)}${n ? ` from device ${n}` : ''}` : '';
    m.clock();
    m.settle();
    return state + what;
  }
}
const describe = (s: State): string => `R ${s.r.map((v) => v.toString(16)).join(' ')}, P ${s.p}, X ${s.x}, D ${s.d.toString(16)}, DF ${s.df}, T ${s.t.toString(16)}, IE ${s.ie}, Q ${s.q}`;

type Kind = 'instruction' | 'interrupt' | 'devices' | 'reset';
function runCase(runner: Runner, code: number, kind: Kind, next: (n: number) => number): string | null {
  const salt = next(0x7fffffff);
  const some = (): number => (next(4) ? next(256) : [0, 1, 127, 128, 255][next(5)]);
  const s: State = { r: Array.from({ length: 16 }, () => next(0x10000)), p: next(16), x: next(16), d: some(), df: next(2), t: next(256), ie: next(2), q: next(2) };
  if (!next(4)) s.r[s.p] |= 0xff - next(3);
  const begin = s.r[s.p];
  const at = (a: number): number => (a === begin ? code : (Math.imul(a ^ salt, 0x9e3779b1) >>> 13) & 255);
  const port = some();
  const ef = next(16);
  const none: Asks = { irq: 0, dmaIn: 0, dmaOut: 0, ef };
  runner.start(s);
  if (kind === 'reset') {
    runner.cycle(at, port, none);
    runner.set('reset', 1);
    runner.cycle(at, port, none);
    runner.set('reset', 0);
    const first = runner.cycle(at, port, { ...none, irq: 1 });
    const second = runner.cycle(at, port, none);
    const got = runner.state();
    if (first !== 'execute' || second !== 'fetch, reads 0') return `after it come "${first}" and "${second}"`;
    return got.p === 0 && got.x === 0 && got.ie === 1 && got.q === 0 && got.r[0] === 1 ? null : `after it ${describe(got)}`;
  }
  const { cycles, idles } = account(s, at, port, ef);
  const got: string[] = [];
  const asksWhen: Asks[] = cycles.map(() => none);
  if (idles) { cycles.push(cycles[1], cycles[1]); asksWhen.push(none, none); }
  const last = asksWhen.length - 1;
  if (kind === 'interrupt') {
    asksWhen[last] = { ...none, irq: 1 };
    if (s.ie) { cycles.push(interrupt(s)); asksWhen.push(none); }
    else if (idles) { cycles.push(cycles[1]); asksWhen.push(none); }
  } else if (kind === 'devices') {
    // First bytes brought, then bytes taken, then the interrupt, asked for throughout: this is their order.
    const [brings, takes] = [next(3), 1 + next(3)];
    for (let k = 0; k < brings + takes; k++) {
      asksWhen[last + k] = { irq: 1, dmaIn: k < brings ? 1 : 0, dmaOut: 1, ef };
      asksWhen[last + k + 1] = { ...none, irq: 1 };
      cycles.push(k < brings ? `device, writes ${port.toString(16)} at ${s.r[0].toString(16)}` : `device, reads ${s.r[0].toString(16)}`);
      s.r[0] = (s.r[0] + 1) & 0xffff;
    }
    if (s.ie) { cycles.push(interrupt(s)); asksWhen.push(none); }
  }
  asksWhen.slice(0, cycles.length).forEach((asks) => got.push(runner.cycle(at, port, asks)));
  if (got.join('; ') !== cycles.join('; ')) return `${code.toString(16)}: ${got.join('; ')}, not ${cycles.join('; ')}`;
  const [is, meant] = [describe(runner.state()), describe(s)];
  if (is !== meant) return `${code.toString(16)}: ${is}; not ${meant}`;
  const follows = runner.see('state');
  return follows === (idles && kind === 'instruction' || idles && kind === 'interrupt' && cycles.at(-1) !== 'interrupt' ? 1 : 0) ? null : `${code.toString(16)}: then comes ${STATES[follows]}`;
}

export const cdp1802Manual: Check = {
  id: 'cdp1802-manual',
  machine: 'cdp1802',
  async run(env: CheckEnv): Promise<CheckResult> {
    const files = await Promise.all(CDP1802_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const runner = new Runner(wasm(elaborate(files, 'cdp1802')));
    const next = sequence(0x3f15c2a7);
    const items: ItemResult[] = [];
    const judge = (id: string, codes: number[], kind: Kind, cases: number): void => {
      const failures = codes.flatMap((code) => Array.from({ length: cases }, () => runCase(runner, code, kind, next))).filter((x) => x !== null);
      const total = codes.length * cases;
      items.push({ id, passed: total - failures.length, total, failures: failures.slice(0, 3) });
    };
    const all = NAMES.flatMap((name, code) => (name === '-' ? [] : [code]));
    for (const name of new Set(NAMES)) if (name !== '-') judge(name, all.filter((code) => NAMES[code] === name), 'instruction', CASES);
    judge('the interrupt, after each instruction', all, 'interrupt', 8);
    judge('what devices bring and take, after each instruction, and then the interrupt', all, 'devices', 8);
    judge('the reset', [0xc4, 0x12], 'reset', CASES);
    return { check: this.id, unit: 'instruction or exception', items };
  },
};
