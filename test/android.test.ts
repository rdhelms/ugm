// The Android phone through the host boundary, with apps written here: the evidence of machines/android/claims.json covers what Android's
// library answers and what is drawn, and has no test of the keys, the touches, the slant and the characters that an app is told, of the
// speaker, of what is kept, or of what is said about a file that holds no app.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { entries } from '../checks/android-library.ts';
import { classLibrary, PHONE } from '../checks/android-recorded.ts';
import { Program } from '../checks/java-compiler.ts';
import { javaDesign } from '../checks/java-programs.ts';
import { Session } from '../src/index.ts';
import { wasm } from '../src/wasm.ts';
import { zip } from '../web/zip.ts';
import { nodeEnv } from './corpus.ts';

const MS = 353; // ticks in a millisecond
const design = await javaDesign(nodeEnv, 'android', PHONE);
const leaning = await javaDesign(nodeEnv, 'android(TILT = 1)', PHONE); // the arrows hold it at a slant
const library = await classLibrary(nodeEnv);
const known = new Map<string, Uint8Array>();
for (const e of entries(library)) if (e.name.endsWith('.class')) known.set(e.name.slice(0, -6), await e.read());

// An app's description of itself, in the binary form of XML that Android reads: one activity, UGM's class `Game`.
const NAME = 0x01010003, LEAST = 0x0101020c; // Android's numbers for the attributes android:name and android:minSdkVersion
function description(least: number): Uint8Array {
  const SPACE = 'http://schemas.android.com/apk/res/android';
  const words = ['name', 'minSdkVersion', 'android', SPACE, 'manifest', 'package', 'ugm.game', 'application', 'activity', '.Game',
    'uses-sdk', 'intent-filter', 'action', 'android.intent.action.MAIN', 'category', 'android.intent.category.LAUNCHER'];
  const NONE = 0xffffffff;
  const at = (w: string): number => words.indexOf(w);
  const u16 = (...v: number[]): number[] => v.flatMap((x) => [x & 255, x >> 8 & 255]);
  const u32 = (...v: number[]): number[] => v.flatMap((x) => [x & 255, x >>> 8 & 255, x >>> 16 & 255, x >>> 24]);
  const chunk = (type: number, head: number[], body: number[]): number[] => [...u16(type, 8 + head.length), ...u32(8 + head.length + body.length), ...head, ...body];
  const texts: number[] = [];
  const places = words.map((w) => {
    const p = texts.length;
    texts.push(...u16(w.length, ...[...w].map((c) => c.charCodeAt(0)), 0));
    return p;
  });
  while (texts.length % 4) texts.push(0);
  const node = (type: number, body: number[]): number[] => chunk(type, u32(1, NONE), body);
  const element = (name: string, value: string | number | null, ...inside: number[][]): number[] => {
    const attribute = value === null ? [] : typeof value === 'number' ? [...u32(at(SPACE), at('minSdkVersion'), NONE), ...u16(8, 0x1000), ...u32(value)]
      : [...(name === 'manifest' ? u32(NONE, at('package')) : u32(at(SPACE), at('name'))), ...u32(at(value)), ...u16(8, 0x0300), ...u32(at(value))];
    return [...node(0x0102, [...u32(NONE, at(name)), ...u16(20, 20, value === null ? 0 : 1, 0, 0, 0), ...attribute]), ...inside.flat(), ...node(0x0103, u32(NONE, at(name)))];
  };
  const space = u32(at('android'), at(SPACE));
  return Uint8Array.from(chunk(0x0003, [], [
    ...chunk(0x0001, u32(words.length, 0, 0, 28 + 4 * words.length, 0), [...u32(...places), ...texts]),
    ...chunk(0x0180, [], u32(NAME, LEAST)),
    ...node(0x0100, space),
    ...element('manifest', 'ugm.game', element('uses-sdk', least), element('application', null, element('activity', '.Game',
      element('intent-filter', null, element('action', 'android.intent.action.MAIN'), element('category', 'android.intent.category.LAUNCHER'))))),
    ...node(0x0101, space),
  ]));
}

const app = (body: string, others = '', least = 19): Uint8Array => zip([{ name: 'AndroidManifest.xml', bytes: description(least) }, ...new Program({ 'Game.java': `
  package ugm.game;
  import android.app.*; import android.content.*; import android.graphics.*; import android.hardware.*; import android.media.*; import android.os.*; import android.view.*; import android.widget.*;
  public class Game extends Activity { ${body} }
  ${others}` }, {}, (n) => known.get(n)).compile().map((c) => ({ name: `${c.name}.class`, bytes: c.bytes }))]);

// A phone with a file, and what its program printed.
function phone(file: Uint8Array, of = design): { s: Session; printed: () => string } {
  let machine: ReturnType<typeof wasm> | null = null;
  const s = new Session(of, (d) => (machine = wasm(d)));
  s.load('classes', library);
  s.load('program', file);
  const printed = (): string => {
    const text = machine!.memSlot('vm.printed');
    return Array.from({ length: Number(machine!.reg('vm.printed_n')) }, (_, i) => String.fromCharCode(Number(machine!.memValue(text, i)))).join('');
  };
  return { s, printed };
}
// What the app says itself, between < and >: the phone prints what Android reports, too.
const said = (printed: string): string => [...printed.matchAll(/<([^<>]*)>/g)].map((m) => m[1]).join(', ');

test('Android phone: an app is told of keys and touches', () => {
  const { s, printed } = phone(app('public void onCreate(Bundle b) { super.onCreate(b); Seen v = new Seen(this); setContentView(v); v.requestFocus(); }', `
    class Seen extends View {
      Seen(Context c) { super(c); setFocusable(true); setFocusableInTouchMode(true); }
      public boolean onKeyDown(int k, KeyEvent e) { if (e.getRepeatCount() == 0) System.out.println("<down " + k + " " + e.getUnicodeChar() + ">"); return true; }
      public boolean onKeyUp(int k, KeyEvent e) { System.out.println("<up " + k + ">"); return true; }
      public boolean onTouchEvent(MotionEvent e) { if (e.getAction() != 2) System.out.println("<" + (e.getAction() == 0 ? "touch " : "end ") + (int) e.getRawX() + " " + (int) e.getRawY() + ">"); return true; }
    }`));
  s.run(1500 * MS);
  const set = (name: string, v: bigint): void => {
    s.setInput(name, v);
    s.run(100 * MS);
  };
  set('pad', 1n);        // up
  set('pad', 0n);
  set('pad', 32n);       // back
  set('pad', 0n);
  set('keys', 1n << 26n); // the digit 1
  set('keys', 0n);
  s.setInput('mouse_x', 130n);
  s.setInput('mouse_y', 240n);
  set('mouse_buttons', 1n);
  set('mouse_buttons', 0n);
  assert.equal(said(printed()), 'down 19 0, up 19, down 4 0, up 4, down 8 49, up 8, touch 130 240, end 130 240', printed());
});

test('Android phone: the keyboard writes in a text field, and Tab goes to the next control', () => {
  const { s, printed } = phone(app(`
    EditText field;
    public void onCreate(Bundle b) {
      super.onCreate(b);
      LinearLayout all = new LinearLayout(this);
      field = new EditText(this); field.setSingleLine(true);
      Button done = new Button(this); done.setText("Done"); done.setOnClickListener(new Done(this));
      all.addView(field, 200, 80); all.addView(done, 200, 80);
      setContentView(all);
    }`, 'class Done implements View$OnClickListener { Game of; Done(Game g) { of = g; } public void onClick(View v) { System.out.println("<" + of.field.getText() + ">"); } }'));
  s.run(1500 * MS);
  const press = (...bits: number[]): void => {
    for (const v of [bits.reduce((n, b) => n | 1n << BigInt(b), 0n), 0n]) {
      s.setInput('keys', v);
      s.run(100 * MS);
    }
  };
  const [B, SHIFT, TWO, X, RUBOUT, TAB, ENTER] = [1, 65, 27, 23, 38, 39, 36];
  for (const k of [[SHIFT, B], [TWO], [X], [RUBOUT], [B], [TAB], [ENTER]]) press(...k);
  assert.equal(said(printed()), 'B2b', printed());
});

test('Android phone: the arrows hold the phone at a slant when they are to', () => {
  const { s, printed } = phone(app(`
    public void onCreate(Bundle b) {
      super.onCreate(b);
      SensorManager m = (SensorManager) getSystemService("sensor");
      m.registerListener(new Felt(), m.getDefaultSensor(1), 1);
    }`, `class Felt implements SensorEventListener {
      int was = 99;
      public void onAccuracyChanged(Sensor s, int how) {}
      public void onSensorChanged(SensorEvent e) { int x = Math.round(e.values[0]); if (x < 0) x = -1; if (x > 0) x = 1; if (x != was) System.out.println("<" + (x < 0 ? "right" : x > 0 ? "left" : "level") + ">"); was = x; }
    }`), leaning);
  s.run(1500 * MS);
  for (const pad of [8n, 0n, 4n]) {
    s.setInput('pad', pad);
    s.run(500 * MS);
  }
  assert.equal(said(printed()), 'level, right, level, left', printed());
});

test('Android phone: samples are heard at the frequency they have', () => {
  const { s } = phone(app(`
    public void onCreate(Bundle b) {
      super.onCreate(b);
      short[] wave = new short[22050];
      for (int i = 0; i < wave.length; i++) wave[i] = (short) (Math.sin(i * 440 * 2 * Math.PI / 22050) * 20000);
      AudioTrack t = new AudioTrack(3, 22050, 4, 2, 44100, 0);
      t.write(wave, 0, wave.length);
      t.setLoopPoints(0, 22050, -1);
      t.play();
    }`));
  s.run(2000 * MS);
  const level = s.run(500 * MS).audio.flatMap((sound) => [...sound.channels[0]]);
  const rises = level.filter((v, i) => i > 0 && v > 0 && level[i - 1] <= 0).length;
  assert.ok(Math.abs(rises - 220) <= 1, `${rises} waves in half a second`);
});

test('Android phone: what an app keeps is there when it is started again', () => {
  const file = app(`
    public void onCreate(Bundle b) {
      super.onCreate(b);
      try {
        SharedPreferences p = getPreferences(0);
        int n = p.getInt("times", 0);
        p.edit().putInt("times", n + 1).commit();
        java.io.OutputStream o = openFileOutput("log", 32768);
        o.write('a' + n); o.close();
        byte[] all = new byte[9];
        int k = openFileInput("log").read(all);
        android.database.sqlite.SQLiteDatabase d = openOrCreateDatabase("scores", 0, null);
        d.execSQL("create table if not exists score (n integer)");
        d.execSQL("insert into score values (" + n * n + ")");
        android.database.Cursor c = d.rawQuery("select count(*), sum(n) from score", null);
        c.moveToFirst();
        System.out.println("<" + n + " " + new String(all, 0, k) + " " + c.getInt(0) + " " + c.getInt(1) + ">");
        c.close(); d.close();
      } catch (Exception e) { System.out.println("<" + e + ">"); }
    }`);
  let kept: Uint8Array | null = null;
  for (const expected of ['0 a 1 0', '1 ab 2 1', '2 abc 3 5']) {
    const { s, printed } = phone(file);
    if (kept) s.load('records', kept);
    s.run(2500 * MS);
    assert.equal(said(printed()), expected, printed());
    kept = Uint8Array.from(s.read('records'));
  }
});

test('Android phone: says that a file holds no app, or one for a newer Android', () => {
  for (const file of [new TextEncoder().encode('This is not a game.'), app('', '', 21)]) {
    const { s, printed } = phone(file);
    const frames = s.run(2000 * MS).frames;
    const { rgba, width, height } = frames[frames.length - 1];
    const colours = new Set(Array.from({ length: width * height }, (_, i) => rgba[i * 4] << 16 | rgba[i * 4 + 1] << 8 | rgba[i * 4 + 2]));
    assert.ok(colours.size > 3, `letters on a ground: ${printed()}`);
    assert.doesNotMatch(printed(), /Exception/);
  }
});
