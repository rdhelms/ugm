# Describing the Machine as It Is Built

Since the [first article](https://github.com/rdhelms/ugm/blob/main/articles/2026-11-28-first-day.md), two consoles in UGM have reached every test in the suites that check them: the NES passes all 147 tests of AccuracyCoin, and the Game Boy passes all 94 DMG tests of the mooneye test suite. The last failures did not yield to adjustments of timing. They yielded when the description followed the hardware's own structure: a multiplexed bus with a latch on the board, and the phase between two clocks. In the same stretch came a second engine's virtual machine, tools for making games in the browser, and a third tier for running descriptions, each built on general mechanisms.

## The last tests are about structure

At the end of the first day, the NES description passed 138 of AccuracyCoin's 147 tests. The first fixes were timing details of the 2C02 picture processor, such as the dot in which the processor samples /NMI, and the two dots between a write to $2001 and the start or end of rendering. Those fixes brought the count to 143 of 147 ([issue #5](https://github.com/rdhelms/ugm/issues/5)).

The four tests that remained could not be fixed that way. ALE + read, hybrid addresses and the $2007 stress test exercise the PPU's external bus as it is wired. The 2C02 does not put out a 14-bit address. It puts out the high address bits PA13..8 on their own pins, and it shares eight pins, AD7..0, between the low address byte and the data. In one dot it puts out the address with ALE, and an octal latch on the console's board holds the low byte. In the next dot it reads with /RD. The description had driven one 14-bit address for both dots, and these tests can tell the difference.

So the description now describes those pins. [`machines/nes/rp2c02.ugm`](https://github.com/rdhelms/ugm/blob/main/machines/nes/rp2c02.ugm) puts out PA13..8, AD7..0, ALE, /RD and /WR, and the octal latch is in [`machines/nes/nes.ugm`](https://github.com/rdhelms/ugm/blob/main/machines/nes/nes.ugm), because it is a part of the board, not of the PPU. The cartridge and the console's video memory see the latched byte, as they do on the board. An access through $2007 gets its own sequence of dots, which shares the bus with the rendering's fetches. With these changes, the [claim](https://github.com/rdhelms/ugm/blob/main/machines/nes/claims.json) states 147 of 147, and no fix traded one passing test for another.

The Game Boy followed the same path. The DMG description started this stretch at 76 of the 94 mooneye tests that the suite marks as passing on a DMG ([issue #3](https://github.com/rdhelms/ugm/issues/3)). Cartridge boards and timing details brought it to 93. The last test, intr_2_mode0_timing_sprites, measures how long objects at the left edge of a line make drawing take. Two causes had to be found. First, the hardware's picture processor shifts out the line's first fetched tile without drawing it, and objects at that edge are compared against those hidden positions. Second, the phase between the processor's machine cycle and the picture processor's dots differed between two states that are equal on hardware: the state that the boot program leaves, and the state after a program turns the screen on itself. Once the description started the screen at the dot that makes those two phases equal, the test passed. The [claim](https://github.com/rdhelms/ugm/blob/main/machines/dmg/claims.json) states 94 of 94, and dmg-acid2's frame still matches its reference image in every one of its 160 × 144 pixels.

The lesson is about where accuracy lives. A special case for a failing test can make that test pass, and it teaches nothing to the next test. A description of the latch, or of the phase, makes every program that depends on them behave as it does on hardware, including programs that no test covers.

## When two sources disagree

Evidence is not always consistent. To pass mooneye's HALT tests, the SM83 description now checks for interrupts at the end of each opcode fetch, and a halted processor repeats the fetch of the next opcode. The SingleStepTests sm83 corpus lists those halted cycles differently: as internal cycles on HALT's own address. The two sources cannot both be matched.

The project chose the source that was checked on hardware, and the [claim](https://github.com/rdhelms/ugm/blob/main/machines/sm83/claims.json) records the cost. It states 499 of 500 opcodes, names HALT (76) as the one that does not match, and states why. The evidence check fails if the result changes in either direction, so the disagreement stays visible for as long as it lasts.

The Z80 has a disagreement of the same kind. It now accepts interrupts: /INT in modes 0, 1 and 2, /NMI, and the interrupt acknowledge cycle. The evidence is the interrupt test file of floooh/chips-test, which the check reads and runs against the description. 8 of its 10 tests pass, with 713 of its 717 assertions ([issue #6](https://github.com/rdhelms/ugm/issues/6)). The four assertions that fail expect the interrupt flip-flops to change one T-state after EI or RETN ends. SingleStepTests Z80 expects them to change at the end of the instruction, and the description matches all 1604 of that corpus's opcodes. The test file states no source for its expectations other than its author. The [claim](https://github.com/rdhelms/ugm/blob/main/machines/z80/claims.json) states 8 of 10, names the failing tests, and says which source expects what.

## A second virtual machine

The first day described one engine's virtual machine, CHIP-8. This stretch added a second, Infocom's Z-machine, the virtual machine that interactive-fiction story files run on. [`machines/zmachine/zmachine.ugm`](https://github.com/rdhelms/ugm/blob/main/machines/zmachine/zmachine.ugm) describes versions 3, 4, 5 and 8 as one component with the version as a parameter. The person supplies the story file. Text is drawn in the kit font through a host video declaration, and saved games go to a host save memory, as on every other machine.

Its evidence comes from two freely licensed test programs ([`machines/zmachine/claims.json`](https://github.com/rdhelms/ugm/blob/main/machines/zmachine/claims.json)). On each of the four versions, czech 0.8 draws every line of its author's published output for that version: 49 lines on version 3, 50 on version 4, and 52 on each of versions 5 and 8. Those lines include czech's own count, which on version 5 reads "Passed: 406, Failed: 0". On version 5, praxix runs all 18 of its groups of tests and reports no failure.

A story file needs typing, and the browser host had no way to know which bits of an input are keys that type characters. The answer was not a Z-machine feature in the page. It was one general declaration, `host keyboard`, which any description can make:

```
  host keyboard typing(input = keys, chars = zmachine.KEYMAP);
```

`KEYMAP` gives the character of each of the 50 bits of `keys`. The browser binds those bits to the characters that a person types, and it would do the same for any future machine with a keyboard.

## The general mechanism, again

Each time a machine needed something that the language could not say, the addition was general. The DMG's audio processor starts with the register values that the boot program leaves, and no memory could have power-on contents. Now one can: `mem m: uN[size] = TABLE;` names a table as a memory's contents at power-on ([issue #3](https://github.com/rdhelms/ugm/issues/3)). Both fast tiers implement it, the language tests cover it, and the random descriptions that check the tiers in lockstep now use it.

Apart from power-on contents, the NES and DMG work changed nothing in the core: every other change is in those machines' descriptions and claims. README rule 7 says that what is true of only one machine belongs in that machine's description, and this work kept to it.

## Making games in the browser

The Play page now has its first tools for making games ([issue #7](https://github.com/rdhelms/ugm/issues/7)). A person can edit a copy of any description in the page. Each change is elaborated again, an error is shown at its file and line, and the result runs. The work stays in that person's browser and can be exported as files.

Content is edited through lenses, the two-way views that a machine's `lenses.json` defines. The page builds an editor for every lens from the lens's own layout: a grid to paint for an array of a few symbols, and fields for numbers. Edits can be saved as a mod, which holds only the maker's changes and the fingerprint of the content they change. None of these tools knows any particular machine.

## A third tier, with the same meaning

The page may not evaluate generated code, because its content security policy forbids it. An edited description therefore could not run on the compiled tier, and the reference interpreter ran the kit games at 6 to 8 percent of real time in the browser ([issue #7](https://github.com/rdhelms/ugm/issues/7)).

The answer was a third tier, [`src/closure.ts`](https://github.com/rdhelms/ugm/blob/main/src/closure.ts), which builds a tree of prebuilt JavaScript closures from any elaborated description and evaluates no generated code ([issue #8](https://github.com/rdhelms/ugm/issues/8)). Its first version ran the kit games at 30 to 42 percent of real time. An event-driven settle, which computes only the signals whose inputs changed, cut the closures that a kit-game tick evaluates from about 200 to about 75. With more fused shapes, all three kit games run faster than real time on this tier: in the measured runs, Glide at 107 to 112 percent, Sparkfall at 107 to 113 percent, and Hollow at 110 to 119 percent.

Speed is not the main result. README rule 2 says that every faster way of running a description must produce the same states and outputs as the reference interpreter, and must be checked against it. The closure tier is checked in lockstep against the reference interpreter on random descriptions, every component of every machine, the NES and the kit games. It also runs the corpus checks of the 6502, the Z80, the 68000 and the SM83, and its claims give exactly the reference interpreter's results.

The checks grew with the tiers, and CI now runs them in 10 parallel parts: a run that took 23 minutes 20 seconds in one job took 4 minutes 45 seconds, with nothing checked less ([issue #10](https://github.com/rdhelms/ugm/issues/10)).

## What the evidence does not show

Passing every test of a suite means that the description agrees with that suite. It does not mean that the description agrees with the hardware in everything. The DMG's object timing at the left edge is unchecked when the background is scrolled by a few pixels, because the mooneye test uses no such scroll ([issue #3](https://github.com/rdhelms/ugm/issues/3)). No claim states that any commercial game runs correctly, because no check backs such a claim.

The 68000 still accepts no interrupts. The search for freely licensed evidence found none: the single-step corpus has no interrupt cases, and the interrupt test programs that were found need a whole Amiga or Mega Drive and state no licence ([issue #6](https://github.com/rdhelms/ugm/issues/6)). Rule 2 allows no claim without evidence, so that part of the 68000 stays undescribed rather than unchecked. One way forward is a description of a whole computer or console that contains a 68000 and has freely licensed test programs. The 68000's [claim](https://github.com/rdhelms/ugm/blob/main/machines/m68000/claims.json) still states 123 of its 124 operations, and the Z80's interrupt claim still states 8 of 10, where its two sources disagree.

The pattern of this stretch is the plan for the next one. Describe the hardware as it is built, add to the language only what every machine could use, and let the claims say exactly what the evidence shows, including where the sources disagree.
