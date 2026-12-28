// Checks of the NEC PC-9801 (machines/pc98) that checks/pc98-mame.ts and checks/pc98-egc.ts do not make: its setups
// (machines/pc98/setups.json) start games, the shapes of the disks that it starts, reads and writes, and what its keyboard,
// its mouse and its joystick say. They check this description's own behaviour; no claim rests on them.

import { describe, partsOnlyTest, test } from './part.ts';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import { Asm386 } from '../checks/asm386.ts';
import { biosRom } from '../checks/pc98-bios.ts';
import { machineDesign, root as repo } from './load.ts';
import { servedBytes, setupsOf } from '../web/build.ts';
import { allFiles, readFile } from '../web/fat.ts';
import { makeStorages, type FolderFile } from '../web/setup.ts';

const SECOND = 2_750_000;
const board = (): Session => new Session(machineDesign('pc98', 'pc98'), wasm);

const setups = setupsOf(join(repo, 'machines/pc98'))!;
const served = async (id: string): Promise<Uint8Array> => (await servedBytes(setups)).get(setups.served[id]!.file.sha256)!;
const SIZES = Object.fromEntries(board().info.media.map((m) => [m.name, m.bytes]));
async function mediaOf(setup: string, given: Record<string, Uint8Array>, folder: FolderFile[] | null = null, command = ''): Promise<Record<string, Uint8Array>> {
  return makeStorages(setups, setups.setups.find((x) => x.name === setup)!, () => null, served, folder, command, SIZES, given);
}
const loaded = (media: Record<string, Uint8Array>): Session => {
  const s = board();
  for (const [name, bytes] of Object.entries(media)) s.load(name, bytes);
  return s;
};
const ram = (s: Session, at: number, count: number): number[] => {
  const out = new Uint32Array(count);
  s.machine.copyMemory(s.machine.memSlot('ram'), out, at);
  return [...out];
};

// Keys by their codes; each is held while the next ones are pressed, and then all are let go.
function press(s: Session, ...keys: number[]): void {
  let held = 0n;
  for (const k of keys) { held |= 1n << BigInt(k); s.setInput('keys', held); s.run(SECOND / 20); }
  s.setInput('keys', 0n);
  s.run(SECOND / 20);
}

test('the setups fill the start-up ROM, the characters, the drums and the disks with what UGM makes, serves and the person gives', async () => {
  const disk = new Uint8Array(1261568);
  const own = await mediaOf('A disk', { drive_a: disk });
  assert.deepEqual(Object.keys(own).sort(), ['bios', 'characters', 'drive_a', 'rhythm']);
  assert.equal(sha256(own.bios!), sha256(biosRom()));
  assert.equal(sha256(own.characters!), setups.served.characters!.file.sha256);
  assert.deepEqual(Object.keys(await mediaOf('A disk', { drive_a: disk, drive_b: disk })).sort(), ['bios', 'characters', 'drive_a', 'drive_b', 'rhythm']);
  const dos = await mediaOf('A disk and FreeDOS(98)', { drive_b: disk });
  assert.equal(sha256(dos.drive_a!), setups.served.freedos_disk!.file.sha256);
  assert.deepEqual(allFiles(dos.drive_a!).map((f) => f.path).sort(), ['AUTOEXEC.BAT', 'COMMAND.COM', 'FDCONFIG.SYS', 'FDXMS286.SYS', 'KERNEL.SYS']);
});

partsOnlyTest('the setup "A game\'s files" starts the program that the person chose, and FreeDOS(98) runs what is typed after it', async () => {
  // A program that writes to the text on the screen and ends.
  const game = new Asm386(0x100).text(`
  mov ax, 0xA000
  mov es, ax
  mov word [es:0], 0x55
  mov word [es:2], 0x47
  mov word [es:4], 0x4D
  mov ax, 0x4C00
  int 0x21
`).build();
  const media = await mediaOf('A game’s files', {}, [{ path: 'GAME/PLAY.COM', bytes: game }], 'GAME\\PLAY.COM');
  assert.equal(sha256(readFile(media.drive_a!, 'GAME/PLAY.COM')!), sha256(game));
  const s = loaded(media);
  const text = s.machine.memSlot('video.text');
  const shown = (): string => { const out = new Uint32Array(3); s.machine.copyMemory(text, out, 0); return String.fromCharCode(...out.map((w) => w & 0xff)); };
  for (let i = 0; i < 40 && shown() !== 'UGM'; i++) s.run(SECOND / 2);
  assert.equal(shown(), 'UGM');
  s.run(2 * SECOND);
  // echo ugm>t, where > is SHIFT and the key of the full stop.
  for (const k of [0x12, 0x2b, 0x22, 0x18, 0x34, 0x16, 0x21, 0x2f]) press(s, k);
  press(s, 0x70, 0x31);
  press(s, 0x14);
  press(s, 0x1c);
  const written = (): number => Buffer.from(s.read('drive_a')).indexOf('ugm\r\n');
  for (let i = 0; i < 12 && written() < 0; i++) s.run(SECOND / 2);
  assert.ok(written() > 0);
  assert.equal(written() % 512, 0, 'at the start of a sector');
});

// ----- the disks ---------------------------------------------------------------------------------------------------------

const filled = (n: number, seed: number): Uint8Array => { let x = seed; return Uint8Array.from({ length: n }, () => { x = (Math.imul(x, 25173) + 13849) & 0xffff; return x >> 8; }); };
const word = (v: number, bytes: number): number[] => Array.from({ length: bytes }, (_, k) => (v >>> (8 * k)) & 0xff);

// An image: the bytes of its sectors by the cylinder, the side and the sector's number, and where a sector lies in it.
type Shape = { name: string; cylinders: number; sectors: number; code: number; image: (data: Uint8Array, shape: Shape) => { image: Uint8Array; at: (sector: number) => number } };
const plain: Shape['image'] = (data, shape) => ({ image: data, at: (sector) => sector * (128 << shape.code) });
const after = (header: number[]): Shape['image'] => (data, shape) => ({ image: Uint8Array.from([...header, ...data]), at: (sector) => header.length + sector * (128 << shape.code) });
const SHAPES: Shape[] = [
  { name: '77 cylinders of 8 sectors of 1024 bytes', cylinders: 77, sectors: 8, code: 3, image: plain },
  { name: '80 of 15 sectors of 512', cylinders: 80, sectors: 15, code: 2, image: plain },
  { name: '80 of 18 sectors of 512', cylinders: 80, sectors: 18, code: 2, image: plain },
  { name: '80 of 9 sectors of 512 at the lower density', cylinders: 80, sectors: 9, code: 2, image: plain },
  { name: '80 of 8 sectors of 512 at the lower density', cylinders: 80, sectors: 8, code: 2, image: plain },
  {
    name: 'an .fdi image with a header of 4096 bytes', cylinders: 77, sectors: 8, code: 3,
    image: after([...[0, 0x90, 4096, 1261568, 1024, 8, 2, 77].flatMap((v) => word(v, 4)), ...new Uint8Array(4064)]),
  },
  { name: 'a .dcp image of all its tracks', cylinders: 77, sectors: 8, code: 3, image: after([1, ...Array.from({ length: 160 }, (_, k) => (k < 154 ? 1 : 0)), 0]) },
  {
    name: 'a .dcp image that leaves out the track before', cylinders: 77, sectors: 8, code: 3,
    image: (data) => ({
      image: Uint8Array.from([1, ...Array.from({ length: 160 }, (_, k) => (k < 154 && k !== 10 ? 1 : 0)), 0, ...data.subarray(0, 10 * 8192), ...data.subarray(11 * 8192)]),
      at: (sector) => 162 + (sector - (sector >= 88 ? 8 : 0)) * 1024,
    }),
  },
  {
    name: 'a .d88 image', cylinders: 77, sectors: 8, code: 3,
    image: (data) => {
      const track = 8 * (16 + 1024), size = 0x2b0 + 154 * track;
      const image = new Uint8Array(size);
      image[0x1b] = 0x20;
      image.set(word(size, 4), 0x1c);
      const at = (sector: number): number => 0x2b0 + sector * (16 + 1024) + 16;
      for (let t = 0; t < 154; t++) image.set(word(0x2b0 + t * track, 4), 0x20 + 4 * t);
      for (let n = 0; n < 154 * 8; n++) {
        image.set([n >> 4, (n >> 3) & 1, (n & 7) + 1, 3, 8, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...word(1024, 2)], at(n) - 16);
        image.set(data.subarray(n * 1024, (n + 1) * 1024), at(n));
      }
      return { image, at };
    },
  },
];

const BUFFER = 0x30000, ANSWERS = 0x40000;

describe('a disk drive', () => {
  for (const shape of SHAPES) {
    test(`starts, reads and writes ${shape.name}`, () => {
      const bytes = 128 << shape.code;
      const data = filled(shape.cylinders * 2 * shape.sectors * bytes, shape.sectors);
      // The first sector's program reads sector 3 of side 1 of cylinder 5 through the start-up ROM, and writes sector 4 with
      // each of its bytes changed.
      const start = new Asm386(0).text(`
  xor ax, ax
  mov ds, ax
  mov al, [0x584]
  mov ah, 0x56
  mov bx, ${bytes}
  mov cx, ${shape.code * 256 + 5}
  mov dx, 0x0103
  mov si, ${BUFFER >> 4}
  mov es, si
  xor bp, bp
  int 0x1B
  mov si, ${ANSWERS >> 4}
  mov ds, si
  mov [0], ah
  mov cx, ${bytes}
  xor di, di
again:
  xor byte [es:di], 0xFF
  inc di
  loop again
  xor ax, ax
  mov ds, ax
  mov al, [0x584]
  mov ah, 0x55
  mov cx, ${shape.code * 256 + 5}
  mov dx, 0x0104
  int 0x1B
  mov ds, si
  mov [1], ah
  mov byte [2], 0xA5
end:
  jmp end
`).build();
      assert.ok(start.length <= bytes);
      data.set(start);
      const { image, at } = shape.image(data, shape);
      const s = loaded({ bios: biosRom(), drive_a: image });
      for (let k = 0; k < 20 && ram(s, ANSWERS + 2, 1)[0] !== 0xa5; k++) s.run(SECOND / 2);
      assert.deepEqual(ram(s, ANSWERS, 3), [0, 0, 0xa5], 'both end without an error');
      s.run(SECOND / 4);
      const from = (5 * 2 + 1) * shape.sectors + 2;
      const changed = image.slice();
      changed.set(data.subarray(from * bytes, (from + 1) * bytes).map((b) => b ^ 0xff), at(from + 1));
      assert.notEqual(sha256(changed), sha256(image));
      assert.equal(sha256(s.read('drive_a').subarray(0, image.length)), sha256(changed), 'the sector that was written has changed and no other');
    });
  }
});

// ----- the keyboard, the mouse and the joystick ----------------------------------------------------------------------------

describe('the keyboard', () => {
  // The bytes that it sends in a time, with when each leaves, in ms.
  const said = (s: Session, ms: number): { byte: number; at: number }[] => {
    const m = s.machine, send = m.signalSlot('send'), byte = m.signalSlot('byte');
    const out: { byte: number; at: number }[] = [];
    m.run(ms * SECOND / 1000, [send], (tick: number) => { out.push({ byte: Number(m.signalNumber(byte)), at: tick * 1000 / SECOND }); return false; });
    return out;
  };
  const key = (s: Session, keys: bigint, ms = 30): number[] => { s.setInput('keys', keys); return said(s, ms).map((x) => x.byte); };
  const keyboard = (): Session => { const s = new Session(machineDesign('pc98_keyboard', 'pc98'), wasm); s.run(1000); return s; };

  test('sends a key\'s code as it is pressed, and with bit 7 as it is released', () => {
    const s = keyboard();
    assert.deepEqual(key(s, 1n << 0x1dn), [0x1d]);
    assert.deepEqual(key(s, (1n << 0x1dn) | (1n << 0x70n)), [0x70]);
    assert.deepEqual(key(s, 1n << 0x70n), [0x9d]);
    assert.deepEqual(key(s, 0n), [0xf0]);
  });

  test('sends a held key\'s release and its code again after 500 ms, and then every 40 ms, but not SHIFT\'s', () => {
    const s = keyboard();
    s.setInput('keys', 1n << 0x1dn);
    const all = said(s, 600);
    assert.deepEqual(all.map((x) => x.byte), [0x1d, 0x9d, 0x1d, 0x9d, 0x1d, 0x9d, 0x1d]);
    assert.deepEqual([1, 3, 5].map((k) => Math.round(all[k]!.at / 10) * 10), [500, 540, 580]);
    assert.deepEqual(key(keyboard(), 1n << 0x70n, 600), [0x70]);
  });

  test('CAPS stays down until it is pressed again', () => {
    const s = keyboard();
    assert.deepEqual([key(s, 1n << 0x71n), key(s, 0n), key(s, 1n << 0x71n), key(s, 0n)], [[0x71], [], [0xf1], []]);
  });
});

test('the mouse\'s port says its buttons and, in halves, its motion since the last time that it was kept', () => {
  const s = new Session(machineDesign('pc98_mouse', 'pc98'), wasm);
  const m = s.machine, dout = m.signalSlot('dout');
  const set = (values: Record<string, number>): void => { for (const [k, v] of Object.entries(values)) s.setInput(k, BigInt(v)); };
  const write = (a: number, din: number): void => { set({ a, din, wr: 1 }); s.run(2); set({ wr: 0 }); s.run(2); };
  const read = (): number => { set({ a: 0 }); s.run(1); m.settle(); return Number(m.signalNumber(dout)); };
  const moved = (): number[] => {
    const halves = [0x90, 0xb0, 0xd0, 0xf0].map((c) => { write(2, c); return read(); });
    write(2, 0x10);
    return [(halves[1]! & 15) << 4 | (halves[0]! & 15), (halves[3]! & 15) << 4 | (halves[2]! & 15), halves[0]! >> 4];
  };
  write(3, 0x93);
  assert.deepEqual(moved(), [0, 0, 0xe], 'no button is held');
  set({ x: 5, y: 0xfffe, buttons: 1 });
  s.run(2);
  assert.deepEqual(moved(), [5, 0xfe, 6]);
  set({ x: 0x305, buttons: 2 });
  s.run(2);
  assert.deepEqual(moved(), [0x7f, 0, 0xc], 'no more than 127');
});

test('a program reads the joystick from the sound board', () => {
  const reads = new Asm386(0).text(`
  mov ax, ${ANSWERS >> 4}
  mov es, ax
  mov dx, 0x188
  mov al, 7
  call tell
  mov al, 0x0F
  mov bl, 0
  call tell_both
again:
  mov dx, 0x188
  mov al, 0x0E
  call tell
  mov dx, 0x18A
  in al, dx
  and al, 0x3F
  mov [es:0], al
  jmp again
tell_both:
  call tell
  mov dx, 0x18A
  mov al, bl
tell:
  out dx, al
  mov cx, 60
wait:
  loop wait
  ret
`).build();
  const disk = new Uint8Array(1261568);
  disk.set(reads);
  const s = loaded({ bios: biosRom(), drive_a: disk });
  s.run(3 * SECOND);
  for (const held of [0, 1, 2, 4, 8, 16, 32, 0b100101]) {
    s.setInput('stick', BigInt(held));
    s.run(SECOND / 50);
    assert.equal(ram(s, ANSWERS, 1)[0], 0x3f ^ held);
  }
});
