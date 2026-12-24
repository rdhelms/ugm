// "What changed it?" on the Play page: what last changed a number of the running game, as src/cause.ts finds it in the
// worker, from which the person can go on to what changed the things that it was computed from; the changes of one byte
// that would have stopped it; which other numbers decided that it came just then, and the changes of one byte that move
// such a condition; and the bytes of the game that the person has changed, here, as words (words.ts), in a picture
// (paint.ts) or in music (tune.ts), which are part of their mod.

import { el, make } from './dom.ts';
import { numberOf, type Named } from './rules.ts';
import type { ByteAt, CauseView, Changed, FormulaPiece, FromRunner, ReasonView, StopView, ToRunner, ValueAt } from './protocol.ts';
import { expressionOf, valueOf, type Found } from '../src/search.ts';
import { conditionOf, edgesOf, type Edge } from '../src/condition.ts';
import type { Edit, Mod } from '../src/mod.ts';

type Told = Extract<FromRunner, { t: 'cause' | 'stops' | 'why' | 'moves' | 'patched' }>;
// A byte of the game's content that the person changed, and what it is now; and the text, the picture or the music that it is a part of,
// if they changed it as one.
type Patch = { target: string; offset: number; value: number; text: Changed | null };
// A question asked: of what, by the name that the person sees, and its answer when it has come.
type Step = { of: ValueAt; name: string; named: Named | null; cause: CauseView | null; why: string | null };

const hex = (v: number, digits = 2): string => `0x${v.toString(16).toUpperCase().padStart(digits, '0')}`;
const byteName = (b: ByteAt): string => (b.content ? contentName(b.content) : `${b.path}[${hex(b.index, 1)}]${b.width > 8 ? `, byte ${b.byte}` : ''}`);
export const targetName = (target: string): string => target.replace(/^storage:/, 'the ').replace(/_/g, ' ');
const contentName = (c: { target: string; offset: number }): string => `byte ${hex(c.offset, 1)} of ${targetName(c.target)}`;
const secondsAgo = (s: number): string => (s < 0.05 ? 'just now' : `${s < 10 ? s.toFixed(1) : Math.round(s)} seconds ago`);

export type CauseHost = {
  post: (m: ToRunner) => void;
  // The name that the rules give the place of an expression, if any.
  nameOf: (expression: string) => string | null;
  // Holds what the machine keeps at a place at a value, by a rule; and whether rules can be written here.
  hold: (f: Found, value: bigint) => void;
  canHold: () => boolean;
  // Changes bytes of a content in the game that the person is making; false when it is not in such a game.
  own: (target: string, bytes: { offset: number; value: number }[]) => boolean;
  // The person's changed bytes are others now.
  changed: () => void;
};

export class Causes {
  private readonly host: CauseHost;
  private steps: Step[] = [];
  private id = 0; // of the last question
  private stops: StopView[] | 'looking' | null = null;
  private why: ReasonView[] | 'looking' | null = null;
  private moves: { of: number; stops: StopView[] | 'looking' } | null = null; // of which reason, and what was found
  private patches: Patch[] = [];
  private prints: Record<string, string> = {}; // the fingerprint of the unchanged content of each target

  constructor(host: CauseHost) {
    this.host = host;
  }

  // The fingerprints that a mod with these edits names.
  get base(): Record<string, string> {
    return Object.fromEntries(this.patches.map((p) => [p.target, this.prints[p.target]]));
  }

  // The changed bytes, as a mod's edits.
  get edits(): Edit[] {
    return this.patches.map((p) => ({ target: p.target, offset: p.offset, bytes: p.value.toString(16).padStart(2, '0') }));
  }

  // The machine started, with this mod.
  started(mod: Mod | null): void {
    this.prints = { ...mod?.base };
    // The mod says nothing of texts, but the bytes that it holds may be those of texts that the person changed just now.
    const texts = new Map(this.patches.map((p) => [`${p.target} ${p.offset} ${p.value}`, p.text]));
    this.patches = (mod?.edits ?? []).flatMap((e) => ('target' in e ? e.bytes.match(/../g)!.map((b, i) => ({ target: e.target, offset: e.offset + i, value: parseInt(b, 16), text: texts.get(`${e.target} ${e.offset + i} ${parseInt(b, 16)}`) ?? null })) : []));
    this.forget();
    this.renderPatches();
  }

  // What the machine went through before is no longer known to it.
  forget(): void {
    this.steps = [];
    this.stops = this.why = this.moves = null;
    this.render();
  }

  // Asks what changed a value; `after`: the step whose formula names it, before whose tick the change is looked for.
  ask(of: ValueAt, name: string, named: Named | null = null, after: Step | null = null): void {
    this.steps = [...(after ? this.steps.slice(0, this.steps.indexOf(after) + 1) : []), { of, name, named, cause: null, why: null }];
    this.stops = this.why = this.moves = null;
    this.host.post({ t: 'cause', id: ++this.id, of, until: after?.cause ? after.cause.tick : null });
    this.render();
  }

  told(m: Told): void {
    if (m.t === 'patched') {
      for (const target of new Set(m.bytes.map((b) => b.target))) {
        const bytes = m.bytes.filter((b) => b.target === target);
        if (this.host.own(target, bytes)) continue;
        this.prints[target] = m.prints[target];
        const of = new Set(bytes.map((b) => b.offset));
        // A text that is changed again is told from what it was first.
        const { text: now } = m;
        const before = now && 'now' in now && this.patches.flatMap((p) => (p.target === target && of.has(p.offset) && p.text && 'now' in p.text && p.text.now === now.was ? [p.text] : []))[0];
        const text = before ? { was: before.was, now: now.now } : now;
        this.patches = this.patches.filter((p) => p.target !== target || !of.has(p.offset));
        for (const { offset, value, base } of bytes) if (value !== base) this.patches.push({ target, offset, value, text });
      }
      this.renderPatches();
      return this.host.changed();
    }
    if (m.id !== this.id) return;
    if (m.t === 'cause') Object.assign(this.steps.at(-1)!, { cause: m.cause, why: m.why });
    else if (m.t === 'why') this.why = m.reasons;
    else if (m.t === 'moves') this.moves = { of: m.of, stops: m.stops };
    else this.stops = m.stops;
    this.render();
  }

  // Puts every changed byte back in the running machine.
  discard(): void {
    if (this.patches.length > 0) this.putBack(this.patches);
  }

  private putBack(patches: Patch[]): void {
    this.host.post({ t: 'patch', text: null, bytes: patches.map((p) => ({ byte: { path: '', index: 0, width: 8, byte: 0, content: { target: p.target, offset: p.offset } }, value: null })) });
  }

  private set(byte: ByteAt, value: number, whole: bigint): void {
    const c = byte.content;
    if (c) return this.host.post({ t: 'patch', bytes: [{ byte, value }], text: null });
    // What the machine itself writes would be written again when the game starts, so a rule holds it.
    this.host.hold({ path: byte.path, index: byte.index, width: byte.width, form: { kind: 'number', parts: 1, low: true }, value: 0 }, whole);
  }

  // ----- showing -----

  private shown(s: Step, bits: bigint): string {
    const c = s.cause!;
    const v = s.named ? numberOf(s.named, c.width, bits) : c.form ? valueOf(c.form, c.width / c.form.parts, bits) : Number(bits);
    return v === null ? `0x${bits.toString(16).toUpperCase()}` : String(v);
  }

  private placeName(expression: string): string {
    return this.host.nameOf(expression) ?? expression.replaceAll('machine.', '');
  }

  private piece(p: FormulaPiece, s: Step): Node | string {
    if (p.from.length > 0) return make('span', { className: 'cause-number', title: `From ${p.from.map(byteName).join(', ')}` }, p.text);
    if (!p.cell) return p.text.replaceAll('machine.', '');
    const cell = p.cell;
    const name = this.placeName(expressionOf(cell));
    const b = make('button', { className: 'link', title: `What changed ${name} before that?` }, name);
    b.onclick = () => this.ask({ found: cell }, name, null, s);
    return b;
  }

  private render(): void {
    const items = this.steps.map((s, k) => {
      const li = make('li', { dataset: { cause: s.name } });
      if (!s.cause) {
        li.append(make('p', {}, s.why === null ? `Looking for what changed ${s.name}…` : `${s.name}: ${s.why}`));
        return li;
      }
      const c = s.cause;
      const go = make('button', { className: 'button small', title: 'Go back to just before the change, and pause there' }, 'Go back to it');
      go.onclick = () => this.host.post({ t: 'go', tick: c.tick });
      li.append(make('p', {}, make('strong', {}, s.name), ` went from ${this.shown(s, c.was)} to ${this.shown(s, c.now)}${c.ago === null ? '' : `, ${secondsAgo(c.ago)}`}. `, go));
      li.append(...c.writes.map((w) => make('code', { className: 'cause-formula' }, `${this.placeName(w.place)} = `, ...w.formula.map((p) => this.piece(p, s)))));
      if (c.writes.length === 0) li.append(make('p', { className: 'note' }, 'It came with something that was loaded or set, and not from the game.'));
      // The numbers of the formula that the game's content holds, which the person can change.
      const from = c.writes.flatMap((w) => w.formula.flatMap((p) => p.from)).filter((b, i, all) => all.findIndex((x) => byteName(x) === byteName(b)) === i);
      for (const b of from) li.append(this.number(b));
      if (k === this.steps.length - 1 && c.writes.length > 0) li.append(this.reasons(s), this.stopping());
      return li;
    });
    el('causes').replaceChildren(...items);
  }

  // A byte that a number of the formula came from, with a field that changes it.
  private number(b: ByteAt & { value: number }): HTMLElement {
    const field = make('input', { className: 'text number', inputMode: 'numeric', placeholder: 'new value', ariaLabel: `New value of ${byteName(b)}`, autocomplete: 'off' });
    const button = make('button', { className: 'button small' }, 'Set');
    button.onclick = () => {
      const v = /^\s*(0x[0-9a-f]{1,2}|\d{1,3})\s*$/i.test(field.value) ? Number(field.value) : NaN;
      const ok = v <= Math.min(255, 2 ** (b.width - 8 * b.byte) - 1);
      field.classList.toggle('invalid', !ok);
      if (ok) this.set(b, v, BigInt(v));
    };
    field.onkeydown = (e) => { if (e.key === 'Enter') button.click(); };
    return make('p', { className: 'row' }, make('span', { className: 'muted' }, `${byteName(b)[0].toUpperCase()}${byteName(b).slice(1)} holds ${b.value}.`), field, button);
  }

  private stopping(): HTMLElement {
    if (this.stops === 'looking') return make('p', { className: 'note', ariaLive: 'polite' }, 'Trying changes to the game, one byte at a time, on a copy of the machine. The game waits a few seconds.');
    if (this.stops === null) {
      const b = make('button', { className: 'button small', id: 'find-stops' }, 'Find a way to stop it');
      b.onclick = () => {
        this.stops = 'looking';
        this.look({ t: 'stops', id: this.id + 1 });
      };
      return make('p', {}, b);
    }
    const stops = this.stops.filter((x) => x.byte.content || this.host.canHold());
    if (stops.length === 0) return make('p', { className: 'note' }, 'No change of one byte was found that stops it and leaves the rest of the game as it is.');
    return make('div', {}, make('p', { className: 'note' }, 'A copy of the machine played that moment again. With any one of these changes, the number stayed as it was.'), this.changes('stops', stops));
  }

  // Asks the worker for something that takes it a while. (The page shows that before the machine is held up.) What was
  // still being looked for before is not answered any more.
  private look(m: Extract<ToRunner, { t: 'stops' | 'why' | 'moves' }>): void {
    this.id = m.id;
    if (this.stops === 'looking' && m.t !== 'stops') this.stops = null;
    if (this.why === 'looking' && m.t !== 'why') this.why = null;
    if (this.moves?.stops === 'looking' && m.t !== 'moves') this.moves = null;
    this.render();
    this.host.post(m);
  }

  // Changes of one byte that were found, each with a button that makes it.
  private changes(id: string, stops: StopView[]): HTMLElement {
    return make('ol', { id, className: 'states stops' }, ...stops.map((x) => {
      const use = make('button', { className: 'button small' }, 'Use it');
      use.onclick = () => this.set(x.byte, x.now, BigInt(x.value));
      const name = byteName(x.byte);
      return make('li', {}, make('span', { className: 'state-tick' }, `${hex(x.was)} → ${hex(x.now)}`),
        make('span', { className: 'state-meta', title: name }, `${name} · ${x.others === 0 ? 'nothing else' : `${x.others} other ${x.others === 1 ? 'place' : 'places'}`} changed soon after`),
        make('span', { className: 'state-actions' }, use));
    }));
  }

  // ----- why it came just then -----

  private reasons(s: Step): HTMLElement {
    if (this.why === 'looking') return make('p', { className: 'note', ariaLive: 'polite' }, 'Trying other values in the other numbers that the game keeps, on a copy of the machine. The game waits a few seconds.');
    if (this.why === null) {
      const b = make('button', { className: 'button small', id: 'find-why' }, 'Why just then?');
      b.onclick = () => {
        this.why = 'looking';
        this.look({ t: 'why', id: this.id + 1 });
      };
      return make('p', {}, b);
    }
    if (this.why.length === 0) return make('p', { className: 'note' }, 'Of the numbers that changed lately, none was found that decided it.');
    return make('div', {}, make('p', { className: 'note' }, 'A copy of the machine played that moment again with other values in its other numbers. The change came only because each of these was so.'),
      make('ol', { id: 'reasons' }, ...this.why.map((r, k) => this.reason(r, k, s))));
  }

  private reason({ place, cell, reason }: ReasonView, k: number, s: Step): HTMLElement {
    const name = this.placeName(place);
    const { text, others } = conditionOf(reason, name);
    const code = make('code', { className: 'cause-formula' }, text, ...(others === 0 ? [] : [` || … (${others} more)`]));
    const li = make('li', { dataset: { reason: name } }, code,
      make('p', { className: 'muted' }, `It was ${reason.held}, ${reason.turned ? `and a moment before it was ${reason.before}` : 'and had been so for a while'}.${reason.every ? '' : ' Not every value was tried.'} `));
    if (cell) {
      const ask = make('button', { className: 'button small' }, `What changed ${name}?`);
      ask.onclick = () => this.ask({ found: cell }, name, null, s);
      li.lastElementChild!.append(ask);
    }
    for (const { edge, at } of edgesOf(reason)) li.append(this.mover(k, edge, at, reason.width));
    if (this.moves?.of === k) {
      const found = this.moves.stops === 'looking' ? null : this.moves.stops.filter((x) => x.byte.content || this.host.canHold());
      li.append(found === null ? make('p', { className: 'note', ariaLive: 'polite' }, 'Trying changes to the game, one byte at a time, on a copy of the machine. The game waits a few seconds.')
        : found.length === 0 ? make('p', { className: 'note' }, 'No change of one byte was found that does that.')
        : make('div', {}, make('p', { className: 'note' }, 'With any one of these changes, the copy of the machine did that.'), this.changes('moves', found)));
    }
    return li;
  }

  // A field for where an end of a condition is to be, and the button that looks for a change to the game that moves it there.
  private mover(of: number, edge: Edge, at: bigint, width: number): HTMLElement {
    const about = { first: `Make it come from another number on than ${at}`, last: `Make it come up to another number than ${at}`, only: `Make it come at another number than ${at}` }[edge];
    const field = make('input', { className: 'text number', inputMode: 'numeric', placeholder: String(at), ariaLabel: about, autocomplete: 'off' });
    const button = make('button', { className: 'button small' }, 'Find how');
    button.onclick = () => {
      const to = /^\s*(0x[0-9a-f]+|\d+)\s*$/i.test(field.value) ? BigInt(field.value.trim()) : null;
      const ok = to !== null && to !== at && to < 1n << BigInt(width);
      field.classList.toggle('invalid', !ok);
      if (!ok) return;
      this.moves = { of, stops: 'looking' };
      this.look({ t: 'moves', id: this.id + 1, of, edge, to });
    };
    field.onkeydown = (e) => { if (e.key === 'Enter') button.click(); };
    return make('p', { className: 'row' }, make('span', { className: 'muted' }, { first: 'Make it come from', last: 'Make it come up to', only: 'Make it come at' }[edge]), field, make('span', { className: 'muted' }, `instead of ${at}`), button);
  }

  // The changed bytes, those that follow each other, or that are of one text, as one change.
  private renderPatches(): void {
    el('patches-part').hidden = this.patches.length === 0;
    const together: Patch[][] = [];
    for (const p of [...this.patches].sort((a, b) => (a.target < b.target ? -1 : a.target > b.target ? 1 : a.offset - b.offset))) {
      const last = p.text ? together.find((all) => all[0].text === p.text && all[0].target === p.target) : together.at(-1);
      if (last && last[0].target === p.target && last[0].text === p.text && (p.text !== null || last.at(-1)!.offset + 1 === p.offset)) last.push(p);
      else together.push([p]);
    }
    el('patches').replaceChildren(...together.map((all) => {
      const [p] = all;
      const back = make('button', { className: 'button small' }, 'Put back');
      back.onclick = () => this.putBack(all);
      const picture = p.text && 'picture' in p.text ? p.text : null;
      const text = p.text && 'now' in p.text ? p.text : null;
      const notes = p.text && 'notes' in p.text ? p.text.notes : null;
      const now = picture ? 'a picture' : notes !== null ? 'music' : text ? `“${text.now}”` : all.slice(0, 8).map((x) => hex(x.value)).join(' ') + (all.length > 8 ? ' …' : '');
      const what = picture ? `${picture.painted} ${picture.painted === 1 ? 'pixel' : 'pixels'} painted, from column ${picture.picture.x} and row ${picture.picture.y} on` : notes !== null ? `${notes} ${notes === 1 ? 'note' : 'notes'}` : text ? `was “${text.was}”` : `${all.length > 1 ? `${all.length} bytes from ` : ''}${contentName(p)}`;
      return make('li', { dataset: { patch: String(p.offset) } }, make('span', { className: 'state-tick' }, now), make('span', { className: 'state-meta', title: what }, what), make('span', { className: 'state-actions' }, back));
    }));
  }
}
