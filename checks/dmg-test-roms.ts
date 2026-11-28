// Runs published Game Boy test programs on machines/dmg (root dmg) on the compiled tier (src/compile.ts), fetched
// at test time:
//
// - The mooneye test suite (https://github.com/Gekkio/mooneye-test-suite, MIT licence), from its prebuilt release
//   archive. Every test in acceptance/ and emulator-only/ that the suite marks as passing on a DMG (CPU revisions
//   A, B and C) is run: those whose name has no model suffix, or a suffix naming the DMG (dmgABC, dmgABCmgb, GS).
//   A test passes when it reaches the suite's pass signature (B, C, D, E, H, L = 3, 5, 8, 13, 21, 34); it fails
//   at the fail signature (all 0x42) or when it reaches neither within MAX_FRAMES frames.
// - dmg-acid2 (https://github.com/mattcurrie/dmg-acid2, MIT licence): the frame drawn after ACID_FRAMES frames is
//   compared pixel by pixel with the project's reference image. Its unit is one pixel.
//
// The DMG starts in the state its boot program leaves (no boot program is run), as machines/dmg/dmg.ugm describes.

import { elaborate, Session } from '../src/index.ts';
import { compiled } from '../src/compile.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { decodePng, unzip } from './formats.ts';

export const MOONEYE_RELEASE = 'mts-20240926-1737-443f6e1';
const MOONEYE = `https://gekkio.fi/files/mooneye-test-suite/${MOONEYE_RELEASE}/${MOONEYE_RELEASE}.zip`;
export const ACID_RELEASE = 'v1.0';
export const ACID_REVISION = '8a98ce731f96dde032ffb22ec36dc985d78fdb18';
const ACID_ROM = `https://github.com/mattcurrie/dmg-acid2/releases/download/${ACID_RELEASE}/dmg-acid2.gb`;
const ACID_REFERENCE = `https://raw.githubusercontent.com/mattcurrie/dmg-acid2/${ACID_REVISION}/img/reference-dmg.png`;
const FILES = ['dmg.ugm', 'ppu.ugm', 'timer.ugm', 'apu.ugm', 'cartridge.ugm'].map((f) => `machines/dmg/${f}`).concat('machines/sm83/sm83.ugm');

const FRAME = 70224; // dots in a frame
const MAX_FRAMES = 600;
const ACID_FRAMES = 60;

const DMG_SUFFIXES = new Set(['dmgABC', 'dmgABCmgb', 'GS']);

// Whether the suite marks a test (its path in the archive) as passing on a DMG.
export function forDmg(path: string): boolean {
  const name = path.slice(path.lastIndexOf('/') + 1, -'.gb'.length);
  const dash = name.lastIndexOf('-');
  return dash < 0 || DMG_SUFFIXES.has(name.slice(dash + 1));
}

async function session(env: CheckEnv): Promise<() => Session> {
  const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'dmg');
  return () => new Session(design, compiled);
}

function mooneyeTest(fresh: () => Session, id: string, rom: Uint8Array): ItemResult {
  const s = fresh();
  s.load('cartridge', rom);
  const reg = (r: string): number => Number(s.machine.reg(`cpu.${r}`));
  for (let frame = 0; frame < MAX_FRAMES; frame++) {
    s.run(FRAME);
    const [bc, de, hl] = [reg('bc'), reg('de'), reg('hl')];
    if (bc === 0x0305 && de === 0x080d && hl === 0x1522) return { id, passed: 1, total: 1, failures: [] };
    if (bc === 0x4242 && de === 0x4242 && hl === 0x4242) return { id, passed: 0, total: 1, failures: ['the test reports failure'] };
  }
  return { id, passed: 0, total: 1, failures: [`no result after ${MAX_FRAMES} frames; pc ${reg('pc').toString(16)}`] };
}

export const dmgMooneye: Check = {
  id: 'dmg-mooneye-test-suite',
  machine: 'dmg',
  async run(env: CheckEnv): Promise<CheckResult> {
    const fresh = await session(env);
    const files = await unzip(await env.fetch(MOONEYE));
    const tests = [...files.keys()]
      .filter((f) => /^[^/]+\/(acceptance|emulator-only)\/.*\.gb$/.test(f) && forDmg(f))
      .sort();
    const items = tests.map((f) => mooneyeTest(fresh, f.slice(f.indexOf('/') + 1), files.get(f)!));
    return { check: this.id, unit: 'test', items };
  },
};

export const dmgAcid2: Check = {
  id: 'dmg-acid2',
  machine: 'dmg',
  async run(env: CheckEnv): Promise<CheckResult> {
    const fresh = await session(env);
    const reference = await decodePng(await env.fetch(ACID_REFERENCE));
    const s = fresh();
    s.load('cartridge', await env.fetch(ACID_ROM));
    let frame = null;
    for (let k = 0; k < ACID_FRAMES; k++) frame = s.run(FRAME).frames.at(-1) ?? frame;
    const item: ItemResult = { id: 'dmg-acid2', passed: 0, total: reference.width * reference.height, failures: [] };
    const scale = 255 / ((1 << reference.depth) - 1);
    for (let p = 0; p < item.total; p++) {
      const want = Math.round(reference.samples[p * reference.channels] * scale);
      const got = frame ? frame.rgba[p * 4] : -1;
      if (got === want) item.passed++;
      else if (item.failures.length < 8) item.failures.push(`pixel (${p % reference.width}, ${Math.floor(p / reference.width)}) is ${got}, expected ${want}`);
    }
    return { check: this.id, unit: 'image', items: [item] };
  },
};
