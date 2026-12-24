// The PlayStation's pads and memory cards (machines/playstation/pads.ugm) at its serial port (serial.ugm), against those of
// the emulator ares (https://github.com/ares-emulator/ares, ISC).
// The corpus is UGM's own: the runs below, each of bytes that the program sends to a socket, among changes of the pads'
// buttons and sticks and spans of time. Each has the SHA-256 of what ares gives for it at revision ARES_REVISION, driven by
// test/psx-sockets-ares-oracle.cpp: each byte that comes back, and the clocks from then to the acknowledgement.
// test/psx-sockets.test.ts builds ares at that revision (fetched at test time, never stored here) and requires that it
// gives exactly these hashes. The check runs each run on the WebAssembly tier and requires the same bytes and clocks. The
// unit of the result is one run.

import { elaborate } from '../src/elaborate.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';

export const ARES_REVISION = '99a40a48677075c4b6b120ef69c656fe48fbed98';
const FILES = ['machines/playstation/serial.ugm', 'machines/playstation/pads.ugm'];

// say: bytes to a socket (0 or 1), which stays selected; off: no socket is selected; hold: a pad's buttons (pads.ugm, `held`)
// and the sides to which its sticks lean, left x, left y, right x, right y, each -1 or 1; wait: clocks that pass.
export type Step = ['say', number, ...number[]] | ['off'] | ['hold', number, number, number, number, number, number] | ['wait', number];

const [SELECT, L3, R3, START, UP, RIGHT, DOWN, LEFT] = [0, 1, 2, 3, 4, 5, 6, 7].map((b) => 1 << b);
const [L2, R2, L1, R1, TRIANGLE, CIRCLE, CROSS, SQUARE, ANALOG] = [8, 9, 10, 11, 12, 13, 14, 15, 16].map((b) => 1 << b);
const hold = (pad: number, buttons: number, lx = 1, ly = 1, rx = 1, ry = 1): Step => ['hold', pad, buttons, lx, ly, rx, ry];
const zeros = (n: number): number[] => Array.from({ length: n }, () => 0);
// A whole exchange with a pad, and one with a card, after which no socket is selected.
const pad = (k: number, command: number, ...bytes: number[]): Step[] => [['say', k, 0x01, command, 0, ...bytes, ...zeros(6 - bytes.length)], ['off']];
const short = (k: number): Step[] => [['say', k, 0x01, 0x42, 0, 0, 0], ['off']];
const settings = (...inside: Step[][]): Step[] => [...pad(0, 0x43, 1), ...inside.flat(), ...pad(0, 0x43, 0)];
const frame = (f: number): [number, number] => [f >> 8, f & 0xFF];
const read = (k: number, f: number): Step[] => [['say', k, 0x81, 0x52, 0, 0, ...frame(f), 0, 0, 0, 0, ...(f < 1024 ? zeros(130) : [])], ['off']];
const write = (k: number, f: number, seed: number, wrong = 0): Step[] => {
  const data = Array.from({ length: 128 }, (_, i) => (i * seed + (i >> 3) + seed) & 0xFF);
  const sum = [...frame(f), ...data].reduce((a, b) => a ^ b, 0);
  return [['say', k, 0x81, 0x57, 0, 0, ...frame(f), ...data, sum ^ wrong, 0, 0, 0], ['off']];
};

export const RUNS: [string, Step[]][] = [
  ['each button of the pads as digital ones, in both sockets', [
    hold(0, 0), hold(1, SQUARE), ...short(0), ...short(1),
    ...[SELECT, L3, R3, START, UP, RIGHT, DOWN, LEFT, L2, R2, L1, R1, TRIANGLE, CIRCLE, CROSS, SQUARE].flatMap((b) => [hold(0, b), ...short(0)]), ...short(1)]],
  ['the Analog button, and then every button and the ends of the sticks', [
    hold(0, ANALOG), ...pad(0, 0x42), ...pad(0, 0x42), hold(0, L3 | CROSS, -1, 1, 1, -1), ...pad(0, 0x42), hold(0, R3 | UP, 1, -1, -1, 1), ...pad(0, 0x42),
    hold(0, ANALOG | START), ...short(0), ...short(0), ...short(1)]],
  ['the settings: what the pad says of itself, and its mode set and locked', [
    hold(0, 0), ...settings(pad(0, 0x45), pad(0, 0x46, 0), pad(0, 0x46, 1), pad(0, 0x46, 2), pad(0, 0x47), pad(0, 0x48), pad(0, 0x4C, 0), pad(0, 0x4C, 1), pad(0, 0x4C, 2),
      pad(0, 0x42), pad(0, 0x44, 1, 3), pad(0, 0x45)), ...pad(0, 0x42), hold(0, ANALOG), ...pad(0, 0x42), hold(0, 0), ...pad(0, 0x42),
    ...settings(pad(0, 0x44, 0, 2), pad(0, 0x44, 7, 0), pad(0, 0x45)), ...short(0), hold(0, ANALOG), ...pad(0, 0x42), ...pad(0, 0x42)]],
  ['the settings of the motors, asked for and changed', [
    hold(0, 0), ...settings(pad(0, 0x4D, 0, 1, 0xFF, 0xFF, 0xFF, 0xFF), pad(0, 0x4D, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF), pad(0, 0x4D, 1, 0, 2, 3, 4, 5), pad(0, 0x4D)),
    hold(0, ANALOG), ...pad(0, 0x42), hold(0, 0), ...settings(pad(0, 0x4D))]],
  ['commands that the pad does not know, an exchange cut short, and an address of nothing', [
    hold(0, CIRCLE), ['say', 0, 0x01, 0x45, 0, 0], ['off'], ['say', 0, 0x01, 0x43], ['off'], ...short(0), ['say', 0, 0x01, 0x42, 0, 0], ['say', 1, 0x01, 0x42, 0], ['say', 0, 0, 0], ['off'],
    ['say', 0, 0x02, 0x42, 0], ['off'], ...settings(pad(0, 0x40), pad(0, 0x41), pad(0, 0x49), pad(0, 0x4F), [['say', 0, 0x01, 0x50, 0], ['off']]), ...short(0)]],
  ['the pad left alone with its settings once opened', [
    hold(0, 0), ...settings(pad(0, 0x44, 1, 3), pad(0, 0x4D, 0, 1)), ...pad(0, 0x42), ['wait', 84_000_000], ...pad(0, 0x42), ['wait', 85_000_000], ...short(0), hold(0, ANALOG), ...pad(0, 0x42),
    hold(0, 0), ...settings(pad(0, 0x4D))]],
  ['a new card: its frames of each kind, and one that it does not have', [0, 1, 15, 16, 35, 36, 63, 64, 1023, 1024].flatMap((f) => read(0, f))],
  ['frames written and read again, on both cards', [
    ...write(0, 100, 7), ...read(0, 100), ...write(1, 1023, 13), ...read(1, 1023), ...read(0, 1023), ...write(0, 0, 3), ...read(0, 0), ...read(1, 0)]],
  ['a frame written with a wrong sum, and one that the card does not have', [
    ...read(0, 5), ...write(0, 5, 9, 1), ...read(0, 5), ...read(0, 5), ...write(1, 1500, 5), ...read(1, 3)]],
  ['the pad and the card in one selection, one after the other, and commands that the card does not know', [
    hold(0, SQUARE), ['say', 0, 0x01, 0x42, 0, 0, 0, 0x81, 0x52, 0, 0, 0, 1, 0, 0], ['off'], ['say', 0, 0x81, 0x52, 0, 0, 0, 1, 0, 0, 0, 0, ...zeros(130), 0x01, 0x42, 0, 0x01, 0x42, 0, 0, 0], ['off'],
    ['say', 0, 0x81, 0x99, 0x01, 0x42, 0, 0, 0], ['off'], ['say', 0, 0x81, 0x52, 0, 0x01, 0x42, 0], ['off'], ...short(0)]],
];

// The SHA-256 of what ares gives for each run, in the order of RUNS.
export const ARES_GAVE: string[] = [
  '286c8359c8e672a45730a7be0e8acecf5212319a9536bdae7d2962e9e3e60220',
  '5a87728c8991daca10f7ac671ccae16ce5f644de660600993246b3a51993fd29',
  '6ae97516f2bd2e11cc7e6595eab62b3c7c1d192771fc1045f2658209baf325fb',
  '19b75f8b15afc77082dc86e5fa4c6fd53a6e81424e62e40ead381419040d6020',
  'c795bea139932c5e2f71299af1cfa2d378af49445f0264f94978dfd71ea75662',
  '3f2df6e9c0d5204d3941d6ab365e9e4a6bf888011ec77d2e2cdac46998f97c52',
  '2f021bf574f54de061d375263a5fdeae2c07eb8c91258f828ccd44f18c47956c',
  'be900f273ae4adf6db4c0226b6c256ec748fecb6da54acc665810b3719ce2851',
  '4f9b315d41cab2e4520c50cba80e0ca0d3f6e27f1f10ea68c11e27012d002dcb',
  '7966bb1c2ef50106d00d7b13e5a373324d4383b92a20153e845a0604d89f5a1c',
];

export const oracleInput = (steps: Step[]): string => steps.map((s) => s.join(' ')).join('\n') + '\n';

// ----- the serial port alone -----

// One tick is one clock, but for the runs with long spans, which the machine's own eight clocks a tick pass sooner. The
// clocks to an acknowledgement are told in the first.
const ALONE = (clocks: number) => `component alone {
  in write: u1; in address: u5; in wdata: u32; in read: u1;
  in keys_1: u17; in keys_2: u17; in sticks_1: u32; in sticks_2: u32;
  out rdata: u32;
  inst serial: psx_serial(CLOCKS = ${clocks});
  comb {
    serial.write = write; serial.address = address; serial.wdata = wdata; serial.read = read; serial.size = 0;
    serial.keys_1 = keys_1; serial.keys_2 = keys_2; serial.sticks_1 = sticks_1; serial.sticks_2 = sticks_2;
    rdata = serial.rdata;
  }
  host clock main(ticks = 1);
}`;
const [TX, MODE, CONTROL, BAUD] = [0x00, 0x08, 0x0A, 0x0E];
const PATIENCE = 40_000; // clocks

export class SocketsAlone {
  readonly lines: string[] = [];
  private readonly s: Session;
  private readonly clocks: number;
  private readonly regs: Record<'got' | 'got_count' | 'acknowledged', number>;
  constructor(sources: { file: string; text: string }[], clocks: number) {
    this.clocks = clocks;
    this.s = new Session(elaborate([...sources, { file: 'alone.ugm', text: ALONE(clocks) }], 'alone'), wasm);
    const slot = (r: string): number => this.s.machine.regSlot(`serial.${r}`);
    this.regs = { got: slot('got'), got_count: slot('got_count'), acknowledged: slot('acknowledged') };
    this.write(MODE, 0x0D);
    this.write(BAUD, 0x88);
  }
  private write(address: number, value: number): void {
    this.s.setInput('address', BigInt(address));
    this.s.setInput('wdata', BigInt(address & 2 ? value * 65536 : value));
    this.s.setInput('write', 1n);
    this.s.run(1);
    this.s.setInput('write', 0n);
  }
  // Runs until the register is not 0, for at most `clocks`, and gives the ticks that passed.
  private until(reg: number, clocks: number): number | null {
    for (let n = 1; n <= clocks / this.clocks; n++) {
      this.s.machine.run(1, [], () => false);
      if (this.s.machine.regValue(reg) !== 0n) return n;
    }
    return null;
  }
  do(step: Step): void {
    if (step[0] === 'say') {
      const [, socket, ...bytes] = step;
      this.write(CONTROL, 0x1003 | (socket << 13));
      const said = bytes.map((b) => {
        this.write(TX, b);
        this.until(this.regs.got_count, PATIENCE);
        const got = Number(this.s.machine.regValue(this.regs.got) & 0xffn);
        this.s.setInput('address', 0n);
        this.s.setInput('read', 1n);
        this.s.run(1);
        this.s.setInput('read', 0n);
        const passed = this.until(this.regs.acknowledged, PATIENCE);
        const said = `${got.toString(16).padStart(2, '0')}${passed === null ? '' : this.clocks === 1 ? `+${passed + 1}` : '+'}`;
        this.s.run(Math.ceil(100 / this.clocks));
        return said;
      });
      this.lines.push(said.join(' '));
    } else if (step[0] === 'off') this.write(CONTROL, 0);
    else if (step[0] === 'wait') this.s.run(Math.ceil(step[1] / this.clocks));
    else {
      const [, k, buttons, ...sides] = step;
      this.s.setInput(`keys_${k + 1}`, BigInt(buttons));
      this.s.setInput(`sticks_${k + 1}`, sides.reduce((v, side, i) => v | (side < 0 ? 0x80n : 0x7Fn) << BigInt(8 * i), 0n));
    }
  }
}
// How many clocks a tick of a run has.
export const clocksOf = (steps: Step[]): number => (steps.some((s) => s[0] === 'wait') ? 8 : 1);

export const playstationSocketsAres: Check = {
  id: 'playstation-sockets-ares',
  machine: 'playstation',
  async run(env: CheckEnv, units): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const items: ItemResult[] = [];
    for (const [k, [id, steps]] of RUNS.entries()) {
      if (units && !units.includes(id)) continue;
      const s = new SocketsAlone(sources, clocksOf(steps));
      for (const x of steps) s.do(x);
      const same = sha256(new TextEncoder().encode(s.lines.join('\n') + '\n')) === ARES_GAVE[k];
      items.push({ id, passed: same ? 1 : 0, total: 1, failures: same ? [] : ['what the pads and cards answer differs from ares\'s'] });
    }
    return { check: 'playstation-sockets-ares', unit: 'run', items };
  },
};
