// The whole Atari 2600 (machines/atari2600, root atari2600: its 6507, TIA, RIOT and a 4 KiB cartridge) against the pin
// traces that tia-fpga recorded from Sim2600 (checks/tia-sim2600.ts says what they are), each running one of
// tia-fpga's own test cartridges. Where checks/tia-sim2600.ts gives the TIA alone the inputs each record gives the die,
// here the console makes them itself: its 6507 runs the cartridge and the TIA makes the console's clocks, and the
// check compares the pins the die drives.
//
// The cartridges are built by tia-fpga's own script (sim/roms/make.py --roms-only, at REVISION in checks/tia-sim2600.ts)
// on the host that runs the check, and are read as a person's own files are, named by their SHA-256: they are never
// stored in this repository, and a host that holds none judges the claim by the check's recorded run (runs.json).
//
// Alignment: the console starts at power-on, as the trace does, but neither the die's state at power-on nor the
// console's reset takes the same number of half clocks, so each run is aligned by the cartridge's own writes to the TIA.
// A write is the first record of a TIA write strobe (CS0 and CS3 low, R/W low). The k-th write of the trace is its first
// after record WARM; the console's k-th write starts OFFSET half clocks later than the trace's record of it shows (a
// record shows the bus after the 6507 has moved it: sim/README.md, "Which clock the TIA sees"). The addresses of the
// first k writes must be the same on both (their data is not compared: a strobe's data is no input). Records are scored
// from the trace's k-th write to its end; the console's tick for record r is r plus the difference.
//
// The units are each pin of each trace (such as "players lum"), as in checks/tia-sim2600.ts: a unit passes when the pin
// matches at every scored record of its trace.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { compiled } from '../src/compile.ts';
import type { Check, CheckEnv, CheckResult, ItemResult, OwnFile } from '../src/evidence.ts';
import { NAMES, PINS, REVISION, parseTrace } from './tia-sim2600.ts';

const TRACES = `https://raw.githubusercontent.com/lrrosa/tia-fpga/${REVISION}/sim/traces/phi2`;
export const FILES = ['machines/atari2600/atari2600.ugm', 'machines/mos6532/mos6532.ugm', 'machines/tia/tia.ugm', 'machines/mos6502/bench.ugm', 'machines/mos6502/isa.ugm', 'machines/mos6502/link.ugm', 'machines/mos6502/mos6502.ugm', 'machines/dpc/dpc.ugm'];
const WARM = 2000;
const OFFSET = -3;

// tia-fpga's test cartridges, as its sim/roms/make.py --roms-only builds them at REVISION.
export const CARTRIDGES: Record<string, string> = {
  audio: '61e28022be47cbe2a4ec309e061d951e2e4e761985a3f564ae9e2b32cb76ea19',
  audio_modes: '6bad8decc4e7cd95f91683e2fec0d2795e6fc04c396d06f5ff4463c9a18da857',
  ball: 'a6dbe12a391b1b3807bf71331d57f3a22a3022f7c7af2709790e5b465edb60c6',
  collisions: 'da83487f25d85cbc062a0121a52af9d2596a85e4f3435a61e1e51baebcdfe9c4',
  hmove: 'eac6b412aadec44d5ee474a0a2b1696626c31641a9fe2bc0f52620f1ac076bdc',
  missiles: '382a9bcf80876a98dc5f8c0ba9e6021c3c9eb09ad3893c89ccf2896cda9871a7',
  players: '56de80080a00957305f1b49ec59bfe931c0c663f2b6f8790882c98e43c622252',
  playfield: '7a4d4e884e31bdd50ad203aa196c02eab635ecd99658cb8d5446be007464dc6f',
  resets_hblank: '93a4b01006cceb8a63bac415c5a3039e9c959dff45ce2dec7f08e3c3050d1df2',
  vdel: '6eba385bd2971c2fab9fe695459920607040b8f7d00a99f6533afd9133e61425',
  vertical: '69b2cfd79481811c865304aa3b16b681675c92a1d5ecd889d2ff81cb9c5ac477',
};
const cartridge = (name: string): OwnFile => ({ name: `${name}.bin`, bytes: 4096, sha256: CARTRIDGES[name] });

// The first record of each write strobe: its record (or tick) and its address.
function writes(selected: (i: number) => boolean, count: number, address: (i: number) => number): [number, number][] {
  const out: [number, number][] = [];
  let before = false;
  for (let i = 0; i < count; i++) {
    const now = selected(i);
    if (now && !before) out.push([i, address(i)]);
    before = now;
  }
  return out;
}

function compare(design: ReturnType<typeof elaborate>, name: string, rom: Uint8Array, records: Uint8Array[]): ItemResult[] {
  const fail = (why: string): ItemResult[] => PINS.map((p) => ({ id: `${name} ${p}`, passed: 0, total: 1, failures: [why] }));
  const traced = writes((i) => records[i][3] === 0 && records[i][4] === 0 && records[i][2] === 0, records.length, (i) => records[i][5] & 0x3F);
  const k = traced.findIndex(([r]) => r > WARM);
  if (k < 0) return fail('the trace has no write after its warm-up');
  // The console's pins after each tick, and its writes, for as many ticks as the trace has records and a margin.
  const s = new Session(design, compiled);
  s.load('cartridge', rom);
  const m = s.machine;
  const v = (n: string): number => Number(m.signal(n));
  const ticks = records.length + 4 * WARM;
  const pins = PINS.map(() => new Uint8Array(ticks));
  const sel = new Uint8Array(ticks);
  const addr = new Uint8Array(ticks);
  for (let t = 0; t < ticks; t++) {
    m.settle();
    sel[t] = v('video.cs') === 1 && v('video.rw') === 0 ? 1 : 0;
    addr[t] = v('video.addr');
    s.run(1);
    m.settle();
    const drive = v('video.db_drive');
    const out = v('video.db_out');
    const pair = (bit: number): number => ((drive >> bit) & 1) === 0 ? 0 : ((out >> bit) & 1) === 1 ? 2 : 1;
    const got = [v('video.phi0'), v('video.rdy_pull'), v('video.sync_pull'), v('video.lum'), v('video.col'), v('video.blk_pull'), v('video.aud0'), v('video.aud1'), (pair(1) << 2) | pair(0)];
    got.forEach((x, p) => { pins[p][t] = x; });
  }
  const made = writes((t) => sel[t] === 1, ticks, (t) => addr[t]);
  if (made.length <= k) return fail(`the console makes ${made.length} writes, the trace ${k + 1} by its first scored record`);
  for (let j = 0; j <= k; j++) if (made[j][1] !== traced[j][1]) return fail(`write ${j} is to ${made[j][1].toString(16)}, the trace's to ${traced[j][1].toString(16)}`);
  const shift = made[k][0] - traced[k][0] + OFFSET;
  const start = traced[k][0];
  return PINS.map((p, n) => {
    let passed = 0;
    const failures: string[] = [];
    for (let r = start; r < records.length; r++) {
      const t = r + shift;
      const want = records[r][8 + n];
      if (t >= 0 && t < ticks && pins[n][t] === want) passed++;
      else if (failures.length < 3) failures.push(`record ${r}: ${t >= 0 && t < ticks ? pins[n][t].toString(16) : 'none'}, the die ${want.toString(16)}`);
    }
    return { id: `${name} ${p}`, passed, total: records.length - start, failures };
  });
}

export const atari2600Sim2600: Check = {
  id: 'atari2600-sim2600',
  machine: 'atari2600',
  own: NAMES.map(cartridge),
  async run(env: CheckEnv): Promise<CheckResult> {
    const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'atari2600');
    const items: ItemResult[] = [];
    for (const name of NAMES) {
      const rom = await env.own(cartridge(name));
      if (!rom) throw new Error(`tia-fpga's cartridge ${name}.bin is not held`);
      const records = parseTrace(new TextDecoder().decode(await env.fetch(`${TRACES}/${name}.trace`)));
      items.push(...compare(design, name, rom, records));
    }
    return { check: this.id, unit: 'pin', items };
  },
};
