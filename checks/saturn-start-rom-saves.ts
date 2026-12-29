// The part of UGM's start-up program for the Saturn (saturn-start-rom.ts) that keeps games in the console's backup memory: the ten
// functions that programs reach by the table whose address is at 06000354 (libyaul's bup/bup.h, MIT, names them and what they take and return).
// Only the memory inside the console is there, not a cartridge.
//
// The memory has 512 blocks of 64 bytes, laid out as Sega's program lays them, so that a memory can go from one to the other. Block 0
// has the words "BackUpRam Format" four times. A saved game begins with a block whose first byte is 80h: then its name from 4 on, 11
// letters, its language at F, its comment from 10h on, 10 letters, its date at 1Ah (minutes since 1980) and its size at 1Eh. From 22h on, and in the
// blocks that follow it from their byte 4 on, come the numbers of the blocks that follow, two bytes each, a 0, and the data.

import type { AsmSh2 } from './asmsh2.ts';

const MEMORY = 0x20180001; // a byte at each odd address
const WORK = 0x060003f0;   // where the caller's working memory is: the numbers of a game's blocks, then which blocks are in use
const DIVIDER = 0xffffff00;

export function savesProgram(a: AsmSh2): void {
  const call = (name: string): AsmSh2 => a.set(name, 0).one('jsr', 0).op('nop');
  const KEPT = [8, 9, 10, 11, 12, 13, 14];
  const enter = (): void => { a.one('pushPr', 15); for (const r of KEPT) a.storePre('l', r, 15); a.set(WORK, 11).load('l', 11, 11); };
  const leave = (): void => { for (const r of [...KEPT].reverse()) a.loadPost('l', 15, r); a.one('popPr', 15).op('rts').op('nop').pool(); };
  const answer = (v: number, label: string): AsmSh2 => a.movi(v, 0).b('bra', label).op('nop');
  // A function for the device r4, whose answer is 1 (or 0 for the list of games) for all but the console's own memory, and 2 before it is laid out.
  const begin = (name: string, without = 1, laidOut = true): void => {
    a.label(name);
    enter();
    a.two('tst', 4, 4).b('bt', `${name}_here`);
    answer(without, `${name}_ends`);
    a.label(`${name}_here`);
    if (!laidOut) return;
    a.storePre('l', 5, 15).storePre('l', 6, 15).storePre('l', 7, 15);
    call('is_laid_out');
    a.loadPost('l', 15, 7).loadPost('l', 15, 6).loadPost('l', 15, 5).two('tst', 0, 0).b('bf', `${name}_goes`);
    answer(without === 0 ? 0 : 2, `${name}_ends`);
    a.label(`${name}_goes`);
  };
  const end = (name: string): void => { a.label(`${name}_ends`); leave(); };

  a.pool().label('saves').dcl(0, 'saves_part', 'saves_format', 'saves_room', 'saves_write', 'saves_read', 'saves_delete', 'saves_list', 'saves_verify', 'saves_date', 'saves_minutes');

  // r4: room for the program, which it does not need, r5: working memory, r6: what is plugged in, and how many parts it has.
  a.label('saves_begin').set(WORK, 1).store('l', 5, 1).set(0x00010001, 0).store('l', 0, 6).movi(0, 0).storeAt('l', 4, 6, 0).storeAt('l', 8, 6, 0).op('rts').op('nop');
  a.label('saves_part').two('mov', 4, 0).two('tst', 0, 0).b('bt', 'part_there').movi(1, 0).label('part_there').op('rts').op('nop').pool();

  // r0 = r4 / r5, r1 the rest.
  a.label('divide').set(DIVIDER, 2).store('l', 5, 2).storeAt('l', 4, 2, 4).loadAt('l', 0x10, 2, 1).loadAt('l', 0x14, 2, 0).op('rts').op('nop').pool();
  // The address of the byte r4 of a game's numbers and data, by the numbers of its blocks at r11.
  a.label('place').movi(30, 0).two('cmphs', 0, 4).b('bt', 'follows').load('w', 11, 0).two('extuw', 0, 0).one('shll2', 0).one('shll2', 0).one('shll2', 0).two('add', 4, 0).addi(0x22, 0);
  a.b('bra', 'placed').op('nop');
  a.label('follows').two('mov', 4, 0).addi(-30, 0).set(34953, 1).two('mull', 0, 1).one('stsMacl', 1).one('shlr16', 1).one('shlr2', 1).one('shlr2', 1).one('shlr', 1); // by 60
  a.two('mov', 1, 2).one('shll2', 2).two('add', 2, 0).one('shll2', 2).one('shll2', 2).two('sub', 2, 0);
  a.addi(1, 1).one('shll', 1).two('add', 11, 1).load('w', 1, 1).two('extuw', 1, 1).one('shll2', 1).one('shll2', 1).one('shll2', 1).two('add', 1, 0).addi(4, 0);
  a.label('placed').one('shll', 0).set(MEMORY, 1).op('rts').two('add', 1, 0).pool();
  // The address of the byte r5 of the block r4.
  a.label('in_block').two('mov', 4, 0).one('shll2', 0).one('shll2', 0).one('shll2', 0).two('add', 5, 0).one('shll', 0).set(MEMORY, 1).op('rts').two('add', 1, 0).pool();

  a.label('is_laid_out').set(MEMORY, 1).set('mark', 2).movi(16, 3);
  a.label('compare_mark').load('b', 1, 0).loadPost('b', 2, 4).two('cmpeq', 0, 4).b('bf', 'not_laid_out').one('dt', 3).b('bfs', 'compare_mark').addi(2, 1);
  a.op('rts').movi(1, 0).label('not_laid_out').op('rts').movi(0, 0).pool();
  a.label('lay_out').set(MEMORY, 1).set(0x8000, 3).movi(0, 0).label('empty').store('b', 0, 1).one('dt', 3).b('bfs', 'empty').addi(2, 1);
  a.set(MEMORY, 1).movi(4, 5).label('marks').set('mark', 2).movi(16, 3).label('mark_letter').loadPost('b', 2, 0).store('b', 0, 1).one('dt', 3).b('bfs', 'mark_letter').addi(2, 1);
  a.one('dt', 5).b('bf', 'marks').op('rts').movi(0, 0).pool();
  a.label('mark');
  const mark = 'BackUpRam Format';
  for (let i = 0; i < 16; i += 2) a.dcw(mark.charCodeAt(i) << 8 | mark.charCodeAt(i + 1));

  begin('saves_format', 1, false);
  call('lay_out');
  end('saves_format');

  // Whether the block r4 begins a game whose name is r5's, or begins with it if r6 is not 0: r0 is 0 if not.
  a.label('is_named').one('pushPr', 15).storePre('l', 5, 15).movi(0, 5);
  call('in_block');
  a.loadPost('l', 15, 5).load('b', 0, 1).movi(-128, 2).two('cmpeq', 2, 1).b('bf', 'not_named').two('tst', 5, 5).b('bt', 'named_so').addi(8, 0).movi(11, 3);
  a.label('compare_name').loadPost('b', 5, 1).load('b', 0, 2).addi(2, 0).two('tst', 1, 1).b('bf', 'letter').two('tst', 6, 6).b('bf', 'named_so').label('letter');
  a.two('cmpeq', 1, 2).b('bf', 'not_named').two('tst', 1, 1).b('bt', 'named_so').one('dt', 3).b('bf', 'compare_name');
  a.label('named_so').one('popPr', 15).op('rts').movi(1, 0).label('not_named').one('popPr', 15).op('rts').movi(0, 0).pool();

  // The first block of the game named r5, or 0.
  a.label('find').one('pushPr', 15).storePre('l', 8, 15).storePre('l', 9, 15).two('mov', 5, 9).movi(2, 8);
  a.label('find_next').two('mov', 8, 4).two('mov', 9, 5).movi(0, 6);
  call('is_named');
  a.two('tst', 0, 0).b('bfs', 'found').two('mov', 8, 0).addi(1, 8).set(512, 1).two('cmphs', 1, 8).b('bf', 'find_next').movi(0, 0);
  a.label('found').loadPost('l', 15, 9).loadPost('l', 15, 8).one('popPr', 15).op('rts').op('nop').pool();

  // The numbers of the blocks of the game that begins at the block r4, at r11; r0 is how many follow the first.
  a.label('expand').one('pushPr', 15).storePre('l', 8, 15).two('mov', 4, 0).store('w', 0, 11).movi(0, 8);
  a.label('number').two('mov', 8, 4).one('shll', 4);
  call('place');
  a.load('b', 0, 1).loadAt('b', 2, 0).two('extub', 0, 0).two('extub', 1, 1).one('shll8', 1).two('or', 1, 0).two('tst', 0, 0).b('bt', 'expanded');
  a.set(511, 1).two('cmphi', 1, 0).b('bt', 'expanded').two('cmphs', 1, 8).b('bt', 'expanded');
  a.addi(1, 8).two('mov', 8, 1).one('shll', 1).two('add', 11, 1).b('bra', 'number').store('w', 0, 1);
  a.label('expanded').two('mov', 8, 0).loadPost('l', 15, 8).one('popPr', 15).op('rts').op('nop').pool();

  // Four bytes, from the byte r5 of the block r4 on.
  a.label('get_long').one('pushPr', 15);
  call('in_block');
  a.movi(4, 3).movi(0, 2).label('get_byte').load('b', 0, 1).two('extub', 1, 1).one('shll8', 2).two('or', 1, 2).one('dt', 3).b('bfs', 'get_byte').addi(2, 0);
  a.one('popPr', 15).op('rts').two('mov', 2, 0).pool();

  // Which blocks are in use, from r11 + 1024 on; r0 is how many are free.
  a.label('look_over').one('pushPr', 15).storePre('l', 8, 15).storePre('l', 9, 15);
  a.set(1024, 9).two('add', 11, 9).set(128, 3).movi(0, 0).two('mov', 9, 1).label('unused').store('l', 0, 1).one('dt', 3).b('bfs', 'unused').addi(4, 1);
  a.movi(1, 0).store('b', 0, 9).storeAt('b', 1, 9).movi(2, 8);
  a.label('look').two('mov', 8, 4).movi(0, 5);
  call('is_named');
  a.two('tst', 0, 0).b('bt', 'look_next').two('mov', 8, 4);
  call('expand');
  a.addi(1, 0).two('mov', 0, 2).two('mov', 11, 3);
  a.label('in_use').loadPost('w', 3, 0).two('extuw', 0, 0).movi(1, 1).storeIndex('b', 1, 9).one('dt', 2).b('bf', 'in_use');
  a.label('look_next').addi(1, 8).set(512, 1).two('cmphs', 1, 8).b('bf', 'look');
  a.movi(0, 0).two('mov', 1, 3).label('count_free').loadPost('b', 9, 2).two('tst', 2, 2).one('movt', 2).two('add', 2, 0).one('dt', 3).b('bf', 'count_free');
  a.loadPost('l', 15, 9).loadPost('l', 15, 8).one('popPr', 15).op('rts').op('nop').pool();

  // How many blocks follow the first of a game of r4 bytes: each holds 60 bytes, two of which its number takes.
  a.label('blocks_for').movi(0, 0).addi(-28, 4).label('one_more').one('cmppl', 4).b('bf', 'enough').addi(1, 0).b('bra', 'one_more').addi(-58, 4).label('enough').op('rts').op('nop').pool();

  // r5: the size of a game, r6: six numbers of 32 bits.
  begin('saves_room');
  a.two('mov', 5, 8).two('mov', 6, 9);
  call('look_over');
  a.two('mov', 0, 10).set(0x8000, 1).storeAt('l', 0, 9, 1).set(512, 1).storeAt('l', 4, 9, 1).movi(64, 1).storeAt('l', 8, 9, 1);
  a.two('mov', 10, 1).one('shll2', 1).one('shll2', 1).one('shll2', 1).storeAt('l', 12, 9, 1).storeAt('l', 16, 9, 10).two('mov', 8, 4);
  call('blocks_for');
  a.two('mov', 0, 5).addi(1, 5).two('mov', 10, 4);
  call('divide');
  a.storeAt('l', 20, 9, 0).movi(0, 0);
  end('saves_room');

  // r5: a name, r6: where the data goes (r7 is 0), or what it is compared with.
  const copy = (name: string, compares: boolean): void => {
    begin(name);
    a.two('mov', 6, 9);
    call('find');
    a.two('tst', 0, 0).b('bf', `${name}_found`);
    answer(5, `${name}_ends`);
    a.label(`${name}_found`).two('mov', 0, 8).two('mov', 0, 4);
    call('expand');
    a.two('mov', 0, 10).addi(1, 10).one('shll', 10).two('mov', 8, 4).movi(0x1e, 5);
    call('get_long');
    a.two('mov', 0, 12);
    a.label(`${name}_byte`).one('cmppl', 12).b('bf', `${name}_all`).two('mov', 10, 4);
    call('place');
    a.load('b', 0, 1);
    if (compares) a.load('b', 9, 2).two('cmpeq', 1, 2).b('bf', `${name}_differs`); else a.store('b', 1, 9);
    a.addi(1, 9).addi(1, 10).b('bra', `${name}_byte`).addi(-1, 12);
    if (compares) {
      a.label(`${name}_differs`);
      answer(7, `${name}_ends`);
    }
    a.label(`${name}_all`).movi(0, 0);
    end(name);
  };
  copy('saves_read', false);
  copy('saves_verify', true);

  begin('saves_delete');
  call('find');
  a.two('tst', 0, 0).b('bf', 'delete_found');
  answer(5, 'saves_delete_ends');
  a.label('delete_found').two('mov', 0, 4).movi(0, 5);
  call('in_block');
  a.movi(0, 1).store('b', 1, 0).movi(0, 0);
  end('saves_delete');

  // r5: what the game is called, r6: its data, r7: 1 if one of the same name stays.
  begin('saves_write');
  a.two('mov', 5, 8).two('mov', 6, 9).two('mov', 7, 10).movi(0, 13);
  call('find');
  a.two('tst', 0, 0).b('bt', 'write_new').two('tst', 10, 10).b('bt', 'write_over');
  answer(6, 'saves_write_ends');
  a.label('write_over').two('mov', 0, 4).movi(0, 5);
  call('in_block');
  a.two('mov', 0, 13).movi(0, 1).store('b', 1, 0);
  a.label('write_new');
  call('look_over');
  a.two('mov', 0, 10).loadAt('l', 28, 8, 4);
  call('blocks_for');
  a.two('cmphi', 0, 10).b('bt', 'room_for_it').two('tst', 13, 13).b('bt', 'no_room').movi(-128, 1).store('b', 1, 13);
  a.label('no_room');
  answer(4, 'saves_write_ends');
  // r12 following blocks: the first that are free, whose first four bytes become 0.
  a.label('room_for_it').two('mov', 0, 12).two('mov', 0, 14).addi(1, 14).movi(1, 10).two('mov', 11, 13);
  a.label('take').addi(1, 10).set(1024, 0).two('add', 10, 0).two('add', 11, 0).load('b', 0, 1).two('tst', 1, 1).b('bf', 'take').store('w', 10, 13).addi(2, 13).two('mov', 10, 4).movi(0, 5);
  call('in_block');
  a.movi(0, 1).store('b', 1, 0).addi(2, 0).store('b', 1, 0).addi(2, 0).store('b', 1, 0).addi(2, 0).store('b', 1, 0).one('dt', 14).b('bf', 'take');
  // Its head: the name and the language, the comment, the date and the size.
  a.load('w', 11, 4).two('extuw', 4, 4).movi(4, 5);
  call('in_block');
  const head = (from: number, count: number): void => {
    const label = `head${from}`;
    a.two('mov', 8, 2).addi(from, 2).movi(count, 3).label(label).loadPost('b', 2, 1).store('b', 1, 0).one('dt', 3).b('bfs', label).addi(2, 0);
  };
  head(0, 11);
  head(23, 1);
  head(12, 10);
  head(24, 8);
  // The numbers of the blocks, the 0, and the data.
  a.movi(0, 10).two('mov', 11, 13).addi(2, 13).two('mov', 12, 14).addi(1, 14);
  a.label('write_number').two('mov', 10, 4);
  call('place');
  a.loadPost('w', 13, 1).one('dt', 14).b('bf', 'not_last').movi(0, 1).label('not_last').two('swapb', 1, 2).store('b', 2, 0).addi(2, 0).store('b', 1, 0).two('tst', 14, 14).b('bfs', 'write_number').addi(2, 10);
  a.loadAt('l', 28, 8, 12);
  a.label('write_byte').one('cmppl', 12).b('bf', 'written').two('mov', 10, 4);
  call('place');
  a.loadPost('b', 9, 1).store('b', 1, 0).addi(1, 10).b('bra', 'write_byte').addi(-1, 12);
  a.label('written').load('w', 11, 4).two('extuw', 4, 4).movi(0, 5);
  call('in_block');
  a.movi(-128, 1).store('b', 1, 0).movi(0, 0);
  end('saves_write');

  // r5: how the names begin, r6: how many games fit at r7. The answer is how many there are, below 0 if they do not all fit.
  begin('saves_list', 0);
  a.two('mov', 5, 8).two('mov', 6, 9).two('mov', 7, 10).movi(0, 12).movi(2, 13);
  a.label('list_next').two('mov', 13, 4).two('mov', 8, 5).movi(1, 6);
  call('is_named');
  a.two('tst', 0, 0).b('bt', 'list_skip').addi(1, 12).two('cmpgt', 9, 12).b('bt', 'list_skip').two('mov', 13, 4).movi(4, 5);
  call('in_block');
  const tell = (to: number, count: number): void => {
    const label = `tell${to}`;
    a.two('mov', 10, 2).addi(to, 2).movi(count, 3).label(label).load('b', 0, 1).store('b', 1, 2).addi(1, 2).one('dt', 3).b('bfs', label).addi(2, 0);
  };
  tell(0, 11);
  tell(23, 1);
  tell(12, 10);
  tell(24, 8);
  a.movi(0, 0).storeAt('b', 11, 10).two('mov', 10, 1).addi(22, 1).store('b', 0, 1).two('mov', 13, 4);
  call('expand');
  a.addi(1, 0).two('mov', 10, 1).addi(32, 1).store('w', 0, 1).addi(36, 10);
  a.label('list_skip').addi(1, 13).set(512, 1).two('cmphs', 1, 13).b('bf', 'list_next').two('mov', 12, 0).two('cmpgt', 9, 12).b('bf', 'all_fit').two('neg', 0, 0).label('all_fit');
  end('saves_list');

  // r4: minutes since 1980; r5: six bytes: the year less 1980, the month, the day, the hour, the minute, the day of the week.
  a.label('saves_date').one('pushPr', 15).storePre('l', 8, 15).storePre('l', 9, 15).two('mov', 5, 8).movi(60, 5);
  call('divide');
  a.two('mov', 0, 4).two('mov', 1, 0).storeAt('b', 4, 8).movi(24, 5);
  call('divide');
  a.two('mov', 0, 9).two('mov', 1, 0).storeAt('b', 3, 8).two('mov', 9, 4).addi(2, 4).movi(7, 5);
  call('divide');
  a.two('mov', 1, 0).storeAt('b', 5, 8).movi(0, 3);
  a.label('year').set(365, 2).two('mov', 3, 0).byte('tst', 3).b('bf', 'plain_year').addi(1, 2).label('plain_year').two('cmphs', 2, 9).b('bf', 'this_year').two('sub', 2, 9).b('bra', 'year').addi(1, 3);
  a.label('this_year').two('mov', 3, 0).storeAt('b', 0, 8).byte('tst', 3).one('movt', 5).movi(1, 3).set('months', 4);
  a.label('month').loadPost('b', 4, 2).two('mov', 3, 0).byte('cmpeq', 2).b('bf', 'plain_month').two('add', 5, 2).label('plain_month').two('cmphs', 2, 9).b('bf', 'this_month').two('sub', 2, 9).b('bra', 'month').addi(1, 3);
  a.label('this_month').two('mov', 3, 0).storeAt('b', 1, 8).two('mov', 9, 0).addi(1, 0).storeAt('b', 2, 8);
  a.loadPost('l', 15, 9).loadPost('l', 15, 8).one('popPr', 15).op('rts').op('nop').pool();
  a.label('months').dcw(0x1f1c, 0x1f1e, 0x1f1e, 0x1f1f, 0x1e1f, 0x1e1f);

  // The other way.
  a.label('saves_minutes').movi(0, 1).loadAt('b', 0, 4).two('extub', 0, 3).two('mov', 3, 0).byte('tst', 3).one('movt', 5).movi(0, 2);
  a.label('years').two('cmphs', 3, 2).b('bt', 'years_done').set(365, 6).two('mov', 2, 0).byte('tst', 3).b('bf', 'plain').addi(1, 6).label('plain').two('add', 6, 1).b('bra', 'years').addi(1, 2);
  a.label('years_done').loadAt('b', 1, 4).two('mov', 0, 3).movi(1, 2).set('months', 6);
  a.label('months_go').two('cmpge', 3, 2).b('bt', 'months_done').loadPost('b', 6, 7).two('add', 7, 1).two('mov', 2, 0).byte('cmpeq', 2).b('bf', 'not_february').two('add', 5, 1).label('not_february').b('bra', 'months_go').addi(1, 2);
  a.label('months_done').loadAt('b', 2, 4).addi(-1, 0).two('add', 0, 1).movi(24, 2).two('mull', 1, 2).one('stsMacl', 1).loadAt('b', 3, 4).two('add', 0, 1);
  a.movi(60, 2).two('mull', 1, 2).one('stsMacl', 1).loadAt('b', 4, 4).op('rts').two('add', 1, 0).pool();
}
