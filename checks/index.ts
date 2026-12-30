// Every check that reruns evidence for a claim. test/evidence.test.ts requires each to back a claim.

import { amiga1200Puae, amiga1200PuaeDiffers, m68020Puae } from './amiga1200-puae.ts';
import { amiga500VAmiga, amiga500VAmigaDiffers } from './amiga500-vamiga.ts';
import type { Check } from '../src/evidence.ts';
import { arcadia2001TestCard } from './arcadia-2001-test-card.ts';
import { segaPicoTestCard } from './sega-pico-test-card.ts';
import { cocoWiring } from './coco-wiring.ts';
import { electronWiring } from './electron-wiring.ts';
import { tapeDeckUef } from './tape-deck-uef.ts';
import { zx81Wiring } from './zx81-wiring.ts';
import { mc6847Chips } from './mc6847-chips.ts';
import { vic20Wiring } from './vic20-wiring.ts';
import { vic6560Chips } from './vic6560-chips.ts';
import { MACHINE_TIERS } from './machine-tiers.ts';
import { arm7tdmiSingleStep } from './arm7tdmi-singlesteptests.ts';
import { arm946esSingleStep } from './arm946e-s-singlesteptests.ts';
import { arm946esSkyemu } from './arm946e-s-skyemu.ts';
import { wdc65816SingleStep } from './wdc65816-singlesteptests.ts';
import { spc700SingleStep } from './spc700-singlesteptests.ts';
import { m68000SingleStep } from './m68000-singlestep.ts';
import { mos6502IsaSingleStep, mos6502SingleStep, nes6502SingleStep } from './mos6502-singlesteptests.ts';
import { accuracyCoin } from './accuracycoin.ts';
import { mmc3Test } from './mmc3-test.ts';
import { nesAres } from './nes-ares.ts';
import { mos6502Link } from './mos6502-link.ts';
import { mos6502Nestest } from './mos6502-nestest.ts';
import { sm83SingleStep } from './sm83-singlestep.ts';
import { cgbAcid2, cgbAcidHell, cgbAge, cgbBlargg, cgbGambatte, cgbHacktix, cgbMealybug, cgbMooneye, cgbRtc3test, cgbSameSuite, dmgAcid2, dmgAge, dmgBlargg, dmgGambatte, dmgGbmicrotest, dmgHacktix, dmgMealybug, dmgMooneye, dmgRtc3test, dmgSameSuite } from './game-boy-test-roms.ts';
import { cgbHomebrew, dmgHomebrew, gbaHomebrew, nesHomebrew } from './homebrew.ts';
import { z80SingleStep } from './z80-singlestep.ts';
import { z80Interrupts } from './z80-interrupts.ts';
import { chip8Corax89 } from './chip8-corax89.ts';
import { chip8Link } from './chip8-link.ts';
import { chip8Timendus } from './chip8-timendus.ts';
import { tabletennisDerivation, tabletennisLink, tabletennisMod } from './tabletennis.ts';
import { postbotDerivation, postbotLink, postbotMod } from './postbot.ts';
import { zxFusetests } from './zx48-fusetest.ts';
import { zx48Z80testCcf, zx48Z80testFull, zx48Z80testMemptr } from './zx48-z80test.ts';
import { masterSystemZexall } from './master-system-zexall.ts';
import { sharedComponentCheck } from './shared-component.ts';
import { msxCartridge } from './msx-cartridge.ts';
import { msx2Wiring, msxWiring } from './msx-wiring.ts';
import { sg1000Wiring } from './sg1000-wiring.ts';
import { colecovisionWiring } from './colecovision-wiring.ts';
import { creativisionTestCard } from './creativision-test-card.ts';
import { gameGearWiring, masterSystemWiring } from './sega-8bit-board-wiring.ts';
import { wasm4Runtime } from './wasm4-runtime.ts';
import { wasm4Sound } from './wasm4-sound.ts';
import { flashAdobeAs3, flashAdobeEcma3, flashAdobeOther, flashRuffle, flashRuffle3, flashShumway } from './flash-ruffle.ts';
import { scratchRecorded } from './scratch-recorded.ts';
import { windowsDirect3d, windowsOpengl } from './windows-pictures.ts';
import { windowsRecorded } from './windows-recorded.ts';
import { androidRecorded } from './android-recorded.ts';
import { javaPhonePictures } from './java-phone-pictures.ts';
import { javaPrograms } from './java-programs.ts';
import { javascriptTest262 } from './javascript-test262.ts';
import { webPageCanvas } from './web-page-canvas.ts';
import { webPageDatabases, webPageWebassembly } from './web-page-programs.ts';
import { webPageWebgl } from './web-page-webgl.ts';
import { pythonLanguageTests, pythonModuleTests, pythonTypeTests } from './python-tests.ts';
import { pyxelPictures, pyxelSounds } from './pyxel.ts';
import { luaCompiler } from './lua-compiler.ts';
import { luaLuajit } from './lua-luajit.ts';
import { loveAnswers, loveGames, loveScenes } from './love.ts';
import { glslFunctions } from './glsl-functions.ts';
import { truetypeLetters } from './truetype-letters.ts';
import { luaPico8 } from './lua-pico8.ts';
import { luaPico8Angles } from './lua-pico8-angles.ts';
import { luaPrograms } from './lua-programs.ts';
import { luaTestsuite } from './lua-testsuite.ts';
import { pico8Fake08 } from './pico8-fake08.ts';
import { pico8Recordings } from './pico8-recordings.ts';
import { pico8Zepto8 } from './pico8-zepto8.ts';
import { tic80Core } from './tic80-core.ts';
import { webassemblyTestsuite } from './webassembly-testsuite.ts';
import { uxnConsoleTest, uxnFileTest, uxnOpctest, uxnSystemTest } from './uxn-tests.ts';
import { i8088SingleStep } from './i8088-singlestep.ts';
import { v20SingleStep, v20SingleStepClocks } from './v20-singlesteptests.ts';
import { x87Host } from './x87-host.ts';
import { x87Trans } from './x87-trans.ts';
import { i386SingleStep, i386SingleStepBus, i386SingleStepClocks, i386SingleStepCycleClocks } from './i386-singlestep.ts';
import { i386Test386 } from './i386-test386.ts';
import { adlibYmfm, soundBlasterYmfm, ym3812YmfmWasm } from './ym3812-ymfm.ts';
import { ym2151YmfmWasm } from './ym2151-ymfm.ts';
import { ym2612YmfmWasm } from './ym2612-ymfm.ts';
import { ym2203Ymfm } from './ym2203-ymfm.ts';
import { ym2610Ymfm } from './ym2610-ymfm.ts';
import { y8950Ymfm } from './y8950-ymfm.ts';
import { soundBankFluidsynth } from './sound-bank-fluidsynth.ts';
import { ymf262Ymfm } from './ymf262-ymfm.ts';
import { lspc2Mame } from './lspc2-mame.ts';
import { atariStBusErrors, atariStHatari, atariStHatariTests, atariSteBusErrors, atariSteHatari, atariSteHatariTests } from './atari-st-hatari.ts';
import { neoGeoAres } from './neo-geo-ares.ts';
import { neoGeoCdMame } from './neo-geo-cd-mame.ts';
import { neoGeoCdStartRomCalls } from './neo-geo-cd-start-rom-calls.ts';
import { neoGeoKrom } from './neo-geo-krom.ts';
import { neoGeoStartRomCalls } from './neo-geo-start-rom-calls.ts';
import { neoGeoTestCardCheck } from './neo-geo-test-card.ts';
import { sdspSnesSpcWasm } from './sdsp-snes-spc.ts';
import { snesSoundSnesSpcWasm } from './snes-sound-snes-spc.ts';
import { snesAresWasm } from './snes-ares.ts';
import { huc6280SingleStep } from './huc6280-singlesteptests.ts';
import { huc6280PsgMame } from './huc6280-psg-mame.ts';
import { pcEngineAres } from './pc-engine-ares.ts';
import { pcEngineCdAres } from './pc-engine-cd-ares.ts';
import { supergrafxAres } from './supergrafx-ares.ts';
import { v30mzAres } from './v30mz-ares.ts';
import { neoGeoPocketAres } from './neo-geo-pocket-ares.ts';
import { tlcs900hAres } from './tlcs900h-ares.ts';
import { s1c88Manual } from './s1c88-manual.ts';
import { s2650Manual } from './s2650-manual.ts';
import { cdp1802Manual } from './cdp1802-manual.ts';
import { pic1650Mame } from './pic1650-mame.ts';
import { pps41Mame } from './pps41-mame.ts';
import { unspVeesem } from './unsp-veesem.ts';
import { spg200Veesem } from './spg200-veesem.ts';
import { cop400Mame } from './cop400-mame.ts';
import { cop410DataSheet } from './cop410-data-sheet.ts';
import { ucom87DataSheet } from './ucom87-data-sheet.ts';
import { f8Guide } from './f8-guide.ts';
import { sm8500Mame } from './sm8500-mame.ts';
import { microvisionCard } from './microvision-test-card.ts';
import { tms1000Mame } from './tms1000-mame.ts';
import { sm510Mame } from './sm510-mame.ts';
import { b6000Mame } from './b6000-mame.ts';
import { hmcs40Mame } from './hmcs40-mame.ts';
import { ucom4Mame } from './ucom4-mame.ts';
import { epochTv1 } from './epoch-tv1.ts';
import { wdc65c02SingleStep } from './wdc65c02-singlesteptests.ts';
import { mikeyHandy, suzyHandy } from './lynx-handy.ts';
import { lynxHandy } from './lynx-console-handy.ts';
import { wonderswanAres } from './wonderswan-ares.ts';
import { wonderswanCpuTest, wonderswanHwTest, wonderswanTimingTest } from './wonderswan-programs.ts';
import { gbaAresWasm } from './gba-ares.ts';
import { gbaJsmolka } from './gba-jsmolka.ts';
import { r3000SingleStep } from './r3000-singlesteptests.ts';
import { psxSpuAresWasm } from './psx-spu-ares.ts';
import { playstationDriveAres } from './playstation-drive-ares.ts';
import { playstationSocketsAres } from './playstation-sockets-ares.ts';
import { playstationPs1Tests } from './playstation-ps1-tests.ts';
import { i8253Arduino } from './i8253-arduino.ts';
import { ibmpcGlabiosPost } from './ibmpc-glabios.ts';
import { ns16450Uart16750 } from './ns16450-uart16750.ts';
import { i8255Htl8255 } from './i8255-htl8255.ts';
import { i8259Htl8259 } from './i8259-htl8259.ts';
import { tiaSim2600 } from './tia-sim2600.ts';
import { atari2600Sim2600 } from './atari2600-sim2600.ts';
import { atari2600Sim2600Reads } from './atari2600-sim2600-reads.ts';
import { dpcMame, vcsCartridgeMame } from './vcs-cartridge-mame.ts';
import { mos6532Mame } from './mos6532-mame.ts';
import { zmachineCzech3, zmachineCzech4, zmachineCzech5, zmachineCzech8, zmachinePraxix } from './zmachine-czech.ts';

import { sn76489Mame } from './sn76489-mame.ts';
import { msm6258Mame } from './msm6258-mame.ts';
import { pacmanMame } from './pacman-mame.ts';
import { ay38910Mame, ay38914Mame, ym2149Mame } from './ay38910-mame.ts';
import { cp1610Mame } from './cp1610-mame.ts';
import { i8048Mame } from './i8048-mame.ts';
import { i8051Mame } from './i8051-mame.ts';
import { mb88xxMame } from './mb88xx-mame.ts';
import { i8080SingleStep } from './i8080-singlesteptests.ts';
import { i8244Mame } from './i8244-mame.ts';
import { v810Mame } from './v810-mame.ts';
import { v810Results } from './v810-results.ts';
import { virtualBoyPicture } from './virtual-boy-picture.ts';
import { virtualBoySound } from './virtual-boy-sound.ts';
import { virtualBoyTestCard } from './virtual-boy-test-card.ts';
import { odyssey2TestCard } from './odyssey2-test-card.ts';
import { pv1000TestCard } from './pv-1000-test-card.ts';
import { sticMame } from './stic-mame.ts';
import { intellivisionTestCard } from './intellivision-test-card.ts';
import { pokemonMiniTestCard } from './pokemon-mini-test-card.ts';
import { supervisionTestCard } from './supervision-test-card.ts';
import { vc4000TestCard } from './vc4000-test-card.ts';
import { studio2TestCard } from './studio2-test-card.ts';
import { adventureVisionTestCard } from './adventure-vision-test-card.ts';
import { gamePocketTestCard } from './game-pocket-test-card.ts';
import { channelFTestCard } from './channel-f-test-card.ts';
import { gameComTestCard } from './game-com-test-card.ts';
import { lc8670Mame } from './lc8670-mame.ts';
import { gx4000TestCard } from './gx4000-test-card.ts';
import { apfMp1000TestCard } from './apf-mp1000-test-card.ts';
import { rx78TestCard } from './rx-78-test-card.ts';
import { socratesTestCard } from './socrates-test-card.ts';
import { vsmileTestCard } from './vsmile-test-card.ts';
import { superVision8000TestCard } from './super-vision-8000-test-card.ts';
import { videobrainTestCard } from './videobrain-test-card.ts';
import { lightGamesCard } from './light-games-test-card.ts';
import { lcdGamesCard } from './lcd-games-test-card.ts';
import { vfdGamesCard } from './vfd-games-test-card.ts';
import { vmuTestCard } from './vmu-test-card.ts';
import { pocketstationTestCard } from './pocketstation-test-card.ts';
import { scvTestCard } from './super-cassette-vision-test-card.ts';
import { megaDuckTestCard } from './mega-duck-test-card.ts';
import { myVisionTestCard } from './my-vision-test-card.ts';
import { cps1Mame } from './cps1-mame.ts';
import { dkongMame } from './dkong-mame.ts';
import { galagaMame } from './galaga-mame.ts';
import { bosconianXeviousMame } from './bosconian-xevious-mame.ts';
import { galagaSoundMame } from './galaga-sound-mame.ts';
import { asteroidsMame } from './asteroids-mame.ts';
import { asteroidsSoundMame } from './asteroids-sound-mame.ts';
import { dvgMame } from './dvg-mame.ts';
import { dkongSoundMame } from './dkong-sound-mame.ts';
import { galaxianMame } from './galaxian-mame.ts';
import { galaxianSoundMame } from './galaxian-sound-mame.ts';
import { taitoF2Mame } from './taito-f2-mame.ts';
import { taitoXMame } from './taito-x-mame.ts';
import { outrunMame } from './outrun-mame.ts';
import { system16Mame } from './system16-mame.ts';
import { hangOnMame } from './hang-on-mame.ts';
import { xBoardMame } from './x-board-mame.ts';
import { yBoardMame } from './y-board-mame.ts';
import { capcom1984Mame } from './capcom-1984-mame.ts';
import { capcom8bitMame } from './capcom-8bit-mame.ts';
import { iremM52Mame } from './irem-m52-mame.ts';
import { iremM62Mame } from './irem-m62-mame.ts';
import { williamsMame } from './williams-6809-mame.ts';
import { astrocadeArcadeMame } from './astrocade-arcade-mame.ts';
import { exidy1977Mame } from './exidy-1977-mame.ts';
import { exidy440Mame } from './exidy-440-mame.ts';
import { exidy6502Mame } from './exidy-6502-mame.ts';
import { gridleeMame } from './gridlee-mame.ts';
import { ladyBugMame } from './lady-bug-mame.ts';
import { mcr3Mame } from './mcr3-mame.ts';
import { midway8080Mame } from './midway-8080-mame.ts';
import { midway8080SoundMame } from './midway-8080-sound-mame.ts';
import { mcrMame } from './mcr-mame.ts';
import { iremM72Mame } from './irem-m72-mame.ts';
import { k052001Mame } from './k052001-mame.ts';
import { konami052001Mame } from './konami-052001-mame.ts';
import { konami053251Mame } from './konami-053251-mame.ts';
import { konamiTmntMame } from './konami-tmnt-mame.ts';
import { namcoMappyMame } from './namco-mappy-mame.ts';
import { nemesisMame } from './nemesis-mame.ts';
import { downtownMame } from './downtown-mame.ts';
import { setaMame } from './seta-mame.ts';
import { cave68000Mame } from './cave-68000-mame.ts';
import { centipedeMame } from './centipede-mame.ts';
import { centipedeSoundMame } from './centipede-sound-mame.ts';
import { namco8bitMame } from './namco-8bit-mame.ts';
import { namcoSystem1Mame } from './namco-system1-mame.ts';
import { snkZ80Mame } from './snk-z80-mame.ts';
import { snk68Mame } from './snk68-mame.ts';
import { starfireMame } from './starfire-mame.ts';
import { vertigoMame } from './vertigo-mame.ts';
import { vertigoVectorsMame } from './vertigo-vectors-mame.ts';
import { victoryMame } from './victory-mame.ts';
import { tecmoBoardMame } from './tecmo-board-mame.ts';
import { tnzsMame } from './tnzs-mame.ts';
import { toaplan1Mame } from './toaplan1-mame.ts';
import { toaplan2Mame } from './toaplan2-mame.ts';
import { macMame } from './mac-mame.ts';
import { qlMame } from './ql-mame.ts';
import { x68000Mame } from './x68000-mame.ts';
import { pc98Egc } from './pc98-egc.ts';
import { pc98Mame } from './pc98-mame.ts';
import { ym2608Ymfm } from './ym2608-ymfm.ts';
import { i8237Mame } from './i8237-mame.ts';
import { mc146818Mame } from './mc146818-mame.ts';
import { dosPcRombiosPost, dosPcRombiosPost486, dosPcRombiosPostInstructions, i8042Rombios } from './dos-pc-rombios.ts';
import { dosPcFreedos, dosPcFreedos486, dosPcFreedosInstructions } from './dos-pc-freedos.ts';
import { dosPcLink } from './dos-pc-link.ts';
import { dosPcSetupMemory, dosPcSetupMemoryInstructions } from './dos-pc-setup.ts';
import { dosPcCwsdpmi, dosPcCwsdpmi486, dosPcCwsdpmiInstructions } from './dos-pc-cwsdpmi.ts';
import { dosPcDjgpp, dosPcDjgpp486, dosPcDjgppInstructions } from './dos-pc-djgpp.ts';
import { i486Host } from './i486-host.ts';
import { i486Link } from './i486-link.ts';
import { DOS_PROGRAM_CHECKS } from './dos-pc-programs.ts';
import { vbeCheck, vbeInstructions } from './dos-pc-vbe.ts';
import { amstradCpcChips } from './amstrad-cpc-chips.ts';
import { upd765Mame } from './upd765-mame.ts';
import { serialmouseMame } from './serialmouse-mame.ts';
import { ataMame } from './ata-mame.ts';
import { atapiMame } from './atapi-mame.ts';
import { tms9918Mame } from './tms9918-mame.ts';
import { v9938Mame } from './v9938-mame.ts';
import { k051649Mame } from './k051649-mame.ts';
import { saa5050Mame } from './saa5050-mame.ts';
import { i8271Disk } from './i8271-disk.ts';
import { bbcMicroTestCard } from './bbc-micro-test-card.ts';
import { bbcMicroWiring } from './bbc-micro-wiring.ts';
import { tapeDeckPulses } from './tape-deck-pulses.ts';
import { diskIiDisk } from './disk-ii-disk.ts';
import { apple2A2audit } from './apple2-a2audit.ts';
import { apple2Wiring } from './apple2-wiring.ts';
import { rp5c01Calendar } from './rp5c01-calendar.ts';
import { sega315_5124Mame } from './sega315-5124-mame.ts';
import { sega315_5313Mame } from './sega315-5313-mame.ts';
import { sega315_5313Mode4Mame } from './sega315-5313-mode4-mame.ts';
import { genesisWiring } from './genesis-wiring.ts';
import { genesisTestCard } from './genesis-test-card.ts';
import { genesisAres } from './genesis-ares.ts';
import { segaCdAres } from './sega-cd-ares.ts';
import { jaguarBoard } from './jaguar-board.ts';
import { jaguarRiscMame } from './jaguar-risc-mame.ts';
import { jaguarTomMame } from './jaguar-tom-mame.ts';
import { jaguarTestCard } from './jaguar-test-card.ts';
import { sega32xAres } from './sega-32x-ares.ts';
import { sega32xTestCard } from './sega-32x-test-card.ts';
import { sh2Ares } from './sh2-ares.ts';
import { sh4FpuMame } from './sh4-fpu-mame.ts';
import { sh4SingleStep } from './sh4-singlesteptests.ts';
import { aicaCaique } from './aica-caique.ts';
import { aicaConsole } from './aica-console.ts';
import { dreamcastFlycast } from './dreamcast-flycast.ts';
import { dreamcastTestCard } from './dreamcast-test-card.ts';
import { powervr2Refsw } from './powervr2-refsw.ts';
import { saturnProgramsYmir } from './saturn-programs-ymir.ts';
import { saturnScuYmir } from './saturn-scu-ymir.ts';
import { saturnTestCard } from './saturn-test-card.ts';
import { saturnVdp1Ymir } from './saturn-vdp1-ymir.ts';
import { saturnVdp2Ymir } from './saturn-vdp2-ymir.ts';
import { scspYmir } from './scsp-ymir.ts';
import { rdpAres } from './rdp-ares.ts';
import { n64Ares } from './n64-ares.ts';
import { n64PictureAres } from './n64-picture-ares.ts';
import { n64ProgramsAres, n64ProgramsVerdicts } from './n64-programs.ts';
import { n64TestCard } from './n64-test-card.ts';
import { ndsCleancart, ndsCleancartConsole } from './nds-cleancart.ts';
import { ndsInterp } from './nds-interp.ts';
import { rspAres } from './rsp-ares.ts';
import { vr4300Ares } from './vr4300-ares.ts';
import { genesisHomebrew } from './genesis-homebrew.ts';
import { anticAcid800, atari5200Acid5200, atari8bitAcid800, gtiaAcid800, mos6502Acid800, mos6520Acid800, pokeyAcid800 } from './atari8bit-acid800.ts';
import { atari8bitTestCard } from './atari8bit-test-card.ts';
import { c64TestCard } from './c64-test-card.ts';
import { maxMachineTestCard } from './max-machine-test-card.ts';
import { c64Lorenz, mos6510Lorenz, mos6526Lorenz } from './c64-lorenz.ts';
import { c1541Load } from './c1541-load.ts';
import { mos6522ViaSr } from './mos6522-via-sr.ts';
import { mos6522Viavarious } from './mos6522-viavarious.ts';
import { m6800Mame } from './m6800-mame.ts';
import { m6809Mame } from './m6809-mame.ts';
import { mariaMame } from './maria-mame.ts';
import { atari7800TestCardCheck } from './atari7800-test-card.ts';
import { vectrexTestCardCheck } from './vectrex-test-card.ts';
import { cga86box } from './cga-86box.ts';
import { ega86box } from './ega-86box.ts';
import { vga86box } from './vga-86box.ts';
import { vgaClGd5422 } from './vga-cl-gd5422.ts';
import { sb16GamePort, sb16Guide, sb16MpuRoland } from './sb16.ts';
import { agiDemos, agiScenes, agiScreens } from './agi-cycles.ts';
import { agiSierraKq1, agiSierraKq2, agiSierraKq3, agiSierraSq1, agiSierraSq2 } from './agi-sierra.ts';
import { astrocadeTestCard } from './astrocade-test-card.ts';
export const CHECKS: Check[] = [
  sn76489Mame,
  ay38910Mame,
  ay38914Mame,
  cp1610Mame,
  i8048Mame,
  i8051Mame,
  mb88xxMame,
  i8080SingleStep,
  i8244Mame,
  odyssey2TestCard,
  virtualBoyPicture,
  virtualBoySound,
  virtualBoyTestCard,
  v810Mame, v810Results,
  sticMame,
  creativisionTestCard,
  astrocadeTestCard,
  intellivisionTestCard,
  megaDuckTestCard,
  supervisionTestCard, vc4000TestCard, arcadia2001TestCard, segaPicoTestCard, lcdGamesCard, vfdGamesCard, studio2TestCard, adventureVisionTestCard, gamePocketTestCard, channelFTestCard, gameComTestCard, pocketstationTestCard, vmuTestCard, lc8670Mame, superVision8000TestCard, apfMp1000TestCard, gx4000TestCard, rx78TestCard, socratesTestCard, vsmileTestCard, videobrainTestCard, lightGamesCard, scvTestCard,
  pokemonMiniTestCard,
  myVisionTestCard,
  pv1000TestCard,
  ym2149Mame,
  i8237Mame,
  mc146818Mame,
  upd765Mame,
  amstradCpcChips,
  serialmouseMame,
  ataMame,
  atapiMame,
  tms9918Mame,
  v9938Mame,
  k051649Mame,
  saa5050Mame,
  i8271Disk,
  bbcMicroTestCard, bbcMicroWiring,
  tapeDeckPulses, diskIiDisk, apple2A2audit, apple2Wiring,
  rp5c01Calendar,
  sega315_5124Mame,
  sega315_5313Mame,
  sega315_5313Mode4Mame,
  genesisWiring,
  genesisTestCard,
  genesisAres, segaCdAres,
  jaguarRiscMame, jaguarTomMame, jaguarBoard, jaguarTestCard,
  sh2Ares, sega32xAres, sega32xTestCard,
  sh4SingleStep, sh4FpuMame, powervr2Refsw, aicaCaique, aicaConsole, dreamcastFlycast, dreamcastTestCard,
  saturnVdp1Ymir, saturnVdp2Ymir, saturnScuYmir, scspYmir, saturnProgramsYmir, saturnTestCard,
  vr4300Ares, rspAres, rdpAres, n64Ares, n64PictureAres, n64TestCard, n64ProgramsVerdicts, n64ProgramsAres,
  genesisHomebrew,
  mos6502Acid800, anticAcid800, gtiaAcid800, pokeyAcid800, mos6520Acid800, atari8bitAcid800, atari8bitTestCard, atari5200Acid5200,
  c64TestCard, maxMachineTestCard, c64Lorenz, mos6510Lorenz, mos6526Lorenz, c1541Load, mos6522Viavarious, mos6522ViaSr,
  cga86box,
  ega86box,
  vga86box,
  vgaClGd5422,
  sb16Guide,
  sb16GamePort,
  sb16MpuRoland,
  agiDemos, agiScenes, agiScreens,
  agiSierraKq1, agiSierraKq2, agiSierraKq3, agiSierraSq1, agiSierraSq2,
  mos6502SingleStep, mos6502IsaSingleStep, mos6502Link, nes6502SingleStep, mos6502Nestest,
  ndsInterp, ndsCleancart, ndsCleancartConsole,
  accuracyCoin, nesAres, mmc3Test, nesHomebrew, sharedComponentCheck('nes-mos6502-of-mos6502', 'nes', 'mos6502', 'mos6502'),
  z80SingleStep, z80Interrupts,
  sharedComponentCheck('z80-z80-of-zx48', 'z80', 'zx48', 'z80'),
  m68000SingleStep,
  arm7tdmiSingleStep, arm946esSkyemu, arm946esSingleStep,
  wdc65816SingleStep,
  spc700SingleStep,
  sm83SingleStep,
  sharedComponentCheck('sm83-sm83-of-dmg', 'sm83', 'dmg', 'sm83'),
  dmgMooneye, dmgAcid2, dmgBlargg, dmgAge, dmgMealybug, dmgSameSuite, dmgGbmicrotest, dmgHacktix, dmgRtc3test, dmgGambatte, dmgHomebrew,
  cgbMooneye, cgbAcid2, cgbAcidHell, cgbBlargg, cgbAge, cgbMealybug, cgbSameSuite, cgbHacktix, cgbRtc3test, cgbGambatte, cgbHomebrew,
  chip8Corax89, chip8Link, chip8Timendus,
  tabletennisDerivation, tabletennisLink, tabletennisMod,
  postbotDerivation, postbotLink, postbotMod,
  zmachineCzech3, zmachineCzech4, zmachineCzech5, zmachineCzech8, zmachinePraxix,
  ...zxFusetests, zx48Z80testFull, zx48Z80testCcf, zx48Z80testMemptr,
  masterSystemZexall, masterSystemWiring,
  msxWiring, msx2Wiring, msxCartridge, sharedComponentCheck('msx-z80-of-master-system', 'msx', 'master-system', 'z80'),
  sg1000Wiring, sharedComponentCheck('sg1000-z80-of-master-system', 'sg1000', 'master-system', 'z80'),
  cps1Mame,
  dkongMame,
  galagaMame,
  bosconianXeviousMame,
  galagaSoundMame,
  asteroidsMame,
  asteroidsSoundMame,
  dvgMame,
  dkongSoundMame,
  galaxianMame,
  galaxianSoundMame,
  taitoF2Mame,
  taitoXMame,
  outrunMame,
  system16Mame,
  hangOnMame,
  xBoardMame,
  yBoardMame,
  capcom1984Mame,
  capcom8bitMame,
  astrocadeArcadeMame,
  exidy1977Mame,
  exidy440Mame,
  exidy6502Mame,
  gridleeMame,
  ladyBugMame,
  mcr3Mame,
  midway8080Mame,
  midway8080SoundMame,
  mcrMame,
  iremM72Mame,
  konami052001Mame, konami053251Mame, konamiTmntMame,
  namcoMappyMame,
  nemesisMame,
  downtownMame,
  setaMame,
  cave68000Mame,
  centipedeMame,
  centipedeSoundMame,
  namco8bitMame,
  namcoSystem1Mame,
  snkZ80Mame,
  snk68Mame,
  starfireMame,
  vertigoMame,
  vertigoVectorsMame,
  victoryMame,
  tecmoBoardMame,
  tnzsMame,
  toaplan1Mame,
  toaplan2Mame,
  williamsMame,
  iremM52Mame,
  iremM62Mame,
  pacmanMame, sharedComponentCheck('pacman-board-z80-of-master-system', 'pacman-board', 'master-system', 'z80'),
  colecovisionWiring, sharedComponentCheck('colecovision-z80-of-master-system', 'colecovision', 'master-system', 'z80'),
  gameGearWiring, sharedComponentCheck('game-gear-z80-of-master-system', 'game-gear', 'master-system', 'z80'),
  uxnOpctest, uxnSystemTest, uxnConsoleTest, uxnFileTest,
  flashRuffle, flashRuffle3, flashShumway, flashAdobeEcma3, flashAdobeAs3, flashAdobeOther, scratchRecorded, windowsRecorded, windowsOpengl, windowsDirect3d, javaPrograms, javaPhonePictures, androidRecorded, javascriptTest262, webPageCanvas, webPageWebassembly, webPageDatabases, webPageWebgl, pythonLanguageTests, pythonTypeTests, pythonModuleTests, pyxelPictures, pyxelSounds, luaCompiler, luaPrograms, luaTestsuite, luaLuajit, glslFunctions, loveAnswers, loveScenes, loveGames, truetypeLetters, luaPico8, luaPico8Angles, tic80Core,
  pico8Recordings, pico8Zepto8, pico8Fake08, webassemblyTestsuite, wasm4Runtime, wasm4Sound,
  v20SingleStep, v20SingleStepClocks, i8088SingleStep, sharedComponentCheck('x86-x86-of-i8088', 'x86', 'i8088', 'x86'),
  i386SingleStep,
  i386SingleStepBus,
  i386SingleStepClocks,
  i386SingleStepCycleClocks,
  i386Test386,
  x87Host,
  x87Trans,
  ym3812YmfmWasm, adlibYmfm, soundBlasterYmfm,
  ym2151YmfmWasm,
  ym2612YmfmWasm,
  lspc2Mame,
  atariStBusErrors, atariStHatari, atariStHatariTests, atariSteBusErrors, atariSteHatari, atariSteHatariTests,
  msm6258Mame, x68000Mame, macMame, qlMame,
  pc98Mame, pc98Egc,
  neoGeoAres, neoGeoKrom, neoGeoStartRomCalls, neoGeoTestCardCheck, neoGeoCdMame, neoGeoCdStartRomCalls,
  ym2203Ymfm, sharedComponentCheck('ym2203-ay38910-of-ym2149', 'ym2203', 'ym2149', 'ay38910'),
  ym2608Ymfm, sharedComponentCheck('ym2608-ay38910-of-ym2149', 'ym2608', 'ym2149', 'ay38910'),
  y8950Ymfm, ymf262Ymfm, soundBankFluidsynth, ym2610Ymfm, sharedComponentCheck('ym2610-ay38910-of-ym2149', 'ym2610', 'ym2149', 'ay38910'),
  sdspSnesSpcWasm,
  snesSoundSnesSpcWasm,
  snesAresWasm,
  huc6280SingleStep,
  huc6280PsgMame,
  pcEngineAres, pcEngineCdAres, supergrafxAres,
  v30mzAres, wonderswanAres, wonderswanTimingTest, wonderswanCpuTest, wonderswanHwTest, tlcs900hAres, s1c88Manual, s2650Manual, cdp1802Manual, cop410DataSheet, cop400Mame, pic1650Mame, pps41Mame, unspVeesem, spg200Veesem, ucom87DataSheet, f8Guide, sm8500Mame, tms1000Mame, sm510Mame, hmcs40Mame, ucom4Mame, b6000Mame, microvisionCard, epochTv1, neoGeoPocketAres,
  wdc65c02SingleStep,
  suzyHandy,
  mikeyHandy,
  lynxHandy,
  m6800Mame, m6809Mame, k052001Mame, vectrexTestCardCheck,
  mariaMame, atari7800TestCardCheck,
  gbaAresWasm, gbaHomebrew,
  gbaJsmolka,
  r3000SingleStep,
  psxSpuAresWasm,
  playstationPs1Tests, playstationDriveAres, playstationSocketsAres,
  amiga500VAmiga, amiga500VAmigaDiffers,
  m68020Puae, amiga1200Puae, amiga1200PuaeDiffers,
  i8253Arduino,
  vic20Wiring, vic6560Chips, cocoWiring, mc6847Chips, zx81Wiring, electronWiring, tapeDeckUef,
  ibmpcGlabiosPost,
  dosPcRombiosPost,
  dosPcFreedos,
  dosPcCwsdpmi,
  dosPcDjgpp,
  dosPcRombiosPost486,
  dosPcFreedos486,
  dosPcCwsdpmi486,
  dosPcDjgpp486,
  dosPcRombiosPostInstructions,
  dosPcFreedosInstructions,
  dosPcCwsdpmiInstructions,
  dosPcDjgppInstructions,
  dosPcSetupMemory,
  dosPcSetupMemoryInstructions,
  dosPcLink,
  i486Host,
  i486Link,
  ...DOS_PROGRAM_CHECKS,
  vbeCheck,
  vbeInstructions,
  i8042Rombios,
  ns16450Uart16750,
  i8255Htl8255,
  i8259Htl8259,
  tiaSim2600, sharedComponentCheck('atari2600-mos6502-of-mos6502', 'atari2600', 'mos6502', 'mos6502'), atari2600Sim2600, atari2600Sim2600Reads, vcsCartridgeMame, dpcMame, mos6532Mame,
  ...MACHINE_TIERS,
];
