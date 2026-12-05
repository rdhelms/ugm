// Runs ZEXALL-SMS (the Z80 instruction exerciser of Frank D. Cringle, ported to the Sega Master System by J.G.
// Harston, Brett K, Maxim and Eric R. Quinn; GPL-2.0) on the Master System (machines/master-system, root
// master_system) on the WebAssembly tier (src/wasm.ts). The program is zexall.sms from its version 0.20 archive on
// SMS Power, which also holds its source and licence; the archive is fetched at test time and zexall.sms is named
// by its SHA-256.
//
// ZEXALL-SMS runs each of its tests over many states of the processor and compares a CRC of the results with the
// CRC that its author recorded on a Master System. It writes what it prints, as ASCII with lines ended by 13, into
// the cartridge's RAM from its start (and to the screen in mode 4, and to an emulator's debug console, which a
// Master System does not have). The items are its tests: a test passes when its line ends in "OK"; a line that ends
// in a CRC and the CRC expected fails it. The counts that its SCF/CCF pre-test prints are not judged: its README
// says they vary from one model of Z80 to another. The run ends when it prints "Tests complete", or fails after
// MAX_FRAMES frames.

import { elaborate, Session } from '../src/index.ts';
import { wasm } from '../src/wasm.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { unzip } from './formats.ts';

const ARCHIVE = 'https://www.smspower.org/uploads/Homebrew/ZEXALL-SMS-0.20.zip';
export const ZEXALL_SHA256 = '25e205207745781a556003a800e60d9ec52330fb1cec1639dcf554a06e622e66';
const FILES = ['machines/master-system/master-system.ugm', 'machines/sega315-5124/sega315-5124.ugm', 'machines/sn76489/sn76489.ugm', 'machines/z80/z80.ugm'];
const FRAME = 59736; // ticks in a frame
const MAX_FRAMES = 1_000_000;

// Runs ZEXALL-SMS and returns the lines it wrote into the cartridge's RAM, and whether it finished.
export async function runZexall(env: CheckEnv): Promise<{ lines: string[]; finished: boolean }> {
  const files = await unzip(await env.fetch(ARCHIVE));
  const rom = files.get('zexall.sms');
  if (!rom || sha256(rom) !== ZEXALL_SHA256) throw new Error('ZEXALL-SMS 0.20: zexall.sms is missing from the archive, or is not the file this check names');
  const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'master_system');
  const s = new Session(design, wasm);
  s.load('cartridge', rom);
  const m = s.machine;
  const sram = m.memSlot('cart_ram');
  const lines: string[] = [];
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
      lines.push(line);
      if (line === 'Tests complete') return { lines, finished: true };
      line = '';
    }
  }
  return { lines, finished: false };
}

export function zexallItems(run: { lines: string[]; finished: boolean }): ItemResult[] {
  const items: ItemResult[] = [];
  for (const l of run.lines) {
    if (/ OK$/.test(l)) items.push({ id: l.slice(0, -3), passed: 1, total: 1, failures: [] });
    const m = /^(.*) CRC [0-9a-f]{8} expected [0-9a-f]{8}$/i.exec(l);
    if (m) items.push({ id: m[1], passed: 0, total: 1, failures: [l] });
  }
  if (!run.finished) items.push({ id: 'Tests complete', passed: 0, total: 1, failures: [`not printed after ${MAX_FRAMES} frames`] });
  return items;
}

export const masterSystemZexall: Check = {
  id: 'master-system-zexall',
  machine: 'master-system',
  async run(env: CheckEnv): Promise<CheckResult> {
    return { check: this.id, unit: 'test', items: zexallItems(await runZexall(env)) };
  },
};
