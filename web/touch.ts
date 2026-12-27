// The controls on the screen (layout.ts): the direction pad and the buttons that a touch screen has under or beside the
// game's picture, the machine's own keyboard in their place when the person asks for it, and the choosing of what each
// button holds, which the page keeps for the game. A gamepad plays the same controls (gamepads.ts).

import { DIRECTIONS, type Pad } from './controls.ts';
import { el, make } from './dom.ts';
import { controlFor, directionSets, hasKeys, keyRows, layoutOf, MOST_BUTTONS, namesOf, padControls, usualLayout, type Control, type Layout, type NamedLayout } from './layout.ts';
import type { HostInfo } from '../src/host.ts';

const ARROW = { up: 'M8 3l5 6H3z', down: 'M8 13l5-6H3z', left: 'M3 8l6-5v10z', right: 'M13 8L7 3v10z' };
const MIN_HOLD = 80; // milliseconds: a tap holds its control at least this long, so that the machine sees it

type Host = {
  hold: (bits: Set<string>) => void; // the bits held now, each as "input/bit"
  keep: (named: NamedLayout | null) => Promise<void>; // keeps the layout that the person chose for the open game; null: the one before any choice
  laidOut: () => void; // the controls on the screen are others now
};

// ----- drawing controls --------------------------------------------------------------------------------------------

// The direction pad of a layout, with an arm for each direction that it has.
function cross(layout: Layout, each: (arm: HTMLElement, c: Control | null, direction: (typeof DIRECTIONS)[number]) => void, all = false): HTMLElement {
  const out = make('div', { className: 'dpad', role: 'group', ariaLabel: 'Directions' });
  for (const d of DIRECTIONS) {
    const c = layout.directions?.[d] ?? null;
    if (c === null && !all) continue;
    const arm = make('span', { className: `arm ${d}`, dataset: { direction: d } });
    arm.innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${ARROW[d]}"/></svg>`; // markup of constants only
    each(arm, c, d);
    out.append(arm);
  }
  return out;
}

const longest = (words: string) => Math.max(...words.split(' ').map((w) => w.length));
function padButton(c: Control): HTMLElement {
  const b = make('span', { className: c.label.length > 2 ? 'pad-button wide' : 'pad-button', role: 'button', ariaLabel: c.does === null ? c.label : `${c.label}: ${c.does}` }, c.does === null ? c.label : make('span', { className: 'pad-label' }, c.label));
  b.style.setProperty('--letters', String(longest(c.label)));
  if (c.does !== null) {
    b.classList.add('told');
    b.append(make('span', { className: 'pad-does' }, c.does));
    b.style.setProperty('--does-letters', String(longest(c.does)));
  }
  return b;
}

// Puts buttons in a grid, in their order: as near square as their number allows, in at most three columns, which fit beside the
// direction pad on a narrow phone.
function grid(box: HTMLElement, buttons: HTMLElement[]): void {
  box.dataset.count = String(buttons.length);
  box.style.setProperty('--columns', String(Math.min(Math.ceil(Math.sqrt(buttons.length)), 3)));
  box.replaceChildren(...buttons);
}

// The machine's keys in rows; `key` makes what a key does. The space bar takes the room that its row has left.
const keyboard = (info: HostInfo, key: (e: HTMLElement, c: Control) => void): HTMLElement[] => keyRows(info).map((row) => make('div', { className: 'keys-row' }, ...row.map((c) => {
  const e = make('span', { className: 'key', role: 'button', dataset: { key: c.press } }, c.label);
  if (c.press === 'Space') e.classList.add('space');
  else if (c.label.length > 2) e.classList.add('wide');
  key(e, c);
  return e;
})));

// ----- the controls ------------------------------------------------------------------------------------------------

export class Touch {
  layout: Layout = { directions: null, buttons: [] };
  // The layout that UGM gives the open game, and the one that the person chose for it.
  games: NamedLayout | null = null;
  own: NamedLayout | null = null;
  keyed = false; // whether the machine has keys that can be held
  private away = false; // whether the pad's controls are put away, while the person plays with a gamepad
  private readonly host: Host;
  private info: HostInfo | null = null;
  pad: Pad | null = null; // the pad that this person holds
  // The bits that each control on the screen holds, and the fingers on them, by pointer id: where each is, and, on the
  // keyboard, the key that it pressed, which it holds until it is lifted, wherever it moves.
  private readonly bits = new Map<HTMLElement, string[]>();
  private readonly fingers = new Map<number, { x: number; y: number; key: HTMLElement | null }>();
  private readonly pressedAt = new Map<string, number>(); // when each held bit went down
  private releaseTimer: ReturnType<typeof setTimeout> | null = null;
  // What the next key chosen is for: an arm of the direction pad, or a button by its number, one past the last for a new one.
  private chosen: (typeof DIRECTIONS)[number] | number = 0;

  constructor(host: Host) {
    this.host = host;
    for (const id of ['pad-directions', 'pad-buttons', 'keys-rows']) {
      const area = el(id);
      area.addEventListener('pointerdown', (e) => {
        const on = e.target instanceof Element ? e.target.closest<HTMLElement>('.dpad, .pad-button, .key') : null;
        if (!on || (e.pointerType === 'mouse' && e.button !== 0)) return;
        e.preventDefault();
        area.setPointerCapture(e.pointerId);
        this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, key: on.matches('.key') ? on : null });
        this.update();
      });
      area.addEventListener('pointermove', (e) => {
        const f = this.fingers.get(e.pointerId);
        if (!f) return;
        f.x = e.clientX;
        f.y = e.clientY;
        this.update();
      });
      const lift = (e: PointerEvent) => {
        if (this.fingers.delete(e.pointerId)) this.update();
      };
      area.addEventListener('pointerup', lift);
      area.addEventListener('pointercancel', lift);
      area.addEventListener('contextmenu', (e) => e.preventDefault());
      // A touch here is no gesture of the browser's: without this, the first tap on a button of the page after a finger has
      // slid here is taken as the end of a scroll, and presses nothing.
      area.addEventListener('touchstart', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
    }
    const dialog = el<HTMLDialogElement>('buttons-dialog');
    for (const id of ['pad-change', 'keys-choose', 'controls-choose']) el(id).onclick = () => {
      this.showKeys(false); // so that the buttons are seen once they are chosen
      this.chosen = this.layout.buttons.length;
      this.choose();
      dialog.showModal();
    };
    el('buttons-close').onclick = () => dialog.close();
    // The keys are the game's again, and none of them presses the button that opened this.
    dialog.onclose = () => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); };
    el('buttons-usual').onclick = () => this.take(null);
    el('buttons-remove').onclick = () => this.assign(null);
  }

  get keysShown(): boolean {
    return document.body.classList.contains('keys-shown');
  }

  // Another game is open, or another person's pad is this person's. pad: that pad; plays: whether this person plays at all.
  open(info: HostInfo, pad: Pad | null, games: NamedLayout | null, own: NamedLayout | null, plays: boolean): void {
    if (this.info !== info) this.releaseAll();
    this.info = plays ? info : null;
    this.pad = pad;
    this.games = games;
    this.own = own;
    this.keyed = plays && hasKeys(info);
    el<HTMLDialogElement>('buttons-dialog').close();
    this.lay();
    this.showKeys(this.keysShown && this.keyed);
  }

  // Shows the machine's keyboard in the place of the direction pad and the buttons, or these again.
  showKeys(on: boolean): void {
    this.releaseAll();
    document.body.classList.toggle('keys-shown', on);
    this.markPad();
    el('keys').hidden = !on;
    el('keyboard').setAttribute('aria-pressed', String(on));
    for (const e of [...this.bits.keys()].filter((x) => x.matches('.key'))) this.bits.delete(e);
    el('keys-rows').replaceChildren(...(on && this.info ? keyboard(this.info, (e, c) => this.bits.set(e, c.bits)) : []));
    this.host.laidOut();
  }

  // Puts the pad's controls away, which gives their room to the picture, or brings them back.
  putAway(on: boolean): void {
    if (this.away === on) return;
    this.away = on;
    document.body.classList.toggle('with-gamepad', on);
    this.showPad();
    this.host.laidOut();
  }

  // The page's marks by which style.css lays out the play area: the pad's controls have a place in it while they are seen.
  private markPad(): void {
    const { directions, buttons } = this.layout;
    document.body.classList.toggle('has-pad', !this.keysShown && !this.away && (directions !== null || buttons.length > 0));
  }

  private lay(): void {
    const { info, pad } = this;
    const named = this.own ?? this.games;
    this.layout = !info ? { directions: null, buttons: [] } : named ? layoutOf(info, pad, named) : usualLayout(info, pad);
    for (const e of [...this.bits.keys()].filter((x) => !x.matches('.key'))) this.bits.delete(e);
    const { directions, buttons } = this.layout;
    el('pad-directions').replaceChildren(...(directions ? [cross(this.layout, (arm, c) => this.bits.set(arm, c!.bits))] : []));
    grid(el('pad-buttons'), buttons.map((c) => {
      const b = padButton(c);
      this.bits.set(b, c.bits);
      return b;
    }));
    this.showPad();
    this.update();
    this.host.laidOut();
  }

  private showPad(): void {
    const { directions, buttons } = this.layout;
    el('pad-directions').hidden = this.away || directions === null;
    el('pad-buttons').hidden = this.away || buttons.length === 0;
    el('pad-change').hidden = this.away || !this.keyed;
    this.markPad();
  }

  // ----- fingers -----

  // The controls under one finger: a button or a key, or the arms of the direction pad that its place points to, which
  // include the two that a diagonal lies between.
  private under(f: { x: number; y: number; key: HTMLElement | null }): HTMLElement[] {
    if (f.key) return [f.key];
    const target = document.elementFromPoint(f.x, f.y);
    const button = target?.closest<HTMLElement>('.pad-button');
    if (button) return [button];
    const pad = target?.closest<HTMLElement>('.dpad');
    if (!pad) return [];
    const r = pad.getBoundingClientRect();
    const dx = (f.x - (r.left + r.width / 2)) / r.width;
    const dy = (f.y - (r.top + r.height / 2)) / r.height;
    if (Math.hypot(dx, dy) < 0.1) return [];
    const slope = 2.414; // tan 67.5°: each direction covers 135°, so that two neighbours overlap on the diagonals
    const points = { right: dx > 0 && Math.abs(dy) < dx * slope, left: dx < 0 && Math.abs(dy) < -dx * slope, down: dy > 0 && Math.abs(dx) < dy * slope, up: dy < 0 && Math.abs(dx) < -dy * slope };
    return [...pad.querySelectorAll<HTMLElement>('.arm')].filter((arm) => points[arm.dataset.direction as keyof typeof points]);
  }

  private update(): void {
    const now = performance.now();
    const held = new Set([...this.fingers.values()].flatMap((f) => this.under(f)).flatMap((e) => this.bits.get(e) ?? []));
    let wait = Infinity;
    for (const k of held) if (!this.pressedAt.has(k)) this.pressedAt.set(k, now);
    for (const [k, at] of this.pressedAt) {
      if (held.has(k)) continue;
      if (now - at < MIN_HOLD) {
        held.add(k);
        wait = Math.min(wait, at + MIN_HOLD - now);
      } else {
        this.pressedAt.delete(k);
      }
    }
    if (this.releaseTimer !== null) clearTimeout(this.releaseTimer);
    this.releaseTimer = wait === Infinity ? null : setTimeout(() => this.update(), wait + 1);
    this.host.hold(held);
    for (const [e, bits] of this.bits) e.classList.toggle('held', bits.every((b) => held.has(b)));
  }

  // Marks the controls that stay held though no finger is on them (controls.ts, Press).
  showStaying(stays: (bits: string[]) => boolean): void {
    for (const [e, bits] of this.bits) e.classList.toggle('stays', stays(bits));
  }

  releaseAll(): void {
    this.fingers.clear();
    this.pressedAt.clear();
    this.update();
  }

  // ----- choosing the buttons -----

  // Takes the layout that the person chose, or with null the one that the game had before any choice, and keeps it.
  private take(named: NamedLayout | null): void {
    this.own = named;
    void this.host.keep(named);
    this.lay();
    this.choose();
  }

  // Gives the chosen arm or button a key or control; null: takes the arm or button away.
  private assign(press: string | null): void {
    const { directions, buttons } = namesOf(this.layout);
    const at = this.chosen;
    if (typeof at === 'number') {
      if (press !== null) buttons.splice(at, 1, { press, does: null });
      else buttons.splice(at, 1);
      if (press === null || at === this.layout.buttons.length) this.chosen = buttons.length; // the next new one
      this.take({ directions, buttons });
    } else {
      const four = DIRECTIONS.map((d, k) => (d === at ? press : directions?.[k] ?? null));
      this.take({ directions: four.some((d) => d !== null) ? four : null, buttons });
    }
  }

  // Shows the dialog's controls as they are now.
  private choose(): void {
    const { info, pad, layout } = this;
    if (!info) return;
    const n = layout.buttons.length;
    if (typeof this.chosen === 'number') this.chosen = Math.min(this.chosen, n);
    if (this.chosen === MOST_BUTTONS) this.chosen = n - 1;
    const pick = (e: HTMLElement, at: typeof this.chosen) => {
      e.setAttribute('aria-pressed', String(at === this.chosen));
      e.tabIndex = 0;
      e.onclick = () => { this.chosen = at; this.choose(); };
      e.onkeydown = (k) => { if (k.key === 'Enter' || k.key === ' ') { k.preventDefault(); e.click(); } };
    };
    el('buttons-directions').replaceChildren(cross(layout, (arm, c, d) => {
      arm.role = 'button';
      arm.ariaLabel = `${d}: ${c?.label ?? 'nothing'}`;
      if (c && !DIRECTIONS.includes(c.press as typeof d) && !c.press.startsWith('Arrow')) arm.replaceChildren(c.label);
      arm.classList.toggle('empty', c === null);
      pick(arm, d);
    }, true));
    const buttons = layout.buttons.map((c, k) => { const b = padButton(c); pick(b, k); return b; });
    if (n < MOST_BUTTONS) {
      const more = make('span', { className: 'pad-button more', role: 'button', ariaLabel: 'A new button' }, '+');
      pick(more, n);
      buttons.push(more);
    }
    grid(el('buttons-buttons'), buttons);
    const at = this.chosen;
    const now = typeof at === 'number' ? layout.buttons[at] ?? null : layout.directions?.[at] ?? null;
    el('buttons-now').textContent = at === n ? 'Press the key below that a new button is to hold, or choose a button or a direction above to change it.'
      : `${typeof at === 'number' ? `The button ${now!.label}` : `The direction ${at}`} is chosen. Press the key below that it is to hold${now ? ', or take it away' : ''}.`;
    el<HTMLButtonElement>('buttons-remove').disabled = now === null;
    el('buttons-usual').hidden = this.own === null;
    const same = (a: (Control | null)[], b: (Control | null)[]) => a.every((c, k) => c?.bits.join() === b[k]?.bits.join());
    const four = DIRECTIONS.map((d) => layout.directions?.[d] ?? null);
    const sets = directionSets(info, pad);
    el('buttons-sets').hidden = sets.length < 2;
    el('buttons-sets').replaceChildren(...sets.map((s) => {
      const b = make('button', { type: 'button', className: 'toggle-chip' }, s.name);
      b.setAttribute('aria-pressed', String(same(four, s.directions.map((d) => controlFor(info, d, pad)))));
      b.onclick = () => this.take({ ...namesOf(layout), directions: s.directions });
      return b;
    }));
    const key = (e: HTMLElement, c: Control) => { e.onclick = () => this.assign(c.press); };
    const others = padControls(info, pad).map((c) => {
      const e = make('span', { className: 'key', role: 'button', dataset: { key: c.press } }, c.label);
      key(e, c);
      return e;
    });
    el('buttons-keys').replaceChildren(...(others.length > 0 ? [make('div', { className: 'keys-row' }, ...others)] : []), ...keyboard(info, key));
  }
}
