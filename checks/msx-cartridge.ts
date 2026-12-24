// The cartridges of the MSX (machines/msx/cartridge.ugm, msx_cartridge) against their makers' circuits as MAME's nomapper.cpp,
// konami.cpp and ascii.cpp (BSD-3-Clause, revision mame0270) give them, from which the description is derived: for each kind, the
// addresses that choose a bank, the bank that each shows at first, and the RAM. The corpus is UGM's own: ROMs whose every byte
// tells its place (the number of its bank of 8 KiB at an even address, an unlike byte of its address at an odd one), written and read in the
// order below. An item is one kind of cartridge, and passes when every read gives the byte stated. The SCC's sound is judged by
// checks/k051649-mame.ts.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';

export const FILES = ['machines/msx/cartridge.ugm', 'machines/k051649/k051649.ugm'];

// A step: a write (`w`, address, byte); reads that show bank n of 8 KiB from an address on (`bank`), nothing (`none`), or a
// byte (`r`).
type Step = ['w', number, number] | ['bank', number, number] | ['none', number] | ['r', number, number];
type Case = { id: string; mapper: number; size: number; header?: [number, number][]; steps: Step[] };

const byteAt = (place: number): number => (place & 1 ? (place >> 1) ^ (place >> 9) ^ 0x5a : place >> 13) & 0xff;
const PLACES = [0x0002, 0x0401, 0x0ffe, 0x1003, 0x1fff]; // of the bank, that a step reads

const AB: [number, number][] = [[0, 0x41], [1, 0x42]];
const CASES: Case[] = [
  { id: 'a ROM of 16 KiB whose INIT is at 0x4000-0x7FFF', mapper: 0, size: 0x4000, header: [...AB, [2, 0x10], [3, 0x40]], steps: [['none', 0x0000], ['bank', 0x6000, 1], ['none', 0x8000], ['none', 0xc000]] },
  { id: 'a ROM of 8 KiB whose INIT is at 0x8000-0xBFFF', mapper: 0, size: 0x2000, header: [...AB, [2, 0x10], [3, 0x80]], steps: [['none', 0x4000], ['bank', 0x8000, 0], ['none', 0xa000]] },
  { id: 'a ROM of 16 KiB with a BASIC program', mapper: 0, size: 0x4000, header: [...AB, [2, 0], [3, 0], [4, 0], [5, 0]], steps: [['none', 0x4000], ['bank', 0xa000, 1]] },
  { id: 'a ROM of 32 KiB', mapper: 0, size: 0x8000, header: AB, steps: [['none', 0x0000], ['bank', 0x6000, 1], ['bank', 0x8000, 2], ['bank', 0xa000, 3], ['none', 0xc000]] },
  { id: 'a ROM of 48 KiB with its header at 0x4000', mapper: 0, size: 0xc000, header: [[0x4000, 0x41], [0x4001, 0x42]], steps: [['bank', 0x0000, 0], ['bank', 0x6000, 3], ['bank', 0xa000, 5], ['none', 0xc000]] },
  { id: 'a ROM of 64 KiB', mapper: 0, size: 0x10000, steps: [['bank', 0x0000, 0], ['bank', 0x4000, 2], ['bank', 0xe000, 7]] },
  { id: 'Konami\'s mapper', mapper: 1, size: 0x20000, steps: [
    ['bank', 0x4000, 0], ['bank', 0x6000, 1], ['bank', 0x8000, 2], ['bank', 0xa000, 3], ['w', 0x6000, 5], ['bank', 0x6000, 5], ['w', 0x87ff, 9], ['bank', 0x8000, 9], ['w', 0xb000, 15], ['bank', 0xa000, 15],
    ['w', 0x6800, 7], ['w', 0x9800, 7], ['bank', 0x6000, 5], ['bank', 0x8000, 9], ['w', 0xa000, 0x12], ['bank', 0xa000, 2], ['bank', 0x4000, 0], ['bank', 0xc000, 9], ['bank', 0x2000, 5]] },
  { id: 'Konami\'s mapper with the SCC', mapper: 2, size: 0x80000, steps: [
    ['bank', 0x4000, 0], ['bank', 0x6000, 1], ['bank', 0x8000, 2], ['bank', 0xa000, 3], ['w', 0x5000, 33], ['bank', 0x4000, 33], ['w', 0x77ff, 40], ['bank', 0x6000, 40], ['w', 0x9000, 62], ['bank', 0x8000, 62], ['w', 0xb400, 63], ['bank', 0xa000, 63],
    ['w', 0x4000, 7], ['w', 0x6000, 7], ['w', 0x8000, 7], ['w', 0xa000, 7], ['w', 0x5800, 7], ['bank', 0x4000, 33], ['bank', 0x6000, 40], ['bank', 0x8000, 62], ['bank', 0xa000, 63], ['bank', 0xc000, 33], ['bank', 0x0000, 62],
    ['w', 0x9000, 0x3f], ['w', 0x9805, 0x69], ['r', 0x9805, 0x69], ['r', 0x9f05, 0x69], ['w', 0x9885, 0x11], ['w', 0x9000, 0x3e], ['bank', 0x8000, 62], ['w', 0x9805, 0x22], ['w', 0x9000, 0x7f], ['r', 0x9b05, 0x69]] },
  { id: 'ASCII\'s mapper of 8 KiB', mapper: 3, size: 0x20000, steps: [
    ['bank', 0x4000, 0], ['bank', 0x6000, 0], ['bank', 0x8000, 0], ['bank', 0xa000, 0], ['w', 0x6000, 3], ['w', 0x6fff, 7], ['w', 0x7000, 11], ['w', 0x7800, 31], ['bank', 0x4000, 3], ['bank', 0x6000, 7], ['bank', 0x8000, 11], ['bank', 0xa000, 15],
    ['w', 0x5000, 1], ['w', 0x8000, 1], ['w', 0xa000, 1], ['bank', 0x4000, 3], ['bank', 0x8000, 11], ['none', 0x0000], ['none', 0xc000]] },
  { id: 'ASCII\'s mapper of 16 KiB', mapper: 4, size: 0x40000, steps: [
    ['bank', 0x4000, 0], ['bank', 0x6000, 1], ['bank', 0x8000, 0], ['bank', 0xa000, 1], ['w', 0x6000, 5], ['w', 0x77ff, 0x1e], ['bank', 0x4000, 10], ['bank', 0x6000, 11], ['bank', 0x8000, 28], ['bank', 0xa000, 29],
    ['w', 0x6800, 2], ['w', 0x7800, 2], ['bank', 0x4000, 10], ['bank', 0x8000, 28], ['none', 0x0000], ['none', 0xc000]] },
  { id: 'ASCII\'s mapper of 8 KiB with RAM', mapper: 5, size: 0x20000, steps: [
    ['w', 0x7000, 4], ['w', 0x7800, 5], ['w', 0x9000, 0x77], ['bank', 0x8000, 4], ['w', 0x7000, 0x10], ['w', 0x9002, 0x31], ['w', 0x9fff, 0x32], ['r', 0x9002, 0x31], ['bank', 0xa000, 5], ['w', 0x7800, 0x10], ['r', 0xb002, 0x31], ['r', 0xbfff, 0x32],
    ['w', 0x7000, 2], ['bank', 0x8000, 2], ['r', 0xb002, 0x31], ['w', 0x6000, 0x10], ['bank', 0x4000, 0]] },
  { id: 'ASCII\'s mapper of 16 KiB with RAM', mapper: 6, size: 0x20000, steps: [
    ['w', 0x7000, 3], ['bank', 0x8000, 6], ['w', 0x7000, 8], ['w', 0x8123, 0x44], ['r', 0x8923, 0x44], ['r', 0xb923, 0x44], ['w', 0x7000, 1], ['bank', 0xa000, 3], ['w', 0x7000, 8], ['r', 0x8123, 0x44], ['bank', 0x4000, 0]] },
];

export const msxCartridge: Check = {
  id: 'msx-cartridge',
  machine: 'msx',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const items = CASES.map((c): ItemResult => {
      const s = new Session(elaborate(sources, `msx_cartridge(MAPPER = ${c.mapper})`), wasm);
      const m = s.machine;
      const rom = Uint8Array.from({ length: c.size }, (_, k) => byteAt(k));
      for (const [k, v] of c.header ?? []) rom[k] = v;
      m.writeMemory(m.memSlot('rom'), Uint32Array.from(rom));
      m.setReg('length', BigInt(c.size));
      s.run(1);
      const failures: string[] = [];
      const read = (addr: number, want: number): void => {
        s.setInput('addr', BigInt(addr));
        s.setInput('rd', 1n);
        m.settle();
        const got = Number(m.signal('dout'));
        s.run(1);
        s.setInput('rd', 0n);
        if (got !== want) failures.push(`0x${addr.toString(16)} reads 0x${got.toString(16)}, not 0x${want.toString(16)}`);
      };
      for (const step of c.steps) {
        if (step[0] === 'w') {
          s.setInput('addr', BigInt(step[1]));
          s.setInput('din', BigInt(step[2]));
          s.setInput('wr', 1n);
          s.run(1);
          s.setInput('wr', 0n);
        } else if (step[0] === 'r') read(step[1], step[2]);
        else for (const p of PLACES) read(step[1] + p, step[0] === 'none' ? 0xff : rom[step[2] * 0x2000 + p]);
      }
      return { id: c.id, passed: failures.length === 0 ? 1 : 0, total: 1, failures };
    });
    return { check: 'msx-cartridge', unit: 'cartridge', items };
  },
};
