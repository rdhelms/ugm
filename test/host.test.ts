// Checks of the host boundary, through the square machine, which uses every part of it.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { descriptionOf, elaborate, eventsOf, interpreter, recordingOf, replay, Session, sha256, type Source, type Tier } from '../src/index.ts';
import { zip } from '../web/zip.ts';
import { replayRecording } from '../web/replay.ts';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { compiled } from '../src/compile.ts';
import { closures } from '../src/closure.ts';
import { wasm } from '../src/wasm.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { design, machineDesign, machineSources, root } from './load.ts';
import { pixelAt, shownSize } from '../web/picture.ts';

const FRAME = 3072; // ticks per frame of the square machine

const cartridge = readFileSync(join(root, 'machines/square/cartridge.bin'));

// A session with the square machine's original cartridge loaded.
function session(): Session {
  const s = new Session(design('square', 'machines/square'));
  s.load('cartridge', cartridge);
  return s;
}

test('the host learns everything it needs from info', () => {
  const s = session();
  assert.deepEqual(s.info, {
    clock: { num: 184320n, den: 1n },
    inputs: [{ name: 'buttons', width: 5 }],
    outputs: [{ name: 'frame_count', width: 16 }],
    video: [{ name: 'screen', width: 64, height: 48, pixelShape: { across: 1, down: 1 } }],
    audio: [{ name: 'speaker', rate: { num: 15360n, den: 1n }, channels: [{ name: 'level', bits: 16 }] }],
    media: [{ name: 'cartridge', bytes: 32, optional: false, removable: false, inParts: false }],
    save: [{ name: 'counter', bytes: 2, changes: null }],
    keyboard: [],
    places: [],
    pads: [{ name: 'player', input: 'buttons', directions: { up: 2, down: 3, left: 0, right: 1 }, buttons: [{ bit: 4, label: 'Tone' }], sticks: [] }],
    pointers: [],
    time: [],
  });
});

test('the content of a medium is as long as what was loaded, and the log keeps the host\'s label of a load, which changes nothing of the machine', () => {
  const d = elaborate([{ file: 't.ugm', text: `component t {
    out o: u16; mem m: u16[4]; reg n: u3 = 0;
    comb { o = n == 0 ? 0 : m[0]; } tick { n = n; }
    host media disk(memory = m, length = n, optional = 1, removable = 1);
  }` }], 't');
  const s = new Session(d);
  assert.deepEqual([...s.content('disk')], []);
  assert.equal(s.lastLoad('disk'), null);
  s.load('disk', Uint8Array.of(1, 2, 3, 4), 'first');
  s.run(2);
  assert.deepEqual([...s.content('disk')], [1, 2, 3, 4]);
  s.load('disk', new Uint8Array(0));
  assert.deepEqual([...s.content('disk')], []);
  assert.deepEqual(s.log.map((e) => [e.tick, e.kind === 'load' ? e.label : null]), [[0, 'first'], [2, undefined]]);
  s.load('disk', Uint8Array.of(5, 6), 'second');
  assert.equal(s.lastLoad('disk')!.label, 'second');
  const plain = new Session(d);
  for (const e of s.log) if (e.kind === 'load') { plain.run(e.tick - plain.tick); plain.load(e.name, e.bytes); }
  assert.equal(plain.hash(), s.hash());
  assert.equal(replay(d, s.log, 2).lastLoad('disk')!.label, 'second');
  // A recording of it needs the two disks' files, and none for the disk taken out.
  const files = [Uint8Array.of(1, 2, 3, 4), Uint8Array.of(5, 6)];
  const recording = recordingOf(s, { root: 't', sources: [] } as unknown as Parameters<typeof recordingOf>[1], { tick: 0, hash: '' });
  const events = eventsOf(recording, (sha) => files.find((f) => sha256(f) === sha) ?? null);
  assert.equal(replay(d, events, s.tick).hash(), s.hash());
});

// A machine whose screen of 4 x 3 pixels shows the top-left `w` x `h` of them, and whose pointer and clock inputs
// are declared for the host.
const SHOWN = `component t {
  in w: u3; in h: u3; in px: u8; in py: u8; in pb: u3; in now: u40;
  out frame: u1; out sw: u3; out sh: u3;
  mem fb: u24[12];
  reg k: u4;
  comb { frame = 1; sw = w; sh = h; }
  tick { fb[k] = zext(k, 24); k = k == 11 ? 0 : k + 1; }
  host video screen(memory = fb, width = 4, height = 3, frame = frame, shown_width = sw, shown_height = sh);
  host pointer mouse(video = screen, x = px, y = py, buttons = pb);
  host time clock(input = now);
}`;

for (const [name, tier] of [['reference', interpreter], ['compiled', compiled], ['closure', closures], ['wasm', wasm]] as [string, Tier][]) {
  test(`a frame holds the first pixels of the video memory, as the shown size gives, between 1 and the whole (${name} tier)`, () => {
    const s = new Session(elaborate([{ file: 't.ugm', text: SHOWN }], 't'), tier);
    s.setInput('w', 2n);
    s.setInput('h', 2n);
    s.run(12);
    const f = s.run(1).frames[0];
    assert.deepEqual([f.width, f.height], [2, 2]);
    assert.deepEqual([0, 4, 8, 12].map((i) => f.rgba[i + 2]), [0, 1, 2, 3]); // the blue of pixels 0 to 3
    s.setInput('w', 7n);
    s.setInput('h', 0n);
    const g = s.run(1).frames[0];
    assert.deepEqual([g.width, g.height, g.rgba.length], [7, 1, 28]);
    s.setInput('h', 7n);
    const h = s.run(1).frames[0];
    assert.deepEqual([h.width, h.height], [7, 1]); // the 12 pixels hold one row of 7
  });
}

for (const [name, tier] of [['reference', interpreter], ['compiled', compiled], ['closure', closures], ['wasm', wasm]] as [string, Tier][]) {
  test(`a frame gives the shape of its pixels, as the signals that give it are in its tick, in lowest terms and each at least 1 (${name} tier)`, () => {
    const s = new Session(elaborate([{ file: 't.ugm', text: `component t {
      in across: u16; in down: u16; out frame: u1; out a: u16; out d: u16; mem fb: u24[4];
      comb { frame = 1; a = across; d = down; }
      host video screen(memory = fb, width = 2, height = 2, frame = frame, pixel_shape = [a, d]);
    }` }], 't'), tier);
    assert.equal(s.info.video[0].pixelShape, null, 'no one shape for every frame');
    const shape = (across: number, down: number) => {
      s.setInput('across', BigInt(across));
      s.setInput('down', BigInt(down));
      return s.run(1).frames[0].pixelShape;
    };
    assert.deepEqual(shape(800, 960), { across: 5, down: 6 });
    assert.deepEqual(shape(1920, 1920), { across: 1, down: 1 });
    assert.deepEqual(shape(0, 7), { across: 1, down: 7 });
  });
}

test('the host learns which inputs a pointer and a clock set', () => {
  const s = new Session(elaborate([{ file: 't.ugm', text: SHOWN }], 't'));
  assert.deepEqual(s.info.video, [{ name: 'screen', width: 4, height: 3, pixelShape: { across: 1, down: 1 } }]);
  assert.deepEqual(s.info.pointers, [{ name: 'mouse', video: 'screen', x: 'px', y: 'py', motionX: null, motionY: null, buttons: 'pb', wheelX: null, wheelY: null }]);
  assert.deepEqual(s.info.time, [{ name: 'clock', input: 'now' }]);
});

// A host sets the bits of a pad's controls from info alone, and every tier gives the same machine.
for (const [name, tier] of [['reference', interpreter], ['compiled', compiled], ['closure', closures], ['wasm', wasm]] as [string, Tier][]) {
  test(`a pad tells the host which bit each direction and button sets (${name} tier)`, () => {
    const s = new Session(design('square', 'machines/square'), tier);
    s.load('cartridge', cartridge);
    const pad = s.info.pads[0];
    const bit = (b: number | null) => 1n << BigInt(b!);
    s.setInput(pad.input, bit(pad.directions!.right) | bit(pad.buttons.find((b) => b.label === 'Tone')!.bit));
    const samples = s.run(5 * FRAME).audio[0].channels[0];
    s.setInput(pad.input, bit(pad.directions!.down));
    s.run(3 * FRAME);
    assert.deepEqual([s.machine.reg('x'), s.machine.reg('y')], [33n, 23n]);
    assert.ok(samples.some((v) => v !== 0)); // the tone sounds while its button is held
  });
}

test('a keyboard declares the character that the key of each bit of an input types', () => {
  const source = (decl: string) => [{ file: 'k.ugm', text: `
    const KEYS: u8[3] = ["a", 13, 0];
    component typist {
      in keys: u4;
      in other: u2;
      reg r: u1;
      ${decl}
      tick { r = keys[0]; }
    }` }];
  const s = new Session(elaborate(source('host keyboard typing(input = keys, chars = KEYS);'), 'typist'));
  assert.deepEqual(s.info.keyboard, [{ name: 'typing', input: 'keys', chars: [0x61, 13, 0], held: [] }]);
  assert.deepEqual(new Session(elaborate(source('host keyboard t(input = other, chars = [8, 32]);'), 'typist')).info.keyboard,
    [{ name: 't', input: 'other', chars: [8, 32], held: [] }]);
  assert.throws(() => elaborate(source('host keyboard t(input = other, chars = KEYS);'), 'typist'), /gives 3 keys; the input has 2 bits/);
  assert.throws(() => elaborate(source('host keyboard t(input = keys, chars = 5);'), 'typist'), /a list of constants or a constant table/);

  // A level: the characters the keys type while a bit (a shift key) is held.
  const two = new Session(elaborate(source('host keyboard t(input = keys, chars = KEYS); host keyboard s(input = keys, chars = [65], held = [3]);'), 'typist'));
  assert.deepEqual(two.info.keyboard[1], { name: 's', input: 'keys', chars: [65], held: [3] });
  assert.throws(() => elaborate(source('host keyboard t(input = keys, chars = KEYS); host keyboard s(input = keys, chars = [65]);'), 'typist'), /already has a keyboard typed with no bit held/);
  assert.throws(() => elaborate(source('host keyboard s(input = keys, chars = [65], held = [4]);'), 'typist'), /bit 4 is not a bit of the input/);
});

test('places declare where on a keyboard the key of each bit of an input is', () => {
  const source = (decl: string) => [{ file: 'p.ugm', text: `
    component typist {
      in keys: u4;
      reg r: u1;
      ${decl}
      tick { r = keys[0]; }
    }` }];
  const s = new Session(elaborate(source('host places main(input = keys, usages = [0x04, 0, 0xE1]); host places more(input = keys, usages = [0, 0x52]);'), 'typist'));
  assert.deepEqual(s.info.places, [{ name: 'main', input: 'keys', usages: [4, 0, 0xe1] }, { name: 'more', input: 'keys', usages: [0, 0x52] }]);
  assert.throws(() => elaborate(source('host places a(input = keys, usages = [4, 4]);'), 'typist'), /usage 4 is the place of two bits/);
  assert.throws(() => elaborate(source('host places a(input = keys, usages = [4]); host places b(input = keys, usages = [0, 4]);'), 'typist'), /usage 4 is the place of two bits/);
  assert.throws(() => elaborate(source('host places a(input = keys, usages = [1, 2, 3, 4, 5]);'), 'typist'), /gives 5 keys; the input has 4 bits/);
});

test('pixels: one RGBA frame per frame signal, holding the video memory', () => {
  const s = session();
  const first = s.run(FRAME + 1);
  assert.deepEqual(first.frames.map((f) => f.tick), [0, FRAME]);
  const frame = first.frames[1];
  assert.equal(frame.rgba.length, 64 * 48 * 4);
  const at = (x: number, y: number) => Array.from(frame.rgba.subarray((y * 64 + x) * 4, (y * 64 + x) * 4 + 4));
  assert.deepEqual(at(0, 0), [0, 0, 0x40, 255]); // background
  assert.deepEqual(at(10, 3), [40, 15, 0x40, 255]);
  assert.deepEqual(at(30, 20), [0xff, 0xff, 0xff, 255]); // a pixel of the sprite, in colour 0 of the palette
  assert.deepEqual(at(28, 20), [112, 100, 0x40, 255]); // a pixel of the sprite's box that the sprite leaves clear
  const one = s.run(10 * FRAME, { untilFrame: true });
  assert.equal(one.frames.length, 1);
  assert.equal(s.tick, 2 * FRAME + 1);
});

test('input moves the square, and holds until the host changes it', () => {
  const s = session();
  s.setInput('buttons', 0b00010n); // right
  s.run(5 * FRAME);
  assert.equal(s.machine.reg('x'), 33n);
  s.setInput('buttons', 0b01000n); // down
  s.run(3 * FRAME);
  assert.deepEqual([s.machine.reg('x'), s.machine.reg('y')], [33n, 23n]);
  assert.deepEqual(s.log.map((e) => [e.tick, e.kind]), [[0, 'load'], [0, 'input'], [5 * FRAME, 'input']]);
});

test('a recording names each load by its SHA-256 and holds each input at its tick; the same loads and inputs reach the state it ends in', () => {
  const s = session();
  s.setInput('buttons', 0b00010n);
  s.run(5 * FRAME);
  s.setInput('buttons', 0b01000n);
  s.run(3 * FRAME + 7);
  const r = recordingOf(s, descriptionOf(machineSources('square'), 'square'), { tick: 0, hash: new Session(design('square', 'machines/square')).hash() });
  assert.deepEqual(r.events, [
    { tick: 0, kind: 'load', name: 'cartridge', sha256: sha256(cartridge) },
    { tick: 0, kind: 'input', name: 'buttons', value: '2' },
    { tick: 5 * FRAME, kind: 'input', name: 'buttons', value: '8' },
  ]);
  assert.ok(JSON.stringify(r).length < 1000, 'the recording holds no bytes of the cartridge');
  const again = new Session(design('square', 'machines/square'));
  assert.equal(again.hash(), r.start.hash);
  for (const e of r.events) {
    again.run(e.tick - again.tick);
    if (e.kind === 'load') again.load(e.name, cartridge);
    else again.setInput(e.name, BigInt(e.value));
  }
  again.run(r.end.tick - again.tick);
  assert.deepEqual(r.end, { tick: 8 * FRAME + 7, hash: s.hash() });
  assert.equal(again.hash(), r.end.hash);
});

test('a recording names its description, and web/replay.ts finds it in machines/ and replays it, on every tier, with the files it names', async () => {
  const s = new Session(machineDesign('square', 'square'));
  s.load('cartridge', cartridge);
  s.setInput('buttons', 0b00010n);
  s.run(2 * FRAME + 3);
  s.setInput('buttons', 0b10000n);
  s.run(FRAME);
  const r = recordingOf(s, descriptionOf(machineSources('square'), 'square'), { tick: 0, hash: new Session(machineDesign('square', 'square')).hash() });
  assert.equal(r.description.root, 'square');
  for (const tier of ['reference', 'compiled', 'closure', 'wasm'] as const) {
    assert.deepEqual(await replayRecording(r, [new Uint8Array(cartridge)], tier), { tick: r.end.tick, hash: r.end.hash, same: true }, tier);
  }
  const other = structuredClone(r);
  const press = other.events.find((e) => e.kind === 'input' && e.value === '16')!;
  if (press.kind === 'input') press.value = '8';
  assert.equal((await replayRecording(other, [new Uint8Array(cartridge)])).same, false, 'other inputs end in another state');
  await assert.rejects(replayRecording(r, []), new RegExp(sha256(cartridge)), 'a file not given is named by its SHA-256');
  await assert.rejects(replayRecording({ ...r, description: { root: 'square', sources: '0'.repeat(64) } }, [cartridge]), /no description given or in machines\//);
  await assert.rejects(replayRecording({ ...r, start: { tick: 0, hash: '0'.repeat(64) } }, [cartridge]), /power-on state/);
  // From the command line: the exit status says whether the replay ended in the recording's end state.
  const dir = mkdtempSync(join(tmpdir(), 'ugm-replay-'));
  writeFileSync(join(dir, 'square.inputs.json'), JSON.stringify(r));
  writeFileSync(join(dir, 'other.inputs.json'), JSON.stringify(other));
  const cli = (file: string) => execFileSync(process.execPath, [join(root, 'web/replay.ts'), join(dir, file), join(root, 'machines/square/cartridge.bin')], { encoding: 'utf8', stdio: 'pipe' });
  assert.match(cli('square.inputs.json'), new RegExp(`in the recording's end state, ${r.end.hash}`));
  assert.throws(() => cli('other.inputs.json'), (e: { status: number }) => e.status === 1);
});

test('web/replay.ts replays a recording of a description that is not in machines/, given as the page exports a work or as .ugm files', async () => {
  // An edit of the square machine: the same machine with a comment added, so a description of its own.
  const edited = machineSources('square').map((f, i) => (i === 0 ? { ...f, text: `// an edit\n${f.text}` } : f));
  const run = (sources: Source[]) => {
    const s = new Session(elaborate(sources, 'square'));
    s.load('cartridge', cartridge);
    s.setInput('buttons', 0b01000n);
    s.run(2 * FRAME + 5);
    return recordingOf(s, descriptionOf(sources, 'square'), { tick: 0, hash: new Session(elaborate(sources, 'square')).hash() });
  };
  const fromArchive = run(edited);
  const archive = zip([...edited.map((f) => ({ name: f.file, bytes: new TextEncoder().encode(f.text) })), { name: 'machines/square/cartridge.bin', bytes: new Uint8Array(cartridge) }]);
  const dir = mkdtempSync(join(tmpdir(), 'ugm-replay-'));
  writeFileSync(join(dir, 'edited.zip'), archive);
  writeFileSync(join(dir, 'edited.inputs.json'), JSON.stringify(fromArchive));
  const cli = (...args: string[]) => execFileSync(process.execPath, [join(root, 'web/replay.ts'), ...args], { encoding: 'utf8', stdio: 'pipe' });
  // The archive gives both the description and the cartridge it loads.
  assert.match(cli(join(dir, 'edited.inputs.json'), join(dir, 'edited.zip')), new RegExp(`in the recording's end state, ${fromArchive.end.hash}`));
  assert.throws(() => cli(join(dir, 'edited.inputs.json'), join(root, 'machines/square/cartridge.bin')), /no description given or in machines\//);
  // Loose .ugm files are the sources in the order given, each named by its file's name.
  const loose = edited.map((f) => ({ file: f.file.split('/').at(-1)!, text: f.text }));
  const fromFiles = run(loose);
  writeFileSync(join(dir, 'loose.inputs.json'), JSON.stringify(fromFiles));
  for (const f of loose) writeFileSync(join(dir, f.file), f.text);
  assert.match(cli(join(dir, 'loose.inputs.json'), ...loose.map((f) => join(dir, f.file)), join(root, 'machines/square/cartridge.bin')), /in the recording's end state/);
});

test('sound: one sample per strobe, signed', () => {
  const s = session();
  assert.deepEqual(Array.from(s.run(120).audio[0].channels[0]), new Array(10).fill(0));
  s.setInput('buttons', 0b10000n);
  const samples = Array.from(s.run(12 * 64).audio[0].channels[0]);
  assert.equal(samples.length, 64);
  assert.deepEqual(samples.slice(20, 24), [-8192, -8192, 8192, 8192]); // the tone counter's bit 5 turns at 32 samples
});

test('storage: the host loads and reads save memory; outputs report the last tick', () => {
  const s = session();
  s.load('counter', new Uint8Array([0xff, 0x01]));
  s.run(FRAME + 1);
  assert.deepEqual(Array.from(s.read('counter')), [0x00, 0x02]);
  assert.equal(s.output('frame_count'), 0x200n);
  s.load('counter', new Uint8Array([0x07])); // half of the element: the rest is 0
  assert.deepEqual(Array.from(s.read('counter')), [0x07, 0x00]);
  assert.throws(() => s.load('counter', new Uint8Array(3)), /do not fit/);
  assert.throws(() => s.load('screen', new Uint8Array(1)), /no host media or save memory/);
  assert.throws(() => s.setInput('frame_count', 1n), /not an input/);
  assert.throws(() => s.setInput('buttons', 32n), /does not fit in u5/);
});

test('the PC with the CGA tells the host that its display showed its 640 x 200 pixels in a 4:3 picture; with the EGA or the VGA, the card gives the size and shape in each frame', () => {
  const [v] = new Session(machineDesign('ibm_pc_xt', 'ibmpc')).info.video;
  assert.deepEqual(v, { name: 'screen', width: 640, height: 200, pixelShape: { across: 5, down: 12 } });
  const size = shownSize(v.width, v.height, v.pixelShape);
  assert.equal(size.width * 3, size.height * 4);
  for (const [component, width, height] of [['ibm_pc_xt_ega', 640, 350], ['ibm_pc_xt_vga', 640, 480]] as const) {
    assert.deepEqual(new Session(machineDesign(component, 'ibmpc')).info.video, [{ name: 'screen', width, height, pixelShape: null }]);
  }
});

test('a point on a picture shown in any shape gives the pixel under it, and a point off it the nearest pixel', () => {
  // 640 x 200 pixels of shape 5:12 shown 800 x 600: each pixel is 1.25 wide and 3 tall.
  assert.deepEqual(pixelAt(0, 0, 800, 600, 640, 200), { column: 0, row: 0 });
  assert.deepEqual(pixelAt(1.24, 2.99, 800, 600, 640, 200), { column: 0, row: 0 });
  assert.deepEqual(pixelAt(1.25, 3, 800, 600, 640, 200), { column: 1, row: 1 });
  assert.deepEqual(pixelAt(400, 300, 800, 600, 640, 200), { column: 320, row: 100 });
  assert.deepEqual(pixelAt(799.9, 599.9, 800, 600, 640, 200), { column: 639, row: 199 });
  assert.deepEqual(pixelAt(-5, 700, 800, 600, 640, 200), { column: 0, row: 199 });
});

// A machine whose ROM of up to 16 two-byte elements wraps within the size of the content the host loads, which the
// host gives it in `size` (host media ... length).
const SIZED = `component t {
  out first_past: u16;
  mem rom: u16[16];
  reg size: u5;
  comb { first_past = rom[size == 0 ? 0 : (5'd16 % size)[3:0]]; }
  tick { }
  host media cartridge(memory = rom, length = size);
}`;

test("a host media memory's length register is the number of elements that each load fills, on every tier", () => {
  for (const tier of [interpreter, compiled, closures, wasm] as Tier[]) {
    const s = new Session(elaborate([{ file: 'sized.ugm', text: SIZED }], 't'), tier);
    assert.equal(s.machine.reg('size'), 0n, 'before any load');
    s.load('cartridge', Uint8Array.from([1, 0, 2, 0, 3, 0]));
    assert.equal(s.machine.reg('size'), 3n);
    s.machine.settle();
    assert.equal(s.machine.signal('first_past'), 2n, 'element 16 mod 3 of the content');
    s.load('cartridge', new Uint8Array(32));
    assert.equal(s.machine.reg('size'), 16n);
    s.load('cartridge', new Uint8Array(0));
    assert.equal(s.machine.reg('size'), 0n);
  }
  const bad = (length: string): string => SIZED.replace('length = size', length);
  assert.throws(() => elaborate([{ file: 'sized.ugm', text: bad('length = first_past') }], 't'), /"length" is a register/);
  assert.throws(() => elaborate([{ file: 'sized.ugm', text: bad('length = size').replace('reg size: u5', 'reg size: u4').replace(/comb \{[^}]*\}/, 'comb { first_past = 0; }') }], 't'), /too narrow/);
});
