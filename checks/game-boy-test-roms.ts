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
//   states it verified on that model (BLARGG), for the emulated time the collection gives for it. A test that writes
//   its result to cartridge RAM with blargg's signature (A001-A003 = DE B0 61) passes when that result (A000) is 0;
//   any other test passes when the frame then matches its screenshot in every pixel.
// - From the same collection, three suites whose tests end by executing LD B,B (opcode 40); a test passes when, at
//   that point, B, C, D, E, H, L hold the pass signature, or, for a test judged by a screenshot, when the frame drawn
//   next matches the screenshot in every pixel; it fails when it reaches neither within MAX_FRAMES frames. A model
//   runs the tests that their publishers state pass on its CPU revision (DMG CPU C; CGB CPU C):
//   - the AGE test ROMs (https://github.com/c-sp/age-test-roms, MIT licence): those whose name lists the revision
//     (dmgC; cgbC, or ncmC for a DMG cartridge on the CGB), by their pass signature, and those judged by a
//     screenshot named for the revision;
//   - the Mealybug Tearoom Tests (https://github.com/mattcurrie/mealybug-tearoom-tests, MIT licence): those with a
//     screenshot for the revision (_dmg_blob, the DMG CPU C; _cgb_c);
//   - (cgb-acid-hell, below, is judged as the acid2 tests are)
//   - SameSuite's APU tests (https://github.com/LIJI32/SameSuite, X11 licence), by their pass signature: those that its
//     README (apu/README.md) states pass on the device (pre-CGB devices: div_write_trigger and div_write_trigger_10;
//     CPU-CGB-C: the channel 3 tests and the tests of no one channel), without those whose name gives other CPU
//     revisions (channel_3_extra_length_clocking-cgb0 and -cgbB).
// - cgb-acid-hell (https://github.com/mattcurrie/cgb-acid-hell, MIT licence), from the same collection: judged as
//   cgb-acid2 is, against the reference image in the archive.
// - From the same collection, tests judged after the emulated time that the collection gives for each
//   (game-boy-test-roms-howto.md of each suite in the archive):
//   - GBMicrotest (https://github.com/aappleby/GBMicrotest, MIT licence), on the DMG only (its README states it
//     checked the tests on a DMG-CPU-08, which the collection takes as a DMG CPU B or C): its tests are its programs
//     that end as a test gives its result (isGbmicrotestTest); each runs for 2 frames (is_if_set_during_ime0 for 0.4
//     seconds) and passes when the byte at 0xFF82 is 0x01;
//   - Hacktix's BullyGB (https://github.com/Hacktix/BullyGB, MIT licence), on the CGB only (the collection states it
//     fails on its DMG CPU C), Strikethrough (https://github.com/Hacktix/strikethrough.gb, MIT licence) and the
//     Scribbltests (https://github.com/Hacktix/scribbltests, MIT licence) that have a screenshot (their author
//     verified them on an MGB and a CPU CGB D): each passes when the frame then matches the screenshot for the model
//     in every pixel;
//   - rtc3test (https://github.com/aaaaaa123456789/rtc3test, the Unlicense), on both models: each of its three subtests
//     is chosen from its menu by the buttons the collection gives, pressed in turn (RTC3_SETTLE frames after the
//     machine starts, each held for RTC3_HOLD frames and then released for as long), and passes when the frame after
//     the subtest's time matches its screenshot for the model in every pixel.
// - From the same collection, the Gambatte test suite (https://github.com/pokemon-speedrunning/gambatte-core, GPL-2.0),
//   on the WebAssembly tier (src/wasm.ts): every test whose file name, or whose screenshot's file name, gives the result
//   for the model's circuit board (dmg08, the DMG-CPU-08; cgb04c, the CGB-CPU-04 with a CPU CGB C). As the
//   collection's game-boy-test-roms-howto.md states, each test is judged after 15 frames: by the hexadecimal digits
//   that it shows at the top left of the screen, by whether it is silent, or by its screenshot (gambatteTests).
//
// Each machine starts in the state its boot program leaves (Nintendo's boot program is not run), as
// machines/dmg/dmg.ugm describes.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { compiled } from '../src/compile.ts';
import { wasm } from '../src/wasm.ts';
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
export const FILES = ['dmg.ugm', 'ppu.ugm', 'timer.ugm', 'apu.ugm', 'cartridge.ugm'].map((f) => `machines/dmg/${f}`)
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

async function session(env: CheckEnv, model: Model, tier = compiled): Promise<() => Session> {
  const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), model.root);
  return () => new Session(design, tier);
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

// The last frame that the session draws in the first `frames` frames after the ROM is loaded into it, or null when
// it draws none.
function frameAfter(s: Session, rom: Uint8Array, frames: number): { rgba: Uint8Array } | null {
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
  const diffs = pixelDiffs(frameAfter(fresh(), await env.fetch(romUrl), ACID_FRAMES), reference);
  const total = reference.width * reference.height;
  return { id, passed: total - diffs.length, total, failures: diffs.slice(0, 8) };
}

export const cgbAcidHell: Check = {
  id: 'cgb-acid-hell',
  machine: 'cgb',
  async run(env: CheckEnv): Promise<CheckResult> {
    const fresh = await session(env, CGB);
    const files = await gbtr(env);
    const reference = await decodePng(files.get('cgb-acid-hell/cgb-acid-hell.png')!);
    const diffs = pixelDiffs(frameAfter(fresh(), files.get('cgb-acid-hell/cgb-acid-hell.gbc')!, ACID_FRAMES), reference);
    const total = reference.width * reference.height;
    return { check: this.id, unit: 'image', items: [{ id: 'cgb-acid-hell', passed: total - diffs.length, total, failures: diffs.slice(0, 8) }] };
  },
};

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
    const s = fresh();
    const frame = frameAfter(s, files.get(t.rom)!, Math.ceil((t.seconds * SECOND) / FRAME));
    const ram = s.machine.memSlot('board.cart.ram');
    const at = (i: number): number => Number(s.machine.memValue(ram, i));
    if (at(1) === 0xde && at(2) === 0xb0 && at(3) === 0x61) {
      out.push({ id: t.rom, passed: at(0) === 0 ? 1 : 0, total: 1, failures: at(0) === 0 ? [] : [`the test reports result ${at(0)}`] });
      continue;
    }
    const diffs = pixelDiffs(frame, await decodePng(files.get(t.screenshot)!));
    out.push({ id: t.rom, passed: diffs.length === 0 ? 1 : 0, total: 1, failures: diffs.length === 0 ? [] : [`${diffs.length} pixels differ from ${t.screenshot}; ${diffs[0]}`] });
  }
  return out;
}

// A test that ends by executing LD B,B, judged by the pass signature, or by `screenshot` when it is given.
type ExitTest = { rom: string; screenshot?: string };

// Runs the session until the processor fetches opcode 40 (LD B,B) as an instruction; whether it did within `frames`
// frames.
function runToExit(s: Session, frames: number): boolean {
  const m = s.machine;
  const [rd, ce, din, cycle] = [m.signalSlot('board.cpu.rd'), m.signalSlot('board.cpu.ce'), m.signalSlot('board.cpu.din'), m.regSlot('board.cpu.cycle')];
  const FETCH = 0n; // sm83's machine cycle kind FETCH
  let exited = false;
  for (let ticks = 0; !exited && ticks < frames * FRAME;) {
    ticks += m.run(FRAME, [rd], () => (exited = m.signalNumber(ce) === 1 && m.regValue(cycle) === FETCH && m.signalNumber(din) === 0x40));
  }
  return exited;
}

async function exitTests(env: CheckEnv, model: Model, tests: ExitTest[]): Promise<ItemResult[]> {
  const fresh = await session(env, model);
  const files = await gbtr(env);
  const out: ItemResult[] = [];
  for (const t of tests) {
    const s = fresh();
    s.load('cartridge', files.get(t.rom)!);
    const item: ItemResult = { id: t.rom, passed: 0, total: 1, failures: [] };
    if (!runToExit(s, MAX_FRAMES)) {
      item.failures.push(`no LD B,B within ${MAX_FRAMES} frames`);
    } else if (t.screenshot) {
      // the first frame begun after the exit, drawn whole
      let frame = null;
      for (let k = 0; k < 2; k++) frame = s.run(2 * FRAME, { untilFrame: true }).frames.at(-1) ?? frame;
      const diffs = pixelDiffs(frame, await decodePng(files.get(t.screenshot)!));
      if (diffs.length === 0) item.passed = 1;
      else item.failures.push(`${diffs.length} pixels differ from ${t.screenshot}; ${diffs[0]}`);
    } else {
      const reg = (r: string): number => Number(s.machine.reg(`board.cpu.${r}`));
      const [bc, de, hl] = [reg('bc'), reg('de'), reg('hl')];
      if (bc === 0x0305 && de === 0x080d && hl === 0x1522) item.passed = 1;
      else item.failures.push(`BC DE HL are ${[bc, de, hl].map((v) => v.toString(16).padStart(4, '0')).join(' ')}`);
    }
    out.push(item);
  }
  return out;
}

// The CPU revision that each model's tests are chosen for, as the suites name it.
const REVISION: Record<'dmg' | 'cgb', string> = { dmg: 'C', cgb: 'C' };
const romsOf = (files: Map<string, Uint8Array>, dir: string): string[] =>
  [...files.keys()].filter((f) => f.startsWith(dir) && /\.gbc?$/.test(f)).sort();

// The AGE tests for a model: a ROM whose name ends in device tokens (such as -dmgC-cgbBC: a device, then the CPU
// revisions) is judged by its pass signature where a token names the model's revision; a ROM without them is
// judged by the screenshot whose name adds such a token.
export function ageTests(files: Map<string, Uint8Array>, model: 'dmg' | 'cgb'): ExitTest[] {
  const devices = model === 'dmg' ? ['dmg'] : ['cgb', 'ncm'];
  const names = (token: string): boolean => {
    const m = /^(dmg|cgb|ncm)([A-E]+)$/.exec(token);
    return m !== null && devices.includes(m[1]) && m[2].includes(REVISION[model]);
  };
  const out: ExitTest[] = [];
  for (const rom of romsOf(files, 'age-test-roms/')) {
    const base = rom.replace(/\.gbc?$/, '');
    const tokens = base.slice(base.lastIndexOf('/') + 1).split('-').filter((t) => /^(dmg|cgb|ncm)[A-E]+$/.test(t));
    if (tokens.length > 0) {
      if (tokens.some(names)) out.push({ rom });
    } else {
      const screenshot = [...files.keys()].find((f) => f.startsWith(`${base}-`) && f.endsWith('.png') && names(f.slice(base.length + 1, -'.png'.length)));
      if (screenshot) out.push({ rom, screenshot });
    }
  }
  return out;
}

// The Mealybug Tearoom Tests for a model: each ROM with a screenshot for the model's revision.
export function mealybugTests(files: Map<string, Uint8Array>, model: 'dmg' | 'cgb'): ExitTest[] {
  const suffix = model === 'dmg' ? '_dmg_blob.png' : `_cgb_${REVISION.cgb.toLowerCase()}.png`;
  return romsOf(files, 'mealybug-tearoom-tests/')
    .map((rom) => ({ rom, screenshot: rom.replace(/\.gbc?$/, suffix) }))
    .filter((t) => files.has(t.screenshot));
}

// SameSuite's APU tests that its README states pass on the model, except those whose name ends in the CPU revisions
// that they are written for (-cgb0, -cgbB: as their comments state, behaviour that CPU CGB C no longer has), when
// those do not include the model's revision.
export function sameSuiteTests(files: Map<string, Uint8Array>, model: 'dmg' | 'cgb'): ExitTest[] {
  const chosen = model === 'dmg'
    ? (f: string) => /^same-suite\/apu\/div_write_trigger(_10)?\.gb$/.test(f)
    : (f: string) => /^same-suite\/apu\/(channel_3\/[^/]+|[^/]+)\.gb$/.test(f);
  const forRevision = (f: string): boolean => {
    const m = /-cgb([0A-E]+)\.gb$/.exec(f);
    return m === null || (model === 'cgb' && m[1].includes(REVISION.cgb));
  };
  return romsOf(files, 'same-suite/apu/').filter((f) => chosen(f) && forRevision(f)).map((rom) => ({ rom }));
}

const suiteCheck = (id: string, model: 'dmg' | 'cgb', choose: (files: Map<string, Uint8Array>, model: 'dmg' | 'cgb') => ExitTest[]): Check => ({
  id,
  machine: model,
  async run(env: CheckEnv): Promise<CheckResult> {
    return { check: id, unit: 'test', items: await exitTests(env, model === 'dmg' ? DMG : CGB, choose(await gbtr(env), model)) };
  },
});

export const dmgAge = suiteCheck('dmg-age-test-roms', 'dmg', ageTests);
export const cgbAge = suiteCheck('cgb-age-test-roms', 'cgb', ageTests);
export const dmgMealybug = suiteCheck('dmg-mealybug-tearoom-tests', 'dmg', mealybugTests);
export const cgbMealybug = suiteCheck('cgb-mealybug-tearoom-tests', 'cgb', mealybugTests);
export const dmgSameSuite = suiteCheck('dmg-samesuite-apu', 'dmg', sameSuiteTests);
export const cgbSameSuite = suiteCheck('cgb-samesuite-apu', 'cgb', sameSuiteTests);

// Tests judged by a screenshot after the time the collection gives, for each model: Hacktix's suites.
export const HACKTIX: Record<'dmg' | 'cgb', ScreenshotTest[]> = {
  dmg: [
    { rom: 'strikethrough/strikethrough.gb', screenshot: 'strikethrough/strikethrough-dmg.png', seconds: 0.5 },
    { rom: 'scribbltests/lycscx/lycscx.gb', screenshot: 'scribbltests/lycscx/lycscx-cgb-dmg.png', seconds: 10 * FRAME / SECOND },
    { rom: 'scribbltests/lycscy/lycscy.gb', screenshot: 'scribbltests/lycscy/lycscy-cgb-dmg.png', seconds: 10 * FRAME / SECOND },
    { rom: 'scribbltests/palettely/palettely.gb', screenshot: 'scribbltests/palettely/palettely-dmg.png', seconds: 10 * FRAME / SECOND },
    { rom: 'scribbltests/scxly/scxly.gb', screenshot: 'scribbltests/scxly/scxly-dmg.png', seconds: 10 * FRAME / SECOND },
    { rom: 'scribbltests/statcount/statcount-auto.gb', screenshot: 'scribbltests/statcount/statcount_auto-cgb-dmg.png', seconds: 4.5 },
  ],
  cgb: [
    { rom: 'bully/bully.gb', screenshot: 'bully/bully.png', seconds: 0.5 },
    { rom: 'strikethrough/strikethrough.gb', screenshot: 'strikethrough/strikethrough-cgb.png', seconds: 0.5 },
    { rom: 'scribbltests/lycscx/lycscx.gb', screenshot: 'scribbltests/lycscx/lycscx-cgb-dmg.png', seconds: 10 * FRAME / SECOND },
    { rom: 'scribbltests/lycscy/lycscy.gb', screenshot: 'scribbltests/lycscy/lycscy-cgb-dmg.png', seconds: 10 * FRAME / SECOND },
    { rom: 'scribbltests/palettely/palettely.gb', screenshot: 'scribbltests/palettely/palettely-cgb.png', seconds: 10 * FRAME / SECOND },
    { rom: 'scribbltests/scxly/scxly.gb', screenshot: 'scribbltests/scxly/scxly-cgb.png', seconds: 10 * FRAME / SECOND },
    { rom: 'scribbltests/statcount/statcount-auto.gb', screenshot: 'scribbltests/statcount/statcount_auto-cgb-dmg.png', seconds: 4.5 },
  ],
};

export const dmgHacktix: Check = {
  id: 'dmg-hacktix',
  machine: 'dmg',
  async run(env: CheckEnv): Promise<CheckResult> {
    return { check: this.id, unit: 'test', items: await screenshotTests(env, DMG, HACKTIX.dmg) };
  },
};

export const cgbHacktix: Check = {
  id: 'cgb-hacktix',
  machine: 'cgb',
  async run(env: CheckEnv): Promise<CheckResult> {
    return { check: this.id, unit: 'test', items: await screenshotTests(env, CGB, HACKTIX.cgb) };
  },
};

// rtc3test's subtests: the buttons that choose each (bits of dmg's `buttons`), its duration, and its screenshot's name.
const RTC3_SETTLE = 30;
const RTC3_HOLD = 5;
const RTC3: { name: string; buttons: number[]; seconds: number }[] = [
  { name: 'basic-tests', buttons: [0x10], seconds: 13 },
  { name: 'range-tests', buttons: [0x08, 0x10], seconds: 8 },
  { name: 'sub-second-writes', buttons: [0x08, 0x08, 0x10], seconds: 26 },
];

export async function rtc3test(env: CheckEnv, model: 'dmg' | 'cgb'): Promise<ItemResult[]> {
  const fresh = await session(env, model === 'dmg' ? DMG : CGB);
  const files = await gbtr(env);
  const out: ItemResult[] = [];
  for (const t of RTC3) {
    const s = fresh();
    s.load('cartridge', files.get('rtc3test/rtc3test.gb')!);
    s.run(RTC3_SETTLE * FRAME);
    for (const b of t.buttons) {
      s.setInput('buttons', BigInt(b));
      s.run(RTC3_HOLD * FRAME);
      s.setInput('buttons', 0n);
      s.run(RTC3_HOLD * FRAME);
    }
    let frame = null;
    for (let k = 0; k < Math.ceil((t.seconds * SECOND) / FRAME); k++) frame = s.run(FRAME).frames.at(-1) ?? frame;
    const screenshot = `rtc3test/rtc3test-${t.name}-${model}.png`;
    const diffs = pixelDiffs(frame, await decodePng(files.get(screenshot)!));
    out.push({ id: `rtc3test ${t.name}`, passed: diffs.length === 0 ? 1 : 0, total: 1, failures: diffs.length === 0 ? [] : [`${diffs.length} pixels differ from ${screenshot}; ${diffs[0]}`] });
  }
  return out;
}

export const dmgRtc3test: Check = {
  id: 'dmg-rtc3test',
  machine: 'dmg',
  async run(env: CheckEnv): Promise<CheckResult> {
    return { check: this.id, unit: 'test', items: await rtc3test(env, 'dmg') };
  },
};

export const cgbRtc3test: Check = {
  id: 'cgb-rtc3test',
  machine: 'cgb',
  async run(env: CheckEnv): Promise<CheckResult> {
    return { check: this.id, unit: 'test', items: await rtc3test(env, 'cgb') };
  },
};

// The ending with which GBMicrotest's tests give their result: LDH (82h),A writes it to 0xFF82, then LD HL,8000h;
// LD (HL),A; INC L; JR -4 shows it in VRAM for ever (the macro test_end2 in the suite's tests/macros.inc; the two
// mbc1 tests end the same way through their own display_a). The README states that a test writes its result to
// 0xFF80-0xFF82 and then shows it on the LCD.
const RESULT_ENDING = [0xe0, 0x82, 0x21, 0x00, 0x80, 0x77, 0x2c, 0x18, 0xfc];

// Whether a program of the suite is one of its tests: it holds the ending that gives a test's result. The suite's
// other programs (screen experiments such as 000-oam_lock and the 800-ppu-latch programs, which leave what they read
// in VRAM, and testbenches such as minimal, temp and audio_testbench) give no result at 0xFF82.
export function isGbmicrotestTest(rom: Uint8Array): boolean {
  for (let i = 0; i + RESULT_ENDING.length <= rom.length; i++) {
    if (RESULT_ENDING.every((b, k) => rom[i + k] === b)) return true;
  }
  return false;
}

// GBMicrotest's tests, each run for the time the collection gives and judged by the byte at 0xFF82.
export async function gbmicrotest(env: CheckEnv, only?: string): Promise<ItemResult[]> {
  const fresh = await session(env, DMG);
  const files = await gbtr(env);
  return romsOf(files, 'gbmicrotest/').filter((rom) => isGbmicrotestTest(files.get(rom)!) && (!only || rom.includes(only))).map((rom) => {
    const s = fresh();
    frameAfter(s, files.get(rom)!, rom.endsWith('/is_if_set_during_ime0.gb') ? Math.ceil((0.4 * SECOND) / FRAME) : 2);
    const hram = (a: number): string => Number(s.machine.memValue(s.machine.memSlot('board.hram'), a - 0xff80)).toString(16).padStart(2, '0');
    const result = hram(0xff82);
    // The tests that end by comparing a value leave it at 0xFF80 and the value they expect at 0xFF81.
    return { id: rom, passed: result === '01' ? 1 : 0, total: 1, failures: result === '01' ? [] : [`0xFF82 is ${result} (0xFF80 is ${hram(0xff80)}, 0xFF81 is ${hram(0xff81)})`] };
  });
}

export const dmgGbmicrotest: Check = {
  id: 'dmg-gbmicrotest',
  machine: 'dmg',
  async run(env: CheckEnv): Promise<CheckResult> {
    return { check: this.id, unit: 'test', items: await gbmicrotest(env) };
  },
};

// The hexadecimal digits as the Gambatte tests draw them, one tile each: a row of the tile is a byte, its leftmost pixel
// the highest bit, 1 where the pixel's colour is not that of the tile's first pixel, which belongs to no digit.
const DIGIT_TILES = [
  '007f41414141417f', '0008080808080808', '007f01017f40407f', '007f01013f01017f',
  '004141417f010101', '007f40407e01017e', '007f40407f41417f', '007f010204081010',
  '003e41413e41413e', '007f41417f01017f', '000822417f414141', '007e41417e41417e',
  '003e41404040413e', '007e41414141417e', '007f40407f40407f', '007f40407f404040',
];
const GAMBATTE_FRAMES = 15;
const BOARD: Record<'dmg' | 'cgb', string> = { dmg: 'dmg08', cgb: 'cgb04c' };

// A Gambatte test for a model, with what it gives on the model: the digits it shows, whether it is heard, or a frame.
export type GambatteTest = { rom: string } & ({ digits: string } | { heard: boolean } | { screenshot: string });

// The Gambatte tests that state a result for the model. A ROM's name states one as _<boards>_out<result>, where
// <boards> is one board or both joined by _ and <result> is hexadecimal digits, audio0 (silent) or audio1 (heard); a
// screenshot's name is its ROM's with _<boards> added.
export function gambatteTests(files: Map<string, Uint8Array>, model: 'dmg' | 'cgb'): GambatteTest[] {
  const stated = new RegExp(`_${BOARD[model]}(?:_cgb04c)?_out(audio[01]|[0-9A-F]+)(?:_|$)`);
  const out: GambatteTest[] = [];
  for (const rom of romsOf(files, 'gambatte/')) {
    const base = rom.replace(/\.gbc?$/, '');
    const result = stated.exec(base)?.[1];
    if (result?.startsWith('audio')) out.push({ rom, heard: result === 'audio1' });
    else if (result) out.push({ rom, digits: result });
    const screenshot = [`${base}_${BOARD[model]}.png`, `${base}_dmg08_cgb04c.png`].find((f) => files.has(f));
    if (screenshot) out.push({ rom, screenshot });
  }
  return out;
}

// The colours of a screenshot of the CGB, from a frame's (each component c of RGB555 as (c << 3) | (c >> 2)), by the
// formulae that the collection's howto states for them.
function gambatteColours(rgba: Uint8Array): Uint8Array {
  const out = new Uint8Array(rgba.length);
  for (let p = 0; p < rgba.length; p += 4) {
    const [r, g, b] = [rgba[p] >> 3, rgba[p + 1] >> 3, rgba[p + 2] >> 3];
    out.set([(r * 13 + g * 2 + b) >> 1, (g * 3 + b) << 1, (r * 3 + g * 2 + b * 11) >> 1, 255], p);
  }
  return out;
}

export async function gambatte(env: CheckEnv, model: 'dmg' | 'cgb', only?: RegExp): Promise<ItemResult[]> {
  const fresh = await session(env, model === 'dmg' ? DMG : CGB, wasm);
  const files = await gbtr(env);
  const out: ItemResult[] = [];
  for (const t of gambatteTests(files, model)) {
    if (only && !only.test(t.rom)) continue;
    const s = fresh();
    s.load('cartridge', files.get(t.rom)!);
    let frame: { rgba: Uint8Array } | null = null;
    let heard = false;
    for (let k = 0; k < GAMBATTE_FRAMES; k++) {
      const run = s.run(FRAME);
      frame = run.frames.at(-1) ?? frame;
      // Whether the speaker moves during the last frame.
      heard = run.audio[0].channels.some((c) => c.some((v) => v !== c[0]));
    }
    const failures: string[] = [];
    if ('heard' in t) {
      if (heard !== t.heard) failures.push(heard ? 'it is heard' : 'it is silent');
    } else if ('screenshot' in t) {
      const shown = frame && model === 'cgb' ? { rgba: gambatteColours(frame.rgba) } : frame;
      const diffs = pixelDiffs(shown, await decodePng(files.get(t.screenshot)!));
      if (diffs.length > 0) failures.push(`${diffs.length} pixels differ from ${t.screenshot}; ${diffs[0]}`);
    } else {
      const shown = [...t.digits].map((_, d) => {
        const at = (x: number, y: number): number => (frame ? new DataView(frame.rgba.buffer, frame.rgba.byteOffset).getUint32((y * 160 + x) * 4) : 0);
        const rows = Array.from({ length: 8 }, (_, y) => Array.from({ length: 8 }, (_, x) => (at(d * 8 + x, y) === at(d * 8, 0) ? 0 : 1)).reduce((a: number, b) => a * 2 + b, 0));
        const digit = DIGIT_TILES.indexOf(rows.map((r) => r.toString(16).padStart(2, '0')).join(''));
        return digit < 0 ? '?' : digit.toString(16).toUpperCase();
      }).join('');
      if (shown !== t.digits) failures.push(`it shows ${shown}, expected ${t.digits}`);
    }
    out.push({ id: 'screenshot' in t ? t.screenshot : t.rom, passed: failures.length === 0 ? 1 : 0, total: 1, failures });
  }
  return out;
}

const gambatteCheck = (model: 'dmg' | 'cgb'): Check => ({
  id: `${model}-gambatte`,
  machine: model,
  async run(env: CheckEnv): Promise<CheckResult> {
    return { check: `${model}-gambatte`, unit: 'test', items: await gambatte(env, model) };
  },
});

export const dmgGambatte = gambatteCheck('dmg');
export const cgbGambatte = gambatteCheck('cgb');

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
