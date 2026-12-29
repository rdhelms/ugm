// Loops that the WebAssembly tier computes four steps at once (src/lanes.ts), against the reference interpreter: generated ones with numbers of IEEE 754
// (those without are among the descriptions of checks/tiers.ts), and the blocks in which such loops say that they have written.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { WRITTEN_BLOCK } from '../src/executor.ts';
import { VECTORS } from '../src/lanes.ts';
import { describe, lockstep } from '../src/lockstep.ts';
import { wasm } from '../src/wasm.ts';
import { elaborated } from '../checks/tiers.ts';
import { inline, sources } from './load.ts';
import { randomLoops } from './random.ts';

// How many instructions that store a vector the modules have that `make` makes.
function vectorsOf(make: () => void): number {
  const { Module } = WebAssembly;
  let n = 0;
  WebAssembly.Module = new Proxy(Module, { construct(m, [bytes]: [Uint8Array]) { for (let i = 1; i < bytes.length; i++) if (bytes[i - 1] === 0xfd && bytes[i] === 11) n++; return new m(bytes as Uint8Array<ArrayBuffer>); } });
  try { make(); } finally { WebAssembly.Module = Module; }
  return n;
}

test('loops with numbers of IEEE 754 give what the reference interpreter gives', () => {
  const numbers = sources('machines/webassembly').find((s) => s.file.endsWith('/float.ugm'))!.text;
  for (let seed = 1; seed <= 200; seed++) {
    const g = randomLoops(seed, numbers);
    const r = lockstep(elaborated(g), wasm, [], g.ticks);
    assert.equal(r, null, r ? `seed ${seed}: ${describe(r)}` : '');
  }
});

test('loops over memories are written with vectors, and say where they have written', () => {
  assert.ok(VECTORS);
  const text = `component far {
    mem bytes: u8[400000];
    mem words: u32[300000];
    mem places: u32[64];
    reg at: u32;
    tick {
      at = at + 4090;
      for i: u32 in 0..64 { places[i] = at * 7 + i * 5000; }
      for i: u32 in 1..40 { bytes[at + i] = 1; }
      for i: u32 in 0..9000 { if i < at { words[at + i] = i; } }
      for i: u32 in 0..64 { words[places[i]] = 5; }
    }
  }`;
  const m = wasm(inline(text, 'far'));
  assert.ok(vectorsOf(() => wasm(inline(text, 'far'))) >= 3);
  let at = 0;
  for (let t = 0; t < 60; t++) {
    const mark = m.mark!();
    m.step();
    at += 4090;
    const blocks = (places: number[], size: number): number[] => [...new Set(places.filter((x) => x < size).map((x) => Math.floor(x / WRITTEN_BLOCK)))].sort((a, b) => a - b);
    const range = (from: number, n: number): number[] => Array.from({ length: n }, (_, i) => from + i);
    assert.deepEqual(m.writtenSince!(m.memSlot('bytes'), mark), blocks(range(at + 1, 39), 400000), `tick ${t}`);
    const words = [...range(at, Math.min(at, 9000)), ...range(0, 64).map((i) => at * 7 + i * 5000)];
    assert.deepEqual(m.writtenSince!(m.memSlot('words'), mark), blocks(words, 300000), `tick ${t}`);
  }
});
