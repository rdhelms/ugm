// Checks of the Atari 8-bit computers and the Atari 5200 (machines/atari8bit and atari5200) through their setups: a
// program file on UGM's program disk (checks/atari8bit-program-disk.ts), BASIC with the keyboard, a joystick and the
// paddles, the disk drive, the cartridges' boards, and the games that the setups serve. They check these descriptions'
// own behaviour; no claim rests on them.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { CHANGE_SECONDS, Session } from '../src/index.ts';
import { wasm } from '../src/wasm.ts';
import { screenText } from '../checks/atari8bit-acid800.ts';
import { cArray, makeStorages } from '../web/setup.ts';
import { readMachines, servedBytes, setupsOf } from '../web/build.ts';
import { shownGames, startGame } from '../web/pictures.ts';
import { assemble, image } from './asm6502.ts';
import { machineDesign, root as repo } from './load.ts';
import { numberedDisk, timesFound } from './atari-disks.ts';

const FRAME = 114 * 262;
const SDLST = 0x230;

// A session of a machine's setup with the files `given`, by the names of their storages.
async function session(machine: string, setupName: string, root: string, given: Record<string, Uint8Array> = {}): Promise<Session> {
  const setups = setupsOf(join(repo, 'machines', machine))!;
  const served = await servedBytes(setups);
  const s = new Session(machineDesign(root, machine), wasm);
  const setup = setups.setups.find((x) => x.name === setupName)!;
  const made = await makeStorages(setups, setup, () => null, async (id) => served.get(setups.served[id].file.sha256)!, null, '', Object.fromEntries(s.info.media.map((m) => [m.name, m.bytes])), given);
  for (const [name, bytes] of Object.entries(made)) s.load(name, bytes);
  return s;
}

const peek = (s: Session, a: number): number => Number(s.machine.memValue(s.machine.memSlot('ram'), a));

// A program file of parts, each at an address.
function program(...parts: [number, Uint8Array | number[]][]): Uint8Array {
  return Uint8Array.from([0xff, 0xff, ...parts.flatMap(([at, bytes]) => {
    const last = at + bytes.length - 1;
    return [at & 0xff, at >> 8, last & 0xff, last >> 8, ...bytes];
  })]);
}

const code = (source: string, at: number, end: number) => image(assemble(`.org ${at}\n${source}`), at, end, 0);

test('the bytes of an array of a C source file', () => {
  const source = (t: string) => new TextEncoder().encode(t);
  assert.deepEqual([...cArray(source('/* a[2] = { 9 }; */\nint b[] = {7};\nUBYTE const a[0x3] =\n{\n 0x01,0xfF, // 8,\n 16,\n};'), 'a')], [1, 255, 16]);
  assert.throws(() => cArray(source('int ab[] = {7};'), 'a'), /defines no array a/);
  assert.throws(() => cArray(source('int a[] = {7, x};'), 'a'), /element "x", which is not a byte/);
  assert.throws(() => cArray(source('int a[] = {256};'), 'a'), /not a byte/);
  assert.throws(() => cArray(source('int a[] = {1,,2};'), 'a'), /not a byte/);
});

test("UGM's program disk calls each part's start-up address as it is loaded, and then the program's", async () => {
  const xex = program(
    [0x2000, code(' INC $3000\n RTS', 0x2000, 0x2004)],
    [0x02e2, [0x00, 0x20]],
    [0x3000, [0x10]], // comes after the call, and so does not undo it
    [0x4000, Array.from({ length: 700 }, (_, i) => i % 251)],
    [0x2100, code(' LDA $3000\n STA $3001\nhold: JMP hold', 0x2100, 0x2109)],
    [0x02e0, [0x00, 0x21]],
  );
  for (const [setup, root] of [['A program', 'atari8bit(MODEL = 2)'], ['A program on the 400 or 800', 'atari8bit(MODEL = 0, PAL = 1)']]) {
    const s = await session('atari8bit', setup, root, { disk: xex });
    s.run(FRAME * 200);
    assert.equal(peek(s, 0x3001), 0x10, root);
    for (const i of [0, 1, 300, 699]) assert.equal(peek(s, 0x4000 + i), i % 251, `${root}: byte ${i}`);
  }
});

test('BASIC with the keyboard, a joystick and the paddles', async () => {
  const s = await session('atari8bit', 'BASIC', 'atari8bit');
  s.run(FRAME * 300);
  const keyboard = (name: string) => s.info.keyboard.find((k) => k.name === name)!;
  const typed = (text: string) => {
    for (const c of text) {
      for (const k of [keyboard('typing'), keyboard('shifted')]) {
        const i = k.chars.indexOf(c.charCodeAt(0));
        if (i < 0) continue;
        s.machine.setInput('keys', [i, ...k.held].reduce((keys, b) => keys | (1n << BigInt(b)), 0n));
        break;
      }
      s.run(FRAME * 4);
      s.machine.setInput('keys', 0n);
      s.run(FRAME * 4);
    }
    s.run(FRAME * 10);
  };
  typed('? "Hi (2)";6*7\r');
  assert.ok(screenText(s, SDLST).some((l) => l.trim() === 'HI (2)42' || l.trim() === 'Hi (2)42'), screenText(s, SDLST).join('\n'));
  s.machine.setInput('joy1', 0b11001n); // up, right and the trigger
  typed('? STICK(0);" ";STRIG(0);" ";PADDLE(0)\r');
  assert.ok(screenText(s, SDLST).some((l) => l.trim() === '6 0 228'), screenText(s, SDLST).join('\n'));
  s.machine.setInput('joy1', 0n);
  s.machine.setInput('paddle_x', 1n);
  s.machine.setInput('paddle_y', 239n); // one knob turned fully left, the other fully right
  typed('? PADDLE(0);" ";PADDLE(1)\r');
  assert.ok(screenText(s, SDLST).some((l) => l.trim() === '228 1'), screenText(s, SDLST).join('\n'));
});

test('a program reads and writes the disk that a person puts in while it runs', async () => {
  const s = await session('atari8bit', 'A disk', 'atari8bit', { disk: numberedDisk(1) });
  const shown = () => peek(s, 0x3200);
  s.run(FRAME * 600);
  assert.equal(shown(), 1);
  const first = s.content('disk').slice();
  assert.equal(timesFound(first), 1);
  s.load('disk', new Uint8Array(0));
  s.run(FRAME * 60 * CHANGE_SECONDS);
  assert.equal(shown(), 1);
  s.load('disk', numberedDisk(2));
  s.run(FRAME * 600);
  assert.equal(shown(), 2);
  assert.equal(timesFound(s.content('disk')), 1);
  s.load('disk', new Uint8Array(0));
  s.run(FRAME * 60 * CHANGE_SECONDS);
  s.load('disk', first);
  s.run(FRAME * 600);
  assert.equal(shown(), 1);
  assert.equal(timesFound(s.content('disk')), 2);
});

test('the disk drive writes a sector and reads it back, and refuses one that the disk does not have', async () => {
  // Calls the start-up ROM's disk routine: writes 128 bytes from $3000 to sector 700, reads them to $3100, and reads
  // sector 721. The results are left at $3200 to $3202.
  const call = (command: number, buffer: number, sector: number, k: number) => ` LDA #${command}\n STA $0302\n LDA #1\n STA $0301\n LDA #<${buffer}\n STA $0304\n LDA #>${buffer}\n STA $0305\n LDA #<${sector}\n STA $030A\n LDA #>${sector}\n STA $030B\n JSR $E453\n STY $${(0x3200 + k).toString(16)}\n`;
  const disk = new Uint8Array(16 + 720 * 128);
  disk.set([0x96, 0x02, 0x80, 0x16, 0x80]);
  // The disk's first sector starts the program, which the next ones hold.
  const start = code(` .byte 0, 3\n .word $0700, go\ngo: LDX #0\nfill: TXA\n EOR #$5A\n STA $3000,X\n INX\n BNE fill\n${call(0x50, 0x3000, 700, 0)}${call(0x52, 0x3100, 700, 1)}${call(0x52, 0x3180, 721, 2)}hold: JMP hold`, 0x700, 0x700 + 384);
  disk.set(start, 16);
  const s = await session('atari8bit', 'A disk', 'atari8bit', { disk });
  s.run(FRAME * 600);
  assert.deepEqual([peek(s, 0x3200), peek(s, 0x3201)], [1, 1]);
  assert.ok(peek(s, 0x3202) >= 0x80, `sector 721 gives ${peek(s, 0x3202)}`);
  const sector = Number(s.machine.memSlot('drive.image'));
  for (const i of [0, 1, 77, 127]) {
    assert.equal(peek(s, 0x3100 + i), i ^ 0x5a);
    assert.equal(Number(s.machine.memValue(sector, 16 + 699 * 128 + i)), i ^ 0x5a);
  }
});

// The cartridges' boards. A start-up ROM of this file's own does what a list of steps says: 'r' reads an address, 'w'
// writes a value there. The bytes that it read are compared with those that the Atari800 project's description of
// cartridge types (DOC/cart.txt) gives: each 4 KiB of a cartridge's ROM is filled with its number and one, and the
// memory where there is no cartridge holds 0.
type Step = ['r', number, number] | ['w', number, number]; // an address, and the value expected or written
const STEPS = 0xfc00;
const stepper = (steps: Step[], from: number, start: number) => {
  const source = `.org ${start}\ngo: CLD\n LDX #$FF\n TXS\n LDX #0\n STX $80\n LDA #<${STEPS}\n STA $82\n LDA #>${STEPS}\n STA $83\nnext: LDY #0\n LDA ($82),Y\n BEQ end\n PHA\n INY\n LDA ($82),Y\n STA $84\n INY\n LDA ($82),Y\n STA $85\n INY\n LDA ($82),Y\n TAX\n CLC\n LDA $82\n ADC #4\n STA $82\n BCC same\n INC $83\nsame: LDY #0\n PLA\n CMP #1\n BNE write\n LDA ($84),Y\n LDX $80\n STA $0600,X\n INC $80\n JMP next\nwrite: TXA\n STA ($84),Y\n JMP next\nend: LDA #$A5\n STA $0700\nhold: JMP hold\n.org ${STEPS}\n.byte ${steps.flatMap(([op, a, v]) => [op === 'r' ? 1 : 2, a & 255, a >> 8, v]).join(', ')}, 0\n.org $FFFA\n.word go, go, go`;
  return image(assemble(source), from, 0x10000, 0);
};
const r = (a: number, block: number | null): Step => ['r', a, block === null ? 0 : (block + 1) & 255];
const touch = (a: number): Step => ['r', a, -1]; // an access whose byte is not looked at
const w = (a: number, v: number): Step => ['w', a, v];

function cartridge(type: number | null, kib: number): Uint8Array {
  const rom = Uint8Array.from({ length: kib * 1024 }, (_, o) => ((o >> 12) + 1) & 255);
  if (type === null) return rom;
  const sum = rom.reduce((a, b) => a + b, 0);
  return Uint8Array.from([0x43, 0x41, 0x52, 0x54, 0, 0, 0, type, sum >>> 24, (sum >> 16) & 255, (sum >> 8) & 255, sum & 255, 0, 0, 0, 0, ...rom]);
}

const COMPUTER: [string, number | null, number, Step[]][] = [
  ['8 KiB', null, 8, [r(0xa000, 0), r(0xbfff, 1), r(0x9000, null)]],
  ['1: 8 KiB', 1, 8, [r(0xa000, 0), r(0xb000, 1), r(0x8000, null)]],
  ['2: 16 KiB', 2, 16, [r(0x8000, 0), r(0x9000, 1), r(0xa000, 2), r(0xbfff, 3)]],
  ['3: OSS 034M', 3, 16, [touch(0xd500), r(0xa000, 0), r(0xb000, 3), touch(0xd503), r(0xa000, 1), touch(0xd504), r(0xafff, 2), touch(0xd508), r(0xa000, null), r(0xb000, null)]],
  ['5: DB', 5, 32, [touch(0xd501), r(0x8000, 2), r(0xa000, 6), touch(0xd502), r(0x9000, 5), r(0xb000, 7)]],
  ['8: Williams 64 KiB', 8, 64, [touch(0xd500), r(0xa000, 0), touch(0xd507), r(0xb000, 15), touch(0xd508), r(0xa000, null)]],
  ['9: Express', 9, 64, [touch(0xd577), r(0xa000, 0), touch(0xd575), r(0xa000, 4), touch(0xd57f), r(0xa000, null)]],
  ['11: SpartaDOS X 64 KiB', 11, 64, [touch(0xd5e7), r(0xa000, 0), touch(0xd5e0), r(0xa000, 14), touch(0xd5ec), r(0xa000, null)]],
  ['12: XEGS 32 KiB', 12, 32, [w(0xd500, 1), r(0x8000, 2), r(0xa000, 6), w(0xd5ff, 2), r(0x9000, 5)]],
  ['14: XEGS 128 KiB', 14, 128, [w(0xd500, 9), r(0x8000, 18), r(0xb000, 31)]],
  ['15: OSS one chip', 15, 16, [touch(0xd500), r(0xa000, 1), r(0xb000, 0), touch(0xd501), r(0xa000, 3), touch(0xd509), r(0xa000, 2), touch(0xd508), r(0xb000, null)]],
  ['18: Bounty Bob', 18, 40, [touch(0x8ff8), r(0x8000, 2), touch(0x9ff9), r(0x9000, 7), touch(0x8ff6), r(0x8000, 0), r(0x9000, 7), r(0xa000, 8), r(0xb000, 9)]],
  ['21: right slot', 21, 8, [r(0x8000, 0), r(0x9000, 1), r(0xa000, null)]],
  ['29: MegaCart 128 KiB', 29, 128, [w(0xd500, 3), r(0x8000, 12), r(0xb000, 15), w(0xd500, 0x80), r(0x8000, null), r(0xa000, null)]],
  ['33: switchable XEGS', 33, 32, [w(0xd500, 1), r(0x8000, 2), w(0xd500, 0x81), r(0x8000, null), r(0xa000, null)]],
  ['39: Phoenix', 39, 8, [r(0xa000, 0), touch(0xd500), r(0xa000, null)]],
  ['41: Atarimax 128 KiB', 41, 128, [w(0xd503, 0), r(0xa000, 6), w(0xd520, 0), r(0xa000, 6), w(0xd510, 0), r(0xa000, null)]],
  ['42: Atarimax 1 MiB', 42, 1024, [r(0xa000, 254), w(0xd541, 0), r(0xa000, 130), w(0xd580, 0), r(0xa000, null)]],
  ['43: SpartaDOS X 128 KiB', 43, 128, [touch(0xd5f7), r(0xa000, 0), touch(0xd5e6), r(0xa000, 18), touch(0xd5e8), r(0xa000, null)]],
  ['45: OSS 043M', 45, 16, [touch(0xd503), r(0xa000, 2), touch(0xd504), r(0xa000, 1), r(0xb000, 3)]],
  ['46: Blizzard 4 KiB', 46, 4, [r(0xa000, 0), r(0xb000, 0), touch(0xd5aa), r(0xb000, null)]],
  ['52: Ultracart', 52, 32, [r(0xa000, 0), touch(0xd500), r(0xa000, 2), touch(0xd500), touch(0xd500), r(0xa000, 6), touch(0xd500), r(0xa000, null), touch(0xd500), r(0xa000, 0)]],
];
const CONSOLE: [string, number | null, number, Step[]][] = [
  ['8 KiB', null, 8, [r(0x8000, 0), r(0xb000, 1)]],
  ['4: 32 KiB', 4, 32, [r(0x4000, 0), r(0x7fff, 3), r(0x8000, 4), r(0xb000, 7)]],
  ['32 KiB', null, 32, [r(0x4000, 0), r(0xb000, 7)]],
  ['6: two chips', 6, 16, [r(0x4000, 0), r(0x7000, 1), r(0x8000, 2), r(0xb000, 3)]],
  ['7: Bounty Bob', 7, 40, [touch(0x4ff7), r(0x4000, 1), touch(0x5ff8), r(0x5000, 6), r(0x8000, 8), r(0xb000, 9)]],
  ['16: 16 KiB', 16, 16, [r(0x8000, 0), r(0xb000, 3)]],
  ['71: Super Cart 64 KiB', 71, 64, [r(0x4000, 8), touch(0xbfd0), r(0x4000, 0), r(0x8000, 4), touch(0xbfd4), r(0x4000, 8), touch(0xbfd0), touch(0xbfe0), r(0x8000, 12)]],
  ['74: Super Cart 512 KiB', 74, 512, [touch(0xbfc4), touch(0xbfd8), r(0x4000, 48), touch(0xbfe0), r(0x4000, 120)]],
];

test('the cartridges\' boards show the banks that the description of their types gives', () => {
  for (const [root, machine, from, start, cases] of [['atari8bit', 'atari8bit', 0xc000, 0xe000, COMPUTER], ['atari5200', 'atari5200', 0xf800, 0xf800, CONSOLE]] as const) {
    const design = machineDesign(root, machine);
    for (const [name, type, kib, steps] of cases) {
      const s = new Session(design, wasm);
      s.load('os', stepper(steps, from, start));
      s.load('cartridge', cartridge(type, kib));
      s.run(20000);
      assert.equal(peek(s, 0x700), 0xa5, `${root}, ${name}: the steps have not ended`);
      steps.filter(([op]) => op === 'r').forEach(([, a, want], i) => {
        if (want >= 0) assert.equal(peek(s, 0x600 + i), want, `${root}, ${name}: read ${i}, $${a.toString(16)}`);
      });
    }
  }
});

test('Scorch, which UGM serves, comes to its menu on the computers and on the 5200', async () => {
  // Its menu's fifth line, in the characters' codes as they lie in the memory.
  const words = [...'Players'].map((c) => (c === c.toUpperCase() ? c.charCodeAt(0) - 32 : c.charCodeAt(0)));
  for (const [machine, trigger, bytes] of [['atari8bit', 'joy1', 0x10000], ['atari5200', 'stick1', 0x4000]] as const) {
    await servedBytes(setupsOf(join(repo, 'machines', machine))!);
    const s = await startGame(shownGames(readMachines((m) => m === machine)).find((g) => g.id === 'scorch')!);
    s.run(FRAME * 500);
    s.machine.setInput(trigger, 16n);
    s.run(FRAME * 10);
    s.machine.setInput(trigger, 0n);
    s.run(FRAME * 200);
    const ram = Array.from({ length: bytes }, (_, a) => peek(s, a) & 0x7f);
    assert.ok(ram.some((_, a) => words.every((c, i) => ram[a + i] === c)), `${machine}: the menu is not in the memory`);
  }
});
