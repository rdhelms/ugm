// Cartridges for WASM-4 written by UGM, in WebAssembly's text format.

// Numbers that a seed decides (mulberry32), each from 0 to below n.
export function numbers(seed: number): (n: number) => number {
  let a = seed;
  return (n) => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n);
  };
}

export const IMPORTS = `
  (import "env" "memory" (memory 1))
  (import "env" "blit" (func $blit (param i32 i32 i32 i32 i32 i32)))
  (import "env" "blitSub" (func $blitSub (param i32 i32 i32 i32 i32 i32 i32 i32 i32)))
  (import "env" "line" (func $line (param i32 i32 i32 i32)))
  (import "env" "hline" (func $hline (param i32 i32 i32)))
  (import "env" "vline" (func $vline (param i32 i32 i32)))
  (import "env" "oval" (func $oval (param i32 i32 i32 i32)))
  (import "env" "rect" (func $rect (param i32 i32 i32 i32)))
  (import "env" "text" (func $text (param i32 i32 i32)))
  (import "env" "textUtf8" (func $textUtf8 (param i32 i32 i32 i32)))
  (import "env" "textUtf16" (func $textUtf16 (param i32 i32 i32 i32)))
  (import "env" "tone" (func $tone (param i32 i32 i32 i32)))
  (import "env" "diskr" (func $diskr (param i32 i32) (result i32)))
  (import "env" "diskw" (func $diskw (param i32 i32) (result i32)))`;

const call = (name: string, ...args: number[]): string => `(call $${name} ${args.map((a) => `(i32.const ${a})`).join(' ')})`;

// The drawing functions, each in turn the only one of a frame, with places and sizes on, off and across the edges of
// the screen, and drawing colours of every kind.
export const DRAWN = ['blit', 'blitSub', 'line', 'hline', 'vline', 'oval', 'rect', 'text', 'textUtf8', 'textUtf16'] as const;
export function drawingCard(seed: number, frames: number, each = 10, only?: string): string {
  const n = numbers(seed);
  const DATA = 0x4000; // 1024 bytes of sprites, then texts
  const place = (): number => [n(200) - 20, n(160), n(400) - 200][n(3)];
  const size = (): number => [n(40), n(200), n(12)][n(3)];
  const one = (name: string): string => {
    const colours = `(i32.store16 (i32.const 0x14) (i32.const ${n(65536)}))`;
    const at = DATA + n(512);
    const flags = n(16);
    const text = DATA + 1024 + 40 * n(8);
    const args = {
      blit: () => [at, place(), place(), n(40), n(40), flags],
      blitSub: () => [at, place(), place(), n(24), n(24), n(16), n(16), 8 + n(40), flags],
      line: () => [place(), place(), place(), place()],
      hline: () => [place(), place(), size()],
      vline: () => [place(), place(), size()],
      oval: () => [place(), place(), 1 + size(), 1 + size()],
      rect: () => [place(), place(), size(), size()],
      text: () => [text, place(), place()],
      textUtf8: () => [text, n(40), place(), place()],
      textUtf16: () => [text, 2 * n(20), place(), place()],
    }[name]!();
    return colours + call(name, ...args);
  };
  const bytes = (count: number, of: () => number): string => Array.from({ length: count }, () => `\\${of().toString(16).padStart(2, '0')}`).join('');
  const update = Array.from({ length: frames }, (_, f) => {
    const name = only ?? DRAWN[f % DRAWN.length];
    return `(func $frame${f} ${Array.from({ length: each }, () => one(name)).join('\n')})`;
  });
  return `(module ${IMPORTS}
    (global $f (mut i32) (i32.const 0))
    (table funcref (elem ${update.map((_, f) => `$frame${f}`).join(' ')}))
    (data (i32.const ${DATA}) "${bytes(1024, () => n(256))}")
    (data (i32.const ${DATA + 1024}) "${Array.from({ length: 8 }, () => `${bytes(39, () => [10, 1 + n(31), 32 + n(224), 32 + n(96), 65 + n(26)][n(5)])}\\00`).join('')}")
    ${update.join('\n')}
    (func (export "update")
      (call_indirect (global.get $f))
      (global.set $f (i32.add (global.get $f) (i32.const 1)))))`;
}
