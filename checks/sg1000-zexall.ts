// Runs ZEXALL-SMS 0.20 (zexall.sms, as checks/master-system-zexall.ts fetches and names it; GPL-2.0) on the SG-1000
// (machines/sg1000, root sg1000) on the WebAssembly tier (src/wasm.ts). Its README says it writes to "a TMS9918 VDP
// in mode 2 (text mode)" when it finds no Master System VDP, "so this should work on an SG-1000"; the SG-1000 maps
// the first 48 KiB of the cartridge, which hold all of the program (the rest of its 64 KiB is padding), and has no
// cartridge RAM, so of its outputs only the screen remains.
//
// The items are its tests, each run from power-on on its own as checks/master-system-zexall.ts sets the program to
// run one test (oneTest). After each frame the check reads the screen as text from VRAM: the name table at register
// 2 bits 3..0 times 0x400, 24 rows of 40 characters, each the ASCII code of its character. A test passes when a row
// is its name followed by " OK", and fails when a row starts with " CRC " and holds " expected ", or when neither
// shows within MAX_FRAMES frames. The SCF/CCF pre-test's counts are not judged, as for the Master System.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import type { Design } from '../src/ir.ts';
import { wasm } from '../src/wasm.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { oneTest, zexallSms, type ZexallSms } from './master-system-zexall.ts';

export const FILES = ['machines/sg1000/sg1000.ugm', 'machines/tms9918/tms9918.ugm', 'machines/sn76489/sn76489.ugm', 'machines/z80/z80.ugm'];
const FRAME = 59736; // ticks in a frame
const MAX_FRAMES = 400_000;

function runTest(design: Design, p: ZexallSms, k: number): ItemResult {
  const name = p.names[k];
  const s = new Session(design, wasm);
  s.load('cartridge', oneTest(p, k).subarray(0, 0xc000));
  const m = s.machine;
  const vram = m.memSlot('vdp.vram');
  for (let frame = 0; frame < MAX_FRAMES; frame++) {
    s.run(FRAME);
    const base = (Number(m.reg('vdp.reg2')) & 15) << 10;
    for (let row = 0; row < 24; row++) {
      let text = '';
      for (let c = 0; c < 40; c++) text += String.fromCharCode(Number(m.memValue(vram, base + row * 40 + c)));
      text = text.replace(/[\0 ]+$/, '');
      if (text === `${name} OK`) return { id: name, passed: 1, total: 1, failures: [] };
      if (text.startsWith(' CRC ') && text.includes(' expected ')) return { id: name, passed: 0, total: 1, failures: [text.trim()] };
    }
  }
  return { id: name, passed: 0, total: 1, failures: [`no result after ${MAX_FRAMES} frames`] };
}

export const sg1000Zexall: Check = {
  id: 'sg1000-zexall',
  machine: 'sg1000',
  divide: { slices: 8, units: async (env) => (await zexallSms(env)).names },
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    const p = await zexallSms(env);
    const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'sg1000');
    const items = p.names.flatMap((name, k) => (units && !units.includes(name) ? [] : [runTest(design, p, k)]));
    return { check: this.id, unit: 'test', items };
  },
};
