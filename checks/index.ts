// Every check that reruns evidence for a claim. test/evidence.test.ts requires each to back a claim.

import type { Check } from '../src/evidence.ts';
import { mos6502SingleStep } from './mos6502-singlestep.ts';
import { z80SingleStep, z80SingleStepCompiled } from './z80-singlestep.ts';

export const CHECKS: Check[] = [mos6502SingleStep, z80SingleStep, z80SingleStepCompiled];
