// Reruns jsmolka's Game Boy Advance tests (https://github.com/jsmolka/gba-tests, MIT licence) on machines/gba, on the
// WebAssembly tier (the other tiers agree with it by the machine's tier agreement check, checks/tiers.ts), with UGM's
// own small BIOS (checks/gba-ares.ts). Each test program runs its tests in order, up to the first that fails, whose
// number it leaves in a register (0 when all pass) and draws on the screen, and then stays at one instruction for ever.
// The unit of the result is the program: it passes when it has come to that instruction with 0 in the register and a
// text on the screen. The programs in unsafe/ are left out, because their publisher says that the console itself does
// not pass them; those in ppu/ because they judge nothing; and bios/bios because it judges words that the console's own
// BIOS holds, which UGM has no right to give.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { bios, FILES, root, type Backup } from './gba-ares.ts';

export const JSMOLKA_REVISION = 'a7113b67e63f83a9b321696ddd7042ccfad6c881';

// Each program with the backup memory it expects.
const PROGRAMS: [string, Backup][] = [
  ['arm/arm', 'none'], ['thumb/thumb', 'none'], ['memory/memory', 'none'], ['nes/nes', 'none'],
  ['save/none', 'none'], ['save/sram', 'ram'], ['save/flash64', 'flash64'], ['save/flash128', 'flash128'],
];
const FRAMES = 100;

export const gbaJsmolka: Check = {
  id: 'gba-jsmolka',
  machine: 'gba',
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const items: ItemResult[] = [];
    for (const [program, backup] of PROGRAMS) {
      if (units && !units.includes(program)) continue;
      const rom = await env.fetch(`https://raw.githubusercontent.com/jsmolka/gba-tests/${JSMOLKA_REVISION}/${program}.gba`);
      const s = new Session(elaborate(sources, root(backup)), wasm);
      s.load('bios', bios());
      s.load('cartridge', rom);
      let picture: Uint8ClampedArray | Uint8Array | null = null;
      for (let f = 0; f < FRAMES; f++) picture = s.run(400000, { untilFrame: true }).frames[0]?.rgba ?? picture;
      const m = s.machine;
      const fetched = (): bigint => m.reg('board.cpu.pc');
      const at = new Set<bigint>();
      for (let k = 0; k < 200; k++) {
        s.run(1);
        at.add(fetched());
      }
      const failed = m.memValue(m.memSlot('board.cpu.r'), program === 'thumb/thumb' ? 7 : 12);
      const text = picture !== null && picture.some((v, k) => k % 4 !== 3 && v !== picture[k % 4]);
      const waits = at.size <= 3; // a branch to itself, and the two instructions after it that the processor fetches
      const failure = failed !== 0n ? `test ${failed} fails` : !waits ? 'has not ended' : !text ? 'shows no text' : null;
      items.push({ id: program, passed: failure === null ? 1 : 0, total: 1, failures: failure === null ? [] : [failure] });
    }
    return { check: 'gba-jsmolka', unit: 'program', items };
  },
};
