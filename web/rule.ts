// "Its rule" on the Play page: what the running game makes of a number from one picture to the next, and when, as the worker
// finds it (learner.ts), in the description language. The person can have the number become something else in any of the
// cases: that is a line in the rules that run beside the game's own (rules.ts, withCase), and so a part of their mod.

import { el, make } from './dom.ts';
import type { FromRunner, RuleRead, ToRunner, ValueAt } from './protocol.ts';
import type { RuleText } from '../src/ruletext.ts';

type Told = Extract<FromRunner, { t: 'rule-work' | 'rule' | 'rule-failed' | 'rule-over' }>;

export type RuleHost = {
  post: (m: ToRunner) => void;
  canChange: () => boolean; // whether rules can be written here
  // Has the number become `value` in the case that all of `conds` are so; null: what the game makes it.
  change: (of: ValueAt, conds: string[], value: string | null, reads: readonly RuleRead[]) => Promise<boolean>;
};

const short = (text: string): string => text.replaceAll('machine.', '');

export class RuleView {
  private readonly host: RuleHost;
  private id = 0; // of the last question
  private of: { value: ValueAt; name: string } | null = null;

  constructor(host: RuleHost) {
    this.host = host;
  }

  // What the machine went through before is no longer known to it.
  forget(): void {
    this.id++;
    this.of = null;
    el('rule').replaceChildren();
  }

  ask(value: ValueAt, name: string): void {
    this.of = { value, name };
    this.say(`Looking at the last pictures again…`);
    this.host.post({ t: 'rule', id: ++this.id, of: value });
  }

  private say(text: string): void {
    el('rule').replaceChildren(make('p', { className: 'note', ariaLive: 'polite' }, text));
  }

  told(m: Told): void {
    if (m.id !== this.id || !this.of) return;
    const { name } = this.of;
    if (m.t === 'rule-work') this.say(m.part === 'turns' ? `Looking at the last pictures again… ${Math.round(100 * m.done)}%` : `Finding out how the game computes ${name}, and trying it on a copy of the machine… ${Math.round(100 * m.done)}%`);
    else if (m.t === 'rule-failed') this.say(m.why);
    else if (m.t === 'rule-over') this.say(`The game has gone on. Pause it, and ask for the rule of ${name} again.`);
    else this.show(m);
  }

  private show(m: Extract<Told, { t: 'rule' }>): void {
    const { name } = this.of!;
    if (!m.rule) return this.say(`No rule was found for ${name}.`);
    const every = m.right === m.turns;
    const parts: HTMLElement[] = [
      make('p', {}, make('strong', {}, name), ' becomes this from one picture to the next. What it reads is what the game kept before.'),
      this.part(m.rule, [], m.reads),
      make('p', { className: 'muted' }, `${every ? `It is right for all of the last ${m.turns} pictures` : `It is right for ${m.right} of the last ${m.turns} pictures`}${
        m.sure ? `, and for the last ${m.trials} trials with other numbers on a copy of the machine` : ', and it did not come through its trials with other numbers on a copy of the machine in time'}. ${
        every ? 'Where the game does something that it did not do in these pictures, the rule can be wrong' : 'It is not the whole rule'}: play more of the game, and ask again.`),
    ];
    const asks = m.reads.filter((r) => r.of && r.text !== name);
    if (asks.length > 0) {
      parts.push(make('p', { className: 'row' }, make('span', { className: 'muted' }, 'The rule of what it reads:'), ...asks.map((r) => {
        const b = make('button', { className: 'button small' }, short(r.text));
        b.onclick = () => this.ask(r.of!, r.text);
        return b;
      })));
    }
    el('rule').replaceChildren(...parts);
  }

  // `conds`: the conditions around it; null when the language cannot say one of them.
  private part(r: RuleText, conds: string[] | null, reads: readonly RuleRead[]): HTMLElement {
    if (r.k === 'is') return this.becomes(r, conds, reads);
    const inner = (cond: string): string[] | null => conds && (r.sayable ? [...conds, cond] : null);
    return make('div', { className: 'rule-if' },
      make('p', {}, 'When ', make('code', {}, short(r.cond))),
      this.part(r.then, inner(r.cond), reads),
      make('p', {}, 'Otherwise'),
      this.part(r.else, inner(`!(${r.cond})`), reads));
  }

  private becomes(r: RuleText & { k: 'is' }, conds: string[] | null, reads: readonly RuleRead[]): HTMLElement {
    if (r.value === null) return make('p', { className: 'rule-is muted' }, 'it was not found what it becomes');
    if (conds === null || !this.host.canChange()) return make('p', { className: 'rule-is' }, make('code', {}, short(r.value)));
    const field = make('input', { className: 'text mono', value: r.value, ariaLabel: `What ${this.of!.name} becomes`, autocomplete: 'off', spellcheck: false });
    const { value: of } = this.of!;
    const set = make('button', { className: 'button small' }, 'Change');
    const back = make('button', { className: 'button small', hidden: true }, 'Put back');
    const change = async (value: string | null): Promise<void> => {
      const ok = await this.host.change(of, conds, value, reads);
      field.classList.toggle('invalid', !ok);
      if (!ok) return;
      if (value === null) field.value = r.value!;
      back.hidden = value === null;
    };
    set.onclick = () => { const v = field.value.trim(); void change(v === '' || v === r.value ? null : v); };
    back.onclick = () => void change(null);
    field.onkeydown = (e) => { if (e.key === 'Enter') set.click(); };
    return make('p', { className: 'rule-is row' }, field, set, back);
  }
}
