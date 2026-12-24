// UGM's own start-up ROM for the Neo Geo's home console (machines/neo-geo, root neogeo_aes), under UGM's licence, for a
// person who has none of SNK's: it starts a cartridge and gives it the calls that SNK's has at the same addresses. It is
// written from the descriptions of these in the NeoGeo Development Wiki (https://wiki.neogeodev.org, which its authors
// put in the public domain), and holds nothing of SNK's. It does not draw SNK's logo, and it does not look for the
// cartridge's "security code" of SNK's.
//
// What it does: it clears the memories, sets the cartridge's options to their defaults (those for the USA), tells the
// cartridge's sound program to start anew, and then has the cartridge set itself up (request 0), show its own logo
// if it has one (request 1), and run (request 2, again each time that it returns).
//
// Of the calls, SYSTEM_INT1, SYSTEM_INT2, SYSTEM_RETURN, SYSTEM_IO, CARD, FIX_CLEAR, LSP_1ST, MESS_OUT and
// CONTROLLER_SETUP do what the wiki says of a home console with two joysticks; CARD_ERROR formats the card where the
// error says that this helps, without asking; the calls about credits find enough of them; and HOW_TO_PLAY, which draws a
// screen from tiles of the cartridge, returns at once.
//
// checks/neo-geo-start-rom-calls.ts holds it to these descriptions with a cartridge of UGM's.

import { abs, an, Asm68k, d, disp, imm, ind, post, pre, type Ea, type Size } from './asm68k.ts';
import { latchAt, LSPC, PALETTES, RAM, sized, WATCHDOG } from './neo-geo-cartridge.ts';

// The variables that cartridges know, by the wiki's names.
export const BIOS = {
  SYSTEM_MODE: 0x10fd80, SYSRET_STATUS: 0x10fd81, MVS_FLAG: 0x10fd82, COUNTRY_CODE: 0x10fd83, GAME_DIP: 0x10fd84,
  P1: 0x10fd94, P2: 0x10fd9a, STATCURNT: 0x10fdac, STATCHANGE: 0x10fdad, USER_REQUEST: 0x10fdae, USER_MODE: 0x10fdaf,
  START_FLAG: 0x10fdb4, PLAYER_MOD1: 0x10fdb6, MESS_POINT: 0x10fdbe, MESS_BUSY: 0x10fdc2, CARD_COMMAND: 0x10fdc4, CARD_ANSWER: 0x10fdc6,
  CARD_START: 0x10fdc8, CARD_SIZE: 0x10fdcc, CARD_FCB: 0x10fdce, CARD_SUB: 0x10fdd0, STATCURNT_RAW: 0x10fedc, FRAME_COUNTER: 0x10fe88, MESS_BUFFER: 0x10ff00,
} as const;
export const CALL = {
  SYSTEM_INT1: 0xc00438, SYSTEM_INT2: 0xc0043e, SYSTEM_RETURN: 0xc00444, SYSTEM_IO: 0xc0044a, CREDIT_CHECK: 0xc00450, CREDIT_DOWN: 0xc00456,
  CARD: 0xc00468, CARD_ERROR: 0xc0046e, FIX_CLEAR: 0xc004c2, LSP_1ST: 0xc004c8, MESS_OUT: 0xc004ce, CONTROLLER_SETUP: 0xc004d4,
} as const;
// This ROM's own: the card's bytes while CARD works on them, and MESS_OUT's return addresses.
const COPY = 0x10f300;
const RETURNS = 0x10fb20;
const CARD_MEMORY = 0x800000;

const [d0, d1, d2, d3, d4, d5, d6, d7] = [0, 1, 2, 3, 4, 5, 6, 7].map(d);
const to = (n: number): Ea => an(n);

// What the start-up ROM of a console with a unit for discs has besides (checks/neo-geo-cd-start-rom.ts): its calls, each a label by its
// address, the last of which is at `last`; its interrupts, by their vectors; and its code: what it does before it looks for a
// program at 0x100, what comes where the home console finds none, and the rest.
export type DiscUnit = {
  calls: Record<number, string>; last: number; vectors: Record<number, string>; size: number;
  load: (a: Asm68k) => void; none: (a: Asm68k) => void; options: (a: Asm68k) => void; code: (a: Asm68k) => void;
};

export function neoGeoStartRom(unit?: DiscUnit): Uint8Array {
  const a = new Asm68k(0xc00000);
  const put = (size: Size, at: number, v: number): void => { a.move(size, imm(v), abs(at)); };
  const kick = (): void => { a.move('b', d0, abs(WATCHDOG)); };
  // Fills `count` words of video memory from `at` on with `v`.
  const fill = (label: string, at: number, count: number, v: number): void => {
    put('w', LSPC, at);
    a.move('w', imm(v), d0).move('w', imm(count - 1), d1);
    a.label(label).move('w', d0, abs(LSPC + 2)).db('f', 1, label);
  };

  a.dcl(0x0010f300, 'boot');
  for (let v = 2; v < 32; v++) a.dcl(unit ? unit.vectors[v] ?? 'stuck' : v === 25 ? 'int1' : v === 26 ? 'int2' : v === 27 ? 'int3' : 'stuck');
  a.org(0xc00400);
  a.dcw(0x0001); // a home console, for the USA
  const table: Record<number, string> = {
    [CALL.SYSTEM_INT1]: 'int1', [CALL.SYSTEM_INT2]: 'int2', [CALL.SYSTEM_RETURN]: 'return', [CALL.SYSTEM_IO]: 'io', [CALL.CARD]: 'card',
    [CALL.CARD_ERROR]: 'card_error', [CALL.FIX_CLEAR]: 'fix_clear', [CALL.LSP_1ST]: 'lsp_1st', [CALL.MESS_OUT]: 'mess_out', [CALL.CONTROLLER_SETUP]: 'controllers',
    ...unit?.calls,
  };
  while (a.here <= (unit?.last ?? 0xc004da)) a.jmp(abs(a.here < CALL.SYSTEM_INT1 ? 'boot' : table[a.here] ?? 'nothing'));
  a.label('nothing').rts();
  a.label('int3').move('w', imm(1), abs(LSPC + 12)).rte();
  a.label('stuck');
  kick();
  a.b('ra', 'stuck');

  // ----- starting -----
  a.label('boot').move('w', imm(0x2700), d0).moveToSr(d0).lea(abs(0x10f300), 7);
  kick();
  put('w', LSPC + 12, 7);
  put('w', LSPC + 6, 0x4000);
  // No shadow, the cartridge's vectors, the card locked, its data, the cartridge's tiles, the backup RAM locked, bank 0.
  for (const [k, v] of [[0, 0], [1, 1], [2, 1], [3, 0], [4, 1], [5, 1], [6, 0]] as const) a.move('b', d0, abs(latchAt(k, v)));
  a.lea(abs(RAM), 0).move('w', imm(0x3fff), d1).label('clear');
  a.clr('l', post(0));
  kick();
  a.db('f', 1, 'clear');
  for (const bank of [1, 0] as const) {
    a.move('b', d0, abs(latchAt(7, bank))).lea(abs(PALETTES), 0).move('w', imm(0x7ff), d1).label(`black${bank}`).clr('l', post(0));
    kick();
    a.db('f', 1, `black${bank}`);
  }
  a.b('sr', 'fix_clear').b('sr', 'lsp_1st').b('sr', 'controllers');
  put('l', BIOS.MESS_POINT, BIOS.MESS_BUFFER);
  put('b', BIOS.COUNTRY_CODE, 1);
  unit?.load(a);
  // Without a cartridge the screen is blue.
  a.cmpi('l', 0x4e454f2d, abs(0x100)).b('eq', 'cartridge');
  if (unit) unit.none(a);
  else {
    put('w', PALETTES + 0x1ffe, 0x0007);
    a.b('ra', 'stuck');
  }
  a.label('cartridge');
  // The options: the 6 bytes of the special ones as they are, and the high half of each of the 10 others.
  if (unit) unit.options(a);
  else a.move('l', abs(0x11a), d1);
  a.b('eq', 'no_options').btst(0, d1).b('ne', 'no_options').move('l', d1, to(0)).lea(disp(16, 0), 0).lea(abs(BIOS.GAME_DIP), 1);
  a.moveq(5, 1).label('special').move('b', post(0), post(1)).db('f', 1, 'special');
  a.moveq(9, 1).label('simple').move('b', post(0), d0).lsr('b', 4, 0).move('b', d0, post(1)).db('f', 1, 'simple');
  a.label('no_options');
  // The sound program is told to start anew, and has a tenth of a second for it.
  put('b', 0x320000, 3);
  a.move('w', imm(40000), d1).label('sound');
  kick();
  a.db('f', 1, 'sound');
  a.moveq(0, 0).b('ra', 'request');

  // ----- the cartridge's turns -----
  a.label('return').move('w', imm(0x2700), d0).moveToSr(d0).lea(abs(0x10f300), 7);
  kick();
  put('w', LSPC + 12, 7);
  a.clr('b', abs(BIOS.SYSTEM_MODE)).clr('b', abs(BIOS.START_FLAG));
  a.move('b', abs(BIOS.USER_REQUEST), d1).b('ne', 'run').cmpi('b', 1, abs(0x114)).b('ne', 'run');
  a.moveq(1, 0).b('ra', 'request');
  a.label('run').moveq(2, 0);
  a.label('request').move('b', d0, abs(BIOS.USER_REQUEST)).move('b', d0, abs(BIOS.SYSRET_STATUS)).clr('b', abs(BIOS.USER_MODE));
  put('b', BIOS.SYSTEM_MODE, 0x80);
  a.jmp(abs(0x122));

  // ----- interrupts -----
  a.label('int1').push();
  kick();
  put('w', LSPC + 12, 4);
  a.addq('b', 1, abs(0x10fee4)).tst('b', abs(0x10fee3)).b('ne', 'int1_end');
  a.b('sr', 'mess_out').b('sr', 'io');
  a.label('int1_end').pop().rte();
  a.label('int2').move('w', imm(2), abs(LSPC + 12)).move('w', imm(0x4000), abs(LSPC + 6)).rte();

  // ----- SYSTEM_IO -----
  a.label('controllers').move('b', imm(1), abs(BIOS.P1)).move('b', imm(1), abs(BIOS.P2)).rts();
  a.label('io');
  kick();
  a.addq('l', 1, abs(BIOS.FRAME_COUNTER));
  a.lea(abs(BIOS.P1), 0).move('b', abs(0x300000), d0).b('sr', 'player');
  a.lea(abs(BIOS.P2), 0).move('b', abs(0x340000), d0).b('sr', 'player');
  // Start and Select: held, and newly so.
  a.move('b', abs(0x380000), d0).not('b', d0).andi('b', 0x0f, d0);
  a.move('b', abs(BIOS.STATCURNT), d1).not('b', d1).and('b', d0, 1);
  for (const at of [BIOS.STATCURNT, BIOS.STATCURNT_RAW]) a.move('b', d0, abs(at)).move('b', d1, abs(at + 1));
  // A player who does not play yet and presses Start: the cartridge is asked, unless it is setting itself up.
  a.tst('b', abs(BIOS.USER_MODE)).b('eq', 'io_end').moveq(0, 2);
  a.btst(0, d1).b('eq', 'not_1').cmpi('b', 1, abs(BIOS.PLAYER_MOD1)).b('eq', 'not_1').ori('b', 1, d2);
  a.label('not_1').btst(2, d1).b('eq', 'not_2').cmpi('b', 1, abs(BIOS.PLAYER_MOD1 + 1)).b('eq', 'not_2').ori('b', 2, d2);
  a.label('not_2').move('b', d2, abs(BIOS.START_FLAG)).b('eq', 'io_end').jsr(abs(0x128));
  a.label('io_end').rts();
  // D0 what a player's joystick gives, A0 the player's six bytes: status, before, now, new, repeated, and the frames to the next repeat.
  a.label('player').not('b', d0).move('b', disp(2, 0), disp(1, 0)).move('b', d0, disp(2, 0));
  a.move('b', disp(1, 0), d1).not('b', d1).and('b', d0, 1).move('b', d1, disp(3, 0)).move('b', d1, disp(4, 0)).b('ne', 'pressed');
  a.cmp('b', disp(1, 0), 0).b('ne', 'pressed').tst('b', d0).b('eq', 'pressed');
  a.subq('b', 1, disp(5, 0)).b('ne', 'player_end').move('b', d0, disp(4, 0)).move('b', imm(8), disp(5, 0));
  a.label('player_end').rts();
  a.label('pressed').move('b', imm(16), disp(5, 0)).rts();

  // ----- the picture -----
  a.label('fix_clear');
  put('w', LSPC + 4, 1);
  fill('fix_left', 0x7000, 32, 0x0020);
  fill('fix_middle', 0x7020, 38 * 32, 0x00ff);
  fill('fix_right', 0x74e0, 32, 0x0020);
  a.rts();
  a.label('lsp_1st');
  put('w', LSPC + 4, 1);
  fill('all_sizes', 0x8000, 0x200, 0x0fff);
  fill('all_down', 0x8200, 0x200, 0x0000);
  fill('all_along', 0x8400, 0x200, 0xbe00);
  put('w', LSPC, 0);
  a.move('w', imm(31), d1).label('sprite_0').move('w', imm(0x00ff), abs(LSPC + 2)).move('w', imm(0), abs(LSPC + 2)).db('f', 1, 'sprite_0');
  a.rts();

  // MESS_OUT. A0 the place in the buffer, A1 in the list of commands, A2 in the data, A3 in the return addresses, A4 the
  // chips' registers; D1 the format (its bit 9 words, bit 8 a size), D2 its next word, D5 the address of the line; D7 is 1 while the list is
  // in the buffer itself.
  a.label('mess_out').tst('b', abs(BIOS.MESS_BUSY)).b('ne', 'mess_leave').lea(abs(BIOS.MESS_BUFFER), 0).lea(abs(LSPC), 4).moveq(0, 1).moveq(0, 2).moveq(0, 5);
  a.label('mess_list').move('l', to(0), d0).cmp('l', abs(BIOS.MESS_POINT), 0).b('cc', 'mess_done');
  a.lea(abs(RETURNS), 3).moveq(0, 7).move('l', post(0), d0).b('ne', 'mess_far').moveq(1, 7).move('l', to(0), d0);
  a.label('mess_far').move('l', d0, to(1));
  a.label('mess_next').move('w', post(1), d3).move('w', d3, d0).andi('w', 0x00ff, d0).lsr('w', 8, 3); // D3 the command's high byte
  const commands = ['mess_end', 'mess_format', 'mess_step', 'mess_at', 'mess_data', 'mess_add', 'mess_more', 'mess_here', 'mess_tall', 'mess_tall', 'mess_call', 'mess_back', 'mess_repeat', 'mess_repeat'];
  commands.forEach((label, k) => a.cmpi('w', k, d0).b('eq', label));
  a.label('mess_end').tst('b', d7).b('eq', 'mess_list').move('l', to(1), to(0)).b('ra', 'mess_list');
  a.label('mess_done');
  put('l', BIOS.MESS_POINT, BIOS.MESS_BUFFER);
  a.label('mess_leave').rts();
  a.label('mess_format').move('w', d3, d1).move('w', post(1), d2).b('ra', 'mess_next');
  a.label('mess_step').move('w', d3, disp(4, 4)).b('ra', 'mess_next');
  a.label('mess_at').move('w', post(1), d5).b('ra', 'mess_place');
  a.label('mess_add').add('w', post(1), 5).label('mess_place').move('w', d5, ind(4)).b('ra', 'mess_next');
  a.label('mess_data').move('l', post(1), to(2)).label('mess_more').b('sr', 'mess_write').b('ra', 'mess_next');
  // The data in the list: the commands go on after them, from an even address.
  a.label('mess_here').move('l', to(1), to(2)).b('sr', 'mess_write').b('sr', 'mess_skip').b('ra', 'mess_next');
  a.label('mess_skip').move('l', to(2), d0).addq('l', 1, d0).bclr(0, d0).move('l', d0, to(1)).rts();
  a.label('mess_write').move('w', d2, d4).btst(1, d1).b('ne', 'mess_words').andi('w', 0x00ff, d4); // D4 the size, or the byte or word at the end
  a.btst(0, d1).b('ne', 'mess_bytes');
  a.label('mess_until').move('w', d2, d0).move('b', post(2), d0).cmp('b', d4, 0).b('eq', 'mess_written').move('w', d0, disp(2, 4)).b('ra', 'mess_until');
  a.label('mess_bytes').tst('w', d4).b('eq', 'mess_written').move('w', d2, d0).move('b', post(2), d0).move('w', d0, disp(2, 4)).subq('w', 1, d4).b('ra', 'mess_bytes');
  a.label('mess_words').btst(0, d1).b('ne', 'mess_count');
  a.label('mess_words_until').move('w', post(2), d0).cmp('w', d4, 0).b('eq', 'mess_written').move('w', d0, disp(2, 4)).b('ra', 'mess_words_until');
  a.label('mess_count').tst('w', d4).b('eq', 'mess_written').move('w', post(2), disp(2, 4)).subq('w', 1, d4).b('ra', 'mess_count');
  a.label('mess_written').rts();
  // Characters 16 pixels high: their upper halves on this line and their lower ones on the next. D0 is the command, 8 or 9.
  a.label('mess_tall').move('w', d0, d6).move('w', imm(0x20), disp(4, 4)).lsl('w', 8, 3);
  a.moveq(0, 4).label('tall_line').move('l', to(1), to(2)).move('w', d5, d0).add('w', d4, 0).move('w', d0, ind(4));
  a.label('tall_next').moveq(0, 0).move('b', post(2), d0).cmpi('b', 0xff, d0).b('eq', 'tall_end');
  a.cmpi('w', 9, d6).b('ne', 'tall_plain').cmpi('b', 0x20, d0).b('cs', 'tall_low').cmpi('b', 0x60, d0).b('cs', 'tall_plain').cmpi('b', 0x80, d0).b('cc', 'tall_plain');
  // The Japanese ones of the first 256 tiles: 60 to 7F at A0 and E0, and 0 to 1F at 80 and C0.
  a.addi('b', 0x40, d0).b('ra', 'tall_first').label('tall_low').addi('b', 0x80, d0);
  a.label('tall_first').tst('b', d4).b('eq', 'tall_upper').addi('b', 0x40, d0);
  a.label('tall_upper').move('w', d3, abs(RETURNS - 2)).andi('w', 0xf000, abs(RETURNS - 2)).or('w', abs(RETURNS - 2), 0).b('ra', 'tall_put');
  a.label('tall_plain').or('w', d3, 0).tst('b', d4).b('eq', 'tall_put').addi('w', 0x100, d0);
  a.label('tall_put').move('w', d0, disp(2, 4)).b('ra', 'tall_next');
  a.label('tall_end').addq('w', 1, d4).cmpi('w', 2, d4).b('ne', 'tall_line').b('sr', 'mess_skip').move('w', d5, ind(4)).b('ra', 'mess_next');
  a.label('mess_call').move('l', post(1), d0).move('l', to(1), post(3)).move('l', d0, to(1)).b('ra', 'mess_next');
  a.label('mess_back').move('l', pre(3), to(1)).b('ra', 'mess_next');
  // Command 12 repeats a word, 13 with its low byte one higher each time.
  a.label('mess_repeat').move('w', d0, d6).move('w', post(1), d0);
  a.label('repeat_next').tst('w', d3).b('eq', 'mess_next').move('w', d0, disp(2, 4)).subq('w', 1, d3).cmpi('w', 13, d6).b('ne', 'repeat_next').addq('b', 1, d0).b('ra', 'repeat_next');

  card(a);
  unit?.code(a);
  return sized(a.bytes(), unit?.size ?? 131072);
}

// CARD and CARD_ERROR, for the card of 2 KiB: 32 blocks of 64 bytes, of which the first is the header, the next two the
// directory of 32 files (number, game (2 bytes), first block; FF: none), then two copies of the table of blocks (for each
// block 0: free, 1: a file's last, 2: not for files, or the file's next), and 27 are for files. CARD works on a copy in RAM, A4, and writes it back
// if it changed it.
function card(a: Asm68k): void {
  const [DIRECTORY, TABLE, DATA] = [0x40, 0xc0, 0x140];
  const answer = (code: number): void => { a.move('b', imm(code), abs(BIOS.CARD_ANSWER)); };
  a.label('card').lea(abs(COPY), 4);
  answer(0);
  a.move('w', abs(0x380000), d0).andi('w', 0x3000, d0).b('eq', 'card_in');
  answer(0x80);
  a.rts();
  a.label('card_in').lea(abs(CARD_MEMORY), 0).move('l', to(4), to(1)).move('w', imm(0x7ff), d1);
  a.label('card_read').move('w', post(0), d0).move('b', d0, post(1)).db('f', 1, 'card_read');
  a.move('b', abs(BIOS.CARD_COMMAND), d7).b('eq', 'card_format');
  // Is it formatted? The bytes at 20, 22, ... are "NEO-GEO" and 80.
  a.lea(disp(0x20, 4), 0).lea(abs('card_magic'), 1).moveq(7, 1);
  a.label('card_look').move('b', post(1), d0).cmp('b', post(0), 0).b('ne', 'card_not').addq('l', 1, to(0)).db('f', 1, 'card_look');
  const commands = ['', 'card_search', 'card_load', 'card_save', 'card_delete', 'card_title', 'card_name', 'card_named'];
  commands.forEach((label, k) => { if (k > 0) a.cmpi('b', k, d7).b('eq', label); });
  a.rts();
  a.label('card_not');
  answer(0x81);
  a.rts();
  a.label('card_none');
  answer(0x82);
  a.rts();
  a.label('card_magic').dcb([0x4e, 0x45, 0x4f, 0x2d, 0x47, 0x45, 0x4f, 0x80]);

  // Writes the copy to the card, with the second table and the sums of both.
  a.label('card_write').lea(disp(TABLE, 4), 0).lea(disp(TABLE + 64, 4), 1).moveq(0, 0).moveq(63, 1);
  a.label('card_sum').add('b', ind(0), 0).move('b', post(0), post(1)).db('f', 1, 'card_sum').move('b', d0, disp(13, 4)).move('b', d0, disp(14, 4));
  a.move('b', d0, abs(latchAt(2, 0))).move('b', d0, abs(latchAt(3, 1)));
  a.lea(abs(CARD_MEMORY), 0).move('l', to(4), to(1)).move('w', imm(0x7ff), d1);
  a.label('card_put').moveq(-1, 0).move('b', post(1), d0).move('w', d0, post(0)).db('f', 1, 'card_put');
  a.move('b', d0, abs(latchAt(2, 1))).move('b', d0, abs(latchAt(3, 0))).move('b', d0, abs(WATCHDOG)).rts();

  a.label('card_format').move('l', to(4), to(0)).move('w', imm(0x7ff), d1).label('format_clear').clr('b', post(0)).db('f', 1, 'format_clear');
  a.move('w', imm(0x1000), disp(10, 4)).move('b', imm(1), disp(0x30, 4));
  a.lea(abs('card_magic'), 0).lea(disp(0x20, 4), 1).moveq(7, 1).label('format_magic').move('b', post(0), post(1)).clr('b', post(1)).db('f', 1, 'format_magic');
  a.lea(disp(DIRECTORY, 4), 0).moveq(31, 1).label('format_files').move('l', imm(0xff000000), post(0)).db('f', 1, 'format_files');
  a.lea(disp(TABLE, 4), 0).moveq(4, 1).label('format_blocks').move('b', imm(2), post(0)).db('f', 1, 'format_blocks');
  a.b('ra', 'card_write');

  // Finds the file CARD_SUB of the game CARD_FCB: A0 its place in the directory, and Z set when there is none.
  a.label('card_find').move('b', abs(BIOS.CARD_SUB), d2).lea(disp(DIRECTORY, 4), 0).moveq(31, 1);
  a.label('find_next').b('sr', 'game_of').cmp('w', abs(BIOS.CARD_FCB), 0).b('ne', 'find_other').cmp('b', ind(0), 2).b('eq', 'find_done');
  a.label('find_other').addq('l', 4, to(0)).db('f', 1, 'find_next').moveq(0, 0).rts();
  a.label('find_done').moveq(1, 0).rts();
  // The game of the file at A0, in D0; FF as its number of the file is for none.
  a.label('game_of').moveq(0, 0).move('b', disp(1, 0), d0).lsl('w', 8, 0).move('b', disp(2, 0), d0).rts();

  a.label('card_search').moveq(0, 3).lea(disp(DIRECTORY, 4), 0).moveq(31, 1);
  a.label('search_next').move('b', ind(0), d2).cmpi('b', 16, d2).b('cc', 'search_other').b('sr', 'game_of').cmp('w', abs(BIOS.CARD_FCB), 0).b('ne', 'search_other');
  a.moveq(1, 0).label('search_shift').tst('b', d2).b('eq', 'search_bit').lsl('w', 1, 0).subq('b', 1, d2).b('ra', 'search_shift');
  a.label('search_bit').or('w', d0, 3);
  a.label('search_other').addq('l', 4, to(0)).db('f', 1, 'search_next').move('w', d3, abs(BIOS.CARD_SUB)).rts();

  // The block D0 of a file: A1 its bytes, A2 its place in the table.
  a.label('block').andi('l', 31, d0).lea(disp(TABLE, 4), 2).adda(d0, 2).lsl('w', 6, 0).move('l', to(4), to(1)).adda(d0, 1).rts();

  a.label('card_load').b('sr', 'card_find').b('eq', 'card_none').move('b', disp(3, 0), d0).move('l', abs(BIOS.CARD_START), to(0)).move('w', abs(BIOS.CARD_SIZE), d3);
  a.label('load_block').b('sr', 'block').moveq(63, 1);
  a.label('load_byte').tst('w', d3).b('eq', 'load_done').move('b', post(1), post(0)).subq('w', 1, d3).db('f', 1, 'load_byte');
  a.move('b', ind(2), d0).cmpi('b', 5, d0).b('cc', 'load_block');
  a.label('load_done').rts();

  // Frees the blocks of the file at A0, and its place in the directory.
  a.label('free').move('b', disp(3, 0), d0).move('l', imm(0xff000000), ind(0));
  a.label('free_block').cmpi('b', 5, d0).b('cs', 'free_done').b('sr', 'block').move('b', ind(2), d0).clr('b', ind(2)).b('ra', 'free_block');
  a.label('free_done').rts();
  a.label('card_delete').b('sr', 'card_find').b('eq', 'card_none').b('sr', 'free').b('ra', 'card_write');

  a.label('card_save').b('sr', 'card_find').b('eq', 'save_new').b('sr', 'free');
  // Are there enough free blocks, and a free place in the directory? D4 the blocks that it needs.
  a.label('save_new').moveq(0, 4).move('w', abs(BIOS.CARD_SIZE), d4).addi('w', 63, d4).lsr('w', 6, 4).b('eq', 'load_done');
  a.moveq(0, 3).lea(disp(TABLE + 5, 4), 0).moveq(26, 1).label('save_count').tst('b', post(0)).b('ne', 'save_used').addq('w', 1, d3).label('save_used').db('f', 1, 'save_count');
  a.cmp('w', d4, 3).b('cs', 'save_full');
  a.lea(disp(DIRECTORY, 4), 0).moveq(31, 1).label('save_place').cmpi('b', 0xff, ind(0)).b('eq', 'save_go').addq('l', 4, to(0)).db('f', 1, 'save_place');
  a.label('save_full');
  answer(0x84);
  a.rts();
  a.label('save_go').move('b', abs(BIOS.CARD_SUB), post(0)).move('b', abs(BIOS.CARD_FCB), post(0)).move('b', abs(BIOS.CARD_FCB + 1), post(0));
  // Each free block found goes where A0 is: at first the directory's place, and then the block before it.
  a.move('l', abs(BIOS.CARD_START), to(3)).moveq(5, 5);
  a.label('save_block').move('l', d5, d0).b('sr', 'block').tst('b', ind(2)).b('eq', 'save_here').addq('b', 1, d5).b('ra', 'save_block');
  a.label('save_here').move('b', d5, ind(0)).move('l', to(2), to(0)).move('b', imm(1), ind(0)).moveq(63, 1);
  a.label('save_byte').move('b', post(3), post(1)).db('f', 1, 'save_byte').subq('w', 1, d4).b('ne', 'save_block').b('ra', 'card_write');

  // The first 20 bytes of the file that CARD_SIZE counts from 0.
  a.label('card_title').move('w', abs(BIOS.CARD_SIZE), d2).lea(disp(DIRECTORY, 4), 0).moveq(31, 1);
  a.label('title_next').cmpi('b', 0xff, ind(0)).b('eq', 'title_other').tst('w', d2).b('eq', 'title_found').subq('w', 1, d2);
  a.label('title_other').addq('l', 4, to(0)).db('f', 1, 'title_next').b('ra', 'card_none');
  a.label('title_found').b('sr', 'game_of').move('w', d0, abs(BIOS.CARD_FCB)).move('b', ind(0), abs(BIOS.CARD_SUB)).move('b', disp(3, 0), d0).b('sr', 'block');
  a.addq('w', 1, abs(BIOS.CARD_SIZE)).move('l', abs(BIOS.CARD_START), to(0)).moveq(19, 1).label('title_byte').move('b', post(1), post(0)).db('f', 1, 'title_byte').rts();

  a.label('card_name').move('l', abs(BIOS.CARD_START), to(0)).lea(disp(16, 4), 1).moveq(15, 1).label('name_byte').move('b', post(0), post(1)).db('f', 1, 'name_byte');
  a.move('b', imm(1), disp(15, 4)).b('ra', 'card_write');
  a.label('card_named').tst('b', disp(15, 4)).b('eq', 'card_none').lea(disp(16, 4), 0).move('l', abs(BIOS.CARD_START), to(1)).moveq(15, 1);
  a.label('named_byte').move('b', post(0), post(1)).db('f', 1, 'named_byte').rts();

  // CARD_ERROR formats a card that cannot be written to before it is.
  a.label('card_error').move('b', abs(BIOS.CARD_COMMAND), d1).cmpi('b', 3, d1).b('eq', 'error_write').cmpi('b', 6, d1).b('ne', 'error_end');
  a.label('error_write').move('b', abs(BIOS.CARD_ANSWER), d0).cmpi('b', 0x81, d0).b('eq', 'error_format').cmpi('b', 0x83, d0).b('ne', 'error_end');
  a.label('error_format').clr('b', abs(BIOS.CARD_COMMAND)).b('sr', 'card').label('error_end').rts();
}
