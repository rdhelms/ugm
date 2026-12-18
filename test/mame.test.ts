// The licence gate of test/mame.ts, and what it holds for the descriptions already derived from MAME: every
// derivedFrom entry that names a file of MAME's tree names a file whose own first lines, at the entry's revision,
// state the entry's licence and the copyright holders its notice names.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Derived } from '../web/listing.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';
import { GATE_LICENCE, statedHolders, statedLicence } from './mame.ts';

test('the licence gate reads the licence and the copyright holders a MAME file states in its first lines, and no other', () => {
  assert.equal(statedLicence('// license:BSD-3-Clause\n// copyright-holders:A,B\n'), 'BSD-3-Clause');
  assert.equal(statedHolders('// license:BSD-3-Clause\n// copyright-holders:A,B\n'), 'A,B');
  assert.equal(statedLicence('// license:GPL-2.0+\n// copyright-holders:A\n'), 'GPL-2.0+');
  assert.equal(statedLicence('/* no licence line */\nint x;\n'), null);
  assert.equal(statedLicence('1\n2\n3\n4\n5\n// license:BSD-3-Clause\n'), null); // only the first 5 lines
  assert.equal(GATE_LICENCE, 'BSD-3-Clause');
});

test('every derivedFrom entry that names a file of MAME\'s tree names one whose first lines state its licence and the holders its notice names', async () => {
  const dir = join(root, 'machines');
  const problems: string[] = [];
  let entries = 0;
  for (const m of readdirSync(dir).filter((d) => existsSync(join(dir, d, 'about.json'))).sort()) {
    const derived = (JSON.parse(readFileSync(join(dir, m, 'about.json'), 'utf8')) as { derivedFrom?: Derived[] }).derivedFrom ?? [];
    for (const d of derived) {
      const at = /^https:\/\/github\.com\/mamedev\/mame\/blob\/([^/]+)\/(.+)$/.exec(d.url);
      if (!at) continue;
      entries++;
      if (at[1] !== d.revision) problems.push(`${m}: ${d.name}: its url's revision ${at[1]} is not its revision ${d.revision}`);
      const text = new TextDecoder('latin1').decode(await nodeEnv.fetch(`https://raw.githubusercontent.com/mamedev/mame/${at[1]}/${at[2]}`));
      const licence = statedLicence(text);
      const notice = `license:${licence}\ncopyright-holders:${statedHolders(text)}`;
      if (licence !== d.licence) problems.push(`${m}: ${d.name}: the file states the licence ${licence ?? 'none'}, the entry ${d.licence}`);
      if (notice !== d.notice) problems.push(`${m}: ${d.name}: the file's notice is ${JSON.stringify(notice)}, the entry's ${JSON.stringify(d.notice)}`);
    }
  }
  assert.deepEqual(problems, []);
  assert.ok(entries > 0);
});
