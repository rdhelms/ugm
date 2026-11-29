# A Game Linked to Its Hardware

For the first time, UGM describes an existing game at two levels and checks that the two agree: 8-Bit Table Tennis, an MIT-licensed NES game by Michael Billington, is described as the NES running its ROM and as the game's own rules, and a change to those rules is checked on the NES. In the same stretch, two machines were added mostly by reusing descriptions that already existed, every claim began to say where its expected results come from, every machine was drawn from its own description, and the consoles were measured against real time. The measurements show what is still short.

## Two levels of one game

README rule 3 says that a game can be described at more than one level, and that the runtime checks each mapping between levels by running both. Until now, the only links were between the project's own descriptions, such as CHIP-8's extensions, and none was for a game that someone else wrote for real hardware.

[8-Bit Table Tennis](https://github.com/mike42/8bit-table-tennis) is such a game. Its source and its ROM are published under the MIT licence. The checks fetch the release ROM and verify its hash, and the repository never holds it ([issue #16](https://github.com/rdhelms/ugm/issues/16)).

The lower level is the NES that already passes AccuracyCoin, unchanged. The higher level, [`machines/tabletennis/tabletennis.ugm`](https://github.com/rdhelms/ugm/blob/main/machines/tabletennis/tabletennis.ugm), is the game's logic, with one tick per frame. It was derived routine by routine from the game's source, `table_tennis.s`. Its registers are the game's zero-page variables, and its rule numbers are read from the person's own cartridge content. The link, [`machines/tabletennis/link.ugm`](https://github.com/rdhelms/ugm/blob/main/machines/tabletennis/link.ugm), says which byte of the NES's work memory each register is, at the end of every picture that the NES draws.

The [claims](https://github.com/rdhelms/ugm/blob/main/machines/tabletennis/claims.json) rest on three checks:

1. **A derivation.** Each of the 17 registers that the link maps is at the address that the source's declarations give it. Each of the 6 rule numbers that the lenses show is the operand of the instruction that the source names, found in the released ROM. The check finds all 23 of 23 values.
2. **A link.** In a generated two-player play of 5300 frames on the original ROM, every mapped register equals its zero-page variable at every frame. The play covers a game won 11 to 2, the title screen, and the start of a new game.
3. **A mod, checked on the hardware.** The mod `QUICK_MATCH` is written at the logic level: 5 points to win, serve speeds of 3 across and 2 up and down, and a pause of 40 frames after each point. It is applied to the person's copy through the lenses, as any mod is. In a play of 2700 frames, two games won 5 to 1 by each player in turn, the NES running the modded copy agrees with the logic at every frame.

The third check matters most. A person who changes a game's rules can usually only play it and see. Here the change is stated in the game's own terms, and the console's description checks it against the logic at every frame. That needs a description of the hardware accurate enough to pass a hardware test suite, a description of the game's logic, and a mapping between them that a program can run. A program that only emulates the console, or that only reimplements the game, has one level, so it has nothing to compare with.

The limits are stated too. Each play is linked from the title screen's second frame, because the program's screen setup depends on hardware timing that the logic does not describe ([issue #16](https://github.com/rdhelms/ugm/issues/16)).

## New machines as reuse

A test of "one core" is what a new machine costs. This stretch added two, and neither added an emulator.

The Game Boy Color is the Game Boy's board with a parameter. [`machines/dmg/dmg.ugm`](https://github.com/rdhelms/ugm/blob/main/machines/dmg/dmg.ugm) now describes one board, `game_boy(COLOR)`, and [`machines/cgb/cgb.ugm`](https://github.com/rdhelms/ugm/blob/main/machines/cgb/cgb.ugm) is little more than this line:

```
  inst board: game_boy(COLOR = 1);
```

With COLOR = 1, the board adds memory banks, colour palettes, double speed, HDMA and DMG compatibility mode ([issue #11](https://github.com/rdhelms/ugm/issues/11)), and it runs a boot program written for the description, not Nintendo's. The [claims](https://github.com/rdhelms/ugm/blob/main/machines/cgb/claims.json) state that all 86 of the mooneye tests that the suite marks as passing on a CGB pass, and that cgb-acid2's frame matches its reference image in every one of its 160 × 144 pixels. The DMG's own [claims](https://github.com/rdhelms/ugm/blob/main/machines/dmg/claims.json), mooneye 94 of 94 and dmg-acid2, still hold on the shared board. Double speed, HDMA timing and work-memory banking have no test in that evidence, so no claim states them.

The ZX Spectrum 48K, [`machines/zx48/zx48.ugm`](https://github.com/rdhelms/ugm/blob/main/machines/zx48/zx48.ugm), puts the existing Z80 description beside a description of the Spectrum's ULA, the chip that draws the screen and shares memory with the processor ([issue #17](https://github.com/rdhelms/ugm/issues/17)). The ULA delays the processor when both want the same memory, by stopping the processor's clock. The processor needed one addition for that, a `clock_enable` input, which any machine that stops a Z80 can use. Every Z80 claim still holds on all three tiers: 1604 of 1604 opcodes of SingleStepTests, and 8 of 10 of chips-test's interrupt tests ([claims](https://github.com/rdhelms/ugm/blob/main/machines/z80/claims.json)).

The Spectrum's evidence is fusetest, the regression tests of the Fuse emulator, under GPL-2.0. The check assembles fusetest and runs it with a small ROM written in this repository, so Sinclair's ROM is never needed. The [claim](https://github.com/rdhelms/ugm/blob/main/machines/zx48/claims.json) states 12 of 12: fusetest measures a frame of 69 888 T-states, takes the machine for a 48K, and reports each of the 10 tests that it runs on a 48K as passed. The claim also says what they do not fix: the floating-bus test passes even when the ULA reads the display one T-state later, so it does not decide that T-state.

## Saying where the expectations come from

A suite is only as good as the source of its expected results. Some were checked on the original hardware. Others were generated by another emulator, and a description that matches them agrees with that emulator, which may be wrong in the same places.

Every claim now has a `source.origin` field with one of a fixed set of values, such as `checked-on-original`, `generated-by-implementation`, `written-from-specification`, or `not-stated`. Each value is taken from the publisher's own text, with a link to that text ([issue #13](https://github.com/rdhelms/ugm/issues/13)). The progress page shows it next to each result. AccuracyCoin, mooneye and the two acid2 tests are checked on the original. The SingleStepTests corpora for the Z80, the SM83, the 68000 and the 6502 were generated by implementations, and the Z80 claim names the one its publisher names: a translation of the ares emulator's Z80 core, with fixes. fusetest states no origin, and its claim says so. No result and no expected number changed, but a reader can now tell "agrees with tests checked on hardware" from "agrees with another implementation".

## Playing, and seeing how it is built

Like the core, the two changes to the site know no particular machine.

A description now declares its controllers with `host pad`, which names the directions and the labelled buttons that set an input's bits ([issue #12](https://github.com/rdhelms/ugm/issues/12)). The Spectrum's Kempston joystick is one line:

```
  host pad kempston(input = joystick, right = 0, left = 1, down = 2, up = 3, buttons = [4], labels = ["Fire"]);
```

From that one declaration, the Play page lays out touch controls on a phone, under the screen when the phone is upright and beside it when the phone is sideways. On a desktop, it binds keys and a gamepad. The NES, the Game Boy, CHIP-8, the Spectrum and the project's own games all use it.

Every machine also has a page with a diagram, generated from its elaborated description: its parts and their nesting, its memories, the connections that its logic makes, and its host boundary as its edge ([issue #14](https://github.com/rdhelms/ugm/issues/14)). While a game runs, Play can show the same drawing, with the parts whose state changes lit.

## Speed, measured

README rule 2 lets a faster tier exist only when it produces the reference interpreter's states and outputs and is checked against it. The goal of [issue #15](https://github.com/rdhelms/ugm/issues/15) was the NES, the Game Boy and the Game Boy Color at real time or faster in a browser on a phone-class CPU, from the descriptions that pass their test suites.

On the measuring machine, in Chromium, the compiled tier went from 57.6% to 116.1% of real time on the NES. The Game Boy reached 280.6% and the Game Boy Color 263.3%. The largest single cost had been the NES's audio mixer, at 30% of the time: a pure function of arguments that rarely change, computed every tick. Now a pure function on values wider than 32 bits keeps its last arguments and result. The other gain came from computing a signal only in the ticks in which something reads it. Both mechanisms are general, and lockstep checks against the reference interpreter catch each of three deliberately broken versions of them.

The goal is not reached. A phone-class CPU was approximated by throttling the same browser 4×. Under it, the NES reaches 24.1% of real time, the Game Boy 62.4%, and the Game Boy Color 56.2%. The speed checks in CI accept 25% of real time, because CI's runners are slower, so they catch a large fall in speed and not a shortfall from real time.

The remaining time is spread evenly over the picture processor's per-dot work, the processor and the settle, so no single fix is left. The issue sets out two ways forward, and both are decisions for the owner:

- **A WebAssembly back end** for the compiled tier, built ahead of time and checked in lockstep like the JavaScript one. A prototype, checked against the compiled tier register by register, ran the core alone about 2× faster in Chromium. Under 4× throttling, it reached 106.6% on the Game Boy, 97.1% on the Game Boy Color, and 46.1% on the NES. It would need the page's content security policy to allow `'wasm-unsafe-eval'`.
- **A higher-level description of the NES's picture processor**, per tile or per line, linked to the dot-level one by a mapping that the runtime checks. The dot level would stay the ground truth. Running both levels costs more than running one, so the owner must first choose what "checked" means while a person plays: checked only by the lockstep tests and claims, or checked by sampling during play.

The second way is the mechanism of Table Tennis: a level above the hardware, linked and checked, may serve speed as well as mods.

## What this stretch shows

Each result here came from a general mechanism used again. A link checker built for the project's own descriptions checked a real game. A board with a parameter became a second console, and a processor with one general input became part of a computer. One controller declaration served every machine. Where the evidence is silent, the claims and the issues say so, so that later work can find those places.
