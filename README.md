# Universal Game Machine (UGM)

**One language to describe every machine and every game. Consoles, computers, the chips inside them, and the games
made in UGM are each a description in that language, and one runtime runs every description, for playing, modding,
and making games. The accuracy of every description is backed by evidence that anyone can rerun, using their own
copy of a game wherever the evidence needs one.**

## The idea

Every game can be modelled as a deterministic machine: a state; inputs, including time and randomness; a step
function that computes the next state from the current state and the inputs; and outputs, such as pixels and
sound. UGM has one language for describing such machines and one runtime that executes descriptions written in
it. The same language describes processors, chips, buses, whole computers and consoles, the virtual machines
inside game engines, and the games that people make in UGM. Supporting a new machine means writing its
description in that language, never writing a new emulator or interpreter.

## What we hold to

1. **One core.** There is one description language, one runtime, and one host boundary. The host boundary is the
   single interface between the runtime and the browser, and it carries pixels, sound, input, storage, and time.
   No description has its own screen, sound output, input handling, save format, or execution loop.
2. **Accuracy backed by evidence.** The language has one reference interpreter, and that interpreter's behaviour
   defines what every description means. Every faster way of running a description, such as compiling it, must
   produce the same states and outputs as the reference interpreter, and is checked against it. Every claim that
   a description behaves like the original hardware or software is backed by evidence that the code can rerun:
   test suites, recorded traces of the original, or derivations from the original's own code. Each claim states
   which kind of evidence it rests on. Prose alone is never evidence. Some evidence needs a game that UGM may not
   distribute. That evidence names each file it needs by the SHA-256 hash of the file's content, so anyone whose
   copy has those files can rerun it. UGM keeps the results of those runs, never the files.
3. **Levels, linked.** A game can be described at more than one level: its hardware, its engine, its logic, and its
   assets. Each higher-level description is linked to the level beneath it by a mapping, and the runtime can check
   that mapping by running both levels side by side. The lowest level is the ground truth, and no higher level
   replaces it. A mod is expressed at whichever level describes its change most directly.
4. **One runtime and one set of tools for every game.** UGM has no separate engine for the games that people make
   in it. A game made in UGM is a description in the same language as the description of every other machine, so
   the same runtime runs it. The tools for playing, inspecting, and modifying games work the same way on every
   game, whether it was made in UGM or for an existing machine.
5. **Legal by construction.**
   - UGM never circumvents copy protection or any other technical protection measure.
   - People supply their own copies of the games they play, and UGM never makes one person's copy available to
     anyone else.
   - UGM never stores, serves, or distributes a game, firmware, or key that the project has no right to
     distribute.
   - Anything that one person shares with another contains only material that the sharer has the right to share.
     A mod of someone else's game contains only its maker's changes.
   - UGM includes third-party code only where that code's licence permits it, and it meets that licence's
     conditions.
   - The makers of original games decide who may see, play, use, and share them.
6. **AI is optional, and its output is checked.** Every part of UGM works with AI turned off. AI may propose
   descriptions, mappings, assets, and games, and a proposal is accepted only when it passes the same checks as
   work done by people.
7. **The general mechanism over the special case.** Choose the general mechanism over a special case, even when
   the special case would ship sooner, so that UGM can run games that do not exist yet. This applies to code,
   checks, documentation, and memory alike: anything that is true of only one machine, game, or problem belongs in
   that machine's description or in a check, never in the core and never in a general rule.

## How we work

- The project's durable record is this file, the licence files, `CLAUDE.md`, the code, and the checks that the code
  runs. Nothing else in the repository documents the project, and no session saves memories.
- When several sessions share a large effort, they coordinate in one GitHub issue for that effort. The issue holds
  the effort's goal, who is doing which part, and what is finished. The issue is closed when the effort ends, and
  nothing in it is a rule for any later work.
- A fact that later work needs is kept as code or as a check that the code runs.
- We aim for every sentence in this file, and every name and comment in the code, to have exactly one reading. When
  anyone finds a second reading, the text is rewritten.
- Each session chooses how best to pursue the goals above.
- Only the owner changes this file.

## Licence

UGM's own code is available under either the [MIT](LICENSE-MIT) licence or the [Apache 2.0](LICENSE-APACHE)
licence, at the choice of whoever uses it. Games made with UGM belong to their makers, under terms that the makers
choose.
