// A whole arcade board against MAME's own driver for it, compiled (test/mame.ts). A check of a board gives runs: programs
// and pictures of UGM's own as the storages of the board for one of its game sets (web/sets.ts), and what the players
// hold before each frame. UGM's board runs them from power-on, and MAME runs them as the files of that set, which are
// the storages' bytes from where the set's loads put them (MAME says that the files differ from the set's, and runs
// them). The check records the SHA-256 of what MAME gives for each run, which test/mame-board.test.ts makes again:
// - the pictures: every frame's pixels as the monitor shows them, 3 bytes each (red, green, blue), frame after frame;
// - the memory: what a processor of the board reads in each range of `memory`, after the last frame;
// - the sound, for a run that names a rate: that many samples a second from power-on, 16 bits each, as MAME writes them.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import type { Tier } from '../src/executor.ts';
import type { Check, CheckEnv } from '../src/evidence.ts';
import { CONTROL, parseSets, storagesOf, type GameSet, type Sets } from '../web/sets.ts';
import type { Port } from './arcade-boards.ts';

// Of a sound whose samples can only be `zero` and whole numbers of steps of `size` from it: they are compared as those numbers, because MAME computes with fractions of 24 bits, whose last ones differ
// from one compiler to another and now and then decide between a sample and the next.
export type Steps = { zero: number; size: number };

export const inSteps = (sound: Int16Array, steps?: Steps): Int16Array => (steps ? sound.map((v) => Math.round((v - steps.zero) / steps.size)) : sound);

export type BoardRun = {
  name: string;
  set: string;
  storages: Record<string, Uint8Array>; // the ROMs; what else the board holds is the set's
  frames: number;
  apart?: Record<string, Uint8Array>; // of these, what the description gets otherwise than MAME: the run says why
  recoloured?: Map<number, number>; // the colours of the description's pictures, red the highest byte, that MAME shows as others: the run says why
  held: number[][]; // held[k][p]: what player p + 1 holds before frame k (machines/cabinet)
  motion?: [x: number, y: number][]; // motion[k]: how far the mouse has moved before frame k: the board's axes (machines/cabinet) turn by it, and by what is held, in the frame after, and MAME gets what they then are
  // The samples of the left speaker, or the right one: all of MAME's at `rate`, or, for a chip whose samples MAME gives several times over,
  // one from each `every`, the first the one numbered `at`; `skip`: without so many of the first; `of`: whose they are, if the rate does not say it.
  sound?: { of?: string; rate: number; samples: number; right?: true; every?: number; at?: number; skip?: number; steps?: Steps };
};

export type Seen = { pictures?: string; memory: string; sound?: string };

export type BoardCheck = {
  id: string;
  machine: string;
  files: string[];
  ports: Port[];
  frameTicks: (root: string) => number; // from the start of one vertical blank to the next
  drawnLate?: (set: GameSet) => boolean; // MAME draws the set's pictures at the end of the vertical blank, so its first is the board's second
  lines?: true; // MAME draws the board's lines smoothed, in a way of its own: no picture is compared
  // What to compare after the last frame of a run of a set: a range that MAME's processor `cpu` reads (with `space`, not where its programs are but in the space that MAME calls so), and the board's memory
  // for it, from its byte `at` (or 0) on, with `bytes` in each element, the first the highest.
  memory: (set: GameSet, all: Sets) => { storage: string; at?: number; bytes: 1 | 2; cpu: string; space?: string; from: number; to: number }[];
  // A sample as MAME writes it, from the board's signals in the ticks in which `strobe` is 1, of which the one numbered
  // `first` (from 0) is MAME's first; with `each`, only one of so many ticks counts.
  sound?: (rate: number, right: boolean | undefined, set: GameSet, of?: string) => { first: number; each?: number; strobe: string; signals: string[]; mix: (values: number[]) => number | null };
  runs: (all: Sets) => BoardRun[];
  seen: Seen[];
};

// How many bytes of a storage a set's ROMs fill.
export const extent = (set: GameSet, storage: string): number =>
  Math.max(0, ...set.loads.filter((l) => l[1] === storage).map(([, , at, , count, group = 1, skip = 0]) => at + (count / group) * (group + skip) - skip));

export const setOf = (all: Sets, name: string): GameSet => all.sets.find((s) => s.name === name)!;

// The bytes that a set's list gives for a storage.
export const dataOf = (all: Sets, set: GameSet, storage: string): number[] => all.data[set.data.find((i) => all.data[i][0] === storage)!][1];

// The files of a set, by SHA-1 of the ones that they stand for, whose loads put them so into the storages. A file that a set
// loads at several places has the bytes of the last.
export function filesOf(all: Sets, set: GameSet, storages: Record<string, Uint8Array>): Record<string, Uint8Array> {
  const out: Record<string, Uint8Array> = {};
  for (const [rom, storage, at, from, count, group = 1, skip = 0, reverse = 0] of set.loads) {
    const [, bytes, sha1] = all.roms[rom];
    const file = out[sha1] ??= new Uint8Array(bytes);
    const source = storages[storage] ?? new Uint8Array(0);
    for (let i = 0, o = at; i < count; i += group, o += group + skip) for (let k = 0; k < group; k++) file[from + i + (reverse ? group - 1 - k : k)] = source[o + k] ?? 0;
  }
  return out;
}

// What the cabinet's four axes are in each frame of a run, from the bytes that say how each turns, as machines/cabinet has it.
export function turned(axes: Uint8Array, motion: [number, number][], held: number[][]): number[][] {
  const rows = [0, 1, 2, 3].map((k) => axes.subarray(12 * k, 12 * k + 12));
  const places = rows.map(() => 0);
  const byPad = rows.map(() => false);
  return motion.map((_, k) => rows.map((row, i) => {
    if (row[8] & 12) throw new Error('an axis that goes round from end to end, or turns once each time');
    const which = row[8] & 1;
    const moved = k === 0 ? 0 : motion[k - 1][which] - (motion[k - 2]?.[which] ?? 0);
    const by = (w: number): number => (k > 0 && w < CONTROL.none && ((held[k - 1][w >> 4] ?? 0) >> (w & 15)) & 1 ? row[2] << 8 | row[3] : 0);
    const turn = by(row[1]) - by(row[0]);
    const pull = row[4] << 8 | row[5];
    if (moved !== 0) byPad[i] = false;
    if (by(row[1]) || by(row[0])) byPad[i] = true;
    else if (byPad[i] && pull) places[i] = Math.sign(places[i]) * Math.max(0, Math.abs(places[i]) - pull);
    places[i] += turn + moved * (((row[6] << 8 | row[7]) << 16) >> 16);
    if (row[8] & 2) places[i] = Math.max((row[9] - row[11]) * 256, Math.min((row[10] - row[11]) * 256, places[i]));
    return (row[11] + (places[i] >> 8)) & 0xff;
  }));
}

// The board's input bits whose control is held, as the fields of MAME's input ports: for each port, 1 for each closed; and with `axes` the bits of what the axes are.
export function closed(ports: Port[], set: GameSet, held: number[], axes?: number[]): Record<string, number> {
  const out: Record<string, number> = {};
  let i = 0;
  for (const { tag, or = [], bits, from = 0 } of ports) {
    let bitsHeld = 0;
    for (let b = from; b < from + bits; b++, i++) {
      const w = set.wiring[i] ?? CONTROL.none;
      if ((w & CONTROL.none) === 0 && ((held[(w >> 4) & 3] ?? 0) >> (w & 15)) & 1) bitsHeld += 2 ** b;
      if (axes && (w & 0x60) === 0x60 && ((axes[(w >> 3) & 3] >> (w & 7)) ^ (w >> 7)) & 1) bitsHeld += 2 ** b;
    }
    for (const name of [tag, ...or]) out[name] = ((out[name] ?? 0) | bitsHeld) >>> 0;
  }
  return out;
}

const concat = (parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};

export type Gave = { pictures: Uint8Array[]; memory: Uint8Array; sound: Int16Array | null };

export const hashesOf = (g: Gave): Seen => ({
  ...(g.pictures.length > 0 ? { pictures: sha256(concat(g.pictures)) } : {}), memory: sha256(g.memory),
  ...(g.sound ? { sound: sha256(new Uint8Array(g.sound.buffer, g.sound.byteOffset, g.sound.byteLength)) } : {}),
});

// What the board gives for a run.
export function boardGives(board: BoardCheck, sources: { file: string; text: string }[], all: Sets, run: BoardRun, tier: Tier): Gave {
  const set = setOf(all, run.set);
  const s = new Session(elaborate(sources, set.root), tier);
  const files = filesOf(all, set, { ...run.storages, ...run.apart });
  const storages = storagesOf(all, set, (rom) => files[all.roms[rom][2]]);
  for (const [name, bytes] of Object.entries(storages)) s.load(name, bytes);
  const pads = s.design.signals.filter((x) => x.role === 'input').map((x) => x.path);
  const hold = (k: number) => { run.motion?.[k]?.forEach((v, i) => s.setInput(i === 0 ? 'motion_x' : 'motion_y', BigInt(v & 0xffff))); for (const p of [1, 2, 3, 4]) if (pads.includes(`p${p}`)) s.setInput(`p${p}`, BigInt(run.held[k]?.[p - 1] ?? 0)); };
  const ticks = board.frameTicks(set.root);
  const made = run.sound && board.sound!(run.sound.rate, run.sound.right, set, run.sound.of);
  const sound: number[] = [];
  const m = s.machine;
  const slots = made?.signals.map((p) => ({ slot: m.signalSlot(p), shift: 32 - s.design.signals[m.signalSlot(p)].width })) ?? [];
  let strobes = 0;
  const taps = made && { signals: [made.strobe], visit: () => { if (strobes++ % (made.each ?? 1) !== 0) return; const v = made.mix(slots.map((x) => (m.signalNumber(x.slot) << x.shift) >> x.shift)); if (v !== null) sound.push(v); } };
  const pictures: Uint8Array[] = [];
  hold(0);
  s.run(1, { taps }); // a board may give the frame that ends at power-on, at the start of the vertical blank: none drawn
  if (board.drawnLate?.(set)) s.run(ticks, { untilFrame: true, taps });
  for (let k = 1; k <= run.frames; k++) {
    const { rgba } = s.run(ticks, { untilFrame: true, taps }).frames[0];
    const rgb = new Uint8Array((rgba.length / 4) * 3);
    for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) { rgb[j] = rgba[i]; rgb[j + 1] = rgba[i + 1]; rgb[j + 2] = rgba[i + 2]; }
    if (run.recoloured) for (let j = 0; j < rgb.length; j += 3) { const c = run.recoloured.get(rgb[j] << 16 | rgb[j + 1] << 8 | rgb[j + 2]); if (c !== undefined) { rgb[j] = c >> 16; rgb[j + 1] = (c >> 8) & 255; rgb[j + 2] = c & 255; } }
    if (!board.lines) pictures.push(rgb);
    if (k < run.frames) hold(k);
  }
  const memory = concat(board.memory(set, all).map(({ storage, at = 0, bytes, from, to }) => {
    const slot = m.memSlot(storage);
    return Uint8Array.from({ length: to - from + 1 }, (_, n) => { const i = at + n; return bytes === 1 ? Number(m.memValue(slot, i)) : (Number(m.memValue(slot, i >> 1)) >> (i % 2 === 0 ? 8 : 0)) & 0xff; });
  }));
  return { pictures, memory, sound: run.sound ? inSteps(Int16Array.from(sound.slice(made!.first + (run.sound.skip ?? 0), made!.first + run.sound.samples + (run.sound.skip ?? 0))), run.sound.steps) : null };
}

export const setsPath = (board: BoardCheck): string => `machines/${board.machine}/sets.json`;

export const checkOf = (board: BoardCheck): Check => ({
  id: board.id,
  machine: board.machine,
  async run(env: CheckEnv) {
    const sources = await Promise.all(board.files.map(async (file) => ({ file, text: await env.text(file) })));
    const all = parseSets(JSON.parse(await env.text(setsPath(board))), setsPath(board));
    const items = board.runs(all).map((run, k) => {
      const got = hashesOf(boardGives(board, sources, all, run, wasm));
      const want = board.seen[k];
      const failures = (['pictures', 'memory', 'sound'] as const).filter((p) => got[p] !== want?.[p]).map((p) => `the ${p} differ from MAME's`);
      return { id: run.name, passed: failures.length === 0 ? 1 : 0, total: 1, failures };
    });
    return { check: board.id, unit: 'run', items };
  },
});
