// Reruns the testbench of Hans Tiggeler's HTL8255 (https://github.com/htminuslab/HTL8255, MIT), a VHDL core of the
// 8255/82C55 peripheral interface, on the 8255 (machines/i8255, root i8255). Its tester process
// (testbench/htl8255_tri_tester.vhd) writes and reads the chip's ports through its bus and drives and reads its port
// pins, asserting the values that the pins and the reads must show; each section of it (a header it writes, such as
// "Test Mode 0 PortA/B/C Output") is one unit, and each assertion one case. The file is fetched at test time at a
// fixed revision and never committed, and run by the interpreter of checks/vhdl-tester.ts.
//
// The binding, at each rising edge of the tester's clock (one tick of the description): `a` is abus; `wr` is 1 while
// wrn and csn are both low, `rd` while rdn and csn are; `din` is dbus as the tester drives it. While rdn and csn are
// low the chip drives dbus with `dout`. A port pin is driven by the chip when its port (or half of port C) is an output
// by the description's `mode` (whose bits 4, 3, 1 and 0 mark port A, port C's upper half, port B and port C's lower
// half as inputs), with the latch's bit; otherwise it shows what the tester drives, 'H' (its pull-up) read as 1. The
// tester's reset is the description's power-on state.

import { elaborate, Session, type Source } from '../src/index.ts';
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
    this.s.run(1);
  }
  resolve(name: string, driven: Map<string, Bits>): Bits | null {
    this.inputs(driven);
    if (name === 'dbus') {
      return this.low(driven, 'csn') && this.low(driven, 'rdn') ? bin(this.out('dout'), 8) : null;
    }
    if (name !== 'pa' && name !== 'pb' && name !== 'pc') return null;
    const mode = this.out('mode');
    const latch = bin(this.out(name), 8);
    const pins = driven.get(name) ?? 'ZZZZZZZZ';
    // Which bits the chip drives, from bit 7 down.
    const drives = name === 'pa' ? Array(8).fill(((mode >> 4) & 1) === 0)
      : name === 'pb' ? Array(8).fill(((mode >> 1) & 1) === 0)
        : [...Array(4).fill(((mode >> 3) & 1) === 0), ...Array(4).fill((mode & 1) === 0)];
    return [...pins].map((c, i) => (drives[i] ? latch[i] : c)).join('');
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
