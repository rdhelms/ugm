// What ares's PC Engine is built from, for the drivers test/pc-engine-ares-oracle.cpp and test/pc-engine-cd-ares-oracle.cpp.

import { ARES_REVISION } from '../checks/pc-engine-ares.ts';
import type { AresConsole } from './ares.ts';

export const PC_ENGINE: AresConsole = {
  name: 'pc-engine',
  revision: ARES_REVISION,
  folders: ['ares/pce', 'ares/component/processor/huc6280', 'ares/component/audio/msm5205', 'thirdparty/qon'],
  units: [
    ...['cartridge', 'controller', 'cpu', 'pcd', 'psg', 'system'].map((d) => `ares/pce/${d}/${d}.cpp`),
    'ares/pce/vdp/vdp.cpp', 'ares/pce/vdp-performance/vdp.cpp', 'ares/component/processor/huc6280/huc6280.cpp',
    'ares/component/audio/msm5205/msm5205.cpp', 'thirdparty/sljitAllocator.cpp', 'thirdparty/qon/qon.cpp',
  ],
  apart: true, // its sound generator makes no sound, and time does not pass for it, without one of ares's profiles
  resource: '',
};
