// The words of the progress page's grid of every machine and game (web/site/catalog.ts): its kinds of machine and
// the levels of what UGM has done about each tile. The site's pages and the grid's script (progress.ts) share them.

export const KINDS = ['console', 'handheld', 'computer', 'arcade', 'engine', 'processor', 'chip', 'device'] as const;
export type Kind = (typeof KINDS)[number];

// The words for each kind: [one, many].
export const KIND_WORDS: Record<Kind, [string, string]> = {
  console: ['Console', 'Consoles'],
  handheld: ['Handheld', 'Handhelds'],
  computer: ['Computer', 'Computers'],
  arcade: ['Arcade board', 'Arcade boards'],
  engine: ['Engine', 'Engines and virtual machines'],
  processor: ['Processor', 'Processors'],
  chip: ['Chip', 'Chips'],
  device: ['Card or device', 'Cards and devices'],
};

// What UGM has done about an entry of the catalog or a game, as the repository shows it (catalog.ts, statusOf):
//   none       no description of it is in the repository; for a game, none of the machine it was made for
//   described  a directory of machines/ describes it; for a game, one describes the machine it was made for, so
//              anyone with their own copy of the game can run it
//   tested     claims compare it with evidence: at least one claim, each rerun by a check
//   verified   every one of those claims gives its full total, and at least one of them takes its expected results from
//              the original itself
//   made       it was made in UGM, so it is itself the original
export const LEVELS = ['none', 'described', 'tested', 'verified', 'made'] as const;
export type Level = (typeof LEVELS)[number];

// The class that marks each level's tiles in the page and in the style sheet.
export const LEVEL_CLASS: Record<Level, string> = { none: 'l0', described: 'l1', tested: 'l2', verified: 'l3', made: 'lm' };

// Each level's words: what a machine at that level is called, what a game at that level is called, and what it means.
export const LEVEL_WORDS: Record<Level, { machine: string; game: string; means: string }> = {
  none: { machine: 'Not described yet', game: 'Waiting for its machine', means: 'No description of it is in UGM yet. For a game: no description of the machine it was made for is in UGM yet.' },
  described: { machine: 'Described', game: 'Its machine is described', means: 'Its description is in UGM, and it runs in Play. For a game: the machine it was made for is described, so anyone with their own copy can run it and report how it went.' },
  tested: { machine: 'Tested', game: 'Tested', means: 'At least one claim compares it with evidence, and every claim\'s check reruns each night.' },
  verified: { machine: 'Verified', game: 'Verified', means: 'Every one of its claims gives its full total, checked at the commit this site was built from, and at least one of them takes its expected results from the original itself: recorded from it, checked on it, or derived from its own code.' },
  made: { machine: 'Made in UGM', game: 'Made in UGM', means: 'It was made in UGM, so it is the original, and there is nothing to compare it with.' },
};
