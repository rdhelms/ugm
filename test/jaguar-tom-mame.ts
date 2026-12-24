// Runs MAME's Jaguar blitter and object processor, built at test time (test/mame-processor.ts, test/jaguar-tom-oracle.cpp),
// on the units of checks/jaguar-tom-mame.ts.

import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { CASE_COUNT, UNITS, outside, unitWords, wordsGiven } from '../checks/jaguar-tom-mame.ts';
import { processorOracle, type Processor } from './mame-processor.ts';

const TOM: Processor = {
  name: 'jaguar-tom',
  under: 'src/mame',
  files: [
    ['atari/jagblit.h', 'dd2a0bf6addaf93d6861c2e0ae313c88135e9b1f5b851085d69fed42d6a191a8'],
    ['atari/jagblit.ipp', '7ad0b51d748506ed2cd5e1ea74cad2911223e32d9367e66e51dd520e6c6e48cc'],
    ['atari/jagobj.ipp', '46b2e00d6315282f02c21dd0d359d2fc872aeb9e6411364216a33bc5fe4b69c4'],
  ],
};

// What MAME gives for each unit: the words of its cases, then the RAM's.
export function mameGives(exe: string): Uint32Array[] {
  const file = join(dirname(exe), 'runs', 'cases');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, Buffer.concat(UNITS.map((u) => {
    const [ram, rom] = outside(u);
    return Buffer.from(Uint32Array.from([u.objects, ...ram, ...rom, CASE_COUNT, ...unitWords(u)]).buffer);
  })));
  const got = execFileSync(exe, [file], { maxBuffer: 1 << 29 });
  const all = new Uint32Array(got.buffer.slice(got.byteOffset, got.byteOffset + got.byteLength));
  let at = 0;
  return UNITS.map((u) => all.slice(at, at += wordsGiven(u)));
}
export const oracle = (): Promise<string | null> => processorOracle(TOM);
