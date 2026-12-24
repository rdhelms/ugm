// Runs programs for the Neo Geo by Peter Lemon (https://github.com/PeterLemon/NEO-GEO, no licence stated; fetched at test
// time, never stored) on machines/neo-geo with UGM's own start-up ROM (checks/neo-geo-start-rom.ts), on the WebAssembly
// tier. A program passes when its picture (320 x 224 pixels of 24 bits) after FRAMES frames is the one that ares's Neo Geo gives
// at revision ARES_REVISION with the same start-up ROM, by the SHA-256 that ARES_SAW records; test/neo-geo-ares.test.ts builds
// ares's and requires that it gives those. Left out are the repository's two other kinds of program: Demo/Chaos,
// whose moving picture depends on how many frames the start-up ROM takes, which here differs from ares by a
// part of a frame, and Interrupt/Timer/RedSpace, whose picture depends on the line at which the video chip's
// timer starts anew, which machines/lspc2 has from MAME and which ares places 16 lines later.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import { neoFile, swapped } from './neo-geo-cartridge.ts';
import { FILES } from './neo-geo-files.ts';
import { neoGeoStartRom } from './neo-geo-start-rom.ts';

const REVISION = 'fb8e4c6c7593db7645c09a78c74e9bf788ba95fe';
const SOURCE = `https://raw.githubusercontent.com/PeterLemon/NEO-GEO/${REVISION}`;
export const FRAMES = 90;

// Each program's folder, and the SHA-256 of ares's picture.
export const ARES_SAW: Record<string, string> = {
  GreenSpace: 'd41ce6aad5dedafaca6fdc8f7e4ec247711a36959154af9b10345962ae39947f',
  HelloWorld: 'd6dec3077e2fe4210201ad9839c85d6cb2c8f4b23f8c22eab01553966b39ef2c',
  'LSPC/3D-LineSprite': 'e42c2cf4c20e7332242b8e4760605a238d67a617050713fd9bf93dcf8dd8f47c',
  'LSPC/3D-LineSpriteChain': '827034f3ffe9d647d1cc03cb14284bdee6b9cde0b7db81f268254a136dd43252',
  'LSPC/3D-LineSpriteChainScrollingDisplay': '971a9df0239ba092170ac9c7da2031dc088b71f8bd6b04c206a1c4cad2cd3c48',
};

// A program's folder as a .neo file: its ROMs, each of them as the chip of the board that it is for holds it. HelloWorld has only the
// program's and the fixed tiles'.
export async function kromCartridge(folder: string, fetch: CheckEnv['fetch']): Promise<Uint8Array> {
  const rom = (name: string): Promise<Uint8Array> => fetch(`${SOURCE}/${folder}/202-${name}`);
  const [program, fixed] = await Promise.all(['p1.p1', 's1.s1'].map(rom));
  if (folder === 'HelloWorld') return neoFile({ program: swapped(program), fixed, sound: new Uint8Array(0), sampleA: new Uint8Array(0), sprites: new Uint8Array(0) });
  const [sound, c1, c2] = await Promise.all(['m1.m1', 'c1.c1', 'c2.c2'].map(rom));
  const sprites = new Uint8Array(2 * c1.length);
  c1.forEach((b, k) => { sprites[2 * k] = b; sprites[2 * k + 1] = c2[k]; });
  return neoFile({ program: swapped(program), fixed, sound, sampleA: new Uint8Array(0), sprites });
}

export const neoGeoKrom: Check = {
  id: 'neo-geo-krom',
  machine: 'neo-geo',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const design = elaborate(sources, 'neogeo_aes(MIB = 16)');
    const bios = swapped(neoGeoStartRom());
    const items: ItemResult[] = [];
    for (const [id, hash] of Object.entries(ARES_SAW)) {
      const s = new Session(design, wasm);
      s.load('bios', bios);
      s.load('cartridge', await kromCartridge(id, env.fetch));
      s.run((FRAMES + 1) * 264 * 768);
      const slot = s.machine.memSlot('board.video.picture');
      const picture = new Uint32Array(design.mems[slot].size);
      s.machine.copyMemory(slot, picture);
      const ok = sha256(Uint8Array.from([...picture].flatMap((c) => [c >> 16, (c >> 8) & 0xff, c & 0xff]))) === hash;
      items.push({ id, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['the picture differs from ares\'s'] });
    }
    return { check: 'neo-geo-krom', unit: 'program', items };
  },
};
