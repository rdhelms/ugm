// Checks of the 68000's bus error input (machines/m68000), which the SingleStepTests corpus does not exercise, on a
// program written here. The frame and the clocks are those that the MC68000 User's Manual (M68000UM/AD) gives in its
// sections on bus errors and on the clock counts of exceptions: 50 clocks, 4 reads and 7 writes.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/index.ts';
import { compiled } from '../src/compile.ts';
import { Asm68k, abs, d, imm } from '../checks/asm68k.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { root } from './load.ts';

// A 68000 with 64 KiB of RAM, where no device answers an address from 800000 on.
const BENCH = `
component bus_error_bench {
  inst cpu: m68000;
  mem ram: u16[32768];
  reg clocks: u32;
  reg asserted: u32;
  comb {
    cpu.ipl = 0;
    cpu.vpa = 0;
    cpu.br = 0;
    cpu.berr = cpu.as == 1 && cpu.addr[22] == 1;
    cpu.in_reset = 0;
    cpu.din = ram[cpu.addr[14:0]];
  }
  tick {
    clocks = clocks + 1;
    if cpu.reset == 1 { asserted = asserted + 1; }
    if cpu.as == 1 && cpu.rw == 0 && cpu.addr[22] == 0 {
      if cpu.uds == 1 { ram[cpu.addr[14:0]][15:8] = cpu.data[15:8]; }
      if cpu.lds == 1 { ram[cpu.addr[14:0]][7:0] = cpu.data[7:0]; }
    }
  }
}`;
const file = 'machines/m68000/m68000.ugm';
const design = elaborate([{ file, text: readFileSync(join(root, file), 'utf8') }, { file: 'bench', text: BENCH }], 'bus_error_bench');

const HANDLER = 0x400;
const PROGRAM = 0x200;
const STACK = 0x8000;

// The machine once it reaches `until`, after a program that starts at PROGRAM with `code`.
function run(code: (a: Asm68k) => Asm68k, until: number) {
  const a = code(new Asm68k(0).dcl(STACK, PROGRAM, HANDLER).org(PROGRAM));
  a.label('end').b('ra', 'end').org(HANDLER).label('handler').b('ra', 'handler');
  const s = new Session(design, compiled);
  const m = s.machine;
  const ram = m.memSlot('ram');
  const bytes = a.bytes();
  for (let k = 0; k < bytes.length; k += 2) m.setMemValue(ram, k / 2, BigInt((bytes[k] << 8) | bytes[k + 1]));
  while (Number(m.reg('cpu.start')) !== until) {
    s.run(1);
    assert.ok(s.tick < 2000, `the processor reaches ${until.toString(16)}`);
  }
  const word = (at: number) => Number(m.memValue(ram, at / 2));
  return { clocks: Number(m.reg('clocks')), asserted: Number(m.reg('asserted')), sp: Number(m.memValue(m.memSlot('cpu.a'), 7)), word };
}

test('a read or a write that no device answers starts the bus error, with the frame and clocks of the manual', () => {
  const answered = run((a) => a.move('w', abs(0x1000), d(0)), PROGRAM + 6).clocks;
  // The instruction's information word: bits 15..5 of its opcode, bit 4 for a read, bit 3 for a program access, and the function code.
  for (const [name, code, opcode, info, at, sr] of [
    ['read', (a: Asm68k) => a.move('w', abs(0x812344), d(0)), 0x3039, 0x3020 | 0x15, 0x812344, 0x2700],
    ['write', (a: Asm68k) => a.move('w', d(0), abs(0x812344)), 0x33c0, 0x33c0 | 0x05, 0x812344, 0x2704],
    ['read of a byte', (a: Asm68k) => a.move('b', abs(0x812345), d(0)), 0x1039, 0x1020 | 0x15, 0x812345, 0x2700],
  ] as [string, (a: Asm68k) => Asm68k, number, number, number, number][]) {
    const { sp, word, clocks } = run(code, HANDLER);
    assert.equal(sp, STACK - 14, `${name}: the frame has 7 words`);
    assert.deepEqual([word(sp), (word(sp + 2) << 16 | word(sp + 4)) >>> 0, word(sp + 6), word(sp + 8)], [info, at, opcode, sr], `${name}: the access, the opcode and SR (a write comes after the flags of the 0 that it moves)`);
    assert.equal(word(sp + 10), 0, `${name}: PC's high word`);
    assert.ok(word(sp + 12) > PROGRAM && word(sp + 12) <= PROGRAM + 10, `${name}: PC is within the 10 bytes that the manual allows, not ${word(sp + 12).toString(16)}`);
    // An instruction that is answered ends with one prefetch after its access.
    assert.equal(clocks - answered, 50 - 4, `${name}: the exception takes 50 clocks`);
  }
});

test('the RESET instruction asserts the pin for 124 clocks', () => {
  assert.equal(run((a) => a.dcw(0x4e70).move('w', imm(1), d(0)), PROGRAM + 2).asserted, 124);
});
