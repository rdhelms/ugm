import { test } from './part.ts';
import assert from 'node:assert/strict';
import { allZero, copyBytes, emptyPieces } from '../src/zeros.ts';

test('a memory is copied whole, whichever pieces of it and of the memory that it is copied to are empty', () => {
  const n = 5 * 65536 + 12;
  const filled = (at: number[]): Uint8Array => { const all = new Uint8Array(n); for (const i of at) all[i] = 1 + i % 255; return all; };
  const from = filled([0, 65535, 65536 * 2 + 7, n - 1]);
  assert.deepEqual([...emptyPieces(from)], [0, 1, 0, 1, 1, 0]);
  for (const before of [[], [1], [65536], [65536 * 2, 65536 * 4 - 1, n - 2]]) {
    const to = filled(before);
    copyBytes(from, to, emptyPieces(from));
    assert.ok(Buffer.from(to).equals(from));
  }
});

test('a memory with one number that is not 0 is not empty, wherever that number is', () => {
  for (const all of [new Uint8Array(21), new Uint32Array(21)]) {
    assert.ok(allZero(all));
    for (let i = 0; i < all.length; i++) {
      all[i] = 128;
      assert.ok(!allZero(all), `at ${i}`);
      all[i] = 0;
    }
  }
});
