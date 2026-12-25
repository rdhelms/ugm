// The electronic games of MAME's drivers of DRIVERS (BSD-3-Clause) that are one chip, lamps, contacts and a sounder, as data
// for machines/light-games: what each lamp, contact and the sounder is wired to, read out of the text of the game's functions, and
// what its front looks like, from its layout (src/mame/layout, CC0-1.0).
//
// A game's functions are run here, by a reader of the C that they use, for many levels of the pins that the chip drives. From what
// they do follow the lines that each lamp needs, at most three, and each contact and the sounder; and the wiring found so
// does the same as the functions for as many levels again, or the game is refused.

import { ALWAYS, BEEP, BOARD_SIZE, KEY, LAMPS, record, type Box } from '../checks/light-games-board.ts';
import { buttonName, CONTROL, isButton, ownNames, type GameSet, type Load, type Sets } from '../web/sets.ts';
import { string, value } from './c-text.ts';
import { nodeEnv } from './corpus.ts';
import { Functions, keysOf, layoutOf, random, Refused, tokensOf, type Colour, type Key, type Shape, type State } from './mame-handheld.ts';
import { gated, MAME_REVISION } from './mame.ts';

// A driver: for each of a chip's names in MAME its MODEL, and the first of the pins, and how many, that each port of it has here. `low`: the chip's
// inputs are 1 and a contact makes one 0; an input that a game joins to nothing is 0 in MAME, as if a contact were always closed. `line`:
// the input that the chip's own pins can drive. `idle`: what each port reads where a game joins it to nothing; the root then has a parameter IDLE for the
// inputs that are 1 while no contact is closed. `lines`: the first of the two inputs that set_input_line sets. `numbered`: a function
// that is joined to several ports has the port's number, from the one here on, as its first parameter.
type Driver = { path: string; base: string; root: string; models: Record<string, number>; drives: Record<string, [first: number, bits: number]>; reads: Record<string, [first: number, bits: number]>; tables: boolean; low: boolean; line?: number; idle?: Record<string, number>; lines?: number; numbered?: number };
const DRIVERS: Driver[] = [
  {
    path: 'src/mame/handheld/hh_tms1k.cpp', base: 'hh_tms1k_state', root: 'tms1000_game', tables: true, low: false,
    models: { TMS1000: 0, TMS1070: 0, TMS1200: 0, TMS1700: 0, TMS1100: 1, TMS1170: 1, TMS1300: 1, TMS1370: 1, TMS1400: 2, TMS1470: 2 },
    drives: { o: [16, 8], r: [0, 16] }, reads: { k: [0, 4] },
  },
  {
    path: 'src/mame/handheld/hh_rw5000.cpp', base: 'hh_rw5000_state', root: 'b6000_game', tables: false, low: false,
    models: { B6000: 0, B6100: 1 }, drives: { str: [0, 9], seg: [16, 10], spk: [26, 1] }, reads: { kb: [0, 4], din: [4, 4] },
  },
  {
    path: 'src/mame/handheld/hh_cop400.cpp', base: 'hh_cop400_state', root: 'cop400_game', tables: false, low: true,
    models: { COP410: 0, COP420: 1, COP421: 1, COP444L: 2 },
    drives: { l: [0, 8], d: [8, 4], g: [12, 4], so: [16, 1], sk: [17, 1] }, reads: { l: [0, 8], g: [8, 4], in: [12, 4], si: [16, 1] },
  },
  {
    path: 'src/mame/handheld/hh_pic16.cpp', base: 'hh_pic16_state', root: 'pic1650_game', tables: false, low: true,
    models: { PIC1655: 0, PIC1650: 1 }, line: 32,
    drives: { a: [0, 8], b: [8, 8], c: [16, 8], d: [24, 8] }, reads: { a: [0, 8], b: [8, 8], c: [16, 8], d: [24, 8] },
  },
  {
    path: 'src/mame/handheld/hh_pps41.cpp', base: 'hh_pps41_state', root: 'pps41_game', tables: false, low: false,
    models: { MM75: 0, MM76EL: 1, MM78: 2, MM77LA: 3, MM78LA: 4 }, idle: { p: 255, d: 0, r: 255, sdi: 1 }, lines: 29,
    drives: { d: [0, 12], r: [12, 14], spk: [26, 2], ssc: [28, 1], sdo: [29, 1] }, reads: { p: [0, 8], d: [8, 12], r: [20, 8], sdi: [28, 1] },
  },
  {
    path: 'src/mame/handheld/hh_ucom4.cpp', base: 'hh_ucom4_state', root: 'ucom4_light_game', tables: false, low: false, numbered: 2,
    models: { NEC_D553: 0, NEC_D650: 0, NEC_D557L: 1, NEC_D552: 2 },
    drives: { c: [0, 4], d: [4, 4], e: [8, 4], f: [12, 4], g: [16, 4], h: [20, 4], i: [24, 4] }, reads: { a: [0, 4], b: [4, 4], c: [8, 4], d: [12, 4], int: [16, 1] },
  },
];
const RESET = 50; // the input of every chip that resets it
const NO_KEY = 63; // stands for none: what it opens is always closed

// ---- What follows from the functions ----

type Lines = number[]; // the lines whose levels, together, are needed
type Case = { pins: number[]; held: number[] }; // the levels of the pins, and which keys are held
const line = (c: Case, code: number): number => ((code & 63) === ALWAYS && !(code & KEY) ? 1 : (code & KEY ? c.held : c.pins)[code & 63]) ^ (code >> 7);
const all = (c: Case, lines: Lines): number => (lines.every((code) => line(c, code) === 1) ? 1 : 0);

// The lines, inverted or not, that are 1 in all the cases where the thing is on; null when it never is.
function linesOf(cases: Case[], known: number[], on: (k: number) => boolean): Lines | null {
  let lines = known.flatMap((p) => [p, p | 128]);
  const lit = cases.map((_, k) => on(k));
  if (!lit.includes(true)) return null;
  cases.forEach((c, k) => { if (lit[k]) lines = lines.filter((l) => line(c, l) === 1); });
  if (cases.some((c, k) => (all(c, lines) === 1) !== lit[k])) throw new Refused('has something that is no product of lines');
  return lines;
}

// ---- A game's records ----

type Joined = { reads: boolean; first: number; bits: number; port: number | null; does: string | null; level?: number | 'line' | 'lines'; number?: number }; // to a port of the contacts, a function, or what is always `level` or the line that the pins drive; or, if it is an output, the sounder

function boardOf(functions: Functions, joined: Joined[], { keys, closed, bits }: ReturnType<typeof keysOf>, low: boolean, idles: boolean, layout: ReturnType<typeof layoutOf>, levels: number[] | null, clock: number): { board: number[]; idle: number } {
  const out: number[] = [];
  if (keys.length > 63) throw new Refused(`has ${keys.length} keys`);
  const next = random(0x2545f491);
  const cases = Array.from({ length: 6000 }, (): Case => {
    const [v, w, u, h, g] = [next(), next(), next(), next(), next()];
    const bits = (x: number, n: number): number[] => Array.from({ length: n }, (_, b) => (x >>> b) & 1);
    return { pins: [...bits(v & (v >>> 16 & 1 ? w : 0xffff), 16), ...bits(w >>> 16, 16), ...bits(u >>> 8, 16)], held: [...bits(h, 32), ...bits(g, 31)] };
  });
  const driven = joined.filter((j) => !j.reads).flatMap((j) => Array.from({ length: j.bits }, (_, b) => j.first + b));
  const given = (port: number, contacts: number): number => (low ? (bits.get(port) ?? 0) & ~contacts : contacts); // what a port reads while these contacts are closed
  // What the functions make of the levels of the pins. `asked`: they ask for a contact when a pin changes.
  let asked = false;
  const write = (pins: number[], held: number[], s: State): void => {
    const during = { ...s, inputs: (port: number) => { asked = true; return given(port, keys.reduce((sum, key, n) => sum | (held[n] ? key.at : key.opens).reduce((m, [p, mask]) => m | (p === port ? mask : 0), 0), 0)); } };
    for (const j of joined) if (!j.reads && j.does !== null) functions.call(j.does, [...(j.number === undefined ? [] : [j.number]), Array.from({ length: j.bits }, (_, b) => pins[j.first + b] << b).reduce((a, b) => a | b, 0), 2 ** j.bits - 1], during);
    s.speaker = during.speaker;
    s.beeps = during.beeps;
  };
  const silent = (): State => ({ vars: new Map([['m_r', 0], ['m_o', 0], ['m_inp_mux', 0], ['m_grid', 0], ['m_plate', 0], ['m_str', 0], ['m_seg', 0]]), levels, lamps: new Set(), speaker: 0, low, inputs: (port) => given(port, 0) });
  const seen = cases.map(({ pins, held }) => { const s = silent(); write(pins, held, s); write(pins, held, s); return s; });
  const known = [...driven, ...(asked ? keys.map((_, n) => KEY | n) : [])];
  const learned = (on: (k: number) => boolean, from = known): Lines | null => linesOf(cases, from, on);

  // The lamps.
  const lamps = [...new Set(layout.shapes.flatMap((s) => (s.lamp === null ? [] : [s.lamp])))];
  const wires = new Map<string, Lines>();
  for (const lamp of lamps) {
    const [y, x] = lamp.split('.').map(Number);
    const lines = learned((k) => seen[k].lamps.has(20 * y + x));
    if (lines === null) continue;
    if (lines.length > 3) throw new Refused(`has a lamp of ${lines.length} lines`);
    wires.set(lamp, lines);
  }
  const numbers = [...wires.keys()];
  if (numbers.length > LAMPS) throw new Refused(`has ${numbers.length} lamps`);

  // The sounder: a product of lines that makes a level, or lines that make a level each.
  const heard = seen.map((s) => s.speaker);
  let sounder: [Lines, number][] = joined.filter((j) => !j.reads && j.does === null).map((j) => [[j.first], 1]);
  if (heard.some((v) => v !== 0)) {
    const fits = (what: [Lines, number][]): boolean => what.length <= 4 && what.every(([lines]) => lines.length <= 2) && cases.every((c, k) => Math.abs(what.reduce((sum, [lines, v]) => sum + v * all(c, lines), 0) - heard[k]) <= 0.01);
    const none = cases[0].pins.map(() => 0);
    const alone = driven.flatMap((p): [Lines, number][] => { const s = { ...seen[0], vars: new Map(seen[0].vars), lamps: new Set<number>(), speaker: 0 }; write(none.map((_, k) => Number(k === p)), [], s); return s.speaker !== 0 ? [[[p], s.speaker]] : []; });
    const sum = [...sounder, ...alone];
    sounder = fits(sum) ? sum : [[learned((k) => heard[k] !== 0)!, heard.find((v) => v !== 0)!]];
    if (!fits(sounder)) throw new Refused('has a sounder that is no sum of lines');
  }

  if (seen.some((s) => s.beeps)) {
    const lines = learned((k) => seen[k].beeps === true)!;
    if (lines.length !== 1) throw new Refused(`has a beeper of ${lines.length} lines`);
    sounder.push([[lines[0], BEEP], 1]);
  }

  // The contacts: what a contact that is closed makes of each input.
  const contacts: number[][] = [];
  const inputs = joined.filter((j) => j.reads);
  // The bits of the chip's inputs that a closed contact, or none (port null), makes what they are not without one: 1, or 0 where contacts pull them down.
  const read = (j: Joined, k: number, port: number | null, mask: number): number => {
    const reads = (p: number): number => given(p, p === port ? mask : 0);
    const s = { ...seen[k], vars: new Map(seen[k].vars), inputs: reads };
    const does = j.does !== null ? functions.call(j.does, [], s) : 0;
    const v = j.level === 'lines' ? (s.vars.get('line0') ?? 1) | (s.vars.get('line1') ?? 1) << 1 : j.does !== null ? does : j.port !== null ? reads(j.port) : j.level === 'line' ? s.vars.get('line0') ?? 0 : j.level ?? 0;
    return (low ? ~v : v) ^ (idle.get(j) ?? 0);
  };
  const idle = new Map<Joined, number>();
  if (idles) for (const j of inputs) idle.set(j, cases.reduce((all, _, k) => all & read(j, k, null, 0), 2 ** j.bits - 1));
  const always = inputs.map((j) => cases.map((_, k) => read(j, k, null, 0)));
  const wire = (n: number, j: Joined, got: number[]): void => {
    for (let bit = 0; bit < j.bits; bit++) {
      const lines = learned((k) => ((got[k] >> bit) & 1) === 1, driven);
      if (lines === null) continue;
      if (lines.length > 2) throw new Refused(`has a contact of ${lines.length} lines`);
      contacts.push(record.contact(n, lines, j.first + bit));
    }
  };
  inputs.forEach((j, i) => wire(NO_KEY | 128, j, always[i]));
  const wired: Pick<Key, 'at' | 'opens' | 'resets'>[] = [...keys];
  wired[NO_KEY] = { at: [], opens: closed, resets: false };
  wired.forEach((key, n) => {
    for (const [places, open] of [[key.at, 0], [key.opens, 128]] as const) for (const [port, mask] of places) for (let b = 1; b <= mask; b <<= 1) {
      if (!(mask & b)) continue;
      inputs.forEach((j, i) => wire(n | open, j, cases.map((_, k) => read(j, k, port, b) & ~always[i][k])));
    }
    if (key.resets) contacts.push(record.contact(n, [], RESET));
  });
  if (contacts.length > 128) throw new Refused(`has ${contacts.length} contacts`);

  // The front: the layout above, the keys below.
  const [across, high] = [6, 30];
  const below = Math.ceil(keys.length / across) * high + (keys.length ? 6 : 0);
  const scale = Math.min(BOARD_SIZE / layout.size.w, (BOARD_SIZE - below) / layout.size.h);
  const [left, top] = [(BOARD_SIZE - scale * layout.size.w) / 2, (BOARD_SIZE - below - scale * layout.size.h) / 2];
  const view: Box = { x: left, y: top, w: scale * layout.size.w, h: scale * layout.size.h };
  const statics = new Map<string, number>();
  let used = LAMPS;
  const paint = (c: Colour, own = false): number => {
    const known = statics.get(c.join());
    if (known !== undefined && !own) return known;
    if (used > 255) { // the nearest one that there is
      return [...statics].map(([k, i]) => [i, k.split(',').reduce((d, v, j) => d + (Number(v) - c[j]) ** 2, 0)]).sort((a, b) => a[1] - b[1])[0][0];
    }
    out.push(...record.colour(used, c));
    if (!own) statics.set(c.join(), used);
    return used++;
  };
  const keyOf = (c: Shape['contact']): number => (c === null ? -1 : keys.findIndex((k) => (k.at.length ? k.at : k.opens).some(([p, m]) => p === c[0] && m === c[1])));
  const [ink, face, paper] = [paint([230, 230, 230]), [58, 62, 72] as Colour, paint([24, 24, 28])];
  const text = (s: Box & { text: string; align: number; turned: number }, index: number): void => {
    const words = [...s.text.replace(/[\u25c4\u25c0\u2190]/g, '<').replace(/[\u25ba\u25b6\u2192]/g, '>').replace(/[\u25b2\u2191]/g, '^').replace(/[\u25bc\u2193]/g, 'v').replace(/\u00d7/g, 'x').replace(/\u00f7/g, '/').replace(/\u00b2/g, '^2').replace(/\u221a/g, 'sqrt').replace(/\u03c0/g, 'pi').replace(/\u02e3/g, '^x').replace(/\u03a3/g, 'S')].map((c) => (/^[ -~]$/.test(c) ? c : '?')).join('').slice(0, 60);
    const flat = s.turned % 2 === 0;
    const [long, tall] = flat ? [s.w, s.h] : [s.h, s.w];
    const wide = Math.min(long, words.length * tall * 0.75);
    const from = s.align === 1 ? 0 : s.align === 2 ? long - wide : (long - wide) / 2;
    const start = s.turned > 1 ? long - from - wide : from;
    const box = flat ? { x: s.x + start, y: s.y, w: wide, h: s.h } : { x: s.x, y: s.y + start, w: s.w, h: wide };
    if (box.w < 1 || box.h < 1) return;
    out.push(...record.text(index, box, words, s.turned));
  };
  out.push(...record.rectangle(paper, { x: 0, y: 0, w: BOARD_SIZE, h: BOARD_SIZE }));
  const under: (Box & { colour: Colour })[] = [{ x: 0, y: 0, w: BOARD_SIZE, h: BOARD_SIZE, colour: [24, 24, 28] }];
  // The colour of a shape through the films that lie over it.
  const inside = (a: Box, b: Box): boolean => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;
  const through = (s: Shape, c: Colour): Colour => layout.shapes.slice(layout.shapes.indexOf(s) + 1).filter((f) => f.film && f.kind !== 'text' && inside(s, f)).reduce((sum, f) => sum.map((v, k) => Math.round(v * f.colour[k] / 255)) as Colour, c);
  for (const s of layout.shapes) {
    const box = { x: left + scale * (s.x - layout.size.x), y: top + scale * (s.y - layout.size.y), w: scale * s.w, h: scale * s.h };
    if (box.x >= view.x + view.w || box.y >= view.y + view.h || box.x + box.w <= view.x || box.y + box.h <= view.y) continue;
    if (s.film && s.kind !== 'text') continue; // see `through`
    const key = keyOf(s.contact);
    let index: number;
    if (s.lamp !== null) {
      index = numbers.indexOf(s.lamp);
      const beneath = [...under].reverse().find((u) => u.x <= box.x + box.w / 2 && box.x + box.w / 2 < u.x + u.w && u.y <= box.y + box.h / 2 && box.y + box.h / 2 < u.y + u.h)?.colour ?? under[0].colour;
      const dark = s.dark ? through(s, s.dark) : beneath;
      if (index < 0) index = paint(dark); // no line lights it
      else {
        out.push(...record.colour(index, dark), ...record.lamp(index, wires.get(s.lamp)!, through(s, s.colour)));
        if (key >= 0) out.push(...record.touch(index, key));
      }
    } else {
      index = paint(through(s, s.colour), key >= 0);
      if (key >= 0) out.push(...record.touch(index, key));
      if (s.kind !== 'text') under.push({ ...box, colour: through(s, s.colour) });
    }
    if (s.kind === 'text') text({ ...box, text: s.text, align: s.align, turned: s.turned }, index);
    else if (s.kind === 'rectangle') {
      const [x, y] = [Math.max(view.x, box.x), Math.max(view.y, box.y)];
      out.push(...record.rectangle(index, { x, y, w: Math.max(1, Math.min(view.x + view.w, box.x + box.w) - x), h: Math.max(1, Math.min(view.y + view.h, box.y + box.h) - y) }));
    } else out.push(...record[s.kind](index, { ...box, w: Math.max(1, box.w), h: Math.max(1, box.h) }));
  }
  // What is beside the view, which other shapes may reach.
  for (const b of [{ x: 0, y: 0, w: view.x, h: BOARD_SIZE }, { x: view.x + view.w, y: 0, w: BOARD_SIZE - view.x - view.w, h: BOARD_SIZE }, { x: 0, y: 0, w: BOARD_SIZE, h: view.y }, { x: 0, y: view.y + view.h, w: BOARD_SIZE, h: BOARD_SIZE - view.y - view.h }]) {
    if (Math.round(b.w) > 0 && Math.round(b.h) > 0) out.push(...record.rectangle(paper, b));
  }
  keys.forEach((key, n) => {
    const [x, y, w] = [4 + 84 * (n % across), BOARD_SIZE - below + 6 + high * Math.floor(n / across), 82];
    const index = paint(face, true);
    out.push(...record.touch(index, n), ...record.rectangle(index, { x, y, w, h: high - 3 }));
    if (key.group) out.push(...record.setting(n, key.group, key.first));
    if (key.clock !== undefined && key.clock !== clock) out.push(...record.speed(n, Math.round(256 * key.clock / clock)));
    const rows: string[] = [''];
    for (const word of key.name.replace(/ Button$/, '').split(' ')) {
      if (rows.at(-1) !== '' && `${rows.at(-1)} ${word}`.length > 13 && rows.length < 2) rows.push(word);
      else rows[rows.length - 1] = `${rows.at(-1)} ${word}`.trim();
    }
    rows.forEach((row, i) => text({ x: x + 1, y: y + (rows.length === 1 ? 9 : 4 + 11 * i), w: w - 2, h: 9, text: row, align: 0, turned: 0 }, ink));
  });
  for (const c of contacts) out.push(...c);
  for (const [lines, v] of sounder) out.push(...record.sounder(lines, v));
  out.push(...record.end());
  return { board: out, idle: [...idle].reduce((all, [j, v]) => (all | v << j.first) >>> 0, 0) };
}

// ---- The games ----

const file = (path: string): Promise<string> => nodeEnv.fetch(`https://raw.githubusercontent.com/mamedev/mame/${MAME_REVISION}/${path}`).then((b) => new TextDecoder().decode(b));

export async function lightGames(say: (line: string) => void = () => {}): Promise<Sets> {
  const all: Sets = { machine: 'light-games', wiring: 'wiring', roms: [], data: [], sets: [] };
  for (const d of DRIVERS) await addGames(all, d, say);
  return all;
}

async function addGames({ roms, data, sets }: Sets, { path, base, root, models, drives, reads, tables, low, line, idle: rest, lines, numbered }: Driver, say: (line: string) => void): Promise<void> {
  if ((await gated(path)).text === null) throw new Error(`${path} is not under the gate's licence`);
  const driver = await file(path);
  const plain = driver.replace(/\/\*[^]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  const part = (start: string, end: RegExp): string | null => { const at = driver.indexOf(start); return at < 0 ? null : driver.slice(at + start.length, at + driver.slice(at).search(end)); };
  const portsOf = (name: string): string => (part(`static INPUT_PORTS_START( ${name} )`, /INPUT_PORTS_END/) ?? '').replace(/PORT_INCLUDE\( *(\w+) *\)/g, (_, from: string) => portsOf(from));
  for (const m of driver.matchAll(/^(?:SYST|CONS|COMP|GAME)\(\s*(\w+),\s*(\w+),\s*(\w+),\s*\w+,\s*(\w+),\s*(\w+),\s*(\w+),\s*\w+,\s*("[^"]*"),\s*("[^"]*"),\s*([^)]*)\)/gm)) {
    const [, year, name, parent, configured, ports, cls, maker, title, flags] = m;
    // A class has the functions of the one that it is made from, and a configuration begins with another's where it names it.
    const classes = [cls];
    for (let c; (c = new RegExp(`class ${classes[0]} : public (\\w+)`).exec(plain)?.[1]) && c !== base;) classes.unshift(c);
    const configurationOf = (n: string): string => {
      const own = new RegExp(`^void \\w+::${n}\\(machine_config &config\\)\\s*\\{([^]*?)^\\}`, 'm').exec(plain)?.[1] ?? '';
      const from = /^\s*(\w+)\(config\);/.exec(own)?.[1];
      return (from ? configurationOf(from) : '') + own;
    };
    const configuration = configurationOf(configured);
    const last = (what: RegExp): RegExpMatchArray | undefined => [...configuration.matchAll(what)].at(-1);
    const chip = last(/(\w+)\(config(?:\.replace\(\))?, m_maincpu, (\d+)(_kHz_XTAL)?\)/g);
    if (!chip || !(chip[1] in models)) continue;
    const layoutName = last(/set_default_layout\(layout_(\w+)\)/g)?.[1];
    try {
      if (!layoutName) throw new Refused('has no layout');
      if (/SCREEN\(|NOT_WORKING/.test(configuration + flags)) throw new Refused('has a picture before its lamps, or does not work in MAME');
      if (/\bTIMER\(config/.test(configuration)) throw new Refused('has a timer beside the chip');
      const layoutText = await file(`src/mame/layout/${layoutName}.lay`);
      if (!/^license:CC0-1\.0$/m.test(layoutText)) throw new Refused(`${layoutName}.lay does not state CC0-1.0`);
      const bodies = new Map(classes.flatMap((c) => [...plain.matchAll(new RegExp(`^(?:void|u8|u16|int) ${c}::(\\w+)\\(([^)]*)\\)\\s*\\{([^]*?)^\\}`, 'gm'))].map((f) => [f[1], { parameters: f[2].split(',').map((p) => p.trim().split(' ').at(-1)!), body: tokensOf(f[3]) }] as const)));
      // What is joined to each port: the last that the configuration says, and the sounder beside it.
      const joined: Joined[] = [];
      for (const [ports_, isRead] of [[drives, false], [reads, true]] as const) for (const [port, [first, bits]] of Object.entries(ports_)) {
        const to = last(new RegExp(`m_maincpu->${isRead ? 'read' : 'write'}_${port}\\(\\)\\.set(?:_ioport\\("IN\\.(\\d+)"\\)|_constant\\((?<level>\\w+)\\)|\\(FUNC\\(\\w+::(?<does>\\w+)\\)\\)|\\(m_speaker, FUNC\\(speaker_sound_device::level_w\\)\\));`, 'g'));
        if (to || isRead && (low || rest)) joined.push({ reads: isRead, first, bits, port: to?.[1] === undefined ? null : Number(to[1]), does: to?.groups?.does ?? null, level: Number(to?.groups?.level ?? rest?.[port] ?? 0), ...(numbered !== undefined && !isRead ? { number: numbered + Object.keys(ports_).indexOf(port) } : {}) });
        const beside = last(new RegExp(`m_maincpu->write_${port}\\(\\)\\.append\\(m_speaker, FUNC\\(speaker_sound_device::level_w\\)\\)\\.bit\\((\\d+)\\);`, 'g'));
        if (beside && !isRead) joined.push({ reads: false, first: first + Number(beside[1]), bits: 1, port: null, does: null });
      }
      for (const { 0: all, 1: port, index: at } of configuration.matchAll(/m_maincpu->((?:read|write)_\w+)\(\)\.[^;]*;/g)) {
        // What is joined before the port's last `set` is joined no more.
        if (configuration.lastIndexOf(`m_maincpu->${port}().set`) > at) continue;
        if (!/FUNC\((\w+_state::\w+|speaker_sound_device::level_w)\)|set_ioport\("IN\.\d+"\)|set_constant/.test(all)) throw new Refused(`has ${port} joined to something else`);
      }
      if (line !== undefined) joined.push({ reads: true, first: line, bits: 1, port: null, does: null, level: 'line' });
      if (lines !== undefined) joined.push({ reads: true, first: lines, bits: 2, port: null, does: bodies.has('update_int') ? 'update_int' : null, level: 'lines' });
      if (joined.some((j) => j.does !== null && !bodies.has(j.does)) || !joined.some((j) => !j.reads && j.does !== null)) throw new Refused('has its functions in another class');
      const levels = /speaker_levels\[\d*\] =\s*\{([^}]*)\}/.exec(configuration)?.[1].split(',').map((v) => v.trim().split('/').map(Number).reduce((a, b) => a / b)) ?? null;
      const body = portsOf(ports);
      const contacts = keysOf(body, plain, low), { keys } = contacts;
      const stated = Number(last(/m_maincpu->set_clock\((\d+)\)/g)?.[1] ?? Number(chip[2]) * (chip[3] ? 1000 : 1));
      const clock = Math.max(stated, ...keys.map((k) => k.clock ?? 0)); // a switch may slow the chip down
      if (clock !== stated && root !== 'tms1000_game') throw new Refused('has a switch that changes the clock');
      const functions = new Functions(bodies);
      functions.beeper = /BEEP\(config, m_beeper, 2400\)/.test(configuration);
      const { board, idle } = boardOf(functions, joined, contacts, low, rest !== undefined, layoutOf(layoutText), levels, clock);
      const loads: Load[] = [];
      let region = '';
      const roms_ = new RegExp(`^#define rom_${name} rom_(\\w+)`, 'm').exec(driver)?.[1] ?? name; // the set whose ROMs these are
      const rows = (part(`ROM_START( ${roms_} )`, /ROM_END/) ?? '').matchAll(/ROM_REGION\w*\(\s*(\w+),\s*"([^"]*)"|ROM_CONTINUE\(\s*(\w+),\s*(\w+) *\)|(ROM_LOAD\w*|ROMX_LOAD|ROM_\w+)\(\s*(?:"([^"]*)",\s*(\w+),\s*(\w+),([^\n]*))?/g);
      for (const l of rows) {
        if (l[2]) { region = l[2]; continue; }
        if (l[3]) { const was = loads.at(-1)!, from = was[3] + was[4], bytes = value(l[4]); loads.push([was[0], was[1], value(l[3]), from, bytes]); roms[was[0]][1] = Math.max(roms[was[0]][1], from + bytes); continue; }
        const storage = { maincpu: 'rom', 'maincpu:mpla': 'micro', 'maincpu:opla': 'output', 'maincpu:opla_b': 'levels' }[region];
        if (!storage || !/^ROM_LOAD(16_BYTE)?$/.test(l[5])) throw new Refused(`has ${l[5]} in ${region}`);
        if (/NO_DUMP/.test(l[9])) { if (storage === 'output') continue; throw new Refused('has a ROM that nobody has read'); }
        const sha1 = /SHA1\((\w+)\)/.exec(l[9])![1], size = Number(l[8]);
        const known = roms.findIndex((r) => r[2] === sha1);
        loads.push([known >= 0 ? known : roms.push([l[6], size, sha1]) - 1, storage, Number(l[7]), 0, size]);
      }
      if (loads.length === 0) throw new Refused('has no ROM');
      if (tables && (!loads.some((l) => l[1] === 'micro') || !loads.some((l) => l[1] === 'output' || l[1] === 'levels'))) throw new Refused('has no table of its output pins');
      const bright = /set_bri_levels\(([^)]*)\)/.exec(configuration)?.[1].split(',').map(Number).at(-1) ?? 0.05;
      // What the COP400's configuration says besides: the clocks of an instruction, and what the pins of L are while the chip does not drive them.
      const divisor = last(/set_config\(COP400_CKI_DIVISOR_(\d+), \w+, false\)/g)?.[1];
      const more = divisor ? `DIVIDER = ${divisor}, FLOAT = ${Number(last(/read_l_tristate\(\)\.set_constant\((\w+)\)/g)?.[1] ?? 0)}, ` : /CLOCK\(config[^;]*PIC16C5x_RTCC/.test(configuration) ? 'CLKOUT = 1, ' : rest ? `IDLE = ${idle}, ` : '';
      data.push(['board', board]);
      sets.push({
        name, title: string(title), year, maker: string(maker), parent: parent === '0' ? null : parent,
        root: `${root}(MODEL = ${models[chip[1]]}, CLOCK = ${clock}, ${more}FULL = ${Math.round(bright * 1000)})`,
        wiring: Array.from({ length: 32 }, (_, i) => keys[i]?.control ?? CONTROL.none),
        names: ownNames(Object.fromEntries(keys.filter((k) => k.control !== null && isButton(k.control)).map((k) => [k.control, buttonName(k.name)]))), data: [data.length - 1], fill: {}, loads,
      });
      say(`${name}: ${board.length} bytes, ${keys.length} keys`);
    } catch (e) {
      if (!(e instanceof Refused)) throw new Error(`${name}: ${(e as Error).stack}`);
      say(`(${name}: ${e.message})`);
    }
  }
}
