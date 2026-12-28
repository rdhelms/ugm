// UGM's own sounds for the six rhythm sounds of the YM2608 (machines/ym2608), in place of the ROM inside the chip, whose
// recordings are Yamaha's. `rhythmRom` computes each sound here from tones and noise that fade, and writes it as the chip
// reads it: 4 bits a step (ADPCM-A), the high half of a byte first, at the addresses of BEGINS (machines/ym2610, adpcm_a).
// The bass drum, the snare drum, the cymbal and the hi-hat have 18490 steps a second, the tom-tom and the rim shot half as many.
//
// The arithmetic is only +, - and x, whose results every computer rounds alike, so that the bytes are always the same.

const STEPS = [16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190,
  209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552];
const MOVE = [-1, -1, -1, -1, 2, 5, 7, 9];
const FAST = 18490;
const SLOW = 9245;

// The bytes of a sound of values from -1 to 1. Each step takes the one of the 16 halves that comes nearest to the value.
function encode(at: (n: number) => number, bytes: number): Uint8Array {
  const out = new Uint8Array(bytes);
  let value = 0;
  let stride = 0;
  for (let n = 0; n < 2 * bytes; n++) {
    // It fades to nothing in its last sixteenth, because the chip falls silent at the end.
    const fade = Math.min(1, (2 * bytes - 1 - n) * 8 / bytes);
    const want = at(n) * fade * 1900;
    let best = 0;
    let missed = Infinity;
    let then = 0;
    for (let half = 0; half < 16; half++) {
      const by = Math.floor((2 * (half & 7) + 1) * STEPS[stride] / 8);
      const next = half >= 8 ? value - by : value + by;
      const off = Math.abs(next - want);
      if (next >= -2048 && next <= 2047 && off < missed) {
        missed = off;
        best = half;
        then = next;
      }
    }
    value = then;
    stride = Math.max(0, Math.min(48, stride + MOVE[best & 7]));
    out[n >> 1] |= n % 2 === 0 ? best << 4 : best;
  }
  return out;
}

// A tone from -1 to 1 that begins at `from` turns a second, comes towards `to` by the part `bend` of what is left at each
// step, and fades to `keep` of itself at each step.
function tone(rate: number, from: number, to: number, bend: number, keep: number): () => number {
  let x = 0;
  let y = 1;
  let hertz = from;
  let level = 1;
  return () => {
    // A turn of the point (x, y) by a small angle, held at the distance 1 from the middle.
    const angle = 6.283185307179586 * hertz / rate;
    const dx = angle - angle * angle * angle * (1 / 6);
    const dy = 1 - angle * angle * 0.5;
    [x, y] = [x * dy + y * dx, y * dy - x * dx];
    const right = 1.5 - 0.5 * (x * x + y * y);
    x *= right;
    y *= right;
    hertz += (to - hertz) * bend;
    level *= keep;
    return x * level;
  };
}

// Noise from -1 to 1 that fades; `high` leaves out its low part.
function noise(seed: number, keep: number, high = false): () => number {
  let bits = seed;
  let last = 0;
  let level = 1;
  return () => {
    bits ^= bits << 13;
    bits ^= bits >>> 17;
    bits ^= bits << 5;
    const now = (bits >>> 0) * (2 / 4294967296) - 1;
    const out = high ? (now - last) * 0.5 : now;
    last = now;
    level *= keep;
    return out * level;
  };
}

// The sound of struck metal: square waves whose rates have no common measure.
function metal(keep: number): () => number {
  const rates = [2050, 3042, 3694, 5227, 5400, 8003].map((hertz) => hertz / FAST);
  const turns = rates.map(() => 0);
  let level = 1;
  return () => {
    let sum = 0;
    for (let i = 0; i < rates.length; i++) {
      turns[i] = turns[i] + rates[i] >= 1 ? turns[i] + rates[i] - 1 : turns[i] + rates[i];
      sum += turns[i] < 0.5 ? 1 : -1;
    }
    level *= keep;
    return sum * (1 / 6) * level;
  };
}

function mix(...parts: [number, () => number][]): () => number {
  return () => parts.reduce((sum, [level, part]) => sum + level * part(), 0);
}

export function rhythmRom(): Uint8Array {
  return Uint8Array.from([
    ...encode(mix([0.95, tone(FAST, 190, 62, 0.006, 0.9975)], [0.2, noise(11, 0.97)]), 0x1C0),
    ...encode(mix([0.45, tone(FAST, 330, 185, 0.01, 0.9955)], [0.6, noise(23, 0.9968, true)], [0.25, noise(29, 0.995)]), 0x280),
    ...encode(mix([0.4, metal(0.9996)], [0.4, noise(37, 0.99965, true)], [0.25, noise(41, 0.996, true)]), 0x1740),
    ...encode(mix([0.4, metal(0.9945)], [0.45, noise(43, 0.994, true)]), 0x180),
    ...encode(mix([0.95, tone(SLOW, 230, 112, 0.004, 0.997)], [0.12, noise(53, 0.96)]), 0x280),
    ...encode(mix([0.55, tone(SLOW, 1720, 1650, 0.02, 0.975)], [0.4, tone(SLOW, 480, 450, 0.02, 0.98)], [0.2, noise(61, 0.9)]), 0x80),
  ]);
}
