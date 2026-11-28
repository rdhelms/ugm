// Runs czech, the Comprehensive Z-machine Emulation CHecker by Amir Karger, on the Z-machine of version 3
// (machines/zmachine, root zmachine_v3), fetched at test time:
//
// - czech.z3, czech 0.8 compiled for version 3, from the repository of the encrusted interpreter at a fixed revision,
//   which carries it with czech's licence (tests/README.czech.txt);
// - czech.out3, the output that czech's author publishes for version 3, from czech's own release on the IF Archive
//   (czech_0_8.zip, whose SHA-256 the check requires).
//
// czech needs no input. The check reads the text of each frame back from its pixels, through the font the machine
// draws with (machines/kit/font.ugm), and rebuilds the whole of the text that scrolled through the lower window: the
// machine scrolls it at most once in a frame. czech.out3 is laid out on the machine's 80 columns by the rule by
// which the machine breaks lines between words. The unit of the result is one line of czech.out3: it passes when it
// is a line of the transcript, in order (by a longest common subsequence). The lines in which czech reports what the
// interpreter writes in the header ("standard", "interpreter", "Flags on", "Flags off") are left out of czech.out3:
// they depend on the interpreter, not on the Z-machine.

import { elaborate, Session, sha256 } from '../src/index.ts';
import { compiled } from '../src/compile.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { unzip } from './formats.ts';

export const STORY_REVISION = '6fbe4f93fb3e75bac4614bfd489db12d5e250c4b';
const STORY = `https://raw.githubusercontent.com/DeMille/encrusted/${STORY_REVISION}/tests/czech.z3`;
const RELEASE = 'https://ifarchive.org/if-archive/infocom/interpreters/tools/czech_0_8.zip';
const RELEASE_SHA256 = 'd0795723e98563050575c4d3c08fdd29ade2543e132d8190255763e3bf6fef6a';
const FILES = ['machines/zmachine/zmachine.ugm', 'machines/kit/font.ugm'];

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

// Rebuilds the text that scrolled through the lower window (rows `top` to ROWS - 1) from successive screens, each
// at most one scroll after the one before.
export function transcript(screens: string[][], top: number): string[] {
  const lines: string[] = [];
  let before = screens[0].slice(top);
  const n = before.length;
  for (const screen of screens.slice(1)) {
    const now = screen.slice(top);
    const same = now.slice(0, n - 1).every((l, i) => l === before[i]);
    const scrolled = now.slice(0, n - 2).every((l, i) => l === before[i + 1]) && now[n - 2].startsWith(before[n - 1]);
    if (!same && !scrolled) throw new Error('the lower window changed by more than one scroll between frames');
    if (!same) lines.push(now[n - 2]);
    before = now;
  }
  lines.push(before[n - 1]);
  while (lines.length > 0 && lines[0] === '') lines.shift();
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

const interpreterDependent = (line: string): boolean => /^ {4}(standard|interpreter|Flags on|Flags off)/.test(line);

// Runs a story that needs no input until its screen stays the same for QUIET_FRAMES frames, and returns its screens.
export function screensOf(session: Session, read: (rgba: Uint8Array) => string[]): string[][] {
  const screens: string[][] = [];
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

export const zmachineCzech: Check = {
  id: 'zmachine-czech-v3',
  machine: 'zmachine',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const release = await env.fetch(RELEASE);
    if (sha256(release) !== RELEASE_SHA256) throw new Error(`${RELEASE} is not the release the check was written for`);
    const expectedText = new TextDecoder().decode((await unzip(release)).get('czech.out3'));
    const story = await env.fetch(STORY);
    const s = new Session(elaborate(sources, 'zmachine_v3'), compiled);
    s.load('story', story);
    const got = transcript(screensOf(s, screenReader(sources[1].text)), 1);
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
