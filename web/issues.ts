// The GitHub issue forms through which people tell the project something (.github/ISSUE_TEMPLATE/<form>.yml), and
// the addresses that open one with fields already filled. Every page and the app link to the forms through this
// module, and a check (test/contribute.test.ts) requires each form to have exactly the fields named here. A form is
// opened by the person, in their own browser; nothing is sent from a page.

export const REPOSITORY = 'https://github.com/rdhelms/ugm';

// Each form's fields that a link can fill in, by the id that the form gives each.
//   game-report    how a game ran in UGM on the person's own copy
//   machine-owner  what a person who owns a machine can tell about it, and what they ran on it
//   take-on        a machine, a game or a check that someone means to describe or write: the one issue in which that
//                  effort is coordinated
export const ISSUE_FORMS = {
  'game-report': ['game', 'machine', 'files', 'build', 'outcome', 'what'],
  'machine-owner': ['machine', 'model', 'region', 'chips', 'clocks', 'files', 'tests'],
  'take-on': ['what', 'plan'],
} as const;
export type Form = keyof typeof ISSUE_FORMS;
export type Fields<F extends Form> = Partial<Record<(typeof ISSUE_FORMS)[F][number], string>>;

// The length beyond which a link that fills in a form may be refused by the browser or by GitHub; a longer report is
// copied instead, and pasted into a form opened without it.
export const MAX_LINK = 8000;

// The address that opens a form with its title and fields filled in; empty fields are left out.
export function issueLink<F extends Form>(form: F, title: string, fields: Fields<F> = {}): string {
  const q = new URLSearchParams({ template: `${form}.yml`, title });
  for (const k of ISSUE_FORMS[form]) {
    const v = (fields as Record<string, string | undefined>)[k];
    if (v !== undefined && v !== '') q.set(k, v);
  }
  return `${REPOSITORY}/issues/new?${q.toString()}`;
}

// The address of the issues, open or closed, whose title or text holds `text` exactly.
export const issueSearch = (text: string): string => `${REPOSITORY}/issues?${new URLSearchParams({ q: `is:issue "${text.replace(/"/g, '')}"` }).toString()}`;

// The title of each form's issue, so that the issues about one thing can be found by their titles.
export const TITLES = {
  gameReport: (game: string, machine: string) => `Game report: ${game} on ${machine}`,
  machineOwner: (machine: string) => `Machine owner: ${machine}`,
  takeOn: (what: string) => `Take on: ${what}`,
};
