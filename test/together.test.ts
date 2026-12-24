// Checks of playing together (src/together.ts): hosts that run one Design in lockstep, each setting its own seat's bits,
// stay in identical states, whatever the order and timing in which their messages arrive.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { replay, Session, type Design } from '../src/index.ts';
import { seatsOf, Together, type Message, type Plan } from '../src/together.ts';
import { inline } from './load.ts';
import { allowedOrigin, arrived, departed, ICE_SERVERS, MOST_PEERS, received, refusal, type Peer } from '../rooms/relay.ts';
import { Random } from './random.ts';

// Two pads on inputs of their own, and an input with no pad; the state mixes every input into one register each tick.
const MACHINE = `
component duel {
  in one: u4;
  in two: u4;
  in other: u3;
  reg mix: u32;
  host clock main(ticks = 600);
  host pad first(input = one, left = 0, right = 1, buttons = [2, 3], labels = ["X", "Y"]);
  host pad second(input = two, left = 0, right = 1, buttons = [2], labels = ["X"]);
  tick {
    mix = (mix << 5 | mix >> 27) ^ cat(8'h00, zext(one, 8), zext(two, 8), zext(other, 8));
  }
}`;

test('each pad with a seat is set by that seat, and every other bit by seat 0', () => {
  const info = new Session(inline(MACHINE, 'duel')).info;
  assert.deepEqual(seatsOf(info, 1), new Map([['one', [15n]], ['two', [15n]], ['other', [7n]]]));
  // The second pad's input has a bit (3) that is no control of the pad: seat 0 sets it.
  assert.deepEqual(seatsOf(info, 2), new Map([['one', [15n, 0n]], ['two', [8n, 7n]], ['other', [7n, 0n]]]));
  assert.deepEqual(seatsOf(info, 3), new Map([['one', [15n, 0n, 0n]], ['two', [8n, 7n, 0n]], ['other', [7n, 0n, 0n]]]));
  // A stick's ports are its pad's.
  const sticks = new Session(inline('component t { in b: u1; in c: u1; in x: u8; in y: u4; host pad p(input = b, buttons = [0], labels = ["X"]); host pad q(input = c, sticks = [x, y]); }', 't')).info;
  assert.deepEqual(seatsOf(sticks, 2), new Map([['b', [1n, 0n]], ['c', [1n, 0n]], ['x', [0n, 255n]], ['y', [0n, 15n]]]));
});

type Host = { together: Together; session: Session; inbox: { at: number; m: Message }[] };

// Runs hosts of `design` to `ticks` with the plan's seats (and `watchers` more hosts with none), each in its own steps
// of random sizes, each seat setting its inputs at random, and each message reaching every other host after a random
// number of rounds. `tamper` may change a host's state on the way.
function play(design: Design, plan: Omit<Plan, 'seat'>, watchers: number, ticks: number, seed: number, tamper?: (hosts: Host[], round: number) => void): Host[] {
  const r = new Random(seed);
  const rand = () => r.next();
  const hosts: Host[] = Array.from({ length: plan.seats + watchers }, (_, k) => {
    const session = new Session(design);
    return { session, together: new Together(session, { ...plan, seat: k < plan.seats ? k : null }), inbox: [] };
  });
  for (let round = 0; hosts.some((h) => h.session.tick < ticks); round++) {
    assert.ok(round < 100000, 'the hosts stopped advancing');
    tamper?.(hosts, round);
    for (const h of hosts) {
      for (const due of h.inbox.filter((x) => x.at <= round)) h.together.receive(due.m);
      h.inbox = h.inbox.filter((x) => x.at > round);
      if (rand() < 0.3) for (const i of h.session.info.inputs) if (h.together.sets(i.name)) h.together.set(i.name, BigInt(Math.floor(rand() * 2 ** i.width)));
      let budget = Math.floor(rand() * 200);
      while (budget > 0 && h.session.tick < ticks) {
        const n = Math.min(budget, h.together.ready(), ticks - h.session.tick);
        if (n === 0) break;
        h.session.run(n);
        budget -= n;
      }
      for (const m of h.together.take()) for (const other of hosts) if (other !== h) other.inbox.push({ at: round + 1 + Math.floor(rand() * 6), m });
    }
  }
  return hosts;
}

test('hosts that play together give every input at the same tick and reach the same states, as a replay of any one of them does', () => {
  const design = inline(MACHINE, 'duel');
  for (const [seats, delay, watchers] of [[2, 3, 1], [3, 0, 0], [1, 2, 1]]) {
    const ticks = 6000;
    const hosts = play(design, { seats, turnTicks: 10, delay, digestEvery: 7 }, watchers, ticks, 17 + seats);
    const log = hosts[0].session.log;
    assert.ok(log.length > 20, 'the seats changed their inputs');
    for (const h of hosts) {
      assert.deepEqual(h.session.log, log);
      assert.equal(h.together.diverged, null);
      assert.equal(h.session.hash(), hosts[0].session.hash());
    }
    // Every input takes effect at the start of a turn, no sooner than the delay.
    for (const e of log) assert.ok(e.tick % 10 === 0 && e.tick >= delay * 10);
    assert.equal(replay(design, log, ticks).hash(), hosts[0].session.hash());
  }
});

test('a host whose state differs from the others is found at the next turn whose digests they compare', () => {
  const design = inline(MACHINE, 'duel');
  const hosts = play(design, { seats: 2, turnTicks: 10, delay: 2, digestEvery: 5 }, 1, 2000, 5, (hs, round) => {
    if (round === 40) hs[1].session.machine.setReg('mix', hs[1].session.machine.reg('mix') ^ 1n);
  });
  const turns = hosts.map((h) => h.together.diverged?.turn);
  assert.ok(turns.every((t) => t !== undefined), 'every host saw the divergence');
  assert.ok(turns.every((t) => t! % 5 === 0));
});

test('a host refuses bits from a seat for inputs that seat does not set', () => {
  const design = inline(MACHINE, 'duel');
  const t = new Together(new Session(design), { seats: 2, seat: 0, turnTicks: 10, delay: 1, digestEvery: 10 });
  assert.throws(() => t.receive({ t: 'turn', seat: 1, turn: 1, values: { one: '1', two: '1' } }), /does not set/);
  assert.throws(() => t.receive({ t: 'turn', seat: 1, turn: 1, values: { two: '8' } }), /that it does not set/);
  assert.throws(() => t.receive({ t: 'turn', seat: 0, turn: 1, values: { one: '1' } }), /no other host has/);
  t.receive({ t: 'turn', seat: 1, turn: 1, values: { two: '5' } });
  assert.throws(() => t.receive({ t: 'turn', seat: 1, turn: 1, values: { two: '5' } }), /twice/);
});

test('the rooms service opens a room only when no one is in it, lets browsers join only a room someone is in, and passes each signal only to the browser it names', () => {
  assert.equal(refusal(0, 'open'), null);
  assert.match(refusal(1, 'open')!, /open already/);
  assert.match(refusal(0, 'join')!, /no room/);
  assert.equal(refusal(1, 'join'), null);
  assert.match(refusal(MOST_PEERS, 'join')!, /full/);
  assert.ok(refusal(0, null));
  assert.ok(allowedOrigin('https://ugm.daventry.io') && allowedOrigin('https://abc123.ugm-8py.pages.dev') && allowedOrigin('http://127.0.0.1:8080'));
  assert.ok(!allowedOrigin('https://ugm.daventry.io.example') && !allowedOrigin('https://example.com') && !allowedOrigin(null));
  const got = new Map<string, unknown[]>();
  const peer = (id: string): Peer => ({ id, send: (t) => got.set(id, [...(got.get(id) ?? []), JSON.parse(t)]) });
  const [a, b, c] = [peer('a'), peer('b'), peer('c')];
  arrived([], a);
  arrived([a], b);
  arrived([a, b], c);
  assert.deepEqual(got.get('c'), [{ t: 'welcome', id: 'c', peers: ['a', 'b'], iceServers: ICE_SERVERS }]);
  assert.deepEqual(got.get('a')!.slice(1), [{ t: 'joined', id: 'b' }, { t: 'joined', id: 'c' }]);
  assert.equal(received([a, b], c, JSON.stringify({ t: 'signal', to: 'a', data: { x: 1 } })), null);
  assert.deepEqual(got.get('a')!.at(-1), { t: 'signal', from: 'c', data: { x: 1 } });
  assert.equal(got.get('b')!.length, 2);
  assert.ok(received([a, b], c, JSON.stringify({ t: 'signal', to: 'z' })));
  assert.ok(received([a, b], c, 'not json'));
  assert.ok(received([a, b], c, JSON.stringify({ t: 'signal', to: 'a', data: 'x'.repeat(20000) })));
  departed([a, b], c);
  assert.deepEqual(got.get('b')!.at(-1), { t: 'left', id: 'c' });
});
