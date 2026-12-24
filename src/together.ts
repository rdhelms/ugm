// Playing together: several hosts, each with a Session of the same Design, run it in lockstep, so that people at
// different computers play one machine.
//
// Every host runs the whole machine, from its initial state with the same loads, and the machines stay identical
// because a Design is deterministic (host.ts): the same state and the same inputs give the same next state on every
// host and every tier. The hosts send each other only inputs. Each host has a seat, and each seat sets some bits of the
// root's inputs (`seatsOf`); a host that watches has no seat and sets none.
//
// Time is cut into turns of `turnTicks` ticks; turn t is the ticks from t * turnTicks up to (t + 1) * turnTicks. As a
// host begins turn t, it sets every input to the bits that each seat gave for turn t, and it gives its own seat's bits
// for turn t + delay to every other host. So an input that a person changes reaches the machine `delay` turns later on
// every host alike, and a host may run a turn only once it has every seat's bits for it: a host that is ahead waits for
// the others. Every `digestEvery` turns each seat also gives the digest of its machine's state as it begins the turn
// (state.ts, stateDigest), and any two that differ say that the machines have diverged.

import type { HostInfo, Session } from './host.ts';
import { stateDigest } from './state.ts';

// What a host plans with the others when they start: how many seats, which is its own (null: it watches), the turn's
// length in ticks, the delay in turns, and how often, in turns, the seats compare digests.
export type Plan = { seats: number; seat: number | null; turnTicks: number; delay: number; digestEvery: number };

// What hosts send each other: a seat's bits of each input it sets, for a turn (the value of the input with only that
// seat's bits, in decimal), and a seat's digest of the state as it began a turn.
export type Message =
  | { t: 'turn'; seat: number; turn: number; values: Record<string, string> }
  | { t: 'digest'; seat: number; turn: number; digest: string };

// The bits of each input that each seat sets: masks[seat]. Seat k sets the bits of the root's k-th `host pad` (its
// directions, buttons and sticks), for each pad that has a seat; seat 0, the seat of the host that opened the
// game, sets every other bit of every input (the pads beyond the seats, keyboards, pointers, the time). A bit of two pads
// is set by the seat of the first.
export function seatsOf(info: HostInfo, seats: number): Map<string, bigint[]> {
  if (!Number.isInteger(seats) || seats < 1) throw new Error('a game played together has at least one seat');
  const masks = new Map(info.inputs.map((i) => [i.name, Array.from({ length: seats }, () => 0n)]));
  const taken = new Map(info.inputs.map((i) => [i.name, 0n]));
  info.pads.forEach((p, k) => {
    if (k >= seats) return;
    const bits = [...Object.values(p.directions ?? {}), ...p.buttons.map((b) => b.bit)].filter((b): b is number => b !== null);
    for (const bit of bits) {
      const b = 1n << BigInt(bit);
      if ((taken.get(p.input)! & b) !== 0n) continue;
      taken.set(p.input, taken.get(p.input)! | b);
      masks.get(p.input)![k] |= b;
    }
    for (const port of p.sticks.flatMap((s) => [s.x, s.y])) {
      const all = (1n << BigInt(info.inputs.find((i) => i.name === port)!.width)) - 1n;
      taken.set(port, all);
      masks.get(port)![k] = all;
    }
  });
  for (const i of info.inputs) masks.get(i.name)![0] |= ((1n << BigInt(i.width)) - 1n) & ~taken.get(i.name)!;
  return masks;
}

export class Together {
  readonly plan: Plan;
  readonly masks: Map<string, bigint[]>;
  // Messages for the other hosts, in the order made; the host takes them with `take`.
  private outbox: Message[] = [];
  // Each seat's bits for each turn not yet begun, as given.
  private readonly turns = new Map<number, Map<number, Map<string, bigint>>>();
  // This seat's bits of each input as the person sets them: the bits given for the turn last sampled, and the changes
  // since, each of which holds for at least one turn, so that a key pressed and released within one turn is seen.
  private readonly mine = new Map<string, bigint>();
  private readonly changes = new Map<string, bigint[]>();
  private readonly latestOnly: Set<string>;
  private readonly digests = new Map<number, Map<number | null, string>>();
  private begun = -1; // the last turn begun
  // The first turn as which two digests of the state differed, or null.
  diverged: { turn: number } | null = null;

  // `latestOnly`: inputs for which only the newest change counts, such as a pointer's position or the time (as the
  // page's runner treats them).
  readonly session: Session;

  constructor(session: Session, plan: Plan, latestOnly: Iterable<string> = []) {
    this.session = session;
    if (session.tick !== 0) throw new Error('a game played together starts at the Session\'s first tick');
    for (const k of ['turnTicks', 'delay', 'digestEvery'] as const) {
      if (!Number.isInteger(plan[k]) || plan[k] < (k === 'delay' ? 0 : 1)) throw new Error(`the plan's ${k} is not a whole number in range`);
    }
    if (plan.seat !== null && (!Number.isInteger(plan.seat) || plan.seat < 0 || plan.seat >= plan.seats)) throw new Error('the plan\'s seat is not one of its seats');
    this.plan = plan;
    this.masks = seatsOf(session.info, plan.seats);
    this.latestOnly = new Set(latestOnly);
    // Before turn `delay`, no seat has given bits: every input keeps the value it starts with on every host.
    for (const [name, m] of this.masks) if (plan.seat !== null) this.mine.set(name, session.machine.signalValue(session.machine.signalSlot(name)) & m[plan.seat]);
  }

  // The turn the Session is in.
  get turn(): number {
    return Math.floor(this.session.tick / this.plan.turnTicks);
  }

  // The person at this host sets an input: its bits of this seat take effect at the next turn that this host gives.
  set(name: string, value: bigint): void {
    const seat = this.plan.seat;
    const m = this.masks.get(name);
    if (seat === null || !m || m[seat] === 0n) return;
    const v = value & m[seat];
    const queue = this.changes.get(name) ?? [];
    const last = queue.at(-1) ?? this.mine.get(name)!;
    if (v === last) return;
    if (this.latestOnly.has(name) && queue.length > 0) queue[queue.length - 1] = v;
    else queue.push(v);
    this.changes.set(name, queue);
  }

  // Whether this host's seat sets any bit of the input.
  sets(name: string): boolean {
    const seat = this.plan.seat;
    return seat !== null && (this.masks.get(name)?.[seat] ?? 0n) !== 0n;
  }

  // A message from another host.
  receive(m: Message): void {
    if (!Number.isInteger(m.seat) || m.seat < 0 || m.seat >= this.plan.seats || m.seat === this.plan.seat) throw new Error(`a message from seat ${m.seat}, which no other host has`);
    if (!Number.isInteger(m.turn) || m.turn < 0) throw new Error('a message for no turn');
    if (m.t === 'digest') {
      this.noteDigest(m.turn, m.seat, m.digest);
      return;
    }
    if (m.turn < this.plan.delay || m.turn <= this.begun) throw new Error(`seat ${m.seat} gave bits for turn ${m.turn}, which has no bits or has begun`);
    const values = new Map<string, bigint>();
    for (const [name, mask] of this.masks) {
      const text = m.values[name];
      if (mask[m.seat] === 0n) {
        if (text !== undefined) throw new Error(`seat ${m.seat} gave bits of ${name}, which it does not set`);
        continue;
      }
      if (text === undefined || !/^\d+$/.test(text)) throw new Error(`seat ${m.seat} gave no bits of ${name} for turn ${m.turn}`);
      const v = BigInt(text);
      if ((v & ~mask[m.seat]) !== 0n) throw new Error(`seat ${m.seat} gave bits of ${name} that it does not set`);
      values.set(name, v);
    }
    const turn = this.turns.get(m.turn) ?? new Map<number, Map<string, bigint>>();
    if (turn.has(m.seat)) throw new Error(`seat ${m.seat} gave bits for turn ${m.turn} twice`);
    turn.set(m.seat, values);
    this.turns.set(m.turn, turn);
  }

  // The seats whose bits for the next turn this host does not have yet, when the Session is at the end of its turn.
  waitingFor(): number[] {
    const next = this.session.tick % this.plan.turnTicks === 0 && this.begun < this.turn ? this.turn : this.turn + 1;
    if (next < this.plan.delay) return [];
    const have = this.turns.get(next);
    return Array.from({ length: this.plan.seats }, (_, s) => s).filter((s) => s !== this.plan.seat && !have?.has(s));
  }

  // Called before the host runs ticks: begins the turn that the Session is at the start of, when it has not begun, and
  // returns how many ticks the host may run, up to the end of the turn the Session is in; 0 while it waits for a seat's
  // bits for the next turn.
  ready(): number {
    const { turnTicks } = this.plan;
    const tick = this.session.tick;
    if (tick % turnTicks === 0 && this.begun < tick / turnTicks) {
      // This seat gives its bits for turn t + delay as it reaches the start of turn t, before it waits for the others'
      // bits for turn t.
      const turn = tick / turnTicks;
      if (this.plan.seat !== null && this.given < turn + this.plan.delay) this.give(turn + this.plan.delay);
      if (!this.begin(turn)) return 0;
    }
    return turnTicks - (tick % turnTicks);
  }

  // The messages made since the last call, for the other hosts.
  take(): Message[] {
    const out = this.outbox;
    this.outbox = [];
    return out;
  }

  private begin(turn: number): boolean {
    const { seats, seat, delay, digestEvery } = this.plan;
    const given = this.turns.get(turn) ?? new Map<number, Map<string, bigint>>();
    if (turn >= delay && Array.from({ length: seats }, (_, s) => s).some((s) => s !== seat && !given.has(s))) return false;
    if (turn % digestEvery === 0) {
      const digest = stateDigest(this.session.machine);
      if (seat !== null) this.outbox.push({ t: 'digest', seat, turn, digest });
      this.noteDigest(turn, seat, digest);
    }
    if (turn >= delay) {
      if (seat !== null) given.set(seat, this.sampled.get(turn)!);
      this.sampled.delete(turn);
      for (const [name, masks] of this.masks) {
        let v = 0n;
        masks.forEach((_, s) => { v |= given.get(s)!.get(name) ?? 0n; });
        const slot = this.session.machine.signalSlot(name);
        if (this.session.machine.signalValue(slot) !== v) this.session.setInput(name, v);
      }
      this.turns.delete(turn);
    }
    this.begun = turn;
    return true;
  }

  // This seat's bits as sampled for each turn given, until that turn begins.
  private readonly sampled = new Map<number, Map<string, bigint>>();

  private given = -1; // the last turn for which this seat has given its bits

  private give(turn: number): void {
    const seat = this.plan.seat!;
    this.given = turn;
    if (turn < this.plan.delay) return;
    const values = new Map<string, bigint>();
    const text: Record<string, string> = {};
    for (const [name, masks] of this.masks) {
      if (masks[seat] === 0n) continue;
      const queue = this.changes.get(name);
      if (queue && queue.length > 0) this.mine.set(name, queue.shift()!);
      values.set(name, this.mine.get(name)!);
      text[name] = this.mine.get(name)!.toString();
    }
    this.sampled.set(turn, values);
    this.outbox.push({ t: 'turn', seat, turn, values: text });
  }

  // Notes a digest of the state as a turn began: a seat's, or, with seat null, this host's own when it watches.
  private noteDigest(turn: number, seat: number | null, digest: string): void {
    const at = this.digests.get(turn) ?? new Map<number | null, string>();
    at.set(seat, digest);
    this.digests.set(turn, at);
    if (this.diverged === null && new Set(at.values()).size > 1) this.diverged = { turn };
    if (at.size === this.plan.seats + (this.plan.seat === null ? 1 : 0)) this.digests.delete(turn);
  }
}
