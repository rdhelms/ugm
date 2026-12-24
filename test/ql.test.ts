// Checks of the Sinclair QL (machines/ql) that checks/ql-mame.ts does not make: its setups (machines/ql/setups.json) fill
// their storages, and with Minerva, the start-up ROM that UGM serves, the keyboard, the joysticks, the microdrives, the clock,
// the sound and the RAM on the expansion connector do what Sinclair's "QL Technical Guide" says. They check this
// description's own behaviour; no claim rests on them.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import { machineDesign, root as repo } from './load.ts';
import { servedBytes, setupsOf } from '../web/build.ts';
import { makeStorages } from '../web/setup.ts';

const SECOND = 7_500_000; // ticks
const FIRST_SCREEN = 0x20000;

const setups = setupsOf(join(repo, 'machines/ql'))!;
const minerva = async (): Promise<Uint8Array> => (await servedBytes(setups)).get(setups.served.minerva!.file.sha256)!;
const blank = (): Uint8Array => new Uint8Array(setups.blank!.bytes);

class Ql {
  readonly s: Session;
  constructor(root: string, media: Record<string, Uint8Array>) {
    this.s = new Session(machineDesign(root, 'ql'), wasm);
    for (const [storage, bytes] of Object.entries(media)) this.s.load(storage, bytes);
    this.s.run((root === 'ql' ? 4.5 : 12) * SECOND); // it tries the RAM
    this.hold(1); // F1: a monitor
    this.tape(); // it looks for a program named boot
  }
  hold(...keys: number[]): void {
    for (const held of [keys, []]) {
      this.s.setInput('keys', held.reduce((k, b) => k | (1n << BigInt(b)), 0n));
      this.s.run(0.05 * SECOND);
    }
  }
  // Types lines of BASIC, each with Enter.
  type(...lines: string[]): void {
    for (const c of lines.map((l) => `${l}\r`).join('')) {
      const [bit, held] = this.s.info.keyboard.map(({ chars, held }) => [chars.indexOf(c.charCodeAt(0)), held] as const).find(([b]) => b >= 0)!;
      this.hold(bit, ...held);
    }
  }
  drives(): number {
    this.s.machine.settle();
    return this.s.machine.signalNumber(this.s.machine.signalSlot('chip.drives'));
  }
  // Runs until a microdrive has begun to turn and stopped again, and 3 seconds more, in which BASIC draws its windows.
  tape(): void {
    for (const on of [true, false]) for (let n = 0; (this.drives() !== 0) !== on; n++) { assert.ok(n < 600, 'the microdrive ends'); this.s.run(0.1 * SECOND); }
    this.s.run(3 * SECOND);
  }
  bytes(memory: string, count: number): Uint8Array {
    const out = new Uint32Array(count);
    this.s.machine.copyMemory(this.s.machine.memSlot(memory), out);
    return Uint8Array.from(out);
  }
  long(at: number): number {
    const words = new Uint32Array(2);
    this.s.machine.copyMemory(this.s.machine.memSlot('ram'), words, (at - 0x20000) / 2);
    return words[0]! * 65536 + words[1]!;
  }
}

test('the setups fill the storages', async () => {
  const rom = await minerva();
  const sizes = { firmware: 49152, cartridge_rom: 16384, microdrive1: 174930, microdrive2: 174930 };
  for (const setup of setups.setups) {
    const given = { microdrive1: blank(), ...(setup.name.endsWith('your start-up ROM') ? { firmware: rom } : {}) };
    const made = await makeStorages(setups, setup, () => null, async () => rom, null, '', sizes, given);
    assert.deepEqual(Object.keys(made).sort(), ['firmware', 'microdrive1'], setup.name);
    assert.equal(sha256(made.firmware!), sha256(rom));
  }
});

test('a microdrive cartridge is formatted, keeps a program, and gives it back after the start of another QL', async () => {
  const rom = await minerva();
  const first = new Ql('ql', { firmware: rom, microdrive1: blank() });
  first.type('format mdv1_games');
  first.tape();
  first.type(`10 poke_l ${FIRST_SCREEN},1234567:goto 10`, 'save mdv1_sets');
  first.tape();
  const tape = first.bytes('drive1.tape', blank().length);
  assert.equal(new TextDecoder().decode(tape.slice(14, 24)), 'games     ');
  const second = new Ql('ql', { firmware: rom, microdrive2: tape });
  second.type('lrun mdv2_sets');
  second.tape();
  assert.equal(second.long(FIRST_SCREEN), 1234567);
});

test('the keys and the joysticks are read, the clock counts from 1961, and a tone has the length of its number', async () => {
  const q = new Ql('ql', { firmware: await minerva() });
  q.type('sdate 1961,1,2,0,0,0', `poke_l ${FIRST_SCREEN},date`);
  const date = q.long(FIRST_SCREEN);
  assert.ok(date >= 86400 && date < 86405, `the clock was set: ${date}`);
  const row = (name: string, value: bigint): number => { q.type('pause 25:poke_l 131072,keyrow(1)'); q.s.setInput(name, value); q.s.run(SECOND); q.s.setInput(name, 0n); return q.long(FIRST_SCREEN); };
  assert.equal(row('stick1', 0b10001n), 0x44); // up and fire: the arrow and Space
  assert.equal(row('keys', 1n << 15n), 0x80);
  q.type('beep 0,40');
  const line = q.s.machine.signalSlot('second.speaker');
  const level = (): number => { q.s.machine.settle(); return q.s.machine.signalNumber(line); };
  const change = (): number => { const was = level(); while (level() === was) q.s.run(10); return q.s.tick; };
  change();
  const from = change();
  for (let i = 0; i < 9; i++) change();
  // D. Walker's "Relationship of BEEP pitches to musical notes": 11447 / (10.6 + the pitch) Hz.
  const hz = 5 * SECOND / (change() - from);
  assert.ok(Math.abs(hz / (11447 / 50.6) - 1) < 0.01, `${hz} Hz`);
});

test('ql_640k has RAM up to C0000, and ql has it up to 40000', async () => {
  const rom = await minerva();
  for (const [root, end] of [['ql', 0x40000], ['ql_640k', 0xc0000]] as const) {
    const q = new Ql(root, { firmware: rom });
    // The system's variable at 28020 is the address after the last byte of RAM.
    q.type(`poke_l ${FIRST_SCREEN},peek_l(163872)`);
    assert.equal(q.long(FIRST_SCREEN), end, root);
  }
});
