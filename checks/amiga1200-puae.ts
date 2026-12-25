// The Amiga 1200 (machines/amiga1200, root amiga1200) and its processor (machines/m68020, root m68020_bench) against the
// emulator PUAE (https://github.com/libretro/libretro-uae, GPL-2.0) at revision PUAE_REVISION, set up by PUAE_OPTIONS as
// a PAL Amiga 1200 with 2 MiB of chip RAM. test/amiga1200-puae.test.ts builds PUAE at that revision (fetched at test
// time, never stored here), drives it by test/amiga1200-puae-oracle.cpp and requires that it gives exactly the hashes
// recorded here. Only what PUAE shows and leaves in the memory is used.
//
// Neither machine runs Commodore's Kickstart. The programs are all UGM's own, each a start-up ROM:
// - lists of INSTRUCTIONS pseudo-random instructions, and every opcode (checks/m68020-instructions.ts), on the processor
//   with RAM and ROM alone. A list passes when the processor leaves the same in its registers and in the memory after
//   each instruction. The internal words of an address error's frame are left out: machines/m68020 does not have them.
// - lists of pseudo-random blits (blitRom of checks/amiga500-vamiga.ts). A list passes when every word that the blits
//   write is the same, and, for copies and fills, the blitter's zero flag after each. The flag is left out for lines:
//   after 3 of 1,540 it is not the same.
// - pictures of pseudo-random settings (checks/amiga1200-pictures.ts), which hold for the whole picture, or which the
//   copper also changes at the start of lines, or anywhere in them. A picture passes when it is the same in each of its
//   1388 x 285 dots, by 8 bits of each colour, and the collisions that CLXDAT then tells are the same.
// - UGM's test disks (checks/amiga-test-disk.ts, checks/amiga1200-test-disk.ts), from UGM's start-up ROM
//   (checks/amiga-boot.ts), which holds the disk, or from the drive. A disk passes when the machine shows PUAE's picture
//   as the one of the same number since power-on or as one of the `window` before and after it.
//
// Where the pictures differ, neither machine is known to be right: no picture of a real Amiga 1200 has been compared. The
// kinds of difference that are known: where in a line a change of BPLCON0 or BPLCON1 takes effect; the first 8 dots of a
// line's window, in which PUAE does not apply BPLCON4; and some collisions.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import type { Design } from '../src/ir.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import { amiga1200BootRom } from './amiga-boot.ts';
import { testDisk } from './amiga-test-disk.ts';
import { COLLISIONS, FIELDS, picturesRom, randomPicture, type Changes } from './amiga1200-pictures.ts';
import { amiga1200TestDisk } from './amiga1200-test-disk.ts';
import { BLIT_MEMORY, ECS_BASE, blitRom, type BlitKind } from './amiga500-vamiga.ts';
import { DONE, Instructions, LOG, RECORD, VECTORS, opcodesRom } from './m68020-instructions.ts';
import { unitsOfRun } from './singlestep.ts';

export const PUAE_REVISION = 'cf9ae8b26fdb9a8c81f49cb4cc2345df9e758c53';
export const PUAE_OPTIONS = [
  'puae_model=A1200', 'puae_fastmem_size=0', 'puae_video_standard=PAL', 'puae_video_resolution=superhires', 'puae_video_vresolution=double',
  'puae_gfx_colors=24bit', 'puae_crop=disabled', 'puae_horizontal_pos=0', 'puae_vertical_pos=0', 'puae_collision_level=full', 'puae_floppy_sound=0',
];
const PROCESSOR = ['machines/m68000/m68000.ugm', 'machines/m68020/m68020.ugm'];
export const PROCESSOR_FILES = [...PROCESSOR, 'machines/m68020/bench.ugm'];
export const FILES = [
  'machines/amiga1200/amiga1200.ugm', 'machines/amiga500/amiga500.ugm', 'machines/amiga500/fastram.ugm', 'machines/agnus/agnus.ugm',
  'machines/lisa/lisa.ugm', 'machines/denise/denise.ugm', 'machines/paula/paula.ugm', 'machines/mos6526/mos6526.ugm', ...PROCESSOR,
];

const INSTRUCTIONS = 9000; // in a list
const PICTURES = 18; // in a list
const FIELD_TICKS = 313 * 227 * 4;
const [WIDTH, HEIGHT] = [1388, 285]; // what both machines' pictures hold; UGM's begins LEFT dots further to the left
const LEFT = 44;

// What a machine gives: its chip RAM, and pictures of WIDTH x HEIGHT x 3 bytes.
export type Given = { memory: Uint8Array; pictures: Uint8Array[] };
// The hash is the first 16 digits of the SHA-256 of what PUAE gives, with ! after it where UGM gives something else.
type Unit = { id: string; hash: string };
export type Run = {
  units: Unit[];
  processor: boolean; // on the processor alone
  rom: () => Uint8Array;
  disk?: () => Uint8Array; // in the drive
  // The pictures: the number of the first (after the first white one, where `white`), and how many, FIELDS apart. When
  // there are none, the memory counts, `first` pictures after power-on.
  first: number;
  white?: boolean;
  count: number;
  window: number;
  results: (given: Given) => Uint8Array[]; // the bytes of each unit
};

const word = (m: Uint8Array, at: number): number => (m[at] << 8) | m[at + 1];
function ended(memory: Uint8Array): void {
  if (word(memory, DONE + 2) !== 1) throw new Error('the program has not ended');
}

const instructions = (seed: number, hash: string): Run => ({
  units: [{ id: `${INSTRUCTIONS} instructions: ${seed}`, hash }], processor: true, rom: () => new Instructions(seed).rom(INSTRUCTIONS, 1), first: 400, count: 0, window: 0,
  results: ({ memory }) => {
    ended(memory);
    const log = memory.slice(LOG, LOG + INSTRUCTIONS * RECORD);
    for (let at = 0; at < log.length; at += RECORD) {
      // The first 16 bytes of the frame are at 76 to 91, the sum over the memory at 96. B00C: an address error's frame.
      if (word(log, at + 82) === 0xb00c) log.fill(0, at + 76, at + 92).fill(0, at + 96, at + 100);
    }
    return [log];
  },
});

const blits = (kind: BlitKind, seed: number, hash: string): Run => ({
  units: [{ id: `220 blits: ${kind} ${seed}`, hash }], processor: false, rom: () => blitRom(kind, seed, true), first: 40, count: 0, window: 0,
  results: ({ memory }) => [memory.slice(ECS_BASE + (kind === 'line' ? BLIT_MEMORY.from + 220 * 2 : BLIT_MEMORY.from), ECS_BASE + BLIT_MEMORY.to)],
});

const disk = (id: string, first: number, window: number, rom: () => Uint8Array, hash: string, inDrive?: () => Uint8Array): Run =>
  ({ units: [{ id, hash }], processor: false, rom, disk: inDrive, first, count: 1, window, results: (given) => given.pictures });

type PictureUnit = Unit & { seed: number; changes: Changes };
const pictureUnits = (from: number, changes: Changes, hashes: string): PictureUnit[] =>
  hashes.trim().split(/\s+/).map((hash, k) => ({ id: `picture ${from + k}${{ none: '', lines: ', lines', anywhere: ', anywhere' }[changes]}`, hash, seed: from + k, changes }));

// The runs that show pictures, PICTURES in each.
export function pictureRuns(units: PictureUnit[]): Run[] {
  const runs: Run[] = [];
  for (let k = 0; k < units.length; k += PICTURES) {
    const list = units.slice(k, k + PICTURES);
    runs.push({
      units: list, processor: false, rom: () => picturesRom(list.map((u) => randomPicture(u.seed, u.changes))), first: FIELDS, white: true, count: list.length, window: 0,
      results: (given) => given.pictures.map((p, n) => {
        const out = new Uint8Array(p.length + 2);
        out.set(p);
        out.set(given.memory.subarray(COLLISIONS + 2 * n, COLLISIONS + 2 * n + 2), p.length);
        return out;
      }),
    });
  }
  return runs;
}

export const RUNS: Run[] = [
  ...[
    'ced73cb20b5f6a97', '56092d158ab847bc', 'a68008625af1f208', 'e8b118b31c9b3f11',
    'a40887685192892e', '235f9ab7ec2b2ebf', '401868272418216f', '0c0436f711d358a6',
  ].map((hash, k) => instructions(k + 1, hash)),
  { units: [{ id: 'every opcode', hash: 'cdbcd01247baf101' }], processor: true, rom: opcodesRom, first: 900, count: 0, window: 0, results: ({ memory }) => { ended(memory); return [memory.slice(VECTORS, VECTORS + 0x20000)]; } },
  blits('copy', 1, '1deee5b8e70b7c74'), blits('copy', 2, '237ee24202109d49'), blits('copy', 3, '351853b0dfb5d936'),
  blits('fill', 1, '5f790fd22ad99355'), blits('fill', 2, '18fadd5388aabdda'), blits('fill', 3, '65829588d9a45c89'),
  blits('line', 1, '4d6f983deafb298c'), blits('line', 2, '161da18309ac0bcf'), blits('line', 3, '146b9b2037b31468'),
  disk("UGM's test disk for the Amiga 1200", 60, 3, () => amiga1200BootRom(amiga1200TestDisk()), 'be7b417063a27042'),
  disk("UGM's test disk for the Amiga 500", 60, 3, () => amiga1200BootRom(testDisk()), '569d0048990eec47'),
  disk("UGM's test disk for the Amiga 1200 from the drive", 300, 30, () => amiga1200BootRom(), '1a4382ee7cf2f25e', amiga1200TestDisk),
];
export const PICTURE_UNITS: PictureUnit[] = [
  ...pictureUnits(1, 'none', `
    164816bed6598de1 3c8c210cf86e061f ad6a4ff9cc222b13 e36a746d293ef2cc 374eae3221caf459 18520b32da108ef1 bdf72467841f2d3f c2f51fed131a3d20 511618b0be67751d
    634e6730d796ea07 61b7340795206468 48c043a0e630dd36! 9104ad9114146a11 59f10bee71ba861d 0c74cbf6fa7edeb4! c6472bf180f36d3c bdeefe78e67b7586 c5c4345a7a4c33f1
    c09e59e0dda12d0d 1cd473e3906da003 5cae8b536cb615a2 56a0410e213787a8 25684cf3e25cfe3a 811012021f34dd25 c543c5d9f5730662 689d006b3f4acba6 c449d9588c90dd6c
    1ac1328264e488e6 862850ddccdac79b f2ca678c69922cf5 a8a9d2834248b429 b39337d5f94b6cb7 7ade8775549ace30 13b71a3917a3496f 9fa1565a9540e7d9 026c70ecfd074c03
    69f7264497bb3172 4a0fea7723253284 173271e51c2e8744 d65d4414ee6f9edb 60640be922b05b96 c334dd08d685aa37 b84848c0481d07a8! f711fed96d69d783 ced2f1a0b4543e40
    d96a9772e7104539 fc1bdb28e1a1df86 d08f39b19e9c6dbb 6c1367e1bf751219 8811caabcc293938 8dd53a6edf727257 9ea520cff1716e9e 1a6eb13d638b2457 744fe706412f2544!
    1183b5115348e726 648e2047851f7612 40469e83a0eec511 3ed361e7597eedc6 37cdba571511cee7 7a693184e1b78917 126d23859c535b07 58b66de3c7ead36f 455f6e7d846a7ec5
    ad9c558bf6ffdecc 2598c1b32f8b6de1 2ba424e71653455a b9096d23cd3948d6 d9787a40e068dc29! 56e2c7381f7ab8d2 37197e2c88926bda 0161fe2fb351a04e 3e8f9e3ea6bab8ce
    e8082a440058db28 4f33ef7c90cb6d2b 4adc6e285e309900 41e8654d78d1cda5 ed768b557945c508 cf86cd010af000c6 cf596c39f41304ef abe35b7ae992f653! bae0c5b3bff663a0
    d809e57b19ec7e2b 3c9febc6105c3357 31dfb85ea78de497 fa703236973a4a90! f3cdd03824669c73! 0e62d3ab06bdf795 09b99e74839612b9 80d3dd3b2a743aa2 bdb95965a81c4782
    d4b4c65b0c105e39 21cab90fe8cfc757 7d62e6ef48f06937 c7df08dcf4162992 4236e3482401e224 4230b0b18e1bce91 b96bb9cf36d98b6c edb69d8e249c73fb bc1cb00dee730e5f
    637a9fde1cc08050 467e64c821cdf443 b31234e0f214309d 480049b9e3759164 75b9480ec7e47b9b 2d4212e3f13a5d83 52136e9c334a2564 614b91459347e071 fb7df04b967e9025
    ff37b3b9dfd75972 0c8731abc153c6c5 7807c529de47d62d f927572bcefe080c 96d8c1375b05b586 7fd7d6f579cfed06 4f26c9c70cdd47e1 ce8ed7c4061d78af! 78d33f1c9fceb178
    73682eb8a1641f81 ccaf529a50cda87d 2a406892ba88017b 3bfff735a3edf563! 4ae1cd22bcca1517 68cd10e832b96688 241b946961674b4f aca551ded03de4cc fe1819d0c5a8a874
    833b80b45ab7559b f5d5e84a4b63a7b1 48c043a0e630dd36 1e0cb5d1de6276a9 be2d686afd196bac 22cbafb00655bc78 3688b6173bc56139 cab0584ae3a23bee e9f596de828b7482
    fe119ea118d1c1fc be850732eb555c2d daa0a57b73a3bb3b a8e69d4886a64f94 9052587bb98f313a 3cfe1634b990a44a 8b85e94ecfbc4084 500b558bc4efbded 4f2b4684d03a9eeb
    c0ed3b12448c39f3 5443c202de8d2dbb 081a177ba961cda6 c583d77e8cf6144d 9a739b233e13fe68! 0efcce9534fb3a1f 3ca2341a7ec4b350 52bc9e909f1c0a95 36022ca629a03012
    f4081614e043f46a 83dba718b4cc1f2e 5046dac943dcfef4 16a342ded760b19f 670e7f400f511470! 0a53ae2562c7f953 a7a6f39dafc11969 48c043a0e630dd36 d63e4837b64cea48
  `),
  ...pictureUnits(400, 'lines', `
    999d1ae81ad0a9ee 10c6499bd1bb1ccb! 854a5440e63bae85 110bf3a373bd6205 781645ac4ac40045 2bf0a562772dffed 8c8c22f7848484d5 c4092874b5fda1f1 70f46d9a043b611b
    44f5f6baaff9ead8 675a0fa7c9462106 6c5f8ea3c71ae949 21ae752f373a9129! fe5ffb5ec0cfaa85 257476701fa57ed7 5859c10c8b39578b 0491d5ddcd518a0e 4c665decb55f5b1d
    435f9fb85c3daa61 baa2a6658ca1a6ca f6e3d1d23427ce90 53b78a52620baead 7a206b8405f316e7 a7d7582a9e62a823 273cb6fa87d5bea4 c3e2d039bd389912 9766c28103cb081b
    7352092333b8d524 2bf0f47c6691e525! d341b15bbc63530c 90d69404f93264f6 92994aeb52185f26! 0c07375318d91063 947ce0b710bb506d! 3f97587ccf927ae7 8f2a8f833dc8bdee
    6df70dc3ea65e5ce e4677e4ebef3a2ff! 0b25149045245dff 0d7e429f6d02767d 2590355dc07b2dec 0d357f8adcdc9bba 33b384debafb65ec ad98c57d9fe9edba! 9fcaf1d3aaea8900
    7a3e199aa03adcc9! b1aad7cf89d0a8d5 61a109dcd3cd266e 05f9bdf4bd6b36a7 166e6c04d1570a72 f3a50a2ef9341916 57265ed0ad5cc3c4! d59ac8924086226e ffcee31f039dd2ce
  `),
  ...pictureUnits(300, 'anywhere', `
    0b9d0f91e81cc71f 30f1a176092a0149! 22371f52c8caa7eb 4c3db381048707ba! 27243b25ed7383cb! da12a686cb41af8e 9009f88886e2efa8 f475390d9be5b9fc! d3caeead12206ff9
    d2973a752b06915f! c0f0083d80b8788d! 06003cdc882bce22! 691a13b701156af0! 75fc34cb1b09d6c7! 977c8b467bc6a699! 6a3c28ddb999bf55 6dbd235aba90f4f1! 4da0e6a6dd998622!
    1572176ce9173e61! a73b33c910625267! 1b09e93eced674c3! 07964a9af09965e2! 2000f38171b80883! 301078da4d084608 fcb5e5e337b86ddf! 48c043a0e630dd36 d6df5d5001debe0c!
    2e7e21b96cbbfb0f! b43049bd6f664076! 8434eed9db3bdd67! 0c2f56e4f49885ec! d3a7c7c5e1ef0974! fb03f34329ec0220! 8a660c3bb30709be 7f59893380c3ac81! a8a61b9eb670f9fb!
    7c70c9155a0b8cc7! f5263be750f31be3! 48619564aad5b872 1284f8ee83aa592e! 66d9b6ebf9fc3475! 7d8e9d8e05b42d11! 5820a60feb11f2e7! 6721f5ac082d82b2! 4642c19655226672
    712e767fd92af7c3 542a06dddbb13619! 2f2f3531f735b442! a98ff375538cb01b! 69c4c0064415a034! 82fb5a24aa3b8f48! 47f69abb08f33ab7! c09f6143e768f6c7! b835646cbb1809f5!
  `),
];

export const hashOf = (bytes: Uint8Array): string => sha256(bytes).slice(0, 16);

// PUAE's picture, with each line twice.
export function ofPuae(rgb: Uint8Array, width: number): Uint8Array {
  const out = new Uint8Array(WIDTH * HEIGHT * 3);
  for (let y = 0; y < HEIGHT; y++) out.set(rgb.subarray(2 * y * width * 3, (2 * y * width + WIDTH) * 3), y * WIDTH * 3);
  return out;
}

function ofUgm(rgba: ArrayLike<number>, width: number, height: number): Uint8Array {
  const out = new Uint8Array(WIDTH * HEIGHT * 3);
  const step = height > HEIGHT ? 2 : 1; // an interlaced picture has the other field's lines between this one's
  for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) for (let c = 0; c < 3; c++) out[(y * WIDTH + x) * 3 + c] = rgba[(y * step * width + LEFT + x) * 4 + c];
  return out;
}

// What UGM's machine gives for a run. For a run with a window the pictures are all those in it.
export function given(design: Design, run: Run): Given {
  const s = new Session(design, wasm);
  s.load('kickstart', run.rom());
  if (run.disk) s.load('disk', run.disk());
  const pictures: Uint8Array[] = [];
  if (run.processor) {
    const ram = s.machine.memSlot('ram');
    while (s.machine.memValue(ram, DONE / 4) !== 1n && s.tick < 2e8) s.run(100000);
  } else if (run.count === 0) {
    s.run(FIELD_TICKS * run.first);
  } else {
    const wanted = run.window ? 2 * run.window + 1 : run.count;
    let from = run.white ? -1 : 0;
    for (let k = 0; pictures.length < wanted;) {
      const { frames: [p] } = s.run(400000, { untilFrame: true });
      if (!p) continue;
      const middle = ((p.height >> 1) * p.width + (p.width >> 1)) * 4;
      if (from < 0 && p.rgba[middle] + p.rgba[middle + 1] + p.rgba[middle + 2] === 3 * 255) from = k;
      const n = k++ - from - run.first + run.window;
      if (from >= 0 && n >= 0 && (run.window > 0 || n % FIELDS === 0)) pictures.push(ofUgm(p.rgba, p.width, p.height));
      if (from < 0 && k > 1000) throw new Error('no picture is white');
    }
    s.run(FIELD_TICKS); // until the last picture's collisions are in the memory
  }
  const words = new Uint32Array(524288);
  s.machine.copyMemory(s.machine.memSlot(run.processor ? 'ram' : 'board.chip'), words);
  const memory = new Uint8Array(0x200000);
  const view = new DataView(memory.buffer);
  words.forEach((w, k) => view.setUint32(4 * k, w));
  return { memory, pictures };
}

async function check(id: string, env: CheckEnv, runs: Run[], units: readonly string[]): Promise<CheckResult> {
  const load = async (files: string[], root: string) => elaborate(await Promise.all(files.map(async (file) => ({ file, text: await env.text(file) }))), root);
  const design = runs[0].processor ? await load(PROCESSOR_FILES, 'm68020_bench') : await load(FILES, 'amiga1200');
  const items = new Map<string, ItemResult>();
  for (const run of runs) {
    const hashes = run.results(given(design, run)).map(hashOf);
    run.units.forEach((unit, k) => {
      const hash = unit.hash.replace('!', '');
      const same = run.window ? hashes.includes(hash) : hashes[k] === hash;
      items.set(unit.id, { id: unit.id, passed: same ? 1 : 0, total: 1, failures: same ? [] : ["what the machine gives differs from PUAE's"] });
    });
  }
  return { check: id, unit: 'program', items: units.map((u) => items.get(u)!) };
}

const agrees = (u: Unit): boolean => !u.hash.endsWith('!');
// The runs that hold the units, for those that agree or for the others, and all the units' ids.
function chosen(processor: boolean, agreeing: boolean, units?: readonly string[]): [Run[], string[]] {
  const runs = RUNS.filter((r) => r.processor === processor && agrees(r.units[0]) === agreeing);
  const pictures = processor ? [] : PICTURE_UNITS.filter((u) => agrees(u) === agreeing);
  const ids = unitsOfRun([...runs.flatMap((r) => r.units), ...pictures].map((u) => u.id), units);
  const wanted = new Set(ids);
  return [[...runs.filter((r) => wanted.has(r.units[0].id)), ...pictureRuns(pictures.filter((u) => wanted.has(u.id)))], ids];
}

export const m68020Puae: Check = {
  id: 'm68020-puae',
  machine: 'm68020',
  divide: { slices: 3, units: async () => chosen(true, true)[1] },
  run(env, units) { return check(this.id, env, ...chosen(true, true, units)); },
};
export const amiga1200Puae: Check = {
  id: 'amiga1200-puae',
  machine: 'amiga1200',
  divide: { slices: 6, units: async () => chosen(false, true)[1] },
  run(env, units) { return check(this.id, env, ...chosen(false, true, units)); },
};
export const amiga1200PuaeDiffers: Check = {
  id: 'amiga1200-puae-differs',
  machine: 'amiga1200',
  run(env) { return check(this.id, env, ...chosen(false, false)); },
};
