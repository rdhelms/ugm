// Games made in UGM: the kit of components in machines/kit, and the games built from it. Each game is a description
// in the language, run by the same runtime through the same host boundary as every other machine. These checks play
// each game from a script of button presses and hold it to the guarantees every machine has: the same state hash on
// every run and tier, snapshots that restore exactly, replay from the input log, the compiled tier in lockstep with
// the reference interpreter, and picture, sound and save memory through the host boundary. They also measure speed.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { elaborate, elaborateLink, interpreter, LinkChecker, replay, restore, Session, sha256, snapshot, type Design, type Tier } from '../src/index.ts';
import { compiled } from '../src/compile.ts';
import { closures } from '../src/closure.ts';
import { wasm } from '../src/wasm.ts';
import { describe, lockstep } from '../src/lockstep.ts';
import { machineDesign, machineSources, root } from './load.ts';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decode, parseLenses, type Lenses } from '../src/lens.ts';
import { applyMod, checkMod, fingerprint, lensEdits, MOD_FORMAT, readContents, writeContents, type Mod } from '../src/mod.ts';

const START = 16; // the start button's bit in `buttons`

// Each game shows 60 frames per second, so its clock gives the ticks of a frame: 27258 with display.ugm
// ((20 * 8 + 1 + 16) ticks per line, 18 * 8 + 10 lines) and 800 with scene.ugm.
function frameTicks(d: Design): number {
  const { num, den } = d.host.clock!;
  assert.equal(num % (den * 60n), 0n, 'a whole number of ticks in each frame');
  return Number(num / (den * 60n));
}

// A script: the value of `buttons` from the start of the given frame on.
type Script = [frame: number, buttons: number][];

// Runs `frames` frames, setting `buttons` as the script says before each frame. Returns the frames' pictures and
// the number of audio samples and the largest sample.
function play(s: Session, script: Script, frames: number, from = 0) {
  const at = new Map(script);
  const pictures: Uint8Array[] = [];
  let samples = 0;
  let loudest = 0;
  for (let f = from; f < from + frames; f++) {
    const b = at.get(f);
    if (b !== undefined) s.setInput('buttons', BigInt(b));
    const out = s.run(frameTicks(s.design) * 2, { untilFrame: true });
    assert.equal(out.frames.length, 1, `frame ${f}`);
    pictures.push(out.frames[0].rgba);
    for (const c of out.audio[0].channels) {
      samples += c.length;
      for (const v of c) loudest = Math.max(loudest, Math.abs(v));
    }
  }
  return { pictures, samples, loudest };
}



type Game = {
  dir: string;
  script: Script;
  frames: number;
  hash: string; // the state hash after the script
  check: (s: Session) => void; // what the script must have achieved
};

const GAMES: Game[] = [
  {
    // Start, then sway left and right until the stones have taken every life.
    dir: 'sparkfall',
    script: [[10, START], [11, 0], ...Array.from({ length: 31 }, (_, k): [number, number] => [40 * (k + 1), k % 2 === 0 ? 2 : 1])],
    frames: 1250,
    hash: 'a132d6c028d2439937d2ed9b09ccafb1648925b21ab5280819c421208cacaf65',
    check: (s) => {
      assert.equal(s.machine.reg('rules.state'), 3n, 'the game is over');
      assert.equal(s.machine.reg('rules.score'), 7n);
      assert.deepEqual([...s.read('record')], [7, 0], 'the best score is in the save memory');
    },
  },
  {
    // Start, then solve the first board in its fewest moves: down, right, down, right.
    dir: 'glide',
    script: [[10, START], [11, 0], [20, 8], [21, 0], [60, 2], [61, 0], [100, 8], [101, 0], [140, 2], [141, 0]],
    frames: 280,
    hash: '5dbdd17bce49287a978768d25308c20f3db19feef7f0023559987e4869ee1993',
    check: (s) => {
      assert.equal(s.machine.reg('rules.level'), 1n, 'the second board is being played');
      assert.deepEqual([...s.read('record')], [4, 0, 0, 0, 0, 0, 0, 0], 'the first board was cleared in 4 moves');
    },
  },
  {
    // Start, read the first tablet, light the three lanterns, open the gate and leave: one step every 6 frames.
    dir: 'hollow',
    script: [[10, START], [11, 0], ...route('RRDDRRRDDDRRRRRRRRRRRRRURRRRRRDRRRUURUURLDDDDLLLLLLLULLLLLDDDDDDDDLLUUUULDRDDDDLLLLLLUULLLLLLDDDDDUUURRRRURRRRRDDRRRRRRRRRRRDDDDDRRRRRR', 20, 6)],
    frames: 860,
    hash: '2c1b40b6edfa0fc1169dbd20d2ec20fcb3665f0d10a21bef7125f07bb0237357',
    check: (s) => {
      assert.equal(s.machine.reg('rules.state'), 3n, 'the explorer is out');
      assert.equal(s.machine.reg('rules.lit'), 3n);
      assert.deepEqual([...s.read('record')], [13, 0], 'the time out, in seconds, is in the save memory');
    },
  },
];

// The templates, games made to start new games from, whose art, levels and numbers are their content (content.bin).
const HOP: Game = {
  // Start, then run right: take the first coin and fall into the spikes beyond it.
  dir: 'hop',
  script: [[10, START], [11, 0], [20, 2]],
  frames: 100,
  hash: 'ff185dd11dede3a6d86c06c5e44b9ed7eac5303570e7b25fd47155a0bc7e9322',
  check: (s) => {
    assert.equal(s.machine.reg('rules.state'), 2n, 'the game is being played');
    assert.equal(s.machine.reg('rules.coins'), 1n);
    assert.equal(s.machine.reg('rules.total'), 9n);
    assert.equal(s.machine.reg('rules.lives'), 2n, 'the spikes took a life');
  },
};
const VAULT: Game = {
  // Start, then clear all three levels, one step every 4 frames.
  dir: 'vault',
  script: [[10, START], [11, 0],
    ...route('RRRRRRRRRRRRDDDLDDDLLDLLLLLLLLLUUUDDDDDRRRRRRRRRRRDDLLUUUUUUULLLL', 20, 4),
    ...route('RRRRRDDDRRURRURRRRRLLLLLLLDDLLLLLDDDDDDRRRRRRRRDLLLLLLLLUUUUUUURRRRRDRRDDDRRRUUUDDDLLLLLUUUULLLLLDDRRRDDDDDDDRRRRRRR', 400, 4),
    ...route('RRRDDDDDDDLLLUURDDRRUUUUURRRURRRRRRULLUDDDDDDRRRRRLLLLLUULLUULLLLLDDDDDDDDRRRLLLLLDDRRUUUUUUUUURRRURRRRDDDDRDDDDRDDRRR', 1000, 4)],
  frames: 1600,
  hash: '3e9345de5429bb0a396241564c110e946786f9eee8ca0ff22605b803df8a2cb2',
  check: (s) => {
    assert.equal(s.machine.reg('rules.state'), 4n, 'every level is cleared');
    assert.equal(s.machine.reg('rules.moves'), 118n, 'the last level took 118 moves');
  },
};
const RAMBLE: Game = {
  // Start, then run, jump and climb through all four levels to the end.
  dir: 'ramble',
  script: held(`
    -10 S1 -1 RJ8 R24 RJ8 R24 RJ8 R8 RJ8 R8 L8 R72 RJ8 R112 RJ8 R48 RJ8 R24 RJ8 R24 RJ8 R24 RJ8 R40 RJ16 R8 RJ8
    R88 RJ8 R32 RJ8 R171 -62 S1 -1 RJ8 R24 RJ16 R32 RJ16 R48 RJ16 R16 RJ16 R40 RJ8 R16 L8 RJ16 L8 RU8 LJ8 L16 R8
    RJ8 LJ8 R16 LJ8 L16 R88 L8 R96 RJ8 R40 RJ16 R24 RJ16 R144 RJ8 R154 -62 S1 -1 RJ8 R24 RJ16 R32 RJ16 R16 RJ16
    R24 J8 RJ8 R40 RJ8 R24 L8 R16 RJ16 R16 RJ16 R24 RJ16 R32 RJ16 R8 U8 RJ16 R8 L8 RJ8 R72 L8 J8 R8 L8 RJ8 R32
    RJ8 R32 RJ8 R40 RJ8 R24 RJ16 R16 RJ8 R24 RJ16 R8 L8 R8 RJ8 R56 L8 R24 L8 R2 -62 S1 -1 RJ8 R24 RJ8 R24 RJ8
    R64 RJ8 R16 L8 J8 R56 RJ8 R88 RJ8 R16 D8 J8 D8 LJ8 L16 LJ8 L8 LJ8 L8 LJ8 L8 R8 RJ8 R152 RJ8 R16 RJ8 R32 RJ8
    R40 RJ8 R224 L8 R89 -62 S1 -41
  `),
  frames: 4116,
  hash: 'e6c6011cde88fb7a5a0e2bfb3896accd2402abda95a4a16427d227e585051a73',
  check: (s) => {
    assert.equal(s.machine.reg('rules.state'), 5n, 'every level is cleared');
    assert.deepEqual([...s.read('record')], [3, 4, 5, 8, 8, 0, 0, 0, 0], 'the furthest level, and the most treasures taken in each');
  },
};
// Tinker, whose content also holds what its things are and what its rules say; as it comes, it is a shooter.
const TINKER: Game = {
  // Start, then shoot every imp of the first level.
  dir: 'tinker',
  script: held(`
    -10 J2 -1 L6 J12 L12 J12 L12 LJ12 R12 J6 RJ12 J12 R12 RJ24 R12 RJ6 -6 L24 R12 J6 R12 RJ12 J12 L6 LJ12 R12
    L12 LJ36 L12 LJ12 L18 R24 RJ6 R12 J12 RJ12 R24 RJ12 R12 L6 J12 RJ12 R12 J6 J6 -6 L30 R6 L6 LJ6 J6 L30 R6 L6
    R6 L78 RJ6 R18 L18 J6 LJ6 J12 R12 -40 J2 -1 R24 RJ6 R12 J12 R6
  `),
  frames: 900,
  hash: '9db509e3425617dc9ca3df71d4a9afc6489d321dff0ee1ece00b62fe071dc5a5',
  check: (s) => {
    assert.equal(s.machine.reg('rules.state'), 2n, 'the game is being played');
    assert.equal(s.machine.reg('rules.level'), 1n, 'in its second level');
  },
};
GAMES.push(HOP, VAULT, RAMBLE, TINKER);

// The machine's own content, which the host loads before the first tick (lens.ts `Lenses.content`).
function contentOf(dir: string): { name: string; bytes: Uint8Array }[] {
  const file = join(root, 'machines', dir, 'lenses.json');
  if (!existsSync(file)) return [];
  const content = (JSON.parse(readFileSync(file, 'utf8')) as { content?: Record<string, string> }).content ?? {};
  return Object.entries(content).map(([name, f]) => ({ name, bytes: new Uint8Array(readFileSync(join(root, 'machines', dir, f))) }));
}

// A Session of a game's root on `tier`, with its own content loaded.
function sessionOf(d: Design, dir: string, tier: Tier): Session {
  const s = new Session(d, tier);
  for (const c of contentOf(dir)) s.load(c.name, c.bytes);
  return s;
}

// A script that presses one direction of `steps` (L, R, U, D) every `every` frames from frame `from`, each for one
// frame.
function route(steps: string, from: number, every: number): Script {
  const bit: Record<string, number> = { L: 1, R: 2, U: 4, D: 8 };
  return [...steps].flatMap((c, k): Script => [[from + every * k, bit[c]], [from + every * k + 1, 0]]);
}

// A script of buttons held for a number of frames each, from frame 0: L, R, U, D, J (jump) and S (start) are ramble's
// buttons, and - is none.
function held(words: string): Script {
  let frame = 0;
  return words.trim().split(/\s+/).map((w): [number, number] => {
    const [, names, frames] = /^([LRUDJS]+|-)(\d+)$/.exec(w)!;
    const from = frame;
    frame += Number(frames);
    return [from, [...names].reduce((b, c) => b | (c === '-' ? 0 : 1 << 'LRUDJS'.indexOf(c)), 0)];
  });
}

for (const g of GAMES) {
  const design = (): Design => machineDesign(g.dir, g.dir);

  test(`${g.dir}: a scripted game gives its golden state hash, with picture, sound and save memory`, (t) => {
    const d = design();
    const ticksPerSecond = frameTicks(d) * 60;
    const s = sessionOf(d, g.dir, compiled);
    const start = performance.now();
    const out = play(s, g.script, g.frames);
    const seconds = (performance.now() - start) / 1000;
    g.check(s);
    // 24000 samples per second, spread over the ticks: within one sample of the exact count.
    assert.ok(Math.abs(out.samples - (s.tick * 24000) / ticksPerSecond) <= 1, `${out.samples} samples in ${s.tick} ticks`);
    assert.ok(out.loudest > 0, 'the game made sound');
    assert.ok(new Set(out.pictures.map(sha256)).size > 10, 'the picture changes');
    const speed = s.tick / seconds;
    t.diagnostic(`${g.frames} frames, ${s.tick} ticks in ${seconds.toFixed(2)} s on the compiled tier: ${(speed / 1e6).toFixed(1)}M ticks/s, ${(speed / ticksPerSecond).toFixed(1)} times real time`);
    t.diagnostic(`state hash ${s.hash()}`);
    assert.equal(s.hash(), g.hash);
    assert.equal(replay(d, s.log, s.tick, compiled).hash(), s.hash(), 'replaying the log gives the same state');
  });

  test(`${g.dir}: snapshots restore exactly, on either tier`, () => {
    const d = design();
    const half = Math.floor(g.frames / 2);
    const a = sessionOf(d, g.dir, compiled);
    play(a, g.script, half);
    const snap = a.snapshot();
    play(a, g.script, g.frames - half, half);
    const end = a.hash();
    a.restore(snap);
    play(a, g.script, g.frames - half, half);
    assert.equal(a.hash(), end, 'the same session, restored');
    const b = new Session(d, interpreter);
    b.restore({ ...snap, logLength: 0 });
    const c = new Session(d, compiled);
    c.restore({ ...snap, logLength: 0 });
    play(b, g.script, 2, half);
    play(c, g.script, 2, half);
    assert.equal(b.hash(), c.hash(), 'a snapshot continues the same on both tiers');
  });

  for (const [name, tier] of [['compiled', compiled], ['closure', closures], ['wasm', wasm]] as const) {
    test(`${g.dir}: the ${name} tier agrees with the reference interpreter in lockstep`, () => {
      const d = design();
      const frame = frameTicks(d);
      // The script's presses moved to the first frames, so that the short lockstep run covers playing, not only the
      // title: start at frame 1, then each later press one frame after the one before.
      const log = [
        ...contentOf(g.dir).map((c) => ({ tick: 0, kind: 'load' as const, name: c.name, bytes: c.bytes })),
        ...g.script.slice(0, 6).map(([, v], k) => ({ tick: frame * (k + 1), kind: 'input' as const, name: 'buttons', value: BigInt(v) })),
      ];
      const r = lockstep(d, tier as Tier, log, frame * 8, { every: 997 });
      if (r) assert.fail(describe(r));
    });
  }
}

// ----- the kit ------------------------------------------------------------------------------------------------------

// A Design whose root computes `expr` from its input `x` into its output `y`, with the kit's declarations visible.
function kitFunction(expr: string, inWidth: number, outWidth: number): (x: bigint) => bigint {
  const text = `component probe { in x: u${inWidth}; out y: u${outWidth}; comb { y = ${expr}; } }`;
  const d = elaborate([...machineSources('kit'), { file: 'probe.ugm', text }], 'probe');
  const m = interpreter(d);
  return (x) => {
    m.setInput('x', x);
    m.settle();
    return m.signal('y');
  };
}

test('kit: NOTE_STEP is equal temperament at 24000 samples per second', () => {
  const d = machineDesign('sound', 'kit');
  const table = d.tables.find((t) => t.name === 'NOTE_STEP')!;
  assert.equal(table.values.length, 96);
  table.values.forEach((v, n) => assert.equal(v, BigInt(Math.round((440 * 2 ** ((n - 45) / 12) * 65536) / 24000)), `note ${n}`));
});

test('kit: xorshift16 has period 65535 from 1', () => {
  const next = kitFunction('xorshift16(x)', 16, 16);
  const seen = new Uint8Array(65536);
  let x = 1n;
  for (let n = 0; n < 65535; n++) {
    assert.equal(seen[Number(x)], 0, `${x} repeats after ${n} steps`);
    seen[Number(x)] = 1;
    x = next(x);
  }
  assert.equal(x, 1n);
});

test('kit: every character of the font but space has a glyph, and glyph_row draws it in its ink', () => {
  const d = machineDesign('display', 'kit');
  const font = d.tables.find((t) => t.name === 'FONT')!.values;
  for (let c = 0x21; c < 0x7f; c++) assert.ok(font.slice((c - 0x20) * 8, (c - 0x1f) * 8).some((r) => r !== 0n), `0x${c.toString(16)}`);
  const row = kitFunction('glyph_row(x[10:3], x[2:0], 4\'h7)', 11, 32);
  for (let c = 0; c < 0x100; c++) {
    for (let r = 0; r < 8; r++) {
      const bits = c >= 0x20 && c < 0x7f ? Number(font[(c - 0x20) * 8 + r]) : 0;
      let want = 0n;
      for (let i = 0; i < 8; i++) if ((bits >> (7 - i)) & 1) want |= 7n << BigInt(28 - 4 * i);
      assert.equal(row(BigInt(c * 8 + r)), want, `character 0x${c.toString(16)} row ${r}`);
    }
  }
});

test('kit: a display draws its map, its sprites in number order, and scrolls', () => {
  // A 2 x 2 tile display whose map, art and palette are computed: map entry n is pattern n; pattern n's rows are all
  // colour n + 1; palette entry e is colour e. Sprite 0 is pattern 5 at (4, 4); sprite 1, under it, pattern 6 at (6, 6).
  const text = `component probe {
    in sx: u16;
    inst v: display(COLS = 2, ROWS = 2, MAP_COLS = 4, MAP_ROWS = 4, SPRITES = 2, VBLANK = 1);
    comb {
      v.tile = v.cell;
      v.pattern = 0x11111111 * (zext(v.pattern_addr[10:3], 32) + 1);
      v.sprite = v.sprite_index == 0 ? 0x80050C0C : 0x80060E0E;
      v.color = zext(v.color_index, 24);
      v.scroll_x = sx;
      v.scroll_y = 0;
    }
  }`;
  const d = elaborate([...machineSources('kit'), { file: 'probe.ugm', text }], 'probe');
  const s = new Session(d, compiled);
  const fb = (): number[] => {
    const m = s.machine;
    const slot = m.memSlot('v.fb');
    return Array.from({ length: 256 }, (_, i) => Number(m.memValue(slot, i)));
  };
  const frame = (2 * 8 + 1 + 2) * (2 * 8 + 1);
  s.run(frame * 2);
  const got = fb();
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      let want = (y >> 3) * 4 + (x >> 3) + 1;
      if (x >= 6 && x < 14 && y >= 6 && y < 14) want = 7;
      if (x >= 4 && x < 12 && y >= 4 && y < 12) want = 6;
      assert.equal(got[y * 16 + x], want, `pixel (${x}, ${y})`);
    }
  }
  s.setInput('sx', 3n);
  s.run(frame * 2);
  const scrolled = fb();
  assert.equal(scrolled[0], 1, 'the map scrolls by 3 pixels');
  assert.equal(scrolled[5], 2);
  assert.equal(scrolled[13], 3);
  assert.equal(scrolled[8 * 16 + 13], 7);
});

test('kit: a scene draws the sky, the backdrop, the map, the sprites and the text, each over the ones before it', () => {
  // A scene whose memories hold generated contents, against a painter written from the comment at the top of scene.ugm.
  const [COLS, ROWS, BACK_COLS, BACK_ROWS, TILES, SPRITES] = [24, 14, 22, 12, 8, 6];
  const text = `component probe {
    in scroll_x: u16; in scroll_y: u16; in back_x: u16; in back_y: u16; in sky_top: u24; in sky_bottom: u24; in ink: u8; in large: u8;
    inst v: scene(COLS = ${COLS}, ROWS = ${ROWS}, BACK_COLS = ${BACK_COLS}, BACK_ROWS = ${BACK_ROWS}, TILES = ${TILES}, SPRITES = ${SPRITES});
    comb {
      v.scroll_x = scroll_x; v.scroll_y = scroll_y; v.back_x = back_x; v.back_y = back_y;
      v.sky_top = sky_top; v.sky_bottom = sky_bottom; v.ink = ink; v.large = large;
    }
  }`;
  const d = elaborate([...machineSources('kit'), { file: 'probe.ugm', text }], 'probe');
  const m = compiled(d);
  let seed = 12345;
  const random = (n: number): number => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return (seed >>> 8) % n;
  };
  const fill = (name: string, value: (i: number) => number): number[] => {
    const slot = m.memSlot(`v.${name}`);
    const values = Array.from({ length: d.mems[slot].size }, (_, i) => value(i));
    values.forEach((x, i) => m.setMemValue(slot, i, BigInt(x)));
    return values;
  };
  const palette = fill('palette', () => random(256));
  const tiles = fill('tiles', (i) => (i < 256 || random(3) === 0 ? 0 : random(32))); // picture 0 is empty
  const frames = fill('frames', (i) => (i === 3 ? 2 : i === 5 ? 3 : random(2)));
  const map = fill('map', () => (random(2) === 0 ? 0 : random(TILES)));
  const back = fill('back', () => (random(2) === 0 ? 0 : random(TILES)));
  const letters = fill('text', () => (random(3) === 0 ? random(256) : 0));
  const sprites = Array.from({ length: SPRITES }, (_, n) => ({ x: [20, 28, 312, -7, 100, 150][n], y: [30, 38, 170, -5, 90, 60][n], picture: [1, 3, 5, 2, 4, 6][n], flip: n & 1, white: n === 4 ? 1 : 0, shown: n === 5 ? 0 : 1 }));
  sprites.forEach((s, n) => m.setMemValue(m.memSlot('v.sprites'), n, BigInt(s.x & 0xffff) | (BigInt(s.y & 0xffff) << 16n) | (BigInt(s.picture) << 32n) | (BigInt(s.flip) << 40n) | (BigInt(s.white) << 41n) | (BigInt(s.shown) << 42n)));
  const font = d.tables.find((t) => t.name === 'FONT')!.values;
  const lit = (code: number, x: number, y: number): boolean => x >= 0 && y >= 0 && code >= 0x20 && code < 0x7f && ((Number(font[(code - 0x20) * 8 + y]) >> (7 - x)) & 1) === 1;
  const colour = (c: number): number => palette[c * 3] | (palette[c * 3 + 1] << 8) | (palette[c * 3 + 2] << 16);

  const paint = (v: { scroll_x: number; scroll_y: number; back_x: number; back_y: number; sky_top: number; sky_bottom: number; ink: number; large: number }, time: number): number[] => {
    const pixel = (picture: number, x: number, y: number): number => tiles[(picture + (time % Math.max(frames[picture], 1))) * 256 + y * 16 + x];
    const out: number[] = [];
    for (let y = 0; y < 180; y++) {
      for (let x = 0; x < 320; x++) {
        const channel = (at: number): number => Math.floor((((v.sky_top >> at) & 255) * (179 - y) + ((v.sky_bottom >> at) & 255) * y) / 179) << at;
        let c = channel(0) | channel(8) | channel(16);
        const [bx, by] = [(x + v.back_x) % (BACK_COLS * 16), (y + v.back_y) % (BACK_ROWS * 16)];
        const behind = pixel(back[(by >> 4) * BACK_COLS + (bx >> 4)], bx & 15, by & 15);
        if (behind) c = colour(behind);
        const [mx, my] = [x + v.scroll_x, y + v.scroll_y];
        const here = mx < COLS * 16 && my < ROWS * 16 ? pixel(map[(my >> 4) * COLS + (mx >> 4)], mx & 15, my & 15) : 0;
        if (here) c = colour(here);
        for (const s of sprites) {
          const [sx, sy] = [x - s.x, y - s.y];
          const of = s.shown && sx >= 0 && sx < 16 && sy >= 0 && sy < 16 ? pixel(s.picture, s.flip ? 15 - sx : sx, sy) : 0;
          if (of) c = colour(s.white ? 1 : of);
        }
        const twice = (y >> 3) - v.large === 0 || (y >> 3) - v.large === 1;
        const [tx, ty] = twice ? [x >> 1, (y - v.large * 8) >> 1] : [x, y & 7];
        const code = letters[(twice ? v.large : y >> 3) * 40 + (tx >> 3)] ?? 0;
        if (lit(code, tx & 7, ty)) c = colour(v.ink);
        else if (lit(code, (tx & 7) - 1, ty - 1)) c = 0;
        out.push(c);
      }
    }
    return out;
  };
  // Pictures that turn show their first in frames 0 to 7 and their next in frames 8 to 15. A mark on frame 0 of each.
  const views = [
    { scroll_x: 0, scroll_y: 0, back_x: 0, back_y: 0, sky_top: 0x4080ff, sky_bottom: 0xffe0a0, ink: 7, large: 40 },
    { scroll_x: 75, scroll_y: 51, back_x: 333, back_y: 100, sky_top: 0x102030, sky_bottom: 0, ink: 1, large: 3 },
  ];
  const fb = m.memSlot('v.fb');
  views.forEach((v, turn) => {
    for (const [name, value] of Object.entries(v)) m.setInput(name, BigInt(value));
    for (let n = 0; n < 720; n++) {
      m.settle();
      assert.equal(m.signal('v.frame'), 0n);
      m.step();
    }
    m.settle();
    assert.equal(m.signal('v.frame'), 1n, 'the picture is complete after 720 ticks');
    const want = paint(v, turn);
    for (let i = 0; i < want.length; i++) {
      if (Number(m.memValue(fb, i)) !== want[i]) assert.fail(`view ${turn}, pixel (${i % 320}, ${Math.floor(i / 320)}): ${m.memValue(fb, i).toString(16)}, not ${want[i].toString(16)}`);
    }
    for (let n = 0; n < 80 + 800 * 7; n++) m.step();
  });
});

test('kit: music plays each step of a tune for its frames, repeats it, fades its notes, and lets an effect take the second voice', () => {
  const text = `component probe {
    in frame: u1; in tune: u8; in effect: u8;
    inst band: music(TUNES = 2, STEPS = 4, EFFECTS = 1);
    comb { band.frame = frame; band.tune = tune; band.effect = effect; }
  }`;
  const d = elaborate([...machineSources('kit'), { file: 'probe.ugm', text }], 'probe');
  const m = interpreter(d);
  const set = (name: string, values: number[]) => values.forEach((v, i) => m.setMemValue(m.memSlot(`band.${name}`), i, BigInt(v)));
  set('tunes', [...Array(16).fill(0), 10, 0, 20, 0, 30, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 50]);
  set('tempos', [1, 3]);
  set('voices', [0, 12, 2, 1, 9, 255, 2, 15, 255, 3, 6, 255]);
  set('effects', [2, 40, 52, 4, 8]);
  const note = d.tables.find((t) => t.name === 'NOTE_STEP')!.values;
  const turn = (tune: number, effect = 0) => {
    m.setInput('frame', 1n);
    m.setInput('tune', BigInt(tune));
    m.setInput('effect', BigInt(effect));
    m.step();
    m.setInput('frame', 0n);
    m.step();
    m.settle();
    return [0, 1, 2, 3].map((v) => [m.signal(`band.wave${v}`), m.signal(`band.step${v}`), m.signal(`band.volume${v}`)]);
  };
  assert.deepEqual(turn(0).map((v) => v[2]), [0n, 0n, 0n, 0n], 'no tune is silent');
  const heard = Array.from({ length: 26 }, (_, n) => turn(2, n === 6 ? 1 : 0));
  // The first voice: a note at step 0 and step 2 of 4, each step 3 frames, and one quieter after every 2 frames.
  const first = (n: number) => [0n, note[n % 12 < 6 ? 10 : 20], BigInt(12 - Math.floor((n % 6) / 2))];
  heard.forEach((v, n) => assert.deepEqual(v[0], first(n), `the first voice in frame ${n}`));
  // The second: its one note, but for the 4 frames of the effect, which slides and fades.
  assert.deepEqual(heard[5][1], [1n, note[30], 9n]);
  const slide = [0n, 1n, 2n, 3n].map((t) => [2n, (note[40] * (4n - t) + note[52] * t) / 4n, (8n * (4n - t)) / 4n]);
  assert.deepEqual(heard.slice(6, 10).map((v) => v[1]), slide);
  assert.deepEqual(heard[10][1], [1n, note[30], 9n]);
  assert.deepEqual([heard[8][3][2], heard[9][3]], [0n, [3n, note[50], 6n]], 'the fourth voice starts at the last step');
  assert.deepEqual(turn(0).map((v) => v[2]), [0n, 0n, 0n, 0n], 'and ends with the tune');
});

// ----- levels, linked ----------------------------------------------------------------------------------------------

// The games described at two levels: their rules alone, one tick per frame, linked to the whole game (link.ugm).
for (const g of GAMES.filter((x) => existsSync(join(root, 'machines', x.dir, 'link.ugm')))) {
  test(`${g.dir}: the rules at one tick per frame agree with the whole game at every frame of scripted play`, (t) => {
    const link = elaborateLink(machineSources(g.dir), `${g.dir}_frames`);
    const lower = compiled(link.lower);
    const higher = compiled(link.higher);
    for (const c of contentOf(g.dir)) {
      for (const m of [lower, higher]) c.bytes.forEach((v, i) => m.setMemValue(m.memSlot(c.name), i, BigInt(v)));
    }
    const frame = frameTicks(link.lower);
    const checker = new LinkChecker(link, lower, higher);
    const at = new Map(g.script);
    let points = 0;
    for (let f = 0; f < g.frames; f++) {
      const b = at.get(f);
      if (b !== undefined) {
        lower.setInput('buttons', BigInt(b));
        higher.setInput('buttons', BigInt(b));
      }
      const r = checker.run(1, frame);
      if (r.divergence) assert.fail(`frame ${f}: ${r.divergence.reason}: ${JSON.stringify(r.divergence.differences.slice(0, 4), (_, v) => (typeof v === 'bigint' ? String(v) : v))}`);
      points += r.points;
    }
    assert.equal(points, g.frames);
    assert.equal(link.maps.length, link.higher.regs.filter((r) => r.path.startsWith('rules.')).length + link.higher.mems.length, 'every register and memory of the rules is mapped');
    t.diagnostic(`${points} frames agree; the higher level ran ${g.frames} ticks where the whole game ran ${g.frames * frame}`);
  });
}

// ----- glide's boards -----------------------------------------------------------------------------------------------

// Plays the whole of glide at its higher level, one tick per frame, searching each board for its fewest moves.
test('glide: a search of the rules clears every board, in the fewest moves an independent count gives', (t) => {
  const m = compiled(machineDesign('glide_turns', 'glide'));
  const turn = (buttons: number) => {
    m.setInput('buttons', BigInt(buttons));
    m.step();
  };
  const reg = (name: string) => Number(m.reg(`rules.${name}`));
  turn(0);
  turn(START);
  turn(0);
  const fewest: number[] = [];
  for (let board = 0; board < 5; board++) {
    assert.equal(reg('state'), 2, 'a board is being played');
    assert.equal(reg('level'), board);
    // Breadth-first over the glider's resting places; a move is one press of a direction, then turns until it rests.
    let frontier = [snapshot(m)];
    const seen = new Set([`${reg('gx')},${reg('gy')}`]);
    let cleared: Uint8Array | null = null;
    let moves = 0;
    while (!cleared && frontier.length > 0) {
      moves++;
      const next: Uint8Array[] = [];
      for (const from of frontier) {
        for (const button of [1, 2, 4, 8]) {
          restore(m, from);
          turn(button);
          turn(0);
          for (let n = 0; n < 64 && reg('sliding') === 1; n++) turn(0);
          if (reg('state') === 3) {
            cleared ??= snapshot(m);
            continue;
          }
          const key = `${reg('gx')},${reg('gy')}`;
          if (!seen.has(key)) {
            seen.add(key);
            next.push(snapshot(m));
          }
        }
      }
      frontier = next;
    }
    assert.ok(cleared, `board ${board + 1} cannot be cleared`);
    restore(m, cleared!);
    assert.equal(reg('moves'), moves, 'the game counts the moves the search made');
    fewest.push(moves);
    for (let n = 0; n < 200 && reg('state') === 3; n++) turn(0);
  }
  assert.equal(reg('state'), 4, 'every board is cleared');
  t.diagnostic(`fewest moves for each board: ${fewest.join(', ')}`);
  assert.deepEqual(fewest, independentCount(), 'the rules agree with a count written apart from them');
});

// The fewest moves for each board, by a breadth-first search over the board tables that follows the rules as the
// comment at the top of glide.ugm states them, independently of how glide_rules implements them.
function independentCount(): number[] {
  const all = machineDesign('glide', 'glide').tables.find((x) => x.name === 'glide_rules.BOARD')!.values.map((v) => String.fromCharCode(Number(v)));
  const out: number[] = [];
  for (let b = 0; b < all.length / 80; b++) {
    const cell = (x: number, y: number) => all[b * 80 + y * 10 + x];
    const start = all.slice(b * 80, b * 80 + 80).indexOf('S');
    const seen = new Set([start]);
    let frontier = [start];
    let found = 0;
    for (let moves = 1; frontier.length > 0 && found === 0; moves++) {
      const next: number[] = [];
      for (const p of frontier) {
        for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
          let x = p % 10;
          let y = Math.floor(p / 10);
          while (!'#o'.includes(cell(x + dx, y + dy))) {
            x += dx;
            y += dy;
            if ('E*'.includes(cell(x, y))) break;
          }
          if (cell(x, y) === 'E') found = moves;
          if (!seen.has(y * 10 + x)) {
            seen.add(y * 10 + x);
            next.push(y * 10 + x);
          }
        }
      }
      frontier = next;
    }
    out.push(found);
  }
  return out;
}

// ----- lenses and mods ----------------------------------------------------------------------------------------------

function lensesOf(dir: string, design: Design): Lenses {
  return parseLenses(JSON.parse(readFileSync(`${root}/machines/${dir}/lenses.json`, 'utf8')), design);
}

test('glide: the board lens shows the board being played, and a mod made through it changes the game', () => {
  const d = machineDesign('glide', 'glide');
  const lenses = lensesOf('glide', d);
  const board = lenses.lenses.find((l) => l.name === 'board')!;
  const s = new Session(d, compiled);
  play(s, [[10, START], [11, 0]], 15);
  const key = 'memory:rules.board';
  const base = readContents(s, [key]);
  const rows = decode(board, base.get(key)!) as string[][];
  assert.deepEqual(rows[1].slice(0, 6), ['wall', 'ice', 'ice', 'ice', 'wall', 'ice']);
  assert.equal(rows[6][8], 'gate');
  // A mod: the cell right of the glider becomes a gate, so one move clears the board. The mod holds only that edit.
  const mod: Mod = { format: MOD_FORMAT, machine: 'glide', base: { [key]: fingerprint(base.get(key)!) }, edits: [{ lens: 'board', path: [1, 2], value: 'gate' }] };
  assert.deepEqual(checkMod(mod, base, lenses), []);
  const { contents } = applyMod(mod, base, lenses);
  writeContents(s, contents);
  play(s, [[15, 2], [16, 0]], 30, 15);
  assert.equal(s.machine.reg('rules.state'), 3n, 'the board is cleared');
  assert.deepEqual([...s.read('record')].slice(0, 1), [1], 'in one move');
});

test('glide: the boards lens shows the five boards from power-on, and a mod made through it before the first tick changes the game', () => {
  const d = machineDesign('glide', 'glide');
  const lenses = lensesOf('glide', d);
  const boards = lenses.lenses.find((l) => l.name === 'boards')!;
  const s = new Session(d, compiled);
  const key = 'memory:rules.boards';
  const base = readContents(s, [key]);
  const all = decode(boards, base.get(key)!) as string[][][];
  assert.equal(all.length, 5);
  // Board 1 at power-on, as BOARD gives it.
  assert.deepEqual(all[0][1].slice(0, 6), ['wall', 'start', 'ice', 'ice', 'wall', 'ice']);
  assert.equal(all[0][6][8], 'gate');
  // A mod: on board 1, the cell right of the start becomes a gate, so one move clears it.
  const mod: Mod = { format: MOD_FORMAT, machine: 'glide', base: { [key]: fingerprint(base.get(key)!) }, edits: [{ lens: 'boards', path: [0, 1, 2], value: 'gate' }] };
  assert.deepEqual(checkMod(mod, base, lenses), []);
  writeContents(s, applyMod(mod, base, lenses).contents);
  play(s, [[10, START], [11, 0], [15, 2], [16, 0]], 45);
  assert.equal(s.machine.reg('rules.state'), 3n, 'the board is cleared');
  assert.deepEqual([...s.read('record')].slice(0, 1), [1], 'in one move');
});

// ----- tinker's games ------------------------------------------------------------------------------------------------

// What presses the buttons of each game that a person can start from: a script, or, where a ball decides, a player who looks
// at the game before each turn of 2 frames. It gives `buttons` and `buttons2`.
type Look = { of: (name: string) => { x: number; y: number } | null; frame: number };
const after = (at: number, want: number, less: number, more: number): number => (want < at - 3 ? less : want > at + 3 ? more : 0);
const TINKER_PLAY: Record<string, Script | ((l: Look) => [number, number])> = {
  imps: held(`
    -10 J2 -1 L6 J12 L12 J12 L12 LJ12 R12 J6 RJ12 J12 R12 RJ24 R12 RJ6 -6 L24 R12 J6 R12 RJ12 J12 L6 LJ12 R12
    L12 LJ36 L12 LJ12 L18 R24 RJ6 R12 J12 RJ12 R24 RJ12 R12 L6 J12 RJ12 R12 J6 J6 -6 L30 R6 L6 LJ6 J6 L30 R6 L6
    R6 L78 RJ6 R18 L18 J6 LJ6 J12 R12 -40 J2 -1 R24 RJ6 R12 J12 R6 L18 R12 L12 LJ6 L12 LJ6 L18 LJ6 RJ6 L6 LJ6
    L12 J6 LJ12 L18 R18 RJ12 R18 RJ12 R30 RJ12 L24 LJ12 L12 LJ12 R12 L24 LJ12 L12 R12 L36 R6 RJ12 L12 R60 RJ6
    R24 RJ12 LJ12 J6 -6 L12 LJ12 L18 R18 RJ6 LJ6 RJ6 L36 RJ12 R12 RJ12 R24 RJ12 LJ12 L72 LJ12 L96 R18 J12 R48
    RJ12 R12 L36 R12 L24 R24 J12 L18 RJ24 R24 RJ12 L42 R12 L18 R6 L90 RJ6 J6 L30 R6 L6 J12 L90 R24 L54 J6 RJ6
    L30 R18 RJ6 R12 RJ12 R24 L54 R6 L6 J6 R6 L24 R6 L102 R18 -6 R30 RJ12 R42 RJ6 L60 R6 J6 L174 R6 RJ12 R24 RJ6
    J12 R12 -40 J2 -1 L6 J6 RJ12 R6 RJ12 R12 RJ12 R12 RJ6 L72 LJ6 L12 J6 L12 J6 J6 -6 L12 R6 RJ18 R24 L12 R6
    RJ12 L18 R6 L6 R24 RJ12 L78 R30 RJ12 R6 LJ6 R6 RJ12 L18 J6 L12 R12 RJ12 J12 L18 R6 L24 R6 L18 R6 L36 R24
    RJ12 R12 RJ12 R12 RJ12 R12 L6 LJ12 L48 R12 RJ6 L24 R12 RJ12 L42 R18 RJ12 R48 RJ12 L18 R12 L6 J12 L90 R24
    RJ12 L36 R12 L30 R6 L36 J6 R12 L36 R6 L12 R6 L6 J12 L96 R12 RJ12 R12 RJ12 R12 RJ12 R12 RJ12 R6 RJ12 L12 R6
    L54 R6 J6 L30 R36 L60 R12 RJ12 L12 R12 L6 J6 R12 RJ12 L36 R36 J6 J6 LJ6 L162 R6 L30 R6 L42 R30 RJ24 R90 J6
    J6 RJ6 L6 RJ12 L42 R6 L60 R12 L6 J6 L48 R6 L6 J6 L12 RJ6 R12 LJ12 R18 RJ12 R18 RJ12 L12 R6 RJ12 L42 R6 L6 R6
    L12 J6 LJ6 L36 R12 L54 R6 L78 R6 L102 R6 L6 R12 L6 J12 R6 RJ12 R18 RJ12 R18 RJ12 L30 R30 RJ6 J6 J6 L114 R24
    RJ6 R18 RJ6 L6 -6 L18 LJ6 J12
  `),
  isles: held(`
    -10 J2 -1 RJ24 R48 RJ24 R96 RJ24 R6 RJ24 R24 RJ24 R36 -40 J2 -1 R24 RJ24 U30 LJ24 R24 RJ24 R60 LJ6 R126 RJ6
    R96 -40 J2 -1 RJ24 L6 -6 RJ12 R24 LJ18 R6 L12 LJ24 L12 RJ12 R24 LJ24 R12 LJ24 R12 J12 R24 J12 L24 RJ30 R6
    RJ18 L6 J12 R24 J12 R24 J12 R6 J12 -12 J6 J12 R24 J12 J12 R12 RJ48 R18 LJ12 R24 RJ6 J24 R6 RJ12 L24 R24 RJ24
    L24 RJ24 R24 RJ24 R72 RJ30
  `),
  crumbs: held(`
    -10 J2 -1 L10 U20 R20 L40 D20 L50 U40 L10 U40 L30 D20 R20 D40 L10 D20 L20 U20 L20 R20 U40 L70 U20 L50 D40
    R20 D20 U40 R20 U20 R20 D40 L10 R20 L10 U20 R20 U20 R30 D20 R20 U20 L10 R20 D20 R10 D20 R10 L20 R20 D40 L50
    U40 L10 R10 D20 L20 D20 L30 U20 L20 U10 D40 L20 U20 D20 U20 L10 U20 L10 U10 L20 U40 L60 D40 R10 -40 J2 -1
    L20 R10 U40 R50 U40 R60 L20 U20 R40 D40 L20 D20 L20 R60 D20 R20 D20 R20 U20 R20 U20 L20 U20 L20 U20 R60 D10
    R30 U10 R40 U20 L110 D20 L20 U20 L40 D40 R20 D20 L50 D20 L40 D20 L20 U20 L20 U20 L20 D40 R60 U40 L30 R10 U20
    R30 U20 R20 D40 R50 U20 R20 U20 R60 D40 L40 D20 L40 D20 R10 U10 L10 U20 R20 U20 L70 D20 R20 D20 L20 R10 U20
    L40 D20 R20 L40 U10 L90 R30 U40 L20 U40 L20 U30 R50 D10 R10 L10 U10 L50 D20 L30 U10 L10 D60 L20 D20 R20
  `),
  shove: held(`
    -10 J2 -1 L1 -11 L1 -11 R1 -11 R1 -11 U1 -11 D1 -11 D1 -11 U1 -11 R1 -11 R1 -61 J2 -5 L1 -11 L1 -11 U1 -11
    R1 -11 D1 -11 R1 -11 U1 -11 R1 -11 D1 -11 D1 -11 R1 -11 D1 -11 L1 -61 J2 -5 R1 -11 R1 -11 R1 -11 L1 -11 L1
    -11 L1 -11 L1 -11 U1 -11 U1 -11 R1 -11 R1 -11 R1 -11 R1 -11 D1 -11 R1 -11 U1 -11 L1 -11 D1 -11 D1 -11 L1 -11
    L1 -11 U1 -11 D1 -11 L1 -11 L1 -11 U1 -11 U1 -11 R1 -11 R1 -11 R1 -11 R1 -61 J2 -5 L1 -11 U1 -11 R1 -11 U1
    -11 U1 -11 L1 -11 L1 -11 U1 -11 U1 -11 R1 -11 D1 -11 R1 -11 R1 -11 R1 -11 R1 -11 R1 -11 L1 -11 L1 -11 L1 -11
    L1 -11 L1 -11 L1 -11 D1 -11 R1 -11 D1 -11 R1 -11 U1 -11 L1 -11 U1 -11 R1 -11 R1 -11 R1 -11 R1 -11 D1 -11 R1
    -11 R1 -11 U1 -11 D1 -11 L1 -11 U1 -11 L1 -11 L1 -11 L1 -11 L1 -11 D1 -11 D1 -11 D1 -11 D1 -11 L1 -11 U1 -11
    U1 -11 U1 -11 L1 -11 U1 -11 R1 -11 R1 -11 R1 -11 R1 -11 R1 -11 R1 -11 L1 -11 L1 -11 D1 -11 D1 -11 D1 -11 L1
    -11 D1 -11 L1 -11 U1 -11 U1 -11 U1 -11 L1 -11 U1 -11 R1 -11 R1 -11 R1 -11 R1 -21
  `),
  road: held(`
    -10 J2 -1 R16 U32 L16 U16 L32 U16 L8 U16 -16 R16 U16 L8 U16 L8 U56 R24 U16 R16 U16 D8 -40 J2 -1 R24 U32 R16
    U16 R8 U16 R16 U16 L16 -8 U32 L16 U16 R16 U8 R16 U32 R16 U16 L8 U24 L32 U32 L24 U32 -8
  `),
  night: held(`
    -10 J2 -1 U24 -12 D6 U6 D6 U6 D6 U6 D12 RD12 R24 D6 U24 D12 U6 D12 R36 D12 R12 U24 -12 U12 D12 -12 U12 D12
    U12 D12 UJ12 -12 U12 D12 U12 DJ6 -24 D30 U30 D12 -12 D6 -36 LD12 D12 U12 -6 RD12 D12 U6 D18 U24 D6 U24 D12
    UJ12 J12 D12 U12 -12 UJ12 U12 D12 U12 D12 U6 -18 D12 U12 L6 D6 LU6 -18 J6 D6 RU6 L6 U12 -12 LU12 U6 -24 D12
    R6 UJ6 D12 R12 RD36 D6 R30 -40 J2 -1 U18 D18 R24 RU12 D12 UJ12 U6 RD12 R36 U18 LD12 DJ12 R12 J12 D18 UJ12
    R12 L12 U6 D12 U12 J12 -12 D12 U24 LU12 DJ12 D6 LU12 RU12 LU6 DJ6 -12 R6 LU12 D12 R12 -12 RU6 D24 UJ12 DJ12
    UJ12 -12 D12 DJ12 -12 UJ12 U6 D12 U12 D12 U36 DJ12 -18 DJ12 -36 DJ24 LD12 RU12 -24 U12 LU12 J12 RU12 R24
    RD12 R12
  `),
  // The bat stays under the ball, a little to one side, which changes, so that the ball goes to other bricks.
  bricks: ({ of, frame }) => {
    const [bat, ball] = [of('Bat'), of('Ball')];
    return bat && ball ? [after(bat.x, ball.x + [-5, -3, -1, 1, 3, 5, 0][Math.floor(frame / 600) % 7], 1, 2), 0] : [0, 0];
  },
  // Both follow the ball, and the right one looks away for some of the time.
  rally: ({ of, frame }) => {
    const [left, right, ball] = [of('Left Bat'), of('Right Bat'), of('Ball')];
    if (!left || !right || !ball) return [0, 0];
    const aside = 2 * ((Math.floor(frame / 512) % 5) - 2);
    return [after(left.y, ball.y + aside, 4, 8), Math.floor(frame / 256) % 3 === 0 ? 0 : after(right.y, ball.y - aside, 4, 8)];
  },
};

// A new game that somebody starts from has to be one that can be won; what is made of it is theirs.
const starts = (JSON.parse(readFileSync(join(root, 'machines/tinker/about.json'), 'utf8')) as { template: { id: string; content?: { content: string } }[] }).template;

test('tinker: each game to start from but the empty one is played to its end here', () => {
  assert.deepEqual(starts.map((x) => x.id).filter((id) => id !== 'empty').sort(), Object.keys(TINKER_PLAY).sort());
});

for (const { id, content } of starts.filter((x) => x.id in TINKER_PLAY)) {
  test(`tinker: ${id} can be won, the same on the compiled and WebAssembly tiers`, (t) => {
    const d = machineDesign('tinker_turns', 'tinker');
    const lenses = lensesOf('tinker', machineDesign('tinker', 'tinker'));
    const bytes = new Uint8Array(readFileSync(join(root, 'machines/tinker', content?.content ?? 'content.bin')));
    const things = (decode(lenses.lenses.find((l) => l.name === 'things')!, bytes) as { name: string }[]).map((x) => x.name.trimEnd());
    const tiers = [compiled(d), wasm(d)];
    for (const m of tiers) bytes.forEach((v, i) => m.setMemValue(m.memSlot('content'), i, BigInt(v)));
    const [m] = tiers;
    const slots = new Map(['kind', 'x', 'y'].map((n) => [n, m.memSlot(`rules.a_${n}`)]));
    const reg = (name: string) => Number(m.reg(`rules.${name}`));
    const of = (name: string) => {
      const field = (n: string, i: number) => Number(BigInt.asIntN(16, m.memValue(slots.get(n)!, i)));
      const i = Array.from({ length: 64 }, (_, k) => k).find((k) => field('kind', k) === things.indexOf(name));
      return i === undefined ? null : { x: field('x', i) / 16, y: field('y', i) / 16 };
    };
    const turn = (buttons: number, buttons2: number, frames: number) => {
      for (const x of tiers) {
        x.setInput('buttons', BigInt(buttons));
        x.setInput('buttons2', BigInt(buttons2));
        for (let n = 0; n < frames; n++) x.step();
      }
    };
    const player = TINKER_PLAY[id];
    let frame = 0;
    if (typeof player === 'function') {
      for (; frame < 40000 && reg('state') !== 6; frame += 2) {
        // The title, and the words after each level, wait for the button.
        const [a, b] = reg('state') === 2 ? player({ of, frame }) : [frame % 64 === 0 ? 16 : 0, 0];
        turn(a, b, 2);
      }
    } else {
      player.forEach(([from, buttons], k) => turn(buttons, 0, (player[k + 1]?.[0] ?? from + 60) - from));
      frame = player.at(-1)![0] + 60;
    }
    assert.equal(reg('state'), 6, `the game is won: level ${reg('level')}, frame ${frame}`);
    assert.deepEqual(sha256(snapshot(tiers[0])), sha256(snapshot(tiers[1])));
    t.diagnostic(`won in ${frame} frames, ${(frame / 60).toFixed(0)} s`);
  });
}

// Every template's words are its content: a lens "words" shows them, and a mod made through it changes what the game
// shows on its title screen, whose text is in the memory named, from the element given.
for (const [dir, name, memory, at] of [
  ['hop', '        HOP         ', 'rules.map', 0],
  ['vault', '       VAULT        ', 'rules.map', 0],
  ['ramble', 'RAMBLE'.padEnd(40), 'text', 160],
  ['tinker', 'IMPS'.padEnd(40), 'text', 160],
] as const) {
  test(`${dir}: the words lens shows the game's lines of text, and a mod made through it changes what the game shows`, () => {
    const d = machineDesign(dir, dir);
    const lenses = lensesOf(dir, d);
    const words = lenses.lenses.find((l) => l.name === 'words')!;
    const s = new Session(d, compiled);
    s.load('content', readFileSync(`${root}/machines/${dir}/content.bin`));
    const key = 'storage:content';
    const base = readContents(s, [key]);
    assert.equal((decode(words, base.get(key)!) as Record<string, string>).name, name);
    const mod: Mod = { format: MOD_FORMAT, machine: dir, base: { [key]: fingerprint(base.get(key)!) }, edits: [{ lens: 'words', path: ['name'], value: '      MY GAME' }] };
    assert.deepEqual(checkMod(mod, base, lenses), []);
    writeContents(s, applyMod(mod, base, lenses).contents);
    s.run(frameTicks(d) * 20);
    // The title's row of text holds the new name.
    const shown = s.machine.memSlot(memory);
    const row = String.fromCharCode(...Array.from({ length: 20 }, (_, i) => Number(s.machine.memValue(shown, at + i)))).replaceAll('\0', ' ');
    assert.equal(row.trim(), 'MY GAME');
  });
}

// Every template's sounds are its content: a mod made through its lens "sounds" changes what the game plays, and
// nothing that it shows. Here every note of the lens becomes a rest.
for (const g of [HOP, VAULT]) {
  test(`${g.dir}: a mod through the sounds lens changes what the game plays, and not what it shows`, () => {
    const d = machineDesign(g.dir, g.dir);
    const lenses = lensesOf(g.dir, d);
    const sounds = lenses.lenses.find((l) => l.name === 'sounds')!;
    const run = (modded: boolean) => {
      const s = sessionOf(d, g.dir, compiled);
      if (modded) {
        const key = 'storage:content';
        const base = readContents(s, [key]);
        const rests = (v: unknown): unknown => (Array.isArray(v) ? v.map(rests) : typeof v === 'object' && v !== null ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, rests(x)])) : 'rest');
        const edits = lensEdits('sounds', decode(sounds, base.get(key)!), rests(decode(sounds, base.get(key)!)) as never);
        assert.ok(edits.length > 3);
        writeContents(s, applyMod({ format: MOD_FORMAT, machine: g.dir, base: { [key]: fingerprint(base.get(key)!) }, edits }, base, lenses).contents);
      }
      const at = new Map(g.script);
      const pictures: string[] = [];
      const heard: number[] = [];
      for (let f = 0; f < g.frames; f++) {
        const b = at.get(f);
        if (b !== undefined) s.setInput('buttons', BigInt(b));
        const out = s.run(frameTicks(d) * 2, { untilFrame: true });
        pictures.push(sha256(out.frames[0].rgba));
        for (const c of out.audio[0].channels) heard.push(...c);
      }
      return { pictures: pictures.join(), heard: sha256(new Uint8Array(Int32Array.from(heard).buffer)) };
    };
    const base = run(false);
    const rested = run(true);
    assert.equal(rested.pictures, base.pictures);
    assert.notEqual(rested.heard, base.heard);
  });
}

test('ramble: a level drawn through its lens is the level that the game plays', () => {
  const d = machineDesign('ramble', 'ramble');
  const lenses = lensesOf('ramble', d);
  const s = sessionOf(d, 'ramble', compiled);
  const key = 'storage:content';
  const base = readContents(s, [key]);
  const show = (name: string) => decode(lenses.lenses.find((l) => l.name === name)!, base.get(key)!);
  const kinds = show('what each picture is') as string[];
  const level = (show('levels') as number[][][])[0];
  const y = level.findIndex((row) => row.some((t) => kinds[t] === 'start'));
  const x = level[y].findIndex((t) => kinds[t] === 'start');
  // The gate beside the start: a step to the right clears the level.
  const edits = [{ lens: 'levels', path: [0, y, x + 1], value: kinds.indexOf('gate') }];
  writeContents(s, applyMod({ format: MOD_FORMAT, machine: 'ramble', base: { [key]: fingerprint(base.get(key)!) }, edits }, base, lenses).contents);
  play(s, [[10, 32], [11, 0], [20, 2]], 40);
  assert.equal(s.machine.reg('rules.state'), 4n, 'the level is cleared');
});
