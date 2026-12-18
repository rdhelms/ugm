// Runs nestest (Kevin Horton's "ultimate NES CPU test ROM", V1.00 of 2004-09-06) on the 6502 with its decimal circuit
// disconnected, as in the NES's 2A03 (machines/mos6502, mos6502 with decimal_enable = 0 on 64 KiB of RAM: the bench
// nes6502_bench of checks/mos6502-singlesteptests.ts), on the compiled tier. The ROM is fetched at test time, pinned by
// SHA-256, and never committed.
//
// nestest.txt states how a run without the NES's picture goes: "This test program, when run on "automation", (i.e.
// set your program counter to 0c000h) will perform all tests in sequence and shove the results of the tests into
// locations 02h and 03h." A test that fails leaves its number, which is never 0, in its group's location; a group whose
// tests all pass leaves 0 there. The 16 KiB of the ROM's program are put at 0x8000 and again at 0xC000, as an NROM
// cartridge of 16 KiB maps them, and every other byte of RAM is 0. The processor starts at an instruction boundary with
// PC = 0xC000, S = 0xFD and I = 1, and the other registers 0. The run ends at the first opcode fetch in the zero page
// (0x0000-0x00FF), or after LIMIT bus cycles. The automation's last instruction, an RTS, returns to 0x0001, the address
// that the zeros on the stack give; the only code that nestest runs outside its program, at 0x0300, lies outside the
// zero page.
//
// The units are the two groups that nestest's automation runs, each passing when its location holds 0:
//   official opcodes     location 0x02
//   invalid opcodes      location 0x03 (the tests of the opcodes that the 6502's documentation leaves out)

import { elaborate } from '../src/elaborate.ts';
import { compiled } from '../src/compile.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { FILES, NES6502_BENCH } from './mos6502-singlesteptests.ts';

export const NESTEST_REVISION = '95d8f621ae55cee0d09b91519a8989ae0e64753b';
export const NESTEST = `https://raw.githubusercontent.com/christopherpow/nes-test-roms/${NESTEST_REVISION}/other/nestest.nes`;
export const NESTEST_SHA256 = 'f67d55fd6b3cf0bad1cc85f1df0d739c65b53e79cecb7fea8f77ec0eadab0004';
const LIMIT = 1_000_000;

export const mos6502Nestest: Check = {
  id: 'mos6502-nestest',
  machine: 'mos6502',
  async run(env: CheckEnv): Promise<CheckResult> {
    const rom = await env.fetch(NESTEST);
    if (sha256(rom) !== NESTEST_SHA256) throw new Error(`${NESTEST} has SHA-256 ${sha256(rom)}, not ${NESTEST_SHA256}`);
    // The iNES header: 16 bytes, then one bank of 16 KiB of program.
    if (rom[4] !== 1) throw new Error(`${NESTEST} has ${rom[4]} banks of program, not 1`);
    const prg = rom.subarray(16, 16 + 0x4000);
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const m = compiled(elaborate([...sources, { file: 'nes6502_bench.ugm', text: NES6502_BENCH }], 'nes6502_bench'));
    const ram = new Uint32Array(0x10000);
    ram.set(prg, 0x8000);
    ram.set(prg, 0xc000);
    m.writeMemory(m.memSlot('ram.m'), ram);
    for (const [path, v] of [['cpu.pc', 0xc000], ['cpu.ab', 0xc000], ['cpu.s', 0xfd], ['cpu.i', 1]] as const) m.setReg(path, BigInt(v));
    const sync = m.signalSlot('cpu.sync');
    const addr = m.signalSlot('cpu.addr');
    let end = -1;
    const cycles = m.run(LIMIT, [sync], () => {
      const a = m.signalNumber(addr);
      if (a >= 0x0100) return false;
      end = a;
      return true;
    });
    const ended = end < 0 ? `it fetched no opcode in the zero page within ${LIMIT} bus cycles` : end !== 0x0001 ? `it fetched its first opcode in the zero page at 0x${end.toString(16).padStart(4, '0')}, not 0x0001, after ${cycles} bus cycles` : null;
    const items: ItemResult[] = [['official opcodes', 0x02], ['invalid opcodes', 0x03]].map(([id, at]) => {
      const v = Number(m.memValue(m.memSlot('ram.m'), at as number));
      const failures = [...(ended ? [ended] : []), ...(v !== 0 ? [`location 0x0${at} holds 0x${v.toString(16).padStart(2, '0')}, the number of the group's last failed test`] : [])];
      return { id: id as string, passed: failures.length === 0 ? 1 : 0, total: 1, failures };
    });
    return { check: this.id, unit: 'group', items };
  },
};
