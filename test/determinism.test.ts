// Checks that a run is determined by its Design, its initial state, and its input log, and that the state of
// any Design can be snapshot, restored, hashed, and compared without knowing anything about the Design.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { decodeState, diffStates, encodeState, Machine, replay, restore, Session, sha256, snapshot, stateHash } from '../src/index.ts';
import { design, inline } from './load.ts';

const square = () => design('square', 'machines/square');

// A fixed input log: press and release buttons at chosen ticks, and load the save memory once.
function scriptedSession(): Session {
  const s = new Session(square());
  s.load('counter', new Uint8Array([0xfe, 0x00]));
  s.setInput('buttons', 0b10010n);
  s.run(3072 * 3 + 17);
  s.setInput('buttons', 0b01001n);
  s.run(3072 * 2);
  s.setInput('buttons', 0n);
  s.run(500);
  return s;
}

test('SHA-256 matches the standard test vectors', () => {
  const enc = new TextEncoder();
  assert.equal(sha256(enc.encode('')), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(sha256(enc.encode('abc')), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(
    sha256(enc.encode('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')),
    '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
  );
  // And agrees with an independent implementation at every length around the block boundaries.
  for (let n = 0; n < 200; n++) {
    const data = Uint8Array.from({ length: n * 37 }, (_, i) => (i * 7 + n) & 0xff);
    assert.equal(sha256(data), createHash('sha256').update(data).digest('hex'));
  }
});

test('the same Design, initial state, and input log give the same state hash', () => {
  const a = scriptedSession();
  const b = scriptedSession();
  assert.equal(a.hash(), b.hash());
  const c = replay(square(), a.log, a.tick);
  assert.equal(c.hash(), a.hash());
  assert.equal(c.tick, a.tick);
  // A different log gives a different state.
  const d = replay(square(), a.log.slice(0, -1), a.tick);
  assert.notEqual(d.hash(), a.hash());
});

test('the state hash of a fixed run is the same on every host and in every version of the core', () => {
  // If this value changes, the meaning of the language or of the state encoding has changed.
  assert.equal(scriptedSession().hash(), 'd8f21f9706eedb97a2fdbde673fdd1dc1312eede8161837481d039376a54e57a');
});

test('snapshot and restore round-trip, and a restored machine continues identically', () => {
  const s = scriptedSession();
  const snap = s.snapshot();
  const before = s.hash();
  s.setInput('buttons', 0b00100n);
  const out1 = s.run(4000);
  const after1 = s.hash();
  s.restore(snap);
  assert.equal(s.hash(), before);
  assert.equal(s.tick, snap.tick);
  s.setInput('buttons', 0b00100n);
  const out2 = s.run(4000);
  assert.equal(s.hash(), after1);
  assert.deepEqual(out2.frames.map((f) => f.rgba), out1.frames.map((f) => f.rgba));
  assert.deepEqual(out2.audio, out1.audio);

  // The encoding decodes to the same values, and re-encodes to the same bytes.
  const m = new Machine(s.design);
  restore(m, snapshot(s.machine));
  assert.deepEqual(encodeState(m), encodeState(s.machine));
  assert.equal(stateHash(m), s.hash());
  assert.equal(decodeState(s.design, snapshot(m)).length, s.design.regs.length + s.design.mems.length + s.design.host.inputs.length);
});

test('diff lists exactly the values that differ', () => {
  const s = new Session(square());
  const a = snapshot(s.machine);
  s.run(3);
  const b = snapshot(s.machine);
  const diff = diffStates(s.design, a, b).map((x) => `${x.path}${x.index === null ? '' : `[${x.index}]`}=${x.a}->${x.b}`);
  assert.deepEqual(diff, ['beam=0->3', 'divider=0->3', 'tone=0->1', 'fb[0]=0->64', 'fb[1]=0->262208', 'fb[2]=0->524352']);
});

test('restore rejects a state of a different Design', () => {
  const other = inline('component other { reg r: u8; }', 'other');
  const m = new Machine(square());
  assert.throws(() => restore(m, snapshot(new Machine(other))), /not a state of square/);
});
