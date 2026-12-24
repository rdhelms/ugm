// Checks of the Commodore 64 (machines/c64) through its setups (machines/c64/setups.json): the given file placed in a
// made medium, and UGM's loader cartridge (checks/c64-prg-loader.ts) running programs that this file makes, with Open
// ROMs' KERNAL, BASIC and character set, fetched at test time (test/fetched.ts). They check this description's own
// behaviour; no claim rests on them.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { CHANGE_SECONDS, Session } from '../src/index.ts';
import { wasm } from '../src/wasm.ts';
import { machineDesign, root as repo } from './load.ts';
import { setupsOf } from '../web/build.ts';
import { makeStorages, parseSetups, placeGiven } from '../web/setup.ts';
import { fetched, OPEN_ROMS } from './fetched.ts';
import { d64 } from '../checks/d64.ts';

const FRAME = 63 * 312; // ticks

test('a given file placed in a made medium: the medium up to the offset, then the file, with its length written', () => {
  const medium = Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8]);
  const out = placeGiven(medium, Uint8Array.from([9, 9, 9]), { made: 'm', at: 6, lengthAt: 2, lengthBytes: 2 });
  assert.deepEqual([...out], [1, 2, 3, 0, 5, 6, 9, 9, 9]);
  const far = placeGiven(medium, Uint8Array.from([7]), { made: 'm', at: 12, lengthAt: 0, lengthBytes: 1 });
  assert.deepEqual([...far], [1, 2, 3, 4, 5, 6, 7, 8, 0, 0, 0, 0, 7]);
  assert.throws(() => placeGiven(medium, new Uint8Array(256), { made: 'm', at: 8, lengthAt: 0, lengthBytes: 1 }), /more than 1 bytes can count/);
});

test('a setups.json places a given file only in a made medium, with its length before the file', () => {
  const json = (storage: unknown) => ({ machine: 'm', made: { m: { name: 'M', about: 'm', module: 'checks/c64-prg-loader.ts', export: 'prgLoader' } }, setups: [{ name: 'S', about: 's', roots: ['r'], storages: { cart: storage } }] });
  const make = () => new Uint8Array(8);
  const into = { made: 'm', at: 8, length_at: 0, length_bytes: 2 };
  assert.equal(parseSetups(json({ given: 'a file', into }), 'setups.json', make).setups[0].storages.cart.into?.lengthBytes, 2);
  assert.throws(() => parseSetups(json({ made: 'm', into }), 'setups.json', make), /into without given/);
  assert.throws(() => parseSetups(json({ given: 'a file', into: { ...into, made: 'n' } }), 'setups.json', make), /no made medium "n"/);
  assert.throws(() => parseSetups(json({ given: 'a file', into: { ...into, length_at: 7 } }), 'setups.json', make), /not written before the offset at/);
  assert.throws(() => parseSetups(json({ given: 'a file', into: { ...into, length_bytes: 0 } }), 'setups.json', make), /length_bytes is not from 1 to 6/);
});

// A session of a setup with the files given.
async function session(name: string, root: string, given: Record<string, Uint8Array>): Promise<Session> {
  const setups = setupsOf(join(repo, 'machines/c64'))!;
  const setup = setups.setups.find((s) => s.name === name)!;
  const roms = new Map(await Promise.all(Object.entries(setups.files).map(async ([id, f]) => [id, await fetched(OPEN_ROMS.find((o) => o.sha256 === f.sha256)!)] as const)));
  const s = new Session(machineDesign(root, 'c64'), wasm);
  const made = await makeStorages(setups, setup, (id) => roms.get(id) ?? null, async () => new Uint8Array(0), null, '', Object.fromEntries(s.info.media.map((m) => [m.name, m.bytes])), given);
  for (const [name, bytes] of Object.entries(made)) s.load(name, bytes);
  return s;
}

// The setup "A program" with the program file `prg`, run for `frames` frames.
async function runProgram(prg: Uint8Array, frames: number): Promise<Session> {
  const s = await session('A program', 'c64(CART = 4)', { cartridge: prg });
  s.run(FRAME * frames);
  return s;
}

const peek = (s: Session, a: number): number => Number(s.machine.memValue(s.machine.memSlot('board.ram'), a));

// 10 POKE 49152,value  (tokenised: POKE is $97)
function pokes(value: number): Uint8Array {
  const line = [0x97, ...new TextEncoder().encode(` 49152,${value}`), 0];
  const next = 0x0801 + 4 + line.length;
  return Uint8Array.from([0x01, 0x08, next & 0xff, next >> 8, 10, 0, ...line, 0, 0]);
}

test('UGM\'s loader cartridge runs a BASIC program by typing RUN, with the end of the program where the KERNAL\'s LOAD leaves it', async () => {
  const prg = pokes(42);
  const s = await runProgram(prg, 200);
  assert.equal(peek(s, 0xc000), 42);
  assert.equal(peek(s, 0x2d) + 256 * peek(s, 0x2e), 0x0801 + prg.length - 2);
});

test('UGM\'s loader cartridge runs a program that loads elsewhere by typing SYS and its address', async () => {
  // At $C100: LDA #$37; STA $C000; JMP $C105 (its own address)
  const prg = Uint8Array.from([0x00, 0xc1, 0xa9, 0x37, 0x8d, 0x00, 0xc0, 0x4c, 0x05, 0xc1]);
  const s = await runProgram(prg, 200);
  assert.equal(peek(s, 0xc000), 0x37);
});

test('LOAD takes the first program of the disk that is in the 1541 when it is typed, after the disk was changed', async () => {
  const disk = (value: number) => d64(`DISK ${value}`, `${value}`, [{ name: 'PROGRAM', bytes: pokes(value) }]);
  const s = await session('A disk', 'c64_1541(CART = 0)', { disk: disk(41) });
  // Types through the KERNAL's keyboard buffer, which holds 10 keys, and runs until the program has poked.
  const loads = (value: number): void => {
    for (const keys of ['LOAD"*",8', ',1\rRUN\r']) {
      while (peek(s, 0xc6) !== 0) s.run(FRAME);
      const ram = s.machine.memSlot('board.ram');
      [...keys].forEach((c, i) => s.machine.setMemValue(ram, 0x277 + i, BigInt(c.charCodeAt(0))));
      s.machine.setMemValue(ram, 0xc6, BigInt(keys.length));
    }
    for (let i = 0; i < 1000 && peek(s, 0xc000) !== value; i++) s.run(FRAME);
    assert.equal(peek(s, 0xc000), value);
  };
  s.run(3000000);
  loads(41);
  s.load('disk', new Uint8Array(0));
  s.run(1000000 * CHANGE_SECONDS);
  s.load('disk', disk(43));
  loads(43);
});
