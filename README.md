# UGM

**A web app where any game can be played, modded and made, on one core that knows exactly what every game is doing.**

## The idea

Every game is a deterministic machine: state, inputs, a step, outputs. UGM has one language for describing
such machines (CPUs, chips, buses, whole computers and consoles, engine virtual machines, and games made in
UGM itself) and one runtime that executes those descriptions. Supporting something new means describing
it, never writing another emulator.

## What we hold to

1. **One core.** One machine language, one runtime, one host boundary: pixels, sound, input, storage, time.
   Nothing gets its own screen, sound, saves or dispatch loop.
2. **Accurate, and able to show it.** The plain interpretation of a description is its meaning; every faster
   path is checked against it. Every claim that a description matches the real thing is backed by evidence
   the code can rerun (test corpora, hardware traces, derivations), never by prose.
3. **Levels, linked.** A game can be described at the level of its hardware and at higher levels (its engine,
   its logic, its assets). Higher levels are views checked against the levels beneath them, never
   replacements for them. A mod lives at whichever level is most natural to it.
4. **Make, mod and play are one thing.** A game made in UGM runs on the same core as a game from 1980, and
   anything UGM can play, it can open up.
5. **Legal by construction.** UGM never hosts or ships anyone else's games, firmware or keys, and never
   circumvents protection. People bring their own copies, which stay theirs. Mods and shares carry only the
   maker's own work. Shipped code comes only from sources whose licences allow it. Makers decide how their
   own games may be used.
6. **Works with AI off, better with it on.** AI may propose anything (descriptions, lifts, assets, games),
   but nothing is trusted because a model said so, only because the evidence checks.
7. **Built for games that don't exist yet.** Prefer the general mechanism to the special case, even when the
   special case would ship sooner.

## How we work

This file and the code are the record. No session logs, status files, plans or notes for later sessions:
a fact worth keeping becomes a check the code runs. Each session is free to reach for this in the best way
it can see. Only the owner changes this file.

## Licence

UGM's own code is available under either the [MIT](LICENSE-MIT) or the [Apache 2.0](LICENSE-APACHE)
licence, at your option. Games made with UGM belong to their makers, under terms the makers choose.
