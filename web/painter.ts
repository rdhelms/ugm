// Painting on the picture of the running game, in the worker (the page's side is paint.ts): what a part of the picture last
// shown is made of (src/pixels.ts), the colours that its pixels can have (src/paint.ts), the picture as the machine makes it
// of what the person paints, and, when they put it in the game, the bytes of its file that say so (src/origins.ts).

import { Origins, changesFor, type Dot } from '../src/origins.ts';
import { Painting } from '../src/paint.ts';
import { BITS, Pixels, changesOf, cellOf, keyOf, type Bit, type Box, type Shown } from '../src/pixels.ts';
import type { Rewind } from '../src/rewind.ts';
import { toRGBA, type Session } from '../src/host.ts';
import type { Tier } from '../src/executor.ts';
import type { FromRunner, ToRunner } from './protocol.ts';

// The picture last shown, and the machine that shows it: held at that moment until the person runs it on.
export type Moment = { session: Session; rewind: Rewind; tier: Tier; shown: Shown };

export type PainterHost = {
  send: (m: FromRunner) => void;
  // Pauses the machine, and gives the moment that it is at.
  moment: (video: string, width: number, height: number) => Moment;
  // The Session that is open, if it is paused.
  paused: () => Session | null;
  // The target key of the content that a mod can change in a memory, if any.
  targetIn: (path: string) => string | null;
  patch: (m: Extract<ToRunner, { t: 'patch' }>) => void;
};

const ORIGINS_MS = 20000; // about how long the worker looks for where the painted pixels come from
const SLICE_MS = 40; // for how long it works before it takes messages

export class Painter {
  private readonly host: PainterHost;
  private id = 0;
  private at: Moment | null = null;
  private open: { session: Session; tick: number } | null = null; // the machine that the painting goes into, and where it is
  private painting: Painting | null = null;
  private readonly undo: Bit[][] = [];
  private kept: Bit[] = []; // the bits that are changed in the open machine already, by where it holds them
  private dots = new Map<Bit, Dot>();

  constructor(host: PainterHost) {
    this.host = host;
  }

  private get still(): boolean {
    const now = this.host.paused();
    return this.open !== null && now === this.open.session && now.tick === this.open.tick;
  }

  private over(id: number): void {
    this.at = this.open = this.painting = null;
    this.host.send({ t: 'paint-over', id });
  }

  // Runs some work to its end, in slices, and tells how much of it is done; false when something else came between.
  private async work(id: number, steps: Generator<number | void>, tell: (done: number) => void): Promise<boolean> {
    for (;;) {
      const end = performance.now() + SLICE_MS;
      let done = 0;
      while (performance.now() < end) {
        const r = steps.next();
        if (r.done) return true;
        done = r.value ?? done;
      }
      tell(done);
      await new Promise((next) => setTimeout(next, 0));
      if (id !== this.id) return false;
      if (!this.still) {
        this.over(id);
        return false;
      }
    }
  }

  async start({ id, video, width, height, box }: Extract<ToRunner, { t: 'paint' }>): Promise<void> {
    this.id = id;
    this.painting = null;
    try {
      // The moment is the same while the machine is still at it, but for one that a painting was put in: that has shown no
      // picture since.
      if (this.at === null || !this.still || this.kept.length > 0) this.at = this.host.moment(video, width, height);
      const { session, rewind, tier, shown } = this.at;
      this.open = { session, tick: session.tick };
      this.undo.length = 0;
      this.kept = [];
      this.dots.clear();
      const pixels = new Pixels(rewind, tier, shown, box);
      const painting = new Painting(pixels);
      if (!(await this.work(id, pixels.find(), (rows) => this.host.send({ t: 'paint-work', id, part: 'pixels', done: rows / box.height })))) return;
      if (!(await this.work(id, painting.learn(), (rows) => this.host.send({ t: 'paint-work', id, part: 'colours', done: rows / box.height })))) return;
      this.painting = painting;
      this.host.send({
        t: 'canvas', id, box,
        pixels: Uint32Array.from(painting.ways, (_, i) => pixels.colour(i)),
        ways: painting.ways.map((w) => Uint32Array.from(w.keys())),
        any: painting.ways.map((_, i) => painting.any(i)),
        fronts: Math.max(...painting.front.map((f) => f.length)),
      });
    } catch (e) {
      if (id === this.id) this.host.send({ t: 'paint-failed', id, why: (e as Error).message });
    }
  }

  dab({ id, places, colour, on }: Extract<ToRunner, { t: 'dab' }>): void {
    if (id !== this.id || !this.painting) return;
    if (!this.still) return this.over(id);
    this.undo.push(this.painting.painted);
    let refused = 0;
    for (const p of places) if (!this.painting.paint(p, colour, on)) refused++;
    this.show(id, refused);
  }

  undab(id: number): void {
    if (id !== this.id || !this.painting) return;
    if (!this.still) return this.over(id);
    const before = this.undo.pop();
    if (before) this.painting.painted = before;
    this.show(id, 0);
  }

  // Shows the picture as the machine makes it with what is painted.
  private show(id: number, refused: number): void {
    const { box, shown } = this.painting!.pixels;
    const picture = this.painting!.pixels.with(this.painting!.painted);
    const pixels = new Uint32Array(box.width * box.height);
    for (let y = 0; y < box.height; y++) pixels.set(picture.subarray((box.y + y) * shown.width + box.x, (box.y + y) * shown.width + box.x + box.width), y * box.width);
    this.host.send({ t: 'painted', id, pixels, refused, undo: this.undo.length, picture: toRGBA(picture) });
  }

  // Puts what is painted in the open machine, and in the content that the person loaded as far as it says those pixels.
  async keep(id: number): Promise<void> {
    if (id !== this.id || !this.painting) return;
    if (!this.still) return this.over(id);
    const { rewind, tier, shown } = this.at!;
    const { pixels } = this.painting;
    const { box } = pixels;
    const flipped = new Set(this.painting.painted);
    const before = new Set(this.kept);
    const painted = pixels.bits.filter((bits) => bits.some((b) => flipped.has(b)));
    const asked = [...new Set(painted.flat())];
    const open = asked.filter((b) => !this.dots.has(b));
    if (open.length > 0) {
      let found: Dot[] = [];
      const steps = new Origins(rewind, tier).of(open, Math.max(...pixels.from), ORIGINS_MS);
      const all = (function* (): Generator<void> { found = yield* steps; })();
      if (!(await this.work(id, all, () => this.host.send({ t: 'paint-work', id, part: 'origins', done: 0 })))) return;
      for (const d of found) for (const b of [d.source, ...d.copies]) this.dots.set(b, d);
    }
    const d = rewind.session.design;
    const target = (b: Bit): string | null => this.host.targetIn(d.mems[cellOf(keyOf(b)).slot].path);
    const dots = [...new Set(asked.map((b) => this.dots.get(b)!))].map((x) => ({ ...x, content: x.content && target(x.source) !== null }));
    const { content, passing } = changesFor(dots, painted, flipped);
    // In the machine as it is, both the content and what the machine made of it.
    const next = new Set([...content, ...flipped]);
    const changed = [...new Set([...next, ...before])].filter((b) => next.has(b) !== before.has(b));
    const m = this.host.paused()!.machine;
    const was = new Map(changesOf(before));
    const bytes: Extract<ToRunner, { t: 'patch' }>['bytes'] = [];
    for (const [key, by] of changesOf(changed)) {
      const { slot, index } = cellOf(key);
      const { path, width } = d.mems[slot];
      const at = target(key * BITS);
      const now = m.memValue(slot, index);
      // What the machine has since written anew is of another picture.
      if (at === null && Number((now ^ (was.get(key) ?? 0n)) & 0xffffffffn) !== pixels.element(key)) continue;
      const per = Math.ceil(width / 8);
      for (let byte = 0; byte < per; byte++) {
        const flips = (by >> BigInt(8 * byte)) & 0xffn;
        if (flips !== 0n) bytes.push({ byte: { path, index, width, byte, content: at === null ? null : { target: at, offset: index * per + byte } }, value: Number(((now >> BigInt(8 * byte)) & 0xffn) ^ flips) });
      }
    }
    const lost = new Set(passing);
    const passed = painted.filter((bits) => bits.some((b) => lost.has(b))).length;
    if (bytes.length > 0) this.host.patch({ t: 'patch', bytes, text: { picture: { ...box }, painted: painted.length - passed } });
    this.kept = [...next];
    const session = this.host.paused()!;
    this.open = { session, tick: session.tick };
    this.host.send({ t: 'paint-kept', id, painted: painted.length, passing: passed });
  }
}
