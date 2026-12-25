# One Z80 in Twenty-Five Machines

On 14 December 2026, UGM described eleven consoles, computers and handhelds. On 25 December it describes seventy-seven, counting five families of arcade boards. The growth came from writing descriptions in one language, in which a chip that is described once can be used in every machine that has it. This article shows how that worked, what the evidence for the new machines is, and what nobody has tried yet.

## The same chip, once

The Zilog Z80 is a processor of 1976, and it turns up in machines of every kind. In UGM it is one description, [`machines/z80`](https://github.com/rdhelms/ugm/tree/main/machines/z80), and twenty-five entries in the [progress grid](/progress/) use it:

- **consoles:** the ColecoVision, the SG-1000, the Bally Astrocade, My Vision, the Casio PV-1000, the Bandai Super Vision 8000, the VTech Socrates, the Amstrad GX4000 and the Master System, and, mainly for sound, the Genesis and the Neo Geo;
- **handhelds:** the Game Gear, and the Neo Geo Pocket for its sound;
- **computers:** the ZX81, the ZX Spectrum 48K and 128, the MSX and MSX2, the Bandai RX-78, and the Amstrad CPC;
- **arcade boards:** Namco's Pac-Man board and the Galaxian boards, and, as the second processor, Capcom's CP System, Toaplan's boards of 1988 to 1990 and Taito's F2 System.

The Motorola 68000 is in eleven of the seventy-seven: the Genesis, the Neo Geo, the Jaguar, the Amiga 500, the Atari ST, the Macintosh, the Sinclair QL, the X68000, and three of those arcade boards.

The benefit is not only that less has to be written. All 1,604 opcodes of a published Z80 test corpus match the description, and that result holds for the processor inside all twenty-five. What is left to check in each machine is the rest of it: its picture, its sound, and how the parts are wired.

A mistake that is corrected is corrected everywhere, too. In December we wrote a faster description of a DOS PC, which runs one whole instruction in each step, and compared it with the detailed one, which runs clock by clock. The comparison showed a mistake in the detailed processor: it took the interrupt that ends a halt one instruction too late. UGM's 8088, 80386 and 80486 are one description with different settings, so one correction served all three. [`test/x86-halt.test.ts`](https://github.com/rdhelms/ugm/blob/main/test/x86-halt.test.ts) now holds all of them to Intel's rule.

## What was added

On 14 December the list was short: the Atari 2600, the ColecoVision, the SG-1000, the Master System, the NES, the Game Boy, the Game Boy Color, the Game Gear, the IBM PC XT, the MSX and the ZX Spectrum 48K. These are the counts on both days. Every count for 25 December in this article was made at [commit 51d1f72](https://github.com/rdhelms/ugm/tree/51d1f72). Machines are still being added (the Amiga 1200 followed later that day), and the [progress page](/progress/) has the current counts.

- **Consoles: 5 then, 34 now.** The additions include the Super Nintendo, the Genesis, the PC Engine, the Neo Geo, the PlayStation, the Nintendo 64 and the Atari Jaguar, and rarer ones such as the Vectrex, the Fairchild Channel F and the RCA Studio II.
- **Computers: 3 then, 22 now.** Among them are the Commodore 64, the Amiga 500, the Atari ST, the Apple II, the BBC Micro, the early Macintosh, the Sharp X68000, and DOS PCs with a 386 or 486.
- **Handhelds: 3 then, 16 now.** New are, among others, the Game Boy Advance, the Atari Lynx, the WonderSwan, the Neo Geo Pocket and the Microvision of 1979. One of the sixteen entries stands for 55 electronic games that share a chip, Simon and Merlin among them.
- **Arcade boards: none then, five families now.**
- **Engines: 4 then, 8 now.** An engine is a virtual machine that games are written for. WebAssembly, WASM-4, Lua 5.3 and TIC-80 joined CHIP-8, the Z-machine, AGI and Uxn. They are described in the same language as the hardware.

The Sega CD and the Sega 32X are add-ons in the original, and they are add-ons in UGM: each is a description of the unit, joined to the Genesis's own board. One description of how a compact disc is read serves the PC Engine, the Sega CD and the Neo Geo CD.

## Arcade games as data

An arcade board often ran dozens of games that differ in which chips hold what and in how the controls are wired. UGM describes the board once and keeps those differences as data. The data comes from the drivers of MAME, the arcade emulator, that are published under the BSD 3-Clause licence. It lists 218 sets of ROMs for the five families. The list says how to recognise a set and where each of its files goes. It holds no part of a game.

## Start-up programs

Many machines run a program of their maker's before they run a game, and that program is usually not ours to give. UGM deals with it in three ways:

- Where someone has published a replacement under a licence that lets us pass it on, the site serves that. The Atari ST starts EmuTOS, and the DOS PCs start FreeDOS. The site also serves two makers' own programs, on the terms that the makers set: the ZX Spectrum's ROMs and the X68000's.
- Where we could write one from published documents, we did, as for the Neo Geo, the Amiga 500, the WonderSwan and the Nintendo 64. These replacements do less than the originals, and some games will need more.
- Otherwise you supply the file from your own machine, once. The Intellivision, the Vectrex, the Macintosh and the Amstrad CPC are examples.

## What the evidence is

UGM's rule is that a claim of accuracy counts only if code can check it again. There were 134 such claims on 14 December and there are 565 today. Three things should be said about that number.

First, 215 of the claims are about UGM alone: they say that its fast ways of running a description agree with its slow reference interpreter. That matters, but it says nothing about the original machine.

Second, most of the other 350 do not come from an original machine. In 59 of them, the expected results were recorded from an original, or the publisher of the tests says that they were checked on one. In 110, they come from another program that models the machine, usually an emulator: mostly ares and MAME, and for the Amiga, vAmiga. In 82, we wrote them from a specification. For 78, the publisher of the tests does not say. The remaining 21 are of rarer kinds. When UGM agrees with an emulator, both can be wrong in the same way.

Third, 25 claims do not reach their full total, and we keep them in view. One of them records only failures: 124 test programs for the Amiga 500 on which UGM's picture differs from vAmiga's, beside 1,554 on which the two agree.

The page of each machine in the [progress grid](/progress/) shows its claims, each with its result and its source.

## What nobody has tried yet

A machine that passes its tests can still fail on a game. Here is how far games have been tried:

- **By a check that runs again and again.** 74 freely licensed games for the Game Boy, the Game Boy Color, the Game Boy Advance and the NES run for ten seconds each, with buttons pressed, and every picture is compared with another emulator's. 66 of them match in every picture.
- **By hand.** We have played free games on the Amiga 500, the Atari ST, the Atari 7800, the Neo Geo Pocket, the Pokémon mini, the GX4000 and the X68000, and shareware and demos on the DOS PC.
- **Not at all.** We have not yet run a published game on the PlayStation, the Nintendo 64, the Neo Geo, the Jaguar, the 32X, the Sega CD or any of the arcade boards. They run test programs and test cards. On the early Macintosh, no Macintosh program has been started, because we do not have Apple's ROM.

Speed is the other limit. On 25 December, the Play page learned to watch how a slow machine runs and to make that machine's code again to fit it. On the cloud server with four cores where we measure, that took the Super Nintendo and the PlayStation from about 80% of full speed in Chromium to more than 100%. The Jaguar reached 79%, the Sega CD 59% and the 32X 47%. The Nintendo 64 and the X68000 ran at about half speed before that change, and we have not measured them since. Your own computer may do better or worse. The page tells you when it cannot keep up.

If you own one of these machines, or a game for one, a report of how it runs is worth more to us now than another description. **Report how it ran**, on the Play page, prepares one, and the [contribute page](/contribute/) says what else helps.
