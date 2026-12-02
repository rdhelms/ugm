# One Language for Every Machine

Every machine in UGM is written in one small language. That includes a 6502 processor, the Game Boy's picture processor, a Sound Blaster, the IBM PC's system board, the virtual machine that runs Infocom's adventures, and the original games made in UGM. This article explains how the language works, why its rules are as strict as they are, how it grew, where it sits among existing languages, and what it still has to prove.

## Why one language

Old games are usually kept alive one machine at a time. Each console gets its own emulator, and each engine gets its own interpreter. Each one brings its own screen code, its own save format, its own debugger, and its own idea of what "accurate" means. A fix in one of them helps none of the others.

UGM's owner set the opposite goal at the start: "I also don't want this app to be a patchwork collection of individual emulators and interpreters - I want to aim more for a universal, generalized, and provably accurate app that can handle as wide a variety of past and future games as possible."

The answer UGM gives is a single language for describing machines, and a single runtime that runs whatever is described in it. Supporting a new machine means writing its description. It never means writing a new emulator. Everything else in UGM depends on that: the play page, saved games, the tools that inspect and change a running game, mods, and the claims about accuracy. All of them work the same way on every description, because every description is written in the same language and obeys the same rules.

## A machine in a few lines

Every game can be modelled as a deterministic machine. It has a state, inputs, a step that computes the next state from the current state and the inputs, and outputs such as pixels and sound. The language describes exactly those four things.

[`machines/square/square.ugm`](https://github.com/rdhelms/ugm/blob/main/machines/square/square.ugm) is a small original machine that draws a picture, moves a sprite, plays a tone and keeps a save. Here is part of it:

```
component square {
  in buttons: u5;          // bit 0 left, bit 1 right, bit 2 up, bit 3 down, bit 4 tone

  mem fb: u24[3072];       // the picture, one 24-bit colour per pixel
  reg beam: u12;           // the pixel drawn this tick
  reg x: u6 = 28;
  wire vsync: u1;

  comb {
    vsync = beam == 0;
  }

  tick {
    fb[beam] = pixel(beam[5:0], beam[11:6]);
    if beam == 3071 {
      beam = 0;
      if buttons[0] == 1 { x = x - 1; }
    } else {
      beam = beam + 1;
    }
  }
}
```

A few rules show already:

- **Every value has a width.** `u5` is a 5-bit unsigned number, and `u24` is a 24-bit one. Arithmetic wraps around at that width, as it does in hardware. The language has no floating point, no text strings, no pointers and no heap.
- **Every piece of state is declared.** Registers (`reg`) and memories (`mem`) are all of a machine's state. Nothing is hidden in a variable the runtime cannot see. That is why saving, restoring, comparing and hashing the state work the same way for every machine, without knowing anything about it.
- **Machines are built from components.** A component has input and output ports, and it can contain instances of other components. The IBM PC is a system board component holding a processor, an interrupt controller, a timer, a DMA controller and a floppy controller. Each of those is its own component, wired together as IBM wired the real chips.

## One tick, in two steps

The language has one notion of time: the tick. A tick can be one clock of a processor, one dot of a picture processor, or one frame of a game's rules, whichever the description needs. Each tick happens in two steps.

1. **Settle.** Every `comb` block is evaluated, in the order that their dependencies require, from the current state and the inputs. This gives every wire its value for the tick.
2. **Clock.** Every `tick` block runs, with the wires frozen at their settled values. Each tick block writes only the state of its own component.

Because of the second rule, the order in which the tick blocks run cannot change the result. The language is built so that a description has exactly one meaning. The checks that turn descriptions into running machines refuse anything whose meaning would depend on an accident:

- a wire that two places drive
- a wire whose value depends on itself
- an input that nothing connects
- a width that does not match
- a function that calls itself

The cases that most languages leave undefined are defined. Division by zero gives all ones. Reading past the end of a memory gives 0, and writing past the end changes nothing.

Nothing in a description can read the time of day or a random number on its own. Time and randomness arrive as inputs, and the runtime records every input. Running the same description from the same start with the same recording gives the same states, the same frames and the same sound, on every computer.

## The edge of the machine

A description never draws to the screen, plays a sound or reads a key by itself. Only the outermost component can say what crosses the edge of the machine, and it says so in `host` declarations. Here is the whole of what the square machine tells the outside world:

```
host clock main(ticks = 184320);
host video screen(memory = fb, width = 64, height = 48, frame = vsync);
host audio speaker(samples = 15360, strobe = strobe, channels = [level]);
host save counter(memory = saved);
host media cartridge(memory = cart);
host pad player(input = buttons, left = 0, right = 1, up = 2, down = 3, buttons = [4], labels = ["Tone"]);
```

The available kinds are:

- a clock
- video and audio
- media, the content a person supplies, such as a cartridge or a floppy disk
- saves that the host keeps between sessions
- keyboards that type characters, and keys at places on a keyboard
- pads with directions and buttons
- pointers such as a mouse or a touch
- the time of day

The play page reads these declarations and builds itself from them. The same page plays the NES, the IBM PC, Uxn and the square machine, with no code written for any one of them.

## Levels, linked

A game can be described at more than one level: as the hardware running its code, and as the game's own rules. The language connects two levels with a `link`. [8-Bit Table Tennis](https://github.com/rdhelms/ugm/blob/main/machines/tabletennis/link.ugm), an MIT-licensed NES game by Michael Billington, is described both ways, and the link between them begins like this:

```
link table_tennis_frames {
  lower nes;
  higher table_tennis;
  at lower tv.frame;
  ball_x = ram[0x12];
  ball_y = ram[0x13];
  player1_score = ram[0x17];
  ...
}
```

It says that at the end of every picture the NES draws, each variable of the game's rules equals a byte in the NES's work memory. The runtime runs both levels side by side and checks it. In a generated play of 5,300 frames on the original ROM, every mapped value agreed at every frame. A mod written at the rules level, such as a shorter match with faster serves, was checked on the NES running the changed ROM in the same way. The lower level stays the ground truth. The higher level is a view of it, and that view is checked, not trusted.

## One meaning, three ways to run it

The language has one reference interpreter, [`src/interpret.ts`](https://github.com/rdhelms/ugm/blob/main/src/interpret.ts), about 460 lines long. Its behaviour defines what every description means. It holds every value as an exact integer, and it never reads anything from the computer it runs on. It is also slow.

Two faster tiers run the same descriptions:

- **The closure tier** turns a description into a tree of prebuilt JavaScript functions. It generates no code, so it runs even where a browser forbids running generated code.
- **The compiled tier** translates a description into JavaScript. The translation knows nothing about any particular machine, and no text from a description or from a game ever reaches the generated code.

A faster tier is worth nothing if it computes something different. The lockstep check runs a description on two tiers with the same inputs and compares states, wires, frames and sound samples. At the first disagreement, it narrows the search to the exact tick and reports the state that reproduces it. Each processor's test corpus is checked on all three tiers. For example, all 1,604 opcodes of the SingleStepTests Z80 corpus match on each.

## How it grew

The rules came before the first machine. The written brief for the first version asked for these properties:

- every piece of state declared
- every value with an explicit width
- behaviour identical on every computer, with time and randomness as inputs only
- components connected by explicit wiring
- timing as fine as the hardware needs, down to each bus cycle of a processor
- one small reference interpreter to define it all
- nothing about any particular machine in the core

The first version was written to that brief on the project's first night. Then machines started arriving.

When a machine needed something the language could not say, the addition was made general. Each one became available to every machine:

- **Parameters.** The NES's processor is a 6502 whose decimal arithmetic is disconnected. Parameters were added, so the NES uses the same 6502 description with decimal mode set to off. A parameter disappears before the machine runs, so the interpreter did not change.
- **Constants scoped to a component.** Instruction names like `ADC` from two different processors cannot clash.
- **Power-on contents.** The Game Boy's sound chip starts with values that its boot program leaves behind, so any memory can now name its contents at power-on.
- **Links**, for the levels described above.

Most later changes extend the edge of the machine rather than the meaning of descriptions. Recent examples are keys named by their place on a keyboard, and the shape of a display's pixels.

Several whole machines needed no change at all. The Z80 needed none. Neither did CHIP-8, which describes each point where its interpreters historically disagree as a parameter. The IBM PC came with all its cards, and none of them changed what a description means. That is the best evidence so far that the language is general.

## Where it sits among other languages

The language is a new member of an old family, and each of its ideas has relatives:

- **Hardware description languages** such as Verilog and VHDL also have registers, wires and clocks. But their simulation allows races in the order of events, and values that are neither 0 nor 1. They were built for making chips, not for running games in a browser.
- **Synchronous languages** such as Lustre and Esterel, built for flight-control and train software, share the discrete ticks and the guarantee of one meaning. They were not built for large memories, pixels or sound.
- **Hardware languages with clean cores**, such as Chisel's internal form FIRRTL, and Clash, come closest in structure. Clash models hardware as exactly the "state and input to next state and output" machine that UGM uses.
- **Processor specification languages** such as Sail describe instructions exactly, but only processors.
- **Formal methods** such as TLA+ have long had refinement mappings, a function from a lower level's state to a higher level's, checked at corresponding steps. UGM's links are refinement mappings, checked while the machines run.

What UGM needs is the combination: one language from chips to game logic, with exact meaning, runnable in a browser, with fast tiers checked against a reference, and with levels linked by checked mappings. None of the existing languages was built for all of that, because each was built for a different field.

## What it costs, and what comes next

**Speed is the main cost.** Modelling hardware one clock at a time is expensive in any language. The IBM PC's speed check currently accepts 65% of real time on the computers that run the project's checks, and work on faster settling and on generated WebAssembly is under way. The language's simple, exact meaning is what makes that work safe: every faster tier is checked against the reference, so speed never costs trust.

**The higher levels are the open question.** The language is shaped like hardware. It has no records, no recursion, and no loops that end early. That suits a processor, but it is clumsy for an engine's virtual machine or a game's rules, and those are the levels that will carry larger and newer games. The likely answer is to grow the language itself with general constructs that turn into the same core form:

- records and arrays of records
- loops that can stop early
- steps that wait across ticks, in the manner of Esterel's `pause`

The reference interpreter and every check would then stay as they are. As with every addition so far, each construct will arrive when a real description needs it, and not before.
