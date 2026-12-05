// Runs published Game Boy test programs on the Game Boy (machines/dmg, root dmg) and the Game Boy Color
// (machines/cgb, root cgb) on the compiled tier (src/compile.ts), fetched at test time:
//
// - The mooneye test suite (https://github.com/Gekkio/mooneye-test-suite, MIT licence), from its prebuilt release
//   archive. A model runs every test in acceptance/, emulator-only/ and misc/ that the suite marks as passing on it:
//   those whose name has no model suffix (outside misc/, which holds only tests with one), or a suffix naming the
//   model (DMG CPU revisions A, B and C: dmgABC, dmgABCmgb, GS; CGB CPU revisions A to E: C, cgb, cgbABCDE). A test
//   passes when it reaches the suite's pass signature (B, C, D, E, H, L = 3, 5, 8, 13, 21, 34); it fails at the
//   fail signature (all 0x42) or when it reaches neither within MAX_FRAMES frames.
// - dmg-acid2 and cgb-acid2 (https://github.com/mattcurrie/dmg-acid2, https://github.com/mattcurrie/cgb-acid2, MIT
//   licence): the frame drawn after ACID_FRAMES frames is compared pixel by pixel with the project's reference image.
//   Its unit is one pixel; a pixel matches when its red, green and blue are those of the reference.
// - Blargg's test ROMs (https://github.com/retrio/gb-test-roms, no licence stated), from release GBTR_RELEASE of the
//   c-sp/game-boy-test-roms collection (https://github.com/c-sp/game-boy-test-roms, MIT licence), which pins the
//   test ROMs together with a screenshot of each test's passing result. A model runs each test that the collection
//   states it verified on that model (BLARGG); a test passes when, after the emulated time the collection gives for
//   it, the frame matches its screenshot in every pixel.
//
// Each machine starts in the state its boot program leaves (Nintendo's boot program is not run), as
// machines/dmg/dmg.ugm describes.

import { elaborate, Session, sha256 } from '../src/index.ts';
import { compiled } from '../src/compile.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { decodePng, unzip, type Image } from './formats.ts';

export const MOONEYE_RELEASE = 'mts-20240926-1737-443f6e1';
const MOONEYE = `https://gekkio.fi/files/mooneye-test-suite/${MOONEYE_RELEASE}/${MOONEYE_RELEASE}.zip`;
const DMG_ACID_ROM = 'https://github.com/mattcurrie/dmg-acid2/releases/download/v1.0/dmg-acid2.gb';
const DMG_ACID_REFERENCE = 'https://raw.githubusercontent.com/mattcurrie/dmg-acid2/8a98ce731f96dde032ffb22ec36dc985d78fdb18/img/reference-dmg.png';
const CGB_ACID_ROM = 'https://github.com/mattcurrie/cgb-acid2/releases/download/v1.1/cgb-acid2.gbc';
const CGB_ACID_REFERENCE = 'https://raw.githubusercontent.com/mattcurrie/cgb-acid2/fa5b7f86d6fb599f79e55169494d981a7af75a31/img/reference.png';
export const GBTR_RELEASE = 'v7.0';
const GBTR = `https://github.com/c-sp/game-boy-test-roms/releases/download/${GBTR_RELEASE}/game-boy-test-roms-${GBTR_RELEASE}.zip`;
const GBTR_SHA256 = 'b9a9d7a1075aa35a3d07c07c34974048672d8520dca9e07a50178f5860c3832c';
const FILES = ['dmg.ugm', 'ppu.ugm', 'timer.ugm', 'apu.ugm', 'cartridge.ugm'].map((f) => `machines/dmg/${f}`)
  .concat('machines/sm83/sm83.ugm', 'machines/cgb/cgb.ugm');

const FRAME = 70224; // dots in a frame
const MAX_FRAMES = 600;
const ACID_FRAMES = 60;

const SECOND = 4194304; // dots in a second

type Model = { root: string; suffixes: Set<string> };
const DMG: Model = { root: 'dmg', suffixes: new Set(['dmgABC', 'dmgABCmgb', 'GS']) };
const CGB: Model = { root: 'cgb', suffixes: new Set(['C', 'cgb', 'cgbABCDE']) };

// Whether the suite marks a test (its path in the archive) as passing on the model.
function passesOn(model: Model, path: string): boolean {
  const name = path.slice(path.lastIndexOf('/') + 1, -'.gb'.length);
  const dash = name.lastIndexOf('-');
  return dash < 0 ? !path.includes('/misc/') : model.suffixes.has(name.slice(dash + 1));
}
export const forDmg = (path: string): boolean => passesOn(DMG, path);

async function session(env: CheckEnv, model: Model): Promise<() => Session> {
  const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), model.root);
  return () => new Session(design, compiled);
}

function mooneyeTest(fresh: () => Session, id: string, rom: Uint8Array): ItemResult {
  const s = fresh();
  s.load('cartridge', rom);
  const reg = (r: string): number => Number(s.machine.reg(`board.cpu.${r}`));
  for (let frame = 0; frame < MAX_FRAMES; frame++) {
    s.run(FRAME);
    const [bc, de, hl] = [reg('bc'), reg('de'), reg('hl')];
    if (bc === 0x0305 && de === 0x080d && hl === 0x1522) return { id, passed: 1, total: 1, failures: [] };
    if (bc === 0x4242 && de === 0x4242 && hl === 0x4242) return { id, passed: 0, total: 1, failures: ['the test reports failure'] };
  }
  return { id, passed: 0, total: 1, failures: [`no result after ${MAX_FRAMES} frames; pc ${reg('pc').toString(16)}`] };
}

// The tests of the mooneye test suite that pass on the model, by their paths in the archive; `only`, when given,
// keeps those whose path includes it.
export async function mooneye(env: CheckEnv, model: Model, only?: string): Promise<ItemResult[]> {
  const fresh = await session(env, model);
  const files = await unzip(await env.fetch(MOONEYE));
  const tests = [...files.keys()]
    .filter((f) => /^[^/]+\/(acceptance|emulator-only|misc)\/.*\.gb$/.test(f) && passesOn(model, f) && (!only || f.includes(only)))
    .sort();
  return tests.map((f) => mooneyeTest(fresh, f.slice(f.indexOf('/') + 1), files.get(f)!));
}

// The last frame drawn in the first `frames` frames after the ROM is loaded, or null when none is drawn.
function frameAfter(fresh: () => Session, rom: Uint8Array, frames: number): { rgba: Uint8Array } | null {
  const s = fresh();
  s.load('cartridge', rom);
  let frame = null;
  for (let k = 0; k < frames; k++) frame = s.run(FRAME).frames.at(-1) ?? frame;
  return frame;
}

// The pixels of a frame that differ from a reference image, each described.
function pixelDiffs(frame: { rgba: Uint8Array } | null, reference: Image): string[] {
  const scale = 255 / ((1 << reference.depth) - 1);
  const colour = (rgb: number[]): string => `#${rgb.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
  const out: string[] = [];
  for (let p = 0; p < reference.width * reference.height; p++) {
    const want = [0, 1, 2].map((c) => Math.round(reference.samples[p * reference.channels + Math.min(c, reference.channels - 1)] * scale));
    const got = frame ? [0, 1, 2].map((c) => frame.rgba[p * 4 + c]) : [-1, -1, -1];
    if (!want.every((v, c) => v === got[c])) out.push(`pixel (${p % reference.width}, ${Math.floor(p / reference.width)}) is ${colour(got)}, expected ${colour(want)}`);
  }
  return out;
}

async function acid(env: CheckEnv, model: Model, id: string, romUrl: string, referenceUrl: string): Promise<ItemResult> {
  const fresh = await session(env, model);
  const reference = await decodePng(await env.fetch(referenceUrl));
  const diffs = pixelDiffs(frameAfter(fresh, await env.fetch(romUrl), ACID_FRAMES), reference);
  const total = reference.width * reference.height;
  return { id, passed: total - diffs.length, total, failures: diffs.slice(0, 8) };
}

async function gbtr(env: CheckEnv): Promise<Map<string, Uint8Array>> {
  const zip = await env.fetch(GBTR);
  if (sha256(zip) !== GBTR_SHA256) throw new Error(`${GBTR} is not the archive this check was written for`);
  return unzip(zip);
}

// Blargg's tests that the collection states it verified on each model, by their ROMs in the archive, with the
// screenshot of the passing result and the emulated seconds after which the frame is compared with it
// (blargg/game-boy-test-roms-howto.md in the archive).
type ScreenshotTest = { rom: string; screenshot: string; seconds: number };
export const BLARGG: Record<'dmg' | 'cgb', ScreenshotTest[]> = {
  dmg: [
    { rom: 'blargg/cpu_instrs/cpu_instrs.gb', screenshot: 'blargg/cpu_instrs/cpu_instrs-dmg-cgb.png', seconds: 55 },
    { rom: 'blargg/dmg_sound/dmg_sound.gb', screenshot: 'blargg/dmg_sound/dmg_sound-dmg.png', seconds: 36 },
    { rom: 'blargg/halt_bug.gb', screenshot: 'blargg/halt_bug-dmg-cgb.png', seconds: 2 },
    { rom: 'blargg/instr_timing/instr_timing.gb', screenshot: 'blargg/instr_timing/instr_timing-dmg-cgb.png', seconds: 1 },
    { rom: 'blargg/mem_timing/mem_timing.gb', screenshot: 'blargg/mem_timing/mem_timing-dmg-cgb.png', seconds: 3 },
    { rom: 'blargg/mem_timing-2/mem_timing.gb', screenshot: 'blargg/mem_timing-2/mem_timing-dmg-cgb.png', seconds: 4 },
    { rom: 'blargg/oam_bug/oam_bug.gb', screenshot: 'blargg/oam_bug/oam_bug-dmg.png', seconds: 21 },
  ],
  cgb: [
    { rom: 'blargg/cgb_sound/cgb_sound.gb', screenshot: 'blargg/cgb_sound/cgb_sound-cgb.png', seconds: 37 },
    { rom: 'blargg/cpu_instrs/cpu_instrs.gb', screenshot: 'blargg/cpu_instrs/cpu_instrs-dmg-cgb.png', seconds: 31 },
    { rom: 'blargg/halt_bug.gb', screenshot: 'blargg/halt_bug-dmg-cgb.png', seconds: 2 },
    { rom: 'blargg/instr_timing/instr_timing.gb', screenshot: 'blargg/instr_timing/instr_timing-dmg-cgb.png', seconds: 1 },
    { rom: 'blargg/interrupt_time/interrupt_time.gb', screenshot: 'blargg/interrupt_time/interrupt_time-cgb.png', seconds: 2 },
    { rom: 'blargg/mem_timing/mem_timing.gb', screenshot: 'blargg/mem_timing/mem_timing-dmg-cgb.png', seconds: 3 },
    { rom: 'blargg/mem_timing-2/mem_timing.gb', screenshot: 'blargg/mem_timing-2/mem_timing-dmg-cgb.png', seconds: 4 },
  ],
};

// Tests whose result is a screenshot: each passes when the frame matches its screenshot in every pixel.
async function screenshotTests(env: CheckEnv, model: Model, tests: ScreenshotTest[]): Promise<ItemResult[]> {
  const fresh = await session(env, model);
  const files = await gbtr(env);
  const out: ItemResult[] = [];
  for (const t of tests) {
    const diffs = pixelDiffs(frameAfter(fresh, files.get(t.rom)!, Math.ceil((t.seconds * SECOND) / FRAME)), await decodePng(files.get(t.screenshot)!));
    out.push({ id: t.rom, passed: diffs.length === 0 ? 1 : 0, total: 1, failures: diffs.length === 0 ? [] : [`${diffs.length} pixels differ from ${t.screenshot}; ${diffs[0]}`] });
  }
  return out;
}

export const dmgMooneye: Check = {
  id: 'dmg-mooneye-test-suite',
  machine: 'dmg',
  async run(env: CheckEnv): Promise<CheckResult> {
    return { check: this.id, unit: 'test', items: await mooneye(env, DMG) };
  },
};

export const dmgAcid2: Check = {
  id: 'dmg-acid2',
  machine: 'dmg',
  async run(env: CheckEnv): Promise<CheckResult> {
    return { check: this.id, unit: 'image', items: [await acid(env, DMG, 'dmg-acid2', DMG_ACID_ROM, DMG_ACID_REFERENCE)] };
  },
};

export const cgbMooneye: Check = {
  id: 'cgb-mooneye-test-suite',
  machine: 'cgb',
  async run(env: CheckEnv): Promise<CheckResult> {
    return { check: this.id, unit: 'test', items: await mooneye(env, CGB) };
  },
};

export const cgbAcid2: Check = {
  id: 'cgb-acid2',
  machine: 'cgb',
  async run(env: CheckEnv): Promise<CheckResult> {
    return { check: this.id, unit: 'image', items: [await acid(env, CGB, 'cgb-acid2', CGB_ACID_ROM, CGB_ACID_REFERENCE)] };
  },
};

export const dmgBlargg: Check = {
  id: 'dmg-blargg',
  machine: 'dmg',
  async run(env: CheckEnv): Promise<CheckResult> {
    return { check: this.id, unit: 'test', items: await screenshotTests(env, DMG, BLARGG.dmg) };
  },
};

export const cgbBlargg: Check = {
  id: 'cgb-blargg',
  machine: 'cgb',
  async run(env: CheckEnv): Promise<CheckResult> {
    return { check: this.id, unit: 'test', items: await screenshotTests(env, CGB, BLARGG.cgb) };
  },
};

export const MODELS = { DMG, CGB };
