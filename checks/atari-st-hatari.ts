// The Atari ST and the Atari STE (machines/atari-st) against the test programs of the emulator Hatari
// (https://www.hatari-emu.org, GPL-2.0-or-later) at revision HATARI_REVISION, and against Hatari itself, which
// test/atari-st-hatari.test.ts builds at that revision (fetched at test time, never stored here). Both start from the
// free start-up ROM EmuTOS (GPL-2.0-or-later; fetched when the check runs, never stored here), its build for the United
// Kingdom, whose picture has 50 Hz.
//
// - atari-st-bus-errors, atari-ste-bus-errors: Hatari's programs buserr_b and buserr_w try every address of the
//   devices' 32 KiB, and write a file of those that end with a bus error. Hatari's repository holds the files that a
//   real 1040 STF and a real STE gave.
// - atari-st-hatari-tests, atari-ste-hatari-tests: programs of Hatari's whose expected results its repository holds.
// - atari-st-hatari, atari-ste-hatari: pictures of EmuTOS and of UGM's own disks (atari-st-raster.ts,
//   atari-ste-disk.ts), whose SHA-256 is recorded here from Hatari. A pixel is compared by the 3 bits that the ST has
//   for each of its colours, or the STE's 4.
//
// Hatari's picture has 832 x 273 pixels in common with UGM's, which has more at its left, right and top.
//
// What UGM's own disk shows depends on where the E clock's cycle of 10 ticks stands as the picture begins. That comes
// back to the same place every 5 pictures, and where it starts depends on how long the ROM took. So a unit compares 5
// consecutive pictures, as a set.
//
// Not compared: ADDQ.L #n,Dn takes the interrupt level 4 clocks later in Hatari than in machines/m68000, where it is
// vAmiga's (checks/amiga500-vamiga.ts), so UGM's disk has none where an interrupt may end the instruction. The E clock
// stands still in Hatari while the blitter has the bus, and the 68000's does not, so UGM's disk for the STE does its
// blits with no interrupt that takes its time from the E clock.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { VideoFrame } from '../src/host.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import { diskWith, fileOf } from './atari-st-disk.ts';
import { rasterDisk } from './atari-st-raster.ts';
import { steDisk } from './atari-ste-disk.ts';
import { decodePng, unzip } from './formats.ts';
import { unitsOfRun } from './singlestep.ts';

export const HATARI_REVISION = '893432a4cf67d23fece2651b47ef2def7514aa6d';
export const EMUTOS = {
  url: 'https://sourceforge.net/projects/emutos/files/emutos/1.4/emutos-192k-1.4.zip/download',
  member: 'emutos-192k-1.4/etos192uk.img',
  sha256: '2d6f3f6f304c9ba340aff8d47ba72b274ae29b8fbe6214138846dada97edf0f3',
};
export const EMUTOS_STE = {
  url: 'https://sourceforge.net/projects/emutos/files/emutos/1.4/emutos-256k-1.4.zip/download',
  member: 'emutos-256k-1.4/etos256uk.img',
  sha256: '3bfdc561eb193a8f65aa772169aa2aca241015a2bad9388a2fea3326b1b0aeb0',
};
export const FILES = [
  ...['atari-st', 'video', 'dma', 'keyboard', 'blitter', 'samples'].map((part) => `machines/atari-st/${part}.ugm`),
  'machines/wd1772/drive.ugm',
  ...['m68000', 'mc68901', 'mc6850', 'wd1772', 'ym2149', 'ay38910'].map((part) => `machines/${part}/${part}.ugm`),
];
const SECOND = 8021247;
const WIDTH = 832;
const HEIGHT = 273;
// Of each of red, green and blue, in the pictures of the component `root`.
export const colourBits = (root: string): number => (root.startsWith('atari_ste') ? 4 : 3);

export async function emutos(env: CheckEnv, pin = EMUTOS): Promise<Uint8Array> {
  const rom = (await unzip(await env.fetch(pin.url))).get(pin.member);
  if (!rom || sha256(rom) !== pin.sha256) throw new Error(`${pin.url} does not hold the start-up ROM pinned`);
  return rom;
}
const hatari = (env: CheckEnv, path: string): Promise<Uint8Array> =>
  env.fetch(`https://raw.githubusercontent.com/hatari/hatari/${HATARI_REVISION}/tests/${path}`);

// ----- pictures -----

// The part of a picture that UGM and Hatari share, 3 bytes a pixel, each the highest `bits` of the 8 of a sample, which `at`
// gives.
const shared = (bits: number, width: number, height: number, at: (x: number, y: number, c: number) => number): Uint8Array => {
  const out = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) for (let c = 0; c < 3; c++) out[(y * width + x) * 3 + c] = at(x, y, c) >> (8 - bits);
  return out;
};
export const ofUgm = (f: VideoFrame, bits: number): Uint8Array => f.width === 640
  ? shared(bits, 640, 400, (x, y, c) => f.rgba[(y * 640 + x) * 4 + c])
  : shared(bits, WIDTH, HEIGHT, (x, y, c) => f.rgba[((y + 10) * f.width + x + 4) * 4 + c]);
// Hatari's picture as a PNG file, which has each line once or twice, and each pixel of 320 once or twice.
export async function ofHatari(png: Uint8Array, bits: number): Promise<Uint8Array> {
  const image = await decodePng(png);
  const at = (x: number, y: number, c: number): number => image.samples[(y * image.width + x) * image.channels + c];
  if (image.width === 640) return shared(bits, 640, 400, at);
  const across = WIDTH / image.width;
  const down = image.height > 500 ? 2 : 1;
  return shared(bits, WIDTH, HEIGHT, (x, y, c) => at(Math.floor(x / across), y * down, c));
}

// ----- runs -----

type Machine = { root: string; disk: Uint8Array | null };
type Started = (m: Machine) => Session;

async function starter(env: CheckEnv): Promise<Started> {
  const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
  const roms = await Promise.all([emutos(env), emutos(env, EMUTOS_STE)]);
  return ({ root, disk }) => {
    const s = new Session(elaborate(sources, root), wasm);
    s.load('tos', roms[root.startsWith('atari_ste') ? 1 : 0]);
    if (disk) s.load('disk', disk);
    return s;
  };
}

const diskOf = (s: Session): Uint8Array => {
  const cells = new Uint32Array(1048576);
  s.machine.copyMemory(s.machine.memSlot('board.disk_a'), cells);
  return Uint8Array.from(cells.subarray(0, 737280));
};
const text = (bytes: Uint8Array): string => new TextDecoder('latin1').decode(bytes);

// The next `count` pictures after `seconds` seconds.
function pictures(s: Session, seconds: number, count: number): VideoFrame[] {
  s.run(Math.round(seconds * SECOND) - s.tick);
  const out: VideoFrame[] = [];
  while (out.length < count) out.push(...s.run(200000, { untilFrame: true }).frames);
  return out;
}

// The characters that a line sends in some seconds, 8 bits each, the lowest first, between a start and a stop bit;
// `ticks` is the length of a bit.
function sent(s: Session, line: string, ticks: number, from: number, to: number): string {
  s.run(Math.round(from * SECOND));
  const slot = s.machine.signalSlot(line);
  const STEP = 64;
  let out = '', bits = -1, value = 0, next = 0;
  while (s.tick < to * SECOND) {
    s.run(STEP);
    const level = s.machine.signalNumber(slot);
    if (bits < 0) {
      if (level === 0) [bits, value, next] = [0, 0, s.tick + 1.5 * ticks];
    } else if (s.tick >= next) {
      next += ticks;
      if (bits < 8) value |= level << bits++;
      else {
        out += level === 1 ? String.fromCharCode(value) : '\u{fffd}';
        bits = -1;
      }
    }
  }
  return out;
}

// ----- the checks -----

type Unit = { id: string; run: (env: CheckEnv, start: Started) => Promise<string | null> }; // null when it passes
const unless = (same: boolean, failure: string): string | null => (same ? null : failure);

function checkOf(id: string, unit: string, list: Unit[]): Check {
  return {
    id,
    machine: 'atari-st',
    divide: { slices: list.length, units: async () => list.map((u) => u.id) },
    async run(env, units): Promise<CheckResult> {
      const start = await starter(env);
      const items: ItemResult[] = [];
      for (const name of unitsOfRun(list.map((u) => u.id), units)) {
        const failure = await list.find((u) => u.id === name)!.run(env, start);
        items.push({ id: name, passed: failure === null ? 1 : 0, total: 1, failures: failure === null ? [] : [failure] });
      }
      return { check: id, unit, items };
    },
  };
}

// The result file that a program of Hatari's writes on its disk.
const written = async (env: CheckEnv, start: Started, program: string, file: string, seconds: number, root = 'atari_st'): Promise<string> => {
  const s = start({ root, disk: diskWith({ 'AUTO/TEST.PRG': await hatari(env, program) }) });
  s.run(seconds * SECOND);
  const bytes = fileOf(diskOf(s), file);
  return bytes ? text(bytes) : 'no file';
};

const busErrors = (access: string, letter: 'b' | 'w', machine: 'st' | 'ste'): Unit => ({
  id: access,
  run: async (env, start) => {
    // The real machine's file has a line in parentheses that names it.
    const real = text(await hatari(env, `buserror/results/${machine}_${letter}.txt`)).replace(/^\(.*\r\n/m, '');
    const list = await written(env, start, `buserror/buserr_${letter}.prg`, `BUSERR_${letter.toUpperCase()}.TXT`, 11, `atari_${machine}`);
    return unless(list === real, "the list of addresses is not the real machine's");
  },
});
export const atariStBusErrors = checkOf('atari-st-bus-errors', 'list', [busErrors('bytes', 'b', 'st'), busErrors('words', 'w', 'st')]);
export const atariSteBusErrors = checkOf('atari-ste-bus-errors', 'list', [busErrors('bytes', 'b', 'ste'), busErrors('words', 'w', 'ste')]);

const serial = (name: string, program: string, line: string, ticks: number): Unit => ({
  id: name,
  run: async (env, start) => {
    const s = start({ root: 'atari_st', disk: diskWith({ 'AUTO/TEST.PRG': await hatari(env, `serial/${program}.tos`) }) });
    return unless(sent(s, line, ticks, 3.5, 6.5) === text(await hatari(env, 'serial/expected.txt')), 'the line sends other characters');
  },
});
const flixfull = (machine: 'st' | 'ste'): Unit => ({
  id: 'screen/flixfull',
  run: async (env, start) => {
    const s = start({ root: `atari_${machine}`, disk: diskWith({ 'AUTO/TEST.PRG': await hatari(env, 'screen/flixfull.prg') }) });
    const bits = colourBits(`atari_${machine}`);
    const want = sha256(await ofHatari(await hatari(env, `screen/flix_${machine}.png`), bits));
    return unless(sha256(ofUgm(pictures(s, machine === 'st' ? 7.9 : 8.5, 1)[0], bits)) === want, 'the picture differs');
  },
});
export const atariStHatariTests = checkOf('atari-st-hatari-tests', 'program', [
  {
    id: 'cycles/cyccheck',
    run: async (env, start) => unless(await written(env, start, 'cycles/cyccheck.prg', 'RESULTS.TXT', 9) === text(await hatari(env, 'cycles/test_out.txt')), 'instructions take other times'),
  },
  flixfull('st'),
  serial('serial/mfp_ser', 'mfp_ser', 'board.mfp.txd', SECOND / 9600),
  serial('serial/midi_ser', 'midi_ser', 'board.acia_midi.txd', 256),
]);
export const atariSteHatariTests = checkOf('atari-ste-hatari-tests', 'program', [
  flixfull('ste'),
  {
    id: 'blitter/blitemu',
    run: async (env, start) => {
      const words = await written(env, start, 'blitter/blitemu.ttp', 'BLITEMU.TXT', 12, 'atari_ste');
      return unless(words === text(await hatari(env, 'blitter/test_out.txt')), 'the blitter leaves other words');
    },
  },
]);

// root: atari_st or atari_ste, with `_mono` for the monochrome monitor. pictures: the number of the first of 5 of Hatari's
// pictures after power-on. hashes: the SHA-256 of those that differ, in order.
export type Run = { id: string; root: string; disk: () => Uint8Array; pictures: number; hashes: string[] };
export const hashesOf = (pictures: Uint8Array[]): string[] => [...new Set(pictures.map((p) => sha256(p)))].sort();
export const RUNS: Run[] = [
  { id: "EmuTOS's desktop in colour", root: 'atari_st', disk: () => diskWith({}), pictures: 450, hashes: ['d7ce8ae5983f16f6d2cfb1c8e2ac6627090311405fed509961b7810901c3b450'] },
  { id: "EmuTOS's desktop in monochrome", root: 'atari_st_mono', disk: () => diskWith({}), pictures: 640, hashes: ['97afe61b8568f8af6cbfb967ef27b5ccb80060c0385597375ceb329a6f918260'] },
  { id: "UGM's raster disk", root: 'atari_st', disk: () => rasterDisk(), pictures: 400, hashes: [
    '38ca03f7966003c810f591f3f935fcbf87db5844e41c9e382298bd537a55a386', '54e6e5cd512a7111dc36cc461f654c2f82d2ef11b581b6af99ba2a777c92479d',
    '73331613e13b78ab86c2bdda0c48a80729ee2e1001099417ca22a1e84cead5e6', 'cad41b8a65b02bdc9379854066f3af0e0b19e57068bdb2f866ba33d25d38bea0',
    'cc627a8ffb7fa6209918c55cb9307dcaff161f77f681669b891b2fb7cba60b2d',
  ] },
  { id: "EmuTOS's desktop in colour", root: 'atari_ste', disk: () => diskWith({}), pictures: 450, hashes: ['0271ecac6b8445ff1ca8a2083a76fdca98a98c27085e49b414c9a486924e0469'] },
  { id: "EmuTOS's desktop in monochrome", root: 'atari_ste_mono', disk: () => diskWith({}), pictures: 640, hashes: [
    '70ad5d2d4a64d7f32e67f9687f8c8c0fbeed87947be11070bff06eb06e3c9fd8',
  ] },
  { id: "UGM's raster disk", root: 'atari_ste', disk: () => rasterDisk(true), pictures: 450, hashes: [
    '27919a1d0ee29e36f8dd6637db1090948f4a7e9331431ed662a2f479286266c1', '4baccc13337d4482a89c25e4b33caf1b1e9f829849f8710db3c9a75b4a195dc7',
    '7bbdf26be6cdfd8dff081cc5aa769a437034e7e2cfc5d9b069526966dfa2b021', 'd2cce95d97c26c21993af1b6c41d35978d60cc967da5a3679dede8af996b1d67',
    'f4c2705c615ac74145777d6861308b04068fe6cffef4b7488090b2a3ba8dbfab',
  ] },
  { id: "UGM's disk for the STE", root: 'atari_ste', disk: steDisk, pictures: 450, hashes: ['649174cbe92a374c547724c258f93032e6814d02dc28199cf0ed252e3e6ba1ea'] },
];
const compared = (root: string): Unit[] => RUNS.filter((r) => r.root.replace('_mono', '') === root).map((r) => ({
  id: r.id,
  run: async (_env, start) => {
    const seen = pictures(start({ root: r.root, disk: r.disk() }), r.pictures / (r.root.endsWith('_mono') ? 71 : 50), 5);
    return unless(hashesOf(seen.map((f) => ofUgm(f, colourBits(r.root)))).join() === r.hashes.join(), "5 consecutive pictures are not Hatari's");
  },
}));
export const atariStHatari = checkOf('atari-st-hatari', 'picture', compared('atari_st'));
export const atariSteHatari = checkOf('atari-ste-hatari', 'picture', compared('atari_ste'));
