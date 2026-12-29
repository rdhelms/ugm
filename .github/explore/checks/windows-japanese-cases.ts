// What UGM asks both of Microsoft's Windows and of its own description of Windows about letters of Japanese and code page 932, whose
// characters have one byte or two, as windows-cases.ts has it for the rest. The computer on which Microsoft's Windows runs is one of the
// United States, so the calls name the page and the language.

import { halves, joined, noise, wide, words, type Argument, type Program, type Sheet } from './windows-program.ts';

const PAGE = 932;
const JAPAN = 0x411;
const FIRSTS = [...Array.from({ length: 0x1F }, (_, i) => 0x81 + i), ...Array.from({ length: 0x1D }, (_, i) => 0xE0 + i)];
const SECONDS = Array.from({ length: 0xFC - 0x40 + 1 }, (_, i) => 0x40 + i).filter((b) => b !== 0x7F);
// The letters of 16 bits that are asked about, by their first 8 bits: those of Europe, signs, kana, some thousands of kanji, and wide ones.
const ROWS = [0, 1, 3, 4, 0x20, 0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x30, 0x32, 0x33, ...Array.from({ length: 0x52 }, (_, i) => 0x4E + i), 0xE0, 0xE7, 0xF8, 0xF9, 0xFA, 0xFF];
const row = (n: number, from = 0): Uint8Array => halves(...Array.from({ length: 256 - from }, (_, i) => n * 256 + from + i));
// The letters of the texts below in code page 932, and such a text.
const BYTES = new Map<string, number[]>(Object.entries({
  日: [0x93, 0xFA], 本: [0x96, 0x7B], 語: [0x8C, 0xEA], 表: [0x95, 0x5C], ソ: [0x83, 0x5C], あ: [0x82, 0xA0], い: [0x82, 0xA2], ア: [0x83, 0x41], Ａ: [0x82, 0x60], Ｚ: [0x82, 0x79], ａ: [0x82, 0x81],
  ｚ: [0x82, 0x9A], '１': [0x82, 0x50], 'ｱ': [0xB1], 'ﾞ': [0xDE], '　': [0x81, 0x40], '、': [0x81, 0x41], '～': [0x81, 0x60],
}));
const t = (text: string): Uint8Array => Uint8Array.from([...text].flatMap((c) => BYTES.get(c) ?? c.charCodeAt(0)).concat(0));

const pages: Sheet = {
  name: 'code page 932',
  make(p) {
    p.value('MultiByteToWideChar', PAGE, 0, Uint8Array.from({ length: 256 }, (_, i) => (FIRSTS.includes(i) ? 0x20 : i)), 256, p.tell(512), 256);
    p.end('MultiByteToWideChar, one byte');
    for (const first of FIRSTS) {
      p.value('MultiByteToWideChar', PAGE, 0, Uint8Array.from(SECONDS.flatMap((b) => [first, b])), SECONDS.length * 2, p.tell(512), 256);
      p.end(`MultiByteToWideChar, first byte ${first.toString(16)}`);
    }
    for (const n of ROWS) { p.value('WideCharToMultiByte', PAGE, 0, row(n), 256, p.tell(512), 512, 0, 0); p.end(`WideCharToMultiByte, letters ${n.toString(16)}`); }
    // Broken pairs, texts that end with a 0, places without room.
    for (const text of [[0x41, 0x81], [0x81, 0x20, 0x42], [0x82, 0xA0, 0x82], [0x81, 0x7F, 0x43], [0xFD, 0xFE, 0xFF, 0x80, 0xA0], [0x82, 0xA0, 0x41, 0x82, 0xA2]]) for (const how of [0, 8]) {
      p.value('MultiByteToWideChar', PAGE, how, Uint8Array.from([...text, 0]), text.length + 1, p.tell(32), 16);
      p.value('MultiByteToWideChar', PAGE, how, Uint8Array.from([...text, 0]), text.length, p.tell(32), 16);
    }
    const text = t('日本語 ABC ｱ');
    p.value('MultiByteToWideChar', PAGE, 0, text, 0xFFFFFFFF, 0, 0);
    p.value('MultiByteToWideChar', PAGE, 0, text, 0xFFFFFFFF, p.tell(8), 4);
    p.value('GetLastError');
    p.value('WideCharToMultiByte', PAGE, 0, wide('日本語 ABC ｱ'), 0xFFFFFFFF, 0, 0, 0, 0);
    p.value('WideCharToMultiByte', PAGE, 0, wide('日本語 ABC ｱ'), 0xFFFFFFFF, p.tell(8), 5, 0, 0);
    p.value('GetLastError');
    p.end('places without room');
    p.value('WideCharToMultiByte', PAGE, 0, wide('é日\u0E01ü'), 0xFFFFFFFF, p.tell(16), 16, 'x', p.tell(4));
    p.value('WideCharToMultiByte', PAGE, 0, wide('日本'), 0xFFFFFFFF, p.tell(16), 16, 'x', p.tell(4));
    p.end('another letter for those that the page has not');
    p.value('GetCPInfo', PAGE, p.tell(18));
    for (let b = 0; b < 256; b++) p.value('IsDBCSLeadByteEx', PAGE, b);
    p.end('IsDBCSLeadByteEx');
  },
};

const KIND_FIRSTS = [0x81, 0x82, 0x83, 0x84, 0x87, 0x88, 0x89, 0x90, 0x98, 0x99, 0x9F, 0xE0, 0xEA, 0xED, 0xEE, 0xFA, 0xFC];
const kinds: Sheet = {
  name: 'letters of Japanese',
  make(p) {
    // Of the letters that code page 932 has; Windows knows of more letters than those since.
    for (const first of KIND_FIRSTS) {
      const letters = p.space(512);
      const n = p.call('MultiByteToWideChar', PAGE, 0, Uint8Array.from(SECONDS.flatMap((b) => [first, b])), SECONDS.length * 2, letters, 256);
      for (const kind of [1, 3, 4]) p.value('GetStringTypeW', kind, letters, n, p.tell(512));
      p.end(`GetStringTypeW, letters after the first byte ${first.toString(16)}`);
    }
    for (const [how, name] of [[0x100, 'small letters'], [0x200, 'capitals'], [0x100000, 'hiragana'], [0x200000, 'katakana']] as const) {
      for (const n of [0, 0x30, 0xFF]) { p.value('LCMapStringW', JAPAN, how, row(n, n === 0 ? 1 : 0), n === 0 ? 255 : 256, p.tell(512), 256); p.end(`LCMapStringW, ${name}, letters ${n.toString(16)}`); }
    }
    for (const what of WHAT) { p.value('GetLocaleInfoW', JAPAN, what, p.tell(64), 32); p.end(`GetLocaleInfoW ${what.toString(16)}`); }
    p.value('GetLocaleInfoW', JAPAN, 0x20001004, p.tell(4), 2);
    p.end('GetLocaleInfoW, a number');
    for (const time of [[2004, 5, 4, 6, 9, 7, 5, 0], [2001, 11, 3, 28, 0, 30, 59, 0], [1999, 1, 0, 3, 12, 0, 0, 0], [2002, 12, 6, 31, 23, 59, 1, 0]]) {
      for (const form of [0, wide('yyyy/MM/dd (ddd)'), wide("d MMMM dddd MMM M'月'")]) p.value('GetDateFormatW', JAPAN, 0, halves(...time), form, p.tell(80), 40);
      for (const form of [0, wide('tt h:mm'), wide("H'時'mm")]) p.value('GetTimeFormatW', JAPAN, 0, halves(...time), form, p.tell(64), 32);
      p.end(`a date and a time of ${time[0]}`);
    }
  },
};
// What is asked about the language: Windows Server 2022 has other values than Windows XP for some others.
const WHAT = [1, 3, 5, 7, 9, 0xA, 0xB, 0xC, 0xD, 0xE, 0xF, 0x10, 0x11, 0x12, 0x13, 0x15, 0x16, 0x17, 0x18, 0x19, 0x1D, 0x1E, 0x1F, 0x20, 0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x28, 0x29,
  ...Array.from({ length: 0x26 }, (_, i) => 0x2A + i), 0x59, 0x5A, 0x1003, 0x1004];

const pairs: Sheet = {
  name: 'the C library: letters of two bytes',
  make(p) {
    p.value('_setmbcp', PAGE);
    p.value('_getmbcp');
    p.end('_setmbcp');
    const some = ['', 'abc', 'ABC', 'あい', 'あア', '日本語', '日本', '表ソ', 'ソ', 'Ａｚ', 'ａＺ', 'ｱﾞa', 'a日b本', 'A日B本', '１　、～', '\\ソ\\', 'い'];
    for (const f of ['_mbscmp', '_mbsicmp', '_mbsspn', '_mbscspn']) {
      for (const a of some) for (const b of some) p.value(f, t(a), t(b));
      p.end(f);
    }
    for (const f of ['_mbsncmp', '_mbsnbcmp', '_mbsnicmp', '_mbsnbicmp']) {
      for (const a of some.slice(3)) for (const b of some.slice(3)) for (const n of [1, 2, 4]) p.value(f, t(a), t(b), n);
      p.end(f);
    }
    // Where a letter or a text is in another: from the text's own beginning.
    const near = (f: string, a: string, b: Argument): void => {
      const at = p.space(32);
      p.put(at, t(a));
      const found = p.call(f, at, b);
      p.truth('IsBadReadPtr', found, 1);
      p.string(found, 12);
    };
    for (const f of ['_mbschr', '_mbsrchr']) {
      for (const a of ['表ソ\\表\\', '日本語日本', 'a日bア']) for (const c of [0x5C, 0x8C, 0x93FA, 0x967B, 0x61, 0x8341]) near(f, a, c);
      p.end(f);
    }
    for (const [a, b] of [['表ソ\\', '\\'], ['日本語', '本'], ['日本語', '語'], ['aあbい', 'bい'], ['あい', 'x']]) { near('_mbsstr', a, t(b)); near('_mbspbrk', a, t(b)); }
    p.end('_mbsstr and _mbspbrk');
    for (const a of some) { p.value('_mbslen', t(a)); p.value('_mbclen', t(a)); p.value('_mbsnextc', t(a)); }
    p.end('_mbslen, _mbclen and _mbsnextc');
    for (const f of ['_mbslwr', '_mbsupr', '_mbsrev']) {
      for (const a of some) { const at = p.space(32); p.put(at, t(a)); p.call(f, at); p.copy(at, 32); }
      p.end(f);
    }
    for (const f of ['_mbsncpy', '_mbsnbcpy', '_mbsncat', '_mbsnbcat']) {
      for (const a of ['', 'xy', '語']) for (const b of ['日本語', 'a日b', 'い']) for (const n of [0, 1, 2, 3, 5]) { const at = p.space(32); p.put(at, joined(t(a), new Uint8Array(12).fill(0x2E), new Uint8Array(1))); p.call(f, at, t(b), n); p.copy(at, 24); }
      p.end(f);
    }
    for (const a of ['日,本,,語', 'ソ\\表', '、a、b']) {
      const at = p.space(32);
      p.put(at, t(a));
      for (let i = 0; i < 4; i++) { const found = p.call('_mbstok', i ? 0 : at, t(',\\、')); p.truth('IsBadReadPtr', found, 1); p.string(found, 12); }
    }
    p.end('_mbstok');
    for (const f of ['_ismbblead', '_ismbbtrail']) { for (let b = 0; b < 256; b++) p.truth(f, b); p.end(f); }
    for (let i = 0; i < 12; i++) {
      const text = Uint8Array.from([...noise(300 + i, 10).map((v) => v || 1), 0]);
      const at = p.space(16);
      p.put(at, text);
      for (let j = 1; j < 10; j++) {
        p.truth('_ismbslead', at, at + j);
        p.truth('_ismbstrail', at, at + j);
        p.string(p.call('_mbsdec', at, at + j), 4);
      }
      p.value('_mbslen', text);
    }
    p.end('bytes at random');
    p.string(p.call('setlocale', 0, 'Japanese'));
    p.copy(p.address('__mb_cur_max'), 4);
    for (const a of some) { p.value('mblen', t(a), 3); p.value('mbtowc', p.tell(4), t(a), 3); p.value('mbstowcs', p.tell(32), t(a), 16); }
    p.value('wcstombs', p.tell(16), wide('日a本'), 16);
    for (const w of [0x65E5, 0x41, 0xE9, 0x0E01, 0xFF71]) p.value('wctomb', p.tell(4), w);
    const tm = words(5, 7, 21, 6, 4, 104, 4, 126, 0);
    for (const form of ['%a', '%A', '%b', '%B', '%p']) p.value('strftime', p.tell(24), 24, form, tm);
    p.end('setlocale, Japanese');
  },
};

// The fonts of Japanese Windows by their names, and what stands for one when no font has the name that is asked for.
const fonts: Sheet = {
  name: 'fonts of Japanese',
  make(p) {
    const dc = p.call('CreateCompatibleDC', 0);
    const some = [t('日本語 ABC'), t('ｱﾞ１、a.i'), t('Every ア～ソ!')];
    for (const face of ['MS Gothic', 'MS PGothic', 'MS UI Gothic', '']) for (const [high, heavy] of [[-12, 400], [16, 400], [12, 700], [-16, 400], [-13, 400], [24, 400], [-24, 700]]) {
      const at = p.space(60);
      p.put(at, joined(words(high, 0, 0, 0, heavy), Uint8Array.from([0, 0, 0, 128, 0, 0, 0, 0]), t(face)));
      const name = face || 'no name';
      const font = p.call('CreateFontIndirectA', at);
      const before = p.call('SelectObject', dc, font);
      p.value('GetTextMetricsA', dc, p.tell(56));
      p.end(`${name} ${high} ${heavy}: its measures`);
      p.value('GetTextFaceA', dc, 32, p.tell(32));
      p.end(`${name} ${high} ${heavy}: its name`);
      for (const text of some) p.value('GetTextExtentPoint32A', dc, text, text.length - 1, p.tell(8));
      p.end(`${name} ${high} ${heavy}: how wide texts are`);
      for (const text of some) p.value('GetTextExtentExPointA', dc, text, text.length - 1, 50, p.tell(4), p.tell(64), p.tell(8));
      p.end(`${name} ${high} ${heavy}: how much of a text has room`);
      p.call('SetTextAlign', dc, 1);
      p.call('MoveToEx', dc, 0, 0, 0);
      p.value('ExtTextOutA', dc, 0, 0, 0, 0, some[0], some[0].length - 1, words(3, 5, 7, 9, 11, 13, 15, 17, 19, 21));
      p.value('GetCurrentPositionEx', dc, p.tell(8));
      p.value('TabbedTextOutA', dc, 0, 0, some[0], some[0].length - 1, 0, 0, 0);
      p.end(`${name} ${high} ${heavy}: distances that a call gives`);
      p.call('SelectObject', dc, before);
      p.call('DeleteObject', font);
    }
  },
};

// For a computer that has Japanese fonts, as UGM's of Japan has.
export const FONTS: Sheet = fonts;
export const JAPANESE: Sheet[] = [pages, kinds, pairs];
