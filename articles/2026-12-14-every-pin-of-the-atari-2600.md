# The Atari 2600 on All 99 Pins, One Z80 Proved Once, and Four Chips Proved by Their References' Own Rules

In the week since the last article, the whole Atari 2600 came to match Sim2600's simulation of its transistors on all 99 pins of its traces, four chip claims reached full marks without a change to any description, and the Z80 came to be proved by ZEXALL once for five machines. This article covers those results, the Game Boy's, the first claims of the EGA, the VGA and the floppy disk controller, and CI's new gate. It reports each result exactly as its claim states it, partial results included.

## CI: a gate on each push, every check each night

[`.github/workflows/ci.yml`](https://github.com/rdhelms/ugm/blob/main/.github/workflows/ci.yml) now runs two kinds of run:

- **On each push and pull request, the gate.** A quick job runs `npm run check`, which a session also runs before it pushes. Six gate jobs run the other tests whose measured cost is below `GATE_SECONDS`, 60 seconds, which [`test/part.ts`](https://github.com/rdhelms/ugm/blob/main/test/part.ts) sets. The costs come from [`test/costs.json`](https://github.com/rdhelms/ugm/blob/main/test/costs.json), measured from a full run. No list of names decides which tests are in the gate: a test that grows long leaves the gate when the costs are next measured.
- **Each night, and when the workflow is started by hand, the full run.** It runs every test, reruns every check from scratch, and runs the tests that measure speed on a runner of their own.

The runs that checks make are kept in one store that every job shares. Each kept run is named by its check, by the SHA-256 of its code, units and inputs, and by the CI run and commit that made it. The site is built from that store once a run's checks have ended. Each claim on the site says which CI runs proved it on the code and files of the site's commit, or that no run has. A machine is shown as verified only when every one of its claims is checked in that way. The built site is then checked against the claims that its build found checked.

Two changes make CI less dependent on other people's servers:

- Fetched files are kept in one store that every job adds to. Before, the first job of a run to finish saved its own copy for every later job, so a file that only another job fetched was lost, and a check could fail on a host's outage. That happened at one commit, when uxn2's files gave HTTP 503.
- The step that installs Chromium sets aside every package source of the runner that names a host outside ubuntu.com, and retries the install with growing waits, 4 attempts in all. [`test/browser-install.test.ts`](https://github.com/rdhelms/ugm/blob/main/test/browser-install.test.ts) runs the step's own script against stub sources and checks both.

## One Z80, proved once

The Master System, the Game Gear, the SG-1000, the MSX and the ColecoVision all take their processor from one source, [`machines/z80/z80.ugm`](https://github.com/rdhelms/ugm/blob/main/machines/z80/z80.ugm). Before, ZEXALL-SMS ran in full on three of them and ZEXALL on the MSX. Now ZEXALL-SMS runs in full only on the Master System, where all 79 of its tests pass.

Each of the other four machines has one claim instead, in two parts:

1. Its description takes the component `z80` from a source whose SHA-256 is that of the source the Master System takes it from. [`checks/shared-component.ts`](https://github.com/rdhelms/ugm/blob/main/checks/shared-component.ts) checks that.
2. A short wiring program of the project's own, run from power-on, reads and writes the machine's memory and ports, and passes only where each byte is the one that the machine's sources state. [`checks/wiring.ts`](https://github.com/rdhelms/ugm/blob/main/checks/wiring.ts) runs it.

The claims state these results: the MSX passes all 19 parts, the SG-1000 all 17, the Game Gear all 25, and the ColecoVision all 13. The Master System's own wiring claim passes all 23 parts. The ColecoVision had no claims at the last article. Its first two are this one and the agreement of its tiers.

### What the wiring programs show, and what they do not

The wiring claims grew this week to hold the parts of each console that a game meets while it runs:

- the VDP's frame interrupt, taken as an NMI on the ColecoVision and through INT on the others, none while it is disabled, and 59,736 processor clocks apart;
- the VDP's line interrupt on the Master System and the Game Gear: with register 10 set to 2Fh, in lines 2Fh, 5Fh, 8Fh and BFh of each frame, 10,944 processor clocks apart, and none while register 0 bit 4 disables it;
- inputs that change while the program runs: the controllers on the Master System and the SG-1000, and the joypad and START on the Game Gear;
- PAUSE on the Master System and the SG-1000: one NMI when it is pressed, none more while it is held, none when it is let go, twice over;
- START on the Game Gear, which gives no NMI when it is pressed or let go.

This is evidence of one kind only. The wiring programs are the project's own, and the bytes they expect are written from MAME's source and from published documents: SMS Power's development pages, Charles MacDonald's "Sega Master System Technical Information", Omar Cornut's "Sega Game 1000 Specifications" and the MSX Technical Data Book. No wiring program has been run on an original console, and no result in these claims was recorded from one. Each claim names its sources, so a reader can judge each edge by them.

Two edges rest on less than the others:

- **The SG-1000's PAUSE** rests only on prose. Omar Cornut's draft of 1999 states that an NMI occurs when PAUSE is pressed. MAME's `sg1000.cpp` gives the NMI when PAUSE is let go instead. The claim says that no schematic or test of the console that settles it was found.
- **The Master System's PAUSE** rests on Charles MacDonald's document, with which MAME's `sms.cpp` and `315_5124.cpp` agree. When within the stage's wait of at least 3 frames the NMI comes is not judged, because MAME passes PAUSE to the NMI once a frame, at a point that MAME marks as not verified.

The claims also leave out, on every one of these machines, the byte that the processor reads when it acknowledges an interrupt.

## A faster WebAssembly tier

The WebAssembly tier now settles, in each tick that the host looks at, only the signals that the host reads: the frame, the shown size, the pixel shape, the strobe and the sound channels. Before, it settled every signal. A frame's colours are now made when the frame is read, not in every frame. A new check holds that every root of every machine with a picture or sound gives the same frames, samples and state on the WebAssembly tier either way, from power-on and from random states.

The commit records one measurement, on one host: ZEXALL-SMS's slowest test on the Master System, 400,000 frames, took 1,819.6 seconds before the change and 1,355.5 seconds after it, with the same final state hash. No claim states a speed.

## The Game Boy and the Game Boy Color

Four changes to the descriptions moved the Game Boy's claims:

- **The window and OAM DMA.** A window that starts in mode 3's last dots now lengthens mode 3, and the object scan during OAM DMA reads what the DMA puts on the PPU's bus, as SameBoy does.
- **The APU.** A sound channel that is off no longer steps, and channel 3 starts from the byte it last read, as SameBoy does.
- **The speed switch.** STOP clears the timer's system counter, and on the Game Boy Color, STOP with KEY1 bit 0 set switches the speed and keeps the processor stopped for 0x20000 counts of that counter, or until an interrupt is requested.
- **Double speed.** The processor meets the PPU's state through synchronisers counted in processor clocks. In double speed each one delivers its signal sooner in dots, so the processor sees the PPU's state that many dots later. This replaced a fitted constant of "4 dots sooner" for writes in double speed.

The claims now state these results:

- AGE's tests: 12 of 14 on the Game Boy (11 before), and 30 of 35 on the Game Boy Color (16 before).
- Hacktix's tests: 6 of 6 on the Game Boy (5 before), and 5 of 7 on the Game Boy Color (4 before).
- SameSuite's APU tests on the Game Boy Color: 19 of 19 (11 of 21 before).
- GBMicrotest on the Game Boy: 480 of 482 (477 of 513 before).

### Which tests a claim counts

Two of these claims changed which tests they count, and each says by what rule:

- **GBMicrotest.** The suite holds 513 programs. Its README says a test ends by writing its result to 0xFF82 and then showing it in video memory, with the bytes that its macro `test_end2` ends with. 482 programs end so. The claim counts those 482 and leaves out the other 31, which write no result. Before the rule changed, the claim had already moved from 477 to 480 of 513: a cartridge now takes its ROM's size from the file that is loaded rather than from its header, and the object palettes start at FFh.
- **SameSuite.** The claim counts the tests that SameSuite's README states pass on CPU CGB C, without the two whose names give the CPU revisions they are written for, `channel_3_extra_length_clocking-cgb0` and `-cgbB`. Their comments state that CPU CGB C no longer behaves so. The rule leaves out those 2 of the 21.

### The Mealybug Tearoom tests stay where they were

The Mealybug Tearoom claims are unchanged: 14 of 24 on the Game Boy and 15 of 27 on the Game Boy Color. Every Game Boy claim states that the machine starts with no ® tile in its video memory. Nintendo's boot program puts that tile there from its own code, its bytes are Nintendo's, and UGM never carries them. The description leaves tile 19h empty, as [`machines/dmg/ppu.ugm`](https://github.com/rdhelms/ugm/blob/main/machines/dmg/ppu.ugm) says. A test whose expected screenshot shows that tile cannot match, and those tests stay unproved on purpose. The claims do not say how many of the failing Mealybug tests that accounts for.

## The Atari 2600: all 99 pins from power-on

The last article reported that the whole console matched Sim2600's simulated console on 29 of the 99 pins of tia-fpga's eleven console traces, because its Φ0 did not keep Sim2600's phase from power-on. The claim `sim2600-console-traces` now states 99 of 99.

The changes were to the console's description: its Φ2 now follows the TIA's Φ0 by one half clock, as the console wires it; the 6507's RES is held for its first two bus cycles; the TIA powers on with VBLANK blanking, 6 half clocks before a line's end, as Sim2600's die settles; and the bus keeps what was driven in Φ2's last high half clock.

[`checks/atari2600-sim2600.ts`](https://github.com/rdhelms/ugm/blob/main/checks/atari2600-sim2600.ts) also became stricter. It no longer aligns the console to the trace: tick *t* is record *t* from power-on. Each of the trace's writes to the TIA must be made by the console at the same address, one half clock after the record that shows it, and the console must make no other writes.

What the claim does not prove: the pins are compared from the cartridge's first write to the end of each trace. The records before the cartridge's first write are not scored. And Sim2600 is a simulation, from netlists that the Visual 6502 project extracted from photographs of the chips' dies; it is not a recording from an original console.

## Four chip claims reach full marks by their references' rules

Four claims each had failures that came from the reference, not from the chip. Each check now reads its reference by the reference's own structure, and states which assertions it leaves out and why. No description changed: the commit changed only the four checks, their shared VHDL tester and the four claims' statements and counts.

- **The Z80's interrupts, against chips-test's `z80-int.c`: 10 of 10 tests (8 before).** The chips emulator makes an instruction's last writes, such as the IFF1 and IFF2 that DI, EI, RETN and RETI set, in the T-state that starts the next M1, one T-state later than the Z80 shows them in the SingleStepTests corpus. So a register assertion on the T-state before M1 rises now holds when the register has the asserted value after that T-state or before it. This rule leaves out no assertion; it accepts either of two T-states for those assertions. Assertions about `Z80_RETI`, a signal that the Z80 does not have, were already not checked.
- **The 8255, against HTL8255's testbench: 25 of 25 sections (24 before).** HTL8255 raises INTR only after a strobe since the mode was set or the port was written or read. Its tester notes that the data sheets leave this unclear. The description sets INTR from the data sheet's levels. The rule leaves out eight assertions of one section, and the claim says that the description does not meet two of them.
- **The 8259A, against HTL8259's testbench: 20 of 20 sections (19 before).** At an acknowledge, HTL8259 takes into service the highest request, whatever is in service. The data sheet takes only a request of higher priority than every interrupt in service, and otherwise answers for line 7. The rule leaves out two assertions of "Test Priority Interrupt": IRQ4 and then IRQ5, acknowledged with IRQ3 in service and no EOI.
- **The NS16450, against UART16750's stimulus file: 262 of 262 sections (261 before).** UART16750's input synchroniser and filter hold the modem inputs asserted while the core is reset, so the file expects the first read of the modem status register to be 0Fh. National's data sheet resets those change bits to 0. The first read is now compared on bits 7 to 4 only. The rule leaves out no whole assertion; it leaves out bits 3 to 0 of that one read, and the check applies it only while UART16750's files still reset and drive those inputs in that way.

Full marks here mean that the description agrees with the reference wherever the reference and the data sheet agree. Where they disagree, the description follows the data sheet, and no test of an original chip settles which is right.

## First claims for the EGA, the VGA and the floppy disk controller

The last article said that the EGA, the VGA and the floppy disk controller had no claims. Each now has one:

- **The EGA**: all 31 runs of [`checks/ega-86box.ts`](https://github.com/rdhelms/ugm/blob/main/checks/ega-86box.ts) give exactly the frame that 86Box's EGA draws, in each dot's colour among the Enhanced Color Display's 64. The runs cover the 16-colour graphics modes, the graphics controller's write and read modes, text, the CRT controller's row counters, the split screen, horizontal panning, CGA's graphics modes, and 640 × 350.
- **The VGA**: all 30 runs of [`checks/vga-86box.ts`](https://github.com/rdhelms/ugm/blob/main/checks/vga-86box.ts) give exactly the frame that 86Box's VGA draws, in each dot's 24-bit colour. The runs cover modes 13h, 12h, 0Dh, 4, 6 and 3, the split screen, panning, and the two character maps.
- **The uPD765 floppy disk controller**: all 16 runs of [`checks/upd765-mame.ts`](https://github.com/rdhelms/ugm/blob/main/checks/upd765-mame.ts) give the same result bytes, the same bytes moved by DMA, the same main status register at each read and the same interrupts, in the same order, as MAME's controller inside MAME's PC floppy disk controller. When anything happens is not compared. Reads and writes that reach the end of a track without the terminal count, FM recording, and other sector sizes are not in the runs.

The CGA's one failing run now matches too: with the video off, the picture shows the colour select register's colour, as IBM's Technical Reference gives the border's colour. Its claim states 17 of 17 runs. The cursor and blinking characters are not compared on any of the three cards.

The EGA and VGA BIOSes that UGM writes itself now set more modes: mode 10h, 640 × 350 in 16 colours, on both cards, and CGA's graphics modes 4, 5 and 6. These are covered by tests, not claims.

## AGI: every picture of Space Quest II

The pen's brushes and splatter patterns are now described, as the AGI Specifications give them. Space Quest II's claim states that all 74 of its pictures are equal to Sierra's interpreter's, where it stated 64 of 74. The other four games' claims are unchanged, each with every picture equal. The recorded runs in [`machines/agi/runs.json`](https://github.com/rdhelms/ugm/blob/main/machines/agi/runs.json) were made again on a host that holds the games' files.

## Tier agreement for every machine

[`checks/tiers.ts`](https://github.com/rdhelms/ugm/blob/main/checks/tiers.ts) no longer keeps a list of the machines it checks. It finds each machine whose claims say it is not an original, and every root of its description, and a test holds that no such machine is left out. New `fast-tiers-agree` claims, each 3 of 3 tiers, now cover the CHIP-8, the 8253, the 8255, the 8259, the NS16450, the CGA, the EGA, the VGA, the uPD765 and the ColecoVision.

## What the evidence does not show

The two results of this week that rose furthest, the Atari 2600's 99 of 99 pins and the four chips' full marks, both compare UGM with other software: Sim2600, chips-test, and VHDL cores and their testbenches. The four chip claims reached full marks by rules about where those references differ from the data sheets, and each rule is stated in its claim with the assertions it leaves out. The new wiring evidence for the Z80 consoles is the project's own programs, written from MAME's source and published documents, and the SG-1000's PAUSE rests on prose alone. None of it is a test whose results were recorded on an original machine.

The contribute page still asks owners of original machines for exactly that: a published test program, run on the original, and a record of what it shows.
