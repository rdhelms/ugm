// Text in table initializers (syntax.ts): each character stands for its ASCII code.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { DescriptionError } from '../src/index.ts';
import { inline } from './load.ts';

const table = (decl: string): bigint[] => inline(`${decl}\ncomponent c { out y: u8; comb { y = T[0] == 0 ? 8'd0 : 8'd1; } }`, 'c').tables.find((t) => t.name === 'T')!.values;

test('a text gives a table the code of each character', () => {
  assert.deepEqual(table('const T: u8[5] = "Hi ~!";'), [0x48n, 0x69n, 0x20n, 0x7en, 0x21n]);
  assert.deepEqual(table('const T: u8[0] = "";'), []);
  assert.deepEqual(table('const T: u16[6] = [1, "AB", 2, "", "C", 0x300];'), [1n, 0x41n, 0x42n, 2n, 0x43n, 0x300n]);
});

test('a text is checked like every other list of values', () => {
  assert.throws(() => table('const T: u8[4] = "ABC";'), /declares 4 values but lists 3/);
  assert.throws(() => table('const T: u6[1] = "A";'), /does not fit in u6/);
  assert.throws(() => table('const T: u8[2] = "A\tB";'), (e: unknown) => e instanceof DescriptionError && /from " " to "~"/.test(e.message) && /:1:20:/.test(e.message));
  assert.throws(() => inline('const T: u8[2] = "AB', 'c'), /unterminated text/);
  assert.throws(() => table('const T: u8[2] = "AB'), /:1:21: text holds only/);
  assert.throws(() => table('const T: u8 = "A";'), DescriptionError);
  assert.throws(() => inline('component c { out y: u8; comb { y = "A"; } }', 'c'), DescriptionError);
});
