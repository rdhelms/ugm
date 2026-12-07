// Checks of the VGA (machines/vga) that the evidence check checks/vga-86box.ts rests on and does not itself make:
// 86Box's VGA (src/video/vid_vga.c, with its SVGA core src/video/vid_svga.c and src/video/vid_svga_render.c,
// GPL-2.0-or-later), whose sources and the headers they include at the check's revision are fetched at test time,
// pinned by SHA-256 and never stored in this repository, and compiled with test/vga-86box-oracle.c by the host's C
// compiler (test/box86.ts), gives for each of the check's runs exactly the frame whose SHA-256 the check records.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { BOX86_REVISION, BOX86_SAW, runs } from '../checks/vga-86box.ts';
import type { Command } from '../checks/ega-86box.ts';
import { glyphs } from '../checks/cga-86box.ts';
import { box86Oracle, slotText } from './box86.ts';
import { root } from './load.ts';

const BOX86_FILES: [string, string][] = [
  ['COPYING', '91df39d1816bfb17a4dda2d3d2c83b1f6f2d38d53e53e41e8f97ad5ac46a0cad'],
  ['src/video/vid_vga.c', 'a0b93ace6f1b3d17a94bdc8b9bd862235ecbad794d5ee4a94976551ceee61164'],
  ['src/video/vid_svga.c', '208f95800c7c89df09d1e66f7927b3c67d22be26ba1ab8e4092cc9810efe1114'],
  ['src/video/vid_svga_render.c', '6d0e5cd1669c2d26e17913979d7a4eb25860f17d94304d348aeb9dc3b856a871'],
  ['src/cpu/cpu.h', '9bde10bb36e7481484fcb22407a8b9bceb4de7a83a829da91e4515e239161fe1'],
  ['src/include/86box/86box.h', 'fffcc646df84cf0b7ae948d140a8191d9f3d5f93f7975c2e337c8a82743610a1'],
  ['src/include/86box/device.h', '52057b63c3939a034ecee512ae8700668a3e69daa3516d066185506bd123a1d0'],
  ['src/include/86box/io.h', '090d464dff110b83ba7e710148f2b55ad0f4318d67d0fbab179c13949a5058ec'],
  ['src/include/86box/machine.h', '96a37b99468f2c007ac8d6753fa7e57e7a51a60755e4aac8ae1b788eda15970a'],
  ['src/include/86box/mem.h', 'fd0e946e02d2429af257c047e3aa0efda07ed73527ef894a1f2cbd9c2342ab9c'],
  ['src/include/86box/pit.h', '5b9015223330d8c6419635d9cf305388104aec42d81cca2f420bf1f10f14daeb'],
  ['src/include/86box/plat.h', '1e8943f2eccc91cb832d145de6fad10fd5d1a2d64edf1145d26155694a5195b3'],
  ['src/include/86box/rom.h', '79f7fabb7840e8c8233e15456be34540ff2636d16bbfcf06f63f1a5ab07ceb6b'],
  ['src/include/86box/timer.h', '68cb966361fd1ff49b9251fd335b1bcc0cf394bddc0564978a61374420b9a224'],
  ['src/include/86box/ui.h', 'ab566276cb37af2bba464d91998b94dae082b6244efc59c14c500a60431cbfc5'],
  ['src/include/86box/vid_8514a.h', 'd208b44a4dbb0acf2b2645f982d3b4d4ff0c2899308aa7da4dceeb3757d6dd33'],
  ['src/include/86box/vid_svga.h', '8d3366350c4ea035216719a79bb54b31c2ef1b003cadafc8cf08d4949e58055a'],
  ['src/include/86box/vid_svga_render.h', '31540925cd767978b106fecac614e991254be18ba0dd7f25bb24846205184d6d'],
  ['src/include/86box/vid_svga_render_remap.h', 'c53d643884301e18e48284c0ff636516611e376bdcbe80e24ecf4489f81fe531'],
  ['src/include/86box/vid_vga.h', '37772326ecc59139bc1ebd1ae95549de321d83d3fee4b520cd1a517c72b4edfa'],
  ['src/include/86box/vid_xga.h', '6ac42bb68a34f79778d1a68808595010651aacad74391b0ea530eb17fb51c61a'],
  ['src/include/86box/vid_xga_device.h', 'eef51a09c0d2abf00c9da260cba4410c16c0b9ed604966dbd98f2a3b1020b382'],
  ['src/include/86box/video.h', '1e7b15683f2dc9d5c262498fbdb80746d9ef3cafd6b1bcb204dab975321d47c0'],
];

// The frame 86Box's VGA draws for a run, in the text that test/vga-86box-oracle.c writes.
const box86 = (exe: string, commands: Command[]): Uint8Array => new Uint8Array(execFileSync(exe, [], { input: `${slotText(commands)}\nf\n`, maxBuffer: 1 << 28 }));

test('86Box\'s VGA gives, for each run of checks/vga-86box.ts, the frame whose SHA-256 the check records', async (t) => {
  const exe = await box86Oracle('vga', BOX86_REVISION, BOX86_FILES);
  if (!exe) return t.skip('this host has no C compiler');
  const all = runs(glyphs(readFileSync(join(root, 'machines/kit/font.ugm'), 'utf8')));
  assert.equal(all.length, BOX86_SAW.length);
  all.forEach(([name, commands], k) => assert.equal(sha256(box86(exe, commands)), BOX86_SAW[k], name));
});
