// Checks of the V.Smile (machines/vsmile), its chip (machines/spg200) and its processor (machines/unsp) that the evidence checks
// checks/vsmile-test-card.ts, checks/spg200-veesem.ts and checks/unsp-veesem.ts rest on and do not themselves make: veesem's, compiled at test time from its
// own sources at VEESEM_REVISION, each fetched then, held to its SHA-256 and never stored in this repository, give for the
// checks' programs exactly the sums that the checks record.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { sha256 } from '../src/index.ts';
import * as chip from '../checks/spg200-veesem.ts';
import * as processor from '../checks/unsp-veesem.ts';
import * as whole from '../checks/vsmile-test-card.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';

const LICENCE = '15ddf01f4d852ca0f4f336955a105d5d742d5d1b6aa5851b852fc11b68845692';
const SOURCES: [path: string, sha256: string][] = [
  ['core/common.h', 'bce87e09dab81799c0df4df6592890498cc49bb097bbda32e3f5f86dfdda8cab'],
  ['core/spg200/adc.cc', '0bbb9dcfcfce564d43b3dd34aaa3e54bba70a48352d1cdb563dbe5a4389e4de4'],
  ['core/spg200/adc.h', '16feb97bdb164f2f2bfad2f799b7e97a5f665c845c211e2b4c40e77543609432'],
  ['core/spg200/adpcm.cc', 'e7be9a5c92a46c372f555a058b61f51187a082987e61769bd0aeb064c99e0c8f'],
  ['core/spg200/adpcm.h', '2055522d60522e7ff7d8c77cf16efea8b36ec051af5c1614b7b16a419f22253b'],
  ['core/spg200/bus_interface.h', 'edf7fc888aa4687f3ea524649bf6a29a1e8869792d2b51ea0cd5639ad086361d'],
  ['core/spg200/cpu.cc', 'fd9c547873d94225e4499787d4eb65e22e34a01db54564753f5f00886ccbb96f'],
  ['core/spg200/cpu.h', '22ac334bbffd5c18f4877369af17621e7e7a25e2ba368619f84af0ed975a6e6b'],
  ['core/spg200/dma.cc', '953d5fc91a84172263ef2a065098bcff70d3778e8a20760d1b211d124c6c0651'],
  ['core/spg200/dma.h', 'a5154fb91a5c0628f980741342d2f5a5ffb9f6e4a33132950774ce2aacc06210'],
  ['core/spg200/extmem.cc', '3cf7cf696dad00f8e5f345afd2326ed5fd1fdba2360fa2adead0ce1f6037e33e'],
  ['core/spg200/extmem.h', 'bf687f0aeb2cd039a9c1cbf91915a8e0d35e8990dd96b871d0cb840cf61345b0'],
  ['core/spg200/gpio.cc', '5a75db75f6bfa41b785ca0a63cb5a2a6a524c6b528d18dc36e047a4b24044903'],
  ['core/spg200/gpio.h', '124e57ac8ccb85930dba7ed01ddabe6dcdea2b81a843ce46a3b9c66677b31a7b'],
  ['core/spg200/irq.cc', '66bdb1815e80bca6060e89930eb562c50d0b854794fb22fa3cac20f564416004'],
  ['core/spg200/irq.h', '1ac6f0483f533db095a8278e76409654833a619f9b1ea7a8a342b356238104e7'],
  ['core/spg200/ppu.cc', 'c3b1439380af711e8cb3eac08f910d1bf93ce809cbf65541ef438a81fa87ef4c'],
  ['core/spg200/ppu.h', '8f0e812d7fad643c91c13bb60bf34b70cc615e7ec79923de1ab3d9c034c86212'],
  ['core/spg200/random.cc', '2d6122b6baafb0964eb8b545210c2be7757b52da7a7252ddb28a969acadf0e56'],
  ['core/spg200/random.h', '62e7cf929a0fa6c30c7adb14c1261b593bfcc81922af4b87f70c537834cd7a08'],
  ['core/spg200/settings.h', '71a62281f72f11b78e3fbecc5e11f9da6c333f7e64d174809c943934a383a1b1'],
  ['core/spg200/spg200.cc', 'f7103d395921631f4eae8449bce02537cc8d7cdf619667ac891280f138acfb3b'],
  ['core/spg200/spg200.h', '72f8dc7e141aac15071a782e3ae4c63b7d492628cdad93e3761aec74b26acbf1'],
  ['core/spg200/spg200_io.h', '807ff533e4da11f60ba36483c007235676fdeb6c6227ee5280bc6d444ad72f53'],
  ['core/spg200/spu.cc', '87a12ae9c312178c8bf5b671f7b7a03d418391e151b20674d9245a8a547e3437'],
  ['core/spg200/spu.h', 'fd9e554358dc265b919aed1f922a641295818c6af6255d2a16b7c69c4c528e72'],
  ['core/spg200/timer.cc', 'a0b8a1d0be60fe74cda2500856144c1abec456e01bd57432385556cab74211e8'],
  ['core/spg200/timer.h', '0906557c90a577eb4170cf019275ace6b12fb37c82295807f9f339ddf146f170'],
  ['core/spg200/types.h', '9a6585a10bb7d8620888c4e9025b076da41d760f427344caf9da0a25a168252c'],
  ['core/spg200/uart.cc', '9ddd86337e12f1a0b61153cb3200d6c07d0e9e049fbcc3e75ccc70a18ecc4c8f'],
  ['core/spg200/uart.h', 'c88547d3e06aa1f57136f34eb8330e147f133be54ad6c7b57e5f91edebe4ff27'],
  ['core/spg200/watchdog.cc', '657848f4b527a62cfebeaaefd91dfea4bd09dbc895f7fb81ad28d353433f8c89'],
  ['core/spg200/watchdog.h', 'b4178a422d8259ac89253d574a1cf7b3e1ee0802329c8b1993d184650ee3acf9'],
  ['core/vsmile/vsmile.cc', 'eb87153bde92588ccb8a03642e3da51331d15de6399960766a8795945e2396bf'],
  ['core/vsmile/vsmile.h', '116f659d179070eb80378dd4902f69ad9e23f2c89ac89394c7b25e92deaff169'],
  ['core/vsmile/vsmile_common.h', 'c03f978c2e43d5ba745bea0cf2292475556d34fd44e741aab7d3a25d14689139'],
  ['core/vsmile/vsmile_joy.cc', 'aa44d1d25c151d9c10e380ec73c97c871c638a24a4c3f472b01feabe2a6f4050'],
  ['core/vsmile/vsmile_joy.h', 'c1731dafe771cead4bc3895ce008d94357b336c25c78a3f731a58ea05b0d7bd8'],
];

const dir = join(root, '.cache', 'veesem', processor.VEESEM_REVISION);
const fetched = async (path: string, hash: string): Promise<Uint8Array> => {
  const bytes = await nodeEnv.fetch(`https://raw.githubusercontent.com/sp1187/veesem/${processor.VEESEM_REVISION}/${path}`);
  assert.equal(sha256(bytes), hash, `veesem's ${path} at the revision this test was written for`);
  return bytes;
};

// A driver of test/, compiled with those of veesem's sources that `needs` takes; null when the host has no C++ compiler.
async function oracle(name: string, needs: (path: string) => boolean): Promise<string | null> {
  if (spawnSync('c++', ['--version']).status !== 0) return null;
  const exe = join(dir, name);
  if (existsSync(exe)) return exe;
  assert.match(new TextDecoder().decode(await fetched('LICENSE', LICENCE)), /Permission to use, copy, modify, and\/or distribute this software for any\s+purpose with or without fee/);
  const under = join(dir, `${name}-sources`);
  for (const [path, hash] of SOURCES) {
    mkdirSync(dirname(join(under, path)), { recursive: true });
    writeFileSync(join(under, path), await fetched(`src/${path}`, hash));
  }
  const units = SOURCES.map(([path]) => path).filter((path) => path.endsWith('.cc') && needs(path)).map((path) => join(under, path));
  execFileSync('c++', ['-O2', '-std=c++20', '-w', `-I${under}`, '-o', `${exe}.new`, join(root, 'test', `${name}-oracle.cpp`), ...units]);
  renameSync(`${exe}.new`, exe);
  return exe;
}
const given = (name: string, ...parts: Uint8Array[]): string => {
  const file = join(dir, 'runs', name);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, Buffer.concat(parts));
  return file;
};
const NONE = 'this host has no C++ compiler';

partsOnlyTest('veesem\'s processor gives, for each run of checks/unsp-veesem.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await oracle('unsp', (path) => path === 'core/spg200/cpu.cc');
  if (!exe) return t.skip(NONE);
  const file = given('unsp', Uint8Array.from(processor.runs.flatMap((run) => run.flatMap(([op, irq, fiq]) => [op & 255, op >> 8, irq, fiq]))));
  assert.deepEqual(processor.digests(new Uint8Array(execFileSync(exe, [file], { maxBuffer: 1 << 28 }))), processor.VEESEM_SAW);
});

partsOnlyTest('veesem\'s SPG200 gives, for each program of checks/spg200-veesem.ts, the pictures, the sounds and the memory whose sums the check records', async (t) => {
  const exe = await oracle('spg200', (path) => path.startsWith('core/spg200/') && !path.endsWith('timer.cc'));
  if (!exe) return t.skip(NONE);
  const words = (list: Uint32Array): Uint8Array => new Uint8Array(Uint16Array.from(list).buffer);
  const saw = chip.units.map((name, k) => {
    const rom = chip.program(name);
    const file = given('spg200', words(chip.image(rom, 0x400000, 0)), words(chip.image(rom, 0x100000, chip.SYSTEM)));
    return execFileSync(exe, [file, String(Number(chip.pal(k))), String(chip.FRAMES), ...[...chip.PINS, ...chip.VOLTS].map(String)]).toString().trim();
  });
  assert.deepEqual(saw, chip.VEESEM_SAW);
});

partsOnlyTest('veesem\'s V.Smile gives, for each console of checks/vsmile-test-card.ts, the pictures and the memory whose sums the check records', async (t) => {
  const exe = await oracle('vsmile', (path) => !path.endsWith('timer.cc'));
  if (!exe) return t.skip(NONE);
  const files = [given('cartridge', whole.vsmileCartridge()), given('system', whole.vsmileSystemRom())];
  const saw = whole.CONSOLES.map((_, k) => execFileSync(exe, [...files, String(k), ...whole.RUN.flat().map(String)]).toString().trim().split('\n'));
  assert.deepEqual(saw, whole.VEESEM_SAW);
});
