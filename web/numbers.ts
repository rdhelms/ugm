// "Find and change a number" on the Play page: finding where the running machine keeps a number (src/search.ts, in the
// worker), setting it, naming its place, holding it, and the rules in UGM's language that the names and the held
// numbers are part of (rules.ts). The text of the rules is the only record of the names: every tool here changes that
// text, and the machine then runs with it.

import { el, make } from './dom.ts';
import { bitsOf, emptyRules, nameFrom, namedIn, numberOf, withCase, withHeld, withoutPlace, withPlace, type Reading } from './rules.ts';
import { Causes } from './causes.ts';
import { RuleView } from './rule.ts';
import { FOUND_LISTED, type PlaceValue, type ToRunner, type ValueAt } from './protocol.ts';
import { expressionOf, type Found, type Look } from '../src/search.ts';
import type { Pos } from '../src/syntax.ts';

const POLL_MS = 250; // how often the numbers shown are read again

const placeText = (f: Found): string => {
  const at = f.index === null ? f.path : `${f.path}[0x${f.index.toString(16).toUpperCase()}]`;
  const { kind, parts, low } = f.form;
  const as = kind === 'number' ? (parts === 1 ? '' : `${parts} elements`) : `${kind === 'decimal' ? 'binary-coded decimal' : 'a digit in each element'}${parts === 1 ? '' : `, ${parts} elements`}`;
  return as === '' ? at : `${at} · ${as}${parts === 1 ? '' : `, ${low ? 'lowest' : 'highest'} first`}`;
};

const shown = (v: number | null): string => (v === null ? '–' : String(v));

export class Numbers {
  rules: string | null = null; // the text of the rules that the machine runs with, if any
  readonly causes: Causes; // what changed a number
  readonly rule: RuleView; // how the game computes one
  private readonly post: (m: ToRunner) => void;
  private readonly changed: () => void; // called when the person's rules, not a mod's, start to run
  private empty = ''; // the text shown for no rules
  private put = ''; // the text last put in the editor, not typed by the person
  private canRule = false;
  private machine = '';
  private looked = false;
  private count = 0;
  private list: Found[] = [];
  private places: PlaceValue[] = [];
  private asking = false; // whether the numbers were asked for, and their answer has not come
  private waiting: ((ok: boolean) => void)[] = [];

  // own: changes bytes of a content in the game that the person is making (Causes).
  constructor(post: (m: ToRunner) => void, changed: () => void, own: (target: string, bytes: { offset: number; value: number }[]) => boolean) {
    this.post = post;
    this.changed = changed;
    this.causes = new Causes({
      post,
      nameOf: (at) => namedIn(this.rules ?? '').find((n) => n.at === at)?.name ?? null,
      hold: (f, value) => this.holdPlace(f, value),
      canHold: () => this.canRule,
      own,
      changed,
    });
    this.rule = new RuleView({ post, canChange: () => this.canRule, change: (of, conds, value, reads) => this.changeCase(of, conds, value, reads) });
    const value = el<HTMLInputElement>('find-value');
    el('find-look').onclick = () => {
      const is = whole(value);
      if (is !== null) this.look({ is });
    };
    value.onkeydown = (e) => { if (e.key === 'Enter') el('find-look').click(); };
    el('find-unknown').onclick = () => this.look(null);
    for (const b of el('find-more').querySelectorAll<HTMLElement>('[data-now]')) b.onclick = () => this.look({ now: b.dataset.now as 'more' });
    el('find-over').onclick = () => this.startOver();
    el('rules-apply').onclick = () => void this.change(this.text.value);
    this.text.oninput = () => this.showDraft();
    this.text.onkeydown = (e) => {
      if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      void this.change(this.text.value);
    };
    setInterval(() => {
      if (document.hidden || this.asking || !el<HTMLDetailsElement>('numbers-panel').open || (this.list.length === 0 && this.places.length === 0 && namedIn(this.rules ?? '').length === 0)) return;
      this.asking = true;
      this.post({ t: 'numbers' });
    }, POLL_MS);
  }

  private get text(): HTMLTextAreaElement {
    return el<HTMLTextAreaElement>('rules');
  }

  // A machine was opened: `turn` is the signal that its rules run at, null when it has none; `canRule`: whether rules can
  // be written for it here.
  open(machine: string, turn: string | null, canRule: boolean): void {
    const empty = turn === null ? '' : emptyRules(machine, turn);
    if (this.machine !== machine || this.empty !== empty) this.show(null, empty);
    this.machine = machine;
    this.empty = empty;
    this.canRule = canRule;
    this.asking = false;
    el('rules-tools').hidden = !canRule;
    this.startOver();
  }

  // Shows a text of rules (null: none) in the editor in place of what is there.
  show(text: string | null, empty = this.empty): void {
    this.put = this.text.value = text ?? empty;
    this.showDraft();
  }

  // The machine started with these rules. When it could not be given those asked for, their text stays in the editor.
  running(text: string | null, applied: boolean): void {
    this.rules = text;
    if (applied && this.text.value === this.put) this.show(text);
    this.places = [];
    this.showDraft();
    this.renderNamed();
  }

  // Gives the machine this text of rules (null, or no text but the empty one: none). Answers whether it runs with them.
  change(text: string | null): Promise<boolean> {
    const next = text === null || text === this.empty || text.trim() === '' ? null : text;
    if (next === null || text !== this.text.value) this.show(next);
    if (next === this.rules) return Promise.resolve(true);
    this.post({ t: 'rules', text: next });
    return new Promise((done) => this.waiting.push(done));
  }

  // Runs what the person typed, when the machine does not have it yet.
  settled(): Promise<boolean> {
    return !this.canRule || this.text.value === (this.rules ?? this.empty) ? Promise.resolve(true) : this.change(this.text.value);
  }

  // The worker's answer to `change`.
  ruled(error: string | null, at: Pos | null, text: string | null): void {
    if (error === null) {
      this.rules = text;
      if (this.text.value === (text ?? this.empty)) this.put = this.text.value;
      this.changed();
    }
    this.showDraft(error === null ? null : at ? `line ${at.line}: ${error.replace(/^[^ ]*:\d+:\d+: /, '')}` : error);
    this.renderNamed();
    this.waiting.shift()?.(error === null);
  }

  private showDraft(error: string | null = null): void {
    const check = el('rules-check');
    const applied = this.text.value === (this.rules ?? this.empty);
    check.dataset.state = error !== null ? 'error' : applied && this.rules !== null ? 'ok' : '';
    check.textContent = error ?? (!applied ? 'Not in the running game yet' : this.rules === null ? 'No rules' : 'In the running game');
    el<HTMLButtonElement>('rules-apply').disabled = applied;
  }

  // ----- finding -----

  private startOver(): void {
    this.looked = false;
    this.list = [];
    this.count = 0;
    this.renderFound();
  }

  private look(look: Look | null): void {
    this.post({ t: 'look', first: !this.looked, look });
    this.looked = true;
  }

  found(count: number, list: Found[]): void {
    if (!this.looked) return; // the person started over since
    this.count = count;
    this.list = count <= FOUND_LISTED ? list : [];
    this.renderFound();
  }

  private renderFound(): void {
    el('find-more').hidden = !this.looked;
    el('find-unknown').hidden = this.looked;
    const n = this.count.toLocaleString('en');
    el('find-count').textContent = !this.looked ? ''
      : this.count === 0 ? 'No place keeps such a number. Start over, or try a look that says less, such as that it changed.'
      : this.count === 1 ? 'One place keeps it.'
      : this.count <= FOUND_LISTED ? `${n} places could keep it. Look again when it changes, or try them here.`
      : `${n} places could keep it. Play until it changes, then look again.`;
    el('find-count').dataset.count = String(this.count);
    el('found').replaceChildren(...this.list.map((f, k) => {
      const set = this.setter((value) => this.post({ t: 'set-found', found: f, value }));
      const li = make('li', { dataset: { place: placeText(f) } }, make('span', { className: 'state-tick' }, shown(f.value < 0 ? null : f.value)), make('span', { className: 'state-meta', title: placeText(f) }, placeText(f)));
      const actions = make('span', { className: 'state-actions row' }, ...set, this.asker(() => this.causes.ask({ found: f }, placeText(f))), this.ruler({ found: f }, placeText(f)));
      if (this.canRule) {
        const name = make('input', { className: 'text name', placeholder: 'a name', ariaLabel: 'Name of this number' });
        const go = make('button', { className: 'button small' }, 'Name it');
        go.onclick = () => this.name(name, this.list[k]);
        name.onkeydown = (e) => { if (e.key === 'Enter') go.click(); };
        actions.append(name, go);
      }
      li.append(actions);
      return li;
    }));
  }

  private name(input: HTMLInputElement, f: Found): void {
    const name = nameFrom(input.value);
    if (name === '') return input.focus();
    try {
      void this.change(withPlace(this.text.value, name, f));
      input.value = '';
    } catch (e) {
      this.showDraft((e as Error).message);
    }
  }

  // Names a place that the game keeps a part of itself in, and holds it at a value.
  private holdPlace(f: Found, value: bigint): void {
    const taken = namedIn(this.text.value);
    const name = this.nameOf(f, 'code');
    try {
      const text = taken.some((n) => n.name === name) ? this.text.value : withPlace(this.text.value, name, f);
      void this.change(withHeld(text, name, value));
    } catch (e) {
      this.showDraft((e as Error).message);
    }
  }

  // The button that asks what last changed a number.
  private asker(ask: () => void): HTMLElement {
    const b = make('button', { className: 'button small', title: 'What the game last computed it from' }, 'What changed it?');
    b.onclick = ask;
    return b;
  }

  // The button that asks for the rule of a number.
  private ruler(of: ValueAt, name: string): HTMLElement {
    const b = make('button', { className: 'button small', title: 'What the game makes of it from one picture to the next' }, 'Its rule');
    b.onclick = () => this.rule.ask(of, name);
    return b;
  }

  // Has a number become something else in one case of its rule. A place without a name is given one.
  private changeCase(of: ValueAt, conds: string[], value: string | null, reads: readonly Reading[]): Promise<boolean> {
    try {
      let text = this.text.value;
      const named = 'name' in of ? of.name : this.nameOf(of.found, 'number');
      if (!namedIn(text).some((n) => n.name === named) && 'found' in of) text = withPlace(text, named, of.found);
      // What the person writes may read any number that has a name.
      const others = this.places.filter((p) => !reads.some((r) => r.text === p.name)).map((p) => ({ text: p.name, width: p.width, control: false }));
      return this.change(withCase(text, named, conds, value, [...reads, ...others]));
    } catch (e) {
      this.showDraft((e as Error).message);
      return Promise.resolve(false);
    }
  }

  // The name of a place, or else a new one that begins so.
  private nameOf(f: Found, first: string): string {
    const taken = namedIn(this.text.value);
    const has = taken.find((n) => n.at === expressionOf(f));
    if (has) return has.name;
    for (let k = 1; ; k++) if (!taken.some((n) => n.name === `${first}_${k}`)) return `${first}_${k}`;
  }

  // A field for a number and the button that sets it.
  private setter(set: (value: number) => void): HTMLElement[] {
    const field = make('input', { className: 'text number', inputMode: 'numeric', placeholder: 'new value', ariaLabel: 'New value', autocomplete: 'off' });
    const button = make('button', { className: 'button small' }, 'Set');
    button.onclick = () => {
      const value = whole(field);
      if (value !== null) set(value);
    };
    field.onkeydown = (e) => { if (e.key === 'Enter') button.click(); };
    return [field, button];
  }

  // ----- named numbers -----

  // The worker's answer to `numbers`: what each place holds now.
  now(list: Found[], places: PlaceValue[]): void {
    this.asking = false;
    this.places = places;
    const items = el('found').children;
    if (list.length === this.list.length && this.list.every((f, k) => placeText(f) === placeText(list[k]))) list.forEach((f, k) => { items[k].firstElementChild!.textContent = shown(f.value < 0 ? null : f.value); });
    this.showValues();
  }

  private renderNamed(): void {
    el('named').replaceChildren(...namedIn(this.rules ?? '').map((n) => {
      const hold = make('button', { className: 'button small', title: n.held ? 'Let the game change it again' : 'Set it to what it is now after every picture' }, n.held ? 'Let go' : 'Hold');
      const place = () => this.places.find((p) => p.name === n.name);
      const edit = (f: (text: string) => string): void => {
        try {
          void this.change(f(this.text.value));
        } catch (e) {
          this.showDraft((e as Error).message);
        }
      };
      hold.onclick = () => {
        const p = place();
        if (n.held) edit((t) => withHeld(t, n.name, null));
        else if (p) edit((t) => withHeld(t, n.name, p.value, n.kind));
      };
      const set = this.setter((value) => {
        const p = place();
        if (!p) return;
        try {
          const bits = bitsOf(n, p.width, value);
          this.post({ t: 'set-place', name: n.name, value: bits });
          if (n.held) edit((t) => withHeld(t, n.name, bits, n.kind));
        } catch (e) {
          this.showDraft((e as Error).message);
        }
      });
      const remove = make('button', { className: 'button small quiet' }, 'Remove');
      remove.onclick = () => edit((t) => withoutPlace(t, n.name));
      return make('li', { dataset: { named: n.name, held: String(n.held) } }, make('span', { className: 'state-tick' }, '–'), make('span', { className: 'state-meta', title: n.name }, n.held ? `${n.name} · held` : n.name),
        make('span', { className: 'state-actions row' }, ...set, hold, this.asker(() => this.causes.ask({ name: n.name }, n.name, n)), this.ruler({ name: n.name }, n.name), remove));
    }));
    this.showValues();
  }

  private showValues(): void {
    const named = namedIn(this.rules ?? '');
    [...el('named').children].forEach((li, k) => {
      const p = this.places.find((x) => x.name === named[k]?.name);
      li.firstElementChild!.textContent = p ? shown(numberOf(named[k], p.width, p.value)) : '–';
    });
  }
}

// The whole number in a field; null, with the field marked, when it holds none.
function whole(field: HTMLInputElement): number | null {
  const s = field.value.trim().replace(/[ ,]/g, '');
  const n = /^-?\d{1,15}$/.test(s) ? Number(s) : null;
  field.classList.toggle('invalid', n === null);
  if (n === null) field.focus();
  return n;
}
