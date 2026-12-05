// Every check that reruns evidence for a claim. test/evidence.test.ts requires each to back a claim.

import type { Check } from '../src/evidence.ts';
import { m68000SingleStep, m68000SingleStepCompiled, m68000SingleStepClosure, m68000SingleStepWasm } from './m68000-singlestep.ts';
import { mos6502IsaSingleStep, mos6502SingleStep, mos6502SingleStepCompiled, mos6502SingleStepClosure, mos6502SingleStepWasm, nes6502SingleStep } from './mos6502-singlesteptests.ts';
import { accuracyCoin } from './accuracycoin.ts';
import { mos6502Link } from './mos6502-link.ts';
import { sm83SingleStep, sm83SingleStepCompiled, sm83SingleStepClosure, sm83SingleStepWasm } from './sm83-singlestep.ts';
import { cgbAcid2, cgbAcidHell, cgbAge, cgbBlargg, cgbHacktix, cgbMealybug, cgbMooneye, cgbRtc3test, cgbSameSuite, dmgAcid2, dmgAge, dmgBlargg, dmgGbmicrotest, dmgHacktix, dmgMealybug, dmgMooneye, dmgRtc3test, dmgSameSuite } from './game-boy-test-roms.ts';
import { z80SingleStep, z80SingleStepCompiled, z80SingleStepClosure, z80SingleStepWasm } from './z80-singlestep.ts';
import { z80Interrupts, z80InterruptsCompiled, z80InterruptsClosure, z80InterruptsWasm } from './z80-interrupts.ts';
import { chip8Corax89 } from './chip8-corax89.ts';
import { chip8Link } from './chip8-link.ts';
import { chip8Timendus } from './chip8-timendus.ts';
import { tabletennisDerivation, tabletennisLink, tabletennisMod } from './tabletennis.ts';
import { postbotDerivation, postbotLink, postbotMod } from './postbot.ts';
import { zx48Fusetest } from './zx48-fusetest.ts';
import { zx48Z80testCcf, zx48Z80testFull, zx48Z80testMemptr } from './zx48-z80test.ts';
import { masterSystemZexall } from './master-system-zexall.ts';
import { msxZexall } from './msx-zexall.ts';
import { sg1000Zexall } from './sg1000-zexall.ts';
import { gameGearZexall } from './game-gear-zexall.ts';
import { uxnConsoleTest, uxnFileTest, uxnOpctest, uxnSystemTest } from './uxn-tests.ts';
import { i8088SingleStep, i8088SingleStepClosure, i8088SingleStepWasm, i8088SingleStepCompiled } from './i8088-singlestep.ts';
import { adlibYmfm, soundBlasterYmfm, ym3812YmfmClosure, ym3812YmfmCompiled, ym3812YmfmReference, ym3812YmfmWasm } from './ym3812-ymfm.ts';
import { i8253Arduino } from './i8253-arduino.ts';
import { ibmpcGlabiosPost } from './ibmpc-glabios.ts';
import { ns16450Uart16750 } from './ns16450-uart16750.ts';
import { i8255Htl8255 } from './i8255-htl8255.ts';
import { i8259Htl8259 } from './i8259-htl8259.ts';
import { tiaSim2600 } from './tia-sim2600.ts';
import { zmachineCzech3, zmachineCzech4, zmachineCzech5, zmachineCzech8, zmachinePraxix } from './zmachine-czech.ts';

import { sn76489Mame, sn76489MameClosure, sn76489MameCompiled, sn76489MameWasm } from './sn76489-mame.ts';
import { tms9918Mame, tms9918MameClosure, tms9918MameCompiled, tms9918MameWasm } from './tms9918-mame.ts';
import { sega315_5124Mame, sega315_5124MameClosure, sega315_5124MameCompiled, sega315_5124MameWasm } from './sega315-5124-mame.ts';
export const CHECKS: Check[] = [
  sn76489Mame, sn76489MameCompiled, sn76489MameClosure, sn76489MameWasm,
  tms9918Mame, tms9918MameCompiled, tms9918MameClosure, tms9918MameWasm,
  sega315_5124Mame, sega315_5124MameCompiled, sega315_5124MameClosure, sega315_5124MameWasm,
  mos6502SingleStep, mos6502IsaSingleStep, mos6502SingleStepCompiled, mos6502SingleStepClosure, mos6502SingleStepWasm, mos6502Link, nes6502SingleStep,
  accuracyCoin,
  z80SingleStep, z80SingleStepCompiled, z80SingleStepClosure, z80SingleStepWasm, z80Interrupts, z80InterruptsCompiled, z80InterruptsClosure, z80InterruptsWasm,
  m68000SingleStep, m68000SingleStepCompiled, m68000SingleStepClosure, m68000SingleStepWasm,
  sm83SingleStep, sm83SingleStepCompiled, sm83SingleStepClosure, sm83SingleStepWasm,
  dmgMooneye, dmgAcid2, dmgBlargg, dmgAge, dmgMealybug, dmgSameSuite, dmgGbmicrotest, dmgHacktix, dmgRtc3test,
  cgbMooneye, cgbAcid2, cgbAcidHell, cgbBlargg, cgbAge, cgbMealybug, cgbSameSuite, cgbHacktix, cgbRtc3test,
  chip8Corax89, chip8Link, chip8Timendus,
  tabletennisDerivation, tabletennisLink, tabletennisMod,
  postbotDerivation, postbotLink, postbotMod,
  zmachineCzech3, zmachineCzech4, zmachineCzech5, zmachineCzech8, zmachinePraxix,
  zx48Fusetest, zx48Z80testFull, zx48Z80testCcf, zx48Z80testMemptr,
  masterSystemZexall,
  msxZexall,
  sg1000Zexall,
  gameGearZexall,
  uxnOpctest, uxnSystemTest, uxnConsoleTest, uxnFileTest,
  i8088SingleStep, i8088SingleStepCompiled, i8088SingleStepClosure, i8088SingleStepWasm,
  ym3812YmfmReference, ym3812YmfmCompiled, ym3812YmfmClosure, ym3812YmfmWasm, adlibYmfm, soundBlasterYmfm,
  i8253Arduino,
  ibmpcGlabiosPost,
  ns16450Uart16750,
  i8255Htl8255,
  i8259Htl8259,
  tiaSim2600,
];
