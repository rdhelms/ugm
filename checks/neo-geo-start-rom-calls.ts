// UGM's start-up ROM for the Neo Geo's home console (checks/neo-geo-start-rom.ts) against the descriptions of SNK's in the
// NeoGeo Development Wiki (https://wiki.neogeodev.org, in the public domain; pages Boot process, USER subroutine, Software
// DIPs, SYSTEM IO, BIOS RAM locations, FIX CLEAR, LSP 1st, MESS OUT, CARD and Memory card). The corpus is UGM's own, under UGM's
// licence: cartridges that this file builds, each of which uses some of what the ROM gives to cartridges. The check runs each on machines/neo-geo on the
// WebAssembly tier, and requires in the console's memories what the pages say. The unit of the result is one of the
// things that they say.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { abs, an, Asm68k, d, imm, post } from './asm68k.ts';
import { header, LSPC, neoFile, program, RAM, sized, swapped, WATCHDOG } from './neo-geo-cartridge.ts';
import { FILES } from './neo-geo-files.ts';
import { BIOS, CALL, neoGeoStartRom } from './neo-geo-start-rom.ts';

const FRAME = 264 * 768;
const list = <T>(n: number, f: (k: number) => T): T[] => Array.from({ length: n }, (_, k) => f(k));
const letters = (text: string): number[] => [...text].map((c) => c.charCodeAt(0));

// A cartridge that does `game` when it is asked to run, after it has written each request to the RAM from 0x10E000 on.
const LOG = 0x10e000;
function cartridge(game: (a: Asm68k) => void, tables: (a: Asm68k) => void = () => {}, logo = 2): Uint8Array {
  const text = program((a) => {
    a.label('start').move('l', abs(LOG - 4), d(0)).b('ne', 'started').move('l', imm(LOG), d(0));
    a.label('started').move('l', d(0), an(0)).move('b', abs(BIOS.USER_REQUEST), post(0)).move('l', an(0), abs(LOG - 4));
    a.cmpi('b', 2, abs(BIOS.USER_REQUEST)).b('eq', 'game').jmp(abs(CALL.SYSTEM_RETURN));
    a.label('game');
    game(a);
    a.label('hold').b('ra', 'hold');
    a.label('level1').tst('b', abs(BIOS.SYSTEM_MODE)).b('mi', 'picture').jmp(abs(CALL.SYSTEM_INT1));
    a.label('picture').push().move('w', imm(4), abs(LSPC + 12)).jsr(abs(CALL.SYSTEM_IO)).pop().rte();
    a.label('level2').label('level3').rte();
    // A player's start is written down, and the player plays.
    a.label('player').move('b', abs(BIOS.START_FLAG), abs(LOG + 0x100)).addq('b', 1, abs(LOG + 0x101)).move('b', imm(1), abs(BIOS.PLAYER_MOD1)).rts();
    a.label('demo_end').label('coin').rts();
    a.label('options').dcb([...letters('UGM             '), 0x42, 0x20, 0xff, 0xff, 0x37, 0x64, 0x24, 0x02, 0x9a, 0, 0, 0, 0, 0, 0, 0]);
    tables(a);
  }, header({ player: 'player', demoEnd: 'demo_end', coin: 'coin' }));
  const at = new DataView(text.buffer);
  text[0x114] = logo;
  at.setUint32(0x11a, findOptions(text));
  return neoFile({ program: sized(text, 0x80000), fixed: new Uint8Array(0x20000), sound: new Uint8Array(0x10000), sampleA: new Uint8Array(0x100), sprites: new Uint8Array(0x100) });
}
const findOptions = (text: Uint8Array): number => {
  const name = letters('UGM             ');
  for (let k = 0x200; k < text.length; k += 2) if (name.every((c, i) => text[k + i] === c)) return k;
  throw new Error('the cartridge has no options');
};

// ----- MESS_OUT -----

// Lists that use each command, and the words that the page says they write: [address, words, step from one to the next].
const LISTS = (a: Asm68k): void => {
  a.label('list').dcw(0x0001, 0x15ff, 0x2002, 0x0003, 0x7024, 0x0004).dcl('text'); // bytes to FF, with 15 over them; along the line; from `text`
  a.dcw(0x0005, 1, 0x0006); // the line below; the text after that
  a.dcw(0x0005, 1, 0x0007, 0x4142, 0x43ff); // data in the list, to an even end
  a.dcw(0x0005, 1, 0x0007, 0x4142, 0xff00); // and to an odd one
  a.dcw(0x0101, 0x2603, 0x0003, 0x7101, 0x0007, 0x5152, 0x5300); // three bytes
  a.dcw(0x0201, 0x8000, 0x0102, 0x0003, 0x7200, 0x0004).dcl('words'); // words to 8000, down the column
  a.dcw(0x0301, 0x0002, 0x0003, 0x7210, 0x0007, 0x1234, 0x5678); // two words
  a.dcw(0x2002, 0x0003, 0x7046, 0x0108, 0x4451, 0xff00); // characters 16 high, set 1
  a.dcw(0x0003, 0x7048, 0x3109, 0x0119, 0x6041, 0xff00); // Japanese ones
  a.dcw(0x0003, 0x7300, 0x0102, 0x000a).dcl('part').dcw(0x000a).dcl('part').dcw(0x090c, 0x0147, 0x0000);
  a.label('part').dcw(0x040d, 0x42fe, 0x000b);
  a.label('text').dcb([...letters('ONE'), 0xff, ...letters('LINE 2'), 0xff, 0]);
  a.label('words').dcw(0x1111, 0x2222, 0x8000);
};
const WRITTEN: [number, number[], number][] = [
  [0x7024, letters('ONE').map((c) => 0x1500 | c), 0x20], [0x7025, letters('LINE 2').map((c) => 0x1500 | c), 0x20],
  [0x7026, [0x1541, 0x1542, 0x1543], 0x20], [0x7027, [0x1541, 0x1542], 0x20], [0x7101, [0x2651, 0x2652, 0x2653], 0x20],
  [0x7200, [0x1111, 0x2222], 1], [0x7210, [0x1234, 0x5678], 1],
  [0x7046, [0x0144, 0x0151], 0x20], [0x7047, [0x0244, 0x0251], 0x20],
  [0x7048, [0x3081, 0x3099, 0x30a0, 0x3141], 0x20], [0x7049, [0x30c1, 0x30d9, 0x30e0, 0x3241], 0x20],
  [0x7300, [...list(2, () => [0x42fe, 0x42ff, 0x4200, 0x4201]).flat(), ...list(9, () => 0x0147)], 1],
  // The list in the buffer itself.
  [0x7318, [0xbeef], 0x20],
];
const messages = (a: Asm68k): void => {
  a.jsr(abs(CALL.FIX_CLEAR));
  a.move('l', abs(BIOS.MESS_POINT), an(0)).move('l', imm(0), post(0));
  for (const w of [0x0003, 0x7318, 0x0301, 0x0001, 0x0007, 0xbeef, 0x0000]) a.move('w', imm(w), post(0));
  a.move('l', imm('list'), post(0)).move('l', an(0), abs(BIOS.MESS_POINT)).jsr(abs(CALL.MESS_OUT));
};

// ----- CARD -----

// What CARD is asked, one after the other: command, size, game, number, and the place of the data; and what it answers: the
// code, and the number afterwards when the page says that it is set.
type Asked = { ask: string; command: number; size?: number; game?: number; sub?: number; data?: number; answer: number; gives?: number };
const DATA = 0x101000; // 64 bytes for each of the numbers that are saved
const BACK = 0x108000;
const FIRST = 0x0202;
const SECOND = 0x9999;
const ASKED: Asked[] = [
  { ask: 'a card that is not formatted', command: 1, game: FIRST, answer: 0x81 },
  { ask: 'format', command: 0, answer: 0 },
  { ask: 'search an empty card', command: 1, game: FIRST, answer: 0, gives: 0 },
  { ask: 'load what is not there', command: 2, size: 64, game: FIRST, sub: 3, data: BACK, answer: 0x82 },
  { ask: 'save', command: 3, size: 64, game: FIRST, sub: 3, data: DATA, answer: 0 },
  { ask: 'save three blocks', command: 3, size: 150, game: SECOND, sub: 0, data: DATA + 64, answer: 0 },
  { ask: 'save another', command: 3, size: 64, game: FIRST, sub: 15, data: DATA + 256, answer: 0 },
  { ask: 'search the first game', command: 1, game: FIRST, answer: 0, gives: 0x8008 },
  { ask: 'search the second game', command: 1, game: SECOND, answer: 0, gives: 0x0001 },
  { ask: 'delete', command: 4, game: FIRST, sub: 3, answer: 0 },
  { ask: 'delete it again', command: 4, game: FIRST, sub: 3, answer: 0x82 },
  { ask: 'save three blocks around the others', command: 3, size: 192, game: FIRST, sub: 1, data: DATA + 320, answer: 0 },
  { ask: 'load three blocks', command: 2, size: 150, game: SECOND, sub: 0, data: BACK, answer: 0 },
  { ask: 'load the three around the others', command: 2, size: 192, game: FIRST, sub: 1, data: BACK + 0x100, answer: 0 },
  { ask: 'save more than there is room for', command: 3, size: 21 * 64, game: SECOND, sub: 1, data: DATA, answer: 0x84 },
  { ask: 'save as much as there is room for', command: 3, size: 20 * 64, game: SECOND, sub: 1, data: DATA, answer: 0 },
  { ask: 'the title of the first file', command: 5, size: 0, data: BACK + 0x200, answer: 0, gives: 1 << 8 },
  { ask: 'the title of a file past the last', command: 5, size: 4, data: BACK + 0x200, answer: 0x82 },
  { ask: 'a name that is not there', command: 7, data: BACK + 0x300, answer: 0x82 },
  { ask: 'save a name', command: 6, data: DATA + 512, answer: 0 },
  { ask: 'load the name', command: 7, data: BACK + 0x300, answer: 0 },
];
const cards = (a: Asm68k): void => {
  a.lea(abs(DATA), 0).moveq(0, 0).move('w', imm(0x7ff), d(1)).label('data').addi('b', 0x35, d(0)).move('b', d(0), post(0)).db('f', 1, 'data');
  ASKED.forEach((q, k) => {
    a.move('b', d(0), abs(WATCHDOG));
    a.move('b', imm(q.command), abs(BIOS.CARD_COMMAND)).move('l', imm(q.data ?? 0), abs(BIOS.CARD_START)).move('w', imm(q.size ?? 0), abs(BIOS.CARD_SIZE));
    a.move('w', imm(q.game ?? 0), abs(BIOS.CARD_FCB)).move('w', imm((q.sub ?? 0) << 8), abs(BIOS.CARD_SUB)).move('b', imm(0x55), abs(BIOS.CARD_ANSWER));
    a.jsr(abs(CALL.CARD));
    a.move('b', abs(BIOS.CARD_ANSWER), abs(RAM + 4 * k)).move('w', abs(BIOS.CARD_SUB), abs(RAM + 4 * k + 2));
  });
};

// ----- the check -----

type Console = { ram: (at: number, count: number) => number[]; vram: (at: number, count: number, step?: number) => number[]; card: () => number[]; pads: (one: number, two?: number) => void; frames: (n: number) => void };
type Item = { id: string; cartridge: () => Uint8Array; wrong: (c: Console) => string[] };

const differ = (what: string, got: readonly number[], want: readonly number[]): string[] =>
  got.length === want.length && got.every((v, k) => v === want[k]) ? [] : [`${what}: ${got.slice(0, 24).map((v) => v.toString(16)).join(' ')}, not ${want.slice(0, 24).map((v) => v.toString(16)).join(' ')}`];
const back = (a: Asm68k): void => { a.jmp(abs(CALL.SYSTEM_RETURN)); };

const ITEMS: Item[] = [
  { id: 'the requests of a cartridge with a logo of its own', cartridge: () => cartridge(back, undefined, 1), wrong: (c) => { c.frames(40); return differ('requests', c.ram(LOG, 5), [0, 1, 2, 2, 2]); } },
  { id: 'the requests of a cartridge without one', cartridge: () => cartridge(back, undefined, 2), wrong: (c) => { c.frames(40); return differ('requests', c.ram(LOG, 4), [0, 2, 2, 2]); } },
  {
    id: 'the options and the kind of console', cartridge: () => cartridge(() => {}),
    wrong: (c) => { c.frames(40); return [...differ('options', c.ram(BIOS.GAME_DIP, 16), [0x42, 0x20, 0xff, 0xff, 0x37, 0x64, 2, 0, 9, 0, 0, 0, 0, 0, 0, 0]), ...differ('system', c.ram(BIOS.SYSTEM_MODE, 4), [0x80, 2, 0, 1])]; },
  },
  {
    id: 'FIX_CLEAR and LSP_1ST', cartridge: () => cartridge((a) => {
      a.move('w', imm(1), abs(LSPC + 4)).move('w', imm(0), abs(LSPC)).move('w', imm(0x85ff), d(1)).label('all').move('w', imm(0x5a5a), abs(LSPC + 2)).db('f', 1, 'all');
      a.move('w', imm(0x7800), abs(LSPC));
      a.move('w', imm(0x8000), abs(LSPC)).move('w', imm(0x5ff), d(1)).label('high').move('w', imm(0x5a5a), abs(LSPC + 2)).db('f', 1, 'high');
      a.jsr(abs(CALL.FIX_CLEAR)).jsr(abs(CALL.LSP_1ST));
    }),
    wrong: (c) => {
      c.frames(60);
      return [
        ...differ('left', c.vram(0x7000, 32), list(32, () => 0x20)), ...differ('middle', c.vram(0x7020, 38 * 32), list(38 * 32, () => 0xff)), ...differ('right', c.vram(0x74e0, 32), list(32, () => 0x20)),
        ...differ('shrinking', c.vram(0x8000, 381), list(381, () => 0x0fff)), ...differ('heights', c.vram(0x8200, 381), list(381, () => 0)), ...differ('columns', c.vram(0x8400, 381), list(381, () => 0xbe00)),
        ...differ('sprite 0', c.vram(0, 64), list(64, (k) => (k & 1 ? 0 : 0xff))), ...differ('sprite 1', c.vram(64, 2), [0x5a5a, 0x5a5a]),
      ];
    },
  },
  {
    id: 'MESS_OUT', cartridge: () => cartridge(messages, LISTS),
    wrong: (c) => {
      c.frames(40);
      const want: number[] = c.vram(0x7000, 0x500).map((_, k) => (k < 32 || k >= 0x4e0 ? 0x20 : 0xff));
      for (const [at, words, step] of WRITTEN) words.forEach((w, k) => { want[at - 0x7000 + k * step] = w; });
      const got = c.vram(0x7000, 0x500);
      return got.flatMap((v, k) => (v === want[k] ? [] : [`word ${(0x7000 + k).toString(16)}: ${v.toString(16)}, not ${want[k].toString(16)}`]));
    },
  },
  {
    id: 'the joysticks', cartridge: () => cartridge((a) => a.move('b', imm(1), abs(BIOS.USER_MODE)).move('w', imm(7), abs(LSPC + 12)).moveToSr(imm(0x2000))),
    wrong: (c) => {
      c.frames(40);
      const out = differ('at rest', c.ram(BIOS.P1, 5), [1, 0, 0, 0, 0]);
      c.pads(0x011, 0x082);
      c.frames(1);
      out.push(...differ('player 1, pressed', c.ram(BIOS.P1, 5), [1, 0x00, 0x11, 0x11, 0x11]), ...differ('player 2, pressed', c.ram(BIOS.P2, 5), [1, 0x00, 0x82, 0x82, 0x82]));
      c.pads(0x031, 0x082);
      c.frames(1);
      out.push(...differ('one more', c.ram(BIOS.P1, 5), [1, 0x11, 0x31, 0x20, 0x20]), ...differ('player 2, held', c.ram(BIOS.P2, 5), [1, 0x82, 0x82, 0, 0]));
      // Held: repeated after 16 frames, and then each 8.
      const repeats = list(40, (k) => { c.frames(1); return c.ram(BIOS.P1 + 4, 1)[0] === 0 ? -1 : k + 1; }).filter((k) => k > 0);
      out.push(...differ('repeats', repeats, [16, 24, 32, 40]));
      c.pads(0x300, 0x000);
      c.frames(1);
      out.push(...differ('Start and Select, pressed', c.ram(BIOS.STATCURNT, 2), [3, 3]), ...differ('the start', c.ram(LOG + 0x100, 2), [1, 1]));
      c.pads(0x000, 0x100);
      c.frames(1);
      out.push(...differ('Start of player 2', c.ram(BIOS.STATCURNT, 2), [4, 4]), ...differ('the second start', c.ram(LOG + 0x100, 2), [2, 2]));
      c.pads(0x100, 0x100);
      c.frames(1);
      return [...out, ...differ('Start of one who plays', [...c.ram(BIOS.STATCURNT, 2), ...c.ram(LOG + 0x101, 1)], [5, 1, 2])];
    },
  },
  {
    id: 'CARD', cartridge: () => cartridge(cards),
    wrong: (c) => {
      c.frames(120);
      const data = (at: number, n: number): number[] => list(n, (k) => ((at - DATA + k + 1) * 0x35) & 0xff);
      const out = ASKED.flatMap((q, k) => {
        const [code, , high, low] = c.ram(RAM + 4 * k, 4);
        return [...differ(q.ask, [code], [q.answer]), ...(q.gives === undefined ? [] : differ(`${q.ask}, the number`, [(high << 8) | low], [q.gives]))];
      });
      const card = c.card();
      const magic = [0, 2, 4, 6, 8, 10, 12, 14].map((k) => card[0x20 + k]);
      return [
        ...out, ...differ('three blocks', c.ram(BACK, 151), [...data(DATA + 64, 150), 0]), ...differ('three around the others', c.ram(BACK + 0x100, 192), data(DATA + 320, 192)),
        ...differ('the title', c.ram(BACK + 0x200, 21), [...data(DATA + 320, 20), 0]), ...differ('the name', c.ram(BACK + 0x300, 17), [...data(DATA + 512, 16), 0]),
        ...differ('the card\'s sign', magic, [...letters('NEO-GEO'), 0x80]), ...differ('its size', card.slice(10, 12), [0x10, 0]), ...differ('its copy of the table', card.slice(0x100, 0x140), card.slice(0xc0, 0x100)),
        ...differ('the first blocks', card.slice(0xc0, 0xc5), [2, 2, 2, 2, 2]), ...differ('the directory', card.slice(0x40, 0x4c), [1, 2, 2, 5, 0, 0x99, 0x99, 6, 15, 2, 2, 9]),
      ];
    },
  },
];

export const neoGeoStartRomCalls: Check = {
  id: 'neo-geo-start-rom-calls',
  machine: 'neo-geo',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const design = elaborate(sources, 'neogeo_aes(MIB = 1)');
    const bios = swapped(neoGeoStartRom());
    const items: ItemResult[] = ITEMS.map(({ id, cartridge: make, wrong }) => {
      const s = new Session(design, wasm);
      s.load('bios', bios);
      s.load('cartridge', make());
      const memory = (path: string): Uint32Array => {
        const slot = s.machine.memSlot(path);
        const cells = new Uint32Array(design.mems[slot].size);
        s.machine.copyMemory(slot, cells);
        return cells;
      };
      const failures = wrong({
        ram: (at, count) => { const cells = memory('board.ram'); return list(count, (k) => { const a = at - RAM + k; return a & 1 ? cells[a >> 1] & 0xff : cells[a >> 1] >> 8; }); },
        vram: (at, count, step = 1) => { const cells = memory('board.video.vram'); return list(count, (k) => cells[at + k * step]); },
        card: () => Array.from(memory('board.card')),
        pads: (one, two = 0) => { s.setInput('pad1', BigInt(one)); s.setInput('pad2', BigInt(two)); },
        frames: (n) => { s.run(n * FRAME); },
      });
      return { id, passed: failures.length === 0 ? 1 : 0, total: 1, failures };
    });
    return { check: 'neo-geo-start-rom-calls', unit: 'subject', items };
  },
};
