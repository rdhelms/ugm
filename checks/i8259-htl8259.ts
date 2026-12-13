// Reruns the testbench of Hans Tiggeler's HTL8259 (https://github.com/htminuslab/HTL8259, MIT), a VHDL core of the
// 8259A interrupt controller, on the 8259A (machines/i8259, root i8259). Its testbench (testbench/htl8259_tb.vhd) wires
// two 8259As as the PC AT does: a master at ports 20h-21h and a slave at A0h-A1h whose INT is the master's IR2, the
// slave's requests being IR(15..8) and the master's the others. The tester process (testbench/htl8259_tester.vhd)
// initializes both, raises and drops requests, acknowledges interrupts with INTA pulses and asserts which vector each
// acknowledge gives. Each section of it (a header it writes, such as "Test Non-Specific Interrupt") is one unit, and
// each assertion one case. The files are fetched at test time at a fixed revision and never committed; the tester is
// run by the interpreter of checks/vhdl-tester.ts.
//
// The binding, at each rising edge of the tester's clock (one tick of each 8259A): each chip's `a0` is abus bit 0;
// `wr` is 1 while wrn is low and abus is the chip's port, `rd` while rdn is; `din` is dbus as the tester drives it;
// `inta` is 1 while the tester's inta is low, for both chips, as the testbench wires it. The master's `ir` is IR(7..3),
// the slave's `intr`, IR(1..0); the slave's is IR(15..8). The master's `cas_in` is the tester's cas_in, the slave's the
// master's `cas_out`; `sp` is 1 for the master and 0 for the slave (the tester sets buffered mode, in which ICW4 says
// which is which instead). A chip drives dbus with its `dout` while it is read, and during an acknowledge while its
// `drive` is 1. The tester's resetn is each description's power-on state.
//
// HTL8259 takes into service at an acknowledge the highest unmasked request whatever is in service (rtl/
// priority_rtl.vhd: the request it takes, prisbit, has no term of ISR, which gates only its INT), and the tester
// acknowledges without waiting for INT. The 8259A takes only a request that its INT stands for, one of higher
// priority than every interrupt in service, and answers for line 7 when there is none, as the data sheet gives it. So
// when the tester starts an acknowledge sequence while the master holds an unmasked request and its INT is low (every
// request held back by one in service), the result of that sequence (check_s, which the tester sets from the bytes
// the acknowledge gives) is not checked, and is not counted, until the next sequence starts.

import { elaborate, type Source } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import type { Check, CheckEnv, CheckResult } from '../src/evidence.ts';
import { parseProcess, runProcess, type Bits, type Chip, type Read } from './vhdl-tester.ts';

export const REVISION = '67118255b4ce8fda116bc5daebb3edce5b747b82';
const TESTER = `https://raw.githubusercontent.com/htminuslab/HTL8259/${REVISION}/testbench/htl8259_tester.vhd`;
const FILES = ['machines/i8259/i8259.ugm'];
const HALF = 40; // ns: clk_s <= not clk_s after 40 ns

const num = (bits: Bits | undefined): number => {
  if (bits === undefined) return 0;
  let v = 0;
  for (const c of bits) v = v * 2 + (c === '1' || c === 'H' ? 1 : 0);
  return v;
};
const bin = (v: number, w: number): Bits => v.toString(2).padStart(w, '0');

class Pair implements Chip {
  private master: Session;
  private slave: Session;
  private inta = '1'; // the tester's inta at the last edge
  private heldBack = false; // the current acknowledge sequence started with every request held back
  constructor(sources: Source[]) {
    this.master = new Session(elaborate(sources, 'i8259'));
    this.slave = new Session(elaborate(sources, 'i8259'));
  }
  private out(s: Session, name: string): number {
    s.machine.settle();
    return Number(s.machine.signal(name));
  }
  private inputs(driven: Map<string, Bits>): void {
    const abus = num(driven.get('abus'));
    const ir = num(driven.get('ir'));
    const low = (name: string): boolean => driven.get(name) === '0';
    const inta = low('inta') ? 1n : 0n;
    for (const [s, port] of [[this.slave, 0xA0], [this.master, 0x20]] as [Session, number][]) {
      const mine = (abus & 0xfffe) === port;
      s.setInput('a0', BigInt(abus & 1));
      s.setInput('wr', mine && low('wrn') ? 1n : 0n);
      s.setInput('rd', mine && low('rdn') ? 1n : 0n);
      s.setInput('din', BigInt(num(driven.get('dbus')) & 0xff));
      s.setInput('inta', inta);
      s.setInput('sp', s === this.master ? 1n : 0n);
    }
    this.master.setInput('cas_in', BigInt(num(driven.get('cas_in')) & 7));
    this.slave.setInput('cas_in', BigInt(this.out(this.master, 'cas_out')));
    this.slave.setInput('ir', BigInt((ir >> 8) & 0xff));
    const cascade = this.out(this.slave, 'intr');
    this.master.setInput('ir', BigInt((ir & 0xfb) | (cascade << 2)));
  }
  edge(driven: Map<string, Bits>): void {
    this.inputs(driven);
    const inta = driven.get('inta') ?? '1';
    if (inta === '0' && this.inta !== '0' && this.firstAcknowledge()) {
      const m = this.master.machine;
      this.heldBack = (m.reg('irr') & ~m.reg('imr') & 0xffn) !== 0n && this.out(this.master, 'intr') === 0;
    }
    this.inta = inta;
    this.slave.run(1);
    this.master.run(1);
  }
  // Whether the master's next acknowledge is the first of a sequence: 8086 mode has two, 8080/8085 mode three.
  private firstAcknowledge(): boolean {
    const m = this.master.machine;
    const acks = m.reg('acks');
    return acks === 0n || acks === (m.reg('upm') === 1n ? 2n : 3n);
  }
  judged(reads: Read[]): boolean {
    return !(this.heldBack && reads.some((r) => r.name === 'check_s'));
  }
  resolve(name: string, driven: Map<string, Bits>): Bits | null {
    this.inputs(driven);
    if (name === 'int') return bin(this.out(this.master, 'intr'), 1);
    if (name !== 'dbus') return null;
    const abus = num(driven.get('abus')) & 0xfffe;
    if (driven.get('inta') === '0') {
      for (const s of [this.slave, this.master]) if (this.out(s, 'drive') === 1) return bin(this.out(s, 'dout'), 8);
      return null;
    }
    if (driven.get('rdn') === '0' && abus === 0x20) return bin(this.out(this.master, 'dout'), 8);
    if (driven.get('rdn') === '0' && abus === 0xA0) return bin(this.out(this.slave, 'dout'), 8);
    return null;
  }
}

export const i8259Htl8259: Check = {
  id: 'i8259-htl8259',
  machine: 'i8259',
  async run(env: CheckEnv): Promise<CheckResult> {
    const tester = new TextDecoder().decode(await env.fetch(TESTER));
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const items = runProcess(parseProcess(tester), new Pair(sources), HALF);
    return { check: this.id, unit: 'section', items };
  },
};
