// What a game has said: the lines of text that its picture shows, one picture after another (src/letters.ts), put together
// into one text to scroll back through. A line that moves up the screen, or that the game writes letter by letter, is one
// line of the text; a line that another takes the place of stays in the text.

import type { Line } from '../src/letters.ts';

// A line that was shown. goes: whether it goes on from the line before it, which had no room for its first word.
export type Said = { id: number; text: string; goes: boolean };
type Row = { text: string; y: number; right: number; height: number; column: number; parts: number; said: Said };

export const MOST_SAID = 500;
const RECENT = 2; // so many new lines may have come since a line went, for it to be the same one when it is back

export class Transcript {
  readonly said: Said[] = [];
  private rows: Row[] = [];
  private gone = new Map<string, { said: Said; at: number }>(); // by the text and place of a line, and how many had come
  private count = 0;
  private right = 0; // how far to the right a line has gone

  // How many lines the picture showed last.
  get now(): number {
    return this.rows.length;
  }

  clear(): void {
    this.said.length = 0;
    this.rows = [];
    this.gone.clear();
    this.right = 0;
  }

  // Takes the lines that the picture shows now, and returns whether the text changed.
  see(lines: readonly Line[]): boolean {
    const old = this.rows;
    const now = rowsOf(lines);
    for (const r of now) this.right = Math.max(this.right, r.right);
    const up = movedUp(old, now);
    const taken = new Set<Row>();
    const from = now.map((r) => {
      const same = old.find((o) => !taken.has(o) && o.text === r.text && o.y === r.y + up) ?? old.find((o) => !taken.has(o) && o.text === r.text && o.y === r.y);
      if (same) taken.add(same);
      return same;
    });
    let changed = false;
    const rows: Row[] = [];
    now.forEach((r, k) => {
      let was = from[k];
      if (!was) {
        // A line that is being written or taken back, one whose numbers count, or, when the others moved up, one that stays.
        const free = (y: number): Row | undefined => old.find((o) => !taken.has(o) && Math.abs(o.y - y) <= 1);
        const written = [free(r.y + up), free(r.y)].find((o) => o && (r.text.startsWith(o.text) || o.text.startsWith(r.text) || numberless(o.text) === numberless(r.text)));
        was = written ?? (up !== 0 ? free(r.y) : undefined);
        if (was) taken.add(was);
      }
      let said = was?.said;
      if (!said) {
        const back = this.gone.get(`${r.y} ${r.text}`);
        if (back && this.count - back.at <= RECENT) said = back.said;
      }
      if (!said) {
        this.said.push(said = { id: ++this.count, text: '', goes: false });
        if (this.said.length > MOST_SAID) this.said.shift();
      }
      const above = rows.at(-1);
      const goes = above !== undefined && this.said[this.said.indexOf(said) - 1] === above.said && this.goesOn(above, r);
      if (said.text !== r.text || said.goes !== goes) {
        // (A line that has moved up keeps what it went on from.)
        if (said.text !== r.text || above) {
          said.goes = goes;
          changed ||= true;
        }
        said.text = r.text;
      }
      rows.push({ ...r, said });
    });
    for (const o of old) if (!taken.has(o)) this.gone.set(`${o.y} ${o.text}`, { said: o.said, at: this.count });
    if (this.gone.size > MOST_SAID) this.gone.clear();
    this.rows = rows;
    return changed;
  }

  // Whether the line had no room for the first word of the one below it. Short lines are the entries of a list instead.
  private goesOn(above: Row, below: { text: string; y: number; column: number; parts: number }): boolean {
    if (above.parts > 1 || below.parts > 1 || below.y - above.y > 1.6 * above.height || above.text.split(' ').length < 3) return false;
    const word = below.text.split(' ', 1)[0];
    if (!/^[\p{L}\p{N}"'(]/u.test(word)) return false; // such as the > at which the person types
    return above.right + (word.length + 1) * above.column >= this.right;
  }
}

const numberless = (text: string): string => text.replace(/\d+/g, '0').replace(/\s+/g, ' ');

// The rows that lines are in, from the top: what is beside each other is one row.
function rowsOf(lines: readonly Line[]): Omit<Row, 'said'>[] {
  const rows: { parts: Line[]; y: number; height: number }[] = [];
  for (const l of lines) {
    const row = rows.find((r) => Math.abs(r.y + r.height / 2 - (l.y + l.height / 2)) <= Math.min(r.height, l.height) / 3);
    if (row) row.parts.push(l);
    else rows.push({ parts: [l], y: l.y, height: l.height });
  }
  return rows.sort((a, b) => a.y - b.y).map(({ parts, y, height }) => {
    parts.sort((a, b) => a.x - b.x);
    const last = parts.at(-1)!;
    // The mark at which the person types comes and goes.
    const text = parts.map((p) => p.text).join('   ').replace(/(?<=[^_])_$/, '').trimEnd();
    return { text, y, height, parts: parts.length, right: last.x + last.width, column: last.width / Math.max(1, last.text.length) };
  }).filter((r) => r.text !== '');
}

// How far up the picture's lines have moved: as most of what they say has.
function movedUp(old: readonly Row[], now: readonly { text: string; y: number }[]): number {
  const said = new Map<number, number>([[0, 0.5]]);
  for (const o of old) for (const r of now) if (o.text === r.text && o.y >= r.y) said.set(o.y - r.y, (said.get(o.y - r.y) ?? 0) + r.text.length);
  return [...said].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
}

// The paragraphs of the text: each line that goes on from the one before it is in one with it.
export function paragraphsOf(said: readonly Said[]): { id: number; text: string }[] {
  const out: { id: number; text: string }[] = [];
  said.forEach((s, k) => {
    const last = out.at(-1);
    if (last && s.goes && k > 0) last.text += ` ${s.text}`;
    else out.push({ id: s.id, text: s.text });
  });
  return out;
}
