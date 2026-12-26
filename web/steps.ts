// When the page shows each frame of a video. The worker makes the frames in turns of its own, so they reach the page
// unevenly: were each drawn as it came, a refresh of the display would now and then get two of them and the next refresh
// none, and what moves on the screen would stop and jump. So each frame is shown at its time by the machine's clock, moved
// by as much as the latest of the last frames came late: a frame that comes sooner waits for its time.

const KEPT = 60; // of how many frames the lateness is kept
const LAG_MS = 25; // the most that a frame waits for others that came later than it
const NEW_MS = 250; // a lateness that changes by this much between two frames is a run started anew
// A frame is shown up to EASE_MS before its time, and passed over only once the time of the one after it is EASE_MS past.
// Between the two, a display whose refreshes fall near the frames' times shows each frame once.
const EASE_MS = 4;

export class Steps<Frame> {
  private waiting: { frame: Frame; time: number }[] = [];
  private late: number[] = []; // for each of the last frames, when it came less its time

  // A frame has come, at `now` (ms). time: its time by the machine's clock, at the speed it runs at (ms); null for a
  // frame to be shown at the next refresh in place of all that wait.
  push(frame: Frame, time: number | null, now: number): void {
    const last = this.late.at(-1);
    if (time === null || (last !== undefined && Math.abs(now - time - last) > NEW_MS)) {
      this.waiting = [];
      this.late = [];
    }
    if (time !== null) this.late.push(now - time);
    if (this.late.length > KEPT) this.late.shift();
    this.waiting.push({ frame, time: time ?? -Infinity });
  }

  // The frame to show at a refresh at `now`, or null when the one shown stays.
  next(now: number): Frame | null {
    const moved = Math.min(Math.max(...this.late), Math.min(...this.late) + LAG_MS);
    const due = (i: number) => this.waiting[i].time + (this.late.length > 0 ? moved : 0);
    if (this.waiting.length === 0 || due(0) > now + EASE_MS) return null;
    while (this.waiting.length > 1 && due(1) <= now - EASE_MS) this.waiting.shift();
    return this.waiting.shift()!.frame;
  }

  // The newest frame that waits, or null: for when no more come, and it is to be shown at once.
  newest(): Frame | null {
    const frame = this.waiting.at(-1)?.frame ?? null;
    this.waiting = [];
    this.late = [];
    return frame;
  }
}
