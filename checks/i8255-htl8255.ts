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

import { elaborate, type Source } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import type { Check, CheckEnv, CheckResult } from '../src/evidence.ts';
import { parseProcess, runProcess, type Bits, type Chip } from './vhdl-tester.ts';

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
    if (!(this.low(driven, 'csn') && this.low(driven, 'rdn'))) this.held = null;
    this.s.run(1);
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
