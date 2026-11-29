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
//
// Each machine starts in the state its boot program leaves (Nintendo's boot program is not run), as
// machines/dmg/dmg.ugm describes.

import { elaborate, Session } from '../src/index.ts';
import { compiled } from '../src/compile.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { decodePng, unzip } from './formats.ts';

export const MOONEYE_RELEASE = 'mts-20240926-1737-443f6e1';
const MOONEYE = `https://gekkio.fi/files/mooneye-test-suite/${MOONEYE_RELEASE}/${MOONEYE_RELEASE}.zip`;
const DMG_ACID_ROM = 'https://github.com/mattcurrie/dmg-acid2/releases/download/v1.0/dmg-acid2.gb';
const DMG_ACID_REFERENCE = 'https://raw.githubusercontent.com/mattcurrie/dmg-acid2/8a98ce731f96dde032ffb22ec36dc985d78fdb18/img/reference-dmg.png';
const CGB_ACID_ROM = 'https://github.com/mattcurrie/cgb-acid2/releases/download/v1.1/cgb-acid2.gbc';
const CGB_ACID_REFERENCE = 'https://raw.githubusercontent.com/mattcurrie/cgb-acid2/fa5b7f86d6fb599f79e55169494d981a7af75a31/img/reference.png';
const FILES = ['dmg.ugm', 'ppu.ugm', 'timer.ugm', 'apu.ugm', 'cartridge.ugm'].map((f) => `machines/dmg/${f}`)
  .concat('machines/sm83/sm83.ugm', 'machines/cgb/cgb.ugm');

const FRAME = 70224; // dots in a frame
const MAX_FRAMES = 600;
const ACID_FRAMES = 60;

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

async function acid(env: CheckEnv, model: Model, id: string, romUrl: string, referenceUrl: string): Promise<ItemResult> {
  const fresh = await session(env, model);
  const reference = await decodePng(await env.fetch(referenceUrl));
  const s = fresh();
  s.load('cartridge', await env.fetch(romUrl));
  let frame = null;
  for (let k = 0; k < ACID_FRAMES; k++) frame = s.run(FRAME).frames.at(-1) ?? frame;
  const item: ItemResult = { id, passed: 0, total: reference.width * reference.height, failures: [] };
  const scale = 255 / ((1 << reference.depth) - 1);
  const colour = (rgb: number[]): string => `#${rgb.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
  for (let p = 0; p < item.total; p++) {
    const want = [0, 1, 2].map((c) => Math.round(reference.samples[p * reference.channels + Math.min(c, reference.channels - 1)] * scale));
    const got = frame ? [0, 1, 2].map((c) => frame.rgba[p * 4 + c]) : [-1, -1, -1];
    if (want.every((v, c) => v === got[c])) item.passed++;
    else if (item.failures.length < 8) item.failures.push(`pixel (${p % reference.width}, ${Math.floor(p / reference.width)}) is ${colour(got)}, expected ${colour(want)}`);
  }
  return item;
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

export const MODELS = { DMG, CGB };
