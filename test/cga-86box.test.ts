// Checks of the CGA (machines/cga) that the evidence check checks/cga-86box.ts rests on and does not itself make:
// 86Box's CGA (src/video/vid_cga.c, GPL-2.0-or-later), whose source and the headers it includes at the check's revision
// are fetched at test time, pinned by SHA-256 and never stored in this repository, and compiled with
// test/cga-86box-oracle.c by the host's C compiler, gives for each of the check's runs exactly the frame whose SHA-256
// the check records.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { BOX86_REVISION, BOX86_SAW, RUNS, glyphs, type Command } from '../checks/cga-86box.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';

const BOX86_FILES: [string, string][] = [
  ['COPYING', '91df39d1816bfb17a4dda2d3d2c83b1f6f2d38d53e53e41e8f97ad5ac46a0cad'],
  ['src/video/vid_cga.c', '62c18aabf0f4ee1ae4a36520fcefe2f3cfab741770fb780393910c4deb6b0137'],
  ['src/cpu/cpu.h', '9bde10bb36e7481484fcb22407a8b9bceb4de7a83a829da91e4515e239161fe1'],
  ['src/include/86box/86box.h', 'fffcc646df84cf0b7ae948d140a8191d9f3d5f93f7975c2e337c8a82743610a1'],
  ['src/include/86box/device.h', '52057b63c3939a034ecee512ae8700668a3e69daa3516d066185506bd123a1d0'],
  ['src/include/86box/io.h', '090d464dff110b83ba7e710148f2b55ad0f4318d67d0fbab179c13949a5058ec'],
  ['src/include/86box/mem.h', 'fd0e946e02d2429af257c047e3aa0efda07ed73527ef894a1f2cbd9c2342ab9c'],
  ['src/include/86box/pit.h', '5b9015223330d8c6419635d9cf305388104aec42d81cca2f420bf1f10f14daeb'],
  ['src/include/86box/plat_unused.h', 'c6af0f3a2bcd99d415c5c7b20768994ba70fc21b640e56c9a806f1ca1ff71cd2'],
  ['src/include/86box/rom.h', '79f7fabb7840e8c8233e15456be34540ff2636d16bbfcf06f63f1a5ab07ceb6b'],
  ['src/include/86box/timer.h', '68cb966361fd1ff49b9251fd335b1bcc0cf394bddc0564978a61374420b9a224'],
  ['src/include/86box/vid_cga.h', '953bb1914bf84977e78eee80cead03c88af733c062a8e7528e03510a7b6f7005'],
  ['src/include/86box/vid_cga_comp.h', 'fa9585ae1dbd2edde161b651201af6b0814c99901fbb5a41943a1668a0e84831'],
  ['src/include/86box/video.h', '1e7b15683f2dc9d5c262498fbdb80746d9ef3cafd6b1bcb204dab975321d47c0'],
];

// 86Box's CGA, built into .cache once per revision; null when the host has no C compiler.
async function oracle(): Promise<string | null> {
  if (spawnSync('cc', ['--version']).status !== 0) return null;
  const dir = join(root, '.cache', '86box-cga', BOX86_REVISION);
  const exe = join(dir, 'cga-oracle');
  if (existsSync(exe)) return exe;
  for (const [path, hash] of BOX86_FILES) {
    const bytes = await nodeEnv.fetch(`https://raw.githubusercontent.com/86Box/86Box/${BOX86_REVISION}/${path}`);
    assert.equal(sha256(bytes), hash, `86Box's ${path} at the revision this check was written for`);
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), bytes);
  }
  execFileSync('cc', ['-O2', `-I${join(dir, 'src', 'include')}`, `-I${join(dir, 'src', 'cpu')}`, '-o', exe,
    join(root, 'test', 'cga-86box-oracle.c'), join(dir, 'src', 'video', 'vid_cga.c'), '-lm']);
  return exe;
}

// The frame 86Box's CGA draws for a run, in the text that test/cga-86box-oracle.c writes.
function box86(exe: string, font: string, commands: Command[]): Uint8Array {
  const hex = (n: number) => n.toString(16);
  const text = commands.map((c) => ('port' in c ? `o ${hex(c.port)} ${hex(c.value)}` : `m ${hex(c.at)} ${c.bytes.map((b) => hex(b).padStart(2, '0')).join('')}`)).join('\n');
  return new Uint8Array(execFileSync(exe, [font], { input: `${text}\nf\n`, maxBuffer: 1 << 28 }));
}

test('86Box\'s CGA gives, for each run of checks/cga-86box.ts, the frame whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C compiler');
  const font = join(dirname(exe), 'font.bin');
  writeFileSync(font, glyphs(readFileSync(join(root, 'machines/kit/font.ugm'), 'utf8')));
  assert.equal(RUNS.length, BOX86_SAW.length);
  RUNS.forEach(([name, commands], k) => assert.equal(sha256(box86(exe, font, commands)), BOX86_SAW[k], name));
});
