// What a game is like to play, by which a person who does not know the games of the library chooses one: its genres and how
// many people can play it. A served game's setups.json (setup.ts, `games`) and the about.json of a game made in UGM
// (listing.ts) each say it with two fields:
//   genres   one or more of GENRES, the one that fits it best first
//   players  optional: the most people who can play it at one device, where that is more than one

// action: the player must act at the right moment. puzzle: the player works out how to reach what the game asks for.
// adventure: the player explores a place and finds out what is in it. strategy: the player makes plans, and sees later what
// they lead to.
export const GENRES = ['action', 'puzzle', 'adventure', 'strategy'] as const;
export type Genre = (typeof GENRES)[number];
export type Played = { genres: Genre[]; players: number };

export function parsePlayed(o: { genres?: unknown; players?: unknown }, at: string, fail: (why: string) => never): Played {
  const { genres, players = 1 } = o;
  if (!Array.isArray(genres) || genres.length === 0 || new Set(genres).size !== genres.length) return fail(`${at}: genres is not a non-empty list of different genres`);
  for (const g of genres) if (!(GENRES as readonly unknown[]).includes(g)) fail(`${at}: "${String(g)}" is not one of the genres ${GENRES.join(', ')}`);
  if (typeof players !== 'number' || !Number.isInteger(players) || (o.players !== undefined && players < 2)) return fail(`${at}: players is not a whole number above 1`);
  return { genres: genres as Genre[], players };
}

// What the library and the home page let a person choose games by: each genre, and those for more than one player. words: what
// a list of such games is called.
export type Choice = Genre | 'players';
const named = (genre: Genre): string => genre[0].toUpperCase() + genre.slice(1);
const CHOICES: { choice: Choice; words: string; fits: (p: Played) => boolean }[] = [
  ...GENRES.map((g) => ({ choice: g, words: named(g), fits: (p: Played) => p.genres.includes(g) })),
  { choice: 'players', words: '2+ players', fits: (p) => p.players > 1 },
];

// The choices that a game fits; none for what is no game (null).
export const choicesOf = (p: Played | null): Choice[] => CHOICES.filter(({ fits }) => p !== null && fits(p)).map(({ choice }) => choice);
// The choices that some of these games fit, each with its words and how many do.
export const choicesAmong = (list: readonly (Played | null)[]): { choice: Choice; words: string; n: number }[] =>
  CHOICES.map(({ choice, words, fits }) => ({ choice, words, n: list.filter((p) => p !== null && fits(p)).length })).filter(({ n }) => n > 0);

// What a game's card says of it.
export const playedWords = (p: Played): string => [...p.genres.map(named), ...(p.players > 1 ? [`up to ${p.players} players`] : [])].join(' · ');
