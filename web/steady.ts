// Takes the steady part out of one channel of sound, as the capacitors between a machine's sound chip and its
// loudspeaker do: a chip that rests at a level other than zero is silent, and leaves the whole range to the other sounds
// that are heard with it. What changes faster than a few times a second passes as it is.

const LOWEST_HZ = 2; // at this frequency, 0.7 of the sound passes

export class Steady {
  private level: number | null = null; // the steady part so far; the first sample is all steady
  private readonly follow: number;

  constructor(rate: number) {
    this.follow = 1 - Math.exp((-2 * Math.PI * LOWEST_HZ) / rate);
  }

  // What is heard of the next sample.
  without(sample: number): number {
    this.level ??= sample;
    this.level += (sample - this.level) * this.follow;
    return sample - this.level;
  }
}
