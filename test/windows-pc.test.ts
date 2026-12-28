// The PC with Windows through the host boundary, with programs made here (checks/windows-program.ts): the evidence of
// machines/windows-pc/claims.json compares what functions give and draw with Microsoft's Windows, and has no test of keys and the mouse
// as a host gives them, of the speakers, of a program that comes with other files, of files that stay when the program has ended, or of
// what is said about a program that cannot go on.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { wav } from '../checks/scratch-projects.ts';
import { On } from '../checks/windows-d3d-cases.ts';
import { libraries, Program, words, type There } from '../checks/windows-program.ts';
import { Session, type RunOutput } from '../src/index.ts';
import { wasm } from '../src/wasm.ts';
import { servedBytes, servedMedium } from '../web/build.ts';
import { parseSetups } from '../web/setup.ts';
import { zip } from '../web/zip.ts';
import { machineDesign, root } from './load.ts';

const SECOND = 3200 * 1000;
const design = machineDesign('windows_pc', 'windows-pc');
const known = libraries(readFileSync(join(root, 'machines/windows-pc/api.ugm'), 'utf8'));
const setups = parseSetups(JSON.parse(readFileSync(join(root, 'machines/windows-pc/setups.json'), 'utf8')), 'machines/windows-pc/setups.json', () => new Uint8Array(0));
let fonts: Promise<Uint8Array> | null = null;
async function running(file: Uint8Array): Promise<Session> {
  const s = new Session(design, wasm);
  s.load('fonts', await (fonts ??= servedBytes(setups).then(() => servedMedium(setups, 'liberation_fonts'))));
  s.load('program', file);
  return s;
}
const last = (out: RunOutput) => out.frames[out.frames.length - 1];
const colour = (f: ReturnType<typeof last>, x: number, y: number): string => [...f.rgba.subarray((y * f.width + x) * 4, (y * f.width + x) * 4 + 3)].map((v) => v.toString(16).padStart(2, '0')).join('');

const [POPUP_VISIBLE_NOTIFY, WM_KEYDOWN, WM_LBUTTONDOWN] = [0x90000100, 0x100, 0x201];
// A program with a window of 320 by 200 dots, whose colour it changes; it ends after a minute.
function windowed(then: (p: Program, paint: (colour: number | There, l?: number, t?: number, r?: number, b?: number) => void) => void): Uint8Array {
  const p = new Program(known);
  const dc = p.call('GetDC', p.call('CreateWindowExA', 0, 'STATIC', 'UGM', POPUP_VISIBLE_NOTIFY, 0, 0, 320, 200, 0, 0, 0, 0));
  const paint = (c: number | There, l = 0, t = 0, r = 320, b = 200): void => { p.call('FillRect', dc, words(l, t, r, b), p.call('CreateSolidBrush', c)); };
  then(p, paint);
  p.call('Sleep', 60_000);
  return p.build();
}
// Waits for a message of that kind, and gives where its two arguments are.
function wait(p: Program, message: number): [There, There] {
  const at = p.space(28);
  p.call('GetMessageA', at, 0, message, message);
  return [{ at: at + 8 }, { at: at + 12 }];
}

test('Windows PC: a program gets the keys and the clicks that a host gives', async () => {
  const s = await running(windowed((p, paint) => {
    paint(0x0000FF);                                   // red
    paint(wait(p, WM_KEYDOWN)[0]);                     // the red of the colour is the key's number
    paint(wait(p, WM_LBUTTONDOWN)[1], 0, 0, 160, 200); // its red and green are the lowest 16 bits, x; its blue is y
  }));
  const f = last(s.run(SECOND));
  assert.deepEqual([f.width, f.height, colour(f, 0, 0), colour(f, 319, 199)], [320, 200, 'ff0000', 'ff0000']);
  s.setInput('keys', 1n << BigInt(design.host.places[0].usages.indexOf(0x4f))); // the arrow to the right (USB HID usage)
  assert.equal(colour(last(s.run(SECOND / 5)), 10, 10), '270000'); // VK_RIGHT
  s.setInput('keys', 0n);
  s.setInput('mouse_x', 300n);
  s.setInput('mouse_y', 100n);
  s.run(SECOND / 20);
  s.setInput('mouse_buttons', 1n);
  const clicked = last(s.run(SECOND / 5));
  assert.deepEqual([colour(clicked, 10, 10), colour(clicked, 200, 10)], ['2c0164', '270000']); // 300 is 0x12C, 100 is 0x64
});

test('Windows PC: a sound is heard with its frequency and its length', async () => {
  const RATE = 22050;
  const tone = wav(Float64Array.from({ length: RATE / 2 }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 441 * i) / RATE)), RATE);
  const s = await running(windowed((p, paint) => {
    p.call('PlaySoundA', tone, 0, 4);                  // from memory, and waits until it is over
    paint(0x00FF00);
  }));
  const out = s.run(2 * SECOND);
  const left = out.audio.flatMap((a) => [...a.channels[0]]);
  const [from, to] = [left.findIndex((v) => v !== 0), left.length - 1 - [...left].reverse().findIndex((v) => v !== 0)];
  assert.ok(Math.abs(to - from - 22050) < 100, `${to - from} samples of 44100 in a second`);
  const rises = left.filter((v, i) => i > 0 && v > 0 && left[i - 1] <= 0).length;
  assert.ok(Math.abs(rises - 220) <= 2, `${rises} waves`);
  assert.equal(colour(last(out), 10, 10), '00ff00');
});

test('Windows PC: a program reads a file of its folder, and finds in a later run what it wrote', async () => {
  // Reads four bytes of the file, shows them as a colour, and writes the colour yellow there.
  const file = windowed((p, paint) => {
    const at = p.space(4);
    const open = p.call('CreateFileA', 'data\\colour.dat', 0xC0000000, 0, 0, 3, 0, 0);
    p.call('ReadFile', open, at, 4, p.space(4), 0);
    p.call('SetFilePointer', open, 0, 0, 0);
    p.call('WriteFile', open, words(0x00FFFF), 4, p.space(4), 0);
    p.call('CloseHandle', open);
    paint({ at });
  });
  const folder = zip([{ name: 'game/play.exe', bytes: file }, { name: 'game/data/colour.dat', bytes: words(0xFF0000) }]);
  const s = await running(folder);
  assert.equal(colour(last(s.run(SECOND)), 10, 10), '0000ff');
  const again = await running(folder);
  again.load('saved', s.content('saved'));
  assert.equal(colour(last(again.run(SECOND)), 10, 10), 'ffff00');
});

test('Windows PC: a program finds the folder of a file whose .zip does not name the folder', async () => {
  const program = windowed((p, paint) => {
    const at = p.space(320);
    paint(p.call('FindFirstFileA', 'pic*', at));
    paint({ at }, 0, 0, 160);                          // the red of the colour is what the file is
    paint({ at: at + 44 }, 0, 100, 160);               // the first letters of its name
  });
  const f = last((await running(zip([{ name: 'game/a.exe', bytes: program }, { name: 'game/pictures/small/one.bin', bytes: new Uint8Array(9) }]))).run(SECOND));
  assert.deepEqual([colour(f, 0, 0), colour(f, 0, 199)], ['100000', '706963']); // FILE_ATTRIBUTE_DIRECTORY; p, i, c
});

test('Windows PC: what OpenGL draws comes to a window when the program shows it', async () => {
  const p = new Program(known);
  const dc = p.call('GetDC', p.call('CreateWindowExA', 0, 'STATIC', 'UGM', POPUP_VISIBLE_NOTIFY, 0, 0, 320, 200, 0, 0, 0, 0));
  const form = new Uint8Array(40);
  form.set([40, 0, 1, 0, 0x25, 0, 0, 0, 0, 32]);       // two pictures, of which one is shown, on a window
  p.call('SetPixelFormat', dc, p.call('ChoosePixelFormat', dc, form), form);
  p.call('wglMakeCurrent', dc, p.call('wglCreateContext', dc));
  const f = (v: number): number => new Uint32Array(Float32Array.of(v).buffer)[0];
  p.call('glClearColor', 0, 0, f(1), 0);
  p.call('glClear', 0x4000);
  p.call('glColor3f', f(1), 0, 0);
  p.call('glRectf', f(-1), f(-1), 0, 0);               // the lower left quarter
  p.call('Sleep', 1500);
  p.call('SwapBuffers', dc);
  p.call('Sleep', 60_000);
  const s = await running(p.build());
  const before = last(s.run(SECOND));
  assert.notEqual(colour(before, 10, 190), 'ff0000');
  const after = last(s.run(SECOND));
  assert.deepEqual([colour(after, 10, 190), colour(after, 10, 10), colour(after, 310, 190), colour(after, 159, 100), colour(after, 160, 100)], ['ff0000', '0000ff', '0000ff', 'ff0000', '0000ff']);
});

test('Windows PC: what Direct3D draws comes to a window, as large as that is, when the program shows it', async () => {
  const p = new Program(known);
  const on = new On(p);                                // a picture of 48 by 48 dots, for a window of 64 by 64
  on.wipe(0x0000FF);
  on.do('Clear', 1, words(0, 24, 24, 48), 1, 0xFF0000, 0, 0); // the lower left quarter
  p.call('Sleep', 1500);
  on.do('Present', 0, 0, 0, 0);
  p.call('Sleep', 60_000);
  const s = await running(p.build());
  const before = last(s.run(SECOND));
  assert.notEqual(colour(before, 2, 62), 'ff0000');
  const after = last(s.run(SECOND));
  assert.deepEqual([colour(after, 2, 62), colour(after, 2, 2), colour(after, 62, 62), colour(after, 30, 34), colour(after, 34, 34)], ['ff0000', '0000ff', '0000ff', 'ff0000', '0000ff']);
});

test('Windows PC: a program that cannot go on says why, and one that ended says so', async () => {
  const said = async (more: (p: Program) => void): Promise<string> => {
    const p = new Program(new Map([...known, ['Anything', 'NOWHERE']]));
    more(p);
    const f = last((await running(p.build())).run(SECOND / 2));
    assert.deepEqual([f.width, f.height], [640, 200]);
    const dots = Array.from({ length: 640 * 200 }, (_, i) => (f.rgba[i * 4] > 128 ? 1 : 0));
    assert.ok(dots.filter((v) => v).length > 200, 'something is written');
    return dots.join('');
  };
  const ended = await said(() => {});
  assert.equal(await said((p) => p.call('Sleep', 10)), ended);
  const lacks = await said((p) => p.call('Anything'));
  assert.notEqual(lacks, ended);
});
