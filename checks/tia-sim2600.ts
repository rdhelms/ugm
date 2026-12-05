// Replays the pin traces of the TIA that the tia-fpga project recorded from Sim2600 on the TIA (machines/tia, root
// tia) on the compiled tier, and compares every pin the chip drives at every half colour clock.
//
// Sim2600 (https://github.com/gregjames/Sim2600) simulates the 6507 and the TIA transistor by transistor, from the
// netlists that the Visual 6502 project extracted from photographs of their dies (the TIA's is the 10444D). tia-fpga
// (https://github.com/lrrosa/tia-fpga, CERN-OHL-S-2.0) ran its own test cartridges on it and recorded, every half
// colour clock, what was on the TIA's pins: what the console drove in and what the die drove out. Its traces in
// sim/traces/phi2/ are those recorded with the TIA's CLK2 pin wired to the 6507's Φ2, as the console wires it. They
// are fetched at test time at a fixed revision and never committed.
//
// A record is one half colour clock: `clk0 clk2 rw cs0 cs3 ab db inpt` driven in, then `ph0 rdy_low sync_low lum col
// blk_low au0 au1 dbdrv` driven out (in hexadecimal; dbdrv is DB7 driven high, DB7 driven low, DB6 driven high, DB6
// driven low, from bit 3 down). For each record the check sets the description's inputs (`clk` the colour clock's
// level, `phi2`, `rw`, `cs` 1 while CS0 and CS3 are both low, `addr`, `din`, `inpt`), runs one tick, and compares
// its outputs with the record's. Records are scored from the 2000th, and from the first change of the die's BLK pad
// after it: a trace starts at power-on, in the 6507's reset sequence, before the cartridge's first writes (which
// include RSYNC) have set the die's horizontal phase.
//
// The units are each pin of each trace (such as "players lum"): a unit passes when the pin matches at every scored
// record of its trace; each scored record is one case.

import { elaborate, type Source } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { compiled } from '../src/compile.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';

export const REVISION = '7bcd84ebf4715e6a1538d4c6c6b379594b03ba70';
const TRACES = `https://raw.githubusercontent.com/lrrosa/tia-fpga/${REVISION}/sim/traces/phi2`;
export const NAMES = ['playfield', 'players', 'missiles', 'ball', 'collisions', 'hmove', 'resets_hblank', 'vdel', 'vertical', 'audio', 'audio_modes'];
export const FILES = ['machines/tia/tia.ugm'];
const WARM = 2000;

export const PINS = ['ph0', 'rdy_low', 'sync_low', 'lum', 'col', 'blk_low', 'au0', 'au1', 'dbdrv'] as const;
export type Pin = (typeof PINS)[number];

// One trace's records, field by field (17 numbers each).
export function parseTrace(text: string): Uint8Array[] {
  const out: Uint8Array[] = [];
  for (const line of text.split('\n')) {
    if (line === '' || line.startsWith('#')) continue;
    const f = line.trim().split(/\s+/);
    if (f.length !== 17) throw new Error(`a trace record of ${f.length} fields: "${line}"`);
    out.push(Uint8Array.from(f.map((x) => parseInt(x, 16))));
  }
  return out;
}

// What the description drives, in the trace's terms, after the tick of a record.
export function outputs(s: Session): Record<Pin, number> {
  const m = s.machine;
  m.settle();
  const v = (n: string): number => Number(m.signal(n));
  const drive = v('db_drive');
  const out = v('db_out');
  const pair = (bit: number): number => ((drive >> bit) & 1) === 0 ? 0 : ((out >> bit) & 1) === 1 ? 2 : 1;
  return {
    ph0: v('phi0'), rdy_low: v('rdy_pull'), sync_low: v('sync_pull'), lum: v('lum'), col: v('col'), blk_low: v('blk_pull'),
    au0: v('aud0'), au1: v('aud1'), dbdrv: (pair(1) << 2) | pair(0),
  };
}

export function session(sources: Source[]): Session {
  return new Session(elaborate(sources, 'tia'), compiled);
}

// Sets a record's inputs and runs its tick.
export function step(s: Session, r: Uint8Array): void {
  s.setInput('clk', BigInt(r[0]));
  s.setInput('phi2', BigInt(r[1]));
  s.setInput('rw', BigInt(r[2]));
  s.setInput('cs', r[3] === 0 && r[4] === 0 ? 1n : 0n);
  s.setInput('addr', BigInt(r[5] & 0x3f));
  s.setInput('din', BigInt(r[6]));
  s.setInput('inpt', BigInt(r[7] & 0x3f));
  s.run(1);
}

// The first scored record of a trace.
export function firstScored(records: Uint8Array[]): number {
  for (let i = WARM + 1; i < records.length; i++) if (records[i][13] !== records[i - 1][13]) return i;
  return records.length;
}

export function replay(sources: Source[], name: string, records: Uint8Array[]): ItemResult[] {
  const s = session(sources);
  const start = firstScored(records);
  const passed = new Map<Pin, number>(PINS.map((p) => [p, 0]));
  const failures = new Map<Pin, string[]>(PINS.map((p) => [p, []]));
  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    step(s, r);
    if (i < start) continue;
    const got = outputs(s);
    PINS.forEach((p, k) => {
      const want = r[8 + k];
      if (got[p] === want) passed.set(p, passed.get(p)! + 1);
      else if (failures.get(p)!.length < 3) failures.get(p)!.push(`record ${i}: ${got[p].toString(16)}, the die ${want.toString(16)}`);
    });
  }
  const total = Math.max(0, records.length - start);
  return PINS.map((p) => ({ id: `${name} ${p}`, passed: passed.get(p)!, total, failures: failures.get(p)! }));
}

export const tiaSim2600: Check = {
  id: 'tia-sim2600',
  machine: 'tia',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const items: ItemResult[] = [];
    for (const name of NAMES) {
      const records = parseTrace(new TextDecoder().decode(await env.fetch(`${TRACES}/${name}.trace`)));
      items.push(...replay(sources, name, records));
    }
    return { check: this.id, unit: 'pin', items };
  },
};
