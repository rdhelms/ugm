// a2audit 1.07 (https://github.com/zellyn/a2audit, at commit REVISION, MIT licence), Zellyn Hunter's test disk for the Apple II,
// fetched at test time, on the II Plus and the IIe of machines/apple2 (root apple2, MODEL 0 and 1), on the WebAssembly tier
// (src/wasm.ts). Its author worked its expectations out from Sather's "Understanding the Apple IIe" and from real computers; its
// text does not say which of them were measured on one.
//
// The computers start the disk with UGM's own ROMs (checks/apple2-roms.ts). The program tells the ROM from other memory by the
// bytes that Apple's ROMs have at 18 addresses (its langcard.asm and auxmem.asm); the check puts those bytes there.
//
// The items:
// - its tests of the language card, on both computers, and on the IIe again in the auxiliary memory; of the switches of the
//   auxiliary memory; and of the switches' states: each is right when the program prints that it succeeded;
// - its pairs of pictures, on the IIe, each made in two ways, of which it says what a person must see. The check compares the
//   two dot by dot, and an item is right when they are
//     the same, where the program says SAME or SHOULD STAY (in the lines above the text, where the picture has text);
//     the same but for the edges, the second beginning and ending 4 to 10 dots further left, where it says SHIFT LEFT;
//     the same but for the left edge, which the second has up to 4 dots further right, where it says LEFT EDGE SHIFTS RIGHT.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import { APPLE2_FILES, diskRom, eCharacters, eRom, KEY, plusCharacters, plusRom, screenText } from './apple2-roms.ts';

const REVISION = '6fdcedfd909b0d3a41dc7b6511d0932c952ecca0';
export const DISK = {
  url: `https://raw.githubusercontent.com/zellyn/a2audit/${REVISION}/audit/audit.dsk`,
  sha256: '1760f64a90eb42c7a7bb58073cbf57313f66d415fb805a4cd7a1faa241fe168f',
};
// The bytes by which the program knows a ROM.
const KNOWN: [number, number][] = [
  [0xd17b, 0x53], [0xfe1f, 0x60],
  [0xc800, 0x4c], [0xca21, 0x8d], [0xcc43, 0xf0], [0xceb5, 0x7b],
  [0xc14d, 0xa5], [0xc16c, 0x2a], [0xc2b5, 0xad], [0xc2ff, 0x00],
  [0xc436, 0x8d], [0xc548, 0x18], [0xc680, 0x8b], [0xc76e, 0xcb],
  [0xc300, 0x2c], [0xc30a, 0x0c], [0xc32b, 0x04], [0xc3e2, 0xed],
];
const FRAME = 17030;
const WIDTH = 574;
const HEIGHT = 192;
// The text that the program ends its tests with, before it waits for a key, and how often it must print each line.
const WAITS = "PRESS 'Y', 'N', SPACE, OR ESC";
const PRINTS: [string, string, number][][] = [
  [['II Plus: language card', 'LANGUAGE CARD TESTS SUCCEEDED', 1]],
  [
    ['IIe: language card', 'LANGUAGE CARD TESTS SUCCEEDED', 1], ['IIe: language card in the auxiliary memory', 'LANGUAGE CARD TESTS SUCCEEDED', 2],
    ['IIe: auxiliary memory', 'AUXMEM TESTS SUCCEEDED', 1], ['IIe: states of the switches', 'SOFTSWITCH TESTS SUCCEEDED', 1],
  ],
];
const PAIRS = 37;

type Picture = Uint32Array;

async function start(env: CheckEnv, model: number, image: Uint8Array): Promise<Session> {
  const s = new Session(elaborate(await Promise.all(APPLE2_FILES.map(async (file) => ({ file, text: await env.text(file) }))), `apple2(MODEL = ${model})`), wasm);
  const rom = model === 1 ? eRom() : plusRom();
  for (const [at, byte] of KNOWN) rom[at - 0xc000] = byte;
  s.load('firmware', rom);
  s.load('characters', model === 1 ? eCharacters() : plusCharacters());
  s.load('disk_rom', diskRom());
  s.load('disk', image);
  return s;
}

function press(s: Session, key: number): void {
  s.setInput('keys', 1n << BigInt(key));
  s.run(2 * FRAME);
  s.setInput('keys', 0n);
  s.run(2 * FRAME);
}

// The picture once the program has made it: two that follow each other are the same.
function picture(s: Session): Picture {
  let last: Picture | null = null;
  for (let n = 0; n < 60; n++) {
    s.run(4 * FRAME);
    const now = new Uint32Array(WIDTH * HEIGHT);
    s.machine.copyMemory(s.machine.memSlot('picture'), now);
    if (last && now.every((c, i) => c === last![i])) return now;
    last = now;
  }
  throw new Error('the picture does not come to rest');
}

// How the second picture differs from the first, or null when it is as the program says.
function judge(says: string, a: Picture, b: Picture): string | null {
  const lines = says.includes('MIXED') ? 160 : HEIGHT;
  const same = (from: number, to: number): string | null => {
    for (let y = 0; y < lines; y++) for (let x = from; x < to; x++) {
      if (a[y * WIDTH + x] !== b[y * WIDTH + x]) return `line ${y}, dot ${x}: ${b[y * WIDTH + x].toString(16)}, not ${a[y * WIDTH + x].toString(16)}`;
    }
    return null;
  };
  const edges = (p: Picture): [number, number] => {
    let first = WIDTH;
    let last = -1;
    for (let y = 0; y < lines; y++) for (let x = 0; x < WIDTH; x++) if (p[y * WIDTH + x] !== 0) { first = Math.min(first, x); last = Math.max(last, x); }
    return [first, last];
  };
  if (/SHIFT\s+LEFT/.test(says)) {
    const [f, l] = edges(a);
    const [f2, l2] = edges(b);
    if (f - f2 < 4 || f - f2 > 10 || l - l2 < 4 || l - l2 > 10) return `the picture goes from dot ${f2} to ${l2}, after one from ${f} to ${l}`;
    return same(12, WIDTH - 20);
  }
  if (/LEFT\s+EDGE\s+SHIFTS\s+RIGHT/.test(says)) {
    const [f] = edges(a);
    const [f2] = edges(b);
    if (f2 <= f || f2 > f + 4) return `the picture starts at dot ${f2}, after one at ${f}`;
    return same(12, WIDTH - 12);
  }
  if (!says.includes('SAME') && !says.includes('SHOULD STAY')) return 'the program does not say what to see';
  return same(0, WIDTH);
}

export const apple2A2audit: Check = {
  id: 'apple2-a2audit',
  machine: 'apple2',
  async run(env: CheckEnv): Promise<CheckResult> {
    const image = await env.fetch(DISK.url);
    if (sha256(image) !== DISK.sha256) throw new Error(`${DISK.url} is not the file pinned (SHA-256 ${DISK.sha256})`);
    const items: ItemResult[] = [];
    const judged = (id: string, wrong: string | null): number => items.push({ id, passed: wrong === null ? 1 : 0, total: 1, failures: wrong === null ? [] : [wrong] });
    for (let model = 0; model < 2; model++) {
      const s = await start(env, model, image);
      let seen: string[] = [];
      for (let t = 0; t < 900 && !seen.some((l) => l.startsWith(WAITS)); t++) { s.run(FRAME); seen = screenText(s); }
      for (const [id, line, times] of PRINTS[model]) {
        judged(id, seen.filter((l) => l.startsWith(line)).length >= times ? null : `"${line}" is not printed ${times} times; the screen: ${seen.filter((l) => l !== '').join(' / ').slice(0, 500)}`);
      }
      if (model === 0) continue;
      press(s, KEY.space);
      s.run(20 * FRAME);
      press(s, KEY.space); // SPACE TO START
      for (let n = 1; n <= PAIRS; n++) {
        s.run(10 * FRAME);
        const says = screenText(s).join(' ').trim().replace(/\s+/g, ' ');
        press(s, KEY.space);
        s.run(20 * FRAME); // the program fills 16 KiB of the memory for pictures
        const first = picture(s);
        press(s, KEY.space);
        judged(`IIe: pair ${n}: ${says}`, judge(says, first, picture(s)));
        press(s, KEY.y);
      }
    }
    return { check: this.id, unit: 'test', items };
  },
};
