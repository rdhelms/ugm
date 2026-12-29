// The web page through the host boundary, with pages written here: the evidence of machines/web-page/claims.json covers drawing on a
// canvas, and has no test of the keys, the mouse, the speaker, what is kept, where elements stand, or what a page can reach.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { Session } from '../src/index.ts';
import { wasm } from '../src/wasm.ts';
import { zip } from '../web/zip.ts';
import { machineDesign } from './load.ts';

const MS = 384; // ticks in a millisecond
const design = machineDesign('web_page(MIB = 64)', 'web-page');
const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
const html = (program: string, body = ''): string => `<!DOCTYPE html><meta charset="utf-8"><style>body { margin: 0 }</style>${body}<script>${program}</script>`;

// A page, and what its programs wrote to the console. It gets no fonts.
function page(file: Uint8Array): { s: Session; printed: () => string } {
  let machine: ReturnType<typeof wasm> | null = null;
  const s = new Session(design, (d) => (machine = wasm(d)));
  s.setInput('now', 1_766_800_000n);
  s.load('game', file);
  const printed = (): string => Array.from({ length: Number(machine!.reg('said_n')) }, (_, i) => String.fromCharCode(Number(machine!.memValue(machine!.memSlot('said'), i)))).join('').trimEnd();
  return { s, printed };
}

const place = (s: Session, usage: number): bigint => 1n << BigInt(s.info.places[0].usages.indexOf(usage));

test('web page: a program is told of keys and of the mouse, and of what it can do about them', () => {
  const { s, printed } = page(bytes(html(`
    for (const t of ['keydown', 'keyup']) addEventListener(t, e => console.log(t, e.key, e.code, e.keyCode, e.repeat));
    const box = document.getElementById('box');
    for (const t of ['mousedown', 'mouseup', 'click']) box.addEventListener(t, e => console.log(t, e.offsetX, e.clientY, e.button));
    addEventListener('mousemove', e => { if (e.target.id !== 'box') console.log('beside it'); });`,
  '<div id="box" style="position: absolute; left: 100px; top: 50px; width: 80px; height: 60px"></div>')));
  s.run(300 * MS);
  const set = (name: string, v: bigint): void => {
    s.setInput(name, v);
    s.run(40 * MS);
  };
  set('keys', place(s, 0x50)); // the left arrow
  set('keys', 0n);
  set('keys', place(s, 0xe1)); // Shift, and a
  set('keys', place(s, 0xe1) | place(s, 0x04));
  set('keys', 0n);
  set('mouse_x', 20n);
  s.setInput('mouse_x', 130n);
  set('mouse_y', 70n);
  set('mouse_buttons', 1n);
  set('mouse_buttons', 0n);
  assert.deepEqual(printed().split('\n').filter((l, i, all) => l !== all[i - 1]), [
    'keydown ArrowLeft ArrowLeft 37 false', 'keyup ArrowLeft ArrowLeft 37 false', 'keydown Shift ShiftLeft 16 false', 'keydown A KeyA 65 false',
    ...['keyup Shift ShiftLeft 16 false', 'keyup a KeyA 65 false'], 'beside it', 'mousedown 30 70 0', 'mouseup 30 70 0', 'click 30 70 0',
  ]);
});

test('web page: elements stand where their styles put them', () => {
  const { s, printed } = page(bytes(html(`
    for (const id of ['a', 'b', 'c', 'd', 'e', 'f']) { const r = document.getElementById(id).getBoundingClientRect(); console.log(id, r.x, r.y, r.width, r.height); }`,
  `<style>div { box-sizing: border-box }</style>
   <div id="a" style="width: 50%; margin: 10px auto; padding: 5px; border: 1px solid; height: 30px"></div>
   <div style="display: flex; justify-content: space-between; width: 600px"><div id="b" style="flex: 1; height: 20px"></div><div id="c" style="flex: 0 0 25%"></div></div>
   <div style="display: grid; grid-template-columns: 100px 1fr 2fr; gap: 10px; width: 420px"><div></div><div></div><div id="d" style="height: 40px"></div></div>
   <div id="e" style="position: fixed; right: 5px; bottom: 5px; width: 10vw; height: 10vh"></div>
   <div id="f" style="float: right; width: 30px; height: 30px; transform: translateX(-10px) scale(2)"></div>`)));
  s.run(300 * MS);
  assert.deepEqual(printed().split('\n'), ['a 320 10 640 30', 'b 0 50 450 20', 'c 450 50 150 20', 'd 220 70 200 40', 'e 1147 643 128 72', 'f 1225 95 60 60']);
});

test('web page: a sound has the frequency that a program gives it', () => {
  const { s } = page(bytes(html('const c = new AudioContext(), o = c.createOscillator(); o.frequency.value = 440; o.connect(c.destination); o.start(); c.resume();')));
  s.run(200 * MS);
  s.setInput('mouse_buttons', 1n); // a browser lets a page be heard once the person did something with it
  s.run(300 * MS);
  const level = s.run(500 * MS).audio.flatMap((sound) => [...sound.channels[0]]);
  const rises = level.filter((v, i) => i > 0 && v > 0 && level[i - 1] <= 0).length;
  assert.ok(Math.abs(rises - 220) <= 1, `${rises} waves in half a second`);
});

test('web page: what a program keeps is there when the page is opened again', () => {
  const file = bytes(html("localStorage.n = Number(localStorage.getItem('n')) + 1; console.log('opened ' + localStorage.n);"));
  const first = page(file);
  first.s.run(300 * MS);
  assert.equal(first.printed(), 'opened 1');
  const second = page(file);
  second.s.load('storage', first.s.read('storage'));
  second.s.run(300 * MS);
  assert.equal(second.printed(), 'opened 2');
});

test('web page: a program of an archive reaches the files beside it, and nothing else', () => {
  const { s, printed } = page(zip([
    { name: 'game/index.html', bytes: bytes('<script type="module" src="js/main.js"></script>') },
    { name: 'game/js/main.js', bytes: bytes("import { name } from './part.js'; console.log(name); fetch('data.json').then(r => r.json()).then(d => console.log(d.level)); fetch('https://example.org/').catch(e => console.log(e.name));") },
    { name: 'game/js/part.js', bytes: bytes("export const name = 'part';") },
    { name: 'game/data.json', bytes: bytes('{"level": 3}') },
  ]));
  s.run(500 * MS);
  assert.deepEqual(printed().split('\n').sort(), ['3', 'TypeError', 'part']);
});

test('web page: WebGL draws where a program of the page says, over what is behind it', () => {
  const { s, printed } = page(bytes(html(`
    const c = document.getElementById('c'), g = c.getContext('webgl'), P = g.createProgram();
    const add = (kind, text) => { const o = g.createShader(kind); g.shaderSource(o, text); g.compileShader(o); g.attachShader(P, o); };
    add(g.VERTEX_SHADER, 'attribute vec2 at; varying vec2 v; void main() { v = at; gl_Position = vec4(at, 0, 1); }');
    add(g.FRAGMENT_SHADER, 'precision mediump float; varying vec2 v; uniform vec3 colour; void main() { if (v.x > 0.5) discard; gl_FragColor = vec4(colour * (v.y < 0.0 ? 1.0 : 0.2), 1); }');
    g.linkProgram(P);
    g.useProgram(P);
    g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer());
    g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), g.STATIC_DRAW);
    g.enableVertexAttribArray(0);
    g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0);
    g.uniform3f(g.getUniformLocation(P, 'colour'), 1, 0.4, 0);
    g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
    const dot = (x, y) => { const d = new Uint8Array(4); g.readPixels(x, y, 1, 1, g.RGBA, g.UNSIGNED_BYTE, d); return d.join(); };
    console.log(dot(10, 10), dot(10, 90), dot(90, 10), g.getError());`,
  '<body style="background: #0000ff"><canvas id="c" width="100" height="100" style="display: block"></canvas>')));
  const { frames } = s.run(500 * MS);
  assert.equal(printed(), '255,102,0,255 51,20,0,255 0,0,0,0 0');
  const picture = frames.at(-1)!;
  const at = (x: number, y: number): string => [...picture.rgba.subarray((y * picture.width + x) * 4, (y * picture.width + x) * 4 + 3)].join();
  assert.deepEqual([at(10, 90), at(10, 10), at(90, 90), at(200, 50)], ['255,102,0', '51,20,0', '0,0,255', '0,0,255']); // a canvas's rows are counted from its top, and WebGL's from its bottom
});

test('web page: a program given to eval sees the names of the function that gives it', () => {
  const { s, printed } = page(bytes(html("const f = n => { let m = 2; eval('m += n; var k = m * 2'); return [m, k]; }; console.log(f(3).join()); const elsewhere = eval; console.log(elsewhere('typeof f + typeof m'));")));
  s.run(300 * MS);
  assert.deepEqual(printed().split('\n'), ['5,10', 'functionundefined']);
});

test('web page: a page goes on to another page of its archive', () => {
  const { s, printed } = page(zip([
    { name: 'index.html', bytes: bytes("<script>console.log('first'); setTimeout(() => { location.href = 'sub/next.html?n=2'; }, 50);</script>") },
    { name: 'sub/next.html', bytes: bytes("<script>console.log('next', location.search, typeof first); console.log(Number.isInteger(Date.now()));</script>") },
  ]));
  s.run(600 * MS);
  assert.deepEqual(printed().split('\n'), ['first', 'next ?n=2 undefined', 'true']);
});
