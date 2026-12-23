// The whole NES of ares for the tests that compare UGM's NES with it (test/ares.ts, test/nes-ares-oracle.cpp).

import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ARES_REVISION, FRAMES, VOICE_FRAMES, aresArguments, build, type Board, type Voice } from '../checks/nes-ares.ts';
import type { AresConsole } from './ares.ts';

export const NES: AresConsole = {
  name: 'nes',
  revision: ARES_REVISION,
  folders: ['ares/fc', 'ares/component', 'thirdparty/ymfm'],
  units: [
    ...['vs/unisystem', 'system/system', 'controller/controller', 'expansion/expansion', 'cartridge/cartridge', 'cpu/cpu', 'apu/apu', 'ppu/ppu', 'fds/fds'].map((u) => `ares/fc/${u}.cpp`),
    'ares/component/processor/mos6502/mos6502.cpp', 'ares/component/audio/ym2149/ym2149.cpp', 'ares/component/audio/ym2413/ym2413.cpp',
    'ares/component/eeprom/m24c/m24c.cpp', 'ares/component/flash/sst39sf0x0/sst39sf0x0.cpp', 'ares/component/arcade/dip-switches.cpp',
    ...['adpcm', 'opn', 'ssg'].map((u) => `thirdparty/ymfm/src/ymfm_${u}.cpp`), 'thirdparty/sljitAllocator.cpp',
  ],
  include: ['thirdparty/ymfm/src'],
  apart: false,
  // Only the light gun's crosshair, which the oracle defines empty.
  resource: `namespace Resource::Sprite::Famicom {
extern const unsigned char Crosshair[1];
}
`,
};

export function aresRun(exe: string, dir: string, b: Board, frames = FRAMES, more: string[] = []): Uint8Array {
  const { prg, chr } = build(b);
  const file = (kind: string) => join(dir, `${b.name.replace(/\W+/g, '-')}.${kind}`);
  writeFileSync(file('prg'), prg);
  writeFileSync(file('chr'), chr);
  return new Uint8Array(execFileSync(exe, [file('prg'), file('chr'), String(frames), '0', ...aresArguments(b), ...more], { maxBuffer: 1 << 26 }));
}

export function aresHeard(exe: string, dir: string, v: Voice): Int32Array {
  const bytes = aresRun(exe, dir, v, VOICE_FRAMES, ['sound=1']);
  return new Int32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4);
}
