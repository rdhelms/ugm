// AGI (machines/agi) and Sierra's own interpreter, side by side. UGM's 486 PC (machines/dos-pc) runs Sierra's
// interpreter as a person starts it, and AGI is given the same folder of files (checks/agi-games.ts).
//
// Two of the checks compare the state of the game after every interpreter cycle. So that both machines can be read at
// the same place, a few commands are put before the game's own in logic 0 (BARRIER): each cycle adds 1 to variable 255,
// then waits until variable 254 is equal to it. The check waits until both machines have got there, compares them, and
// writes variable 254 on both. The same commands draw a random number, which starts the random generator (AGI is given
// the start that Sierra's interpreter took from the PC's clock); make the clock's seconds the count of cycles, for the
// PC's clock is not AGI's; and turn the sound off, so that a sound ends as it starts on both. Compared are:
//   - every variable, except for the seconds, minutes, hours and days (11 to 14), the free memory (8) and the barrier's;
//   - every flag, and the random generator's last number;
//   - of every object that is animated or on the screen, each field of its entry in the interpreter's table of objects
//     (FIELDS), and what its motion keeps, when it moves by itself;
//   - now and then, every pixel of the screen.
//
//   agi-demos    the demos that Sierra published (DEMOS), for DEMO_CYCLES cycles, with the keys of DEMO_KEYS. Unit: a demo.
//   agi-scenes   games made here, whose objects get random commands (scene) and whose ego is moved with the arrow keys,
//                for SCENE_CYCLES cycles, on each version of Sierra's interpreter in the demos. Unit: a scene.
//   agi-screens  games made here that open windows, menus and the list of things carried, and ask for text and numbers
//                (SCRIPTS). The keys of a script are pressed on both machines, and the screens compared pixel by pixel
//                each time it says so. Unit: a script.
//
// AGI draws letters with UGM's own font; for these checks it is given the shapes that the PC's BIOS holds.

import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { agi, demoFiles, demoOf, DEMOS, gameFolder, OBJECTS, scrambler, sierra, view, withPrefix, type Demo, type Files, type Game, type Player } from './agi-games.ts';

// ----- logics ------------------------------------------------------------------------------------------------------

const when = (condition: number[], then: number[]): number[] => [0xFF, ...condition, 0xFF, then.length & 255, then.length >> 8, ...then];
const once = (flag: number, then: number[]): number[] => when([0xFD, 0x07, flag], [0x0C, flag, ...then]);
const BLUE = [0xF0, 1, 0xF8, 0, 0, 0xFF];
const COUNT = 255;
const GATE = 254;
const BARRIER = [
  0x0D, 9,                                              // reset(9), the sound's flag
  0x82, 0, 255, 253,                                    // random(0, 255, v253)
  0x05, COUNT, 1,                                       // v255 += 1, which goes from 255 to 0 (increment does not)
  0xFF, 0xFD, 0x02, COUNT, GATE, 0xFF, 3, 0, 0xFE, 0xF5, 0xFF, // while v255 != v254, again
  0x04, 11, COUNT, 0x03, 12, 0, 0x03, 13, 0,            // v11 = v255; v12 = 0; v13 = 0
];

// ----- the state of a game -------------------------------------------------------------------------------------------

// Each field of an object: its place and its bytes in an entry of the table of Sierra's interpreter, and AGI's memory.
const FIELDS: [string, number, number, string][] = [
  ['step time', 0, 1, 'o_st'], ['step count', 1, 1, 'o_stc'], ['x', 3, 1, 'o_x'], ['y', 5, 1, 'o_y'], ['view', 7, 1, 'o_view'],
  ['loop', 10, 1, 'o_loop'], ['loops', 11, 1, 'o_nl'], ['cel', 14, 1, 'o_cel'], ['cels', 15, 1, 'o_nc'], ['x before', 22, 1, 'o_px'],
  ['y before', 24, 1, 'o_py'], ['width', 26, 1, 'o_w'], ['height', 28, 1, 'o_h'], ['step size', 30, 1, 'o_step'], ['cycle time', 31, 1, 'o_ct'],
  ['cycle count', 32, 1, 'o_ctc'], ['direction', 33, 1, 'o_dir'], ['motion', 34, 1, 'o_mot'], ['cycling', 35, 1, 'o_cyc'],
  ['priority', 36, 1, 'o_pri'], ['flags', 37, 2, 'o_fl'],
];
const MOTION: [string, number, number, string][] = [['motion 1', 39, 1, 'o_p1'], ['motion 2', 40, 1, 'o_p2'], ['motion 3', 41, 1, 'o_p3'], ['motion 4', 42, 1, 'o_p4']];
const ENTRY = 43;
const PRESENT = 0x51; // the flags of an object that is on the screen, or animated
const VARIABLES = 9;  // where the interpreter keeps variables and flags, from the start of AGIDATA.OVL in memory
const FLAGS = 265;
const NOT_COMPARED = new Set([8, 11, 12, 13, 14, GATE]);

type State = { byte(at: number): number; set(at: number, v: number): void };

// The memory of the PC.
function memory(pc: Player): State {
  const m = pc.session.machine;
  const ram = m.memSlot('board.ram');
  return { byte: (at) => Number(m.memValue(ram, at)), set: (at, v) => m.setMemValue(ram, at, BigInt(v)) };
}

// Where AGIDATA.OVL lies in the PC's memory once the game has reached the barrier for the first time.
function findData(pc: Player, ram: State, files: Files): number {
  const data = files.get('AGIDATA.OVL')!;
  const { at } = scrambler(files);
  const known = data.subarray(at - 20, at + 10);
  pc.run(4);
  for (let t = 0; t < 100; t++) {
    pc.run(0.2);
    for (let a = 0x5000; a < 0xA0000; a++) {
      if (ram.byte(a) === known[0] && known.every((v, k) => ram.byte(a + k) === v) && ram.byte(a + 20 - at + VARIABLES + COUNT) === 1) return a + 20 - at;
    }
  }
  throw new Error('Sierra\'s interpreter does not come to the game');
}

// The table of objects: each entry holds its own number.
function findObjects(ram: State, from: number): number {
  for (let a = from & ~15; a < 0xA0000; a++) {
    let k = 0;
    while (k < OBJECTS - 1 && ram.byte(a + 2 + k * ENTRY) === k) k++;
    if (k === OBJECTS - 1) return a;
  }
  throw new Error('the table of objects is not found');
}

// The seed that makes AGI's generator give n first: the step from one number to the next is n * 7C4Dh + 1.
function seedFor(n: number): number {
  let inverse = 1;
  for (let i = 0; i < 6; i++) inverse = Math.imul(inverse, 2 - Math.imul(0x7C4D, inverse)) & 0xFFFF;
  return Math.imul((n - 1) & 0xFFFF, inverse) & 0xFFFF;
}

// The 8 x 8 shapes of the characters 32 to 126 in the PC's BIOS.
function pcFont(pc: Player): Uint8Array {
  const m = pc.session.machine;
  const bios = m.memSlot('board.bios');
  return Uint8Array.from({ length: 760 }, (_, i) => Number(m.memValue(bios, 0xFA6E + 256 + i)));
}

const different = (a: Uint32Array, b: Uint32Array, rows = 200): number => {
  let n = 0;
  for (let i = 0; i < rows * 320; i++) if (a[i] !== b[i]) n++;
  return n;
};

const LIMIT = 6;      // the seconds that a cycle may take
const AFTER = 0.02;   // the seconds after the barrier is reached until the machines are read, in which a sound ends
const PC_ROOT = 'agi_game(VOICES = 0)'; // AGI as it is on the IBM PC

// Runs a game, whose logic 0 begins with BARRIER, on both machines, and says where they first differ, or null.
async function side(env: CheckEnv, demo: Demo, files: Files, cycles: number, keys: Record<number, string>, looks: number): Promise<string | null> {
  const pc = await sierra(env, files);
  const ram = memory(pc);
  const data = findData(pc, ram, files);
  const objects = findObjects(ram, data);
  const own = await agi(env, files, PC_ROOT, pcFont(pc));
  const m = own.session.machine;
  const slot = Object.fromEntries(['vars', 'flags', ...[...FIELDS, ...MOTION].map((f) => f[3])].map((n) => [n, m.memSlot(`a.${n}`)]));
  const mem = (n: string, i: number): number => Number(m.memValue(slot[n], i));
  const word = (a: number): number => ram.byte(a) | (ram.byte(a + 1) << 8);
  own.session.setInput('entropy', BigInt(seedFor(word(data + demo.seed))));
  for (let n = 1; n <= cycles; n++) {
    const count = n & 255;
    for (const [who, at] of [[pc, () => ram.byte(data + VARIABLES + COUNT)], [own, () => mem('vars', COUNT)]] as const) {
      for (let t = 0; at() !== count; t += 0.004) {
        if (t > (n === 1 ? 20 : LIMIT)) return `cycle ${n}: ${who === pc ? 'Sierra\'s interpreter' : 'AGI'} does not end the cycle before`;
        who.run(0.004);
      }
      who.run(AFTER);
    }
    const out: string[] = [];
    const same = (what: string, want: number, got: number) => { if (want !== got) out.push(`${what} is ${got}, Sierra's ${want}`); };
    for (let v = 0; v < 256; v++) if (!NOT_COMPARED.has(v)) same(`variable ${v}`, ram.byte(data + VARIABLES + v), mem('vars', v));
    for (let f = 0; f < 256; f++) same(`flag ${f}`, (ram.byte(data + FLAGS + (f >> 3)) >> (7 - (f & 7))) & 1, mem('flags', f));
    same('the random generator', word(data + demo.seed), Number(m.regValue(m.regSlot('a.rnd'))));
    for (let k = 0; k < OBJECTS - 1; k++) {
      const entry = objects + k * ENTRY;
      if (!(ram.byte(entry + 37) & PRESENT) && !(mem('o_fl', k) & PRESENT)) continue;
      for (const [what, at, bytes, name] of ram.byte(entry + 34) === 0 ? FIELDS : [...FIELDS, ...MOTION]) {
        same(`object ${k}'s ${what}`, bytes === 2 ? word(entry + at) : ram.byte(entry + at), mem(name, k));
      }
    }
    if (n % looks === 0) {
      const pixels = different(pc.screen(), own.screen());
      if (pixels > 0) out.push(`${pixels} pixels of the screen differ`);
    }
    if (out.length > 0) return `cycle ${n}: ${out.slice(0, 4).join('; ')}`;
    if (keys[n]) for (const p of [pc, own]) p.press(keys[n]);
    ram.set(data + VARIABLES + GATE, count);
    m.setMemValue(slot.vars, GATE, BigInt(count));
  }
  return null;
}

const item = (id: string, problem: string | null): ItemResult => ({ id, passed: problem === null ? 1 : 0, total: 1, failures: problem === null ? [] : [problem] });

function check(id: string, unit: string, units: string[], one: (env: CheckEnv, id: string) => Promise<string | null>): Check {
  return {
    id,
    machine: 'agi',
    divide: { slices: Math.ceil(units.length / 2), units: async () => units },
    async run(env: CheckEnv, only?: readonly string[]): Promise<CheckResult> {
      const items: ItemResult[] = [];
      for (const u of only ?? units) items.push(item(u, await one(env, u)));
      return { check: id, unit, items };
    },
  };
}

// ----- Sierra's demos ------------------------------------------------------------------------------------------------

const DEMO_CYCLES = 400;
const DEMO_KEYS: Record<number, string> = { 40: 'Enter', 75: '1', 85: '2', 95: '3', 110: 'Enter' }; // past the title; choose; start

export const agiDemos = check('agi-demos', 'demo', DEMOS.map((d) => d.title), async (env, title) => {
  const demo = DEMOS.find((d) => d.title === title)!;
  return side(env, demo, withPrefix(await demoFiles(env, demo), BARRIER), DEMO_CYCLES, DEMO_KEYS, 40);
});

// ----- random scenes -------------------------------------------------------------------------------------------------

const SCENE_CYCLES = 120;

// Whole numbers from 0 to n - 1, the same for the same seed.
type Random = (n: number) => number;
function randomFrom(seed: number): Random {
  let a = Math.imul(seed, 0x9E3779B1) >>> 0;
  return (n) => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
}

const box = (x: number, y: number, x2: number, y2: number) => [0xF6, x, y, x2, y, x2, y2, x, y2, x, y];

// A picture: boxes of colour, some filled; boxes of control lines (priorities 0 to 3) and of priorities, most filled.
function scenery(r: Random): number[] {
  const place = () => {
    const x = r(140);
    const y = 20 + r(130);
    const x2 = Math.min(159, x + 10 + r(60));
    const y2 = Math.min(167, y + 6 + r(40));
    return { line: box(x, y, x2, y2), middle: [(x + x2) >> 1, (y + y2) >> 1] };
  };
  const out: number[] = [];
  for (let i = 0; i < 5; i++) {
    const p = place();
    out.push(0xF0, r(15), 0xF3, ...p.line, ...(r(2) ? [0xF8, ...p.middle] : []));
  }
  for (let i = 0; i < 6; i++) {
    const p = place();
    const priority = r(6) < 4 ? r(4) : 5 + r(10);
    out.push(0xF1, 0xF2, priority, ...p.line, ...(r(3) ? [0xF8, ...p.middle] : []));
  }
  return [...out, 0xFF];
}

const LOOPS = [2, 3, 4, 4, 5, 1, 6]; // the loops of views 1 to 7, the second of each the mirror of the first
function figure(r: Random, loops: number): number[] {
  const clear = r(16);
  const cels = () => Array.from({ length: 3 }, () => {
    const [w, h, a, b] = [1 + r(14), 1 + r(20), r(16), r(16)];
    return Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => ((x * 2 + y) % 7 === 0 ? clear : (x + y) % 4 ? a : b)));
  });
  return view(Array.from({ length: loops }, (_, i) => (i === 1 ? 0 : cels())), clear);
}

// A scene: a room with 14 objects, whose ego the player moves. In three of five cycles, one to three random commands.
function scene(seed: number): { game: Game; keys: Record<number, string> } {
  const r = randomFrom(seed);
  const count = 14;
  const shows = Array.from({ length: count }, () => 1 + r(LOOPS.length));
  const on: boolean[] = Array(count).fill(true);       // drawn
  const animated: boolean[] = Array(count).fill(true);
  const x = () => r(140);
  const y = () => 60 + r(100);
  const flag = () => 150 + r(40);
  const v = (i: number, n: number) => [0x03, 210 + i, n]; // a variable that the command after it reads
  const loop = (o: number) => r(LOOPS[shows[o] - 1]);
  // The commands about object o.
  const COMMANDS: ((o: number) => number[])[] = [
    (o) => { on[o] = false; return [0x24, o]; },                                 // erase
    (o) => { shows[o] = 1 + r(LOOPS.length); return [...v(0, shows[o]), 0x2A, o, 210]; }, // set.view.v
    (o) => [0x2B, o, loop(o)], (o) => [...v(0, loop(o)), 0x2C, o, 210],          // set.loop, set.loop.v
    (o) => [0x2D, o], (o) => [0x2E, o],                                          // fix.loop, release.loop
    (o) => [0x2F, o, r(3)], (o) => [...v(0, r(3)), 0x30, o, 210],                // set.cel, set.cel.v
    (o) => [0x31, o, 220, 0x32, o, 221, 0x33, o, 222, 0x34, o, 223, 0x35, o, 224, 0x39, o, 225, 0x57, o, 226, 0x27, o, 227, 228], // last.cel to get.posn
    (o) => [...v(0, r(5)), ...v(1, (256 - r(5)) & 255), 0x28, o, 210, 211],      // reposition
    (o) => [0x36, o, 4 + r(12)], (o) => [...v(0, 4 + r(12)), 0x37, o, 210], (o) => [0x38, o], // set.priority, set.priority.v, release.priority
    (o) => [0x3A, o], (o) => [0x3B, o], (o) => [0x3C, o],                        // stop.update, start.update, force.update
    (o) => [0x3D, o], (o) => [0x3E, o], () => [0x3F, 10 + r(60)],                // ignore.horizon, observe.horizon, set.horizon
    (o) => [0x42, o], (o) => [0x42, o], (o) => [0x43, o], (o) => [0x44, o],      // object.on.anything, ignore.objs, observe.objs
    (o) => [0x45, o, r(count), 216],                                             // distance
    (o) => [0x46, o], (o) => [0x47, o], (o) => [0x48, o], (o) => [0x4A, o],      // stop.cycling, start.cycling, normal.cycle, reverse.cycle
    (o) => [0x49, o, flag()], (o) => [0x4B, o, flag()], (o) => [...v(0, 1 + r(5)), 0x4C, o, 210], // end.of.loop, reverse.loop, cycle.time
    (o) => [r(3) ? 0x4E : 0x4D, o],                                              // start.motion, stop.motion
    (o) => [...v(0, 1 + r(7)), 0x4F, o, 210], (o) => [...v(0, 1 + r(5)), 0x50, o, 210], // step.size, step.time
    (o) => [0x51, o, x(), y(), r(5), flag()], (o) => [...v(0, x()), ...v(1, y()), ...v(2, 1 + r(6)), 0x52, o, 210, 211, 212, flag()], // move.obj, move.obj.v
    (o) => (o ? [0x53, o, r(30), flag()] : []), (o) => [0x54, o], (o) => [0x55, o], // follow.ego, wander, normal.motion
    (o) => [...v(0, r(9)), 0x56, o, 210], (o) => [0x58, o], (o) => [0x59, o],    // set.dir, ignore.blocks, observe.blocks
    () => [0x5A, r(80), 30 + r(60), 80 + r(80), 90 + r(70)], () => [0x5B],       // block, unblock
    () => [0x7A, 1 + r(LOOPS.length), 0, r(3), r(120), 40 + r(110), r(4) ? 4 + r(12) : 0, r(6)], // add.to.pic
    () => [0x84], () => [0x84], () => [0x83], () => [0x03, 6, r(9)],             // player.control, program.control, ego's direction
    (o) => [0x25, o, x(), y()], (o) => [...v(0, x()), ...v(1, y()), 0x26, o, 210, 211], // position, position.v
    (o) => [0x93, o, x(), y()], (o) => [...v(0, x()), ...v(1, y()), 0x94, o, 210, 211], // reposition.to, reposition.to.v
    () => { if (r(4)) return []; animated.fill(false); on.fill(false); return [0x22, 0x1A]; }, // unanimate.all, show.pic
  ];
  const setup = [0x03, 10, 1, 0x03, 50, 1, 0x18, 50, 0x19, 50, ...LOOPS.flatMap((_, i) => [0x1E, i + 1]), 0x3F, 20 + r(30)];
  for (let o = 0; o < count; o++) {
    setup.push(0x21, o, 0x29, o, shows[o], 0x25, o, x(), y(), ...(r(2) ? [0x43, o] : []), ...(r(4) ? [] : [0x36, o, 4 + r(12)]), 0x23, o, ...(r(3) && o ? [0x54, o] : []));
  }
  const code = [...BARRIER, ...when([0x01, 0, 0], [0x12, 1]), ...once(200, [...setup, 0x1A])];
  const keys: Record<number, string> = {};
  for (let n = 4; n < SCENE_CYCLES; n++) {
    if (r(8) === 0) keys[n] = ['Up', 'Left', 'Right', 'Down'][r(4)];
    if (r(5) > 2) continue;
    const act: number[] = [];
    for (let i = 0; i < 1 + r(3); i++) {
      const o = r(count);
      if (!on[o]) {
        act.push(...(animated[o] ? [] : [0x21, o, 0x29, o, shows[o]]), 0x42, o, 0x43, o, 0x25, o, x(), y(), 0x23, o);
        on[o] = animated[o] = true;
      } else act.push(...COMMANDS[r(COMMANDS.length)](o));
    }
    code.push(...when([0x01, COUNT, n], act));
  }
  code.push(0);
  return {
    game: { logics: { 0: { code }, 1: { code: [0] } }, pictures: { 1: scenery(r) }, views: Object.fromEntries(LOOPS.map((l, i) => [i + 1, figure(r, l)])) },
    keys,
  };
}

// Lines that are typed, one key in each cycle, and what said, the unknown word's number and the flags make of them.
const LINES = ['look tree', '123', 'look the  tree', 'the', 'look, at tree!', 'xyzzy', 'anyword', 'look xyzzy', 'tree look rol', "o'look", ' look', ''];
function typing(): { game: Game; keys: Record<number, string> } {
  const said = (flag: number, ...words: number[]) => when([0x0E, words.length, ...words.flatMap((w) => [w & 255, w >> 8])], [0x0C, flag]);
  const keys: Record<number, string> = {};
  [...LINES.map((l) => [...l, 'Enter'])].flat().forEach((k, i) => { keys[5 + i] = k; });
  const code = [
    ...BARRIER, ...once(200, [0x72, 0, 1, 0x6C, 2, 0x03, 50, 1, 0x18, 50, 0x19, 50, 0x1A, 0x78]),
    ...when([0x07, 2], [0x01, 101]), ...when([0x07, 4], [0x01, 102]),                  // counts of the flags 2 and 4
    ...said(151, 2, 3), ...said(152, 2, 1), ...said(153, 2, 9999), ...said(154, 1), ...said(155, 3, 2, 9999), ...said(156, 9999), 0,
  ];
  return { game: { logics: { 0: { code, messages: ['>', '_'] } }, pictures: { 1: BLUE } }, keys };
}

// The scenes of each version of the interpreter.
const SCENES: Record<string, number[]> = { '2.272': [1, 2], '2.277': [3, 4], '2.425': [5, 6], '2.917': [7, 8], '3.002.102': [9, 10] };
const scenes = Object.entries(SCENES).flatMap(([version, seeds]) => [...seeds.map((seed) => ({ id: `${version}, scene ${seed}`, version, seed })), { id: `${version}, typing`, version, seed: 0 }]);

export const agiScenes = check('agi-scenes', 'scene', scenes.map((s) => s.id), async (env, id) => {
  const s = scenes.find((x) => x.id === id)!;
  const demo = demoOf(s.version);
  const { game, keys } = s.seed === 0 ? typing() : scene(s.seed);
  return side(env, demo, gameFolder(demo, await demoFiles(env, demo), game), SCENE_CYCLES, keys, 30);
});

// ----- windows, menus and texts --------------------------------------------------------------------------------------

type Step = { press: string } | { type: string } | { wait: number } | { look: string; rows?: number };
type Script = { version: string; game: Game; steps: Step[] };

// Logic 0 that does the next of `acts` each time F1 is pressed, and the first at once.
const acting = (acts: number[][]): number[] => [
  ...once(198, [0x79, 0, 59, 1]),
  ...when([0x0C, 1], [0x01, 100, 0x0D, 199]),
  ...acts.flatMap((a, k) => when([0x01, 100, k, 0xFD, 0x07, 199], [0x0C, 199, ...a])),
  0,
];
const SHOW = [0x03, 50, 1, 0x18, 50, 0x19, 50, 0x1A]; // picture 1
// The rows above the last line of the list of things carried, which AGI says in words of its own.
const LIST = 192;

const next = (what: string, rows?: number): Step[] => [{ press: 'F1' }, { wait: 0.4 }, { look: what, rows }];
const enter: Step[] = [{ press: 'Enter' }, { wait: 0.3 }];
const press = (key: string, rows?: number): Step[] => [{ press: key }, { wait: 0.2 }, { look: key, rows }];

function texts(): Script {
  const long = 'This is a rather long message that must wrap over several lines, with a word-with-hyphens and an averyveryveryveryveryveryverylongwordindeed that breaks.';
  const messages = ['Hello', long, 'Line one\nLine two is longer\n\nfour', '>', 'v3=%v3 v3|5=%v3|5 s1=%s1 g1=%g1 m1=%m1 o=%02 w=%w1', 'At', '_', 'a\\%v3 b', 'Ends in newline\n', ' lead  double  spaces and   more of them in a line',
    'x%qy%', '123456789012345678901234567890', '123456789012345678901234567890 x', '1234567890123456789012345678901'];
  const print = [1, 2, 3].map((n) => [0x65, n]);
  const acts = [
    [0x03, 3, 7, 0x03, 7, 210, ...SHOW], [0x70], ...print, [0x72, 1, 1, 0x65, 5], ...[8, 9, 10, 11, 12, 13, 14].map((n) => [0x65, n]),
    [0x97, 1, 5, 3, 20], [0x97, 2, 5, 3, 20], [0x97, 2, 0, 0, 10],            // print.at
    [0x0C, 15, 0x65, 1], [0xA9],                                             // a window that stays, close.window
    [0x67, 10, 5, 1], [0x6D, 4, 14, 0x67, 12, 5, 1, 0x6D, 4, 0, 0x67, 13, 5, 1, 0x6D, 15, 0, 0x67, 14, 5, 2], // display, set.text.attribute
    [0x81, 1],                                                               // show.obj
  ];
  const thing = view([[Array.from({ length: 10 }, (_, y) => Array.from({ length: 8 }, (_, x) => (x + y) % 14))]], 15, 'A thing you hold.\nIt is nice.');
  return {
    version: '2.915',
    game: { logics: { 0: { code: acting(acts), messages } }, pictures: { 1: BLUE }, views: { 1: thing }, things: [['?', 0], ['Magic sword', 255], ['Lamp', 255]] },
    steps: acts.slice(1).flatMap((_, k) => [...next(`act ${k + 1}`), ...(k === 0 || (k > 13 && k < 18) ? [] : [...enter, { look: `after act ${k + 1}` }])]),
  };
}

function wrapping(): Script {
  const w = (n: number, c = 'a') => c.repeat(n);
  const messages = [w(10) + ' ' + w(19, 'b') + ' c d', w(10) + ' ' + w(18, 'b') + ' c d', w(10) + ' ' + w(19, 'b'), w(10) + ' ' + w(18, 'b') + ' ', w(10) + ' ' + w(20, 'b') + ' c', w(29) + ' b', w(30) + '\nx', 'aaa\n' + w(30) + 'b',
    w(28) + '  bb', w(10) + ' ' + w(35, 'b') + ' cc ' + w(27, 'd') + ' e', '%s1|x %v3%v7|2 %m2%%', '', ' ', '\n', 'a %w1 %w2 %w3b'];
  return {
    version: '2.917',
    game: { logics: { 0: { code: acting([[...SHOW, 0x03, 7, 210], ...messages.map((_, i) => [0x65, i + 1])]), messages } }, pictures: { 1: BLUE } },
    steps: messages.flatMap((_, k) => [...next(`message ${k + 1}`), ...enter]),
  };
}

function edges(version: string, top: number): Script { // top: the row of text at which the picture begins
  const messages = ['Hello', 'Two\nlines here', 'x', 'A text of some length that goes over more lines than one, or so it seems'];
  const at = [[1, 5, 0, 10], [2, 8, 0, 20], [3, 2, 0, 5], [4, 3, 0, 10], [4, 3, 1, 20], [2, 10, 1, 30], [1, 1, 0, 30], [4, 12, 0, 30], [2, 0, 5, 20], [2, 2, 5, 20]]; // message, row, column, width
  return {
    version,
    game: { logics: { 0: { code: acting([[0x6F, top, 22, 23 * (1 - top), ...SHOW], ...at.map((a) => [0x97, ...a])]), messages } }, pictures: { 1: BLUE } },
    steps: at.flatMap((a) => [...next(`print.at ${a}`), ...enter, { look: `after print.at ${a}` }]),
  };
}

function asking(): Script {
  const messages = ['>', '_', 'Name? '];
  const strings = [[5, 10], [0, 4], [9, 8]].map(([column, most]) => [0x73, 3, 3, 20, column, most]);
  return {
    version: '2.915',
    game: { logics: { 0: { code: acting([[0x72, 0, 1, 0x6C, 2, ...SHOW, 0x78], ...strings, [0x76, 3, 60]]), messages } }, pictures: { 1: BLUE } },
    steps: [{ type: 'abc' }, { look: 'typed' }, ...[1, 2, 3, 4].flatMap((k): Step[] => [...next(`question ${k}`), { type: k === 4 ? '12' : 'bo' }, { look: `answer ${k}` }, ...enter, { look: `after ${k}` }, { type: 'd' }, { look: `typed after ${k}` }])],
  };
}

function menus(): Script {
  const messages = ['Hello', '>', '_', 'File', 'Save   <F5>', 'Quit', 'Actions', 'One item', 'Go', 'Special', '-----', 'x', 'Name? ', 'Num? '];
  const first = [
    0x6F, 1, 22, 0, 0x72, 0, 2, 0x6C, 3, 0x03, 3, 7, 0x03, 7, 210,                        // the screen's rows, the prompt, the cursor, the score
    0x9C, 4, 0x9D, 5, 10, 0x9D, 11, 11, 0x9D, 6, 12, 0x9C, 7, 0x9D, 8, 13, 0x9D, 9, 14, 0x9C, 10, 0x9D, 1, 15, 0x9E, 0x0C, 14, ...SHOW, 0x70, 0x78,
  ];
  const acts = [first, [0xA1], [0xA0, 11, 0xA1], [0x7C], [0x0C, 13, 0x7C], [0x6A, 0x67, 3, 4, 1], [0x6D, 1, 7, 0x67, 5, 4, 1, 0x69, 7, 9, 3], [0x6B], [0x73, 3, 13, 20, 2, 10, 0x67, 21, 2, 1],
    [0x76, 14, 60, 0x67, 20, 2, 1], [0x6D, 15, 0, 0x71], [0x69, 5, 7, 4, 0x69, 10, 11, 0], [0x9A, 12, 3, 14, 20, 9], [0x77], [0x78], [0x8A], [0x89]];
  return {
    version: '2.915',
    game: { logics: { 0: { code: acting(acts), messages } }, pictures: { 1: BLUE }, things: [['?', 0], ['Magic sword', 255], ['Lamp', 255], ['Rope', 3], ['Gold', 255], ['A very long named thing', 255]] },
    steps: [{ look: 'start' }, { type: 'look tr' }, { look: 'typed' },
      ...['F1', 'Down', 'Down', 'Down', 'Up', 'Right', 'Right', 'Right', 'Escape', 'F1', 'Escape'].flatMap((k) => press(k)), // the menu
      ...press('F1', LIST), ...press('Down', LIST), ...press('Enter'),                                                       // the things carried
      ...press('F1', LIST), ...press('Down', LIST), ...press('Right', LIST), ...press('Enter'),                              // the same, to choose one
      ...['F1', 'F1', 'F1', 'F1'].flatMap((k) => press(k)), { type: 'bob x' }, { look: 'a string' }, { type: 'yzabcdefgh' }, { look: 'its end' }, ...press('Enter'),
      ...press('F1'), { type: '12a' }, { look: 'a number' }, ...press('Enter'), ...Array.from({ length: 7 }, () => press('F1')).flat()],
  };
}

// What each version does its own way: the status line, windows, the things carried, coloured text.
function each(version: string): Script {
  const messages = ['Hello', 'a%02b%q3%', 'Name %w1 %w2 and this is a longer line', 'End'];
  const acts = [[...SHOW, 0x03, 7, 210, 0x70], [0x65, 2], [0x65, 3], [0x97, 3, 5, 3, 20], [0x7C], [0x6A, 0x67, 3, 4, 1], [0x6B], [0x6D, 1, 7, 0x67, 5, 4, 1], [0x0D, 15, 0x65, 1]];
  return {
    version,
    game: { logics: { 0: { code: acting(acts), messages } }, pictures: { 1: BLUE }, things: [['?', 0], ['Magic sword', 255], ['Lamp', 255]] },
    steps: [{ look: 'start' }, ...acts.slice(1).flatMap((a, k) => [...next(`act ${k + 1}`, a[0] === 0x7C ? LIST : undefined), ...enter])],
  };
}

// The pens of pictures: a picture with every size of each shape, plain and splattered, some over the edges; then two
// that draw with the pen as it is when a picture begins, the first after a pen of size 5, the second after a pen of size 0.
function pens(version: string): Script {
  const points = (y: number, texture: number[]) => [0, 1, 2, 3, 4, 5, 6, 7].map((size) => [size * 20 + 8, y + size, ...(size === 7 ? [159, y] : size === 6 ? [0, y] : [])])
    .map((p, size) => ({ size, p: p.flatMap((v, i) => (i % 2 === 0 ? [...texture.map((t) => t + size * 2), v] : [v])) }));
  const row = (style: number, y: number, texture: number[]) => points(y, texture).flatMap(({ size, p }) => [0xF0, size + 1, 0xF9, style | size, 0xFA, ...p]);
  const all = [...row(0x00, 10, []), ...row(0x10, 50, []), ...row(0x20, 90, [10]), ...row(0x30, 130, [100]), 0xF9, 0x03, 0xFA, 60, 0, 62, 167, 0xF9, 0x05, 0xFF];
  const plain = (colour: number) => [0xF0, colour, 0xFA, 30, 30, 80, 80, 0xFF];
  const show = (n: number) => [0x03, 50, n, 0x18, 50, 0x19, 50, 0x1A];
  return {
    version,
    game: { logics: { 0: { code: acting([show(1), show(2), show(3), show(2)]) } }, pictures: { 1: all, 2: plain(4), 3: [...plain(2).slice(0, -1), 0xF9, 0, 0xFF] } },
    steps: [{ look: 'every pen' }, ...next('after size 5'), ...next('after that'), ...next('after size 0')],
  };
}

const SCRIPTS: Record<string, () => Script> = {
  'messages': texts, 'long lines': wrapping, 'windows at the edges': () => edges('2.915', 0), 'windows at the edges, version 3': () => edges('3.002.102', 1), 'windows at the edges, version 2.272': () => edges('2.272', 1), 'questions': asking, 'menus and things carried': menus,
  ...Object.fromEntries(['2.272', '2.277', '2.425', '3.002.102'].map((v) => [`version ${v}`, () => each(v)])),
  ...Object.fromEntries(Object.keys(SCENES).map((v) => [`pens, version ${v}`, () => pens(v)])),
};

export const agiScreens = check('agi-screens', 'script', Object.keys(SCRIPTS), async (env, id) => {
  const { version, game, steps } = SCRIPTS[id]();
  const demo = demoOf(version);
  const files = gameFolder(demo, await demoFiles(env, demo), game);
  const pc = await sierra(env, files);
  pc.run(7);
  const own = await agi(env, files, PC_ROOT, pcFont(pc));
  own.run(1);
  const out: string[] = [];
  for (const s of steps) {
    if ('look' in s) {
      const pixels = different(pc.screen(), own.screen(), s.rows);
      if (pixels > 0) out.push(`${s.look}: ${pixels} pixels differ`);
    }
    for (const p of [pc, own]) {
      if ('press' in s) p.press(s.press);
      else if ('type' in s) for (const c of s.type) p.press(c);
      else if ('wait' in s) p.run(s.wait);
    }
  }
  return out.length > 0 ? out.slice(0, 6).join('; ') : null;
});
