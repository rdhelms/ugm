// "Find and change the words" on the Play page: a person types words that the game shows, the worker finds where the
// machine keeps them (src/words.ts), and the texts written in the same letters are listed, to be read and changed in the
// running game. A change to the content that the person loaded is kept as the changed bytes are (causes.ts), as a part of
// their mod.

import { el, make } from './dom.ts';
import { targetName } from './causes.ts';
import { TEXTS_LISTED, type ByteAt, type ToRunner, type WordsView } from './protocol.ts';
import { byteOf, codesFor, isAscii, joinAlphabets, type Alphabet, type Text, type WordPlace } from '../src/words.ts';
import type { Found } from '../src/search.ts';

const whereText = ({ place, target, shown }: WordsView): string => {
  const { step } = place.alphabet;
  const as = `${isAscii(place.alphabet) ? 'in ASCII' : 'in codes of the game’s own'}${step > 1 ? `, a letter every ${step} bytes` : ''}`;
  return `${shown ? 'what the game shows · ' : ''}${target ? targetName(target) : place.path} · 0x${byteOf(place.alphabet, place.at).toString(16).toUpperCase()} · ${as}`;
};

// A text with a dot for each code that is not known.
const plain = (text: string): string => text.replace(/\{[0-9A-F]{2}\}/g, '·');

// The characters whose codes are known, those that follow each other as the first and the last of them.
function charactersKnown(a: Alphabet): string {
  const points = Object.keys(a.codes).map((c) => c.codePointAt(0)!).sort((x, y) => x - y);
  const rows: [number, number][] = [];
  for (const p of points) {
    const last = rows.at(-1);
    // (A row does not go on from a sign into the letters.)
    if (last && last[1] === p - 1 && kindOf(p) === kindOf(p - 1)) last[1] = p;
    else rows.push([p, p]);
  }
  const name = (p: number): string => (p === 32 ? 'space' : String.fromCodePoint(p));
  return rows.map(([from, to]) => (to - from < 2 ? [...new Set([from, to])].map(name).join(' ') : `${name(from)}–${name(to)}`)).join(' ');
}
const kindOf = (p: number): string => { const c = String.fromCodePoint(p); return p === 32 ? 'space' : /\d/.test(c) ? 'digit' : /\p{Lu}/u.test(c) ? 'capital' : /\p{L}/u.test(c) ? 'letter' : 'sign'; };

export class Words {
  private readonly post: (m: ToRunner) => void;
  private readonly ask: (f: Found, name: string) => void; // asks what last changed a place (causes.ts)
  private places: WordsView[] = [];
  private count = 0;
  private chosen: WordsView | null = null;
  private known: Alphabet | null = null; // of the places chosen so far
  private id = 0; // of the last question for texts
  private rooms = new Map<string, number>(); // how many characters a changed text had, by its place
  private own = 0; // the changes made here whose answers have not come

  constructor(post: (m: ToRunner) => void, ask: (f: Found, name: string) => void) {
    this.post = post;
    this.ask = ask;
    const words = el<HTMLInputElement>('words-value');
    el('words-look').onclick = () => {
      const text = words.value.trim();
      words.classList.toggle('invalid', [...text].length < 2);
      if ([...text].length < 2) return words.focus();
      el('words-count').textContent = 'Looking…';
      delete el('words-count').dataset.count;
      this.post({ t: 'words', words: text, known: this.known });
    };
    words.onkeydown = (e) => { if (e.key === 'Enter') el('words-look').click(); };
    let typing: ReturnType<typeof setTimeout> | undefined;
    el('words-holding').oninput = () => {
      clearTimeout(typing);
      typing = setTimeout(() => this.list(), 200);
    };
  }

  // A machine was opened.
  open(): void {
    this.places = [];
    this.chosen = this.known = null;
    this.rooms.clear();
    this.own = this.count = 0;
    this.id++;
    el<HTMLInputElement>('words-holding').value = '';
    el('words-count').textContent = '';
    delete el('words-count').dataset.count;
    this.render();
  }

  found(count: number, list: WordsView[]): void {
    this.places = list;
    this.count = count;
    el('words-count').dataset.count = String(count);
    el('words-count').textContent = count === 0 ? 'Not found. Type them as the game shows them now, all from one line, or try one word alone. Some games keep words as pictures or packed together, and those are not found.'
      : count === 1 ? 'Found in one place.'
      : list[0].shown ? `Found in ${count.toLocaleString('en')} places. The words that the game shows now came from the first: a copy of the machine played the last moments again with it changed, and showed something else.`
      : `Found in ${count.toLocaleString('en')} places${count > list.length ? `, of which these are the likeliest` : ', the likeliest first'}. In the right one, the words around them make sense too.`;
    this.choose(list[0] ?? null);
  }

  private choose(v: WordsView | null): void {
    this.chosen = v;
    if (v) this.known = (this.known && joinAlphabets(this.known, v.place.alphabet)) ?? v.place.alphabet;
    this.render();
    this.list();
  }

  private render(): void {
    el('words-places').replaceChildren(...this.places.map((v) => {
      const show = make('button', { className: 'button small', ariaPressed: String(v === this.chosen) }, 'Show its texts');
      show.onclick = () => this.choose(v);
      const where = whereText(v);
      return make('li', { dataset: { memory: v.place.path } }, make('span', { className: 'words-around' }, plain(v.around[0]), make('strong', {}, v.around[1]), plain(v.around[2])), make('span', { className: 'state-meta', title: where }, where), make('span', { className: 'state-actions' }, show));
    }));
    el('words-part').hidden = this.chosen === null;
    if (!this.chosen) return void el('words-texts').replaceChildren();
    el('words-known').textContent = isAscii(this.known!) ? '' : `The game’s codes are known for ${charactersKnown(this.known!)}. For others, find words that have them.`;
    el('words-run-only').hidden = this.chosen.target !== null;
  }

  // The place whose texts are shown, in the letters known so far.
  private get place(): WordPlace {
    return { ...this.chosen!.place, alphabet: this.known! };
  }

  private list(): void {
    if (this.chosen) this.post({ t: 'texts', id: ++this.id, place: this.place, holding: el<HTMLInputElement>('words-holding').value });
  }

  listed(id: number, count: number, list: Text[]): void {
    if (id !== this.id || !this.chosen) return;
    el('words-listed').textContent = count === 0 ? 'No text.' : count > TEXTS_LISTED ? `${count.toLocaleString('en')} texts, of which these ${TEXTS_LISTED} are nearest to the words found.` : `${count} ${count === 1 ? 'text' : 'texts'}, those nearest to the words found first.`;
    el('words-texts').replaceChildren(...list.map((t) => this.row(t)));
  }

  // Bytes of the content were changed, here or elsewhere.
  patched(): void {
    if (this.own > 0) this.own--;
    else this.list();
  }

  private bytesAt(at: number, codes: readonly number[]): { byte: ByteAt; value: number }[] {
    const { place, width, target } = this.chosen!;
    const per = Math.ceil(width / 8);
    return codes.map((value, k) => {
      const offset = byteOf(place.alphabet, at, k);
      return { byte: { path: place.path, index: Math.floor(offset / per), width, byte: offset % per, content: target === null ? null : { target, offset } }, value };
    });
  }

  private row(t: Text): HTMLElement {
    const at = `${this.chosen!.place.path} ${t.at}`;
    const room = Math.max(t.length, this.rooms.get(at) ?? 0);
    let now = t.text;
    const field = make('input', { className: 'text words', value: now, ariaLabel: `Text, ${room} characters`, autocomplete: 'off', spellcheck: false });
    const set = make('button', { className: 'button small', disabled: true }, 'Change');
    const said = make('span', { className: 'words-said muted' });
    const say = (text: string, wrong: boolean): void => {
      said.textContent = text;
      field.classList.toggle('invalid', wrong);
    };
    const codes = (): number[] | null => {
      try {
        const c = codesFor(this.known!, field.value, room);
        say(`room for ${room}`, false);
        return c;
      } catch (e) {
        say((e as Error).message, true);
        return null;
      }
    };
    say(`room for ${room}`, false);
    field.oninput = () => {
      const c = codes();
      set.disabled = c === null || field.value === now;
    };
    set.onclick = () => {
      const c = codes();
      if (!c) return;
      const text = { was: now, now: field.value };
      if (this.chosen!.target !== null) this.own++;
      this.post({ t: 'patch', bytes: this.bytesAt(t.at, c), text });
      this.rooms.set(at, room);
      now = field.value;
      set.disabled = true;
      say('changed', false);
    };
    field.onkeydown = (e) => { if (e.key === 'Enter' && !set.disabled) set.click(); };
    const row = make('li', { dataset: { text: now } }, field, said, set);
    if (this.chosen!.target === null) {
      const wrote = make('button', { className: 'button small', title: 'What the game last computed its first letter from' }, 'What wrote it?');
      const [{ byte }] = this.bytesAt(t.at, [0]);
      wrote.onclick = () => this.ask({ path: byte.path, index: byte.index, width: byte.width, form: { kind: 'number', parts: 1, low: true }, value: 0 }, `the first letter of “${now}”`);
      row.append(wrote);
    }
    return row;
  }
}
