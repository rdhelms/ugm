// "What changed it?" on the Play page: what last changed a number of the running game, as src/cause.ts finds it in the
// worker, from which the person can go on to what changed the things that it was computed from; the changes of one byte
// that would have stopped it; and the bytes that the person has changed, which are part of their mod.

import { el, make } from './dom.ts';
import { numberOf, type Named } from './rules.ts';
import type { ByteAt, CauseView, FormulaPiece, FromRunner, StopView, ToRunner, ValueAt } from './protocol.ts';
import { expressionOf, valueOf, type Found } from '../src/search.ts';
import type { Edit, Mod } from '../src/mod.ts';

type Told = Extract<FromRunner, { t: 'cause' | 'stops' | 'patched' }>;
// A byte of the game's content that the person changed, and what it is now.
type Patch = { target: string; offset: number; value: number };
// A question asked: of what, by the name that the person sees, and its answer when it has come.
type Step = { of: ValueAt; name: string; named: Named | null; cause: CauseView | null; why: string | null };

const hex = (v: number, digits = 2): string => `0x${v.toString(16).toUpperCase().padStart(digits, '0')}`;
const byteName = (b: ByteAt): string => (b.content ? contentName(b.content) : `${b.path}[${hex(b.index, 1)}]${b.width > 8 ? `, byte ${b.byte}` : ''}`);
const contentName = (c: { target: string; offset: number }): string => `byte ${hex(c.offset, 1)} of ${c.target.replace(/^storage:/, 'the ').replace(/_/g, ' ')}`;
const secondsAgo = (s: number): string => (s < 0.05 ? 'just now' : `${s < 10 ? s.toFixed(1) : Math.round(s)} seconds ago`);

export type CauseHost = {
  post: (m: ToRunner) => void;
  // The name that the rules give the place of an expression, if any.
  nameOf: (expression: string) => string | null;
  // Holds what the machine keeps at a place at a value, by a rule; and whether rules can be written here.
  hold: (f: Found, value: bigint) => void;
  canHold: () => boolean;
  // Changes a byte of content in the game that the person is making; false when it is not in such a game.
  own: (target: string, offset: number, value: number) => boolean;
  // The person's changed bytes are others now.
  changed: () => void;
};

export class Causes {
  private readonly host: CauseHost;
  private steps: Step[] = [];
  private id = 0; // of the last question
  private stops: StopView[] | 'looking' | null = null;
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
    this.patches = (mod?.edits ?? []).flatMap((e) => ('target' in e ? e.bytes.match(/../g)!.map((b, i) => ({ target: e.target, offset: e.offset + i, value: parseInt(b, 16) })) : []));
    this.forget();
    this.renderPatches();
  }

  // What the machine went through before is no longer known to it.
  forget(): void {
    this.steps = [];
    this.stops = null;
    this.render();
  }

  // Asks what changed a value; `after`: the step whose formula names it, before whose tick the change is looked for.
  ask(of: ValueAt, name: string, named: Named | null = null, after: Step | null = null): void {
    this.steps = [...(after ? this.steps.slice(0, this.steps.indexOf(after) + 1) : []), { of, name, named, cause: null, why: null }];
    this.stops = null;
    this.host.post({ t: 'cause', id: ++this.id, of, until: after?.cause ? after.cause.tick : null });
    this.render();
  }

  told(m: Told): void {
    if (m.t === 'patched') {
      const c = m.byte.content;
      if (!c || this.host.own(c.target, c.offset, m.value)) return;
      this.prints[c.target] = m.print;
      this.patches = this.patches.filter((p) => p.target !== c.target || p.offset !== c.offset);
      if (m.value !== m.base) this.patches.push({ ...c, value: m.value });
      this.renderPatches();
      return this.host.changed();
    }
    if (m.id !== this.id) return;
    if (m.t === 'cause') Object.assign(this.steps.at(-1)!, { cause: m.cause, why: m.why });
    else this.stops = m.stops;
    this.render();
  }

  // Puts every changed byte back in the running machine.
  discard(): void {
    for (const p of this.patches) this.putBack(p);
  }

  private putBack(p: Patch): void {
    this.host.post({ t: 'patch', byte: { path: '', index: 0, width: 8, byte: 0, content: { target: p.target, offset: p.offset } }, value: null });
  }

  private set(byte: ByteAt, value: number, whole: bigint): void {
    const c = byte.content;
    if (c) return this.host.post({ t: 'patch', byte, value });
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
      if (k === this.steps.length - 1 && c.writes.length > 0) li.append(this.stopping());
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
        this.render();
        // (The page shows that before the machine is held up.)
        this.host.post({ t: 'stops', id: ++this.id });
      };
      return make('p', {}, b);
    }
    const stops = this.stops.filter((x) => x.byte.content || this.host.canHold());
    if (stops.length === 0) return make('p', { className: 'note' }, 'No change of one byte was found that stops it and leaves the rest of the game as it is.');
    return make('div', {}, make('p', { className: 'note' }, 'A copy of the machine played that moment again. With any one of these changes, the number stayed as it was.'),
      make('ol', { id: 'stops', className: 'states' }, ...stops.map((x) => {
        const use = make('button', { className: 'button small' }, 'Use it');
        use.onclick = () => this.set(x.byte, x.now, BigInt(x.value));
        const name = byteName(x.byte);
        return make('li', {}, make('span', { className: 'state-tick' }, `${hex(x.was)} → ${hex(x.now)}`),
          make('span', { className: 'state-meta', title: name }, `${name} · ${x.others === 0 ? 'nothing else' : `${x.others} other ${x.others === 1 ? 'place' : 'places'}`} changed soon after`),
          make('span', { className: 'state-actions' }, use));
      })));
  }

  private renderPatches(): void {
    el('patches-part').hidden = this.patches.length === 0;
    el('patches').replaceChildren(...this.patches.map((p) => {
      const back = make('button', { className: 'button small' }, 'Put back');
      back.onclick = () => this.putBack(p);
      return make('li', { dataset: { patch: String(p.offset) } }, make('span', { className: 'state-tick' }, hex(p.value)), make('span', { className: 'state-meta' }, contentName(p)), make('span', { className: 'state-actions' }, back));
    }));
  }
}
