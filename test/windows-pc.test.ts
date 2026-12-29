// The PC with Windows through the host boundary, with programs made here (checks/windows-program.ts): the evidence of
// machines/windows-pc/claims.json compares what functions give and draw with Microsoft's Windows, and has no test of keys and the mouse
// as a host gives them, of the speakers, of a program that comes with other files, of files that stay when the program has ended, or of
// what is said about a program that cannot go on.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { wav } from '../checks/scratch-projects.ts';
import { program } from '../checks/windows-cases.ts';
import { On } from '../checks/windows-d3d-cases.ts';
import { On7 } from '../checks/windows-d3d7-cases.ts';
import { FONTS } from '../checks/windows-japanese-cases.ts';
import { Files } from '../checks/windows-model-cases.ts';
import { libraries, Program, words, type There } from '../checks/windows-program.ts';
import { resultsOf, windows } from '../checks/windows-recorded.ts';
import { RESULTS } from '../checks/windows-results.ts';
import { form, IMA, wav as wavFile } from '../checks/windows-sound-cases.ts';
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
let served: ReturnType<typeof servedBytes> | null = null;
const fonts = async (name: string): Promise<Uint8Array> => { await (served ??= servedBytes(setups)); return servedMedium(setups, name); };
async function running(file: Uint8Array): Promise<Session> {
  const s = new Session(design, wasm);
  s.load('fonts', await fonts('liberation_fonts'));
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

// The samples of the left speaker, from the first that is not 0 to the last, and how often they rise through 0: once in each wave.
function heardIn(out: RunOutput): { samples: number; waves: number } {
  const left = out.audio.flatMap((a) => [...a.channels[0]]);
  const [from, to] = [left.findIndex((v) => v !== 0), left.length - 1 - [...left].reverse().findIndex((v) => v !== 0)];
  return { samples: from < 0 ? 0 : to - from, waves: left.filter((v, i) => i > 0 && v > 0 && left[i - 1] <= 0).length };
}
const RATE = 22050;
const tone = Float64Array.from({ length: RATE / 2 }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 441 * i) / RATE));

test('Windows PC: a sound is heard with its frequency and its length', async () => {
  const s = await running(windowed((p, paint) => {
    p.call('PlaySoundA', wav(tone, RATE), 0, 4);       // from memory, and waits until it is over
    paint(0x00FF00);
  }));
  const out = s.run(2 * SECOND);
  const { samples, waves } = heardIn(out);
  assert.ok(Math.abs(samples - 22050) < 100, `${samples} samples of 44100 in a second`);
  assert.ok(Math.abs(waves - 220) <= 2, `${waves} waves`);
  assert.equal(colour(last(out), 10, 10), '00ff00');
});

// A sound in a .wav file, in steps of 4 bits (IMA ADPCM), each of which is the one that comes nearest.
function wavOfSteps(samples: Float64Array, rate: number): Uint8Array {
  const f = form(IMA, 1, rate, 512);
  const [bytes, size] = [[] as number[], Array.from({ length: 89 }, (_, i) => Math.min(32767, Math.round(7 * 1.1 ** i)))];
  let [is, grade] = [0, 0];
  for (let i = 0; i < samples.length;) {
    bytes.push(is & 255, (is >> 8) & 255, grade, 0);
    i++;
    for (let k = 0; k < 1016; k++, i++) {
      const off = Math.round((samples[i] ?? 0) * 32767) - is;
      const step = Math.min(7, Math.floor((Math.abs(off) * 4) / size[grade]));
      is = Math.max(-32768, Math.min(32767, is + Math.sign(off) * Math.floor(((2 * step + 1) * size[grade]) / 8)));
      grade = Math.max(0, Math.min(88, grade + (step < 4 ? -1 : 2 * step - 6)));
      const four = step | (off < 0 ? 8 : 0);
      if (k & 1) bytes[bytes.length - 1] |= four << 4; else bytes.push(four);
    }
  }
  return wavFile(f, Uint8Array.from(bytes));
}

test('Windows PC: a packed sound in a file and a tune are played by the words that ask for them', async () => {
  // Opens the file, plays it to its end, and then shows as a colour what state it is in.
  const playing = (name: string, bytes: Uint8Array): Promise<Session> => running(zip([{ name: 'game/play.exe', bytes: windowed((p, paint) => {
    const to = p.space(16);
    for (const line of [`open "${name}" alias music`, 'play music wait', 'status music mode']) p.call('mciSendStringA', line, to, 16, 0);
    paint({ at: to });
  }) }, { name: `game/${name}`, bytes }]));
  const packed = (await playing('tone.wav', wavOfSteps(tone, RATE))).run(2 * SECOND);
  const is = heardIn(packed);
  assert.ok(Math.abs(is.samples - 22050) < 1100, `${is.samples} samples of 44100 in a second`);
  assert.ok(Math.abs(is.waves - 220) <= 4, `${is.waves} waves`);
  assert.equal(colour(last(packed), 10, 10), '73746f'); // "sto", the first letters of "stopped"
  // One note, the A of 440 Hz, for half a second.
  const letters = (text: string): number[] => [...text].map((c) => c.charCodeAt(0));
  const track = [0, 0xC0, 80, 0, 0x90, 69, 100, 0x83, 0x60, 0x80, 69, 0, 0, 0xFF, 0x2F, 0];
  const tune = Uint8Array.from([...letters('MThd'), 0, 0, 0, 6, 0, 0, 0, 1, 1, 0xE0, ...letters('MTrk'), 0, 0, 0, track.length, ...track]);
  const { samples, waves } = heardIn((await playing('tune.mid', tune)).run(1.5 * SECOND));
  assert.ok(Math.abs(waves - 440 * (samples / 44100)) <= 30 && samples > 20000, `${waves} waves in ${samples} samples`);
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

test('Windows PC: what Direct3D 7 draws comes to the screen that DirectDraw has, in the colour that a file of models tells', async () => {
  const p = new Program(known);
  const on = new On7(p);
  const [list, colours] = [p.space(4), p.space(4)];
  const files = new Files(p);
  files.templates('template Colours { <00000001-1234-5678-9abc-def012345678> DWORD n; array DWORD v[n]; }');
  files.tells(files.reader, 'XFile_CreateEnumObject', 'models/two.x', 0, list);
  files.tells(files.next({ at: list }), 'XData_GetData', 'v', 0, colours);
  const [first, second] = [p.space(4), p.space(4)];
  p.call('RtlMoveMemory', first, { at: colours }, 4);
  p.call('InterlockedExchangeAdd', colours, 4);
  p.call('RtlMoveMemory', second, { at: colours }, 4);
  on.do('Clear', 0, 0, 1, { at: first }, 0, 0);
  on.do('Clear', 1, words(0, 24, 24, 48), 1, { at: second }, 0, 0); // the lower left quarter of a picture of 48 by 48 dots
  const screen = on.surface(0, 0, 22, 0x200);
  on.of('Surface', screen, 'Blt', words(0, 0, 48, 48), on.target, 0, 0x1000000, 0);
  p.call('Sleep', 60_000);
  const text = 'xof 0302txt 0032\n// two colours\nColours { 2; 255, 16711680; }';
  const f = last((await running(zip([{ name: 'a.exe', bytes: p.build() }, { name: 'models/two.x', bytes: new TextEncoder().encode(text) }]))).run(SECOND));
  assert.deepEqual([colour(f, 2, 2), colour(f, 46, 46), colour(f, 2, 46), colour(f, 22, 26), colour(f, 26, 26)], ['0000ff', '0000ff', 'ff0000', 'ff0000', '0000ff']);
});

test('Windows PC: the computer rests while a program only looks at a place in memory, and not while its loop also writes', async () => {
  const s = await running(windowed((p, paint) => {
    const [first, second, passes] = [p.space(4), p.space(4), p.space(4)];
    const comes = p.routine(0x8B, 0x44, 0x24, 0x0C, 0xC6, 0x00, 1, 0xC2, 0x14, 0);                 // writes 1 to where its third argument says
    const looks = p.routine(0x8B, 0x44, 0x24, 4, 0x8A, 0x08, 0x84, 0xC9, 0x74, 0xFA, 0xC2, 4, 0);  // reads that place until it is not 0
    const counts = p.routine(0x8B, 0x44, 0x24, 4, 0x8B, 0x54, 0x24, 8, 0xFF, 0x02, 0x8A, 0x08, 0x84, 0xC9, 0x74, 0xF8, 0xC2, 8, 0); // counts its readings
    for (const [colour, routine, place] of [[0x0000FF, looks, first], [0x00FF00, counts, second]]) {
      paint(colour);
      p.call('timeSetEvent', 200, 0, { at: comes }, place, 0);
      p.call(routine, place, ...(routine === counts ? [passes] : []));
    }
    paint({ at: passes });
  }));
  // Of the ticks in which the window has this colour, how many in 100 the computer rests.
  const rests = (of: string): number => {
    let [n, resting, seen] = [0, 0, ''];
    for (let i = 0; i < 1000 && seen !== of; i++) seen = colour(last(s.run(SECOND / 100)) ?? { rgba: new Uint8Array(4), width: 1 }, 0, 0);
    for (; n < 100; n++) { s.run(3203); if (s.machine.reg('rest_n') !== 0n) resting++; }
    return resting;
  };
  assert.ok(rests('ff0000') > 90);
  assert.equal(rests('00ff00'), 0);
  const f = last(s.run(SECOND / 2));
  assert.ok(Number.parseInt(colour(f, 0, 0).slice(4), 16) >= 4, colour(f, 0, 0)); // 4 * 65536 readings or more in 200 ms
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

const JAPAN = 'windows_pc(LANGUAGE = 0x411)';
test('Windows PC of Japan: letters are as wide as those of the fonts of Microsoft', async () => {
  const { run } = await windows({ text: async (file) => readFileSync(join(root, file), 'utf8') }, JAPAN, await fonts('japanese_fonts'));
  const p = program(FONTS, known);
  const [got, right] = [resultsOf(p, run(p)), RESULTS[FONTS.name]];
  // In letters of 13 dots, one of Microsoft's goes on by a dot less.
  assert.deepEqual(p.cases.filter((_, i) => got[i] === null || got[i] !== right[i]).map((c) => c.name),
    ['MS PGothic -13 400: how wide texts are', 'MS PGothic -13 400: how much of a text has room', 'no name -13 400: how wide texts are', 'no name -13 400: how much of a text has room']);
});

test('Windows PC of Japan: a program finds files by their names in Japanese, and shows Japanese text', async () => {
  const p = new Program(known);
  const [name, text] = [Uint8Array.of(0x93, 0xfa, 0x96, 0x7b, 0x5c, 0x95, 0x5c, 0x2e, 0x74, 0x78, 0x74, 0), Uint8Array.of(0x93, 0xfa, 0x96, 0x7b)]; // in code page 932, where the last byte of the letter before .txt is a \\
  const dc = p.call('GetDC', p.call('CreateWindowExA', 0, 'STATIC', 'UGM', POPUP_VISIBLE_NOTIFY, 0, 0, 320, 200, 0, 0, 0, 0));
  p.call('FillRect', dc, words(0, 0, 320, 200), p.call('GetStockObject', 0));
  const file = p.call('CreateFileA', name, 0x80000000, 1, 0, 3, 0, 0);
  const at = p.space(8);
  p.call('ReadFile', file, at, 4, p.space(4), 0);
  p.call('SelectObject', dc, p.call('CreateFontA', 64, 0, 0, 0, 400, 0, 0, 0, 128, 0, 0, 0, 0, 'MS Gothic'));
  p.call('TextOutA', dc, 0, 0, at, 4);
  p.call('Sleep', 60_000);
  const s = new Session(machineDesign(JAPAN, 'windows-pc'), wasm);
  s.load('fonts', await fonts('japanese_fonts'));
  s.load('program', zip([{ name: 'a.exe', bytes: p.build() }, { name: '\u65e5\u672c/\u8868.txt', bytes: text }]));
  const f = last(s.run(SECOND));
  // The two letters have an upright line on the left of the first and one in the middle of the second.
  const dark = (x: number): number => Array.from({ length: 64 }, (_, y) => y).filter((y) => parseInt(colour(f, x, y).slice(0, 2), 16) < 128).length;
  const columns = Array.from({ length: 160 }, (_, x) => dark(x));
  assert.deepEqual([columns.slice(0, 32).some((n) => n > 40), columns.slice(64 + 28, 64 + 36).some((n) => n > 40), columns.slice(128).some((n) => n > 0)], [true, true, false], columns.join(' '));
});
