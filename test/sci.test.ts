// Checks of checks/sci.ts, the reader of SCI0 games' files, on a person's own copy of King's Quest IV (UGM_OWN_COPIES);
// skipped where no copy is held. That a font read here reads the game's own screen exactly is checked with the game's
// copy-protection question in test/ibmpc.test.ts.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { nodeEnv } from './corpus.ts';
import { KQ4 } from './ibmpc.ts';
import { SCI0_FONT, sci0Fonts, sci0Map, sci0Resource } from '../checks/sci.ts';

test('every resource that King\'s Quest IV\'s RESOURCE.MAP names unpacks, stored, by LZW or by Huffman coding, to the size its header gives, and its fonts read as bitmap fonts with no ink below their lines (needs a copy)', async (t) => {
  const files = new Map<string, Uint8Array>();
  for (const f of KQ4) {
    const bytes = await nodeEnv.own(f);
    if (!bytes) return t.skip('this host holds no copy of King\'s Quest IV');
    files.set(f.name, bytes);
  }
  const entries = sci0Map(files.get('RESOURCE.MAP')!);
  const methods = new Set<number>();
  for (const e of entries) {
    const volume = files.get(`RESOURCE.${String(e.volume).padStart(3, '0')}`)!;
    methods.add(new DataView(volume.buffer, volume.byteOffset).getUint16(e.offset + 6, true));
    sci0Resource(volume, e);
  }
  assert.deepEqual([...methods].sort(), [0, 1, 2], 'the copy has resources of each method');
  const fonts = sci0Fonts(files, Array.from({ length: 95 }, (_, i) => i + 32));
  assert.equal(fonts.size, new Set(entries.filter((e) => e.type === SCI0_FONT).map((e) => e.number)).size);
  for (const font of fonts.values()) assert.equal(font.glyphs.size, 95);
});
