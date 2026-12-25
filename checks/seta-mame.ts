// Seta's boards (machines/seta) against MAME's own driver for them, as checks/mame-board.ts compares a board: programs of
// UGM's own for the 68000, with sprites, tiles, palettes and sounds that UGM makes. The programs find the board's chips where
// the set's own memory map has them.

import { abs, an, Asm68k, d, imm, ind, post } from './asm68k.ts';
import { checkOf, extent, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import { blanksProgram, random, type Words, type Write } from './m68k-blanks.ts';
import type { GameSet, Sets } from '../web/sets.ts';

export const stored = (all: Sets, set: GameSet, storage: string): number[] => all.data[set.data.find((i) => all.data[i][0] === storage)!][1];

// Where the set's memory map has what: the first byte address of each kind of page and what each of the ports' words does, by the
// numbers of seta.ugm.
export function mapOf(all: Sets, set: GameSet) {
  const pages = stored(all, set, 'pages'), ports = stored(all, set, 'ports'), board = stored(all, set, 'board');
  const page = (kind: number): number => pages.indexOf(kind) << 14; // negative: the map has none
  const port = (find: (does: number) => boolean): number => { const i = ports.findIndex(find); return i < 0 ? -1 : page(16 + (i >> 4)) + 2 * (i & 15); };
  const falls = (does: number): number | undefined => { const at = port((x) => x >> 4 === does); return at < 0 ? undefined : at; };
  const read = (does: number): number | undefined => { const at = port((x) => (x & 15) === does); return at < 0 ? undefined : at; };
  const signed = (v: number): number => (v << 24) >> 24;
  return {
    ram: page(128),
    sprites: page(2), spritesY: page(3), tiles: [page(4), page(5)], control: [pages.includes(14) ? page(14) : page(6), page(7)], palette: page(8) + (board[8] === 1 ? 0x400 : 0), palette2: page(9), sound: page(10), timer: page(11),
    video: port((x) => x >> 4 === 1), reads: Array.from({ length: 128 }, (_, i) => i).filter((i) => (ports[i] & 15) !== 0).map((i) => page(16 + (i >> 4)) + 2 * (i & 15)),
    layers: board[5], six: board[6], colours: board[7], left: signed(board[11]), flags: board[13], power: board.slice(18, 21), levels: [board[21], ...board.slice(14, 17)].filter((x) => x), falls: { 2: falls(2), 4: falls(3), 3: falls(4) ?? falls(5) }, fallsRead: { 4: read(14) }, flag: port((x) => x >> 4 === 11),
    clock: Number(/CLOCK = (\d+)/.exec(set.root)?.[1] ?? (set.root.startsWith('seta') ? 16000000 : 8000000)),
    port, page,
  };
}
type Map68 = ReturnType<typeof mapOf>;

// The programs change the video state from the interrupt that is furthest from the picture's drawing.
export const program = (m: Map68, first: Words[], blanks: Write[][], reads?: number[], more?: Parameters<typeof blanksProgram>[4]): Uint8Array => {
  const level = m.levels.at(-1)!;
  const counted = m.levels.length > 1 ? m.levels[0] : m.timer > 0 ? 4 : undefined;
  return blanksProgram({ ram: m.ram, stack: m.ram + 0x3ff0, level, counted, falls: m.falls, fallsRead: m.fallsRead }, [{ at: m.ram + 0x10, words: [0] }, ...first], blanks, reads, more);
};

// The picture: sprites, columns and layers at random, and after each picture other scrolls, registers, sprites and turns.
export function pictureRun(all: Sets, name: string, seed: number, frames: number, extra?: { storages: Record<string, Uint8Array>; before?: Words[]; writes?: Write[][]; more?: Parameters<typeof blanksProgram>[4] }): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const m = mapOf(all, set);
  // Tiles of which a part is transparent, and a part has only some of the colour's bits.
  const pixels = (bytes: number, planes: (i: number) => number[], step: number): Uint8Array => {
    const out = new Uint8Array(bytes);
    for (let i = 0; i < step; i++) {
      const how = r(8), part = r(256);
      for (const at of planes(i)) out[at] = how < 3 ? 0 : how < 5 ? part & (r(2) * 0xff) : r(256);
    }
    return out;
  };
  const halves = extent(set, 'gfx1') / 2;
  const gfx1 = pixels(2 * halves, (i) => [2 * i, 2 * i + 1, 2 * i + halves, 2 * i + 1 + halves], halves / 2);
  if (m.flags & 32) for (let i = 0; i < gfx1.length; i++) gfx1[i] ^= 0xff;
  const layer = (k: number): Uint8Array => {
    const bytes = (m.six >> k) & 1 ? 3 : 2, all = extent(set, `gfx${k + 2}`);
    return pixels(all, (i) => Array.from({ length: bytes }, (_, b) => i * bytes + b), Math.floor(all / bytes));
  };

  const count = 0x2000;
  const code = (k: number): number => r(65536) & (0xc000 | ((1 << Math.min(14, m.power[k])) - 1));
  const codes = Array.from({ length: count }, (_, i) => ((i & 0x200) === 0 ? code(0) : r(65536)));
  const table = (k: number): number[] => Array.from({ length: count }, (_, i) => ((i & 0x800) === 0 ? code(k + 1) : r(65536)));
  const colours = (n: number): number[] => Array.from({ length: n }, () => r(65536));
  const turn = (): number => (r(3) === 0 ? 0x40 : 0);
  const first: Words[] = [
    ...(extra?.before ?? []), { at: m.spritesY, words: Array.from({ length: 0x300 }, () => r(256)) },
    { at: m.sprites, words: codes },
    ...Array.from({ length: m.layers }, (_, k): Words => ({ at: m.tiles[k], words: table(k) })),
  ];
  const put = (at: number, words: number[]): Write[] => words.map((w, i): Write => [at + 2 * i, w]);
  const shown = [...put(m.palette, colours(m.layers === 2 ? 0x600 : 0x200)), ...(m.palette2 > 0 ? put(m.palette2 - 0x400, colours(0x200)) : [])];
  const blanks = Array.from({ length: frames }, (_, k): Write[] => {
    if (k < 1) return [[m.ram + 8, 0]];
    // MAME puts the changed colours of a turned picture elsewhere than the layer itself, so none is both here.
    const video = r(4) | (m.colours === 2 && r(2) === 0 ? 4 : 0);
    const turned = video & 4 ? 0 : turn();
    const some = Array.from({ length: 8 }, (): Write[] => { const n = r(512) + 0x1000 * r(2); return [[m.sprites + 2 * n, code(0)], [m.sprites + 2 * n + 0x400, r(65536)], [m.spritesY + 2 * (n & 511), r(256)]]; }).flat();
    return [
      ...(k === 1 ? shown : []), ...some, [m.spritesY + 0x600, r(4) | turned], [m.spritesY + 0x602, r(128)], [m.spritesY + 0x604, r(256)], [m.spritesY + 0x606, r(256)],
      ...Array.from({ length: 6 }, (): Write => [m.spritesY + 0x400 + 0x20 * r(16) + 8 * r(2), r(256)]),
      ...Array.from({ length: m.layers }, (_, k): Write[] => [[m.control[k], r(65536)], [m.control[k] + 2, r(65536)], [m.control[k] + 4, r(4) * 8]]).flat(),
      ...(m.video > 0 ? [[m.video, video] as Write] : []), ...(extra?.writes?.[k] ?? []),
    ];
  });
  const storages = { maincpu: program(m, first, blanks, undefined, extra?.more), gfx1, ...(m.layers > 0 ? { gfx2: layer(0) } : {}), ...(m.layers > 1 ? { gfx3: layer(1) } : {}), ...extra?.storages };
  return { name: `pictures, ${name}`, set: name, storages, frames, held: [] };
}

// The X1-010, whose registers MAME reads once each 20 ms, for all of the samples of the 20 ms before: a program that writes them
// only at the start of each 20 ms, before the first sample there, and otherwise waits, by its instructions' cycles.
export function soundRun(all: Sets, name: string, seed: number, frames: number, right?: true): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const m = mapOf(all, set);
  const part = m.clock / 50, voices = m.clock > 8000000 ? 2 : 1;
  const parts = Math.floor(frames / 0.6 / 2);
  const a = new Asm68k(0);
  // Waits so many cycles, at least 30, that are a multiple of 2.
  let waits = 0;
  const wait = (cycles: number): void => {
    let n = Math.floor((cycles - 22) / 10);
    while ((cycles - 22 - 10 * n) % 4 !== 0) n--;
    a.move('w', imm(n), d(1)).label(`wait${waits}`).db('f', 1, `wait${waits++}`);
    for (let c = 22 + 10 * n; c < cycles; c += 4) a.nop();
  };
  a.dcl(m.ram + 0x3ff0, 'start');
  for (let v = 2; v < 64; v++) a.dcl('start');
  const WAVES = 0x2000 - 0x80;
  a.label('start').moveToSr(imm(0x2700)).lea(abs('waves'), 0).lea(abs(m.sound + 0x100), 1).move('w', imm(WAVES - 1), d(0));
  a.label('copy').move('w', post(0), post(1)).db('f', 0, 'copy').lea(abs('rows'), 0);
  wait(2 * part + 16 - (40 + 16 + 12 + 12 + 8 + 22 * WAVES + 4 + 12));
  a.label('next');
  for (let i = 0; i < 8 * voices; i++) a.move('l', post(0), an(1)).move('w', post(0), ind(1));
  wait(part - 8 * voices * 24 - 10);
  a.b('ra', 'next');
  a.label('waves');
  for (let w = 0x80; w < 0x2000; w++) { const x = w & 0x7f; a.dcw(w < 0x1000 ? r(256) : (w >> 7) % 4 === 0 ? r(256) : Math.round(120 * Math.sin((2 * Math.PI * x * (1 + ((w >> 7) % 4))) / 128)) & 0xff); }
  a.label('rows');
  const seconds = Math.min(16, extent(set, 'x1snd') >> 16);
  for (let k = 0; k < parts * voices; k++) {
    const v = r(16), at = (i: number): number => m.sound + 2 * (8 * v + i);
    const wave = r(2), slow = r(4) === 0 ? 0x80 : 0;
    const start = r(16 * seconds - 1);
    const regs = wave ? [r(32), r(256), r(64), 1 + r(255), 1 + r(31)] : [r(256), r(8) === 0 ? 0 : 1 + r(48), 0, start, 0xff - start - r(4)];
    a.dcl(at(0)).dcw(0);
    regs.forEach((x, i) => a.dcl(at(i + 1)).dcw(x));
    a.dcl(at(0)).dcw(r(8) === 0 ? 0 : 1 | slow | (wave ? 2 | (r(2) << 2) : 0));
    if (m.video > 0) a.dcl(m.video).dcw(m.flags & 4 ? r(8) << 3 : 0);
    else a.dcl(m.ram).dcw(0);
  }
  for (let k = 0; k < 8 * voices * 50; k++) a.dcl(m.ram).dcw(0);
  const x1snd = Uint8Array.from({ length: extent(set, 'x1snd') }, () => r(256));
  return { name: `the X1-010, ${name}${right ? ', right' : ''}`, set: name, storages: { maincpu: a.bytes(), x1snd }, frames, held: [], sound: { rate: 31250, samples: Math.floor(31250 * frames * 0.016), ...(right ? { right } : {}) } };
}

// The board's reads and writes other than pictures: after each interrupt the 68000 writes words to the chips' registers and memory and
// reads them, the players' controls and the switches, and counts the board's other interrupts, among them the timer's.
// No coins, whose contact MAME closes for five frames each time, and no controls of Athena no Hatena?, whose cabinet MAME lets its
// user choose.
function busRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const m = mapOf(all, set);
  const chips = [m.sprites, m.spritesY, m.spritesY + 0x400, m.spritesY + 0x600, ...m.tiles.slice(0, m.layers), ...m.control.slice(0, m.layers), m.palette, m.sound + 0x100, m.sound + 0x2000];
  const blanks = Array.from({ length: frames }, (): Write[] => [
    ...chips.map((at): Write => [at + 2 * r(3), r(65536)]), ...(m.video > 0 ? [[m.video, r(4)] as Write] : []),
  ]);
  const reads = [...m.reads, ...chips.flatMap((at) => [at, at + 2, at + 4]), m.spritesY + 0x608];
  const more = { code: (a: Asm68k) => {
    if (m.timer > 0) a.move('w', imm(0x36), abs(m.timer + 6)).move('w', imm(0x88), abs(m.timer)).move('w', imm(0x13), abs(m.timer));
  }, data: () => {} };
  return { name: `the bus, ${name}`, set: name, storages: { maincpu: program(m, [], blanks, reads, more) }, frames, held: Array.from({ length: frames }, (_, k) => [0, 1, 2, 3].map(() => (k === 0 || name === 'atehate' ? 0 : r(8192)))) };
}

export const SETA: BoardCheck = {
  id: 'seta-mame',
  machine: 'seta',
  files: ['seta/seta', 'm68000/m68000', 'x1-001/x1-001', 'x1-010/x1-010', 'i8253/i8253', 'cabinet/cabinet'].map((f) => `machines/${f}.ugm`),
  ports: [...['P1', 'P2', 'COINS', 'EXTRA', 'P3', 'P4'].map((tag) => ({ tag, bits: 8 })), { tag: 'DSW', bits: 16 }],
  frameTicks: (root) => Math.ceil(Number(/CLOCK = (\d+)/.exec(root)?.[1] ?? 16000000) / 56) + 1, // more than the longest
  memory: (set, all) => {
    const m = mapOf(all, set);
    return [{ storage: 'board.ram', bytes: 2, cpu: ':maincpu', from: m.ram, to: m.ram + 0x3eff }]; // the end of the first 16 KiB is the stack
  },
  sound: (_rate, right, set) => {
    const full = (v: number): number => Math.max(-1, Math.min(1, (v * 546) / 2 ** 23));
    const apart = right !== undefined || set.root.includes('WIDTH');
    return { first: 2, strobe: 'strobe', signals: ['sound.left', 'sound.right'], mix: ([l, r]) => Math.trunc((apart ? full(right ? r : l) : (full(l) + full(r)) / 2) * 32767) };
  },
  runs: (all) => [
    pictureRun(all, 'drgnunit', 1, 30), pictureRun(all, 'wits', 2, 30), pictureRun(all, 'blandia', 3, 40), pictureRun(all, 'rezon', 4, 30), pictureRun(all, 'zingzip', 5, 30), pictureRun(all, 'jjsquawk', 6, 30),
    pictureRun(all, 'gundhara', 7, 30), pictureRun(all, 'eightfrc', 8, 30), pictureRun(all, 'extdwnhl', 9, 30), pictureRun(all, 'oisipuzl', 10, 30), pictureRun(all, 'orbs', 11, 30), pictureRun(all, 'blockcar', 12, 30),
    pictureRun(all, 'madshark', 13, 30),
    soundRun(all, 'rezon', 14, 60), soundRun(all, 'blandia', 15, 60), soundRun(all, 'drgnunit', 16, 60), soundRun(all, 'extdwnhl', 17, 60), soundRun(all, 'extdwnhl', 17, 60, true),
    ...['drgnunit', 'wits', 'rezon', 'stg', 'blandia', 'blockcar', 'qzkklogy', 'umanclub', 'zingzip', 'atehate', 'daioh', 'jjsquawk', 'kamenrid', 'madshark', 'msgundam', 'oisipuzl', 'qzkklgy2', 'wrofaero', 'eightfrc', 'magspeed', 'orbs', 'extdwnhl', 'gundhara']
      .map((name, i) => busRun(all, name, 20 + i, 30)),
  ],
  seen: [
    { pictures: '40ec438b493ef8b2ee8d19d6ecf1215964b886765c00522f170d76b0abc74fe5', memory: '48afd1479340c9f1b12700e16cc9c84492eb274b348f53b053e637f59a89b690' },
    { pictures: '68a669be30d89c7f07f888c5c62853cae7f9a2ea24676b536ad33c8757e3a516', memory: '4fef3b33b79337ca5296cbe11d34948988552ea96e400d8f80d5a06d6bdec201' },
    { pictures: 'ae6c222770a90049a5d355721d31b80b1c9bb5e96c068beeed73de67645ea05e', memory: '0d42b942b6daad97bf4b0452736b51d4aa06bd41ba586673f4f0377ab6448d2c' },
    { pictures: 'c1840e8d275eea883520359ee23effcaac20c235792f65e9fe5ec666048b599c', memory: '9beaf1f6358eb8af74e83e23ddb7f6a1127d5b22402321dc569222cea34a68a6' },
    { pictures: '820b1f16cf75c474d2047f76be12bf5c76c71244602c151512943f8855eb1354', memory: 'b9076b9ffa085fa8b9fd1ef7ee5933abb50e9fcbfd39814318d6586d6243e91e' },
    { pictures: '43fdb2f226b22cbf4f5d6f0e0649124547f1a82d26e863348921857cc3f27aa5', memory: '59b1bc9a04f3fb5565551da74e3a9de9fc0cc7827a63e75cc53b4f8994339718' },
    { pictures: '7643728da318418360b86ccd6b40b74fa887c8a9c9c0f476142a4a8c70760eb4', memory: '59b1bc9a04f3fb5565551da74e3a9de9fc0cc7827a63e75cc53b4f8994339718' },
    { pictures: 'dcd63c4f2a5cc94f0c15440efb19a6bbe83c1661c73a7dcf47ec30cd25c1dd23', memory: 'f24fc0dca49617b0936c55ff47bd097e356be2f546abc129e05a2e4f1c223b42' },
    { pictures: '072adba8f41a26c0d832b51915e6a0768c958fcfa1460fc164b7bb76664ece83', memory: '59b1bc9a04f3fb5565551da74e3a9de9fc0cc7827a63e75cc53b4f8994339718' },
    { pictures: 'cebd70e8ad8c7e45e93a0a55640b9e17f8120545fe3cfc7a8d9c7589fdd80f10', memory: 'f24fc0dca49617b0936c55ff47bd097e356be2f546abc129e05a2e4f1c223b42' },
    { pictures: '635844b732deb2067f6961f43f981f2e78891b63bfde4b36e73e55fd7d4ca1e7', memory: '0ffc7a9899b5e21be9f786a74a982d4c2e40799a472db91aa1ed84a5648f78fb' },
    { pictures: '48c9c1d989240eaa3718719d46403461b3a18fcb146626e6d0c6afe563a7df2f', memory: 'c2cc98664cf1bea0bbcf6220e4f14803d5579e1e06e3edd886ca4aabee2e1ff8' },
    { pictures: '21a77a7d3b8b2a395c59640f54fe812a72236592da3038385e637e72e1fb8b0b', memory: '28c2d95e39ffeaf931843ce10208674a3548ecc915aef10fa5e27e1675042232' },
    { pictures: '0c3b31bf3c9f4adec11e2b736e84b254cf3c5b4a89b9bc96f72987c48d27c7fa', memory: 'dbd7e2a1e3209b7914264834f82f4463e09ad552c19280705c64a1fb97c86292', sound: 'bf8711abcbf2f45e7f0917ec53e5d2bb9a20ecb4c27b1cf449547a357807e535' },
    { pictures: '0c3b31bf3c9f4adec11e2b736e84b254cf3c5b4a89b9bc96f72987c48d27c7fa', memory: 'dbd7e2a1e3209b7914264834f82f4463e09ad552c19280705c64a1fb97c86292', sound: '7a74dfbd466967af7f7531d000de0e5eb1ef5d878614fbbebb0dc96c5dc9a4ca' },
    { pictures: '0c3b31bf3c9f4adec11e2b736e84b254cf3c5b4a89b9bc96f72987c48d27c7fa', memory: 'dbd7e2a1e3209b7914264834f82f4463e09ad552c19280705c64a1fb97c86292', sound: '6d210bd59d88729339a8456fcc870b6c3bd26e62bf0b9074999e127e7ba9fa8b' },
    { pictures: '28380975da5bff59b155d195da0b1ef2115bb61c3f1a96a50d0a23d5b277c1cc', memory: 'dbd7e2a1e3209b7914264834f82f4463e09ad552c19280705c64a1fb97c86292', sound: 'be73ca60dd0ff230932d4eae2542b4a6d5ba682eab1814065221cb8b6cf47932' },
    { pictures: '28380975da5bff59b155d195da0b1ef2115bb61c3f1a96a50d0a23d5b277c1cc', memory: 'dbd7e2a1e3209b7914264834f82f4463e09ad552c19280705c64a1fb97c86292', sound: 'e64a9de594aeea06b33c4e7247e08eb4ff6d970122190f18ef8c867310cd1ca3' },
    { pictures: 'c61f4213580b00666100ec63b7b737d5742133701e69d6bb492ba7aba3f70c38', memory: 'a216f6a5ba0c964c10c930ecef2c682d9d270f8ee4b464ec7a70be6b156e1f6c' },
    { pictures: '788ae0147bdf979a6575938ca2d7d4403788588f7be2010f03776c968fd1ab49', memory: 'c7fbad608df3f8006b4320945742ac66fb022238772531c2467aa998d1baf858' },
    { pictures: '788ae0147bdf979a6575938ca2d7d4403788588f7be2010f03776c968fd1ab49', memory: 'c0fed37a1ca982a199a6aea93f6ae2a2d8c2e53f01b36fb945819ba06f5aff96' },
    { pictures: '2437c8c1c26d0657fab9c8f38d95739499df1a0c0a33050c2d3c9d7904d9b028', memory: '348c352a8437af5a9b140b3bfbc6de96d6c3d8a9811e6e84e26d1fc866c8b65d' },
    { pictures: '788ae0147bdf979a6575938ca2d7d4403788588f7be2010f03776c968fd1ab49', memory: '313195e09ab40fee72698c0ad8a4e09fcd9adef54e99bcf05e6a73aa5ba159f7' },
    { pictures: '788ae0147bdf979a6575938ca2d7d4403788588f7be2010f03776c968fd1ab49', memory: 'e8a1afbfee32d9f2fc121572584a4b69cd6e6b981339aa3c345e8503072c4ca5' },
    { pictures: '30d1129635dd19748233d77090ee69521696462df6fd512a77eeb9fd1bc4e40b', memory: '59c71d1a52c5a939e7d1c56e55ff841ca6acf0ac884944a35a085af4592df73e' },
    { pictures: '788ae0147bdf979a6575938ca2d7d4403788588f7be2010f03776c968fd1ab49', memory: '7f60f55bfb4a5c3e728e367459dd510de81615da24cf00b2f8521657e9e7d873' },
    { pictures: '788ae0147bdf979a6575938ca2d7d4403788588f7be2010f03776c968fd1ab49', memory: '1da5aa2fae93b7a5c0f2e6a84073252fca754d8ae43ec7e7fe82fa590c40e934' },
    { pictures: '788ae0147bdf979a6575938ca2d7d4403788588f7be2010f03776c968fd1ab49', memory: 'd62da1659f39ed1bf180dfed7d9f1b8b29796ab7f9def60a75f91e94dd589bd8' },
    { pictures: '788ae0147bdf979a6575938ca2d7d4403788588f7be2010f03776c968fd1ab49', memory: '6de3553b3be37a5e5e6a5a3a3d89fddc8b158cca41050fd141287a31a7bb8f61' },
    { pictures: '788ae0147bdf979a6575938ca2d7d4403788588f7be2010f03776c968fd1ab49', memory: '43321945b244d6116843378840ca3c41c17e2b987e5d5ef3247aeb5d8e2f77b0' },
    { pictures: '788ae0147bdf979a6575938ca2d7d4403788588f7be2010f03776c968fd1ab49', memory: 'a5635ed4a5c7fd594936d7147d682a9fc053e3f080a00ac88fea692c0853f63c' },
    { pictures: '4845f5b0aeaf0473275506754fac525ec7a4f1d788f9cd7a0604f4a51d744cf8', memory: '01ad397df111715c770286d6e6723e0496975eb2763733f57538f3cefa725e0f' },
    { pictures: '788ae0147bdf979a6575938ca2d7d4403788588f7be2010f03776c968fd1ab49', memory: '19319f8611d17f65d5bd84fe2307c9ab681458847d994c93a7d771d244e09ca9' },
    { pictures: 'f4f1320b113799455c41a52af619b3e14bc6332d8b2dd646910bd290201ab054', memory: '38bed4ed073c5546068de9384ae81357ad5cd052aa9fc448a4a7ce0936edf65d' },
    { pictures: 'f53a2361eed91b3e852c323101193f107f552a3647566e7d0010e3a31ee2bfc5', memory: 'baa5d94ea16b949838b7d24e76105fa525e9e74f40b2425196f4d38392c9c7e8' },
    { pictures: '788ae0147bdf979a6575938ca2d7d4403788588f7be2010f03776c968fd1ab49', memory: '2f35972c5a18cb175c291d8201736fd69751e9e398f4728542baf5c1279eeef1' },
    { pictures: '4845f5b0aeaf0473275506754fac525ec7a4f1d788f9cd7a0604f4a51d744cf8', memory: '5ac559008bfc99662d30f9a96e2d642c0d97e8d84e3af94f45eb8626668f4003' },
    { pictures: '788ae0147bdf979a6575938ca2d7d4403788588f7be2010f03776c968fd1ab49', memory: '9ca1cd33a72e32ec010e6bc2e879b43bb95c88039b5c652f09baa15a84ac09e9' },
    { pictures: '9f0c341239649f72bdc961260ed458dac9a21d56ff2528f34cad1076c43c406c', memory: '9c5cbf3fb111f19bcee5679f8f8b645d9118c08908caad1a5a446f2fd1273325' },
    { pictures: '742da35e2a344d9b5270ebf6ed8729d3aafe424018649b66a09694c55ec1a209', memory: '392d617371c4a3aaefe6985ae0852a4f2bfb7500571b80a5f6ec2a1c900c0435' },
    { pictures: '788ae0147bdf979a6575938ca2d7d4403788588f7be2010f03776c968fd1ab49', memory: 'c5c66d5b8fd635bf44d819fa94be4d6493974c5913442448400531b4e75a64b9' },
  ],
};

export const setaMame = checkOf(SETA);
