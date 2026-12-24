// UGM's own start-up ROM for the Neo Geo CD (machines/neo-geo/cd.ugm), under UGM's licence, for a person who has none of SNK's: UGM's
// for the home console (checks/neo-geo-start-rom.ts) with what a program from a disc needs. Like that one it is written from the
// descriptions in the NeoGeo Development Wiki (https://wiki.neogeodev.org, which its authors put in the public domain; pages IPL file,
// PRG, FIX, SPR, Z80, PCM, PAT and OBJ file, CDDA, BIOSF LOADFILE, UPLOAD, CDDACMD and VIDEOEN, 68k interrupts), and holds nothing of SNK's.
//
// What it does: it reads IPL.TXT from the disc, loads the files that this names, each into the RAM that the end of its name says,
// and starts the program as the home console's does a cartridge. The screen is dark blue, and a lighter blue rises in it as the
// files come. Without a disc that has these files it stays dark blue, and the ROM looks again and again. The calls are UPLOAD,
// LOADFILE and LOADFILEX (which are the same here: the picture stays as it is), CDDACMD, VIDEOEN, CDPLAYER, which starts the disc
// anew, and RESETGAME, which starts the program anew. SYSTEM_IO also looks for the commands for the disc's sound that the
// program of the Z80 leaves. Beyond the wiki: a command is taken when two looks in a row have found it, and then taken away.
//
// It tells the copying circuit's programs by their first words alone, which is all that UGM's unit knows of them, so it does not run
// on a real Neo Geo CD. It does not look for copy protection, of which it knows nothing.
//
// checks/neo-geo-cd-disc.ts starts UGM's disc with it.

import { abs, an, Asm68k, d, disp, imm, ind, post, pre } from './asm68k.ts';
import { LSPC, PALETTES, WATCHDOG } from './neo-geo-cartridge.ts';
import { BIOS, CALL, neoGeoStartRom } from './neo-geo-start-rom.ts';

// The variables and the calls that programs know, by the wiki's names.
export const CD = { UPZONE: 0x10feda, UPBANK: 0x10fedb, UPDEST: 0x10fef4, UPSRC: 0x10fef8, UPSIZE: 0x10fefc, READY: 0x10f6d9 } as const;
export const CD_CALL = {
  UPLOAD: 0xc00546, LOADFILE: 0xc00552, CDPLAYER: 0xc0055e, LOADFILEX: 0xc00564, CDDACMD: 0xc0056a, VIDEOEN: 0xc00570, SETCDDMODE: 0xc0057c, RESETGAME: 0xc00582,
} as const;
// What a program's vectors 21 to 23 have.
export const DISC_VECTORS = [0xc004f2, 0xc004ec, 0xc004e6];
// The parts of the RAM, which the ends of the files' names say.
export const ZONE = { PRG: 0, FIX: 1, SPR: 2, Z80: 3, PCM: 4, PAT: 5, PALETTES: 6, OBJ: 7 } as const;

const UNIT = 0xff0000;
const STACK = 0x10f300;
const BUFFER = 0x10f300; // a sector's 2,048 bytes; CARD's copy of the card uses it too, and READY lies in it
const LINES = 0x10e000; // IPL.TXT, and after it what it says: for each file its first sector, its bytes, its place, its zone and its bank
const FILES = 0x10e800;
const MOST = 32; // files that IPL.TXT can name

// This ROM's own variables.
let next = 0x10fc00;
const variable = (bytes: number): number => { const at = next; next += bytes; return at; };
const V = {
  COMMAND: variable(10), ANSWER: variable(10), // the digits of the drive's next command and of its last answer
  ORDER: variable(10), // a command that goes before all others while ORDERED is not 0
  ORDERED: variable(1),
  ARRIVED: variable(1), // a sector has come
  BUSY: variable(1), // the buffer is in use, or the RAM of the Z80
  READING: variable(1), // the drive goes on to the next sector by itself
  // The disc's sound.
  MODE: variable(1), // 0 none, 1 a track again and again, 2 once; bit 7: it pauses
  STEP: variable(1), // what is asked before a track is played: 1 where it begins, 2 where the next one does, 3 where the disc ends
  TRACK: variable(1),
  LAST: variable(1), // the disc's last track
  SKIP: variable(1), // so many answers are older than the last command
  AREA: variable(1), // what the unit's register 0105 has
  ZONE: variable(1), BANK: variable(1), // in one word
  FROM_CHIP: variable(2), // not 0: data come from the LC8951, otherwise from SOURCE
  WANTED: variable(2), // the program's command for the sound: 0 none
  SEEN: variable(2), // the one that the Z80's program had left at the last look
  OFFSET: variable(2), // of the places that a PAT file has
  BEGIN: variable(4), // of the track: minutes, seconds and frames in BCD
  END: variable(4), // where the drive is told what comes after the track, in frames
  SECTOR: variable(4), // the next one to read
  LEFT: variable(4), // the bytes of the file that are still to come
  DEST: variable(4), SOURCE: variable(4),
  STREAM_END: variable(4),
  ROOT: variable(4), ROOT_SIZE: variable(4), // the disc's directory
  DONE: variable(4), TOTAL: variable(4), // sectors, while the disc's program is loaded
};

const LEAD = 2; // so many frames before the track's end the drive says where it is for the last time
const DARK = 0x0004;
const LIGHT = 0x027b;
const [d0, d1, d2, d3, d4, d5, d6, d7] = [0, 1, 2, 3, 4, 5, 6, 7].map(d);
const text = (s: string): number => [...s].reduce((v, c) => ((v << 8) | c.charCodeAt(0)) >>> 0, 0);

const unitWrite = (a: Asm68k, at: number, v: number): void => { a.move('b', imm(v), abs(UNIT + at)); };
const chip = (a: Asm68k, register: number, ...values: number[]): void => { for (const [at, v] of [[0x101, register], ...values.map((x) => [0x103, x])]) unitWrite(a, at, v); };
const set = (a: Asm68k, at: number, v: number): void => { if (v === 0) a.clr('b', abs(at)); else a.move('b', imm(v), abs(at)); };
const kick = (a: Asm68k): void => { a.move('b', d0, abs(WATCHDOG)); };
// The zones, by their RAM: the register 0105 for it, the offsets of the registers that take it from its chip and give it back, and whether bits 7..0 of a word alone
// reach it.
const RAMS: [zone: number, area: number, take: number, bytes: boolean][] = [[ZONE.FIX, 5, 9, true], [ZONE.SPR, 0, 1, false], [ZONE.Z80, 4, 7, true], [ZONE.PCM, 1, 3, true]];
const takes = (a: Asm68k, area: number, take: number): void => { set(a, V.AREA, area); unitWrite(a, 0x105, area); unitWrite(a, 0x120 + take, 1); };

// Before the program at 0x100 is looked at: the disc is read.
function load(a: Asm68k): void {
  a.label('disc').move('w', imm(0x2700), d0).moveToSr(d0).lea(abs(STACK), 7);
  kick(a);
  a.lea(abs(V.COMMAND), 0).moveq(((next - V.COMMAND + 3) >> 2) - 1, 1).label('disc_clear').clr('l', post(0)).db('f', 1, 'disc_clear');
  unitWrite(a, 0x16d, 0);
  for (const at of [0x111, 0x115, 0x119, 0x181]) unitWrite(a, at, 1);
  unitWrite(a, 0x183, 0);
  unitWrite(a, 0x127, 1);
  a.move('w', imm(0x50), abs(UNIT + 2)).move('b', imm(0x38), abs(UNIT + 0x0f));
  chip(a, 1, 0x22);
  chip(a, 8, 0, 0);
  chip(a, 10, 0x84, 0);
  set(a, V.BUSY, 1);
  a.moveq(3, 0).move('b', abs(UNIT + 0x11c), d1).not('b', d1).and('b', d1, 0).move('b', d0, abs(BIOS.COUNTRY_CODE));
  a.move('w', imm(DARK), abs(PALETTES + 0x1ffe)).move('w', imm(0x4050), abs(LSPC + 6));
  a.moveToSr(imm(0x2000)).moveq(0, 0).b('sr', 'rises');

  // Which is the last track? 0 while there is no disc.
  a.label('disc_ask').lea(abs(V.ORDER), 0).move('l', imm(0x02000004), post(0)).clr('l', post(0)).clr('w', ind(0));
  set(a, V.ORDERED, 1);
  a.move('w', imm(0xffff), d1).label('disc_wait');
  kick(a);
  a.cmpi('b', 4, abs(V.ANSWER + 1)).b('ne', 'disc_none').moveq(0, 0).move('b', abs(V.ANSWER + 4), d0).lsl('w', 4, 0).or('b', abs(V.ANSWER + 5), 0).b('ne', 'disc_there');
  a.label('disc_none').db('f', 1, 'disc_wait').b('ra', 'disc_ask');
  a.label('disc_there').move('b', d0, abs(V.LAST));

  // Sector 16 says where the directory is.
  a.move('l', imm(16), abs(V.SECTOR)).b('sr', 'fetch');
  a.cmpi('l', 0x01434430, abs(BUFFER)).b('ne', 'none').cmpi('w', 0x3031, abs(BUFFER + 4)).b('ne', 'none');
  a.move('l', abs(BUFFER + 156 + 6), abs(V.ROOT)).move('l', abs(BUFFER + 156 + 14), abs(V.ROOT_SIZE));
  a.lea(abs('ipl_name'), 0).b('sr', 'look_up').b('ne', 'none');
  a.cmpi('l', FILES - LINES - 2, abs(V.LEFT)).b('cc', 'none').move('l', abs(V.LEFT), d7);
  set(a, V.ZONE, ZONE.PRG);
  a.clr('b', abs(V.BANK)).move('l', imm(LINES), abs(V.DEST)).b('sr', 'file').lea(abs(LINES), 2).move('l', an(2), an(0)).adda(d7, 0).move('b', imm(0x1a), ind(0));

  // Each of its lines: NAME.EXT,bank,place
  a.lea(abs(FILES), 3).moveq(0, 7);
  a.label('line').move('b', ind(2), d0).cmpi('b', 0x1a, d0).b('eq', 'lines_end').cmpi('b', 0x21, d0).b('cc', 'line_name').addq('l', 1, an(2)).b('ra', 'line');
  a.label('line_name').cmpi('w', MOST, d7).b('eq', 'lines_end').addq('w', 1, d7).move('l', an(2), an(0)).b('sr', 'zone').move('b', d0, disp(12, 3)).b('sr', 'look_up').b('ne', 'none');
  a.move('l', abs(V.SECTOR), post(3)).move('l', abs(V.LEFT), d0).move('l', d0, post(3)).addi('l', 2047, d0).lsr('l', 8, 0).lsr('l', 3, 0).b('sr', 'grows');
  a.label('line_comma').move('b', post(2), d0).cmpi('b', 0x1a, d0).b('eq', 'none').cmpi('b', 0x2c, d0).b('ne', 'line_comma');
  a.move('b', post(2), d1).andi('b', 15, d1).addq('l', 1, an(2)).moveq(0, 2);
  a.label('line_digit').move('b', ind(2), d0).cmpi('b', 0x30, d0).b('cs', 'line_end').addq('l', 1, an(2)).b('sr', 'capital').cmpi('b', 0x3a, d0).b('cs', 'line_low').subq('b', 7, d0);
  a.label('line_low').andi('l', 15, d0).lsl('l', 4, 2).or('l', d0, 2).b('ra', 'line_digit');
  a.label('line_end').move('l', d2, post(3)).addq('l', 1, an(3)).move('b', d1, post(3)).addq('l', 2, an(3)).b('ra', 'line');
  a.label('grows').add('l', abs(V.TOTAL), 0).move('l', d0, abs(V.TOTAL)).rts();

  a.label('lines_end').lea(abs(FILES), 3).tst('w', d7).b('eq', 'none').subq('w', 1, d7);
  a.label('each').move('l', post(3), d0).cmp('l', abs(V.SECTOR), 0).b('eq', 'each_goes_on').clr('b', abs(V.READING)).label('each_goes_on').move('l', d0, abs(V.SECTOR)).move('l', post(3), abs(V.LEFT)).move('l', post(3), abs(V.DEST)).move('w', post(3), abs(V.ZONE)).addq('l', 2, an(3));
  a.b('sr', 'file').db('f', 7, 'each').b('sr', 'rests');

  a.move('w', imm(0x2700), d0).moveToSr(d0);
  a.lea(abs(LINES), 0).move('w', imm(((FILES - LINES + 16 * MOST) >> 2) - 1), d1).label('lines_clear').clr('l', post(0)).db('f', 1, 'lines_clear');
  a.clr('l', abs(V.TOTAL)).clr('w', abs(PALETTES + 0x1ffe)).move('w', imm(0x4000), abs(LSPC + 6)).move('w', imm(7), abs(LSPC + 12));
  for (const at of [0x111, 0x115]) unitWrite(a, at, 0);
  unitWrite(a, 0x16d, 0xff);
  a.b('sr', 'at_rest');
}

function code(a: Asm68k): void {
  a.label('ipl_name').dcb([...'IPL.TXT'].map((c) => c.charCodeAt(0)));

  // ----- the interrupts -----
  a.label('blank').move('w', imm(4), abs(LSPC + 12)).move('w', imm(DARK), abs(PALETTES + 0x1ffe)).rte();
  a.label('timer').move('w', imm(2), abs(LSPC + 12)).move('w', imm(LIGHT), abs(PALETTES + 0x1ffe)).rte();
  a.label('sector_came');
  set(a, V.ARRIVED, 1);
  unitWrite(a, 0x0f, 0x20);
  a.rte();
  a.label('spare');
  unitWrite(a, 0x0f, 0x08);
  a.rte();

  // The drive's, 75 times a second: a command goes to it, and its answer to the one before comes.
  a.label('drive').push();
  unitWrite(a, 0x0f, 0x10);
  a.lea(abs(V.COMMAND), 0).lea(abs(V.ANSWER), 1).lea(abs(UNIT), 4);
  a.tst('b', abs(V.ORDERED)).b('eq', 'drive_sum').lea(abs(V.ORDER), 2).moveq(8, 1).label('drive_order').move('b', post(2), post(0)).db('f', 1, 'drive_order');
  a.clr('b', abs(V.ORDERED)).lea(abs(V.COMMAND), 0);
  a.label('drive_sum').moveq(8, 1).moveq(10, 0).label('drive_add').sub('b', post(0), 0).db('f', 1, 'drive_add').andi('b', 15, d0).move('b', d0, ind(0));
  a.lea(abs(V.COMMAND), 0).moveq(9, 1).moveq(0, 2);
  a.label('drive_digit').move('b', post(0), disp(0x163, 4)).move('b', disp(0x161, 4), d0).andi('b', 15, d0).add('b', d0, 2).move('b', d0, post(1));
  a.move('b', imm(2), disp(0x165, 4)).move('b', imm(3), disp(0x165, 4)).db('f', 1, 'drive_digit');
  // An answer whose sum is wrong: the same command once more.
  a.andi('b', 15, d2).cmpi('b', 10, d2).b('ne', 'drive_end');
  a.lea(abs(V.COMMAND), 0).clr('l', post(0)).clr('l', post(0)).clr('w', ind(0)).b('sr', 'music');
  a.tst('b', abs(V.BUSY)).b('ne', 'drive_end').moveq(0, 0).tst('w', abs(V.WANTED)).b('ne', 'drive_ready').tst('b', abs(V.STEP)).b('ne', 'drive_ready').moveq(-1, 0);
  a.label('drive_ready').move('b', d0, abs(CD.READY));
  a.label('drive_end').pop().rte();

  // ----- the disc's sound: what the drive is told next -----
  a.label('music').move('b', abs(V.STEP), d0).b('ne', 'music_step').move('w', abs(V.WANTED), d1).b('ne', 'music_wanted');
  a.move('b', abs(V.MODE), d2).b('eq', 'music_none').b('mi', 'music_none');
  a.tst('b', abs(V.SKIP)).b('eq', 'music_where').subq('b', 1, abs(V.SKIP)).b('ra', 'music_look');
  a.label('music_where').tst('b', abs(V.ANSWER + 1)).b('ne', 'music_look').b('sr', 'answered').b('sr', 'frames').cmp('l', abs(V.END), 0).b('cs', 'music_look');
  a.cmpi('b', 2, d2).b('ne', 'music_play').clr('b', abs(V.MODE)).move('b', imm(6), abs(V.COMMAND)).rts();
  a.label('music_look').move('b', imm(2), abs(V.COMMAND)); // digit 3 is 0: where is it?
  a.label('music_none').rts();
  a.label('music_wanted').clr('w', abs(V.WANTED)).move('w', d1, d0).lsr('w', 8, 0).andi('b', 3, d0);
  a.btst(1, d0).b('ne', 'music_stays').addq('b', 1, d0).tst('b', d1).b('eq', 'music_none').cmp('b', abs(V.LAST), 1).b('hi', 'music_none');
  a.move('b', d0, abs(V.MODE)).move('b', d1, abs(V.TRACK));
  set(a, V.STEP, 1);
  a.b('ra', 'ask_track');
  a.label('music_stays').tst('b', abs(V.MODE)).b('eq', 'music_none').btst(0, d0).b('ne', 'music_on');
  a.bset(7, abs(V.MODE)).move('b', imm(6), abs(V.COMMAND)).rts();
  a.label('music_on').bclr(7, abs(V.MODE)).move('b', imm(7), abs(V.COMMAND));
  set(a, V.SKIP, 2);
  a.rts();
  a.label('music_step').move('b', abs(V.TRACK), d1).cmpi('b', 2, d0).b('eq', 'step_next').b('hi', 'step_disc');
  // Where the track begins.
  a.b('sr', 'answers').b('ne', 'ask_track').b('sr', 'answered').btst(7, d0).b('ne', 'step_none').move('l', d0, abs(V.BEGIN));
  a.cmp('b', abs(V.LAST), 1).b('eq', 'ask_disc').b('sr', 'track_after');
  set(a, V.STEP, 2);
  a.b('ra', 'ask_track');
  a.label('step_none').clr('b', abs(V.STEP)).clr('b', abs(V.MODE)).rts();
  a.label('step_next').b('sr', 'track_after').b('sr', 'answers').b('ne', 'ask_track');
  a.label('step_play').b('sr', 'answered').andi('l', 0xffffff7f, d0).b('sr', 'frames').subq('l', LEAD, d0).move('l', d0, abs(V.END)).clr('b', abs(V.STEP));
  a.label('music_play').move('l', abs(V.BEGIN), d0).lea(abs(V.COMMAND), 0).move('b', imm(3), post(0)).b('sr', 'digits');
  set(a, V.SKIP, 2);
  a.rts();
  a.label('step_disc').cmpi('b', 3, abs(V.ANSWER + 1)).b('eq', 'step_play');
  a.label('ask_disc');
  set(a, V.STEP, 3);
  a.move('b', imm(2), abs(V.COMMAND)).move('b', imm(3), abs(V.COMMAND + 3)).rts();
  a.label('ask_track').move('b', imm(2), abs(V.COMMAND)).move('b', imm(5), abs(V.COMMAND + 3)).move('b', d1, d0).andi('b', 15, d0).move('b', d0, abs(V.COMMAND + 5));
  a.lsr('b', 4, 1).move('b', d1, abs(V.COMMAND + 4)).rts();
  a.label('track_after').addq('b', 1, d1).move('b', d1, d0).andi('b', 15, d0).cmpi('b', 10, d0).b('ne', 'track_is').addq('b', 6, d1).label('track_is').rts();
  // Z: the answer is where the track D1 begins.
  a.label('answers').move('b', d1, d0).andi('b', 15, d0).cmp('b', abs(V.ANSWER + 8), 0).b('ne', 'answers_end').cmpi('b', 5, abs(V.ANSWER + 1)).label('answers_end').rts();
  // The answer's six digits, in D0, and those of D0, from A0 + 1 on: into the bytes of a command.
  a.label('answered').lea(abs(V.ANSWER + 2), 0).moveq(0, 0).moveq(5, 3).label('answered_1').lsl('l', 4, 0).or('b', post(0), 0).db('f', 3, 'answered_1').rts();
  // What D0 has, minutes, seconds and frames in BCD, as frames.
  a.label('frames').move('l', d0, d5).swap(0).b('sr', 'plain').mulu(imm(60), 0).move('l', d0, d6).move('l', d5, d0).lsr('l', 8, 0).b('sr', 'plain').add('l', d0, 6).mulu(imm(75), 6);
  a.move('l', d5, d0).b('sr', 'plain').add('l', d6, 0).rts();
  a.label('plain').andi('l', 0xff, d0).move('w', d0, d3).lsr('w', 4, 3).mulu(imm(6), 3).sub('w', d3, 0).rts();
  a.label('digits').lea(disp(7, 0), 0).moveq(5, 3).label('digits_1').move('b', d0, d4).andi('b', 15, d4).move('b', d4, pre(0)).lsr('l', 4, 0).db('f', 3, 'digits_1').rts();

  // ----- sectors -----

  // The minutes, seconds and frames, in BCD, of the sector D0.
  a.label('time').addi('l', 150, d0).divu(imm(75), 0).move('l', d0, d1).swap(1).b('sr', 'bcd').move('w', d1, d2).andi('l', 0xffff, d0).divu(imm(60), 0);
  a.move('l', d0, d1).swap(1).b('sr', 'bcd').lsl('w', 8, 1).or('w', d1, 2).move('w', d0, d1).b('sr', 'bcd').swap(1).move('w', d2, d1).move('l', d1, d0).rts();
  a.label('bcd').andi('l', 0xffff, d1).divu(imm(10), 1).move('w', d1, d3).lsl('w', 4, 3).swap(1).or('w', d3, 1).rts();

  // Waits for SECTOR, after which it names the next one, and has the LC8951 send its 2,048 bytes. Without it after four tries: `none`.
  a.label('sector').push().move('l', abs(V.SECTOR), d0).b('sr', 'time').move('l', d0, d5).moveq(4, 6);
  a.tst('b', abs(V.READING)).b('ne', 'sector_waits');
  a.label('sector_order').subq('b', 1, d6).b('mi', 'none').lea(abs(V.ORDER), 0).move('b', imm(3), post(0)).move('l', d5, d0).b('sr', 'digits').clr('b', abs(V.ORDER + 8)); // digit 1 stays 0
  set(a, V.ORDERED, 1);
  set(a, V.READING, 1);
  a.label('sector_waits').moveq(3, 2).move('l', imm(250000), d3);
  a.label('sector_wait');
  kick(a);
  a.tst('b', abs(V.ARRIVED)).b('ne', 'sector_look').subq('l', 1, d3).b('ne', 'sector_wait').b('ra', 'sector_order');
  a.label('sector_look').clr('b', abs(V.ARRIVED));
  unitWrite(a, 0x101, 4);
  a.moveq(0, 0).move('b', abs(UNIT + 0x103), d0).swap(0).move('b', abs(UNIT + 0x103), d0).lsl('w', 8, 0).move('b', abs(UNIT + 0x103), d0);
  a.cmp('l', d5, 0).b('eq', 'sector_is').b('cs', 'sector_wait').subq('b', 1, d2).b('ne', 'sector_wait').b('ra', 'sector_order'); // later ones can come until the drive has the command
  a.label('sector_is').addq('l', 1, abs(V.SECTOR));
  chip(a, 1, 0x20, 0xff, 0x07);
  unitWrite(a, 0x101, 8);
  a.moveq(0, 0).move('b', abs(UNIT + 0x103), d0).moveq(0, 1).move('b', abs(UNIT + 0x103), d1).lsl('w', 8, 1).or('w', d1, 0).addq('w', 4, d0);
  unitWrite(a, 0x101, 4);
  a.move('b', d0, abs(UNIT + 0x103)).lsr('w', 8, 0).move('b', d0, abs(UNIT + 0x103));
  chip(a, 1, 0x22);
  chip(a, 6, 0);
  set(a, V.FROM_CHIP, 1);
  a.pop().rts();
  // A sector to the buffer.
  a.label('fetch').b('sr', 'sector').move('l', imm(BUFFER), abs(UNIT + 0x64)).move('l', imm(1024), abs(UNIT + 0x70)).move('w', imm(0xffc5), abs(UNIT + 0x7e));
  unitWrite(a, 0x61, 0x40);
  a.nop().rts();

  // ----- files -----

  // The letter or digit D0 as a capital.
  a.label('capital').cmpi('b', 0x61, d0).b('cs', 'capital_is').cmpi('b', 0x7b, d0).b('cc', 'capital_is').subi('b', 0x20, d0).label('capital_is').rts();
  // Finds the file whose name A0 has, up to a comma, a space or a 0, in the disc's directory: SECTOR and LEFT are then its first sector and its bytes, and Z is set.
  a.label('look_up').push().clr('b', abs(V.READING)).move('l', abs(V.ROOT), abs(V.SECTOR)).move('l', abs(V.ROOT_SIZE), d7);
  a.label('look_sector').b('sr', 'fetch').lea(abs(BUFFER), 1);
  a.label('look_entry').moveq(0, 6).move('b', ind(1), d6).b('eq', 'look_after').moveq(0, 5).move('b', disp(32, 1), d5).lea(disp(33, 1), 2).move('l', an(0), an(3));
  a.label('look_letter').moveq(0, 1).tst('b', d5).b('eq', 'look_its').move('b', post(2), d1).subq('b', 1, d5).cmpi('b', 0x3b, d1).b('ne', 'look_its').moveq(0, 1);
  a.label('look_its').move('b', post(3), d0).b('sr', 'capital').cmpi('b', 0x2c, d0).b('eq', 'look_stop').cmpi('b', 0x21, d0).b('cc', 'look_same').label('look_stop').moveq(0, 0);
  a.label('look_same').cmp('b', d1, 0).b('ne', 'look_other').tst('b', d0).b('ne', 'look_letter');
  a.move('l', disp(6, 1), abs(V.SECTOR)).move('l', disp(14, 1), abs(V.LEFT)).clr('b', abs(V.READING)).pop().moveq(0, 0).rts();
  a.label('look_other').adda(d6, 1).move('l', an(1), d0).cmpi('l', BUFFER + 2048, d0).b('cs', 'look_entry');
  a.label('look_after').subi('l', 2048, d7).b('eq', 'look_not').b('cc', 'look_sector').label('look_not').pop().moveq(1, 0).rts();

  // The zone D0 of the file whose name A0 has.
  a.label('zone').move('l', an(0), an(1)).label('zone_dot').move('b', post(1), d0).cmpi('b', 0x21, d0).b('cs', 'zone_program').cmpi('b', 0x2e, d0).b('ne', 'zone_dot');
  a.moveq(0, 1).moveq(2, 3).label('zone_letter').lsl('l', 8, 1).move('b', post(1), d0).b('sr', 'capital').move('b', d0, d1).db('f', 3, 'zone_letter');
  for (const name of ['FIX', 'SPR', 'Z80', 'PCM', 'PAT', 'OBJ'] as const) a.moveq(ZONE[name], 0).cmpi('l', text(name), d1).b('eq', 'zone_is');
  a.label('zone_program').moveq(ZONE.PRG, 0).label('zone_is').rts(); // PRG, and those that begin with A, which programs unpack

  // The file of LEFT bytes from SECTOR on goes to DEST of ZONE and BANK.
  a.label('file').push().tst('l', abs(V.LEFT)).b('eq', 'file_end').cmpi('b', ZONE.PAT, abs(V.ZONE)).b('eq', 'file_parts').cmpi('b', ZONE.OBJ, abs(V.ZONE)).b('eq', 'file_parts');
  a.label('file_sector').b('sr', 'sector').move('l', imm(2048), d7).cmp('l', abs(V.LEFT), 7).b('cs', 'file_whole').move('l', abs(V.LEFT), d7);
  a.label('file_whole').move('l', abs(V.LEFT), d0).sub('l', d7, 0).move('l', d0, abs(V.LEFT)).addq('l', 1, d7).bclr(0, d7).b('sr', 'copy').b('sr', 'more');
  a.tst('l', abs(V.LEFT)).b('ne', 'file_sector').b('ra', 'file_end');
  a.label('file_parts').lea(abs(BUFFER + 2048), 5).move('l', an(5), abs(V.STREAM_END)).b('sr', 'parts');
  a.label('file_end').pop().rts();
  a.label('more').tst('l', abs(V.TOTAL)).b('eq', 'more_end').addq('l', 1, abs(V.DONE)).move('l', abs(V.DONE), d0).cmp('l', abs(V.TOTAL), 0).b('hi', 'more_end');
  // The light part of the screen is as many of its 224 lines as D0 is of TOTAL. The timer runs from pixel 286 of line 240 to the start of a line.
  a.mulu(imm(224), 0).divu(abs(V.TOTAL + 2), 0);
  a.label('rises').moveq(0, 1).move('w', imm(263), d1).sub('w', d0, 1).mulu(imm(384), 1).addi('l', 384 - 286 + 7, d1).move('l', d1, abs(LSPC + 8)).label('more_end').rts();

  // D7 bytes, an even number, go to DEST of ZONE and BANK: from the LC8951, or from SOURCE.
  a.label('copy').push();
  a.label('copy_more').move('l', d7, d6).move('l', abs(V.DEST), d5).move('b', abs(V.ZONE), d4);
  for (const [zone] of RAMS) a.cmpi('b', zone, d4).b('eq', `copy_${zone}`);
  // The program's RAM, or the palettes.
  a.moveq(0, 0).move('b', abs(V.BANK), d0).lsl('w', 4, 0).swap(0).cmpi('b', ZONE.PALETTES, d4).b('ne', 'copy_plain').move('l', imm(PALETTES), d0);
  a.label('copy_plain').add('l', d5, 0).b('sr', 'copy_words').b('ra', 'copy_done');
  for (const [zone, area, take, bytes] of RAMS) {
    a.label(`copy_${zone}`).b('sr', 'bank').move('l', imm(0x100000), d0).sub('l', d5, 0);
    if (bytes) a.lsr('l', 1, 0);
    a.cmp('l', d6, 0).b('cc', `copy_all_${zone}`).move('l', d0, d6);
    a.label(`copy_all_${zone}`);
    takes(a, area, take);
    a.move('l', d5, d0).addi('l', 0xe00000, d0).b('sr', bytes ? 'copy_bytes' : 'copy_words');
    unitWrite(a, 0x140 + take, 1);
    if (bytes) a.add('l', d6, 5);
    if (zone !== RAMS.at(-1)![0]) a.b('ra', 'copy_done');
  }
  a.label('copy_done').add('l', d6, 5).move('l', d5, abs(V.DEST)).sub('l', d6, 7).b('ne', 'copy_more').pop().rts();
  // D5 within the bank that the unit is set to.
  a.label('bank').cmpi('l', 0x100000, d5).b('cs', 'bank_is').subi('l', 0x100000, d5).addq('b', 1, abs(V.BANK)).b('ra', 'bank');
  a.label('bank_is').move('b', abs(V.BANK), d0).move('b', d0, abs(UNIT + 0x1a1)).move('b', d0, abs(UNIT + 0x1a3)).rts();
  a.label('copy_bytes').move('l', imm(0xe2ddfc2d), d1).b('ra', 'copy_go');
  a.label('copy_words').move('l', imm(0xfe3dffc5), d1);
  a.label('copy_go').move('l', d6, d2).lsr('l', 1, 2).move('l', d2, abs(UNIT + 0x70)).tst('b', abs(V.FROM_CHIP)).b('ne', 'copy_starts');
  a.move('l', d0, abs(UNIT + 0x68)).move('l', abs(V.SOURCE), d0).move('l', d0, d2).add('l', d6, 2).move('l', d2, abs(V.SOURCE)).swap(1);
  a.label('copy_starts').move('l', d0, abs(UNIT + 0x64)).move('w', d1, abs(UNIT + 0x7e));
  unitWrite(a, 0x61, 0x40);
  a.nop().rts();

  // What a PAT or an OBJ file has goes where it says. A5: the next word of it.
  a.label('parts').cmpi('b', ZONE.OBJ, abs(V.ZONE)).b('eq', 'object');
  takes(a, 4, 7);
  a.moveq(0, 0).move('b', abs(V.BANK), d0).swap(0).lsl('l', 4, 0).or('l', abs(V.DEST), 0).lsr('l', 8, 0).move('w', d0, abs(V.OFFSET));
  a.label('patch').b('sr', 'word').tst('w', d0).b('eq', 'patch_end').moveq(0, 7).move('w', d0, d7);
  for (const [k, at] of [0, 5].entries()) {
    a.b('sr', 'word');
    if (k === 1) a.tst('w', d0).b('ne', 'patch_more').b('sr', 'word').b('ra', 'patch').label('patch_more');
    a.move('w', imm(at), d6).moveq(0, 5).b('sr', 'patch_word').b('sr', 'word').move('w', imm(at + 2), d6).moveq(1, 5).b('sr', 'patch_word');
  }
  a.b('ra', 'patch').label('patch_end');
  unitWrite(a, 0x147, 1);
  a.rts();
  a.label('patch_word').add('w', abs(V.OFFSET), 0).lsr('w', 1, 0).sub('w', d5, 0).add('w', d7, 6).andi('l', 0xffff, d6).lsl('l', 1, 6).lea(abs(0xe00001), 1).adda(d6, 1);
  a.move('b', d0, ind(1)).lsr('w', 8, 0).move('b', d0, disp(2, 1)).rts();
  a.label('object').move('l', abs(V.DEST), d5).b('sr', 'bank');
  takes(a, 0, 1);
  a.lea(abs(0xe00000), 1).adda(d5, 1).b('sr', 'long').move('l', d0, d7).b('eq', 'object_end');
  a.label('object_long').b('sr', 'long').move('l', d0, post(1)).b('ne', 'object_next').b('sr', 'long').move('l', d0, d6).b('eq', 'object_next');
  a.label('object_zeros').clr('l', post(1)).subq('l', 1, d6).b('ne', 'object_zeros');
  a.label('object_next').subq('l', 1, d7).b('cc', 'object_long');
  a.label('object_end').move('l', an(1), d0).subi('l', 0xe00000, d0).move('l', d0, abs(V.DEST));
  unitWrite(a, 0x141, 1);
  a.rts();
  a.label('long').b('sr', 'word').move('w', d0, d4).b('sr', 'word').swap(4).move('w', d0, d4).move('l', d4, d0).rts();
  a.label('word').move('l', an(5), d0).cmp('l', abs(V.STREAM_END), 0).b('ne', 'word_is').b('sr', 'fetch').b('sr', 'more').lea(abs(BUFFER), 5).label('word_is').move('w', post(5), d0).rts();

  // ----- calls -----

  // Files are to be read: the disc's sound ends. While they are, the picture's interrupt waits.
  a.label('reads').move('b', imm(1), abs(V.BUSY)).clr('w', abs(V.WANTED)).clr('b', abs(V.STEP)).clr('b', abs(V.MODE)).rts();
  // The drive pauses, and nothing is in the way of the disc's sound.
  a.label('rests').lea(abs(V.ORDER), 0).move('l', imm(0x06000000), post(0)).clr('l', post(0)).clr('b', ind(0));
  set(a, V.ORDERED, 1);
  a.label('rests_wait').tst('b', abs(V.ORDERED)).b('ne', 'rests_wait').rts();
  a.label('at_rest').clr('b', abs(V.BUSY)).move('b', imm(0xff), abs(CD.READY)).rts();

  a.label('load_files').moveFromSr(pre(7)).push().move('w', imm(0x2100), d0).moveToSr(d0).b('sr', 'reads');
  a.label('files_next').tst('b', ind(0)).b('eq', 'files_done').b('sr', 'zone').move('b', d0, abs(V.ZONE)).b('sr', 'look_up').b('ne', 'none');
  a.label('files_name').tst('b', post(0)).b('ne', 'files_name').move('b', post(0), abs(V.BANK)).move('l', an(0), d0).addq('l', 1, d0).bclr(0, d0).move('l', d0, an(0));
  a.move('l', post(0), abs(V.DEST)).b('sr', 'file').b('ra', 'files_next');
  a.label('files_done').b('sr', 'rests').b('sr', 'at_rest').pop().moveToSr(post(7)).rts();

  a.label('upload').push().move('b', imm(1), abs(V.BUSY)).clr('b', abs(V.FROM_CHIP));
  a.move('b', abs(CD.UPZONE), d0).andi('b', 0x0f, d0).cmpi('b', 8, d0).b('ne', 'upload_zone').moveq(ZONE.PRG, 0).label('upload_zone').move('b', d0, abs(V.ZONE)).move('b', abs(CD.UPBANK), abs(V.BANK));
  a.move('l', abs(CD.UPDEST), abs(V.DEST)).move('l', abs(CD.UPSRC), an(5)).move('l', an(5), abs(V.SOURCE)).clr('l', abs(V.STREAM_END));
  a.cmpi('b', ZONE.PAT, d0).b('eq', 'upload_parts').cmpi('b', ZONE.OBJ, d0).b('eq', 'upload_object');
  a.move('l', abs(CD.UPSIZE), d7).addq('l', 1, d7).bclr(0, d7).tst('l', d7).b('eq', 'upload_end').b('sr', 'copy');
  // The place after what was copied, counted from the bank that the program gave.
  a.moveq(0, 0).move('b', abs(V.BANK), d0).sub('b', abs(CD.UPBANK), 0).swap(0).lsl('l', 4, 0).add('l', abs(V.DEST), 0).move('l', d0, abs(CD.UPDEST)).b('ra', 'upload_end');
  a.label('upload_object').b('sr', 'parts').move('l', abs(V.DEST), abs(CD.UPDEST)).b('ra', 'upload_end');
  a.label('upload_parts').b('sr', 'parts').label('upload_end').b('sr', 'at_rest').pop().rts();

  a.label('sound_command').cmpi('w', 0x800, d0).b('cc', 'sound_end').clr('b', abs(CD.READY)).move('w', d0, abs(V.WANTED)).label('sound_end').rts();

  a.label('layers').push().moveq(0, 1).btst(2, d0).b('eq', 'layers_dark').moveq(1, 1).label('layers_dark').move('b', d1, abs(UNIT + 0x119)).not('b', d0);
  a.move('b', d0, d1).andi('b', 1, d1).move('b', d1, abs(UNIT + 0x115)).lsr('b', 1, 0).andi('b', 1, d0).move('b', d0, abs(UNIT + 0x111)).pop().rts();

  a.label('program_anew').move('w', imm(0x2700), d0).moveToSr(d0).lea(abs(STACK), 7).b('ra', 'cartridge');

  a.label('disc_card').move('b', imm(1), abs(V.BUSY)).b('sr', 'card').b('ra', 'at_rest');
  a.label('disc_card_error').move('b', imm(1), abs(V.BUSY)).b('sr', 'card_error').b('ra', 'at_rest');

  // SYSTEM_IO, and before it the command for the disc's sound that the Z80's program has left: its byte, and after it the track's.
  a.label('disc_io').tst('b', abs(V.BUSY)).b('ne', 'io').moveq(0, 0).move('w', imm(0xfef8), d0);
  a.move('b', abs(0x107), d1).andi('b', 0x7f, d1).cmpi('b', 2, d1).b('cs', 'left_there').move('w', abs(0x13a), d1).b('eq', 'io').cmpi('w', 0xffff, d1).b('eq', 'left_there').move('w', d1, d0);
  a.label('left_there').lsl('l', 1, 0).lea(abs(0xe00001), 0).adda(d0, 0);
  unitWrite(a, 0x105, 4);
  unitWrite(a, 0x127, 1);
  a.move('b', ind(0), d1).lsl('w', 8, 1).move('b', disp(2, 0), d1).cmpi('w', 0x800, d1).b('cs', 'left_command').moveq(0, 1);
  a.label('left_command').tst('w', d1).b('eq', 'left_is').cmp('w', abs(V.SEEN), 1).b('ne', 'left_is').clr('b', ind(0)).clr('b', disp(2, 0)).move('w', d1, d0).b('sr', 'sound_command').moveq(0, 1);
  a.label('left_is').move('w', d1, abs(V.SEEN)).move('b', abs(V.AREA), abs(UNIT + 0x105));
  unitWrite(a, 0x147, 1);
  a.b('ra', 'io');
}

export const neoGeoCdStartRom = (): Uint8Array => neoGeoStartRom({
  size: 0x80000,
  last: 0xc006fc,
  vectors: { 21: 'sector_came', 22: 'drive', 23: 'spare', 25: 'timer', 26: 'blank' },
  calls: {
    0xc004e0: 'spare', [DISC_VECTORS[0]]: 'sector_came', [DISC_VECTORS[1]]: 'drive', [DISC_VECTORS[2]]: 'spare',
    [CALL.SYSTEM_IO]: 'disc_io', [CALL.CARD]: 'disc_card', [CALL.CARD_ERROR]: 'disc_card_error',
    [CD_CALL.UPLOAD]: 'upload', [CD_CALL.LOADFILE]: 'load_files', [CD_CALL.LOADFILEX]: 'load_files', [CD_CALL.CDPLAYER]: 'disc', [CD_CALL.CDDACMD]: 'sound_command',
    [CD_CALL.VIDEOEN]: 'layers', [CD_CALL.RESETGAME]: 'program_anew',
  },
  load,
  // Later the disc, or another one, may have a program.
  none: (a) => {
    a.label('none').move('w', imm(100), d1).label('none_wait').move('w', imm(0x2fff), d0).label('none_more');
    kick(a);
    a.db('f', 0, 'none_more').db('f', 1, 'none_wait').b('ra', 'disc');
  },
  // The Z80 has its RAM and starts, and the options are those of the console's region.
  options: (a) => {
    unitWrite(a, 0x183, 0);
    unitWrite(a, 0x147, 1);
    unitWrite(a, 0x183, 0xff);
    a.moveq(0, 0).move('b', abs(BIOS.COUNTRY_CODE), d0).lsl('w', 2, 0).lea(abs(0x116), 0).adda(d0, 0).move('l', ind(0), d1);
  },
  code,
});
