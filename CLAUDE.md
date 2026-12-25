# Universal Game Machine (UGM)

Read `README.md` before doing anything else. It is the north star, and it says how this project works. Nothing
beyond it is decided for you: the stack, the structure, and the approach are yours to choose, and to change when
something better shows up.

Before every push, run `node test/affected.ts` and fix what fails: it runs the tests that GitHub would run on the
change, but for the browser's (`test/browser.test.ts`). `npm ci` turns on a hook (`.githooks/pre-push`) that refuses a
commit on which it has not passed.

The owner's words, which bind every session:

- "All license, copyright, and legal boundaries should be respected and followed."
- "I don't want agents working in this project to bloat the project with a ton of documentation and notes and
  memories, partly for cleanliness and partly because one wrongly captured memory can pollute downstream work
  forever. I would rather stay "vision-centric" with minimal documentation capturing the "north star" of the app,
  with every session along the way left free to aim for that in the best way."
- "I also don't want this app to be a patchwork collection of individual emulators and interpreters - I want to aim
  more for a universal, generalized, and provably accurate app that can handle as wide a variety of past and future
  games as possible."
- "In general I prefer language that can only mean one thing and can't be accidentally confused with multiple
  interpretations or possible misinterpretations."
- "And also in general I want to make sure the "prefer the general mechanism to the special case" idea is also being
  respected with documentation and written memory etc"
