// UGM's own start-up program for the Sega Dreamcast (machines/dreamcast), under UGM's licence, in the place of Sega's ROM. It holds
// nothing of Sega's.
//
// It sets the console up, and starts the person's program file (an ELF, or the bytes that go to 8C010000), or the disc's program:
// it reads the disc's head to 8C008000, takes the name of the first file from it, finds that file in the disc's directory (ISO
// 9660), reads it to 8C010000 and starts it there. What the head holds besides, programs of Sega's that belong to the check of a
// disc's originality, is not run. UGM's program asks for no such check and says to nobody that one had passed. The program of a
// CD-R that is scrambled as Sega's ROM asks of CD-Rs does not start.
//
// Programs call the functions of Sega's ROM through addresses in the memory from 8C0000B0 on; those here do what KallistiOS
// (BSD-3-Clause) says of them in its files dc/syscalls.h, dc/cdrom.h, dc/flashrom.h and dc/biosfont.h, and Deecy (MIT) in syscall.zig
// and gdrom_hle.zig. The drive's packets are those of machines/dreamcast/drive.ugm.
//
// The letters are the Shinonome fonts', of 6 x 12 and 12 x 12 dots, each dot doubled.

import { AsmSh2, type Size } from './asmsh2.ts';
import { shinonome, tall, wide, type Font } from './shinonome.ts';

export const SIZE = 0x200000;
export const PROGRAM = 0x8c010000;
const FONT = 0x100020;
const HEAD = 0x8c008000;
const STACK = 0x8d000000;

const VARS = 0x8c007000;
const LOCK = VARS;
const STATE = VARS + 0x04; // 0 nothing, 1 a command waits, 2 it reads, 3 a stream waits for a place to go, 4 it goes there, 5 the command has ended
const COMMAND = VARS + 0x08;
const PARAMS = VARS + 0x10; // four words
const ID = VARS + 0x20;
const NEXT_ID = VARS + 0x24;
const CODE = VARS + 0x28; // how it ended: 2 well, -1 not
const RESULT = VARS + 0x30; // four words
const BY_DMA = VARS + 0x40;
const TO = VARS + 0x44;
const REMAIN = VARS + 0x48; // bytes of the stream that no one has asked for yet
const MOVING = VARS + 0x4c; // and of what was asked for last
const PIO_CALL = VARS + 0x50; // a function and what it is told
const PART = VARS + 0x60; // which part of a sector, its mode, its size
const FONT_LOCK = VARS + 0x70;
const OWN = VARS + 0x80; // the start's own command: four words
const SUPER = VARS + 0xa0; // eight functions
const PACKET = VARS + 0xc0;
const ANSWER = VARS + 0x100;
const SECTOR = VARS + 0x300; // 2,048 bytes

const DRIVE = 0xa05f7000;
const ALT = DRIVE + 0x18, DATA = DRIVE + 0x80, FEATURES = DRIVE + 0x84, SORT = DRIVE + 0x8c, LEAST = DRIVE + 0x90, MOST = DRIVE + 0x94, STATUS = DRIVE + 0x9c;
const DMA_TO = DRIVE + 0x404, DMA_COUNT = DRIVE + 0x408, DMA_IN = DRIVE + 0x40c, DMA_ON = DRIVE + 0x414, DMA_GO = DRIVE + 0x418, DMA_DONE = DRIVE + 0x4f8;
const SYSTEM = 0xa05f6800;
const PICTURE = 0xa05f8000;
const FLASH = 0xa0200000;
const FILE = 0xb4000000;
const FILE_LENGTH = 0xb5fffffc;

const SETTINGS: [number, number][] = [[0x1a000, 0x2000], [0x18000, 0x2000], [0x1c000, 0x4000], [0x10000, 0x8000], [0x00000, 0x10000]];

const letters = (text: string): number[] => [...text].map((c) => c.charCodeAt(0));

// The block of the settings that says the language: stereo, and a disc starts by itself.
function settingsBlock(language: number): number[] {
  const b = [5, 0, 0, 0, 0, 0, 0xff, language, 0, 0, ...Array<number>(52).fill(0xff)];
  let crc = 0xffff;
  for (const v of b) {
    crc ^= v << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  crc ^= 0xffff;
  return [...b, crc & 255, crc >> 8];
}

function program(): Uint8Array {
  const a = new AsmSh2(0xa0000000, true);
  let labels = 0;
  const fresh = (): string => `l${labels++}`;
  const push = (...rs: number[]): void => { for (const r of rs) a.storePre('l', r, 15); };
  const pop = (...rs: number[]): void => { for (const r of rs) a.loadPost('l', 15, r); };
  // What is at an address, to Rn; Rm to an address, through Rt; a number to an address, through R0 and R1.
  const get = (s: Size, at: number, n: number): AsmSh2 => a.set(at, n).load(s, n, n);
  const put = (s: Size, at: number, m: number, t: number): AsmSh2 => a.set(at, t).store(s, m, t);
  const putn = (s: Size, at: number, v: number | string): AsmSh2 => a.set(v, 0).set(at, 1).store(s, 0, 1);
  // Functions keep R8 to R14, take R4 to R7 and give R0.
  const begin = (name: string, ...keep: number[]): AsmSh2 => { a.label(name); push(...keep); return a.one('pushPr', 15); };
  const end = (...keep: number[]): AsmSh2 => { a.one('popPr', 15); pop(...[...keep].reverse()); return a.op('rts').op('nop').pool(); };
  const call = (name: string): AsmSh2 => a.set(name, 0).one('jsr', 0).op('nop');
  const pool = (): void => { const over = fresh(); a.b('bra', over).op('nop').pool().label(over); };
  // A loop while the bits `v` of the byte at Rm are what they are not to be.
  const awaitBits = (at: number, v: number, set: boolean): void => {
    const again = fresh();
    a.set(at, 1).label(again).load('b', 1, 0).byte('tst', v).b(set ? 'bt' : 'bf', again);
  };

  // ----- the start -----

  a.set('start', 0).one('jmp', 0).op('nop').pool();
  a.org(0xa0000100).label('exception').op('rte').op('nop');
  a.label('start').set(0x500000f0, 0).one('ldcSr', 0).set(0x400000f0, 0).one('ldcSr', 0).set(STACK, 15);
  a.set(0xff00001c, 1).set(0x0909, 0).store('l', 0, 1); // the caches are empty, and on
  a.set(0x8c000000, 0).one('ldcVbr', 0).one('ldcGbr', 0);
  // The chips stand still.
  for (const r of [0x5f6c14, 0x5f6c18, 0x5f7414, 0x5f7418, 0x5f7814, 0x5f7834, 0x5f7854, 0x5f7874, 0x5f7c14]) putn('l', 0xa0000000 + r, 0);
  for (const r of [0x10, 0x14, 0x18, 0x20, 0x24, 0x28, 0x30, 0x34, 0x38, 0x40, 0x44, 0x50, 0x54]) putn('l', SYSTEM + 0x100 + r, 0);
  // The processor's DMA controller is on, and lets the system chip ask for what it carries.
  putn('l', 0xffa00040, 0x8201);
  pool();
  putn('l', SYSTEM + 0x100, -1);
  get('l', 0xa0702c00, 0).byte('or', 1).set(0xa0702c00, 1).store('l', 0, 1);
  // The memory below the program, and what may be under a stream of pictures.
  a.set(0x8c000000, 4).set(0x10000, 5); call('clear');
  a.set(0x8c200000, 4).set(0x100000, 5); call('clear');
  pool();
  for (let v = 0x100; v <= 0x600; v += v === 0x100 ? 0x300 : 0x200) putn('l', 0x8c000000 + v, 0x0009002b);
  putn('l', 0x8c000000, 0x00090009);
  putn('l', 0x8c000004, 0x001b0009);
  putn('l', 0x8c000008, 0x0009affd);
  putn('l', 0x8c000010, 0x00090009);
  putn('l', 0x8c000014, 0x0009002b);
  putn('l', 0x8c000018, 0x00090009);
  putn('l', 0x8c00001c, 0x0009000b);
  putn('l', 0x8c00002c, 0x16);
  putn('l', 0x8c0000a4, 0xa0100000);
  putn('l', 0x8c0000a8, 0xa0200000);
  putn('l', 0x8c0000ac, 0xa05f7000);
  pool();
  putn('l', 0x8c0000b0, 'who');
  putn('l', 0x8c0000b4, 'font');
  putn('l', 0x8c0000b8, 'flash');
  putn('l', 0x8c0000bc, 'drive');
  putn('l', 0x8c0000c0, 'drive');
  putn('l', 0x8c0000e0, 'system');
  putn('l', NEXT_ID, 1);
  putn('l', PART, 0x2000);
  putn('l', PART + 4, 0x800);
  putn('l', PART + 8, 0x800);
  call('settings');
  a.movi(0, 7); call('who');
  call('picture');
  pool();
  get('l', FILE_LENGTH, 8).two('tst', 8, 8).b('bt', 'disc');
  a.set('file', 0).one('jmp', 0).op('nop').pool();

  // The disc's program.
  a.label('disc');
  a.movi(24, 4); call('own'); // the drive makes itself ready
  a.byte('cmpeq', 2).b('bt', 'ready');
  a.set('no_disc', 4); call('says');
  a.set(100000, 2).label('rest').one('dt', 2).b('bf', 'rest').b('bra', 'disc').op('nop');
  a.label('ready');
  // Where the data begin: a GD-ROM's outer part, or the last track of data of a CD.
  get('b', SORT, 0).byte('tst', 0x80).b('bfs', 'dense').movi(0, 4);
  putn('l', OWN, 0);
  putn('l', OWN + 4, SECTOR);
  a.movi(19, 4); call('own');
  a.set(SECTOR + 98 * 4, 1).movi(99, 2);
  a.label('track').load('l', 1, 0).two('mov', 0, 3).one('shlr16', 3).one('shlr8', 3).two('mov', 3, 5).two('extub', 5, 5);
  a.set(0xff, 6).two('cmpeq', 6, 5).b('bt', 'other_track').movi(0x40, 6).two('tst', 6, 5).b('bf', 'found_track');
  a.label('other_track').addi(-4, 1).one('dt', 2).b('bf', 'track').b('bra', 'not_known').op('nop');
  a.label('found_track').set(0xffffff, 8).two('and', 0, 8).b('bra', 'head').op('nop');
  a.label('dense').set(45150, 8);
  a.label('head').two('mov', 8, 4).movi(16, 5).set(HEAD, 6); call('sectors');
  a.set(HEAD, 1).set('head_letters', 2).movi(15, 3);
  a.label('same').loadPost('b', 1, 4).loadPost('b', 2, 5).two('cmpeq', 4, 5).b('bf', 'not_known').one('dt', 3).b('bf', 'same');
  pool();
  // The directory's place, and its length in sectors.
  a.two('mov', 8, 4).addi(16, 4).movi(1, 5).set(SECTOR, 6); call('sectors');
  a.set(SECTOR + 158, 4); call('word');
  a.two('mov', 0, 9).set(150, 1).two('add', 1, 9);
  a.set(SECTOR + 166, 4); call('word');
  a.two('mov', 0, 10).set(2047, 1).two('add', 1, 10).movi(-11, 1).dcw(0x4a1d); // SHLD R1,R10
  a.label('directory').two('mov', 9, 4).movi(1, 5).set(SECTOR, 6); call('sectors');
  a.set(SECTOR, 11);
  a.label('entry').load('b', 11, 12).two('extub', 12, 12).two('tst', 12, 12).b('bt', 'next_sector');
  // The names are the same as far as the head's goes, up to its blanks.
  a.two('mov', 11, 1).addi(33, 1).set(HEAD + 0x60, 2).movi(16, 3);
  a.label('letter').loadPost('b', 1, 4).loadPost('b', 2, 5).movi(32, 0).two('cmphs', 5, 0).b('bt', 'name_ends').two('cmpeq', 4, 5).b('bf', 'other_entry').one('dt', 3).b('bf', 'letter').load('b', 1, 4);
  a.label('name_ends').two('mov', 4, 0).byte('cmpeq', 0x3b).b('bt', 'found');
  a.label('other_entry').two('add', 12, 11).set(SECTOR + 2048 - 33, 0).two('cmphs', 0, 11).b('bf', 'entry');
  a.label('next_sector').addi(1, 9).one('dt', 10).b('bf', 'directory');
  a.label('not_known').set('no_program', 4); call('says');
  a.label('end').b('bra', 'end').op('nop');
  pool();
  a.label('found').two('mov', 11, 4).addi(2, 4); call('word');
  a.two('mov', 0, 13).set(150, 1).two('add', 1, 13).two('mov', 11, 4).addi(10, 4); call('word');
  a.two('mov', 0, 5).set(2047, 1).two('add', 1, 5).movi(-11, 1).dcw(0x451d); // SHLD R1,R5
  a.two('mov', 13, 4).set(PROGRAM, 6); call('sectors');
  a.set(PROGRAM, 8).set('leaves', 0).one('jmp', 0).op('nop').pool();

  // The person's file.
  a.label('file').set(FILE, 9).load('l', 9, 0).set(0x464c457f, 1).two('cmpeq', 1, 0).b('bt', 'elf');
  a.two('mov', 8, 6).set(PROGRAM, 8).two('mov', 8, 4).two('mov', 9, 5); call('copy');
  a.set('leaves', 0).one('jmp', 0).op('nop').pool();
  a.label('elf').loadAt('l', 24, 9, 8).loadAt('l', 28, 9, 10).two('add', 9, 10).two('mov', 9, 1).addi(44, 1).load('w', 1, 11);
  a.label('segment').loadAt('l', 0, 10, 0).byte('cmpeq', 1).b('bf', 'other_segment');
  a.loadAt('l', 8, 10, 4).set(0x1fffffff, 0).two('and', 0, 4).set(0x80000000, 0).two('or', 0, 4).two('mov', 4, 12).loadAt('l', 4, 10, 5).two('add', 9, 5).loadAt('l', 16, 10, 6);
  // What would go below 8C008000, where this program's own memory is, stays out: linkers put a file's head there.
  a.set(HEAD, 0).two('cmphs', 0, 4).b('bt', 'above').two('sub', 4, 0).two('add', 0, 4).two('add', 0, 5).two('sub', 0, 6).label('above'); call('copy');
  a.loadAt('l', 16, 10, 6).two('mov', 12, 4).two('add', 6, 4).loadAt('l', 20, 10, 5).two('sub', 6, 5); call('clear');
  a.label('other_segment').addi(32, 10).one('dt', 11).b('bf', 'segment');
  // The program starts, with the address in R8.
  a.label('leaves');
  putn('l', PICTURE + 0x40, 0xc0bebc);
  putn('l', VARS + 0x7c, 0);
  a.two('mov', 8, 1).set(0x40001, 0).dcw(0x406a); // LDS R0,FPSCR
  a.set(0x8c000010, 0).dcw(0x40fa).set(STACK, 15).set(0x8c000018, 0).one('ldsPr', 0);
  a.movi(0, 0).dcw(0x405a, 0x400a, 0x401a); // FPUL, MACH, MACL
  for (let r = 2; r < 15; r++) a.movi(0, r);
  a.set(0x400000f1, 0).one('ldcSr', 0).one('jmp', 1).movi(0, 0).pool();

  // ----- parts of the start -----

  // R5 bytes of 0 from R4 on; R6 bytes from R5 to R4.
  a.label('clear').movi(0, 0).label('clear1').one('cmppl', 5).b('bf', 'cleared').store('b', 0, 4).addi(1, 4).b('bra', 'clear2').addi(-1, 5);
  a.label('clear2').movi(3, 1).two('tst', 1, 4).b('bf', 'clear1').movi(4, 1);
  a.label('clear3').two('cmpge', 1, 5).b('bf', 'clear1').store('l', 0, 4).addi(4, 4).b('bra', 'clear3').addi(-4, 5);
  a.label('cleared').op('rts').op('nop');
  a.label('copy').two('mov', 4, 0).two('or', 5, 0).byte('tst', 3).b('bf', 'copy2').movi(4, 1);
  a.label('copy1').two('cmpge', 1, 6).b('bf', 'copy2').loadPost('l', 5, 0).store('l', 0, 4).addi(4, 4).b('bra', 'copy1').addi(-4, 6);
  a.label('copy2').one('cmppl', 6).b('bf', 'copied').loadPost('b', 5, 0).store('b', 0, 4).addi(1, 4).b('bra', 'copy2').addi(-1, 6);
  a.label('copied').op('rts').op('nop');
  // The word at R4, wherever it is, the lowest byte first.
  a.label('word').addi(4, 4).movi(4, 1).movi(0, 0).label('word1').addi(-1, 4).load('b', 4, 2).two('extub', 2, 2).one('shll8', 0).one('dt', 1).b('bfs', 'word1').two('or', 2, 0).op('rts').op('nop').pool();

  // The command R4 with the words at OWN, until it has ended: what CHECK gives.
  begin('own', 8);
  a.set(OWN, 5); call('send');
  a.two('mov', 0, 8).label('own1'); call('serve');
  a.two('mov', 8, 4).set(ANSWER + 0x40, 5); call('check');
  a.byte('cmpeq', 1).b('bt', 'own1');
  end(8);
  // R5 sectors from R4 on to R6.
  begin('sectors');
  put('l', OWN, 4, 0);
  put('l', OWN + 4, 5, 0);
  put('l', OWN + 8, 6, 0);
  a.movi(17, 4); call('own');
  end();

  // The settings, where none are.
  begin('settings', 8, 9, 10);
  a.set('parts', 8).movi(0, 9);
  a.label('settings1').loadPost('l', 8, 10).addi(4, 8).set(FLASH, 1).two('add', 10, 1).load('b', 1, 0).byte('cmpeq', -1).b('bt', 'fresh').two('tst', 0, 0).b('bf', 'settings2');
  a.label('fresh').two('tst', 9, 9).b('bt', 'settings2').movi(1, 0).two('cmpeq', 0, 9).b('bt', 'settings2');
  a.two('mov', 10, 4); call('erase');
  a.two('mov', 10, 4).set('part_head', 5).movi(16, 6); call('program');
  a.set(OWN, 5).store('w', 9, 5).two('mov', 10, 4).addi(16, 4).movi(2, 6); call('program');
  a.movi(2, 0).two('cmpeq', 0, 9).b('bf', 'settings2');
  a.set(FLASH + 0x1a002, 1).load('b', 1, 0).byte('cmpeq', 0x30).set('block_1', 5).b('bf', 'english').set('block_0', 5).label('english');
  a.two('mov', 10, 4).addi(64, 4).movi(64, 6); call('program');
  a.two('mov', 10, 4).set(0x3fc0, 0).two('add', 0, 4).set('one_block', 5).movi(1, 6); call('program');
  a.label('settings2').addi(1, 9).movi(5, 0).two('cmpeq', 0, 9).b('bf', 'settings1');
  end(8, 9, 10);

  // The picture: 640 x 480 dots, for the cable that is plugged in.
  a.label('picture');
  a.set(0xff80002c, 1).load('l', 1, 0).set(0xfff0ffff, 2).two('and', 2, 0).set(0xa0000, 2).two('or', 2, 0).store('l', 0, 1);
  a.set(0xff800030, 1).load('w', 1, 0).one('shlr8', 0).byte('tst', 3).set('computer', 2).b('bt', 'cable');
  a.set(FLASH + 0x1a004, 1).load('b', 1, 0).byte('cmpeq', 0x31).set('television', 2).b('bf', 'cable').set('television_50', 2);
  a.label('cable').set(PICTURE, 3).set('places', 4).movi(15, 5);
  a.label('picture1').loadPost('l', 4, 1).two('add', 3, 1).loadPost('l', 2, 0).store('l', 0, 1).one('dt', 5).b('bf', 'picture1');
  a.op('rts').op('nop').pool();

  // The letters at R4, on a grey ground, at the picture's middle.
  begin('says', 8, 9, 10, 11);
  a.two('mov', 4, 8);
  a.set(0xa5200000, 1).set(640 * 480 / 2, 2).set(0xb5b6b5b6, 0).label('grey').store('l', 0, 1).one('dt', 2).b('bfs', 'grey').addi(4, 1);
  a.set(0xa5200000 + 2 * (640 * 228 + 80), 9);
  a.label('says1').loadPost('b', 8, 10).two('tst', 10, 10).b('bt', 'says4').movi(32, 0).two('cmpeq', 0, 10).b('bt', 'says3');
  // Two rows of 12 dots are 3 bytes.
  a.addi(-32, 10).movi(36, 0).two('mull', 0, 10).one('stsMacl', 10).set(0xa0000000 + FONT, 0).two('add', 0, 10).two('mov', 9, 11).movi(12, 7);
  a.label('says2').loadPost('b', 10, 1).two('extub', 1, 1).loadPost('b', 10, 2).two('extub', 2, 2).loadPost('b', 10, 3).two('extub', 3, 3);
  a.one('shll8', 1).two('or', 2, 1).one('shll8', 1).two('or', 3, 1).one('shll8', 1).movi(2, 6);
  a.label('row').movi(12, 5).two('mov', 11, 4).movi(0, 0).label('dot').one('shll', 1).b('bf', 'no_dot').store('w', 0, 4).label('no_dot').one('dt', 5).b('bfs', 'dot').addi(2, 4);
  a.set(1280, 0).one('dt', 6).b('bfs', 'row').two('add', 0, 11);
  a.one('dt', 7).b('bf', 'says2');
  a.label('says3').addi(24, 9).b('bra', 'says1').op('nop');
  a.label('says4');
  putn('l', PICTURE + 0x40, 0xb5b5b5);
  putn('l', PICTURE + 0x50, 0x200000);
  putn('l', PICTURE + 0x54, 0x200000 + 1280);
  get('l', PICTURE + 0xd0, 0).byte('tst', 0x10).b('bf', 'halves');
  putn('l', PICTURE + 0x5c, 479 << 10 | 319 | 1 << 20);
  putn('l', PICTURE + 0x44, 0x800005);
  a.b('bra', 'shown').op('nop').label('halves');
  putn('l', PICTURE + 0x5c, 239 << 10 | 319 | 321 << 20);
  putn('l', PICTURE + 0x44, 0x000005);
  a.label('shown');
  end(8, 9, 10, 11);

  // ----- the functions for programs -----

  // By R7 of `names`, or -1.
  const choose = (r: number, names: string[], least = 0): void => {
    const none = fresh(), table = fresh();
    if (least) a.addi(-least, r);
    a.set(names.length, 0).two('cmphs', 0, r).b('bt', none).one('shll2', r).set(table, 0).two('add', 0, r).load('l', r, r).one('jmp', r).op('nop');
    a.label(none).op('rts').movi(-1, 0).pool();
    a.label(table).dcl(...names);
  };
  a.label('refuse').op('rts').movi(-1, 0);
  a.label('well').op('rts').movi(0, 0);

  a.label('who'); choose(7, ['who_init', 'refuse', 'who_icon', 'who_id']);
  a.label('who_init').set(0x8c000068, 1).set(FLASH + 0x1a056, 2).movi(8, 3).label('who1').loadPost('b', 2, 0).store('b', 0, 1).one('dt', 3).b('bfs', 'who1').addi(1, 1);
  a.set(FLASH + 0x1a000, 2).movi(5, 3).label('who2').loadPost('b', 2, 0).store('b', 0, 1).one('dt', 3).b('bfs', 'who2').addi(1, 1).op('rts').movi(0, 0);
  a.label('who_icon').set(704, 0).two('mov', 0, 1).movi(0, 2).label('who3').store('b', 2, 5).one('dt', 1).b('bfs', 'who3').addi(1, 5).op('rts').op('nop');
  a.label('who_id').set(0x8c000068, 0).op('rts').op('nop').pool();

  a.label('font').two('mov', 1, 7); choose(7, ['font_at', 'font_lock', 'font_free']);
  a.label('font_at').set(0xa0000000 + FONT, 0).op('rts').op('nop');
  a.label('font_lock').set(FONT_LOCK, 1).one('tas', 1).one('movt', 0).op('rts').addi(-1, 0);
  a.label('font_free').set(FONT_LOCK, 1).movi(0, 0).op('rts').store('l', 0, 1).pool();

  a.label('flash'); choose(7, ['flash_info', 'flash_read', 'program', 'flash_erase']);
  a.label('flash_info').movi(5, 0).two('cmphs', 0, 4).b('bt', 'refuse').one('shll2', 4).one('shll', 4).set('parts', 1).two('add', 4, 1).loadPost('l', 1, 0).store('l', 0, 5).load('l', 1, 0).storeAt('l', 4, 5, 0).op('rts').movi(0, 0);
  a.label('flash_read').set(FLASH, 0).two('add', 0, 4).two('mov', 6, 1).label('flash1').two('tst', 1, 1).b('bt', 'flash2').loadPost('b', 4, 0).store('b', 0, 5).addi(1, 5).b('bra', 'flash1').addi(-1, 1).label('flash2').op('rts').two('mov', 6, 0).pool();
  // R6 bytes from R5 to the settings' R4.
  a.label('program').set(FLASH, 0).two('add', 0, 4).set(FLASH + 0x5555, 1).set(FLASH + 0x2aaa, 2).two('mov', 6, 7);
  a.label('program1').two('tst', 7, 7).b('bt', 'program2').set(0xaa, 0).store('b', 0, 1).movi(0x55, 0).store('b', 0, 2).set(0xa0, 0).store('b', 0, 1).loadPost('b', 5, 0).store('b', 0, 4);
  a.label('program3').load('b', 4, 3).two('cmpeq', 3, 0).b('bfs', 'program4').addi(-1, 7).b('bra', 'program1').addi(1, 4);
  // A bit that is 0 already stays so.
  a.label('program4').op('rts').movi(-1, 0).label('program2').op('rts').two('mov', 6, 0).pool();
  a.label('flash_erase').set('parts', 1).movi(5, 2).label('erase1').load('l', 1, 0).two('cmpeq', 0, 4).b('bt', 'erase').one('dt', 2).b('bfs', 'erase1').addi(8, 1).b('bra', 'refuse').op('nop');
  a.label('erase').set(FLASH, 0).two('add', 0, 4).set(FLASH + 0x5555, 1).set(FLASH + 0x2aaa, 2).set(0xaa, 0).store('b', 0, 1).movi(0x55, 0).store('b', 0, 2).set(0x80, 0).store('b', 0, 1);
  a.set(0xaa, 0).store('b', 0, 1).movi(0x55, 0).store('b', 0, 2).movi(0x30, 0).store('b', 0, 4).op('rts').movi(0, 0).pool();

  a.label('system').two('tst', 4, 4).far('bt', 'well');
  a.label('again').set(SYSTEM + 0x90, 1).set(0x7611, 0).store('l', 0, 1).label('ends').b('bra', 'ends').op('nop').pool();

  // The drive's functions; with another number in R6, those that a program has set, and the setting of them.
  a.label('drive').two('tst', 6, 6).b('bf', 'supers');
  choose(7, ['send', 'check', 'serve', 'reset', 'state', 'dma_call', 'dma_go', 'dma_left', 'abort', 'reset', 'part', 'pio_call', 'pio_go', 'pio_left']);
  a.label('supers').one('cmppz', 6).b('bt', 'called').two('tst', 7, 7).far('bt', 'well').movi(1, 0).two('cmpeq', 0, 7).b('bf', 'far_refuse');
  a.movi(7, 0).two('cmphi', 0, 4).b('bt', 'far_refuse').two('tst', 4, 4).b('bt', 'far_refuse').one('shll2', 4).set(SUPER, 0).two('add', 0, 4).op('rts').store('l', 5, 4);
  a.label('called').movi(7, 0).two('cmphi', 0, 6).b('bt', 'far_refuse').two('mov', 6, 1).one('shll2', 1).set(SUPER, 0).two('add', 0, 1).load('l', 1, 1).two('tst', 1, 1).b('bt', 'far_refuse').one('jmp', 1).op('nop');
  a.label('far_refuse').op('rts').movi(-1, 0).pool();

  // A command: R4 its number, R5 its words. It gives a name for it, or 0.
  a.label('send'); get('l', STATE, 0).two('tst', 0, 0).b('bt', 'send1').byte('cmpeq', 5).b('bt', 'send1').op('rts').movi(0, 0);
  a.label('send1'); put('l', COMMAND, 4, 0);
  a.set(PARAMS, 1).set(RESULT, 2).movi(4, 3).movi(0, 6).label('send2').movi(0, 0).two('tst', 5, 5).b('bt', 'send3').loadPost('l', 5, 0).label('send3').store('l', 0, 1).addi(4, 1).store('l', 6, 2).one('dt', 3).b('bfs', 'send2').addi(4, 2);
  putn('l', REMAIN, 0);
  putn('l', MOVING, 0);
  a.set(NEXT_ID, 1).load('l', 1, 0).two('mov', 0, 2).addi(1, 2).two('tst', 2, 2).b('bf', 'send4').movi(1, 2).label('send4').store('l', 2, 1);
  put('l', ID, 0, 1);
  a.movi(1, 2).set(STATE, 1).op('rts').store('l', 2, 1).pool();

  // How the command R4 stands; four words more go to R5.
  a.label('check').two('tst', 4, 4).b('bt', 'check0'); get('l', ID, 0).two('cmpeq', 0, 4).b('bt', 'check1');
  a.label('check0').two('tst', 5, 5).b('bt', 'check2').movi(5, 0).store('l', 0, 5).movi(0, 0).storeAt('l', 4, 5, 0).storeAt('l', 8, 5, 0).storeAt('l', 12, 5, 0).label('check2').op('rts').movi(0, 0);
  a.label('check1').two('tst', 5, 5).b('bt', 'check4').set(RESULT, 1).movi(4, 2).label('check3').loadPost('l', 1, 0).store('l', 0, 5).one('dt', 2).b('bfs', 'check3').addi(4, 5);
  a.label('check4'); get('l', STATE, 0).byte('cmpeq', 5).b('bt', 'check5').byte('cmpeq', 3).b('bt', 'check6').byte('cmpeq', 4).b('bt', 'check6').op('rts').movi(1, 0);
  a.label('check6').op('rts').movi(3, 0);
  a.label('check5').movi(0, 0).set(STATE, 1).store('l', 0, 1).set(ID, 1).store('l', 0, 1).set(CODE, 0).op('rts').load('l', 0, 0).pool();

  // The commands go on.
  begin('serve', 8, 9, 10);
  a.set(LOCK, 1).one('tas', 1).b('bf', 'serve9');
  get('l', STATE, 0).byte('cmpeq', 1).b('bt', 'serve1').byte('cmpeq', 2).b('bt', 'serve2').byte('cmpeq', 3).b('bt', 'serve3').byte('cmpeq', 4).b('bt', 'serve4').b('bra', 'serve8').op('nop');
  a.label('serve1'); get('l', COMMAND, 0).movi(41, 1).two('cmphs', 1, 0).b('bt', 'serve_unknown').one('shll2', 0).set('commands', 1).two('add', 0, 1).load('l', 1, 1).one('jsr', 1).op('nop').b('bra', 'serve7').op('nop');
  a.label('serve_unknown'); call('unknown'); a.b('bra', 'serve7').op('nop');
  a.label('serve2'); call('reading'); a.b('bra', 'serve7').op('nop');
  a.label('serve4'); get('l', DMA_GO, 0).byte('tst', 1).b('bf', 'serve8');
  putn('l', STATE, 3);
  putn('l', MOVING, 0);
  a.label('serve3'); get('b', ALT, 0).byte('tst', 0x88).b('bf', 'serve8'); call('ended');
  // 0 it has ended well, 1 not, 2 not yet.
  a.label('serve7').byte('cmpeq', 2).b('bt', 'serve8').two('tst', 0, 0).movi(2, 0).b('bt', 'serve6').movi(-1, 0).label('serve6'); put('l', CODE, 0, 1);
  putn('l', STATE, 5);
  a.label('serve8'); putn('l', LOCK, 0);
  a.label('serve9').movi(0, 0);
  end(8, 9, 10);

  // ----- packets -----

  // The packet R4, and else 0s.
  a.label('packet').set(PACKET, 1).movi(0, 0).store('l', 0, 1).storeAt('l', 4, 1, 0).storeAt('l', 8, 1, 0).op('rts').store('b', 4, 1);
  // Three bytes of R5 to R4, the highest first.
  a.label('three').addi(3, 4).storePre('b', 5, 4).one('shlr8', 5).storePre('b', 5, 4).one('shlr8', 5).op('rts').storePre('b', 5, 4).pool();
  // The packet goes, with R4 for the features.
  a.label('goes').set(ALT, 1).label('goes1').load('b', 1, 0).byte('tst', 0x80).b('bf', 'goes1').byte('tst', 8).b('bt', 'goes2').movi(8, 0).set(STATUS, 2).b('bra', 'goes1').store('b', 0, 2);
  a.label('goes2'); put('b', FEATURES, 4, 2);
  a.set(0xa0, 0).set(STATUS, 2).store('b', 0, 2).label('goes3').load('b', 1, 0).byte('tst', 8).b('bt', 'goes3');
  a.set(PACKET, 2).set(DATA, 3).movi(6, 1).label('goes4').loadPost('w', 2, 0).one('dt', 1).b('bfs', 'goes4').store('w', 0, 3).op('rts').op('nop').pool();
  // What the drive gives, up to R5 bytes of it to R4: how many it gave.
  a.label('takes').movi(0, 7).set(ALT, 1).label('takes1').load('b', 1, 0).byte('tst', 0x80).b('bf', 'takes1').byte('tst', 8).b('bt', 'takes9');
  a.set(LEAST, 2).load('b', 2, 2).two('extub', 2, 2).set(MOST, 3).load('b', 3, 3).two('extub', 3, 3).one('shll8', 3).two('or', 3, 2).addi(1, 2).one('shlr', 2).set(DATA, 3);
  a.label('takes2').load('w', 3, 0).two('cmphs', 5, 7).b('bt', 'takes3').store('w', 0, 4).addi(2, 4).label('takes3').one('dt', 2).b('bfs', 'takes2').addi(2, 7).b('bra', 'takes1').op('nop');
  a.label('takes9').op('rts').two('mov', 7, 0).pool();
  // The command is over: 0 well, 1 not, and why.
  begin('ended');
  a.label('ended0'); get('b', STATUS, 0).byte('tst', 1).b('bt', 'ended1');
  a.movi(0x13, 4); call('packet');
  a.set(PACKET + 4, 1).movi(10, 0).store('b', 0, 1).movi(0, 4); call('goes');
  a.set(ANSWER, 4).movi(10, 5); call('takes');
  get('b', STATUS, 0).set(ANSWER, 1).loadAt('b', 2, 1).byte('and', 15).set(RESULT, 2).store('l', 0, 2).loadAt('b', 8, 1).two('extub', 0, 0).storeAt('l', 4, 2, 0);
  a.b('bra', 'ended2').movi(1, 0).label('ended1').movi(0, 0).label('ended2');
  end();
  // The packet without an answer; with one, up to R5 bytes to R4.
  begin('plain');
  a.movi(0, 4); call('goes');
  call('waits'); call('ended');
  end();
  a.label('waits'); awaitBits(ALT, 0x80, false); a.op('rts').op('nop').pool();
  begin('answered', 8, 9);
  a.two('mov', 4, 8).two('mov', 5, 9).movi(0, 4); call('goes');
  a.two('mov', 8, 4).two('mov', 9, 5); call('takes');
  put('l', RESULT + 8, 0, 1); call('ended');
  end(8, 9);

  // ----- the commands -----

  // Sectors: by R8 through the DMA or not.
  begin('read');
  a.movi(0x30, 4); call('packet');
  get('l', PART + 8, 0).set(2048, 1).two('cmpeq', 0, 1).movi(0x20, 0).b('bt', 'read1').movi(0x10, 0).label('read1').set(PACKET + 1, 1).store('b', 0, 1);
  a.set(PACKET + 2, 4); get('l', PARAMS, 5); call('three');
  a.set(PACKET + 8, 4); get('l', PARAMS + 4, 5); call('three');
  put('l', BY_DMA, 8, 0);
  a.two('mov', 8, 4); call('goes');
  end();
  // All bytes of the command, to R0.
  a.label('bytes'); get('l', PARAMS + 4, 0); get('l', PART + 8, 1).two('mull', 0, 1).op('rts').one('stsMacl', 0).pool();
  // R5 bytes are to go to R4 by themselves.
  a.label('copies').set(0x1fffffff, 0).two('and', 0, 4); put('l', DMA_TO, 4, 1); put('l', DMA_COUNT, 5, 1); put('l', MOVING, 5, 1);
  putn('l', DMA_IN, 1); putn('l', DMA_ON, 1); a.set(DMA_GO, 1).op('rts').store('l', 0, 1).pool();
  begin('read_dma', 8);
  a.movi(1, 8); call('read'); call('bytes');
  a.two('mov', 0, 5); get('l', PARAMS + 8, 4); call('copies');
  putn('l', STATE, 2);
  a.movi(2, 0);
  end(8);
  begin('read_pio', 8);
  a.movi(0, 8); call('read');
  get('l', PARAMS + 8, 0); put('l', TO, 0, 1);
  putn('l', STATE, 2);
  a.movi(2, 0);
  end(8);
  begin('stream_dma', 8);
  a.b('bra', 'stream').movi(1, 8);
  begin('stream_pio', 8);
  a.movi(0, 8).label('stream'); call('read'); call('bytes');
  put('l', REMAIN, 0, 1);
  putn('l', STATE, 3);
  a.movi(2, 0);
  end(8);
  begin('reading', 8);
  a.label('reading0'); get('b', ALT, 0).byte('tst', 0x80).b('bf', 'reading9').byte('tst', 8).b('bt', 'reading1');
  get('l', BY_DMA, 1).two('tst', 1, 1).b('bf', 'reading9');
  // The sector that is there.
  get('l', TO, 8).two('mov', 8, 4).set(LEAST, 2).load('b', 2, 2).two('extub', 2, 2).set(MOST, 3).load('b', 3, 3).two('extub', 3, 3).one('shll8', 3).two('or', 3, 2);
  a.two('add', 2, 8); put('l', TO, 8, 0); a.set(RESULT + 8, 1).load('l', 1, 0).two('add', 2, 0).store('l', 0, 1).one('shlr', 2).set(DATA, 3);
  a.label('reading2').load('w', 3, 0).store('w', 0, 4).one('dt', 2).b('bfs', 'reading2').addi(2, 4).b('bra', 'reading0').op('nop');
  a.label('reading1'); get('l', BY_DMA, 1).two('tst', 1, 1).b('bt', 'reading3');
  putn('l', DMA_ON, 0); get('l', DMA_DONE, 0); put('l', RESULT + 8, 0, 1);
  a.label('reading3'); call('ended'); a.b('bra', 'reading8').op('nop').label('reading9').movi(2, 0).label('reading8');
  end(8);

  begin('tracks', 8);
  get('l', PARAMS, 8); get('l', PARAMS + 4, 4); call('table');
  end(8);
  // The table of the tracks of the disc's part R8, to R4.
  begin('table', 9, 10);
  a.two('mov', 4, 9).movi(0x14, 4); call('packet');
  a.set(PACKET, 1).two('mov', 8, 0).storeAt('b', 1, 1).movi(1, 0).storeAt('b', 3, 1).set(0x98, 0).storeAt('b', 4, 1);
  a.two('mov', 9, 4).set(408, 5); call('answered');
  a.two('mov', 0, 10).two('tst', 0, 0).b('bf', 'table2').movi(102, 2);
  a.label('table1').load('l', 9, 1).two('swapb', 1, 1).two('swapw', 1, 1).two('swapb', 1, 1).store('l', 1, 9).one('dt', 2).b('bfs', 'table1').addi(4, 9);
  a.label('table2').two('mov', 10, 0);
  end(9, 10);
  // Tracks to play: the sectors of the first's start and of the start of the one after the last.
  begin('play_tracks', 8, 9);
  get('b', SORT, 0).byte('and', 0xf0).set(0x80, 1).two('extub', 0, 0).two('cmpeq', 0, 1).one('movt', 8).set(SECTOR, 4); call('table');
  a.two('tst', 0, 0).b('bf', 'play_tracks9').set(0xffffff, 9);
  get('l', PARAMS, 0).addi(-1, 0).one('shll2', 0).set(SECTOR, 1).loadIndex('l', 1, 0).two('and', 9, 0); put('l', PARAMS, 0, 1);
  get('l', PARAMS + 4, 0).one('shll2', 0).set(SECTOR, 1).loadIndex('l', 1, 0).byte('cmpeq', -1).b('bf', 'play_tracks1'); get('l', SECTOR + 404, 0);
  a.label('play_tracks1').two('and', 9, 0); put('l', PARAMS + 4, 0, 1); call('play');
  a.label('play_tracks9');
  end(8, 9);
  begin('play');
  a.movi(0x20, 4); call('packet');
  a.set(PACKET, 1).movi(1, 0).storeAt('b', 1, 1); get('l', PARAMS + 8, 0).byte('and', 15).set(PACKET, 1).storeAt('b', 6, 1);
  a.set(PACKET + 2, 4); get('l', PARAMS, 5); call('three');
  a.set(PACKET + 8, 4); get('l', PARAMS + 4, 5); call('three'); call('plain');
  end();
  const seek = (name: string, code: number, how: number, place = false): void => {
    begin(name);
    a.movi(code, 4); call('packet');
    a.set(PACKET, 1).movi(how, 0).storeAt('b', 1, 1);
    if (place) { a.set(PACKET + 2, 4); get('l', PARAMS, 5); call('three'); }
    call('plain');
    end();
  };
  seek('pause', 0x21, 4);
  seek('release', 0x20, 7);
  seek('stop', 0x21, 3);
  seek('seek', 0x21, 1, true);
  // Whether the drive is ready; that the disc is new is told once, and not here.
  begin('init', 8);
  a.movi(3, 8).label('init1').movi(0, 4); call('packet'); call('plain');
  a.two('tst', 0, 0).b('bt', 'init2').one('dt', 8).b('bf', 'init1').label('init2');
  a.two('mov', 0, 8).two('tst', 8, 8).b('bf', 'init3'); putn('l', RESULT, 0); putn('l', RESULT + 4, 0);
  putn('l', PART, 0x2000); putn('l', PART + 4, 0x800); putn('l', PART + 8, 0x800);
  a.label('init3').two('mov', 8, 0);
  end(8);
  a.label('mode'); get('l', PARAMS, 1).movi(0, 0).store('l', 0, 1).set(0xb4, 0).storeAt('l', 4, 1, 0).movi(0x19, 0).storeAt('l', 8, 1, 0).movi(8, 0).storeAt('l', 12, 1, 0);
  a.movi(10, 0); put('l', RESULT + 8, 0, 1); a.op('rts').movi(0, 0);
  a.label('version'); get('l', PARAMS, 1).set('version_letters', 2).movi(28, 3).label('version1').loadPost('b', 2, 0).store('b', 0, 1).one('dt', 3).b('bfs', 'version1').addi(1, 1).op('rts').movi(0, 0).pool();
  begin('subcode');
  a.movi(0x40, 4); call('packet');
  a.set(PACKET, 1); get('l', PARAMS, 0).storeAt('b', 1, 1); get('l', PARAMS + 4, 0).storeAt('b', 4, 1).one('shlr8', 0).storeAt('b', 3, 1);
  get('l', PARAMS + 8, 4); get('l', PARAMS + 4, 5); call('answered');
  end();
  begin('session');
  a.movi(0x15, 4); call('packet');
  a.set(PACKET, 1); get('l', PARAMS, 0).storeAt('b', 2, 1).movi(6, 0).storeAt('b', 4, 1); get('l', PARAMS + 4, 4); a.movi(6, 5); call('answered');
  end();
  // The drive's state, the disc's kind and place, and the track, each to where a word of the command says.
  begin('stat', 8);
  a.movi(0x10, 4); call('packet');
  a.set(PACKET, 1).movi(10, 0).storeAt('b', 4, 1).set(ANSWER, 4).movi(10, 5); call('answered');
  a.two('tst', 0, 0).b('bf', 'stat9').set(PARAMS, 8).set(ANSWER, 1);
  const told = (next: string, give: () => void): void => { a.loadPost('l', 8, 2).two('tst', 2, 2).b('bt', next); give(); a.store('l', 0, 2).label(next); };
  told('stat1', () => a.loadAt('b', 0, 1).byte('and', 15));
  told('stat2', () => a.loadAt('b', 3, 1));
  told('stat3', () => a.loadAt('b', 5, 1).two('extub', 0, 3).loadAt('b', 6, 1).two('extub', 0, 0).one('shll8', 3).two('or', 0, 3).loadAt('b', 7, 1).two('extub', 0, 0).one('shll8', 3).two('or', 3, 0));
  told('stat4', () => a.loadAt('b', 4, 1));
  a.movi(0, 0).label('stat9');
  end(8);
  a.label('unknown').movi(5, 0); put('l', RESULT, 0, 1); a.op('rts').movi(1, 0).pool();
  const COMMANDS: Record<number, string> = {
    16: 'read_pio', 17: 'read_dma', 18: 'tracks', 19: 'tracks', 20: 'play_tracks', 21: 'play', 22: 'pause', 23: 'release', 24: 'init', 25: 'well', 27: 'seek',
    28: 'stream_dma', 29: 'well', 30: 'mode', 31: 'well', 33: 'stop', 34: 'subcode', 35: 'session', 36: 'stat', 37: 'stream_pio', 38: 'stream_dma', 39: 'stream_pio', 40: 'version',
  };
  a.label('commands').dcl(...Array.from({ length: 41 }, (_, i) => COMMANDS[i] ?? 'unknown'));

  // ----- the drive's other functions -----

  a.label('halts'); putn('l', DMA_ON, 0); a.set(DMA_GO, 1).store('l', 0, 1).movi(8, 0).set(STATUS, 1).store('b', 0, 1);
  putn('l', STATE, 0); a.set(ID, 1).store('l', 0, 1).set(LOCK, 1).op('rts').store('l', 0, 1).pool();
  begin('reset'); call('halts'); a.movi(0, 0); end();
  begin('abort'); get('l', ID, 0).two('cmpeq', 0, 4).b('bfs', 'abort9').movi(-1, 0); call('halts'); a.movi(0, 0).label('abort9'); end();
  a.label('state'); get('b', SORT, 0).two('mov', 0, 1).byte('and', 15).store('l', 0, 4).two('mov', 1, 0).byte('and', 0xf0).storeAt('l', 4, 4, 0).op('rts').movi(0, 0);
  a.label('part').set(PART, 1).loadPost('l', 4, 0).two('tst', 0, 0).movi(3, 2).b('bt', 'part2');
  a.label('part1').loadPost('l', 1, 0).store('l', 0, 4).one('dt', 2).b('bfs', 'part1').addi(4, 4).op('rts').movi(0, 0);
  a.label('part2').loadPost('l', 4, 0).store('l', 0, 1).one('dt', 2).b('bfs', 'part2').addi(4, 1).op('rts').movi(0, 0).pool();
  // The interrupt of a copy's end has come: R4 is told, with R5.
  a.label('dma_call').set(0x4000, 0).set(SYSTEM + 0x100, 1).store('l', 0, 1).two('tst', 4, 4).b('bt', 'dma_call1'); get('l', DMA_GO, 0).byte('tst', 1).b('bf', 'dma_call1').two('mov', 4, 1).one('jmp', 1).two('mov', 5, 4);
  a.label('dma_call1').op('rts').movi(0, 0).pool();
  // Whether the stream R4 has the bytes that R5 asks for: then their place in R4, their count in R5, and T is 1.
  a.label('asks'); get('l', ID, 0).two('cmpeq', 0, 4).b('bf', 'asks9'); get('l', STATE, 0).byte('cmpeq', 3).b('bf', 'asks9').loadPost('l', 5, 4).load('l', 5, 5);
  a.set(REMAIN, 1).load('l', 1, 0).two('cmphs', 5, 0).b('bf', 'asks9').two('sub', 5, 0).store('l', 0, 1).set(RESULT + 8, 1).load('l', 1, 0).two('add', 5, 0).store('l', 0, 1).op('rts').op('sett');
  a.label('asks9').op('rts').op('clrt').pool();
  begin('dma_go'); call('asks'); a.b('bfs', 'dma_go9').movi(-1, 0); call('copies'); putn('l', STATE, 4); a.movi(0, 0).label('dma_go9'); end();
  a.label('dma_left'); get('l', ID, 0).two('cmpeq', 0, 4).b('bfs', 'dma_left9').movi(-1, 0); get('l', DMA_GO, 0).byte('tst', 1).movi(0, 0).b('bt', 'dma_left1');
  get('l', MOVING, 0); get('l', DMA_DONE, 1).two('sub', 1, 0).label('dma_left1').store('l', 0, 5).movi(0, 0).label('dma_left9').op('rts').op('nop').pool();
  a.label('pio_call').set(PIO_CALL, 1).store('l', 4, 1).storeAt('l', 4, 1, 5).op('rts').movi(0, 0);
  begin('pio_go'); call('asks'); a.b('bfs', 'pio_go9').movi(-1, 0).set(DATA, 3).set(ALT, 1);
  a.label('pio_go1').one('cmppl', 5).b('bf', 'pio_go2').load('b', 1, 0).byte('tst', 8).b('bt', 'pio_go1').load('w', 3, 0).store('w', 0, 4).addi(2, 4).b('bra', 'pio_go1').addi(-2, 5);
  a.label('pio_go2').set(PIO_CALL, 1).load('l', 1, 0).two('tst', 0, 0).b('bt', 'pio_go3').loadAt('l', 4, 1, 4).one('jsr', 0).op('nop').label('pio_go3').movi(0, 0).label('pio_go9'); end();
  a.label('pio_left').movi(0, 0).op('rts').store('l', 0, 5).pool();

  // ----- tables -----

  if (a.here % 4) a.op('nop');
  a.label('parts').dcl(...SETTINGS.flat());
  a.label('places').dcl(0x08, 0x40, 0x44, 0xa0, 0xa8, 0xc8, 0xcc, 0xd0, 0xd4, 0xd8, 0xdc, 0xe0, 0xe8, 0xec, 0xf0);
  const modes = (blank: number, load: number, vblank: number, width: number, control: number, x: number, y: number): number[] =>
    [0, 0xc0bebc, control === 0x100 ? 0x800000 : 0, 0x20, 0x15d1c951, 0x03450000, 0x00150208, control, blank, load, vblank, width, 0x160000, x, y];
  a.label('television').dcl(...modes(0x007e0345, 0x020c0359, 0x00240204, 0x07d6c63f, 0x150, 0xa4, 0x120012));
  a.label('television_50').dcl(...modes(0x008d034b, 0x0270035f, 0x002c026c, 0x07d6a53f, 0x190, 0xae, 0x2e002d));
  a.label('computer').dcl(...modes(0x007e0345, 0x020c0359, 0x00280208, 0x03f1933f, 0x100, 0xa8, 0x280028));
  a.label('block_0').dcb(...settingsBlock(0));
  a.label('block_1').dcb(...settingsBlock(1));
  a.label('one_block').dcb(0x7f, 0xff);
  a.label('part_head').dcb(...letters('KATANA_FLASH____'));
  a.label('head_letters').dcb(...letters('SEGA SEGAKATANA '));
  a.label('version_letters').dcb(...letters('GDC Version 1.10 1999-03-31'), 2);
  a.label('no_disc').dcb(...letters('Please insert a disc.'), 0);
  a.label('no_program').dcb(...letters('No Dreamcast program on this disc.'), 0, 0);
  return a.bytes();
}

export function startRom(archive: Uint8Array): Uint8Array {
  const rom = new Uint8Array(SIZE);
  rom.set(program());
  const font = shinonome(archive);
  const [latin, kana, kanji] = [font('shnm6x12a'), font('shnm6x12r'), font('shnmk12')];
  const put = (at: number, rows: number[], bits: number): void => rows.forEach((r, y) => {
    for (let x = 0; x < bits; x++) if ((r >>> (31 - x)) & 1) rom[at + ((y * bits + x) >> 3)] |= 0x80 >> ((y * bits + x) & 7);
  });
  // 288 characters of 12 x 24: the line above, those of ASCII, the yen's sign, those of ISO 8859-1 from A0 on, and those of JIS X 0201 there.
  const small = (n: number, from: Font, code: number): void => {
    const g = from.glyph(code);
    if (g) put(FONT + n * 36, tall(wide(g.rows, 6, 2)), 12);
  };
  small(0, latin, 0xaf);
  for (let c = 0x21; c < 0x7f; c++) small(c - 0x20, latin, c);
  small(95, latin, 0xa5);
  for (let i = 0; i < 96; i++) small(96 + i, latin, 0xa0 + i);
  for (let i = 0; i < 64; i++) small(192 + i, kana, 0xa0 + i);
  // Those of 24 x 24: JIS X 0208's rows 1 to 7 and 16 to 84.
  for (let row = 1; row <= 84; row++) {
    if (row > 7 && row < 16) continue;
    for (let cell = 1; cell <= 94; cell++) {
      const g = kanji.glyph(((row + 32) << 8) | (cell + 32));
      if (g) put(FONT + 288 * 36 + (((row > 7 ? row - 8 : row) - 1) * 94 + cell - 1) * 72, tall(wide(g.rows, 12, 2)), 24);
    }
  }
  return rom;
}
