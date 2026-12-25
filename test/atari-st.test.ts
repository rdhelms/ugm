// Checks of the Atari ST (machines/atari-st) that checks/atari-st-hatari.ts does not make: its setups
// (machines/atari-st/setups.json) start, what its keyboard's processor says on its line and does with commands, and the
// shapes of the disks that it takes. They check this description's own behaviour; no claim rests on them.

import { describe, test } from './part.ts';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { EMUTOS, RUNS, emutos, hashesOf, ofUgm } from '../checks/atari-st-hatari.ts';
import { rasterDisk } from '../checks/atari-st-raster.ts';
import { nodeEnv } from './corpus.ts';
import { machineDesign, root as repo } from './load.ts';
import { setupsOf } from '../web/build.ts';
import { makeStorages } from '../web/setup.ts';

const SECOND = 8021247; // ticks

test('the setup "A disk" starts a disk that loads itself with EmuTOS, as UGM serves it', async () => {
  const setups = setupsOf(join(repo, 'machines/atari-st'))!;
  assert.equal(setups.served.emutos.file.sha256, EMUTOS.sha256);
  const rom = await emutos(nodeEnv);
  const s = new Session(machineDesign('atari_st', 'atari-st'), wasm);
  const sizes = Object.fromEntries(s.info.media.map((m) => [m.name, m.bytes]));
  const media = await makeStorages(setups, setups.setups.find((x) => x.name === 'A disk')!, () => null, async () => rom, null, '', sizes, { disk: rasterDisk() });
  for (const [storage, bytes] of Object.entries(media)) s.load(storage, bytes);
  s.run(8 * SECOND);
  const seen: Uint8Array[] = [];
  while (seen.length < 5) for (const f of s.run(200000, { untilFrame: true }).frames) seen.push(ofUgm(f, 3));
  assert.deepEqual(hashesOf(seen), RUNS.find((r) => r.id === "UGM's raster disk")!.hashes);
});

test('EmuTOS finds the memory that a setup gives the computer', async () => {
  const rom = await emutos(nodeEnv);
  const setup = setupsOf(join(repo, 'machines/atari-st'))!.setups.find((x) => x.name === 'The desktop')!;
  for (const [name, kib] of setup.parameters.KIB.choices) {
    const s = new Session(machineDesign(`atari_st(KIB = ${kib})`, 'atari-st'), wasm);
    s.load('tos', rom);
    s.run(2 * SECOND);
    const word = (at: number): number => Number(s.machine.memValue(s.machine.memSlot('board.ram'), at / 2));
    assert.equal(word(0x42e) * 0x10000 + word(0x430), Number(kib) * 1024, `${name}: phystop, the end of the memory`);
  }
});

test('a disk\'s length gives its sides and the sectors of its tracks when its first sector does not say them', () => {
  const s = new Session(machineDesign('atari_st', 'atari-st'), wasm);
  s.load('tos', new Uint8Array(196608).fill(0x4e));
  for (const [cylinders, sides, sectors] of [[80, 1, 9], [80, 2, 9], [82, 2, 10], [80, 2, 11], [80, 1, 10]]) {
    s.load('disk', new Uint8Array(cylinders * sides * sectors * 512));
    s.run(1000);
    const reg = (name: string): bigint => s.machine.regValue(s.machine.regSlot(`board.${name}`));
    assert.deepEqual([Number(reg('sides_a')), Number(reg('sectors_a'))], [sides, sectors]);
  }
});

describe('the keyboard\'s processor', () => {
  const BIT = 128; // ticks of the keyboard

  class Keyboard {
    readonly s = new Session(machineDesign('st_keyboard', 'atari-st'), wasm);
    private readonly line = this.s.machine.signalSlot('txd');
    constructor() {
      this.s.setInput('rxd', 1n);
      this.s.run(BIT);
    }
    // The bytes that it sends until its line has been idle for 30 ms.
    said(): number[] {
      const out: number[] = [];
      const level = (): number => { this.s.machine.settle(); return this.s.machine.signalNumber(this.line); };
      for (let idle = 0; idle < 235;) {
        if (level() === 1) { this.s.run(BIT / 8); idle += 1 / 8; continue; }
        idle = 0;
        this.s.run(BIT * 1.5);
        let byte = 0;
        for (let k = 0; k < 8; k++) { byte |= level() << k; this.s.run(BIT); }
        assert.equal(level(), 1, 'a stop bit');
        out.push(byte);
      }
      return out;
    }
    tell(...bytes: number[]): number[] {
      for (const byte of bytes) {
        for (const bit of [0, ...Array.from({ length: 8 }, (_, k) => (byte >> k) & 1), 1]) {
          this.s.setInput('rxd', BigInt(bit));
          this.s.run(BIT);
        }
      }
      return this.said();
    }
    set(name: string, value: number | bigint): number[] {
      this.s.setInput(name, BigInt(value));
      return this.said();
    }
  }

  test('sends a key\'s scan code, and the code with bit 7 as the key is released', () => {
    const k = new Keyboard();
    assert.deepEqual(k.set('keys', 1n << 0x1en), [0x1e]);
    assert.deepEqual(k.set('keys', (1n << 0x1en) | (1n << 0x72n)), [0x72]);
    assert.deepEqual(k.set('keys', 1n << 0x72n), [0x9e]);
    assert.deepEqual(k.set('keys', 0), [0xf2]);
  });

  test('sends the mouse\'s motion and buttons, and its position when it is asked to keep one', () => {
    const k = new Keyboard();
    assert.deepEqual(k.set('mouse_x', 5), [0xf8, 5, 0]);
    assert.deepEqual(k.set('mouse_y', 254), [0xf8, 0, 254]);
    assert.deepEqual(k.set('buttons', 1), [0xfa, 0, 0]);
    assert.deepEqual(k.set('buttons', 2), [0xf9, 0, 0]);
    assert.deepEqual(k.set('buttons', 0), [0xf8, 0, 0]);
    assert.deepEqual(k.tell(0x09, 0, 100, 0, 50), []);
    assert.deepEqual(k.tell(0x0e, 0, 0, 90, 0, 7), []);
    k.set('mouse_x', 25);
    k.set('mouse_y', 251);
    const [header, , ...position] = k.tell(0x0d);
    assert.deepEqual([header, ...position], [0xf7, 0, 100, 0, 4]);
    assert.deepEqual(k.tell(0x12), []);
    assert.deepEqual(k.set('mouse_x', 30), []);
  });

  test('sends the joysticks\' changes, or their state when it is asked', () => {
    const k = new Keyboard();
    assert.deepEqual(k.tell(0x14), []);
    assert.deepEqual(k.set('stick1', 0b11001), [0xff, 0x89]);
    assert.deepEqual(k.set('stick1', 0), [0xff, 0]);
    assert.deepEqual(k.set('stick0', 0b00100), [0xfe, 0x04]);
    assert.deepEqual(k.tell(0x15), []);
    assert.deepEqual(k.set('stick1', 0b10010), []);
    assert.deepEqual(k.tell(0x16), [0xfd, 0x04, 0x82]);
  });

  test('answers a reset with F1, and tells the time that it was given', () => {
    const k = new Keyboard();
    assert.deepEqual([k.tell(0x80, 0x01), k.said(), k.said()], [[], [], [0xf1]]);
    assert.deepEqual(k.tell(0x1b, 0x85, 0x12, 0x31, 0x23, 0x59, 0x59), []);
    k.s.run(1000000);
    const [header, ...time] = k.tell(0x1c);
    assert.equal(header, 0xfc);
    assert.deepEqual(time.slice(0, 5), [0x86, 0x01, 0x01, 0x00, 0x00]);
  });
});
