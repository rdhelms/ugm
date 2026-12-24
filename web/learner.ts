// The rule by which the running game computes a number (src/logic.ts), in the worker; the page's side is rule.ts.

import { cellsOfFound, cellsOfPlace } from '../src/cause.ts';
import type { Tier } from '../src/executor.ts';
import type { Session } from '../src/host.ts';
import { expressionsOf, logicOf, placeOf, type Logic } from '../src/logic.ts';
import { cellName, same, ticksIn, widthOf } from '../src/past.ts';
import type { Rewind } from '../src/rewind.ts';
import { textOfRule, type Name } from '../src/ruletext.ts';
import { INPUT, leavesOf, type Cell } from '../src/trace.ts';
import { Turns } from '../src/turns.ts';
import { Held } from './held.ts';
import type { Found } from '../src/search.ts';
import type { FromRunner, RuleRead, ToRunner } from './protocol.ts';

export type LearnerHost = {
  send: (m: FromRunner) => void;
  // Pauses the machine, and gives the Session and what the Rewind keeps of it.
  moment: () => { session: Session; rewind: Rewind; tier: Tier };
  paused: () => Session | null;
  foundAt: (c: Cell) => Found;
};

const TURNS = 600; // how many of the last pictures are learned from
const FEWEST = 60; // with fewer it does not begin
const RULE_MS = 40000; // about how long it looks for the rule
const TRIALS = 300; // how many trials in a row the rule has to pass

export class Learner {
  private readonly host: LearnerHost;
  private readonly held: Held;
  private turns: { session: Session; tick: number; turns: Turns } | null = null; // the last lived through, for more questions

  constructor(host: LearnerHost) {
    this.host = host;
    this.held = new Held(host.paused, (id) => {
      this.turns = null;
      host.send({ t: 'rule-over', id });
    });
  }

  async start({ id, of }: Extract<ToRunner, { t: 'rule' }>): Promise<void> {
    this.held.id = id;
    try {
      const { session, rewind, tier } = this.host.moment();
      const d = session.design;
      this.held.hold(session);
      if (d.host.video.length === 0) throw new Error('This machine shows no picture, and a rule is what a number becomes from one picture to the next.');
      const names: Name[] = (d.places ?? []).flatMap((p) => {
        const cells = cellsOfPlace(session.machine, p).reverse();
        return cells.reduce((n, c) => n + widthOf(d, c), 0) === p.width ? [{ name: p.name, cells }] : [];
      });
      const cells = 'found' in of ? cellsOfFound(d, of.found).reverse() : names.find((n) => n.name === of.name)?.cells;
      if (!cells) throw new Error('The rules do not name the whole of a place by that name.');
      if (this.turns?.session !== session || this.turns.tick !== session.tick) {
        this.turns = null;
        const turns = new Turns(rewind, tier, TURNS);
        const most = Math.min(TURNS, (session.tick - rewind.earliest) / ticksIn(d, 60));
        if (!(await this.held.work(id, turns.live(), (done) => this.host.send({ t: 'rule-work', id, part: 'turns', done: Math.min(1, done / most) })))) return;
        if (turns.count < FEWEST) throw new Error('The game has not run long enough since it was opened, or since something in it was changed. Play on for some seconds, so that the number changes in the ways you want to know about, and ask then.');
        this.turns = { session, tick: session.tick, turns };
      }
      const { turns } = this.turns;
      if (!cells.some((c) => turns.varies(c))) throw new Error(`The number stayed the same in the last ${turns.count} pictures. Play until it changes, and ask then.`);
      const began = performance.now();
      let last: Logic | null = null;
      const steps = (function* (): Generator<number> {
        for (const g = logicOf(turns, cells, { trials: TRIALS, ms: RULE_MS }); ;) {
          const r = g.next();
          last = r.value;
          if (r.done) return;
          yield Math.min(1, (performance.now() - began) / RULE_MS);
        }
      })();
      if (!(await this.held.work(id, steps, (done) => this.host.send({ t: 'rule-work', id, part: 'rule', done })))) return;
      const { rule, right, trials } = last!;
      const reads: Cell[] = [];
      for (const x of rule ? expressionsOf(rule) : []) for (const l of leavesOf(x)) if (!reads.some((c) => same(c, placeOf(l)))) reads.push(placeOf(l));
      // The named places that it reads, by their names, and the others.
      const named = names.filter((n) => n.cells.every((c) => reads.some((x) => same(x, c))));
      const list: RuleRead[] = [
        ...named.map((n) => ({ text: n.name, width: n.cells.reduce((w, c) => w + widthOf(d, c), 0), control: false, of: { name: n.name } })),
        ...reads.map((c) => ({ text: cellName(d, c), width: widthOf(d, c), control: c.index === INPUT, of: c.index === INPUT || named.some((n) => n.cells.some((x) => same(x, c))) ? null : { found: this.host.foundAt(c) } })),
      ];
      this.host.send({ t: 'rule', id, rule: rule && textOfRule(d, rule, names), reads: list, turns: turns.count, right, trials, sure: trials >= TRIALS });
    } catch (e) {
      if (id === this.held.id) this.host.send({ t: 'rule-failed', id, why: (e as Error).message });
    }
  }
}
