// The script of the contribute page (web/site/pages.ts): the report of a person who owns a machine. It fingerprints
// the files they choose, in their browser, and fills in the machine-owner form on GitHub (issues.ts) with what they
// entered and those fingerprints. The page sends nothing anywhere: the person opens the form and sends it.

import { issueLink, MAX_LINK, TITLES, type Fields } from './issues.ts';
import { printLines, printsOf, type Print } from './prints.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const form = $<HTMLFormElement>('owner-form');
const input = (id: string) => $<HTMLInputElement | HTMLTextAreaElement>(`owner-${id}`);
const FIELDS = ['machine', 'model', 'region', 'chips', 'clocks', 'tests'] as const;
const LABELS: Record<(typeof FIELDS)[number] | 'files', string> = {
  machine: 'Machine', model: 'Model and revision', region: 'Region', chips: 'Chips on the board', clocks: 'Crystals and clocks',
  tests: 'Tests I ran on it, and what it did', files: 'Fingerprints of my dumps',
};
let prints: Print[] = [];

function fields(): Fields<'machine-owner'> {
  const out: Fields<'machine-owner'> = {};
  for (const k of FIELDS) out[k] = input(k).value.trim();
  if (prints.length > 0) out.files = printLines(prints);
  return out;
}

// The report as text, for a person to paste into the form when the link cannot carry all of it.
function reportText(): string {
  const f = fields() as Record<string, string | undefined>;
  return (Object.keys(LABELS) as (keyof typeof LABELS)[]).filter((k) => f[k]).map((k) => `### ${LABELS[k]}\n\n${k === 'files' ? `\`\`\`\n${f[k]}\n\`\`\`` : f[k]}`).join('\n\n');
}

function update(): void {
  const f = fields();
  const title = TITLES.machineOwner(f.machine ?? '');
  const full = issueLink('machine-owner', title, f);
  const fits = full.length <= MAX_LINK;
  $<HTMLAnchorElement>('owner-open').href = fits ? full : issueLink('machine-owner', title, { machine: f.machine });
  $('owner-status').textContent = fits ? '' : 'The report is too long to fill in through a link: copy it, open the form, and paste it.';
  const shown = $('owner-prints');
  shown.hidden = prints.length === 0;
  shown.textContent = printLines(prints);
  $<HTMLButtonElement>('owner-clear').disabled = prints.length === 0;
}

$<HTMLInputElement>('owner-files').addEventListener('change', async (e) => {
  const files = (e.target as HTMLInputElement).files;
  if (!files || files.length === 0) return;
  $('owner-status').textContent = `Computing the fingerprints of ${files.length} ${files.length === 1 ? 'file' : 'files'}…`;
  prints = [...prints, ...(await printsOf(files))];
  (e.target as HTMLInputElement).value = '';
  $('owner-status').textContent = '';
  update();
});
$('owner-clear').addEventListener('click', () => { prints = []; update(); });
$('owner-copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(reportText());
    $('owner-status').textContent = 'Copied. Open the report on GitHub and paste it if the form is empty.';
  } catch {
    $('owner-status').textContent = 'This browser did not let the page copy. Select the fingerprints above and copy them yourself.';
  }
});
form.addEventListener('input', update);
form.addEventListener('submit', (e) => e.preventDefault());

const asked = new URLSearchParams(location.search).get('machine');
if (asked) input('machine').value = asked;
form.hidden = false;
update();
