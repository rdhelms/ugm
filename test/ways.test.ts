// The files that a person opens, and the machine that UGM finds for them (web/ways.ts), by what each machine's own
// setups.json says of its files.

import { describe, test } from './part.ts';
import assert from 'node:assert/strict';
import { basename } from 'node:path';
import { machines } from '../web/build.ts';
import { asksOf, asOneGame, commandsOf, filesOf, gameName, gameOfDisks, gameStorages, ownEntries, sortFiles, waysToPlay, type Machine, type OpenedFile } from '../web/ways.ts';
import { chooseRoot, commandLines, rootWith, setupOfRoot, zipFolder, type Setups } from '../web/setup.ts';
import { unzip, zip } from '../web/zip.ts';
import { sha256 } from '../src/index.ts';
import { cartridge, GAMES, type Console } from '../checks/homebrew.ts';
import { ZEXALL_SHA256 } from '../checks/master-system-zexall.ts';
import { NESTEST, NESTEST_SHA256 } from '../checks/mos6502-nestest.ts';
import { dataAndMusic, discImage, filesystem } from '../checks/compact-discs.ts';
import { discTable } from '../web/cue.ts';
import { psxExe } from '../checks/playstation-ps1-tests.ts';
import { testCard as n64Card } from '../checks/n64-test-card.ts';
import { testCard as genesisCard } from '../checks/genesis-test-card.ts';
import { testCard as jaguarCard } from '../checks/jaguar-test-card.ts';
import { testCard as sega32xCard } from '../checks/sega-32x-test-card.ts';
import { testCard as pcEngineCard } from '../checks/pc-engine-ares.ts';
import { supergrafxTestCard } from '../checks/supergrafx-ares.ts';
import { lynxCard } from '../checks/lynx-test-card.ts';
import { neoGeoPocketCard, neoGeoPocketColorCard } from '../checks/neo-geo-pocket-test-card.ts';
import { testCard as wonderswanCard, testCardColor as wonderswanColorCard } from '../checks/wonderswan-ares.ts';
import { build, RUNS, testCard as snesCard } from '../checks/snes-ares.ts';
import { rasterDisk as atariStDisk } from '../checks/atari-st-raster.ts';
import { testDisk as amigaDisk } from '../checks/amiga-test-disk.ts';
import { testDisk as c64Disk } from '../checks/c1541-load.ts';
import { crtFile, testCardFile } from '../checks/c64-test-card.ts';
import { testCard as vmuCard, vmuGame } from '../checks/vmu-test-card.ts';
import { pocketstationProgram, testCard as pocketstationCard } from '../checks/pocketstation-test-card.ts';
import { testCardFile as neoGeoCard } from '../checks/neo-geo-test-card.ts';
import { atari7800TestCard } from '../checks/atari7800-test-card.ts';
import { intellivisionCartridge } from '../checks/intellivision-test-card.ts';
import { megaDuckCartridge } from '../checks/mega-duck-test-card.ts';
import { pokemonMiniCartridge } from '../checks/pokemon-mini-test-card.ts';
import { supervisionCartridge } from '../checks/supervision-test-card.ts';
import { arcadia2001Cartridge } from '../checks/arcadia-2001-test-card.ts';
import { segaPicoCartridge } from '../checks/sega-pico-test-card.ts';
import { vc4000Cartridge } from '../checks/vc4000-test-card.ts';
import { studio2Cartridge } from '../checks/studio2-test-card.ts';
import { adventureVisionCartridge } from '../checks/adventure-vision-test-card.ts';
import { gamePocketCartridge } from '../checks/game-pocket-test-card.ts';
import { gx4000Cartridge } from '../checks/gx4000-test-card.ts';
import { channelFCartridge } from '../checks/channel-f-test-card.ts';
import { gameComCartridge } from '../checks/game-com-test-card.ts';
import { scvCartridge } from '../checks/super-cassette-vision-test-card.ts';
import { myVisionCartridge } from '../checks/my-vision-test-card.ts';
import { virtualBoyCard } from '../checks/virtual-boy-test-card.ts';
import { atari2600Program } from './consoles.ts';
import { blankDisk } from '../web/fat.ts';
import { nodeEnv } from './corpus.ts';

let listed: Machine[] | null = null;
const all = () => (listed ??= machines());
const found = (...files: OpenedFile[]) => waysToPlay(files, all());
const machinesFor = (...files: OpenedFile[]) => found(...files).map((w) => w.machine);
const filled = (bytes: number, at: Record<number, number[]> = {}): Uint8Array => {
  const out = new Uint8Array(bytes).fill(0xea);
  for (const [k, v] of Object.entries(at)) out.set(v, Number(k));
  return out;
};
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

test('each setup of each machine is the one that its roots open once a person has chosen it', () => {
  for (const { setups } of all()) {
    if (setups) for (const setup of setups.setups) for (const root of setup.roots) assert.equal(setupOfRoot(setups, rootWith(setup, root), setup.name), setup, `${setups.machine}: ${setup.name}`);
  }
});

describe('the machine for a file', () => {
  for (const on of Object.keys(GAMES) as Console[]) {
    test(`every game that the Homebrew Hub publishes for the ${on} and the checks play is found to be the ${on}'s`, async () => {
      for (const g of GAMES[on]) assert.deepEqual(machinesFor({ name: basename(g.file), bytes: await cartridge(nodeEnv, on, g) }), [on], g.file);
    });
  }

  test('programs that others publish, and UGM\'s own, are found to be their machines\'', async () => {
    const pinned = async (url: string, sha: string) => {
      const bytes = await nodeEnv.fetch(url);
      assert.equal(sha256(bytes), sha, url);
      return bytes;
    };
    const zexall = (await unzip(await nodeEnv.fetch('https://github.com/maxim-zhao/zexall-sms/releases/download/v0.20/ZEXALL-SMS-0.20.zip'))).files.find((f) => sha256(f.bytes) === ZEXALL_SHA256)!;
    const story = (version: number) => filled(1024, { 0: [version] });
    const cases: [string, Uint8Array, string][] = [
      ['nestest.nes', await pinned(NESTEST, NESTEST_SHA256), 'nes'],
      [zexall.name, zexall.bytes, 'master-system'],
      ['card.gen', genesisCard(), 'genesis'],
      ['game.md', filled(131072, { 0x100: ascii('SEGA') }), 'genesis'],
      ['game.bin', filled(131072, { 0x100: ascii(' SEGA') }), 'genesis'],
      ['game.32x', filled(131072), 'sega-32x'],
      ['game.bin', sega32xCard(), 'sega-32x'],
      ['game.bin', filled(131072, { 0x100: ascii('SEGA GENESIS'), 0x3c0: ascii('MARS') }), 'sega-32x'],
      ['game.j64', filled(131072), 'jaguar'],
      ['game.rom', jaguarCard(), 'jaguar'],
      ['card.z64', n64Card(), 'n64'],
      ['game.bin', n64Card(), 'n64'],
      ['game.rom', n64Card().map((_, k, all) => all[k ^ 1]), 'n64'],
      ['game.bin', n64Card().map((_, k, all) => all[k ^ 3]), 'n64'],
      ['card.pce', pcEngineCard(), 'pc-engine'],
      ['card.sgx', supergrafxTestCard(), 'supergrafx'],
      ['card.ws', wonderswanCard(), 'wonderswan'],
      ['card.wsc', wonderswanColorCard(), 'wonderswan'],
      ['card.ngp', neoGeoPocketCard(), 'neo-geo-pocket'],
      ['card.ngc', neoGeoPocketColorCard(), 'neo-geo-pocket'],
      ['card.o', lynxCard(), 'lynx'],
      ['game.lnx', filled(131136, { 0: ascii('LYNX') }), 'lynx'],
      ['game.vec', filled(8192), 'vectrex'],
      ['game.bin', filled(8192, { 0: [0x67, 0x20, 0x47, 0x43, 0x45] }), 'vectrex'],
      ['card.neo', neoGeoCard(), 'neo-geo'],
      ['card.sfc', snesCard(), 'snes'],
      ['disk.adf', amigaDisk(), 'amiga500'],
      ['disk.st', atariStDisk(), 'atari-st'],
      ['disk.xdf', filled(1261568), 'x68000'],
      ['disk.dim', filled(1261824), 'x68000'],
      ['disk.hdm', filled(1261568, { 0: [0x60, 0x3c] }), 'x68000'],
      ['disk.HDM', filled(1261568, { 0: [0xeb, 0x3c, 0x90] }), 'pc98'],
      ['disk.img', filled(1261568), 'pc98'],
      ['disk.fdi', filled(1265664, { 8: [0, 0x10, 0, 0] }), 'pc98'],
      ['disk.d88', filled(1281968, { 32: [0xb0, 2, 0, 0] }), 'pc98'],
      ['disk.dcp', filled(1261730, { 0: [1, 1, 1, 1] }), 'pc98'],
      ['tape.mdv', filled(174930, { 10: [255, 255] }), 'ql'],
      ['disk.dsk', filled(819200, { 1024: ascii('BD') }), 'mac'],
      ['disk.image', filled(838484, { 1108: ascii('BD') }), 'mac'],
      ['disk.hda', filled(1048576, { 0: ascii('ER'), 512: ascii('PM') }), 'mac'],
      ['disk.d64', c64Disk(), 'c64'],
      ['card.a78', atari7800TestCard(), 'atari7800'],
      ['card.crt', testCardFile(), 'max-machine'],
      ['card.mcr', pocketstationCard(), 'pocketstation'],
      ['card.gme', new Uint8Array([...filled(3904, { 0: ascii('123-456-STD') }), ...pocketstationCard()]), 'pocketstation'],
      ['card.bin', pocketstationProgram(), 'pocketstation'],
      ['card.bin', vmuCard(), 'vmu'],
      ['GAME.VMS', vmuGame(), 'vmu'],
      ['game.crt', crtFile(5, 0, 1, [[0x8000, new Uint8Array(8192)]]), 'c64'],
      ['card.rom', intellivisionCartridge(), 'intellivision'],
      ['card.duck', megaDuckCartridge(), 'mega-duck'],
      ['card.bin', supervisionCartridge(), 'supervision'],
      ['card.bin', vc4000Cartridge(), 'vc4000'],
      ['card.bin', arcadia2001Cartridge(), 'arcadia-2001'],
      ['card.bin', segaPicoCartridge(), 'sega-pico'],
      ['card.st2', studio2Cartridge(), 'studio2'],
      ['card.bin', adventureVisionCartridge(), 'adventure-vision'],
      ['card.min', pokemonMiniCartridge(), 'pokemon-mini'],
      ['card.bin', myVisionCartridge(), 'my-vision'],
      ['card.bin', filled(8192, { 0x100: [0xdb, 0xfd, 0xdb, 0xfd] }), 'pv-1000'],
      ['game.int', filled(8192), 'intellivision'],
      ['game.bin', filled(4096, { 2048: [0x84, 0x10, 0, 0, 0, 0, 0, 0, 0x04, 0x20] }), 'odyssey2'],
      ['card.vb', virtualBoyCard(), 'virtual-boy'],
      ['card.cpr', gx4000Cartridge(), 'gx4000'],
      ['game.a26', atari2600Program(), 'atari2600'],
      ['program.exe', psxExe(new Uint8Array(64), 0x80010000), 'playstation'],
      ['game.gg', filled(32768, { 0x7ff0: ascii('TMR SEGA') }), 'game-gear'],
      ['game.sg', filled(8192), 'sg1000'],
      ['game.bin', filled(4096, { 0: [0x55, 0x18, 0x02] }), 'astrocade'],
      ['game.bin', filled(18432, { 0x100: [0x8d, 0x01, 0x30, 0x8d, 0x00, 0x30] }), 'creativision'],
      ['game.col', filled(8192), 'colecovision'],
      ['game.rom', filled(8192, { 0: [0xaa, 0x55] }), 'colecovision'],
      ['game.mx1', filled(8192, { 0: ascii('AB') }), 'msx'],
      ['game.mx2', filled(8192, { 0: ascii('AB') }), 'msx2'],
      ['game.rom', filled(8192, { 0: ascii('AB'), 64: [0xcd, 0x5f, 0x01] }), 'msx2'],
      ['game.a52', filled(16384), 'atari5200'],
      ['game.cdt', filled(512, { 0: [...ascii('ZXTape!'), 0x1a, 1, 20] }), 'amstrad-cpc'],
      ['game.dsk', filled(143360), 'apple2'],
      ['game.dsk', filled(194816, { 0: ascii('EXTENDED'), 282: [0xc1] }), 'amstrad-cpc'],
      ['game.dsk', filled(194816, { 0: ascii('MV - CPCEMU'), 282: [1] }), 'zx128'],
      ['game.woz', filled(230000, { 0: ascii('WOZ2') }), 'apple2'],
      ['game.ssd', filled(102400), 'bbc-micro'],
      ['game.dsd', filled(204800), 'bbc-micro'],
      ['game.car', filled(16400, { 0: [...ascii('CART'), 0, 0, 0, 16] }), 'atari5200'],
      ['game.car', filled(8208, { 0: [...ascii('CART'), 0, 0, 0, 1] }), 'atari8bit'],
      ['game.atr', filled(92176, { 0: [0x96, 0x02] }), 'atari8bit'],
      ['game.xex', filled(512, { 0: [0xff, 0xff] }), 'atari8bit'],
      ['GAME.PRG', filled(512), 'c64'],
      ['game.prg', filled(512, { 0: [0x01, 0x10, 0x0b, 0x10] }), 'vic20'],
      ['game.prg', filled(512, { 0: [0x00, 0x12, 0x00, 0x0b, 0x12] }), 'vic20'],
      ['game.prg', filled(8194, { 0: [0x00, 0xa0], 6: [0x41, 0x30, 0xc3, 0xc2, 0xcd] }), 'vic20'],
      ['game.bin', filled(8192, { 4: [0x41, 0x30, 0xc3, 0xc2, 0xcd] }), 'vic20'],
      ['game.p', filled(900), 'zx81'],
      ['game.uef', filled(900, { 0: ascii('UEF File!') }), 'electron'],
      ['game.rom', filled(16384, { 0: [0x4c, 0x20, 0x80, 0x4c, 0x90, 0x80, 0xc2] }), 'electron'],
      ['game.bin', filled(8192, { 0: [0, 2, 0, 0x0e, 0] }), 'coco'],
      ['game.bin', filled(8192, { 0: [0x55, 2, 0x20, 0, 0, 0x80, 0x20, 0, 0xaa] }), 'coco'],
      ['game.cas', filled(512, { 0: [0x55, 0x55] }), 'coco'],
      ['game.ccc', filled(8192), 'coco'],
      ['game.rom', filled(8192, { 0: ascii('DK') }), 'coco'],
      ['game.ch8', filled(64), 'chip8'],
      ['game.wasm', filled(64, { 0: [0, 0x61, 0x73, 0x6d] }), 'wasm4'],
      ...[3, 4, 5, 8].map((v): [string, Uint8Array, string] => [`story.z${v}`, story(v), 'zmachine']),
    ];
    for (const [name, bytes, machine] of cases) assert.deepEqual(machinesFor({ name, bytes }), [machine], `${name} of ${machine}`);
    // A PlayStation's disc, whole or as a cue sheet's image, says where it was sold, unless it has no licence mark.
    // (Images hold the 12 bytes that whole sectors begin with, and the number of the mode.)
    const discAt = (first: number, sector: number, data: number, end: string): Uint8Array => filled(first + 17 * sector, {
      0: first > 0 ? [...discTable({ tracks: [{ number: 1, sound: false, sectorBytes: sector as 2048 | 2352, gap: 0, start: 0, at: first }], end: 17 })] : [],
      ...Object.fromEntries(sector === 2352 ? [0, 4, 16].map((n) => [first + n * sector, [0, ...Array<number>(10).fill(255), 0, 0, 2, n, 2]]) : []), [first + 4 * sector + data + 32]: end ? ascii(`Sony Computer Entertainment ${end}`) : [], [first + 16 * sector + data + 8]: ascii('PLAYSTATION') });
    for (const [first, sector, data] of [[0, 2048, 0], [0, 2352, 24], [2352, 2048, 0], [2352, 2352, 24]]) {
      for (const [end, root] of [['Euro pe', 'playstation(PAL = 1)'], ['Amer  ica ', 'playstation'], ['', 'playstation']] as const) {
        const [way, ...others] = found({ name: 'game.bin', bytes: discAt(first, sector, data, end) });
        assert.deepEqual([way.machine, way.setup.name, others.length], ['playstation', 'A game disc', 0]);
        assert.equal(chooseRoot(way.setup, 'game.bin', discAt(first, sector, data, end)), root);
      }
    }
    // A PC Engine's disc begins with a track of sound, and its image with the track of data.
    const sound = { sheet: 'FILE "1" BINARY\n TRACK 01 AUDIO\n  INDEX 01 00:00:00\nFILE "2" BINARY\n TRACK 02 MODE1/2352\n  INDEX 00 00:00:00\n  INDEX 01 00:02:00\n',
      files: new Map([['1', filled(700 * 2352)], ['2', filled(160 * 2352, { [150 * 2352]: [0, ...Array<number>(10).fill(255), 0, 0, 13, 25, 1], [150 * 2352 + 16 + 0x264]: ascii('NEC Home Electoronics') })]]) };
    assert.deepEqual(machinesFor({ name: 'game.cue', bytes: discImage(sound) }), ['pc-engine']);
    // A Sega Saturn's disc names the regions too, whether the image holds its data alone or whole sectors.
    for (const [regions, root] of [['E', 'saturn(PAL = 1)'], ['J', 'saturn(JAPAN = 1)'], ['JT', 'saturn(JAPAN = 1)'], ['JTU', 'saturn'], ['U', 'saturn']] as const) {
      const iso = filled(17 * 2048, { 0: ascii('SEGA SEGASATURN SEGA TP T-999   '), 0x40: ascii(regions.padEnd(16)) });
      for (const [name, bytes] of [['game.iso', iso], ['game.cue', discImage(dataAndMusic(iso, new Uint8Array(4 * 2352)))]] as const) {
        const [way, ...others] = found({ name, bytes });
        assert.deepEqual([way.machine, way.setup.name, others.length], ['saturn', 'A game disc', 0]);
        assert.equal(chooseRoot(way.setup, name, bytes), root);
      }
    }
    // So does a Dreamcast's, which says too whether its game supports a computer's screen.
    for (const [regions, last, root] of [['JUE', '1', 'dreamcast'], ['  E', '1', 'dreamcast(REGION = 2)'], ['J', '3', 'dreamcast(REGION = 0)'], ['JUE', '0', 'dreamcast(TV = 1)'], ['J', 'E', 'dreamcast(TV = 1, REGION = 0)']] as const) {
      const bytes = filled(17 * 2048, { 0: ascii('SEGA SEGAKATANA SEGA ENTERPRISES'), 0x30: ascii(`${regions.padEnd(8)}0799A${last}0 `) });
      const [way, ...others] = found({ name: 'game.iso', bytes });
      assert.deepEqual([way.machine, way.setup.name, others.length], ['dreamcast', 'A game disc', 0]);
      assert.equal(chooseRoot(way.setup, 'game.iso', bytes), root);
    }
    // A Sega CD's disc names the regions where it was sold, and runs on the console of one of them.
    for (const [regions, root] of [['E', 'sega_cd(PAL = 1)'], ['J', 'sega_cd(JAPAN = 1)'], ['JUE', null]] as const) {
      const bytes = discImage(dataAndMusic(filled(17 * 2048, { 0: ascii('SEGADISCSYSTEM  '), 0x100: ascii('SEGA GENESIS    '), 0x1f0: ascii(regions.padEnd(16)) }), new Uint8Array(4 * 2352)));
      const [way, ...others] = found({ name: 'game.cue', bytes });
      assert.deepEqual([way.machine, way.setup.name, others.length], ['sega-cd', 'A disc', 0]);
      assert.equal(chooseRoot(way.setup, 'game.cue', bytes), root);
    }
    // A Neo Geo CD's disc holds IPL.TXT; another with a file system of its kind is for the PC.
    for (const [name, machines] of [['IPL.TXT', ['neo-geo']], ['README.TXT', ['dos-pc']]] as const) {
      const image = discImage(dataAndMusic(filesystem('GAME', new Map([['A.PRG', filled(3000)], [name, filled(100)]])), new Uint8Array(4 * 2352)));
      assert.deepEqual(machinesFor({ name: 'game.cue', bytes: image }), machines);
    }
    for (const v of [3, 4, 5, 8]) {
      const [way] = found({ name: 'ZORK.DAT', bytes: story(v) });
      assert.equal(chooseRoot(way.setup, 'ZORK.DAT', story(v)), `zmachine_v${v}`);
    }
  });

  test('a Super Nintendo cartridge with a DSP is found to need the chip\'s program, unless its file ends with it', () => {
    const file = build(RUNS.find((r) => r.name.startsWith('the uPD7725 with HiROM and 8 KiB of RAM'))!.cartridge());
    const padded = filled(524288);
    padded.set(file.slice(0, -8192));
    assert.deepEqual(found({ name: 'game.sfc', bytes: padded }).map((w) => w.setup.name), ['A cartridge with a DSP']);
    assert.deepEqual(found({ name: 'game.sfc', bytes: file }).map((w) => w.setup.name), ['A cartridge']);
  });

  test('an Amiga disk whose boot block starts AmigaDOS is found to need a system, and one that loads itself to need none', () => {
    const setup = (at: Record<number, number[]>) => found({ name: 'game.adf', bytes: filled(901120, at) }).map((w) => w.setup.name);
    const dos = { 0: [...ascii('DOS'), 0], 100: ascii('dos.library') };
    assert.deepEqual(setup(dos), ['A disk with AROS']);
    assert.deepEqual(setup({ 0: dos[0] }), ['A disk that loads itself']);
    assert.deepEqual(setup({ 0: dos[0], 1013: ascii('dos.library') }), ['A disk with AROS']);
    assert.deepEqual(setup({ 0: dos[0], 1014: ascii('dos.library') }), ['A disk that loads itself'], 'the boot block is the first 1,024 bytes');
  });

  test('a file that several machines may take equally is theirs to choose from, and one that no rule knows is no machine\'s', () => {
    assert.deepEqual(machinesFor({ name: 'game.rom', bytes: filled(8192) }), ['atari2600', 'atari8bit', 'uxn']);
    assert.deepEqual(machinesFor({ name: 'game.rom', bytes: filled(8192, { 0: ascii('AB') }) }), ['msx', 'msx2']);
    assert.deepEqual(machinesFor({ name: 'game.tap', bytes: filled(512, { 0: [0x13, 0, 0] }) }), ['zx128', 'zx48']);
    assert.deepEqual(machinesFor({ name: 'game.tzx', bytes: filled(512, { 0: [...ascii('ZXTape!'), 0x1a, 1, 20] }) }), ['zx128', 'zx48']);
    assert.deepEqual(machinesFor({ name: 'card.bin', bytes: gamePocketCartridge() }), ['atari2600', 'atari5200', 'game-pocket']);
    assert.deepEqual(machinesFor({ name: 'card.bin', bytes: channelFCartridge() }), ['channel-f']);
    assert.deepEqual(machinesFor({ name: 'card.tgc', bytes: gameComCartridge() }), ['game-com']);
    assert.deepEqual(machinesFor({ name: 'card.bin', bytes: scvCartridge() }), ['atari2600', 'atari5200', 'super-cassette-vision']);
    assert.deepEqual(machinesFor({ name: 'README.md', bytes: Uint8Array.from(ascii('# Read me')) }), []);
    assert.deepEqual(machinesFor({ name: 'notes.txt', bytes: new Uint8Array(10) }), []);
  });

  test('a phone\'s game is for Android or for the Java phone by its name, or by what the archive holds', () => {
    const game = (name: string, manifest: string, program: string): OpenedFile => {
      const holds = [{ name: 'META-INF/MANIFEST.MF', bytes: Uint8Array.from(ascii(`Manifest-Version: 1.0\r\n${manifest}\r\n`)) }, { name: program, bytes: filled(64) }];
      return { name, bytes: zip(holds), holds };
    };
    for (const name of ['game.apk', 'game.zip']) assert.deepEqual(machinesFor(game(name, 'Created-By: 1.0', 'classes.dex')), ['android']);
    for (const name of ['game.jar', 'game.zip']) assert.deepEqual(machinesFor(game(name, 'MIDlet-1: Game, , Game', 'Game.class')), ['java-phone']);
  });

  test('a program is for Windows or for DOS by what it holds, and so is an archive by the programs in it', () => {
    const windows = { name: 'A game/GAME.EXE', bytes: filled(4000, { 0: ascii('MZ'), 60: [0x80], 0x80: [...ascii('PE'), 0, 0, 0x4c, 1] }) };
    const dos = { name: 'A game/GAME.EXE', bytes: filled(4000, { 0: ascii('MZ') }) };
    assert.deepEqual(machinesFor(windows), ['windows-pc']);
    assert.deepEqual(machinesFor(dos), ['dos-pc']);
    const holding = (f: { name: string; bytes: Uint8Array }): OpenedFile => ({ name: 'game.zip', bytes: zip([f]), holds: [f] });
    assert.deepEqual(machinesFor(holding(windows)), ['windows-pc']);
    assert.deepEqual(machinesFor(holding(dos)), []); // the page then takes the files that it holds
    // One whose texts are Japanese, in code page 932 or in Unicode, is for the Windows of Japan.
    for (const text of [[0x82, 0xdc, 0x82, 0xb9, 0x82, 0xf1], [0x7e, 0x30, 0x5b, 0x30, 0x93, 0x30]]) {
      const japanese = { ...windows, bytes: windows.bytes.slice() };
      japanese.bytes.set(text, 2000);
      assert.deepEqual([found(windows), found(japanese), found(holding(japanese))].map((w) => w.map((x) => x.setup.name)), [['A program'], ['A Japanese program'], ['A Japanese program']]);
    }
  });

  test('an archive gives each game in it, a folder of DOS programs is the PCs\', and a program beside a cartridge does not hide it', async () => {
    const nes = { name: 'A game/game.nes', bytes: filled(24592, { 0: [...ascii('NES'), 0x1a] }) };
    const second = { name: 'A game/other.nes', bytes: nes.bytes };
    const text = { name: 'A game/readme.txt', bytes: new Uint8Array(4) };
    const mac = { name: '__MACOSX/A game/._game.nes', bytes: nes.bytes };
    const opened = ownEntries((await unzip(zip([nes, text, mac]))).files);
    assert.deepEqual(opened.map((f) => f.name), [nes.name, text.name]);
    assert.deepEqual(machinesFor(...opened), ['nes']);
    assert.deepEqual(found(nes, second).map((w) => Object.values(w.gives)[0].name), [nes.name, second.name]);
    const dos = [{ name: 'GAME/GAME.EXE', bytes: Uint8Array.from(ascii('MZ')) }, { name: 'GAME/SETUP.EXE', bytes: Uint8Array.from(ascii('MZ')) }, { name: 'GAME/DATA/LEVEL.DAT', bytes: filled(9) }];
    assert.deepEqual(found(...dos).map((w) => [w.machine, w.folder, w.instead.map((x) => x.machine)]), [['dos-pc', true, ['ibmpc', 'pc98']]], 'the PC XT and the PC-9801 yield to the DOS PC, and are offered beside it');
    assert.deepEqual(machinesFor(nes, ...dos), ['nes']);
    const { folder, files } = zipFolder('GAME.ZIP', dos);
    assert.equal(folder, 'GAME');
    assert.deepEqual(commandsOf(files), ['GAME.EXE', 'SETUP.EXE']);
  });

  test('a DOS program that calls the PC-9801\'s start-up ROM is that machine\'s, and so is its disk image beside a DOS program', () => {
    const exe = (...code: number[]): Uint8Array => filled(4096, { 0: ascii('MZ'), 1000: code });
    const ways = (...files: OpenedFile[]) => found(...files).map((w) => [w.machine, w.setup.name, w.folder]);
    assert.deepEqual(ways({ name: 'GAME.EXE', bytes: exe(0xb4, 0x40, 0xcd, 0x18) }, { name: 'GAME.DOC', bytes: filled(9) }), [['pc98', 'A game’s files', true]], 'it shows the graphics');
    assert.deepEqual(ways({ name: 'GAME.EXE', bytes: exe(0xb4, 0x00, 0xcd, 0x16) }), [['dos-pc', 'A DOS game', true]]);
    assert.deepEqual(ways({ name: 'FDIW.EXE', bytes: exe() }, { name: 'GAME.FDI', bytes: filled(1261730, { 0: [1, 1, 1, 1] }) }), [['pc98', 'A disk', false]]);
  });

  test('a DOS game\'s folder is opened with the disc images in it as its CDs, and a disc alone with the programs on it', () => {
    const cd = (n: number) => filesystem('GAME', new Map([['INSTALL.EXE', filled(100)], [`DISC${n}.DAT`, filled(9)]]));
    const files = [{ name: 'game/PLAY.EXE', bytes: filled(50) }, { name: 'game/cd2.iso', bytes: cd(2) }, { name: 'game/cd1.iso', bytes: cd(1) }];
    const [way, ...others] = found(...files);
    assert.deepEqual([way.machine, way.folder, way.gives.disc.name, way.disks.map((d) => d.name), others.length], ['dos-pc', true, 'game/cd1.iso', ['game/cd2.iso'], 0]);
    const [alone] = found({ name: 'cd1.iso', bytes: cd(1) });
    assert.deepEqual([alone.machine, alone.folder, alone.gives.disc.name], ['dos-pc', false, 'cd1.iso']);
    assert.deepEqual(commandsOf([{ path: 'GAME/README.EXE' }, { path: 'SETUP.EXE' }, { path: 'D:/INSTALL.EXE' }]), ['D:\\INSTALL.EXE', 'SETUP.EXE', 'GAME\\README.EXE']);
    assert.deepEqual(commandsOf([{ path: 'GAME.EXE' }, { path: 'D:/INSTALL.EXE' }, { path: 'D:/DOS/X.EXE' }]), ['GAME.EXE', 'D:\\INSTALL.EXE']);
    assert.equal(commandLines('D:\\INSTALL.EXE /Q'), 'D:\r\nCD \\\r\nINSTALL.EXE /Q');
    assert.equal(commandLines('D:\\DOS\\X.EXE'), 'D:\r\nCD \\DOS\r\nX.EXE');
    assert.equal(commandLines('GAMES\\X.EXE'), 'CD \\GAMES\r\nX.EXE');
    assert.equal(commandLines('X.EXE'), 'X.EXE');
  });

  test('a folder\'s programs come with the likeliest to start the game first, by their names', () => {
    const order = (game: string, ...names: string[]) => commandsOf(names.map((path) => ({ path, bytes: new Uint8Array(0) })), game);
    assert.deepEqual(order('', 'SETUP.EXE', 'INSTALL.EXE', 'README.COM', 'ZORRO.EXE'), ['ZORRO.EXE', 'INSTALL.EXE', 'README.COM', 'SETUP.EXE']);
    assert.deepEqual(order('', 'AAA.EXE', 'INSTALL.BAT', 'MAZE.BAT'), ['MAZE.BAT', 'AAA.EXE', 'INSTALL.BAT']);
    assert.deepEqual(order('', 'AAA.EXE', 'DEMO.BAT', 'BBB.BAT', 'KQDEMO.BAT'), ['DEMO.BAT', 'KQDEMO.BAT', 'BBB.BAT', 'AAA.EXE']);
    assert.deepEqual(order('maze-escape.zip', 'AAA.EXE', 'BBB.BAT', 'MAZE.EXE'), ['MAZE.EXE', 'BBB.BAT', 'AAA.EXE']);
    assert.deepEqual(order('Mouse Trap.zip', 'AAA.EXE', 'MOUSE.COM'), ['MOUSE.COM', 'AAA.EXE'], 'a program called as the game is');
    assert.deepEqual(order('', 'GAME.EXE', 'DATA/TOOL.EXE', 'NOTES.TXT'), ['GAME.EXE']);
    assert.deepEqual(order('', 'INSTALL.EXE', 'SKY/SETUP.EXE', 'SKY/SKY.EXE', 'SKY/DATA.DAT'), ['INSTALL.EXE', 'SKY\\SKY.EXE', 'SKY\\SETUP.EXE'], 'the programs of its folders, when none at its top is to play');
  });

  test('the folder of an AGI game, of version 2 or 3, is AGI\'s before it is a DOS program\'s', () => {
    const program = { name: 'GAME/AGI.EXE', bytes: Uint8Array.from(ascii('MZ')) };
    const volume = (name: string) => ({ name: `GAME/${name}`, bytes: filled(64, { 0: [0x12, 0x34, 0] }) });
    for (const files of [[program, volume('VOL.0'), volume('VOL.1')], [program, volume('KQ4VOL.0')]]) {
      const [way] = found(...files);
      assert.deepEqual([way.machine, way.folder], ['agi', true]);
    }
  });

  test('disk images whose names differ only in which disk they are open as one game, in the disks\' order; others are each a game, or the disks of one when the person says so', () => {
    const adf = (name: string): OpenedFile => ({ name, bytes: amigaDisk() });
    const names = (...given: string[]) => found(...given.map(adf)).map((w) => filesOf(w).map((f) => f.name));
    for (const disks of [
      ['Game (Disk 1 of 3).adf', 'Game (Disk 2 of 3).adf', 'Game (Disk 3 of 3).adf'],
      ['Game (Disk A).adf', 'Game (Disk B).adf'],
      ['Game - Side 1.adf', 'Game - Side 2.adf'],
      ['game_d1.adf', 'game_d2.adf', 'game_d10.adf'],
      ['Game Disk 1a.adf', 'Game Disk 1b.adf', 'Game Disk 2a.adf'],
    ]) assert.deepEqual(names(...[...disks].reverse()), [disks]);
    assert.deepEqual(names('One.adf', 'Two.adf'), [['One.adf'], ['Two.adf']]);
    assert.deepEqual(names('Raid 1.adf', 'Raid 2.adf'), [['Raid 1.adf'], ['Raid 2.adf']], 'a number alone may be a sequel\'s');
    assert.deepEqual(names('One (Disk 1).adf', 'Two (Disk 1).adf', 'One (Disk 2).adf'), [['One (Disk 1).adf', 'One (Disk 2).adf'], ['Two (Disk 1).adf']]);
    const ways = found(adf('b.adf'), adf('a.adf'), adf('c.adf'));
    assert.deepEqual(filesOf(asOneGame(ways, all())!).map((f) => f.name), ['a.adf', 'b.adf', 'c.adf']);
    assert.equal(asOneGame(ways.slice(0, 1), all()), null);
    const cart = (name: string): OpenedFile => ({ name, bytes: filled(24592, { 0: [...ascii('NES'), 0x1a] }) });
    const carts = found(cart('Game (Disk 1).nes'), cart('Game (Disk 2).nes'));
    assert.equal(carts.length, 2, 'a cartridge does not change while the machine runs');
    assert.equal(asOneGame(carts, all()), null);
    assert.equal(asOneGame([...ways.slice(0, 1), ...carts.slice(0, 1)], all()), null);
    assert.deepEqual(['Some_Game (Disk 1 of 3)(1990).adf', 'x/Game - Side A.d64', 'game_d1.atr', 'Disk 1.adf'].map(gameOfDisks), ['Some Game (1990)', 'Game', 'game', 'Disk 1']);
  });

  test('a PC\'s floppy disk image that DOS formatted is started from drive B under FreeDOS, and any other from drive A by itself', () => {
    for (const size of [163840, 184320, 327680, 368640, 737280]) {
      const setups = (bytes: Uint8Array) => found({ name: 'GAME.IMG', bytes }).map((w) => [w.machine, w.setup.name]);
      assert.deepEqual(setups(filled(size, { 11: [0, 2], 16: [2] })), [['ibmpc', 'A DOS game on floppy disks']]);
      assert.deepEqual(setups(filled(size)), [['ibmpc', 'A game that starts from its own disk']]);
    }
    assert.deepEqual(found({ name: 'GAME.IMG', bytes: blankDisk(368640) }).map((w) => w.setup.name), ['A DOS game on floppy disks']);
  });

  test('every machine that takes a file of a game says how its files are known', () => {
    for (const m of all()) for (const s of m.setups?.setups ?? []) {
      if (gameStorages(s).length === 0 && !Object.values(s.storages).some((x) => x.folder)) continue;
      assert.ok(m.setups!.setups.some((x) => Object.values(x.storages).some((y) => y.ofSet || y.knownBy.length > 0)), m.name);
    }
  });

  test('the machine\'s own files are told from each other and from a game by their content, names and sizes, and what these do not tell is said to be unsure', () => {
    const file = (name: string, bytes: Uint8Array): OpenedFile => ({ name, bytes });
    const sorted = (machine: string, ...files: OpenedFile[]) => {
      const setups = all().find((m) => m.name === machine)!.setups!;
      const [setup] = setups.setups;
      const { own, unsure, rest } = sortFiles(setups, setup, asksOf(setups, setup).map((a) => a.storage), files);
      return [Object.fromEntries(Object.entries(own).map(([k, f]) => [k, f.name])), unsure.map((x) => [x.file.name, ...x.storages]), rest.map((f) => f.name)];
    };
    const [k8, k16] = [8192, 16384].map((n) => filled(n));
    assert.deepEqual(sorted('colecovision', file('x.rom', filled(8192, { 0: [0xaa, 0x55] })), file('y.rom', k8)), [{ bios: 'y.rom' }, [], ['x.rom']]);
    assert.deepEqual(sorted('colecovision', file('x.rom', k8), file('y.rom', k8)), [{}, [['x.rom', 'bios'], ['y.rom', 'bios']], []]);
    assert.deepEqual(sorted('bbc-micro', file('MOS.rom', k16), file('roms/basic2.rom', k16), file('DFS.rom', k16)), [{ os: 'MOS.rom', basic: 'roms/basic2.rom', disk_rom: 'DFS.rom' }, [], []]);
    assert.deepEqual(sorted('bbc-micro', file('a.rom', k16), file('b.rom', k8)), [{ disk_rom: 'b.rom' }, [['a.rom', 'os', 'basic']], []]);
    assert.deepEqual(sorted('channel-f', file('sl31254.rom', filled(1024)), file('other.rom', filled(1024)), file('Videocart 1.bin', filled(2048))), [{ program2: 'sl31254.rom', program1: 'other.rom' }, [], ['Videocart 1.bin']]);
    // A published file is known by its bytes alone, whatever its size and name are like.
    assert.deepEqual(sorted('c64', file('kernal_generic.rom', k8)), [{}, [], ['kernal_generic.rom']]);
    for (const { setups } of all()) for (const s of setups?.setups ?? []) for (const [name, st] of Object.entries(s.storages)) assert.ok(!st.sameForEveryGame || st.knownBy.length > 0, `${setups!.machine}: ${s.name}: ${name}`);
  });

  test('a game is named after its file', () => {
    assert.deepEqual(['roms/Some_Game (World).nes', 'Dr. Who.z5', 'GAME', '.hidden'].map(gameName), ['Some Game (World)', 'Dr. Who', 'GAME', '.hidden']);
  });
});
