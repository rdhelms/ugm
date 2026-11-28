// Every check that reruns evidence for a claim. test/evidence.test.ts requires each to back a claim.

import type { Check } from '../src/evidence.ts';
import { m68000SingleStep, m68000SingleStepCompiled } from './m68000-singlestep.ts';
import { mos6502IsaSingleStep, mos6502SingleStep, mos6502SingleStepCompiled, nes6502SingleStep } from './mos6502-singlesteptests.ts';
import { accuracyCoin } from './accuracycoin.ts';
import { mos6502Link } from './mos6502-link.ts';
import { sm83SingleStep, sm83SingleStepCompiled } from './sm83-singlestep.ts';
import { dmgAcid2, dmgMooneye } from './dmg-test-roms.ts';
import { z80SingleStep, z80SingleStepCompiled } from './z80-singlestep.ts';
import { z80Interrupts, z80InterruptsCompiled } from './z80-interrupts.ts';
import { chip8Corax89 } from './chip8-corax89.ts';
import { chip8Link } from './chip8-link.ts';
import { zmachineCzech3, zmachineCzech4, zmachineCzech5, zmachineCzech8, zmachinePraxix } from './zmachine-czech.ts';

export const CHECKS: Check[] = [
  mos6502SingleStep, mos6502IsaSingleStep, mos6502SingleStepCompiled, mos6502Link, nes6502SingleStep,
  accuracyCoin,
  z80SingleStep, z80SingleStepCompiled, z80Interrupts, z80InterruptsCompiled,
  m68000SingleStep, m68000SingleStepCompiled,
  sm83SingleStep, sm83SingleStepCompiled,
  dmgMooneye, dmgAcid2,
  chip8Corax89, chip8Link,
  zmachineCzech3, zmachineCzech4, zmachineCzech5, zmachineCzech8, zmachinePraxix,
];
