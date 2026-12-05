// Runs ZEXALL-SMS (the Z80 instruction exerciser of Frank D. Cringle, ported to the Sega Master System by J.G.
// Harston, Brett K, Maxim and Eric R. Quinn; GPL-2.0) on the Master System (machines/master-system, root
// master_system) on the WebAssembly tier (src/wasm.ts). The program is zexall.sms from its version 0.20 archive, as
// its author publishes it in the release v0.20 of its repository (the same archive SMS Power serves), which also
// holds its source and licence; the archive is fetched at test time and zexall.sms is named by its SHA-256.
//
// ZEXALL-SMS runs each of its tests over many states of the processor and compares a CRC of the results with the
// CRC that its author recorded on a Master System. It writes what it prints, as ASCII with lines ended by 13, into
// the cartridge's RAM from its start (and to the screen in mode 4, and to an emulator's debug console, which a
// Master System does not have). It runs the tests that its table lists, in order, until a word of 0; the table is
// found in zexall.sms by the instructions that read it (`ld hl, table`, then `ld a,(hl); inc hl; or (hl); jr z`).
//
// The items are its tests, each named as it prints its name, and each run from power-on on its own: before the
// run, the table address in `ld hl, table` is set to the test's entry and the entry after it is set to 0, so that
// the program runs that test alone. A test passes when it prints its name and "OK"; a line with the CRC it found and
// the CRC expected fails it, as does printing neither within MAX_FRAMES frames. The counts that its SCF/CCF pre-test
// prints before every run are not judged: its README says they vary from one model of Z80 to another.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import type { Design } from '../src/ir.ts';
import { wasm } from '../src/wasm.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { unzip } from './formats.ts';

const ARCHIVE = 'https://github.com/maxim-zhao/zexall-sms/releases/download/v0.20/ZEXALL-SMS-0.20.zip';
export const ZEXALL_SHA256 = '25e205207745781a556003a800e60d9ec52330fb1cec1639dcf554a06e622e66';
export const FILES = ['machines/master-system/master-system.ugm', 'machines/sega315-5124/sega315-5124.ugm', 'machines/tms9918/tms9918.ugm', 'machines/sn76489/sn76489.ugm', 'machines/z80/z80.ugm'];
const FRAME = 59736; // ticks in a frame
const MAX_FRAMES = 400_000;
const NAME_OFFSET = 65; // in a test's data: three cases of 20 bytes, the CRC (4) and the flags mask (1), then its name

export type ZexallSms = { rom: Uint8Array; operand: number; table: number; names: string[] };

// zexall.sms, its table of tests and their names (checks/sg1000-zexall.ts runs it too).
export async function zexallSms(env: CheckEnv): Promise<ZexallSms> {
  const rom = (await unzip(await env.fetch(ARCHIVE))).get('zexall.sms');
  if (!rom || sha256(rom) !== ZEXALL_SHA256) throw new Error('ZEXALL-SMS 0.20: zexall.sms is missing from the archive, or is not the file this check names');
  const sites: number[] = [];
  for (let i = 3; i + 4 <= rom.length; i++) {
    if (rom[i - 3] === 0x21 && rom[i] === 0x7e && rom[i + 1] === 0x23 && rom[i + 2] === 0xb6 && rom[i + 3] === 0x28) sites.push(i - 2);
  }
  if (sites.length !== 1) throw new Error(`ZEXALL-SMS: ${sites.length} places read a table of tests, not 1`);
  const operand = sites[0];
  const word = (a: number): number => rom[a] | (rom[a + 1] << 8);
  const table = word(operand);
  const names: string[] = [];
  for (let t = table; word(t) !== 0; t += 2) {
    let name = '';
    for (let a = word(t) + NAME_OFFSET; rom[a] !== 0; a++) name += String.fromCharCode(rom[a]);
    if (names.includes(name)) throw new Error(`ZEXALL-SMS: two tests are named "${name}"`);
    names.push(name);
  }
  return { rom, operand, table, names };
}

// zexall.sms set to run test k alone: the table address in its `ld hl, table` set to the test's entry, and the entry
// after it set to 0.
export function oneTest(p: ZexallSms, k: number): Uint8Array {
  const rom = p.rom.slice();
  const entry = p.table + 2 * k;
  rom[p.operand] = entry & 0xff;
  rom[p.operand + 1] = entry >> 8;
  rom[entry + 2] = 0;
  rom[entry + 3] = 0;
  return rom;
}

// Runs test k alone on `design` (a root whose board is sega_8bit_board) and returns its item (checks/game-gear-zexall.ts
// runs it too).
export function runTest(design: Design, p: ZexallSms, k: number): ItemResult {
  const name = p.names[k];
  const rom = oneTest(p, k);
  const s = new Session(design, wasm);
  s.load('cartridge', rom);
  const m = s.machine;
  const sram = m.memSlot('board.cart_ram');
  let line = '';
  let at = 0;
  for (let frame = 0; frame < MAX_FRAMES; frame++) {
    s.run(FRAME);
    // The program blanks the RAM with spaces before it prints; two spaces follow the last character printed.
    for (;;) {
      const c = Number(m.memValue(sram, at));
      if (c === 0 || at >= 0x3ffe || (c === 32 && Number(m.memValue(sram, at + 1)) === 32)) break;
      at++;
      if (c !== 13) {
        line += String.fromCharCode(c);
        continue;
      }
      if (line === `${name} OK`) return { id: name, passed: 1, total: 1, failures: [] };
      if (line.startsWith(' CRC ') && line.includes(' expected ')) return { id: name, passed: 0, total: 1, failures: [line.trim()] };
      line = '';
    }
  }
  return { id: name, passed: 0, total: 1, failures: [`no result after ${MAX_FRAMES} frames`] };
}

export const masterSystemZexall: Check = {
  id: 'master-system-zexall',
  machine: 'master-system',
  divide: { slices: 8, units: async (env) => (await zexallSms(env)).names },
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    const p = await zexallSms(env);
    const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'master_system');
    const items = p.names.flatMap((name, k) => (units && !units.includes(name) ? [] : [runTest(design, p, k)]));
    return { check: this.id, unit: 'test', items };
  },
};
