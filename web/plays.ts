// How a person played a game: every input of the machine that they set, and when, from the machine's first tick on. A machine
// that starts with the same content and is given the same inputs does the same again (src/host.ts), so this is all that a
// link or a file needs to hold to show the play in another browser, where whoever watches it can go on from any moment of it.
// It holds nothing of the game: whoever opens it plays the game that UGM serves, or their own copy of it. Where the person had
// saved something in the game before, the play begins with that too, for a game that UGM serves (app.ts, playNow).

import { parseChanged, parsePlayed, type Changed, type GamePlayed } from './changed.ts';
import { DAMAGED, linkBytes, linkText } from './links.ts';

export type Press = { tick: number; name: string; value: bigint }; // the input `name` has `value` from the tick on
// A storage that something was loaded into before the first tick, and the SHA-256 of that; and of a save (src/ir.ts), the bytes,
// which no one else has.
export type Loaded = { name: string; sha256: string; bytes?: Uint8Array };

// What a machine was given since its first tick, or why it cannot be given the same in another browser:
//   saves    it started with something of the person's own that no one else has, such as a disk that the game had written on
//   changed  something other than its inputs changed it while it ran, such as another disk or a number that the person set
//   unknown  it went on from a state that does not say what it was given before (one that an earlier UGM kept)
export type Why = 'saves' | 'changed' | 'unknown';
export type Given = { loads: Loaded[]; presses: Press[] } | { why: Why };
// The same as a save state keeps it (protocol.ts).
export type KeptGiven = { loads: Loaded[]; presses: Uint8Array } | { why: Why };

// ----- the inputs as bytes ---------------------------------------------------------------------------------------------

// Numbers in groups of 7 bits, the lowest first, of which all but the last are marked. A signed one has its sign lowest.
class Writer {
  readonly bytes: number[] = [];
  number(n: bigint): void {
    for (; n > 127n; n >>= 7n) this.bytes.push(Number(n & 127n) | 128);
    this.bytes.push(Number(n));
  }
  signed(n: bigint): void {
    this.number(n < 0n ? -2n * n - 1n : 2n * n);
  }
}
class Reader {
  private at = 0;
  private readonly bytes: Uint8Array;
  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
  }
  number(): bigint {
    let n = 0n;
    for (let shift = 0n; ; shift += 7n) {
      const b = this.bytes[this.at++];
      if (b === undefined || shift > 1024n) throw new Error(DAMAGED);
      n |= BigInt(b & 127) << shift;
      if (b < 128) return n;
    }
  }
  signed(): bigint {
    const n = this.number();
    return n & 1n ? -(n + 1n) / 2n : n / 2n;
  }
  get done(): boolean {
    return this.at === this.bytes.length;
  }
}

// The inputs, without those that set what was set already: their number, then of all of them the ticks since the one before,
// then the names by their places among `names`, then the change of each input's value, since like numbers side by side
// compress best. The names come first, as a line of JSON.
export function pressesToBytes(presses: readonly Press[]): Uint8Array {
  const last = new Map<string, bigint>();
  const real = presses.filter(({ name, value }) => {
    if ((last.get(name) ?? 0n) === value) return false;
    last.set(name, value);
    return true;
  });
  const names = [...new Set(real.map((p) => p.name))];
  const place = new Map(names.map((name, k) => [name, BigInt(k)]));
  const out = new Writer();
  out.number(BigInt(real.length));
  let tick = 0;
  for (const p of real) {
    out.number(BigInt(p.tick - tick));
    tick = p.tick;
  }
  for (const p of real) out.number(place.get(p.name)!);
  last.clear();
  for (const { name, value } of real) {
    out.signed(value - (last.get(name) ?? 0n));
    last.set(name, value);
  }
  const head = new TextEncoder().encode(`${JSON.stringify(names)}\n`);
  const all = new Uint8Array(head.length + out.bytes.length);
  all.set(head);
  all.set(out.bytes, head.length);
  return all;
}

export function pressesFromBytes(bytes: Uint8Array): Press[] {
  const { head: names, rest } = headed(bytes);
  if (!Array.isArray(names) || !names.every((n) => typeof n === 'string')) throw new Error(DAMAGED);
  const from = new Reader(rest);
  const count = Number(from.number());
  if (count > rest.length) throw new Error(DAMAGED); // each takes three bytes or more
  const ticks: number[] = [];
  let tick = 0n;
  for (let i = 0; i < count; i++) ticks.push(Number(tick += from.number()));
  if (tick > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error(DAMAGED);
  const called = ticks.map(() => names[Number(from.number())] as string | undefined);
  const last = new Map<string, bigint>();
  const presses = called.map((name, i): Press => {
    const value = (last.get(name ?? '') ?? 0n) + from.signed();
    if (name === undefined || value < 0n) throw new Error(DAMAGED);
    last.set(name, value);
    return { tick: ticks[i], name, value };
  });
  if (!from.done) throw new Error(DAMAGED);
  return presses;
}

// Bytes that begin with a line of JSON.
function headed(bytes: Uint8Array): { head: unknown; rest: Uint8Array } {
  const end = bytes.indexOf(10);
  try {
    return { head: JSON.parse(new TextDecoder().decode(bytes.subarray(0, Math.max(0, end)))), rest: bytes.subarray(end + 1) };
  } catch {
    throw new Error(DAMAGED);
  }
}

// ----- a play, in a link or a file -------------------------------------------------------------------------------------

// presses: as bytes. loads: what the machine started with, but for storages that were given nothing. end: the tick that the
// person was at, and the SHA-256 of what the machine's video memories held then (runner.ts, pictureHash), by which a browser
// can tell whether the game did the same there.
export type Play = { loads: Loaded[]; presses: Uint8Array; end: { tick: number; picture: string } };
// setup and root: how the machine was set up (setup.ts), "" for a description that has no setups; command: the one that
// started the game, or "". changed: the changes that the game was played with.
export type PlayGiven = GamePlayed & { setup: string; root: string; command: string; changed?: Changed; play: Play };

const FORMAT = 1;
const HASH = '#play=';
export const PLAY_FILE = '.ugm-play';

// A line of JSON, in which the length of its bytes stands for each save; those bytes; and the presses.
export function playToBytes({ play: { presses, loads, end }, changed, ...given }: PlayGiven): Uint8Array {
  const head = { format: FORMAT, ...given, loads: loads.map(({ bytes, ...l }) => ({ ...l, ...(bytes && { length: bytes.length }) })), end, ...(changed && { changed: { name: changed.name, mod: changed.mod } }) };
  const parts = [new TextEncoder().encode(`${JSON.stringify(head)}\n`), ...loads.flatMap((l) => l.bytes ?? []), presses];
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return all;
}

// What the bytes say is checked before anything is made of it: they may come from anyone.
export function playFromBytes(bytes: Uint8Array): PlayGiven {
  const { head, rest } = headed(bytes);
  const { format, setup, root, command, changed, loads, end } = (typeof head === 'object' && head !== null ? head : {}) as Record<string, unknown>;
  if (format === undefined) throw new Error(DAMAGED);
  if (format !== FORMAT) throw new Error('a newer UGM made it: load this page again');
  const { tick, picture } = (typeof end === 'object' && end !== null ? end : {}) as Record<string, unknown>;
  const isLoad = (x: unknown): x is { name: string; sha256: string; length?: number } => {
    const { name, sha256, length } = (typeof x === 'object' && x !== null ? x : {}) as Record<string, unknown>;
    return typeof name === 'string' && typeof sha256 === 'string' && (length === undefined || (Number.isSafeInteger(length) && (length as number) > 0));
  };
  if (typeof setup !== 'string' || typeof root !== 'string' || typeof command !== 'string' || !Array.isArray(loads) || !loads.every(isLoad)
    || !Number.isSafeInteger(tick) || typeof picture !== 'string') throw new Error(DAMAGED);
  let at = 0;
  const held = loads.map(({ name, sha256, length }): Loaded => (length === undefined ? { name, sha256 } : { name, sha256, bytes: rest.slice(at, at += length) }));
  const presses = pressesFromBytes(rest.subarray(at));
  if ((presses.at(-1)?.tick ?? 0) > (tick as number)) throw new Error(DAMAGED);
  return {
    ...parsePlayed(head), setup, root, command, ...(changed === undefined ? {} : { changed: parseChanged({ ...changed as object, sent: true }) }),
    play: { loads: held, presses: rest.slice(at), end: { tick: tick as number, picture } },
  };
}

// A link's part after the address that opens the game or, for a game that UGM does not serve, the library.
export const hashOfPlay = async (p: PlayGiven): Promise<string> => HASH + await linkText(playToBytes(p));
export const holdsPlay = (hash: string): boolean => hash.startsWith(HASH);
export const playIn = async (hash: string): Promise<PlayGiven> => playFromBytes(await linkBytes(hash.slice(HASH.length)));
