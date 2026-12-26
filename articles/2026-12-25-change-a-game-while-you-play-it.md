# Change a Game While You Play It

UGM's Play page can now find where a running game keeps a number, say what changed that number and why, and change the game's words, pictures and music in place. The same tools work on a game made in UGM and on a game for the NES, because none of them knows which machine it is looking at. This article walks through them on one game that you can open now, explains why they need no knowledge of the machine, and says where they fail.

## Try it on Ramble

[Ramble](/play/?machine=ramble) is a small adventure made in UGM. It starts in the browser with nothing to install and no file to supply. Every result below is what the page gave when we followed these steps on 25 December 2026.

### Find a number

The player starts with three hearts. Choose **Change** on the game’s page. Under **Find and change a number**, type 3 and choose **Look**. In our run, five places in the machine held a 3. Then walk right into the first creature, which costs a heart, type 2, and look again. One place was left, and the page showed its name: `rules.hearts`.

You can set that number, give it a name of your own, or hold it. Holding it writes a rule, in the same language that every machine in UGM is described in:

```
rules my_rules {
  machine ramble;
  at machine.video.frame;

  place hearts = machine.rules.hearts;

  tick {
    hearts = 3; // held
  }
}
```

The rule starts in the running game at once. The player can now walk into the creature and keep all three hearts. You can also write rules by hand. They can read and set everything that the machine keeps, and they run after each picture that the machine shows.

### Ask what changed it

Next to the number is a button, **What changed it?** For the heart that we lost, the answer was that the number went from 3 to 2, and how:

```
rules.hearts = rules.hearts - 1
```

A second button, **Why just then?**, asks for the reason. The page listed five conditions, and said that the heart was lost only because each of them was so. In plain words, they were:

- the player stood within a certain stretch of the level;
- the creature stood within a certain stretch of the level;
- the creature faced left;
- the creature was of kind 13 or 14, which are Ramble's numbers for one that walks and one that flies;
- the game was in state 2, which is Ramble's number for play, as opposed to the title or the end.

Nobody wrote that explanation into the tool. UGM found it by running that moment again on a copy of the machine, many times, with other values in the numbers that the game had read, and by keeping the numbers without which the heart was not lost. The page also says what it left out: for each of the two stretches it adds that not every value was tried.

### Change the words, the pictures and the music

While the level's name is on the screen, type `THE MEADOW` under **Find and change the words**. The page finds where the game keeps it and lists the texts beside it: the names of the other levels, `PRESS START`, `THE END`. Change one, and the running game has it. We called the level `MY MEADOW`, and the game showed that name on the same screen.

Under **Change the pictures**, drag a box over a part of the screen and paint on it, with the colours that the game can show there. We gave the player's blue hood a red band. The seven pixels went into the game's own file, so the change appears wherever the game draws that picture. The pictures of the player running and jumping are separate, and each would need its own paint.

Under **Change the music**, listen to the last six seconds again. The page draws the sound and marks the notes that it can change: 53 of them in our run, found in less than half a minute. Choose one, move it up or down, and hear how the game itself then plays it.

### Keep it

All of these changes can be saved together as a mod. Ours, with the red band and the held hearts, was a file of 994 bytes. It holds the seven changed bytes, the rule, and the SHA-256 of the content that it was made for. It holds nothing else of the game, so a mod of someone else's game can be shared without sharing the game. UGM refuses to apply a mod to content whose SHA-256 is another one.

## Why it works on a machine that it knows nothing about

An emulator can offer tools like these by knowing its console: where the sprites are, how the sound chip counts, which instruction does what. A tool written that way has to be written again for the next console.

UGM's tools use only what is true of every description:

- **All of a machine's state is declared.** Every register and memory has a name and a width, so a search for a number can look through all of them, on any machine.
- **A run can be repeated exactly.** Time, chance and the player's buttons are inputs, and the page keeps the recent ones so that it can go back. A copy of the machine can therefore live through the last seconds again, with one thing changed, and UGM can see what comes out differently.
- **Every value is computed by an expression that UGM can read.** So the page can say `hearts - 1`, and follow a number back to what it was computed from.

The painting tool shows how far this goes. It has no list of tile formats. It changes bits that the machine read while it drew the last picture, sees which pixels change, and keeps the bits that say one pixel and nothing more. That is why one tool paints on the NES, the Game Boy Advance and the Neo Geo.

## On a game for another machine

On a console game, a number's place is an address, such as `ram[0x17]`, and there is one more thing to change: the game's own program. When a number in the answer to **What changed it?** came from the cartridge, the page names that byte and lets you change it. The button **Find a way to stop it** looks for a single byte of the game that, once changed, stops the number from changing.

UGM's tests do this on [8-Bit Table Tennis](https://github.com/mike42/8bit-table-tennis), an NES game by Michael Billington under the MIT licence. In [`test/cause.test.ts`](https://github.com/rdhelms/ugm/blob/main/test/cause.test.ts), UGM finds one byte of the cartridge with which nobody scores for a whole game. In [`test/reason.test.ts`](https://github.com/rdhelms/ugm/blob/main/test/reason.test.ts), it finds that a point comes because the ball has reached the edge and is not at the paddle, and it finds a byte that moves the edge.

There is also a button, **Its rule**, which writes out how the game computes a number from one picture to the next, case by case, and lets you change one case.

## Where the tools fail

They are experiments run on a machine, not knowledge about it, so they can come back empty or wrong. This is what we have measured or seen:

- **Its rule** is the least certain. We asked it for 36 numbers in 12 published games for the NES, the Game Boys and the Game Boy Advance. For 23 of them, the rule was right in every picture that it was learned from. In a second trial, we compared 15 rules of that quality with 600 pictures of later play, and 7 stayed right in all of them. The page tells you how far to trust an answer. For Ramble's hearts, after a few seconds of play, it said that the rule was right for 282 of the last 283 pictures and that "it is not the whole rule".
- **Words** that a game draws as pictures, or keeps compressed, are not found. A new text can be no longer than the old one.
- **Pictures** that a game packs or computes can be painted on, but the paint lasts only until the game draws them again. The page says when that is so.
- **Music** that is a recording has no notes to find. We found notes in 9 of 13 published games.
- **Rules on the page** need a machine that shows a picture, because they run once for each one.
- **Not every machine has been tried.** Most of our trials were on the NES, the Game Boys and the Game Boy Advance. Nothing in the tools is specific to those consoles, but on many others nobody has yet tried them with a published game.

## Where to start

Open [Ramble](/play/?machine=ramble), or a game of your own from the [library](/play/), and pause it when it shows something that you want to change. If you would rather build than change, choose **Make a game from it** on Ramble's card: its levels, pictures, tunes, words and numbers can all be edited while it runs.
