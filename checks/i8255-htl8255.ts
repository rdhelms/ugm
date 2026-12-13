// Reruns the testbench of Hans Tiggeler's HTL8255 (https://github.com/htminuslab/HTL8255, MIT), a VHDL core of the
// 8255/82C55 peripheral interface, on the 8255 (machines/i8255, root i8255). Its tester process
// (testbench/htl8255_tri_tester.vhd) writes and reads the chip's ports through its bus and drives and reads its port
// pins, asserting the values that the pins and the reads must show; each section of it (a header it writes, such as
// "Test Mode 0 PortA/B/C Output") is one unit, and each assertion one case. The file is fetched at test time at a
// fixed revision and never committed, and run by the interpreter of checks/vhdl-tester.ts.
//
// The binding, at each rising edge of the tester's clock (one tick of the description): `a` is abus; `wr` is 1 while
// wrn and csn are both low, `rd` while rdn and csn are; `din` is dbus as the tester drives it. While rdn and csn are
// low the chip drives dbus with `dout`, and it keeps driving the byte last read until the next rising edge after the
// read ends: within the data sheet's float delay after RD (tDF, up to 100 ns; the clock's period is 80 ns), when the
// tester still reads dbus. A port pin shows the description's `pa`, `pb` or `pc` where `pa_oe`, `pb_oe` or `pc_oe`
// says the chip drives it, and otherwise what the tester drives, 'H' (its pull-up) read as 1. The tester's reset is
// the description's power-on state.
//
// HTL8255 raises a port's INTR (PC3 for port A in modes 1 and 2, PC0 for port B in mode 1) only from a state that its
// INTR state machine (rtl/intra_fsm.vhd, rtl/intrb_fsm.vhd) enters when the port's STB or ACK goes low, and that it
// leaves when its group's mode is set and when INTR ends at a write or read of the port; its tester notes that the
// data sheets leave unclear whether INTR rises when INTE is set without a new ACK. The 8255A's INTR is a level
// condition of the data sheet: ACK or STB high, OBF clear or IBF set, and INTE set. So an assertion on the PC3 or PC0
// pin while its group is in a strobed mode, an INTE of its port is set, and no STB or ACK of the port has gone low
// since its group's mode was last set or the port was last written or read, is not checked, and is not counted.

import { elaborate, type Source } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import type { Check, CheckEnv, CheckResult } from '../src/evidence.ts';
import { parseProcess, runProcess, type Bits, type Chip, type Read } from './vhdl-tester.ts';

export const REVISION = '2f6a4a51027dbc961d47931d6821684f8ec56e1b';
const TESTER = `https://raw.githubusercontent.com/htminuslab/HTL8255/${REVISION}/testbench/htl8255_tri_tester.vhd`;
const FILES = ['machines/i8255/i8255.ugm'];
const HALF = 40; // ns: clk_s <= not clk_s after 40 ns

const num = (bits: Bits | undefined): number => {
  if (bits === undefined) return 0;
  let v = 0;
  for (const c of bits) v = v * 2 + (c === '1' || c === 'H' || c === 'Z' ? 1 : 0);
  return v;
};
const bin = (v: number, w: number): Bits => v.toString(2).padStart(w, '0');

class Ppi implements Chip {
  private s: Session;
  private held: Bits | null = null; // the byte last read, while the chip still drives it
  // Whether STB or ACK of port A, and of port B, has gone low since the group's mode was set or the port was written
  // or read (see the top of this file).
  private struck = { a: false, b: false };
  private bus = { wr: false, rd: false };
  constructor(sources: Source[]) { this.s = new Session(elaborate(sources, 'i8255')); }
  private low(driven: Map<string, Bits>, name: string): boolean { return driven.get(name) === '0'; }
  private inputs(driven: Map<string, Bits>): void {
    const cs = this.low(driven, 'csn');
    this.s.setInput('a', BigInt(num(driven.get('abus')) & 3));
    this.s.setInput('wr', cs && this.low(driven, 'wrn') ? 1n : 0n);
    this.s.setInput('rd', cs && this.low(driven, 'rdn') ? 1n : 0n);
    this.s.setInput('din', BigInt(num(driven.get('dbus')) & 0xff));
    this.s.setInput('pa_in', BigInt(num(driven.get('pa')) & 0xff));
    this.s.setInput('pb_in', BigInt(num(driven.get('pb')) & 0xff));
    this.s.setInput('pc_in', BigInt(num(driven.get('pc')) & 0xff));
  }
  private out(name: string): number {
    this.s.machine.settle();
    return Number(this.s.machine.signal(name));
  }
  edge(driven: Map<string, Bits>): void {
    this.inputs(driven);
    this.strobes(driven);
    if (!(this.low(driven, 'csn') && this.low(driven, 'rdn'))) this.held = null;
    this.s.run(1);
  }
  private reg(name: string): number {
    return Number(this.s.machine.reg(name));
  }
  // Group A's mode (0, 1 or 2) and whether group B is in mode 1, from the mode word.
  private modes(): { a: number; b: boolean } {
    const mw = this.reg('mw');
    return { a: mw & 0x40 ? 2 : mw & 0x20 ? 1 : 0, b: (mw & 0x04) !== 0 };
  }
  private strobes(driven: Map<string, Bits>): void {
    const cs = this.low(driven, 'csn');
    const wr = cs && this.low(driven, 'wrn');
    const rd = cs && this.low(driven, 'rdn');
    const a = num(driven.get('abus')) & 3;
    if ((wr && !this.bus.wr) || (rd && !this.bus.rd)) {
      if (a === 3 && wr && (num(driven.get('dbus')) & 0x80) !== 0) this.struck = { a: false, b: false };
      if (a === 0) this.struck.a = false;
      if (a === 1) this.struck.b = false;
    }
    this.bus = { wr, rd };
    // STB and ACK: the port C pins that the handshake reads (the description's hs_in), as the tester drives them.
    const pc = driven.get('pc') ?? 'ZZZZZZZZ';
    const lowPin = (bit: number): boolean => pc[7 - bit] === '0' || pc[7 - bit] === 'L';
    const { a: ma, b: mb } = this.modes();
    const mw = this.reg('mw');
    const aPins = ma === 2 ? [4, 6] : ma === 1 ? [(mw & 0x10) !== 0 ? 4 : 6] : [];
    if (aPins.some(lowPin)) this.struck.a = true;
    if (mb && lowPin(2)) this.struck.b = true;
  }
  judged(reads: Read[]): boolean {
    const { a: ma, b: mb } = this.modes();
    const covers = (r: Read, bit: number): boolean => r.name === 'pc' && (r.hi === null || (r.lo! <= bit && bit <= r.hi));
    const inteA = ma === 2 ? this.reg('inte4') | this.reg('inte6') : (this.reg('mw') & 0x10) !== 0 ? this.reg('inte4') : this.reg('inte6');
    const openA = ma !== 0 && inteA === 1 && !this.struck.a;
    const openB = mb && this.reg('inte2') === 1 && !this.struck.b;
    return !reads.some((r) => (openA && covers(r, 3)) || (openB && covers(r, 0)));
  }
  resolve(name: string, driven: Map<string, Bits>): Bits | null {
    this.inputs(driven);
    if (name === 'dbus') {
      if (this.low(driven, 'csn') && this.low(driven, 'rdn')) this.held = bin(this.out('dout'), 8);
      return this.held;
    }
    if (name !== 'pa' && name !== 'pb' && name !== 'pc') return null;
    const value = bin(this.out(name), 8);
    const oe = name === 'pc' ? this.out('pc_oe') : (this.out(`${name}_oe`) === 1 ? 0xff : 0);
    const pins = driven.get(name) ?? 'ZZZZZZZZ';
    return [...pins].map((c, i) => (((oe >> (7 - i)) & 1) === 1 ? value[i] : c)).join('');
  }
}

export const i8255Htl8255: Check = {
  id: 'i8255-htl8255',
  machine: 'i8255',
  async run(env: CheckEnv): Promise<CheckResult> {
    const tester = new TextDecoder().decode(await env.fetch(TESTER));
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const items = runProcess(parseProcess(tester), new Ppi(sources), HALF);
    return { check: this.id, unit: 'section', items };
  },
};
