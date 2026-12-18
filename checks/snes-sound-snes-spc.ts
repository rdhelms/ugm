// The SNES's sound unit (machines/snes, snes_sound) against the whole sound unit of blargg's snes_spc 0.9.0
// (https://github.com/blarggs-audio-libraries/snes_spc, SNES_SPC.cpp with its SPC700 and S-DSP, LGPL-2.1).
// The corpus is UGM's own: in each run the main processor's side uploads a program of UGM's own through UGM's loader
// (by the boot ROM's protocol, as fullsnes gives it) and starts it, and the program plays sound by the timers. Each run
// has the SHA-256 of what snes_spc's unit gives for it at revision SNES_SPC_REVISION, driven by
// test/snes-sound-oracle.cpp: every sample, the RAM at the end, and the bytes at the ports. test/snes-sound.test.ts
// compiles snes_spc at that revision (fetched at test time, never stored here) and requires that it gives exactly these
// hashes. The check runs each run on the WebAssembly tier and requires the same bytes. The unit of the result is one
// run.

import { elaborate } from '../src/elaborate.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { Executor, Tier } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';

export { SNES_SPC_REVISION } from './sdsp-snes-spc.ts';
export const FILES = ['machines/snes/sound.ugm', 'machines/spc700/spc700.ugm', 'machines/sdsp/sdsp.ugm'];

// A run, from the main processor's side: a byte written to a port (which takes one clock), a wait until the byte that
// the SPC700 has written to a port is a value, or a wait until a clock (counted from power-on).
export type Command = ['w', number, number] | ['u', number, number] | ['t', number];

// The main processor's side of the boot ROM's protocol (fullsnes, "Uploader"): each block to its address, then, at
// clock `start`, a jump to `entry`.
function upload(blocks: [number, number[]][], entry: number, start: number): Command[] {
  const out: Command[] = [['u', 0, 0xAA], ['u', 1, 0xBB]];
  let kick = 0xCC;
  for (const [at, bytes] of blocks) {
    out.push(['w', 2, at & 0xFF], ['w', 3, at >> 8], ['w', 1, 1], ['w', 0, kick], ['u', 0, kick]);
    bytes.forEach((b, i) => out.push(['w', 1, b], ['w', 0, i & 0xFF], ['u', 0, i & 0xFF]));
    kick = ((bytes.length + 2) & 0xFF) | 1;
  }
  out.push(['t', start], ['w', 2, entry & 0xFF], ['w', 3, entry >> 8], ['w', 1, 0], ['w', 0, kick], ['u', 0, kick]);
  return out;
}

// UGM's test program, at 0x0200: it writes the S-DSP registers listed at 0x0300 (register, value; 0xFF ends the list),
// starts timer 0 with target `beat`, and at each count of timer 0 increments 0x10, shows it at port 0, sets voice 0's
// pitch's low byte to it, and keys on voices 0 and 1 at each eighth count.
export const program = (beat: number): number[] => [
  0xCD, 0x00,       // 0200 MOV X,#$00
  0xF5, 0x00, 0x03, // 0202 MOV A,!$0300+X
  0x68, 0xFF,       // 0205 CMP A,#$FF
  0xF0, 0x0B,       // 0207 BEQ $0214
  0xC4, 0xF2,       // 0209 MOV $F2,A
  0x3D,             // 020B INC X
  0xF5, 0x00, 0x03, // 020C MOV A,!$0300+X
  0xC4, 0xF3,       // 020F MOV $F3,A
  0x3D,             // 0211 INC X
  0x2F, 0xEE,       // 0212 BRA $0202
  0x8F, beat, 0xFA, // 0214 MOV $FA,#beat
  0x8F, 0x01, 0xF1, // 0217 MOV $F1,#$01
  0xEB, 0xFD,       // 021A MOV Y,$FD
  0xF0, 0xFC,       // 021C BEQ $021A
  0xAB, 0x10,       // 021E INC $10
  0xE4, 0x10,       // 0220 MOV A,$10
  0xC4, 0xF4,       // 0222 MOV $F4,A
  0x8F, 0x02, 0xF2, // 0224 MOV $F2,#$02
  0xC4, 0xF3,       // 0227 MOV $F3,A
  0x28, 0x07,       // 0229 AND A,#$07
  0xD0, 0xED,       // 022B BNE $021A
  0x8F, 0x4C, 0xF2, // 022D MOV $F2,#$4C
  0x8F, 0x03, 0xF3, // 0230 MOV $F3,#$03
  0x2F, 0xE5,       // 0233 BRA $021A
];

// UGM's second test program, at 0x0200: the same setup, then all three timers (targets 8, 3, 64) and voices 0 and 1
// keyed on; then it keeps at port 1 a running sum of timers 1 and 2, at port 2 voice 0's ENVX (read through DSPADDR
// 0x88), at port 3 voice 0's OUTX; at each count of timer 0 it increments 0x12 and shows it at port 0 and at 0xF8, and
// at each 32nd count it stops timer 0, clears the bytes from the main processor, starts timer 0 again and writes DIR
// again. What it writes to RAM and to the S-DSP after its start does not depend on the clock at which it reads a
// timer, so its results do not depend on the clock within an instruction at which a model makes the read.
const probe = (): number[] => [
  ...program(0).slice(0, 20),
  0x8F, 0x08, 0xFA, // 0214 MOV $FA,#$08
  0x8F, 0x03, 0xFB, // 0217 MOV $FB,#$03
  0x8F, 0x40, 0xFC, // 021A MOV $FC,#$40
  0x8F, 0x07, 0xF1, // 021D MOV $F1,#$07
  0x8F, 0x4C, 0xF2, // 0220 MOV $F2,#$4C
  0x8F, 0x03, 0xF3, // 0223 MOV $F3,#$03
  0xE4, 0xFE,       // 0226 MOV A,$FE
  0x60,             // 0228 CLRC
  0x84, 0xFF,       // 0229 ADC A,$FF
  0x84, 0x11,       // 022B ADC A,$11
  0xC4, 0x11,       // 022D MOV $11,A
  0xC4, 0xF5,       // 022F MOV $F5,A
  0x8F, 0x88, 0xF2, // 0231 MOV $F2,#$88
  0xE4, 0xF3,       // 0234 MOV A,$F3
  0xC4, 0xF6,       // 0236 MOV $F6,A
  0x8F, 0x09, 0xF2, // 0238 MOV $F2,#$09
  0xE4, 0xF3,       // 023B MOV A,$F3
  0xC4, 0xF7,       // 023D MOV $F7,A
  0xE4, 0xFD,       // 023F MOV A,$FD
  0xF0, 0xE3,       // 0241 BEQ $0226
  0xAB, 0x12,       // 0243 INC $12
  0xE4, 0x12,       // 0245 MOV A,$12
  0xC4, 0xF4,       // 0247 MOV $F4,A
  0xC4, 0xF8,       // 0249 MOV $F8,A
  0x28, 0x1F,       // 024B AND A,#$1F
  0xD0, 0xD7,       // 024D BNE $0226
  0x8F, 0x36, 0xF1, // 024F MOV $F1,#$36
  0x8F, 0x07, 0xF1, // 0252 MOV $F1,#$07
  0x8F, 0x5D, 0xF2, // 0255 MOV $F2,#$5D
  0x8F, 0x04, 0xF3, // 0258 MOV $F3,#$04
  0x2F, 0xC9,       // 025B BRA $0226
];

// The S-DSP's registers for the program: the sample table at 0x0400, two voices, the echo at 0x8000.
export const registers = (echo: boolean): number[] => [
  0x5D, 0x04, 0x6C, 0x20, 0x0C, 0x7F, 0x1C, 0x7F,
  0x00, 0x60, 0x01, 0x40, 0x03, 0x10, 0x04, 0x00, 0x05, 0x8F, 0x06, 0xE0,
  0x10, 0x30, 0x11, 0x70, 0x12, 0x00, 0x13, 0x08, 0x14, 0x00, 0x15, 0x00, 0x17, 0x7F,
  ...(echo ? [0x4D, 0x02, 0x6D, 0x80, 0x7D, 0x02, 0x0D, 0x40, 0x2C, 0x30, 0x3C, 0x30, 0x0F, 0x7F, 0x6C, 0x00] : []),
  0xFF,
];
const wave = (k: number) => Array.from({ length: 8 }, (_, i) => {
  const s = (n: number) => Math.round(7.4 * Math.sin((2 * Math.PI * (n + 16 * k)) / 32)) & 15;
  return (s(2 * i) << 4) | s(2 * i + 1);
});
export const BRR = [0xC0, ...wave(0), 0xC3, ...wave(1)];
export const DIRECTORY = [0x00, 0x05, 0x00, 0x05];

const run = (code: number[], echo: boolean, start: number, end: number): Command[] =>
  [...upload([[0x0200, code], [0x0300, registers(echo)], [0x0400, DIRECTORY], [0x0500, BRR]], 0x0200, start), ['t', end]];

export const RUNS: [string, Command[]][] = [
  ['the first program, two voices keyed on by timer 0 at 1000 Hz', run(program(8), false, 20000, 400000)],
  ['the first program, two voices keyed on by timer 0 at 250 Hz, with echo', run(program(32), true, 20000, 1200000)],
  ['the second program: the three timers, reads of the S-DSP\'s registers, CONTROL\'s clears, with echo', run(probe(), true, 20013, 600000)],
  ['the second program, started at another phase of the timers and the S-DSP, without echo', run(probe(), false, 23111, 300000)],
];

// The SHA-256 of snes_spc's bytes for each run, in the order of RUNS.
export const SNES_SPC_HEARD: string[] = [
  "a930bf29a858f1990f7121e8ea44853961c30d6cc66b12069355fcaa1b9879e1",
  "39f83a3fb6314d66a2bf2c445a8d3bcd6adca6ab9eae94407a4694a6fc1867b0",
  "22ac93878edf9661835cf11a985a31a0b429a2a2f32e70a3f8cc04a8f31e3d4c",
  "6cd9a29e5aa4523e7490014d320875a0cced27bf718ebb0f2a2636019c428db3",
];

// What the sound unit (the root snes_sound) gives for a run, in the bytes test/snes-sound-oracle.cpp writes.
export function heard(machine: Executor, commands: Command[]): Uint8Array {
  const ram = machine.memSlot('aram');
  const toMain = machine.memSlot('to_main');
  const left = machine.regSlot('dsp.out_left');
  const right = machine.regSlot('dsp.out_right');
  const samples: number[] = [];
  let clock = 0;
  const step = () => {
    machine.run(1, [], () => false);
    if (clock % 32 === 27) samples.push(Number(machine.regValue(left)), Number(machine.regValue(right)));
    clock++;
  };
  for (const c of commands) {
    if (c[0] === 'w') {
      machine.setInput('port', BigInt(c[1]));
      machine.setInput('port_din', BigInt(c[2]));
      machine.setInput('port_wr', 1n);
      step();
      machine.setInput('port_wr', 0n);
    } else if (c[0] === 'u') {
      while (Number(machine.memValue(toMain, c[1])) !== c[2]) step();
    } else {
      while (clock < c[1]) step();
    }
  }
  const out: number[] = [];
  for (const s of samples) out.push(s & 0xFF, s >> 8);
  const all = new Uint32Array(0x10000);
  machine.copyMemory(ram, all);
  for (const b of all) out.push(b);
  for (let p = 0; p < 4; p++) out.push(Number(machine.memValue(toMain, p)));
  return Uint8Array.from(out);
}

// The commands of a run as test/snes-sound-oracle.cpp reads them.
export function oracleInput(commands: Command[]): string {
  return commands.map((c) => `${c[0]} ${c.slice(1).map((n) => n.toString(16)).join(' ')}`).join('\n') + '\n';
}

export function snesSoundSnesSpc(id: string, tier?: Tier): Check {
  return {
    id,
    machine: 'snes',
    async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
      const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'snes_sound');
      const make = tier ?? wasm;
      const items: ItemResult[] = [];
      RUNS.forEach(([name, commands], k) => {
        if (units && !units.includes(name)) return;
        const got = sha256(heard(make(design), commands));
        const ok = got === SNES_SPC_HEARD[k];
        items.push({ id: name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : [`SHA-256 ${got}; snes_spc's ${SNES_SPC_HEARD[k]}`] });
      });
      return { check: id, unit: 'run', items };
    },
  };
}

export const snesSoundSnesSpcWasm = snesSoundSnesSpc('snes-sound-snes-spc', wasm);
