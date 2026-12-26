# Play Your Own Games in UGM

You can open a game that you own on UGM's Play page, from its file, a .zip or a folder, and UGM finds the machine that plays it. This article says how to do that, which games need one more file from you, what the page does while you play, and which games will not run yet.

## Open a game

Go to the [library](/play/) and choose **Open a game…**, or drop the file on the page. For a game that is a folder of files, such as a DOS game, choose **Open a game’s folder…** or give a .zip of the folder.

You do not have to say which machine the game is for. UGM looks at the file's name, its size and the bytes in it. Where the files of two machines look alike, the page asks you which one it is. When you open a DOS game, it asks one question, which program starts the game, and puts the likeliest one first.

The file stays in your browser. UGM has no copy of it, and the page sends it nowhere. A game that you have opened gets a card in the library with its last picture, and it goes on from where you left it.

These are the kinds of files to look for:

- **Cartridge consoles and handhelds:** the cartridge's ROM file, such as `.nes`, `.sfc`, `.md`, `.gb`, `.gba` or `.pce`.
- **Consoles with discs:** a `.cue` file together with the files that it names. The PlayStation also takes `.bin`, `.img` and `.iso`.
- **DOS games:** the game's folder or a .zip of it, up to 500 MB, and its CD, as an `.iso` file or a `.cue` file together with the files that it names. The CD is drive D of the PC, and its music plays.
- **Home computers:** a disk or tape image, such as `.adf` for the Amiga, `.st` for the Atari ST, `.d64` for the Commodore 64, or `.tap` and `.tzx` for the ZX Spectrum.
- **Arcade boards:** a .zip of the game's ROMs. UGM recognises the ROMs by their content, so the names of the files do not matter.
- **Adventure games:** the folder of a Sierra AGI game, or an Infocom story file such as `.z3` or `.z5`.

## When a machine needs a file of its own

Some machines ran a program of their maker's before any game. For many of them, UGM serves a free replacement or has written one, and you will notice nothing. For others you need the file from your own machine. Examples are the ColecoVision, the Intellivision, the Vectrex, the Atari Lynx, the Macintosh, the Amstrad CPC, and the PC Engine and Sega CD when they play discs. The page says which file it needs. You give it once, and it is used for every game of that machine. For the Commodore 64, and for some Amiga disks, the page links to free files that you download once and give it in the same way.

## While you play

- **Back** goes back in time for as long as you hold it. How far it can go depends on the machine.
- **Save state** keeps the exact moment, with a picture of it. The saves that a game makes itself are kept too, for each game separately.
- **Disk** changes the disk or tape in a drive while the game runs. A .zip of several disks opens as one game.
- **Controls** shows which key and gamepad button does what, and lets you change each one. On a touch screen, the controls appear on the screen.
- **Run-ahead**, in the **State** panel of **Look inside**, shows the picture that is up to four frames ahead, so that the game seems to answer your buttons sooner. It costs your computer more work.
- **Play together** is there for games on machines with two or more controllers. You open a room and give its code to a friend. The browsers send each other only the buttons that you press, so each of you needs your own copy of the game, unless it is one that UGM serves.

If your computer cannot run a machine at full speed, the page says so and gives the speed as a percentage. For some machines, it then offers a lighter choice, such as a slower processor for the DOS PC. While a slow machine runs, the page also makes that machine's code again to fit what the game does, so a game can become faster after some seconds. The machines most likely to run slowly are the Nintendo 64, the X68000, the 32X, the Sega CD, the Jaguar, and the DOS PC in demanding games.

## If you have no game at hand

The library's shelf [**Ready to play**](/play/) has games by other people that UGM serves, each under a licence that allows it, and the games made in UGM. Press one, and it starts on the machine that it was written for. A few of them:

- [Zork I](/play/?machine=zmachine&play=zork1), the text adventure, on the Z-machine
- [Dungeons of Noudar](/play/?machine=dos-pc&play=noudar) and [BlockDrop](/play/?machine=dos-pc&play=blkdrop), on the DOS PC
- [Tobu Tobu Girl Deluxe](/play/?machine=cgb&play=tobu) and [µCity](/play/?machine=cgb&play=ucity), on the Game Boy Color
- [Annalog](/play/?machine=nes&play=annalog) and [Thwaite](/play/?machine=nes&play=thwaite), on the NES
- [Grimlight](/play/?machine=gba&play=grimlight), on the Game Boy Advance
- [Scorch](/play/?machine=atari8bit&play=scorch), on the Atari 8-bit computers
- [Knights Quest](/play/?machine=zx81&play=knights_quest), on the ZX81
- [Hollow](/play/?machine=hollow) and [Ramble](/play/?machine=ramble), made in UGM

## What does not work yet

- **Copy protection.** UGM does not circumvent it. A game that depends on a protection chip that UGM does not describe will not start, and some disc images will be refused.
- **Some cartridges with extra chips**, such as the S-DD1 and the SPC7110 of the Super Nintendo, the chip in the Genesis's Virtua Racing, and the encryption chips of later Neo Geo cartridges.
- **Some file formats.** Compressed disc images (`.chd`), `.7z` archives, and copy-protected disk formats such as `.ipf` and `.stx` cannot be opened.
- **Games that nobody has tried.** On many machines, no published game has been run in UGM so far. Yours may be the first.

That last point is where you can help. When you have played a game, open **Report how it ran** below it. The page prepares a report that names your files only by their SHA-256, and you send it yourself on GitHub. A report that a game fails is as useful as one that it plays.
