// Replays the stimulus file of Sebastian Witt's UART16750 (https://github.com/andkae/uart16750, BSD-3-Clause) on the
// NS16450 (machines/ns16450, root ns16450). UART16750 is a 16550/16750-compatible UART core; its stimulus file
// (sim/rtl_sim/src/uart_stim.dat, made by sim/rtl_sim/bin/uart_test_stim.pl) is a script of register writes, register
// reads with the value each read must give, and waits, which its testbench (bench/vhdl/uart_transactor.vhd) plays
// against the core. The script and the testbench are fetched at test time at a fixed revision and never committed.
//
// The script's lines, as the testbench reads them:
//   #WR aaa dddddddd   write the byte d to register a (binary)
//   #RD aaa dddddddd   read register a; the read must give d
//   #WAIT n            wait n cycles of the testbench's clock
//   #SET r ...         r is the core's reset; the modem inputs stay not asserted (the testbench ignores the rest)
//   #LOG text          a message, which here starts a unit
// The script is played from a machine at power on, with the modem inputs not asserted and `sin` marking, on the
// testbench's time: its clock's cycles, of which the baud rate generator's clock (the chip's crystal here) has one
// edge in every RATIO (the testbench's slib_clock_div, 18: 1.85 MHz from 33.3 MHz). As uart_package.vhd gives them, a
// write takes 3 cycles and acts after the second; a read takes 4 cycles and takes its byte after the third.
//
// The core sees each modem input (CTSN, DSRN, DCDN, RIN, active low) through rtl/vhdl/slib_input_sync.vhd and
// rtl/vhdl/slib_input_filter.vhd, which hold their output at '0' while the core is reset: to the core, every modem
// input is asserted during its reset and stops being asserted after it, as the testbench drives them '1' throughout,
// and so MSR's four change bits are set when the script first reads MSR. The 16450's change bits are 0 after reset
// and record only changes at its pins, of which there are none. So, when the core's files reset those outputs to
// '0' and the testbench drives the inputs '1', the first read of MSR is compared on bits 7..4 (the lines) only.
//
// The units are the script's sections, each from a #LOG line to the next, up to the first section that enables the
// FIFO (a write to register 2 with bit 0 set): the sections after it test FIFOs and automatic flow control, which the
// 16450 does not have. Each read is one case; a section with no read (such as one that only writes LCR) is played but
// is no unit.

import { elaborate, type Source } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';

export const REVISION = '1e379013f6fa74b27bf700c5fac0f327f090cba0';
const REPOSITORY = `https://raw.githubusercontent.com/andkae/uart16750/${REVISION}`;
const FILES = ['machines/ns16450/ns16450.ugm'];

type Section = { id: string; lines: string[] };

// The sections of the script that a 16450 can be played (see the top of this file).
export function sections(script: string): Section[] {
  const out: Section[] = [];
  for (const line of script.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '')) {
    const wr = /^#WR ([01]{3}) ([01]{8})$/.exec(line);
    if (wr && parseInt(wr[1], 2) === 2 && (parseInt(wr[2], 2) & 1) === 1) {
      out.pop();
      break;
    }
    if (line.startsWith('#LOG ')) out.push({ id: `${out.length + 1} ${line.slice(5)}`, lines: [] });
    else if (out.length === 0) out.push({ id: '0 (before the first message)', lines: [line] });
    else out[out.length - 1].lines.push(line);
  }
  return out;
}

// The testbench's ratio of its clock to the baud rate generator's.
export function ratioOf(transactor: string): number {
  const m = /slib_clock_div\s+generic\s+map\s*\(\s*RATIO\s*=>\s*(\d+)\s*\)/i.exec(transactor);
  if (!m) throw new Error('uart_transactor.vhd: no RATIO');
  return Number(m[1]);
}

// Whether a file of the core's library sets its output to '0' while reset: every signal its reset branch assigns, Q
// or the shift register that Q is the last bit of, is given '0'.
export function resetsLow(vhdl: string): boolean {
  const m = /if\s*\(\s*RST\s*=\s*'1'\s*\)\s*then([\s\S]*?)elsif/i.exec(vhdl);
  if (!m) return false;
  const assigns = [...m[1].matchAll(/(\w+)\s*<=\s*([^;]+);/g)].filter((a) => /^(Q|iD)$/.test(a[1]));
  return assigns.length > 0 && assigns.every((a) => /^(?:'0'|\(\s*others\s*=>\s*'0'\s*\))$/i.test(a[2].trim()));
}

// Whether the testbench drives the core's four modem inputs '1' (not asserted).
export function drivesModemHigh(transactor: string): boolean {
  return ['ctsn', 'dsrn', 'dcdn', 'rin'].every((pin) => new RegExp(`^\\s*${pin}\\s*<=\\s*'1'\\s*;`, 'im').test(transactor) &&
    !new RegExp(`^\\s*${pin}\\s*<=\\s*'0'`, 'im').test(transactor));
}

class Uart {
  private s: Session;
  private cycle = 0;
  private ratio: number;
  constructor(sources: Source[], ratio: number) {
    this.ratio = ratio;
    this.s = new Session(elaborate(sources, 'ns16450'));
    for (const pin of ['cts', 'dsr', 'ri', 'dcd', 'xclk']) this.s.setInput(pin, 0n);
    this.s.setInput('sin', 1n);
  }
  // n cycles of the testbench pass: the chip gets the crystal edges among them.
  advance(n: number): void {
    const edges = Math.floor((this.cycle + n) / this.ratio) - Math.floor(this.cycle / this.ratio);
    this.cycle += n;
    if (edges === 0) return;
    this.s.setInput('xclk', 1n);
    this.s.run(edges);
    this.s.setInput('xclk', 0n);
  }
  write(a: number, x: number): void {
    this.advance(2);
    this.s.setInput('a', BigInt(a));
    this.s.setInput('din', BigInt(x));
    this.s.setInput('wr', 1n);
    this.s.run(1);
    this.s.setInput('wr', 0n);
    this.s.run(1);
    this.advance(1);
  }
  read(a: number): number {
    this.advance(3);
    this.s.setInput('a', BigInt(a));
    this.s.setInput('rd', 1n);
    this.s.machine.settle();
    const v = Number(this.s.machine.signal('dout'));
    this.s.run(1);
    this.s.setInput('rd', 0n);
    this.s.run(1);
    this.advance(1);
    return v;
  }
}

// Plays the sections in order on one machine; each read is a case of the section that holds it.
// `resetAsserted` says whether the core sees its modem inputs asserted during its reset (see the top of this file).
export function play(sources: Source[], parts: Section[], ratio: number, resetAsserted: boolean): ItemResult[] {
  const uart = new Uart(sources, ratio);
  const hex = (v: number): string => v.toString(16).toUpperCase().padStart(2, '0');
  let msrRead = false;
  return parts.map((part) => {
    let passed = 0;
    let total = 0;
    const failures: string[] = [];
    for (const line of part.lines) {
      const f = line.split(/\s+/);
      if (f[0] === '#WR') uart.write(parseInt(f[1], 2), parseInt(f[2], 2));
      else if (f[0] === '#RD') {
        const a = parseInt(f[1], 2);
        const want = parseInt(f[2], 2);
        const got = uart.read(a);
        const mask = a === 6 && !msrRead && resetAsserted ? 0xf0 : 0xff;
        if (a === 6) msrRead = true;
        total++;
        if ((got & mask) === (want & mask)) passed++;
        else failures.push(`read of register ${a}: ${hex(got)}h, the script states ${hex(want)}h`);
      } else if (f[0] === '#WAIT') uart.advance(Number(f[1]));
      else if (f[0] === '#SET') {
        if (f[1] !== '0') throw new Error(`uart_stim.dat: "${line}" asserts the reset`);
      } else throw new Error(`uart_stim.dat: "${line}" is not known to this check`);
    }
    return { id: part.id, passed, total, failures };
  }).filter((item) => item.total > 0);
}

export const ns16450Uart16750: Check = {
  id: 'ns16450-uart16750',
  machine: 'ns16450',
  async run(env: CheckEnv): Promise<CheckResult> {
    const text = async (f: string): Promise<string> => new TextDecoder().decode(await env.fetch(`${REPOSITORY}/${f}`));
    const script = await text('sim/rtl_sim/src/uart_stim.dat');
    const transactor = await text('bench/vhdl/uart_transactor.vhd');
    const ratio = ratioOf(transactor);
    const resetAsserted = resetsLow(await text('rtl/vhdl/slib_input_sync.vhd')) && resetsLow(await text('rtl/vhdl/slib_input_filter.vhd')) &&
      drivesModemHigh(transactor);
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    return { check: this.id, unit: 'section', items: play(sources, sections(script), ratio, resetAsserted) };
  },
};
