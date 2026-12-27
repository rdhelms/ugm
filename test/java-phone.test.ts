// The Java phone through the host boundary, with programs written here: the evidence of machines/java-phone/claims.json covers where
// rectangles and pictures are drawn, and has no test of when sprites meet, of the keys, the touches and the characters that a program is
// told, of the speaker, of what is kept, or of what is said about a file that holds no game.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { classes } from '../checks/java-classes.ts';
import { archive, compiled, librarySource } from '../checks/java-library.ts';
import { manifest } from '../checks/java-phone-pictures.ts';
import { Session } from '../src/index.ts';
import { wasm } from '../src/wasm.ts';
import { nodeEnv } from './corpus.ts';
import { machineDesign } from './load.ts';

const MS = 353; // ticks in a millisecond
const design = machineDesign('java_phone', 'java-phone');
const library = classes();
const source = await librarySource(nodeEnv);
const program = (body: string, others = ''): Uint8Array => archive(compiled(source, { 'Game.java': `
  import java.io.*; import javax.microedition.lcdui.*; import javax.microedition.lcdui.game.*; import javax.microedition.media.*; import javax.microedition.midlet.MIDlet; import javax.microedition.rms.*;
  public class Game extends MIDlet {
    protected void pauseApp() {}
    protected void destroyApp(boolean all) {}
    ${body}
  }
  ${others}` }), manifest('Game'));

// A phone with a file, and what its program printed.
function phone(file: Uint8Array): { s: Session; printed: () => string } {
  let machine: ReturnType<typeof wasm> | null = null;
  const s = new Session(design, (d) => (machine = wasm(d)));
  s.load('classes', library);
  s.load('program', file);
  const printed = (): string => {
    const text = machine!.memSlot('vm.printed');
    return Array.from({ length: Number(machine!.reg('vm.printed_n')) }, (_, i) => String.fromCharCode(Number(machine!.memValue(text, i)))).join('');
  };
  return { s, printed };
}

test('Java phone: sprites and tiles meet when one of their dots that are not clear is at the same place', () => {
  const { s, printed } = phone(program(`
    static long seed = 7;
    static int next(int n) { seed = seed * 0x5DEECE66DL + 11 & (1L << 48) - 1; return (int) ((seed >>> 20 & 0x7fffffff) % n); }
    static int[] drawn(Layer l) {
      Image i = Image.createImage(60, 60);
      l.setPosition(l.getX() + 20, l.getY() + 20);
      l.paint(i.getGraphics());
      l.setPosition(l.getX() - 20, l.getY() - 20);
      int[] a = new int[3600];
      i.getRGB(a, 0, 60, 0, 0, 60, 60);
      return a;
    }
    static boolean meet(int[] a, int[] b) { for (int i = 0; i < 3600; i++) if (a[i] != -1 && b[i] != -1) return true; return false; }
    protected void startApp() {
      int[] c = new int[18 * 5];
      for (int i = 0; i < c.length; i++) { int x = i % 18, y = i / 18; c[i] = (x % 6) * 2 + y * 3 < 9 && (x * 5 + y * 3) % 4 != 1 ? 0xff000000 | x * 10 << 16 | y * 30 : 0; }
      Image sheet = Image.createRGBImage(c, 18, 5, true);
      Sprite s = new Sprite(sheet, 6, 5), t = new Sprite(sheet, 6, 5);
      s.defineReferencePixel(1, 3);
      TiledLayer m = new TiledLayer(4, 4, sheet, 6, 5);
      for (int i = 0; i < 16; i++) m.setCell(i % 4, i / 4, next(4));
      int wrong = 0, sprites = 0, tiles = 0;
      for (int k = 0; k < 300; k++) {
        s.setTransform(next(8)); t.setTransform(next(8)); s.setFrame(next(3)); t.setFrame(next(3));
        s.setPosition(next(10), next(10)); t.setPosition(next(10), next(10));
        boolean real = meet(drawn(s), drawn(t));
        if (s.collidesWith(t, true) != real) wrong++;
        if (real) sprites++;
        s.setPosition(next(30) - 3, next(26) - 3);
        real = meet(drawn(s), drawn(m));
        if (s.collidesWith(m, true) != real) wrong++;
        if (real) tiles++;
      }
      System.out.println(wrong + " wrong " + (sprites > 30 && sprites < 270) + " " + (tiles > 30 && tiles < 270));
    }`));
  s.run(1500 * MS);
  assert.equal(printed(), '0 wrong true true\n');
});

test('Java phone: a program is told of keys, touches and characters', () => {
  const { s, printed } = phone(program('protected void startApp() { Display.getDisplay(this).setCurrent(new Seen()); }', `
    class Seen extends Canvas {
      protected void paint(Graphics g) {}
      protected void keyPressed(int k) { System.out.print("down " + k + " " + getGameAction(k) + ", "); }
      protected void keyReleased(int k) { System.out.print("up " + k + ", "); }
      protected void pointerPressed(int x, int y) { System.out.print("touch " + x + " " + y + ", "); }
      protected void pointerReleased(int x, int y) { System.out.print("end " + x + " " + y + ", "); }
    }`));
  s.run(500 * MS);
  const set = (name: string, v: bigint): void => {
    s.setInput(name, v);
    s.run(40 * MS);
  };
  set('pad', 1n);        // up
  set('pad', 0n);
  set('keys', 1n << 26n); // the digit 1
  set('keys', 0n);
  s.setInput('mouse_x', 30n);
  s.setInput('mouse_y', 40n);
  set('mouse_buttons', 1n);
  set('mouse_buttons', 0n);
  assert.equal(printed(), 'down -1 1, up -1, down 49 9, up 49, touch 30 40, end 30 40, ');
});

test('Java phone: a key of the computer writes its own character in a text field, and the phone\'s keys write letters by how often they are pressed', () => {
  const { s, printed } = phone(program(`
    static TextBox box = new TextBox("Name", "", 20, 0);
    protected void startApp() { box.addCommand(new Command("OK", Command.OK, 1)); box.setCommandListener(new Done()); Display.getDisplay(this).setCurrent(box); }`, `
    class Done implements CommandListener { public void commandAction(Command c, Displayable d) { System.out.print("[" + Game.box.getString() + "]"); } }`));
  s.run(500 * MS);
  const press = (input: string, bit: number): void => {
    for (const v of [1n << BigInt(bit), 0n]) {
      s.setInput(input, v);
      s.run(40 * MS);
    }
  };
  for (const bit of [0, 27, 40, 38]) press('keys', bit); // a, 2, - and the key that takes it back
  for (let k = 0; k < 3; k++) press('pad', 9); // three times 2: c
  press('pad', 5);
  assert.equal(printed(), '[a2c]');
});

test('Java phone: a tone has the frequency of its note', () => {
  const { s } = phone(program('protected void startApp() { try { Manager.playTone(69, 2000, 100); } catch (MediaException e) {} }'));
  s.run(700 * MS);
  const level = s.run(500 * MS).audio.flatMap((sound) => [...sound.channels[0]]);
  const rises = level.filter((v, i) => i > 0 && v > 0 && level[i - 1] <= 0).length;
  assert.ok(Math.abs(rises - 220) <= 1, `${rises} waves in half a second`);
});

test('Java phone: what a program keeps is there when it is started again', () => {
  const file = program(`
    protected void startApp() {
      try {
        RecordStore r = RecordStore.openRecordStore("scores", true);
        byte[] b = ("score " + r.getNumRecords()).getBytes();
        r.addRecord(b, 0, b.length);
        System.out.print(new String(r.getRecord(r.getNumRecords())));
        r.closeRecordStore();
      } catch (Exception e) { System.out.print(e.toString()); }
    }`);
  const first = phone(file);
  first.s.run(500 * MS);
  assert.equal(first.printed(), 'score 0');
  const second = phone(file);
  second.s.load('records', first.s.read('records'));
  second.s.run(500 * MS);
  assert.equal(second.printed(), 'score 1');
});

test('Java phone: says that a file holds no game', () => {
  const { s } = phone(new TextEncoder().encode('This is not a game.'));
  const frames = s.run(1000 * MS).frames;
  const { rgba, width, height } = frames[frames.length - 1];
  const colours = new Set(Array.from({ length: width * height }, (_, i) => rgba[i * 4] << 16 | rgba[i * 4 + 1] << 8 | rgba[i * 4 + 2]));
  assert.deepEqual([width, height], [240, 320]);
  assert.ok(colours.size > 3, 'letters on a ground');
});
