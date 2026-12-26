// How a search compares what a person types with the names of games and machines: in the library (library.ts) and on the
// progress page's grid (progress.ts). People leave out accents, apostrophes, full stops, hyphens and spaces, and write a
// number in digits or in Roman numerals: "pokemon", "links awakening", "pacman" and "street fighter 2" each find the game.

// A text as a search compares it. plain: in lower case, without accents, apostrophes, quotation marks and full stops, with
// "and" for "&". tight: the letters and digits of its names, one after another, with nothing between them.
export type Searched = { plain: string; tight: string };

export const plain = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f.'’‘"“”]/g, '').replace(/\s*&\s*/g, ' and ').toLowerCase();
const letters = (s: string): string => s.replace(/[^\p{L}\p{N}]/gu, '');

// names: what people call the thing, which its tight form holds; more: other words about it. A tight form of whole
// sentences would hold words that nobody wrote ("has on ice" holds "sonic").
export const searched = (names: string, more = ''): Searched => ({ plain: plain(`${names} ${more}`), tight: letters(plain(names)) });

// Both, one after the other. A word is found in one of them or in the other, never across them.
const both = (a: Searched, b: Searched): Searched => ({ plain: `${a.plain}\n${b.plain}`, tight: `${a.tight}\n${b.tight}` });

const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii', 'xiii', 'xiv', 'xv', 'xvi', 'xvii', 'xviii', 'xix', 'xx'];
const otherNumeral = (word: string): string | null => {
  if (/^\d+$/.test(word)) return ROMAN[Number(word) - 1] ?? null;
  const n = ROMAN.indexOf(word);
  return n < 0 ? null : String(n + 1);
};

// Fewer letters than this are looked for in the plain form alone: the tight one would hold them almost anywhere.
const TIGHT = 4;

// One word that a person typed, as a test of a text: whether a word of the plain form starts with it, or the tight form holds
// it. A number is found whole or as the start of a longer number, not of a word ("3" is not found in "3DS").
export type Word = (t: Searched) => boolean;

export function wordsOf(query: string): Word[] {
  return plain(query).split(/\s+/).filter((w) => letters(w) !== '').map((w): Word => {
    const other = otherNumeral(w);
    const forms = [w.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&') + (/^\d+$/.test(w) ? '(?!\\d*\\p{L})' : ''), ...(other === null ? [] : [`${other}(?![\\p{L}\\p{N}])`])];
    const start = new RegExp(`(?<![\\p{L}\\p{N}])(?:${forms.join('|')})`, 'u');
    const tight = letters(w);
    return (t) => start.test(t.plain) || (tight.length >= TIGHT && t.tight.includes(tight));
  });
}

export const holds = (t: Searched, words: readonly Word[]): boolean => words.every((w) => w(t));

// Whether a search finds a game made for a machine: the game's title holds at least one of the words and, together with
// what the machine is called, all of them, so that "sonic genesis" finds Sonic's games on the Genesis.
export const findsGame = (title: Searched, machine: Searched, words: readonly Word[]): boolean => words.some((w) => w(title)) && holds(both(title, machine), words);
