import type { Step } from './pc98-programs.ts';

export const PLANES = [0xa8000, 0xb0000, 0xb8000, 0xe0000];

export function random(seed: number): (n: number) => number {
  let x = seed >>> 0 || 1;
  return (n) => {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    return x % n;
  };
}

export const noise = (seed: number, words = 16000): Step[] => PLANES.map((p, i) => ['fill', p, words, seed + i, 0xffff, 0]);

// The EGC's registers in the order of their ports, from 4A0 on.
export const egc = (...registers: (number | null)[]): Step[] => registers.flatMap((v, i): Step[] => (v === null ? [] : [['o', 0x4a0 + 2 * i, v & 0xff], ['o', 0x4a1 + 2 * i, v >> 8]]));

// Its dots can be written while the pattern is chosen, which is why that comes first.
export const EGC_ON: Step[] = [['o', 0x7c, 0x80], ['o', 0x6a, 7, 5, 6], ...egc(0xfff0, 0x00ff, 0, 0, 0xffff, 0, 0, 15)];

export const EGC_OFF: Step[] = [['o', 0x6a, 7, 4, 6], ['o', 0x7c, 0]];

// Movements through the EGC, each to a place of its own. aligned: words on words. shifted: the first dots of both sides lie
// anywhere in their words, in both directions. bytes: a byte at a time, the first dots in the first bytes, in both directions.
// processor: what the processor writes is the source.
export type Kind = 'aligned' | 'shifted' | 'bytes' | 'processor';
export function movements(kind: Kind, seed: number): Step[] {
  const below = random(seed * 77 + kind.length);
  const steps: Step[] = [];
  for (let n = 0; n < (kind === 'aligned' ? 40 : 100); n++) {
    const [source, target] = kind === 'aligned' ? [0, 0] : [below(kind === 'bytes' ? 8 : 16), below(kind === 'bytes' ? 8 : 16)];
    const dots = kind === 'aligned' ? 16 * (4 + below(12)) : 1 + below(200), words = Math.ceil((target + dots) / 16);
    const back = (kind === 'shifted' || kind === 'bytes') && below(2) === 1, way = back ? -1 : 1, first = back ? 32 : 0;
    const from = below(200) * 2 + first, to = 0x2000 + n * 80 + first;
    // MAME keeps dots of the movement before this one, which a word that the processor gives clears.
    if (kind !== 'aligned') steps.push(...egc(0xfff0, 0, 0x0400, 0, null, 0, 0, 15), ['w', 0xaff00, 0]);
    const pattern = below(3), compose = below(4) === 0 && (kind === 'aligned' || kind === 'processor') ? 2 : 1;
    // The pattern is taken as the source is read or, where that is moved, as the target is written.
    const take = pattern !== 0 ? 0 : kind === 'aligned' ? 1 : 2;
    steps.push(...egc(0xfff0 | below(16), (pattern << 13) | (below(4) << 8) | 0xff, (compose << 11) | (kind === 'processor' ? 0x400 : 0) | (take << 8) | below(256), below(16), null, below(16),
      (back ? 0x1000 : 0) | (target << 4) | source, dots - 1));
    if (kind === 'processor') {
      steps.push(['w', 0xa8000 + to, ...Array.from({ length: words + (source > target ? 1 : 0) }, () => below(0x10000))]);
      continue;
    }
    if (kind === 'bytes') {
      const ahead = source > target ? 1 : 0;
      if (ahead > 0) steps.push(['copy', 0xa8000 + from, 0x10000, ahead, 1, way]);
      steps.push(['copy', 0xa8000 + from + ahead * way, 0xa8000 + to, Math.ceil((target + dots) / 8), 1, way]);
      continue;
    }
    // Where the source's first word has fewer dots than the target's takes, one more word is read first.
    if (source > target) steps.push(['copy', 0xa8000 + from, 0x10000, 1, 2, 1]);
    steps.push(['copy', 0xa8000 + from + (source > target ? 2 * way : 0), 0xa8000 + to, words, 2, way]);
  }
  return steps;
}

