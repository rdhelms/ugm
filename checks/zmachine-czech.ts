// Runs two test programs on the Z-machine (machines/zmachine), fetched at test time:
//
// czech, the Comprehensive Z-machine Emulation CHecker by Amir Karger, on the machines of versions 3, 4, 5 and 8:
// - czech.z3, czech.z4 and czech.z8, czech 0.8 compiled for versions 3, 4 and 8, from the repository of the encrusted
//   interpreter at a fixed revision, which carries them with czech's licence (tests/README.czech.txt);
// - czech.z5, and czech.out3, czech.out4, czech.out5 and czech.out8, the output that czech's author publishes for
//   each version, from czech's own release on the IF Archive (czech_0_8.zip, whose SHA-256 the check requires).
// czech needs no input. The unit of the result is one line of czech.out<version>, laid out on the machine's 80
// columns by the rule by which the machine breaks lines between words: it passes when it is a line of the
// transcript, in order (by a longest common subsequence). The lines in which czech reports what the interpreter
// writes in the header ("standard", "interpreter", "Flags on", "Flags off", "Screen size", "Default color") are
// left out: they depend on the interpreter, not on the Z-machine.
//
// praxix, a Z-machine unit test by Zarf and Dannii (public domain), on the machine of version 5, from praxix.zip on
// the IF Archive (whose SHA-256 the check requires), which holds praxix.z5 and its source. The check types "all"
// and return, and praxix runs each of its groups of tests and ends with "All tests passed." or with the groups in
// which tests failed. The unit of the result is one group of tests, as praxix's welcome lists them: it passes
// when praxix ends and does not list it as failed.
//
// The check reads the text of each frame back from its pixels, through the font the machine draws with
// (machines/kit/font.ugm), and rebuilds the whole of the text that passed through the lower window: the machine
// scrolls it at most once in a frame.

import { elaborate, type Source } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { compiled } from '../src/compile.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { unzip } from './formats.ts';

export const STORY_REVISION = '6fbe4f93fb3e75bac4614bfd489db12d5e250c4b';
const STORIES = `https://raw.githubusercontent.com/DeMille/encrusted/${STORY_REVISION}/tests`;
const RELEASE = 'https://ifarchive.org/if-archive/infocom/interpreters/tools/czech_0_8.zip';
const RELEASE_SHA256 = 'd0795723e98563050575c4d3c08fdd29ade2543e132d8190255763e3bf6fef6a';
const PRAXIX = 'https://ifarchive.org/if-archive/infocom/interpreters/tools/praxix.zip';
const PRAXIX_SHA256 = 'c654d656fb426ae1b386e5ab9c44cc5062eade4a8c3bce69c9e61191221501ad';
export const FILES = ['machines/zmachine/zmachine.ugm', 'machines/kit/font.ugm'];

export const COLS = 80;
export const ROWS = 25;
const FRAME_TICKS = 4096;
const MAX_FRAMES = 60 * 120;
const QUIET_FRAMES = 120; // the run ends when the screen has not changed for this many frames

// The text of a screen, row by row, read back through the font (codes 0x20 to 0x7E); a cell that is no glyph reads
// as "\u0000". Reverse video reads as the glyph it reverses.
export function screenReader(fontSource: string): (rgba: Uint8Array) => string[] {
  const body = fontSource.slice(fontSource.indexOf('const FONT'), fontSource.indexOf('];'));
  const rows = [...body.slice(body.indexOf('[')).matchAll(/0b([01]{8})/g)].map((m) => parseInt(m[1], 2));
  const glyphs = new Map<string, string>();
  for (let c = 0x20; c <= 0x7e; c++) {
    const g = rows.slice((c - 0x20) * 8, (c - 0x1f) * 8);
    glyphs.set(g.join(','), String.fromCharCode(c));
    glyphs.set(g.map((r) => r ^ 0xff).join(','), String.fromCharCode(c));
  }
  return (rgba) => {
    const out: string[] = [];
    for (let r = 0; r < ROWS; r++) {
      let line = '';
      for (let c = 0; c < COLS; c++) {
        const g: number[] = [];
        for (let y = 0; y < 8; y++) {
          let bits = 0;
          for (let x = 0; x < 8; x++) bits = (bits << 1) | (rgba[(((r * 8 + y) * COLS * 8) + c * 8 + x) * 4] > 0x80 ? 1 : 0);
          g.push(bits);
        }
        line += glyphs.get(g.join(',')) ?? '\u0000';
      }
      out.push(line.trimEnd());
    }
    return out;
  };
}

// A line of text as the machine lays it out on rows of `cols` columns: a word that does not fit on the row goes to
// the next; a space at the end of a full row starts the next row and is not drawn; a word longer than a row is cut.
export function layOut(line: string, cols: number): string[] {
  const out: string[] = [];
  let row = '';
  for (const token of line.match(/ |[^ ]+/g) ?? []) {
    if (token === ' ') {
      if (row.length === cols) { out.push(row); row = ''; } else row += ' ';
      continue;
    }
    for (let k = 0; k < token.length; k += cols) {
      const word = token.slice(k, k + cols);
      if (row.length + word.length > cols) { out.push(row); row = ''; }
      row += word;
    }
  }
  out.push(row);
  return out.map((r) => r.trimEnd());
}

// Rebuilds the text that passed through the lower window (rows `top` to ROWS - 1) from successive screens, each
// at most one scroll after the one before: a screen has scrolled when more of its rows are the rows below them
// in the screen before than are the same rows. The transcript is the rows that scrolled off the top, then the last
// screen, without the empty rows that begin and end it.
export function transcript(screens: string[][], top: number): string[] {
  const lines: string[] = [];
  let before = screens[0].slice(top);
  const n = before.length;
  for (const screen of screens.slice(1)) {
    const now = screen.slice(top);
    const same = now.filter((l, i) => l === before[i]).length;
    const moved = now.slice(0, n - 1).filter((l, i) => l === before[i + 1]).length;
    if (moved > same) lines.push(before[0]);
    before = now;
  }
  lines.push(...before);
  while (lines.length > 0 && lines[0] === '') lines.shift();
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

// The lines of `expected` that a longest common subsequence with `got` keeps.
export function matched(expected: string[], got: string[]): boolean[] {
  const w = got.length + 1;
  const len = new Uint16Array((expected.length + 1) * w);
  for (let i = expected.length - 1; i >= 0; i--) {
    for (let j = got.length - 1; j >= 0; j--) {
      len[i * w + j] = expected[i] === got[j] ? len[(i + 1) * w + j + 1] + 1 : Math.max(len[(i + 1) * w + j], len[i * w + j + 1]);
    }
  }
  const out = expected.map(() => false);
  for (let i = 0, j = 0; i < expected.length && j < got.length;) {
    if (expected[i] === got[j]) { out[i] = true; i++; j++; } else if (len[(i + 1) * w + j] >= len[i * w + j + 1]) i++; else j++;
  }
  return out;
}

const interpreterDependent = (line: string): boolean => /^ {4}(standard|interpreter|Flags on|Flags off|Screen size|Default color)/.test(line);

// Runs a story until its screen stays the same for QUIET_FRAMES frames, and adds each screen that differs from the
// one before to `screens`.
export function screensOf(session: Session, read: (rgba: Uint8Array) => string[], screens: string[][] = []): string[][] {
  let quiet = 0;
  for (let f = 0; f < MAX_FRAMES && quiet < QUIET_FRAMES; f++) {
    const out = session.run(FRAME_TICKS);
    for (const frame of out.frames) {
      const screen = read(frame.rgba);
      const last = screens[screens.length - 1];
      if (last && last.every((l, i) => l === screen[i])) { quiet++; continue; }
      quiet = 0;
      screens.push(screen);
    }
  }
  return screens;
}

// Types `text` on the key matrix `keys`: each character's key is held for one frame and released for one. The bit
// of each key is its place in the machine's table KEYMAP.
export function type(session: Session, text: string): void {
  const keymap = session.design.tables.find((t) => t.name.endsWith('KEYMAP'));
  if (!keymap) throw new Error('the design has no KEYMAP');
  for (const ch of text) {
    const bit = keymap.values.indexOf(BigInt(ch === '\n' ? 13 : ch.charCodeAt(0)));
    if (bit < 0) throw new Error(`no key types ${JSON.stringify(ch)}`);
    session.setInput('keys', 1n << BigInt(bit));
    session.run(FRAME_TICKS);
    session.setInput('keys', 0n);
    session.run(FRAME_TICKS);
  }
}

async function sources(env: CheckEnv): Promise<Source[]> {
  return Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
}

async function fetchZip(env: CheckEnv, url: string, sha: string): Promise<Map<string, Uint8Array>> {
  const zip = await env.fetch(url);
  if (sha256(zip) !== sha) throw new Error(`${url} is not the release the check was written for`);
  return unzip(zip);
}

// The first row of the lower window, below the status line of version 3.
const top = (version: number): number => (version <= 3 ? 1 : 0);

function czech(version: 3 | 4 | 5 | 8): Check {
  return {
    id: `zmachine-czech-v${version}`,
    machine: 'zmachine',
    async run(env: CheckEnv): Promise<CheckResult> {
      const src = await sources(env);
      const release = await fetchZip(env, RELEASE, RELEASE_SHA256);
      const expectedText = new TextDecoder().decode(release.get(`czech.out${version}`));
      const story = version === 5 ? release.get('czech.z5')! : await env.fetch(`${STORIES}/czech.z${version}`);
      const s = new Session(elaborate(src, `zmachine_v${version}`), compiled);
      s.load('story', story);
      const got = transcript(screensOf(s, screenReader(src[1].text)), top(version));
      const expected = expectedText.replace(/\r/g, '').replace(/\n$/, '').split('\n').filter((l) => !interpreterDependent(l)).flatMap((l) => layOut(l, COLS));
      const ok = matched(expected, got);
      const items: ItemResult[] = expected.map((line, k) => ({
        id: `line ${k + 1}: ${line}`,
        passed: ok[k] ? 1 : 0,
        total: 1,
        failures: ok[k] ? [] : ['not in the transcript'],
      }));
      return { check: this.id, unit: 'line', items };
    },
  };
}

export const zmachineCzech3 = czech(3);
export const zmachineCzech4 = czech(4);
export const zmachineCzech5 = czech(5);
export const zmachineCzech8 = czech(8);

export const zmachinePraxix: Check = {
  id: 'zmachine-praxix-v5',
  machine: 'zmachine',
  async run(env: CheckEnv): Promise<CheckResult> {
    const src = await sources(env);
    const release = await fetchZip(env, PRAXIX, PRAXIX_SHA256);
    const s = new Session(elaborate(src, 'zmachine_v5'), compiled);
    s.load('story', release.get('praxix.z5')!);
    const read = screenReader(src[1].text);
    const screens = screensOf(s, read);
    type(s, 'all\n');
    const text = transcript(screensOf(s, read, screens), 0).join(' ').replace(/ +/g, ' ');
    const options = /one of the following test options: (.*?)\./.exec(text);
    if (!options) throw new Error('praxix did not list its tests');
    const groups = options[1].split(', ').map((g) => g.replace(/^"(.*)"$/, '$1'));
    const end = /All tests passed\.|\d+ tests failed overall: (.*?)\./.exec(text.slice(options.index));
    const failed = new Map<string, string>();
    for (const f of end?.[1]?.split(', ') ?? []) {
      const m = /^(.*) \((\d+)\)$/.exec(f);
      if (m) failed.set(m[1], `${m[2]} tests failed`);
    }
    const items: ItemResult[] = groups.map((g) => {
      const why = end === null ? 'praxix did not end' : failed.get(g);
      return { id: g, passed: why ? 0 : 1, total: 1, failures: why ? [why] : [] };
    });
    return { check: this.id, unit: 'group', items };
  },
};
