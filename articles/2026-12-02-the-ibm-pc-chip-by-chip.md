# The IBM PC, Described Chip by Chip

UGM now describes an IBM PC XT chip by chip, and DOS games run on it on their own code. King's Quest I runs on Sierra's AGI interpreter in the CGA's and the EGA's colours, and King's Quest III runs from a hard disk. King's Quest IV and Space Quest III run on Sierra's SCI interpreter in the VGA's 256 colours, with music through an AdLib card or a Sound Blaster. Every game file comes from the person's own copy. Most of the PC is still checked only against its documentation, so most of it has no claims yet, and this article says which parts.

## The hardware first

The goal of [issue #21](https://github.com/rdhelms/ugm/issues/21) is that every DOS game runs on UGM from the files a person supplies, on the game's own code, with no work for any one game or engine. Sierra's early games all run on one interpreter, AGI, and the first slice of a description of AGI exists in [`machines/agi`](https://github.com/rdhelms/ugm/blob/main/machines/agi/agi.ugm). On 2026-11-30, the owner decided that the PC comes first, not work on one engine after another.

A description of the PC runs any DOS program, Sierra's interpreters included. When King's Quest I first reached its first room on the described PC, no part of `machines/agi` was used: the game ran on Sierra's interpreter, and the interpreter ran on the described 8088. README rule 3 keeps AGI as an optional level above the PC, linked to the PC and checked against it, never a substitute for it.

## The processor, clock by clock

[`machines/i8088/i8088.ugm`](https://github.com/rdhelms/ugm/blob/main/machines/i8088/i8088.ugm) describes the 8088 at the level of its clock. A bus interface unit runs four-clock bus cycles and fills a four-byte instruction queue, and an execution unit takes each instruction from the queue and runs it. The evidence is the SingleStepTests 8088 corpus (MIT), which its publisher recorded from an AMD D8088. The [claims](https://github.com/rdhelms/ugm/blob/main/machines/i8088/claims.json) state that all 315 of its operations match, with every register and every memory byte compared after each of 2,927,000 cases. The claims hold on each of the three ways that UGM runs a description: the reference interpreter, compiled code, and prebuilt closures.

Where Intel's manual leaves a detail open, such as the order of an interrupt's memory accesses, the description does what the corpus recorded from the chip. Interrupts came next: INTR with its two acknowledge cycles, NMI, HLT, and the trap flag.

## The board, as IBM wired it

[`machines/ibmpc/ibmpc.ugm`](https://github.com/rdhelms/ugm/blob/main/machines/ibmpc/ibmpc.ugm) describes the XT system board. Each of its chips has its own description: the 8259A interrupt controller, the 8253 timer, the 8255 peripheral interface, the 8237A DMA controller, and the µPD765 floppy disk controller with two 720 KB drives. The board wires them as IBM wired them, and each card goes in an expansion slot.

The open-source GLaBIOS ran its power-on self-test on this board to the end and reported no error. FreeDOS then started, but its programs did not load whole. The cause was the board's structure. The DMA controller's terminal-count line, which signals the end of a transfer, is shared by all four of its channels, and the floppy controller had taken every terminal count as the end of its own transfer. So the memory-refresh channel's terminal counts ended floppy reads early. On the hardware, a terminal count ends a floppy transfer only while the DMA controller is serving the floppy's channel. Once the description did the same, FreeDOS loaded programs whole, and King's Quest I ran to its first room. The [previous articles](https://github.com/rdhelms/ugm/blob/main/articles/2026-11-29-as-it-is-built.md) found the same thing: the fix was to describe the wire as it is built, not to add a special case.

## Cards in the slot

The cards came one at a time, each as its own description:

- **The EGA** ([`machines/ega`](https://github.com/rdhelms/ugm/blob/main/machines/ega/ega.ugm)), with 16 colours. No freely licensed EGA BIOS runs on an 8088, so UGM has its own, assembled by [`checks/egabios.ts`](https://github.com/rdhelms/ugm/blob/main/checks/egabios.ts). A person may replace it with IBM's.
- **The VGA, on an 8-bit card** ([`machines/vga`](https://github.com/rdhelms/ugm/blob/main/machines/vga/vga.ugm)), with 256 colours. Its BIOS is UGM's EGA BIOS, extended.
- **A hard disk** ([`machines/ata`](https://github.com/rdhelms/ugm/blob/main/machines/ata/ata.ugm)): an ATA disk on an 8-bit card, driven by the XTIDE Universal BIOS. ATA is the interface of every later PC disk. XTIDE was written against real drives by people outside the project, so the description must meet expectations that UGM did not write. King's Quest III is too large for a 720 KB disk, so it runs from drive C.
- **Sound cards**: an AdLib card and a Sound Blaster 2.0, both built around one description of the Yamaha YM3812 synthesizer chip ([`machines/ym3812`](https://github.com/rdhelms/ugm/blob/main/machines/ym3812/ym3812.ugm)). The check compares the description with ymfm, a BSD-licensed implementation of the same chip. In 8 scenarios and 8 runs of random writes to every register, every sample of sound and every status byte are equal.

## The games, on their own code

These checks need a copy of each game, and they run only where a copy is held:

- King's Quest I runs to its first room in the CGA's colours and in the EGA's 16 colours. On the EGA, that room differs from a capture of the original game running in DOSBox in 344 of its 64,000 pixels, all of them in animated objects.
- King's Quest I saves through its own dialog. The page is reloaded, the game restores, and Graham stands where he stood when the game was saved.
- King's Quest III runs from drive C to its first room.
- Space Quest III runs to its first room, the garbage freighter, and plays its music through the Sound Blaster.
- King's Quest IV reaches its copy-protection question, which the check answers from the person's own reference card, as a player does. The game goes on to Sierra's logo and plays its music through the AdLib card.

README rule 2 says that evidence which needs a game names each file by the SHA-256 hash of its content, so that anyone with a copy can rerun it. That mechanism now exists ([`src/evidence.ts`](https://github.com/rdhelms/ugm/blob/main/src/evidence.ts)). A host that holds every file that a check names reruns the check. Every other host judges the check by its recorded run, which keeps hashes and counts and nothing of the copy. No claim rests on a recorded run yet: the game runs above are tests, not claims.

## What UGM serves, and under which licences

A PC needs a BIOS and a DOS before it runs a game. On 2026-12-01, the owner decided that UGM serves them, as their licences allow and under their conditions. UGM now serves GLaBIOS 0.4.2 (GPL-3.0-or-later), FreeDOS 1.4's 720 KB boot disk, and the XTIDE Universal BIOS for the XT (GPL-2.0-or-later), each with its source. None of these files is committed. The build fetches each from its publisher, checks its SHA-256, and checks each licence's conditions, such as whether the source is present where the licence asks for it. The page lists each part's licence, source and notice.

So a person supplies only their game. To try it, open [Play](https://ugm.daventry.io/play/) and choose the IBM PC XT. Under "Set up to play", choose a setup such as "A DOS game in 256 colours", open your game's folder, type the command that starts the game, and press Start.

## What the PC added to the core

The PC needed a few additions outside its own description. Each is general, and none of them names the PC:

- **Keys by their place.** Each key of a described keyboard is named by its place, so typing on a German or a French layout gives the PC the right keys.
- **The shape of a pixel.** A video says how the original display showed each pixel, so the PC's 640 × 200 fills a 4:3 picture, and the NES's pixels are 8:7. The VGA changes the shape with each video mode.
- **Disks that the machine writes.** The page keeps what a machine writes to its disks, as it keeps a console's save memory, so a saved game survives a reload.
- **One output per sound.** The speaker and each sound card are separate outputs, as they are in the original.

## Elsewhere in UGM

Three other efforts finished in the same stretch. PostBot, an MIT-licensed Game Boy game, is now [linked from the Game Boy to its game logic](https://github.com/rdhelms/ugm/issues/18), as 8-Bit Table Tennis is on the NES, with a mod checked on the hardware. That shows the approach was not a special case for one game. [Uxn and Varvara](https://github.com/rdhelms/ugm/issues/19), Hundred Rabbits' small computer, joined the machines, and its claims state that its processor and its system, console and file devices pass their published test programs. And Play can now [start a new game](https://github.com/rdhelms/ugm/issues/20) from one of two templates, Hop or Vault, and export it as one file.

## What the evidence does not show

The 8088's claims rest on a corpus recorded from the chip. Everything else in the PC is checked only against its documentation: the board and its chips, the CGA, the EGA, the VGA, the ATA disk and both sound cards. Those tests show that each description agrees with the project's reading of a data sheet or guide. A reading of a document is none of the kinds of evidence that README rule 2 names, so no claim rests on those tests. AGI has no claims either.

The other checks have limits too:

- **The game runs** compare each game with what was recorded when the check was written. They catch a change, and they do not show that the PC behaves as the original does.
- **ymfm** is another implementation of the YM3812. Agreement with it is agreement with an implementation that may be wrong in the same places, so the YM3812 has no claim yet.
- **The 8088's timing**, bus cycle by bus cycle, is not compared with the corpus. So no check backs how fast the described PC runs a game compared with a real 4.77 MHz PC.

Speed is mostly enough. The PC was measured in the browser on CI's machines with a program that keeps the processor busy and the card drawing. It ran at 225% of real time with the CGA and 183% with the EGA. Sound costs more. Outside the browser, with a DOS program idling, the PC with a VGA runs at 102% of real time, with an AdLib card at 85%, and with a Sound Blaster at 74%. The YM3812's work for each sample is the cost.

The issue names the next work: a mouse, the EGA's 350-line modes, the 8088's bus timing, and the AGI level linked to the PC that runs Sierra's interpreter. The pattern holds from the consoles to the PC: describe each chip as it is built and wired, add to the core only what every machine can use, and let each claim state exactly what its evidence shows.
