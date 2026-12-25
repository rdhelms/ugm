// Checks of the TMS1000, TMS1100 and TMS1400 (machines/tms1000) that the evidence check checks/tms1000-mame.ts rests on and does not
// itself make: MAME's, built at test time (test/mame-processor.ts, test/tms1000-oracle.cpp), give for the runs of each
// unit exactly the bytes whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { MAME_SAW, digests, runs } from '../checks/tms1000-mame.ts';
import { processorOracle, type Processor } from './mame-processor.ts';
import { gated } from './mame.ts';

const TMS1000: Processor = {
  name: 'tms1000',
  files: [
    ['cpu/tms1000/tms1000.cpp', '387598f13f672fae255c9064790bfb565f32caf4f6342106d31b617be6f15377'],
    ['cpu/tms1000/tms1000.h', 'cd4b89813c29ccd5f0524a99677e927d57db2e7081bf0ab1be732177024d2555'],
    ['cpu/tms1000/tms1100.cpp', '01928150a051b4a8dc56d8fdfe5e515283550464e2ae297d4212480b42d8b988'],
    ['cpu/tms1000/tms1100.h', 'f74dee225ad5070d51865cb067a115b9a10dbc65ec5700ba74013125c01bc859'],
    ['cpu/tms1000/tms1400.cpp', 'd11c5cb42cd7db5896b202ae19238f12f5ecabb0bd6427acfc587e445f0f8040'],
    ['cpu/tms1000/tms1400.h', 'c698283d0d569d29908db8341ab1f412d19162160010f1fe69cce57e5b417f03'],
    ['cpu/tms1000/tms1k_base.cpp', '7e2435a34efae38c4473819502ab56fa0a49cd0fdaf4ad7e905edf74606e3034'],
    ['cpu/tms1000/tms1k_base.h', 'f1a2400f9b97145f59ab9e4cb937aaf3da0216fd5d9d90ec59c805ff72dddaae'],
  ],
  // In place of MAME's disassembler and of its tables from a chip's die, which the driver gives in another way.
  make: (dir) => {
    writeFileSync(join(dir, 'cpu', 'tms1000', 'tms1k_dasm.h'), 'struct tms1000_disassembler : util::disasm_interface {};\nstruct tms1100_disassembler : util::disasm_interface {};\nstruct tms1400_disassembler : util::disasm_interface {};\n');
    mkdirSync(join(dir, 'machine'), { recursive: true });
    writeFileSync(join(dir, 'machine', 'pla.h'), `struct pla_device {
  enum class FMT { BERKELEY };
  pla_device &set_format(FMT) { return *this; }
  pla_device &set_num_outputs(int) { return *this; }
  pla_device &set_num_terms(int) { return *this; }
  pla_device *operator->() { return this; }
  u32 read(u32) { return 0; }
};
template <typename... T> pla_device &PLA(T &&...) { static pla_device p; return p; }
`);
  },
};

// The usual table, which MAME's driver of the Microvision has in two arrays: a word for each of the opcodes 40, 50, 60 and
// 70 and the 15 after it, of which 7F leaves out A; and one for each opcode 00 to 0F and 20 to 3F. LDP and what is
// above 7F have none, as the opcodes with 0.
async function usualTable(): Promise<number[]> {
  const { text } = await gated('src/mame/miltonbradley/microvsn.cpp');
  const words = (name: string): number[] => [...new RegExp(`${name}\\[\\w+\\] =\\s*\\{([^}]*)\\}`).exec(text!)![1].matchAll(/0x\w+/g)].map(Number);
  const [rows, single] = [words('micro1'), words('micro2')];
  return Array.from({ length: 256 }, (_, op) => (op >= 0x80 || op >> 4 === 1 ? 0 : op >= 0x40 ? rows[(op >> 4) - 4] ^ (op === 0x7f ? 2 : 0) : single[op < 16 ? op : op - 16]));
}

partsOnlyTest('MAME\'s TMS1000, TMS1100 and TMS1400 give, for each unit of checks/tms1000-mame.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await processorOracle(TMS1000);
  if (!exe) return t.skip('this host has no C++ compiler');
  const usual = await usualTable();
  const file = join(dirname(exe), 'runs', 'corpus');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, Buffer.concat(runs.map((r) => Uint8Array.from([r.model, ...(r.table ?? usual).flatMap((w) => [w & 255, w >> 8]), ...r.ram, ...r.steps.flat()]))));
  assert.deepEqual(digests(new Uint8Array(execFileSync(exe, [file], { maxBuffer: 1 << 26 }))), MAME_SAW);
});
