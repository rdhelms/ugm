// Keeps the sound of a `host audio` output whole, at its own pitch, whatever speed the machine runs at. Samples come in
// as fast as the machine makes them and go out at the declared rate. While the two keep step, the samples go out as they
// came. When the machine falls behind, a short piece of the sound is played again, and when it gets ahead, a short piece
// is left out: each time from the place near by where the sound is most like what it would have gone on with, and faded
// over into it. So a machine that runs at half its speed is heard at half its speed, with no gaps, and at its pitch.
//
// The sound goes out in pieces of PIECE_SECONDS. Before each piece, `next` compares how many samples wait after it with
// how many should (`wanted`), and the difference says how far back or ahead to go. When the samples run out, because the
// machine was paused or a wait took longer than what was kept, the sound fades out, and it fades in again once `wanted`
// samples wait; each time they run out while the machine runs, a little more is kept, up to MOST_SECONDS.

const PIECE_SECONDS = 0.02;
const LEAST_SECONDS = 0.025; // the samples that wait, at first
const MOST_SECONDS = 0.16;
const HELD_SECONDS = 1; // the samples kept at most, the played ones that a piece can be taken from again among them
const BEFORE_SECONDS = 0.05; // the played samples kept
const SEARCH_SECONDS = 0.012; // how far around the place aimed at the most like one is looked for
const SLACK_SECONDS = 0.03; // more than wanted by this much, and some are left out
const SHORT_SECONDS = 0.01; // fewer than wanted by this much, and some are played again
const STOPPED_SECONDS = 0.1; // no samples for so long: the machine has stopped, and the sound fades out
const COMPARED = 160; // about how many samples of a piece are compared

export class Stretch {
  readonly piece: number; // samples in a piece
  private readonly rate: number;
  private readonly held: Float32Array[]; // the samples kept of each channel: a ring
  private readonly size: number;
  private readonly fade: Float32Array;
  private begin = 0; // the first sample kept, counted from the first that ever came
  private end = 0; // one past the last that came
  private at = 0; // the sample that the sound goes on with
  private sounding = false;
  private wanted: number;
  private quiet = 0; // the samples that went out since any came

  constructor(rate: number, channels: number) {
    this.rate = rate;
    this.piece = Math.max(16, Math.round(rate * PIECE_SECONDS));
    this.size = Math.ceil(rate * HELD_SECONDS);
    this.held = Array.from({ length: channels }, () => new Float32Array(this.size));
    this.fade = Float32Array.from({ length: this.piece }, (_, i) => 0.5 - 0.5 * Math.cos((Math.PI * (i + 0.5)) / this.piece));
    this.wanted = Math.round(rate * LEAST_SECONDS);
  }

  // The samples that came and have not gone out.
  get waiting(): number {
    return this.end - this.at;
  }

  push(channels: readonly Float32Array[]): void {
    const n = channels[0].length;
    if (n === 0) return;
    for (let c = 0; c < this.held.length; c++) {
      const [from, to] = [channels[c], this.held[c]];
      for (let i = Math.max(0, n - this.size); i < n; i++) to[(this.end + i) % this.size] = from[i];
    }
    this.end += n;
    this.begin = Math.max(this.begin, this.end - this.size);
    // More came than is kept: the oldest are left out.
    this.at = Math.max(this.at, Math.min(this.end, this.begin + Math.round(this.rate * BEFORE_SECONDS)));
    this.quiet = 0;
  }

  // Writes the next piece of each channel to `out`.
  next(out: readonly Float32Array[]): void {
    const { piece, rate } = this;
    const running = this.quiet < rate * STOPPED_SECONDS;
    this.quiet += piece;
    if (!this.sounding) {
      if (this.waiting < this.wanted + piece || !running) {
        for (const o of out) o.fill(0);
        return;
      }
      this.sounding = true;
      this.mix(out, null, this.at);
      this.at += piece;
      return;
    }
    const over = this.waiting - piece - this.wanted;
    let to = this.at;
    if (over < -rate * SHORT_SECONDS && running) to = this.likest(this.at + Math.max(over, -rate * (BEFORE_SECONDS - PIECE_SECONDS)), true);
    else if (over > rate * SLACK_SECONDS) to = this.likest(this.at + over, false);
    if (to + piece > this.end) {
      // The samples have run out.
      this.sounding = false;
      if (running) this.wanted = Math.min(this.wanted + piece / 2, Math.round(rate * MOST_SECONDS));
      this.mix(out, this.at, null);
      this.at = this.end;
      return;
    }
    this.mix(out, this.at, to);
    this.at = to + piece;
  }

  // The place near `aim` from which the sound is most like the sound from `at`. again: a place before `at`, else one after.
  private likest(aim: number, again: boolean): number {
    const reach = Math.round(this.rate * SEARCH_SECONDS);
    const least = Math.round(this.rate * 0.002);
    const from = Math.max(this.begin, Math.round(aim) - reach, again ? this.begin : this.at + least);
    const to = Math.min(this.end - this.piece, Math.round(aim) + reach, again ? this.at - least : this.end);
    // What can be compared: a piece from `at`, as far as it has come.
    const n = Math.min(this.piece, this.end - this.at);
    if (to < from) return this.at;
    if (n < 8) return Math.min(to, Math.max(from, Math.round(aim)));
    const step = Math.max(1, Math.floor(n / COMPARED));
    const score = (p: number): number => {
      let [product, energy] = [0, 1e-9];
      for (const h of this.held) for (let i = 0; i < n; i += step) {
        const [a, b] = [h[(this.at + i) % this.size], h[(p + i) % this.size]];
        product += a * b;
        energy += b * b;
      }
      return product / Math.sqrt(energy);
    };
    let [best, most] = [Math.min(to, Math.max(from, Math.round(aim))), -Infinity];
    const look = (p: number): void => {
      const s = score(p);
      if (s > most) [best, most] = [p, s];
    };
    // Every few places first, and then each place around the best of them.
    const stride = Math.max(1, Math.round(this.rate / 8000));
    for (let p = from; p <= to; p += stride) look(p);
    for (let p = Math.max(from, best - stride + 1), last = Math.min(to, best + stride - 1); p <= last; p++) look(p);
    return best;
  }

  // The piece from `from` faded over into the piece from `to`; null: silence. Samples that have not come are the last that did.
  private mix(out: readonly Float32Array[], from: number | null, to: number | null): void {
    for (let c = 0; c < out.length; c++) {
      const h = this.held[c];
      const read = (p: number | null, i: number): number => (p === null || this.end === this.begin ? 0 : h[Math.min(p + i, this.end - 1) % this.size]);
      if (from === to) for (let i = 0; i < this.piece; i++) out[c][i] = read(to, i);
      else for (let i = 0; i < this.piece; i++) out[c][i] = read(from, i) * (1 - this.fade[i]) + read(to, i) * this.fade[i];
    }
  }
}
