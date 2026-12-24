// The whole Mega Drive of ares for the tests that compare UGM's Genesis with it (test/ares.ts, test/genesis-ares-oracle.cpp).

import { ARES_REVISION } from '../checks/genesis-ares.ts';
import type { AresConsole } from './ares.ts';

export const GENESIS: AresConsole = {
  name: 'genesis',
  revision: ARES_REVISION,
  folders: ['ares/md', 'ares/component', 'thirdparty/qon'],
  units: [
    ...['bus', 'cpu', 'apu', 'vdp', 'opn2', 'm32x', 'mcd', 'system', 'cartridge', 'controller'].map((d) => `ares/md/${d}/${d}.cpp`),
    ...['m68000', 'z80', 'sh2', 'ssp1601'].map((d) => `ares/component/processor/${d}/${d}.cpp`),
    'ares/component/audio/sn76489/sn76489.cpp', 'ares/component/audio/ym2612/ym2612.cpp', 'ares/component/eeprom/m24c/m24c.cpp',
    'ares/ares/memory/fixed-allocator.cpp', 'thirdparty/sljitAllocator.cpp', 'thirdparty/sljit/sljit_src/sljitLir.c', 'thirdparty/qon/qon.cpp',
  ],
  apart: false,
  resource: '',
};
