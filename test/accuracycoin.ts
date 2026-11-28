// AccuracyCoin (https://github.com/100thCoin/AccuracyCoin, MIT licence, Copyright (c) 2025 Chris Siebert): a
// collection of NES hardware tests on one NROM cartridge, written and checked on an NTSC console. It is fetched at
// test time into .cache and never committed.
//
// The program stores each test's result in one byte from $0400 (a few in page 3): bits 1..0 are 0 not run, 1 pass,
// 2 fail, 3 running; bits 7..2 are the error code; $FF means skipped. The names of the result bytes come from the
// program's own source (lines "result_<name> = $<address>").
//
// Run directly (node --use-env-proxy test/accuracycoin.ts) to run every test, as pressing Start on the menu does,
// and print each result; this takes hours on the reference interpreter.

import { readFileSync } from 'node:fs';
import { Session, type Design } from '../src/index.ts';
import { cached } from './corpus.ts';
import { design } from './load.ts';

export const COMMIT = 'fa5e13463e497626cc3c460662f9d56a08d75603';
const BASE = `https://raw.githubusercontent.com/100thCoin/AccuracyCoin/${COMMIT}`;
const ROM_SHA256 = '76081aeafa8e0df857eb7cace90a826cb562282aabed3b42123d5b8bd9a9d622';

export async function rom(): Promise<Uint8Array> {
  const bytes = new Uint8Array(readFileSync(await cached(`${BASE}/AccuracyCoin.nes`, `accuracycoin/${COMMIT}/AccuracyCoin.nes`)));
  const digest = Buffer.from(await crypto.subtle.digest('SHA-256', bytes)).toString('hex');
  if (digest !== ROM_SHA256) throw new Error(`AccuracyCoin.nes has SHA-256 ${digest}, expected ${ROM_SHA256}`);
  return bytes;
}

// Result byte address -> test name.
export async function resultNames(): Promise<Map<number, string>> {
  const source = readFileSync(await cached(`${BASE}/AccuracyCoin.asm`, `accuracycoin/${COMMIT}/AccuracyCoin.asm`), 'utf8');
  const names = new Map<number, string>();
  for (const m of source.matchAll(/^result_(\w+)\s*=\s*\$([0-9A-Fa-f]+)/gm)) {
    const at = parseInt(m[2], 16);
    if (at >= 0x300 && at < 0x500) names.set(at, m[1]);
  }
  return names;
}

export const FRAME_TICKS = 341 * 262;

export type Result = { name: string; at: number; value: number; verdict: 'not run' | 'pass' | 'fail' | 'running' | 'skipped'; code: number };

export function verdict(value: number): Result['verdict'] {
  if (value === 0xff) return 'skipped';
  return (['not run', 'pass', 'fail', 'running'] as const)[value & 3];
}

export class AccuracyCoin {
  readonly s: Session;
  constructor(file: Uint8Array, d: Design = design('nes', 'machines/mos6502', 'machines/nes')) {
    this.s = new Session(d);
    this.s.load('cartridge', file);
  }

  frames(n: number): void {
    this.s.run(n * FRAME_TICKS);
  }

  // Holds the buttons for `hold` frames, then releases them for `after` frames.
  press(buttons: number, hold = 2, after = 4): void {
    this.s.setInput('pad1', BigInt(buttons));
    this.frames(hold);
    this.s.setInput('pad1', 0n);
    this.frames(after);
  }

  ram(at: number): number {
    return Number(this.s.machine.mems[this.s.machine.memSlot('ram')][at & 0x7ff]);
  }

  results(names: Map<number, string>): Result[] {
    return [...names].map(([at, name]) => {
      const value = this.ram(at);
      return { name, at, value, verdict: verdict(value), code: value >> 2 };
    });
  }
}

export const BUTTON = { A: 1, B: 2, Select: 4, Start: 8, Up: 16, Down: 32, Left: 64, Right: 128 };

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const names = await resultNames();
  const ac = new AccuracyCoin(await rom());
  const started = Date.now();
  ac.frames(30);
  ac.press(BUTTON.Start);
  let frames = 36;
  for (;;) {
    ac.frames(60);
    frames += 60;
    const r = ac.results(names);
    const count = (v: Result['verdict']) => r.filter((x) => x.verdict === v).length;
    console.log(`${frames} frames, ${Math.round((Date.now() - started) / 1000)} s: ${count('pass')} pass, ${count('fail')} fail, ${count('running')} running, ${count('not run')} not run, ${count('skipped')} skipped`);
    if (count('not run') + count('running') === 0 || frames > 60 * 60 * 5) {
      for (const x of r) console.log(`${x.verdict.padEnd(8)} ${x.verdict === 'fail' ? String(x.code).padStart(3) : '   '} $${x.at.toString(16)} ${x.name}`);
      break;
    }
  }
}
