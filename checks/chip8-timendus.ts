// Reruns three ROMs of Timendus's CHIP-8 test suite (https://github.com/Timendus/chip8-test-suite, GPL-3.0, fetched
// at test time at a fixed revision) on SUPER-CHIP 1.1 as on the HP 48 (machines/chip8, root chip8_schip): 3-corax+
// (each instruction), 4-flags (VF after each arithmetic instruction) and 5-quirks (the behaviours on which the
// interpreters differ), the last told, as its README gives, to test SUPER-CHIP's legacy behaviour (the value 4 at
// 0x1FF). Its README says that for SUPER-CHIP "the test suite has been tested against real HP48 graphing calculators".
//
// Each ROM shows each of its results as a mark of 3 x 3 low-resolution pixels (its source: flag-ok, flag-err in
// src/utils/text-rendering.8o; image-ok, image-no in src/tests/3-corax+.8o): rows 101, 110, 100 for a pass and 101,
// 010, 101 for a failure, drawn with the pixels around them dark. The items are the marks on the screen after
// SECONDS seconds, each named by its ROM and its place (column, row); an item passes when its mark is the pass mark.
// The unit of the result is one mark.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';

export const SUITE_REVISION = '29996e227144f38226e1f854ed9f434a36926e45';
const ROM = (name: string) => `https://raw.githubusercontent.com/Timendus/chip8-test-suite/${SUITE_REVISION}/bin/${name}.ch8`;
const FILES = ['machines/chip8/chip8.ugm'];
const SECONDS = 10;
// The ROMs, each with the value it is given at 0x1FF (0: none).
const ROMS: [string, number][] = [['3-corax+', 0], ['4-flags', 0], ['5-quirks', 4]];
const PASS = [0b101, 0b110, 0b100];
const FAIL = [0b101, 0b010, 0b101];

// The marks on a low-resolution screen of 64 x 32 pixels (lit(x, y)).
export function marks(lit: (x: number, y: number) => boolean): { x: number; y: number; pass: boolean }[] {
  const at = (x: number, y: number) => x >= 0 && x < 64 && y >= 0 && y < 32 && lit(x, y);
  const out: { x: number; y: number; pass: boolean }[] = [];
  for (let y = 0; y + 3 <= 32; y++) {
    for (let x = 0; x + 3 <= 64; x++) {
      const rows = [0, 1, 2].map((r) => [0, 1, 2].reduce((bits, c) => (bits << 1) | (at(x + c, y + r) ? 1 : 0), 0));
      const same = (m: number[]) => m.every((b, r) => b === rows[r]);
      if (!same(PASS) && !same(FAIL)) continue;
      let dark = true;
      for (let r = -1; r <= 3 && dark; r++) for (let c = -1; c <= 3 && dark; c++) if ((r < 0 || r > 2 || c < 0 || c > 2) && at(x + c, y + r)) dark = false;
      if (dark) out.push({ x, y, pass: same(PASS) });
    }
  }
  return out;
}

export const chip8Timendus: Check = {
  id: 'chip8-timendus-schip',
  machine: 'chip8',
  async run(env: CheckEnv): Promise<CheckResult> {
    const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'chip8_schip');
    const items: ItemResult[] = [];
    for (const [name, platform] of ROMS) {
      const s = new Session(design);
      s.load('program', await env.fetch(ROM(name)));
      if (platform !== 0) s.machine.setMemValue(s.machine.memSlot('m.ram'), 0x1ff, BigInt(platform));
      const rate = Number(design.host.clock!.num) / Number(design.host.clock!.den);
      const out = s.run(rate * SECONDS);
      const frame = out.frames[out.frames.length - 1];
      const width = frame.width;
      const scale = width / 64;
      const found = marks((x, y) => frame.rgba[((y * scale) * width + x * scale) * 4] !== 0);
      if (found.length === 0) items.push({ id: `${name}: marks`, passed: 0, total: 1, failures: ['no mark on the screen'] });
      for (const m of found) items.push({ id: `${name}: mark at ${m.x}, ${m.y}`, passed: m.pass ? 1 : 0, total: 1, failures: m.pass ? [] : ['the failure mark'] });
    }
    return { check: this.id, unit: 'mark', items };
  },
};
