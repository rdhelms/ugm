# The IBM PC, Described Chip by Chip

UGM now describes an IBM PC XT chip by chip, and DOS games run on it on their own code. King's Quest I runs on Sierra's AGI interpreter in the CGA's and the EGA's colours, and King's Quest III runs from a hard disk. King's Quest IV and Space Quest III run on Sierra's SCI interpreter in the VGA's 256 colours, with music through an AdLib card or a Sound Blaster. Every game file comes from the person's own copy. Most of the PC is still checked only against its documentation, so most of it has no claims yet, and this article says which parts.

## Why the PC, and why from the hardware

The goal of [issue #21](https://github.com/rdhelms/ugm/issues/21) is that every DOS game runs on UGM from the files a person supplies, on the game's own code, with no work for any one game or engine. A shorter path existed. Sierra's early games run on one interpreter, AGI, and describing AGI would have run those games sooner. The first slice of that description exists, [`machines/agi`](https://github.com/rdhelms/ugm/blob/main/machines/agi/agi.ugm), which reads a game's resources, draws its pictures and runs the core of its logics.

On 2026-11-30, the owner chose the hardware first. AGI runs only the games that were made for AGI. A description of the PC runs Sierra's AGI interpreter, Sierra's SCI interpreter, and any other DOS program. When King's Quest I first reached its first room on the described PC, no part of `machines/agi` was used: the game ran on Sierra's interpreter, which ran on the 8088. README rule 3 keeps AGI as an optional level above the PC, linked to the PC and checked against it, and never a substitute for it.

## The processor, clock by clock

[`machines/i8088/i8088.ugm`](https://github.com/rdhelms/ugm/blob/main/machines/i8088/i8088.ugm) describes the 8088 at the level of its clock. A bus interface unit runs four-clock bus cycles and fills a four-byte instruction queue. An execution unit takes each instruction from the queue and runs it in steps that wait for its memory and port accesses. The evidence is the SingleStepTests 8088 corpus (version 2, MIT), which its publisher recorded from an AMD D8088. The [claims](https://github.com/rdhelms/ugm/blob/main/machines/i8088/claims.json) state that all 315 of its operations match on each of the three tiers: every register and every memory byte after each of 2,927,000 cases, with the flags that the publisher marks undefined left out.

Intel's manual leaves some details open: the thresholds of the BCD adjustments, the order of an interrupt's memory accesses, and the flags that a divide error pushes. Where it does, the description does what the corpus recorded from the chip. For IDIV, the description runs the division as the chip's microcode runs it, following Ken Shirriff's account of that microcode. Interrupts came next: INTR with its two interrupt acknowledge cycles, NMI on a rising edge, HLT, the trap flag, and the one extra instruction that INTR waits after STI, MOV SS and POP SS.

That corpus is large, so a check can now divide its run into shares of its units, and CI's parts run the shares apart. A check that divides its run must still find, over all its shares, exactly what one whole run finds, and a test checks that. With the 8088 corpus in 10 shares, CI's wall time fell from 28.0 minutes to 13.9 minutes, and every share still passes on every tier.

## The board, as IBM wired it

Around the processor, [`machines/ibmpc/ibmpc.ugm`](https://github.com/rdhelms/ugm/blob/main/machines/ibmpc/ibmpc.ugm) describes the XT system board. Each of its chips has its own description: the 8259A interrupt controller, the 8253 timer, the 8255 peripheral interface, the 8237A DMA controller, and the µPD765 floppy disk controller with two 720 KB drives. The board wires them as IBM wired them. Timer 0 drives interrupt 0, timer 1 drives the DMA controller's refresh channel, and the keyboard is on the peripheral interface's port A and on interrupt 1. Each card goes in an expansion slot.

The first GLaBIOS power-on self-test on this board found 640 KB, the CGA and the 8088, and reported no error. FreeDOS then started, but its programs did not load whole. The cause was the structure of the board. The DMA controller's terminal count line is shared by all four of its channels, and the floppy controller had treated every terminal count as the end of its own transfer, so the refresh channel's terminal count ended floppy reads early. On the hardware, a terminal count ends a floppy transfer only while the DMA controller acknowledges the floppy's channel. Once the description did the same, FreeDOS loaded programs whole, and King's Quest I ran to its first room. This is the lesson of the [previous articles](https://github.com/rdhelms/ugm/blob/main/articles/2026-11-29-as-it-is-built.md) again: the fix was to describe the wire as it is built, not to add a special case.

## Cards in the slot

The cards came one at a time, each as its own description:

- **The EGA** ([`machines/ega`](https://github.com/rdhelms/ugm/blob/main/machines/ega/ega.ugm)): four bit planes, which the processor writes through the graphics controller and its latches, shown through the attribute controller's palette. No freely licensed EGA BIOS runs on an 8088: the LGPL VGABIOS uses 186 and 386 instructions. So UGM has its own EGA BIOS, an option ROM assembled by [`checks/egabios.ts`](https://github.com/rdhelms/ugm/blob/main/checks/egabios.ts), which a person may replace with IBM's.
- **The VGA, on an 8-bit card** ([`machines/vga`](https://github.com/rdhelms/ugm/blob/main/machines/vga/vga.ugm)): chain 4, write modes 0 to 3, double scan, 9-dot text and the DAC. Its BIOS is UGM's EGA BIOS extended with modes 12h and 13h and the DAC's functions.
- **A hard disk** ([`machines/ata`](https://github.com/rdhelms/ugm/blob/main/machines/ata/ata.ugm)): an ATA disk as the ATA-2 standard specifies its interface, on an 8-bit card of the XT-CF-lite's design, driven by the XTIDE Universal BIOS. ATA was chosen over an IBM-style controller for two reasons. ATA is the interface of every later PC disk, so a later 16-bit card can reuse the same drive. And the XTIDE Universal BIOS was written against real drives and cards by people outside the project, so the description must meet expectations that UGM did not write. King's Quest III needs 716 clusters, and a 720 KB disk has 713, so it runs from drive C.
- **Sound cards**: an AdLib card and a Sound Blaster 2.0, both built around one description of the Yamaha YM3812 ([`machines/ym3812`](https://github.com/rdhelms/ugm/blob/main/machines/ym3812/ym3812.ugm)). The YM3812 description is compared sample by sample and status byte by status byte with ymfm's YM3812 (BSD-3-Clause), which the check fetches at a pinned revision and compiles. In 8 scenarios and in 8 runs of random writes to every register, every sample and every status byte are equal. The Sound Blaster adds its DSP, which plays by DMA on channel 1 and interrupts on IRQ 7, so the slot gained the bus's interrupt and DMA request lines.

## The games, on their own code

These checks need a copy of each game, and run only where a copy is held:

- King's Quest I runs on Sierra's AGI interpreter to its first room in the CGA's 320 × 200 and in the EGA's 16 colours. On the EGA, that room differs from a capture of the original game running in DOSBox in 344 of its 64,000 pixels, all of them in animated objects.
- King's Quest I saves through its own dialog with F5. The page is reloaded, the game is restored with F7, and Graham stands where he stood when the game was saved. The check finds his position in the interpreter's own table of animated objects. The page reaches the same state hashes as the run in Node.
- King's Quest III runs from drive C to its first room.
- Space Quest III runs on Sierra's SCI interpreter, with its own unchanged `RESOURCE.CFG`, to its first room, the garbage freighter, and plays its music through the Sound Blaster's YM3812.
- King's Quest IV, with its own `RESOURCE.CFG`, reaches its copy-protection question, goes on to Sierra's logo, and plays its music through the AdLib card.

King's Quest IV asks the player for a word from its reference card. README rule 5 says that UGM never circumvents copy protection, and the check does not. It answers the question as a player holding the card does. The card is a file of the person's own copy, named by its SHA-256 like the game's files. The check reads the card's scanned pages with Tesseract at test time and takes the word that the card gives. No word of the card is stored in the repository.

## Evidence from a person's own copy

README rule 2 says that evidence which needs a game names each file by the SHA-256 hash of its content, so that anyone with a copy can rerun it. The mechanism now exists ([`src/evidence.ts`](https://github.com/rdhelms/ugm/blob/main/src/evidence.ts)). A check names each file of a person's copy that it reads, by its length and SHA-256. A host that holds every one of those files reruns the check. Every other host judges the check's claims by the check's recorded run, kept in the machine's `runs.json`, which holds hashes, counts and short labels and nothing of the copy's content. A recorded run counts only while the machine's sources are the ones it was recorded on, and a rerun on a copy must equal the record exactly. The whole path is tested on 8-Bit Table Tennis, which is MIT-licensed, read as if it were a person's copy.

The game runs above use the same naming. No claim rests on a recorded run yet: no machine has a `runs.json`, and the game runs are tests, not claims.

## What UGM serves, and under which licences

A PC needs a BIOS and a DOS before it runs a game. At first, the person supplied those too. On 2026-12-01, the owner decided that UGM serves them, as their licences allow and under their conditions. UGM now serves GLaBIOS 0.4.2 (GPL-3.0-or-later), FreeDOS 1.4's 720 KB boot disk, and the XTIDE Universal BIOS r638 for the XT (GPL-2.0-or-later). The FreeDOS disk is served as 17 parts, and each part is matched byte for byte to the files of the FreeDOS 1.4 release's own packages. XTIDE is served with the 119 source files that its build reads.

None of these files is committed. The build fetches each from its publisher, checks each SHA-256, and checks each licence's conditions: the licence text is present, the source is present where the licence asks for it, and every file of a FAT disk belongs to exactly one part. The page lists each part's licence, source and notice. A person now supplies only the folder of their game and the command that starts it.

## The general mechanisms that the PC needed

The PC needed several additions outside its own description. Each addition is general, and none of them names the PC:

- **Keys by their place.** `host places` names the place of each bit of an input on a keyboard, by its USB HID usage. A typed character presses the machine's keys that type it, so typing on a German or a French layout gives the PC the right scan codes.
- **The shape of a pixel.** `host video ... pixel_shape` says how the original display showed each pixel. The PC's 640 × 200 has pixels of 5:12, the NES's are 8:7, and AGI's 320 × 200 are 5:6. The VGA changes the shape with each frame, so the shape can be a pair of signals.
- **Media that the machine writes.** The page keeps what a machine writes to its disks, as it keeps a console's save memory, so a saved game survives a reload.
- **Setups.** A machine's `setups.json` says how its disks are made from what UGM serves, what UGM's own code makes, and the files the person supplies.
- **One output per sound.** Each sound of a machine is a `host audio` output of its own, and the description mixes none of them, because the original keeps them apart.

## Three other efforts

In the same stretch, three other efforts finished.

**A second real game linked to its hardware** ([issue #18](https://github.com/rdhelms/ugm/issues/18)). PostBot, an MIT-licensed Game Boy game by Tobias Rojahn, is described as the Game Boy running its ROM and as the game's own logic, as 8-Bit Table Tennis is on the NES. Its [claims](https://github.com/rdhelms/ugm/blob/main/machines/postbot/claims.json) state that 49 of 49 values derive from its C source, that the logic and the Game Boy agree at every one of 4900 turns of a generated play, and that the mod `QUICK_ROBOT` agrees at every one of 1800 turns. The language for links became more general: a link can now say at which processor state its turns correspond, and it can map a range of a lower memory. That shows the approach of Table Tennis was not a special case for one game.

**Uxn and Varvara** ([issue #19](https://github.com/rdhelms/ugm/issues/19)). [`machines/uxn`](https://github.com/rdhelms/ugm/blob/main/machines/uxn/varvara.ugm) describes Hundred Rabbits' stack machine and every device of the Varvara computer around it. Its test programs are assembled by their own assembler, drifblim, running on the description. The [claims](https://github.com/rdhelms/ugm/blob/main/machines/uxn/claims.json) state 270 of 270 for opctest, 6 of 6 for the system device, 1 of 1 for the console and 12 of 12 for the file device. The screen, audio, controller, mouse and clock have no published test with expected results, so no claim states them. The host boundary gained a pointer, the local time, a video whose shown size the program sets, and media that a machine can run without.

**Making a new game** ([issue #20](https://github.com/rdhelms/ugm/issues/20)). Play now starts a new game from a template: Hop, a platform game, or Vault, a puzzle game. A person paints its tiles and levels through lenses, changes its rules while it runs, and exports it as one file. The export says that its maker decides who may see, play, use and share it. The lenses gained a colour layout, a number that picks an element of another lens, and one element for each element of another lens. Each is general, and the page still builds every editor from a lens's layout alone.

## What the evidence does not show

The 8088's claims rest on a corpus recorded from the chip, and the YM3812 agrees with ymfm in every sample of its checks. Everything else in the PC is checked only against its documentation: the board, the interrupt controller, the timer, the peripheral interface, the DMA controller, the floppy controller, the CGA, the EGA, the VGA, the ATA disk and both sound cards. Those tests drive each part as its data sheet or guide describes, so they show that each description agrees with the project's reading of that document. A reading of a document is none of the kinds of evidence that README rule 2 names, so no claim rests on those tests. AGI has no claims either.

The other checks have limits too:

- **The game runs** compare each game against the video memory, frames or state hashes recorded when the check was written. They catch a change, and they do not show that the PC behaves as the original does.
- **ymfm** is another implementation of the YM3812, so agreement with it is agreement with an implementation, which may be wrong in the same places. The YM3812 has no claim yet.
- **The 8088's bus**, cycle by cycle, and its instruction queue are not compared with the corpus. So no check backs the PC's timing, and with it how long each game takes on the 4.77 MHz machine.

Speed is short in one place. In Node on the measuring host, with a DOS program idling, the PC with a VGA runs at 102% of real time, with an AdLib card at 85%, and with a Sound Blaster at 74%. The YM3812's work per sample is the cost.

The issue names the next work: a mouse, the EGA's 350-line modes, the 8088's bus timing, and the AGI level linked to the PC that runs Sierra's interpreter. The pattern holds from the consoles to the PC: describe each chip as it is built and wired, add to the core only what every machine can use, and let each claim state exactly what its evidence shows.
