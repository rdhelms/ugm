// Reruns AccuracyCoin (https://github.com/100thCoin/AccuracyCoin, MIT licence, Copyright (c) 2025 Chris Siebert)
// on machines/nes: a collection of NES hardware tests on one NROM cartridge, designed for an NTSC console
// (RP2A03G, RP2C02G). The program is fetched at a fixed revision and never committed.
//
// The check presses Start on the program's menu, which runs every test, and reads each test's result byte: bits
// 1..0 are 0 not run, 1 pass, 2 fail, 3 running; bits 7..2 are the error code. The tests are the entries of the
// menu's tables (lines "table" or "tblf1"/"tblf2" naming a result_<name> byte from $0400) in the program's own
// source; the five entries that only draw the power-on state are not tests and are not counted. The unit of the result is
// the test.
//
// It runs on the compiled tier, which test/nes.test.ts and test/compiled.test.ts check against the reference
// interpreter; on the reference interpreter the run would take hours.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import type { Design } from '../src/ir.ts';
import { compiled } from '../src/compile.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';

export const REVISION = 'fa5e13463e497626cc3c460662f9d56a08d75603';
const BASE = `https://raw.githubusercontent.com/100thCoin/AccuracyCoin/${REVISION}`;
export const NES_FILES = [
  'machines/ay38910/ay38910.ugm',
  'machines/mos6502/mos6502.ugm',
  'machines/nes/apu.ugm',
  'machines/nes/board-sound.ugm',
  'machines/nes/boards.ugm',
  'machines/nes/cartridge.ugm',
  'machines/nes/mmc5.ugm',
  'machines/nes/nes.ugm',
  'machines/nes/palette.ugm',
  'machines/nes/rp2a03.ugm',
  'machines/nes/rp2c02.ugm',
  'machines/nes/serial-eeprom.ugm',
];
const FRAME_TICKS = 341 * 262;
const START = 8; // the Start button's bit in pad1
const MOST_FRAMES = 60 * 120; // two minutes of the console's time

export type Test = { name: string; at: number };

// The tests of the menu, in menu order, with the address of each result byte.
export function tests(source: string): Test[] {
  const at = new Map<string, number>();
  for (const m of source.matchAll(/^result_(\w+)\s*=\s*\$([0-9A-Fa-f]+)/gm)) at.set(m[1], parseInt(m[2], 16));
  const out: Test[] = [];
  for (const m of source.matchAll(/^\s*(?:table|tblf\d)\s.*?\bresult_(\w+)/gm)) {
    const a = at.get(m[1]);
    if (a === undefined) throw new Error(`AccuracyCoin: no address for result_${m[1]}`);
    // The entries that only draw the power-on state share one byte in page 3 and are not tests.
    if (a >= 0x400 && !out.some((t) => t.name === m[1])) out.push({ name: m[1], at: a });
  }
  return out;
}

export async function nesDesign(env: CheckEnv): Promise<Design> {
  return elaborate(await Promise.all(NES_FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'nes');
}

export type Progress = (frames: number, results: ItemResult[]) => void;

// Runs every test of AccuracyCoin and returns one item per test.
export async function runAccuracyCoin(env: CheckEnv, progress?: Progress): Promise<ItemResult[]> {
  const rom = await env.fetch(`${BASE}/AccuracyCoin.nes`);
  const list = tests(new TextDecoder().decode(await env.fetch(`${BASE}/AccuracyCoin.asm`)));
  const s = new Session(await nesDesign(env), compiled);
  s.load('cartridge', rom);
  const ram = s.machine.memSlot('ram');
  const frames = (n: number) => s.run(n * FRAME_TICKS);
  const items = (): ItemResult[] =>
    list.map((t) => {
      const v = Number(s.machine.memValue(ram, t.at & 0x7ff));
      const state = v & 3;
      const failures = state === 1 ? [] : [state === 2 ? `error code ${v >> 2}` : state === 3 ? 'still running' : 'not run'];
      return { id: t.name, passed: state === 1 ? 1 : 0, total: 1, failures };
    });
  frames(60); // the program checks the power-on state and synchronises with the PPU and the DMC before its menu
  s.setInput('pad1', BigInt(START));
  frames(2);
  s.setInput('pad1', 0n);
  let ran = 62;
  for (;;) {
    frames(60);
    ran += 60;
    const r = items();
    progress?.(ran, r);
    const settled = r.every((i) => i.failures.length === 0 || i.failures[0].startsWith('error'));
    if (settled || ran >= MOST_FRAMES) return r;
  }
}

export const accuracyCoin: Check = {
  id: 'accuracycoin',
  machine: 'nes',
  async run(env: CheckEnv): Promise<CheckResult> {
    return { check: this.id, unit: 'test', items: await runAccuracyCoin(env) };
  },
};
