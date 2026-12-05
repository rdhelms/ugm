// Runs ZEXALL-SMS 0.20 (zexall.sms, as checks/master-system-zexall.ts fetches and names it; GPL-2.0) on the Game Gear
// (machines/game-gear, root game_gear) on the WebAssembly tier (src/wasm.ts), exactly as that check runs it on the
// Master System: each test from power-on on its own, judged by what it writes into the cartridge's RAM. Its README
// says that version 0.20's tests "should now pass on 'normal' Z80s seen in Sega 8-bit and 16-bit systems"; on a Game
// Gear it finds a VDP with mode 4 and writes to it as on a Master System.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult } from '../src/evidence.ts';
import { runTest, zexallSms } from './master-system-zexall.ts';

export const FILES = ['machines/game-gear/game-gear.ugm', 'machines/master-system/master-system.ugm', 'machines/sega315-5124/sega315-5124.ugm', 'machines/tms9918/tms9918.ugm', 'machines/sn76489/sn76489.ugm', 'machines/z80/z80.ugm'];

export const gameGearZexall: Check = {
  id: 'game-gear-zexall',
  machine: 'game-gear',
  divide: { slices: 8, units: async (env) => (await zexallSms(env)).names },
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    const p = await zexallSms(env);
    const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'game_gear');
    const items = p.names.flatMap((name, k) => (units && !units.includes(name) ? [] : [runTest(design, p, k)]));
    return { check: this.id, unit: 'test', items };
  },
};
