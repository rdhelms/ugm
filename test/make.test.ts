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

const FRAME = 27258; // ticks per frame: (20 * 8 + 1 + 16) ticks per line, 18 * 8 + 10 lines
const TICKS_PER_SECOND = FRAME * 60;
const START = 16; // the start button's bit in `buttons`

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
    const out = s.run(FRAME * 2, { untilFrame: true });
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
GAMES.push(HOP, VAULT);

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

for (const g of GAMES) {
  const design = (): Design => machineDesign(g.dir, g.dir);

  test(`${g.dir}: a scripted game gives its golden state hash, with picture, sound and save memory`, (t) => {
    const d = design();
    assert.deepEqual(d.host.clock, { num: BigInt(TICKS_PER_SECOND), den: 1n });
    const s = sessionOf(d, g.dir, compiled);
    const start = performance.now();
    const out = play(s, g.script, g.frames);
    const seconds = (performance.now() - start) / 1000;
    g.check(s);
    // 24000 samples per second, spread over the ticks: within one sample of the exact count.
    assert.ok(Math.abs(out.samples - (s.tick * 24000) / TICKS_PER_SECOND) <= 1, `${out.samples} samples in ${s.tick} ticks`);
    assert.ok(out.loudest > 0, 'the game made sound');
    assert.ok(new Set(out.pictures.map(sha256)).size > 10, 'the picture changes');
    const speed = s.tick / seconds;
    t.diagnostic(`${g.frames} frames, ${s.tick} ticks in ${seconds.toFixed(2)} s on the compiled tier: ${(speed / 1e6).toFixed(1)}M ticks/s, ${(speed / TICKS_PER_SECOND).toFixed(1)} times real time`);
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
      // The script's presses moved to the first frames, so that the short lockstep run covers playing, not only the
      // title: start at frame 1, then each later press one frame after the one before.
      const log = [
        ...contentOf(g.dir).map((c) => ({ tick: 0, kind: 'load' as const, name: c.name, bytes: c.bytes })),
        ...g.script.slice(0, 6).map(([, v], k) => ({ tick: FRAME * (k + 1), kind: 'input' as const, name: 'buttons', value: BigInt(v) })),
      ];
      const r = lockstep(d, tier as Tier, log, FRAME * 8, { every: 997 });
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

// ----- levels, linked ----------------------------------------------------------------------------------------------

// The games described at two levels: their rules alone, one tick per frame, linked to the whole game (link.ugm).
for (const g of GAMES.filter((x) => existsSync(join(root, 'machines', x.dir, 'link.ugm')))) {
  test(`${g.dir}: the rules at one tick per frame agree with the whole game at every frame of scripted play`, (t) => {
    const link = elaborateLink(machineSources(g.dir), `${g.dir}_frames`);
    const lower = compiled(link.lower);
    const higher = compiled(link.higher);
    const checker = new LinkChecker(link, lower, higher);
    const at = new Map(g.script);
    let points = 0;
    for (let f = 0; f < g.frames; f++) {
      const b = at.get(f);
      if (b !== undefined) {
        lower.setInput('buttons', BigInt(b));
        higher.setInput('buttons', BigInt(b));
      }
      const r = checker.run(1, FRAME);
      if (r.divergence) assert.fail(`frame ${f}: ${r.divergence.reason}: ${JSON.stringify(r.divergence.differences.slice(0, 4), (_, v) => (typeof v === 'bigint' ? String(v) : v))}`);
      points += r.points;
    }
    assert.equal(points, g.frames);
    assert.equal(link.maps.length, link.higher.regs.filter((r) => r.path.startsWith('rules.')).length + link.higher.mems.length, 'every register and memory of the rules is mapped');
    t.diagnostic(`${points} frames agree; the higher level ran ${g.frames} ticks where the whole game ran ${g.frames * FRAME}`);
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

// Every template's words are its content: a lens "words" shows them, and a mod made through it changes what the game
// shows on its title screen.
for (const [dir, name] of [['hop', '        HOP         '], ['vault', '       VAULT        ']] as const) {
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
    s.run(27258 * 20);
    // The title's map row (the first row of tiles) holds the new name, as character tiles.
    const map = s.machine.memSlot('rules.map');
    const row = String.fromCharCode(...Array.from({ length: 20 }, (_, i) => Number(s.machine.memValue(map, i))));
    assert.equal(row, '      MY GAME       ');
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
        const out = s.run(FRAME * 2, { untilFrame: true });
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
