// Every check that reruns evidence for a claim. test/evidence.test.ts requires each to back a claim.

import type { Check } from '../src/evidence.ts';
import { ay38910Tiers, ym2149Tiers, i8237Tiers, upd765Tiers, i8088Tiers, m68000Tiers, mos6502Tiers, sm83Tiers, z80Tiers, sn76489Tiers, tms9918Tiers, sega315_5124Tiers, ym3812Tiers, ym2151Tiers, ym2612Tiers, nesTiers, dmgTiers, cgbTiers, ibmpcTiers, masterSystemTiers, msxTiers, gameGearTiers, sg1000Tiers, postbotTiers, tabletennisTiers, tiaTiers, atari2600Tiers, dpcTiers, mos6532Tiers, uxnTiers, zmachineTiers, zx48Tiers, adlibTiers, soundblasterTiers, colecovisionTiers, agiTiers, serialmouseTiers, ataTiers, cgaTiers, egaTiers, vgaTiers } from './tiers.ts';
import { m68000SingleStep } from './m68000-singlestep.ts';
import { mos6502IsaSingleStep, mos6502SingleStep, nes6502SingleStep } from './mos6502-singlesteptests.ts';
import { accuracyCoin } from './accuracycoin.ts';
import { mos6502Link } from './mos6502-link.ts';
import { sm83SingleStep } from './sm83-singlestep.ts';
import { cgbAcid2, cgbAcidHell, cgbAge, cgbBlargg, cgbHacktix, cgbMealybug, cgbMooneye, cgbRtc3test, cgbSameSuite, dmgAcid2, dmgAge, dmgBlargg, dmgGbmicrotest, dmgHacktix, dmgMealybug, dmgMooneye, dmgRtc3test, dmgSameSuite } from './game-boy-test-roms.ts';
import { z80SingleStep } from './z80-singlestep.ts';
import { z80Interrupts } from './z80-interrupts.ts';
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
import { i8088SingleStep } from './i8088-singlestep.ts';
import { adlibYmfm, soundBlasterYmfm, ym3812YmfmWasm } from './ym3812-ymfm.ts';
import { ym2151YmfmWasm } from './ym2151-ymfm.ts';
import { ym2612YmfmWasm } from './ym2612-ymfm.ts';
import { i8253Arduino } from './i8253-arduino.ts';
import { ibmpcGlabiosPost } from './ibmpc-glabios.ts';
import { ns16450Uart16750 } from './ns16450-uart16750.ts';
import { i8255Htl8255 } from './i8255-htl8255.ts';
import { i8259Htl8259 } from './i8259-htl8259.ts';
import { tiaSim2600 } from './tia-sim2600.ts';
import { atari2600Sim2600 } from './atari2600-sim2600.ts';
import { dpcMame, vcsCartridgeMame } from './vcs-cartridge-mame.ts';
import { mos6532Mame } from './mos6532-mame.ts';
import { zmachineCzech3, zmachineCzech4, zmachineCzech5, zmachineCzech8, zmachinePraxix } from './zmachine-czech.ts';

import { sn76489Mame } from './sn76489-mame.ts';
import { ay38910Mame, ym2149Mame } from './ay38910-mame.ts';
import { i8237Mame } from './i8237-mame.ts';
import { upd765Mame } from './upd765-mame.ts';
import { serialmouseMame } from './serialmouse-mame.ts';
import { ataMame } from './ata-mame.ts';
import { tms9918Mame } from './tms9918-mame.ts';
import { sega315_5124Mame } from './sega315-5124-mame.ts';
import { cga86box } from './cga-86box.ts';
import { ega86box } from './ega-86box.ts';
import { vga86box } from './vga-86box.ts';
import { agiSierraKq1, agiSierraKq2, agiSierraKq3, agiSierraSq1, agiSierraSq2 } from './agi-sierra.ts';
export const CHECKS: Check[] = [
  sn76489Mame, sn76489Tiers,
  ay38910Mame, ay38910Tiers,
  ym2149Mame, ym2149Tiers,
  i8237Mame, i8237Tiers,
  upd765Mame, upd765Tiers,
  serialmouseMame, serialmouseTiers,
  ataMame, ataTiers,
  tms9918Mame, tms9918Tiers,
  sega315_5124Mame, sega315_5124Tiers,
  cga86box, cgaTiers,
  ega86box, egaTiers,
  vga86box, vgaTiers,
  agiSierraKq1, agiSierraKq2, agiSierraKq3, agiSierraSq1, agiSierraSq2,
  mos6502SingleStep, mos6502IsaSingleStep, mos6502Tiers, mos6502Link, nes6502SingleStep,
  accuracyCoin,
  z80SingleStep, z80Interrupts, z80Tiers,
  m68000SingleStep, m68000Tiers,
  sm83SingleStep, sm83Tiers,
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
  i8088SingleStep, i8088Tiers,
  ym3812YmfmWasm, ym3812Tiers, adlibYmfm, soundBlasterYmfm,
  ym2151YmfmWasm, ym2151Tiers,
  ym2612YmfmWasm, ym2612Tiers,
  i8253Arduino,
  ibmpcGlabiosPost,
  ns16450Uart16750,
  i8255Htl8255,
  i8259Htl8259,
  tiaSim2600, atari2600Sim2600, vcsCartridgeMame, atari2600Tiers, dpcMame, dpcTiers, mos6532Mame, mos6532Tiers,
  nesTiers, dmgTiers, cgbTiers, ibmpcTiers, masterSystemTiers, msxTiers, gameGearTiers, sg1000Tiers, postbotTiers, tabletennisTiers, tiaTiers, uxnTiers, zmachineTiers, zx48Tiers, adlibTiers, soundblasterTiers, colecovisionTiers, agiTiers,
];
