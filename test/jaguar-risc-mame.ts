// Runs MAME's Jaguar processors, built at test time (test/mame-processor.ts, test/jaguar-risc-oracle.cpp), on the units of
// checks/jaguar-risc-mame.ts.

import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { UNITS, caseWords, cases, outside } from '../checks/jaguar-risc-mame.ts';
import { processorOracle, type Processor } from './mame-processor.ts';

const JAGUAR: Processor = {
  name: 'jaguar-risc',
  files: [
    ['devices/cpu/jaguar/jaguar.h', '12c84f497df01df45ac4839d825159e7163a6228af7116983135cac4b61995f0'],
    ['devices/cpu/jaguar/jaguar.cpp', '166444c623f2dc2b4cd79d4417d3aff389a69174897293cfe1a1cf774dcf832e'],
  ],
  // The disassembler is left out.
  make: (dir) => writeFileSync(join(dir, 'devices', 'cpu', 'jaguar', 'jagdasm.h'),
    'struct jaguar_disassembler : util::disasm_interface { enum class variant { GPU, DSP }; jaguar_disassembler(variant) {} };\n'),
};

// What MAME gives for each unit: the words of its cases, then the RAM's.
export function mameGives(exe: string): Uint32Array[] {
  const file = join(dirname(exe), 'runs', 'cases');
  mkdirSync(dirname(file), { recursive: true });
  const given = UNITS.map(cases);
  writeFileSync(file, Buffer.concat(UNITS.map((u, k) => {
    const [ram, rom] = outside(u);
    return Buffer.from(Uint32Array.from([u.dsp, ...ram, ...rom, given[k].length, ...given[k].flatMap(caseWords)]).buffer);
  })));
  const got = execFileSync(exe, [file], { maxBuffer: 1 << 29 });
  const all = new Uint32Array(got.buffer.slice(got.byteOffset, got.byteOffset + got.byteLength));
  let at = 0;
  return given.map((list) => {
    const from = at;
    for (let c = 0; c < list.length; c++) at += 69 + all[at + 68] + 256;
    return all.slice(from, at += 16384);
  });
}
export const oracle = (): Promise<string | null> => processorOracle(JAGUAR);
