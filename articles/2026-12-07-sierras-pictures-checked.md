# Sierra's Pictures, Checked by Sierra's Own Interpreter

UGM's description of AGI, the engine of Sierra's early adventures, now has its first claims. Each one compares every picture of a game with the picture that Sierra's own interpreter draws while it runs on UGM's IBM PC XT. In the same five days, most of the PC's chips, a set of sound chips and the Atari 2600 got their first claims, and the repository got stricter rules about the files it may hold. This article reports each result exactly as its claim states it, including the results that are partial.

## AGI, against Sierra's interpreter

The previous article on the PC ended with the AGI level as unfinished work. AGI had no claims. README rule 3 allows an engine to be described as a level of its own, but only as a level that is checked against the level beneath it, never as a level that replaces it.

[`checks/agi-sierra.ts`](https://github.com/rdhelms/ugm/blob/main/checks/agi-sierra.ts) makes that comparison for pictures. It runs two machines on the same game files:

- the IBM PC XT with an EGA, started from FreeDOS as the setup "A DOS game in 16 colours" starts a game, running Sierra's interpreter;
- [`machines/agi`](https://github.com/rdhelms/ugm/blob/main/machines/agi/agi.ugm), UGM's description of the engine.

Both machines get the game's files with one change, made in memory: the game's first logic script, logic 0, is replaced by the check's own. On the PC, that script draws and shows the next of the game's pictures each time the check presses F1, so nothing else of the game runs. The check then compares each picture of 160 × 168 pixels, pixel by pixel. The claims state these results:

- King's Quest I: all 82 pictures are equal.
- King's Quest II: all 108 pictures are equal.
- King's Quest III: all 97 pictures are equal.
- Space Quest I: all 73 pictures are equal.
- Space Quest II: 64 of the 74 pictures are equal. The 10 pictures that differ differ in few pixels. They use the pen's brushes and splatter patterns, which the description does not describe yet.

These claims rest on evidence of the kind that README rule 2 calls a derivation from the original's own code: the expected picture comes from Sierra's interpreter itself. That interpreter runs on UGM's PC, so each AGI claim is only as good as the PC beneath it. The claims say so: the PC's description runs Sierra's interpreter, and the PC's own claims rest on their own evidence.

The games are never in the repository. The check names each file of each game by its SHA-256 hash, and reads the files from a person's own copy, in place. The runs were made on a host that holds copies of the five games. [`machines/agi/runs.json`](https://github.com/rdhelms/ugm/blob/main/machines/agi/runs.json) keeps those runs: the hashes of the files, the SHA-256 of each picture that Sierra's interpreter drew, and the counts. Nothing of the games themselves is kept. A host without the copies judges the claims by those recorded runs. A host with the same files reruns them.

## The PC's chips, against other implementations

The previous article said that everything in the PC except the 8088 was checked only against its documentation, and that a reading of a document is not evidence. Since then, most of the PC's parts have gained a claim against a source that people outside the project wrote:

- **The 8253 timer**: all 8 test functions of Arduino8253's tests that state values for a counter or an output give every stated value.
- **The 8255 peripheral interface**: 24 of the 25 sections of the testbench of HTL8255, a VHDL core, pass. In the one that fails, the testbench expects the interrupt output INTRA low in mode 2. The description sets it, as the data sheet's condition for that output reads.
- **The 8259A interrupt controller**: 19 of the 20 sections of HTL8259's testbench that check an acknowledge pass. In the section that fails, "Test Priority Interrupt", the testbench expects IRQ4 and then IRQ5 while IRQ3 is in service with no end of interrupt. The description, finding no request of higher priority than the one in service, answers for line 7.
- **The 8237A DMA controller**: all 17 runs give the same register reads and the same transfers, in the same order, as MAME's 8237A. The transfers' clocks are not compared.
- **The NS16450 serial port**: 261 of 262 sections of the stimulus file of UART16750, another core, pass. The one that fails is the registers after a reset: the file expects the modem status register to read 0Fh, and the description resets it to 0, as National's data sheet gives it.
- **The ATA hard disk**: all 13 runs give the same value for every register read as MAME's ATA hard disk. Sectors that are not on the disk, and a second device, are left out of the runs, because the ATA-2 standard and MAME's drive disagree about them.
- **The Microsoft serial mouse**: in all 9 runs, the mouse sends the same characters in the same order as MAME's. Their timing is not compared.
- **The system board**: GLaBIOS's power-on self-test runs to its end and loads the boot sector. GLaBIOS does that only when none of the tests it enables for the XT has failed. Those tests judge only what GLaBIOS's code requires of each chip.

The serial mouse is new hardware too. The PC now has a serial port and a Microsoft serial mouse on it, and UGM serves CuteMouse 1.9, a free mouse driver for DOS, fetched from the FreeDOS archive and pinned by SHA-256.

### The CGA, frame by frame

[`checks/cga-86box.ts`](https://github.com/rdhelms/ugm/blob/main/checks/cga-86box.ts) runs 17 runs of UGM's own. Each run sets the card's registers for a mode as IBM's BIOS sets them, fills the video memory with generated bytes, and draws one frame. The check compares each frame, dot by dot in RGBI colours, with the frame that 86Box's CGA draws for the same run. 86Box's source is fetched at test time, pinned by SHA-256, and never stored in the repository.

16 of the 17 runs match. The comparison found a real error first: the description wrapped graphics addresses over 16 KiB. As IBM's Technical Reference wires the CRT controller, the addresses wrap within each 8 KiB half, and the description now does that. The run that still differs is 320 × 200 with the video off. There, 86Box draws the background colour and the description draws black, and no document at hand settles which one the card does.

The EGA, the VGA and the floppy disk controller still have no claims.

## Sound chips

Five sound chips got their first claims, each against a published implementation:

- **The AY-3-8910**: all 14 runs give, after every step, exactly the volume of each of the three outputs that MAME's AY-3-8910 gives, and every byte read as MAME's gives it.
- **The YM2149**: Yamaha's version of the AY-3-8910 is not a description of its own. It is the AY-3-8910's description with a parameter, YM, set to 1, which gives the YM2149's 32-step envelope, its whole-register reads and its volumes. All 14 runs match MAME's YM2149 step by step.
- **The SN76489**: all 24 runs, 12 for the SN76489A and 12 for Sega's version of it, give exactly the output of MAME's.
- **The YM3812, YM2151 and YM2612**: Yamaha's FM chips are compared with ymfm, sample by sample and status byte by status byte, in 16, 16 and 18 runs. All runs match. The three chips share one description of Yamaha's FM operators: one set of tables and envelope steps.

The previous article said that agreement with ymfm is agreement with an implementation that may be wrong in the same places. That remains true of every claim in this section and the last: MAME, 86Box and ymfm are implementations, not the original chips. Each claim names its source, so a reader can judge it.

## The Atari 2600, against a simulation of its transistors

The Atari 2600 joined UGM in this stretch as three described chips on one board: the 6507 processor, the TIA, which draws the picture and makes the sound, and the 6532 RIOT, which holds the memory, the timer and the ports. Its cartridges' bank-switching schemes are one general mechanism, chosen by parameters. All 14 runs of a check against MAME's cartridges give the same bytes at every read, for each of the schemes that the check names, from 2 KiB cartridges to the DPC.

The evidence for the TIA is unusual. Sim2600 simulates the TIA and the 6507 transistor by transistor, from netlists that the Visual 6502 project extracted from photographs of the chips' dies. The tia-fpga project ran its own eleven test cartridges in Sim2600 and recorded nine pins of the TIA at every half colour clock: Φ0, RDY, SYNC, luminance, hue, BLK, the two sound pads, and the data bus drive.

There are two claims, and they say different things:

- **The TIA alone** is given, at every half clock, the inputs that each record of the trace gives the die. It then drives the same value as Sim2600's die on all 99 of the 99 pins, in all eleven traces. That claim started at 88 of the 99 and rose as the description of the TIA's timing improved.
- **The whole console** runs each cartridge from power-on on its own: its 6507, TIA, RIOT and cartridge, with nothing taken from the trace. It drives the same value as Sim2600's console on 29 of the 99 pins. Those are the two sound pads in nine traces and one sound pad in another, and luminance and hue in five traces: players, ball, vdel, audio and audio_modes. Φ0, RDY, SYNC, BLK and the data bus drive differ in every trace, as do luminance and hue in the other six traces. The claim gives the reason: the console's Φ0 does not keep the phase to the TIA's horizontal counter that Sim2600's does from its power-on state.

The cartridges are built at test time by tia-fpga's own build script, at a pinned commit, and they are never committed. [`machines/atari2600/runs.json`](https://github.com/rdhelms/ugm/blob/main/machines/atari2600/runs.json) keeps the run for hosts that do not build them.

## What the repository may hold

[`test/provenance.test.ts`](https://github.com/rdhelms/ugm/blob/main/test/provenance.test.ts) checks every file that the repository tracks. It gained three general rules:

1. No tracked file outside `licences/` has content whose SHA-256 a tracked file names. A file is named by its hash precisely because the repository never holds it: a game, a firmware, a cartridge built at test time, or an archive of an outside source.
2. No tracked file outside `licences/` carries a third-party source file's licence notice, such as an SPDX identifier or the GNU licences' notice. UGM's own files state their licence once, in its two licence files.
3. Where a host holds a person's own copies of games, no tracked file has the content of any of those files.

These rules turn README rule 5, "Legal by construction", into a check that fails a commit, instead of a policy that a reviewer has to remember. The same aim shaped a change to the Game Boy: its power-on video memory now holds only what comes from the cartridge's header. The boot program's own ® tile, whose bytes are Nintendo's, is no longer placed there, and every Game Boy claim now states that its start has no ® tile.

## Recordings of inputs that name their description

The play page can now save its inputs. "Save the inputs", in the State panel, writes a recording of inputs: every file loaded, by its SHA-256, and every input, each at the tick at which it took effect, from the state the run started in. "Replay inputs…" starts the run again from that state, makes each input at its tick, and says whether the machine reaches the state that the recording ended in.

A recording of inputs names its description: the root and the SHA-256 of the description's sources. The page refuses a recording made on another description. [`web/replay.ts`](https://github.com/rdhelms/ugm/blob/main/web/replay.ts) replays a recording from the command line, on any tier, and exits with 0 when the replay ends in the recorded state. It also replays a recording made on an edited description, given as the page exports a work or as `.ugm` files. A recording of inputs is evidence that anyone with the same files can rerun, on any computer.

## The site, simpler

Play had a switch labelled "Technical details" that hid much of the page. The switch is gone, and each piece it hid is now where it is used:

- the speed, with the run controls;
- the tier, the root, Step and the tick status, in the State panel, which opens by itself for a description that has no video output;
- what a description's claims show, with a link to their results, under the description's name;
- the choice of root, whenever there is one.

The contribute page had a form for people who own an original machine, which opened an issue describing the machine. It is gone, with its issue form and its script, because prose about a board is not evidence. The page now tells an owner what is: run a published test program on the original machine, record what it shows, and write a claim whose expected results are that recording. A check then reruns the claim on every change. A machine whose claims pass in full on results recorded from the original is verified.

## One tier for each claim

Two changes to the runtime sit under every claim above. A fourth way to run a description arrived: the WebAssembly tier, which translates a description into a WebAssembly module in the page, and which the page now runs when it can. And each claim now runs on one tier, the one measured fastest for it, and its statement names that tier. Whether the other tiers give the same results is a claim of its own, `fast-tiers-agree`, in each machine whose claims run on a fast tier. It is shown by running generated descriptions on each fast tier in lockstep with the reference interpreter, and by requiring every construct a machine uses to be one that those generated descriptions use.

## Elsewhere in UGM

- **Sega's and Coleco's consoles.** The Master System, the Game Gear and the SG-1000 joined, with the ColecoVision and an MSX computer. They share one description of the TMS9918 family of video chips, whose claim against MAME's passes in all 12 runs. ZEXALL-SMS, a test program for the Z80, passes all 79 of its tests on the Master System, the Game Gear and the SG-1000, and ZEXALL passes all 67 on the MSX. The ColecoVision has no claims yet.
- **The Game Boy** gained claims from eight more test suites across its two models. Some pass in full, such as Blargg's tests, 7 of 7 on each model. Others do not yet: GBMicrotest passes 477 of its 513 tests, and the Mealybug Tearoom tests pass 14 of 24 on the original Game Boy and 15 of 27 on the Game Boy Color.

## What the evidence does not show

Every new claim for AGI, the PC, the sound chips and the Atari 2600 compares UGM with other software: MAME, 86Box, ymfm, VHDL testbenches, GLaBIOS, Sim2600, or Sierra's interpreter running on UGM's own PC. None of them compares UGM with recordings from an original machine. Sim2600 comes closest, because it simulates the chips' own transistors, and the whole console still matches it on 29 of 99 pins. Each claim states what was compared and what was left out, such as the timing of the mouse's characters or of the DMA controller's transfers.

That is why the contribute page now asks owners for recordings and not descriptions. A recording of what an original machine shows when it runs a published test program is evidence of the strongest kind that README rule 2 names, and the project can rerun it on every change.
