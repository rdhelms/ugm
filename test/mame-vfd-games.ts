// The tabletop and handheld games of MAME's hh_hmcs40.cpp, hh_ucom4.cpp and hh_tms1k.cpp (BSD-3-Clause) that are one chip, buttons, a sounder and a
// vacuum fluorescent display whose glass MAME has as a drawing, as data for machines/vfd-games: what each plate and grid, each contact
// and the sounder is wired to, read out of the text of the game's functions, and the films and lines over the glass, from its layout
// (src/mame/layout, CC0-1.0).
//
// A game's functions are run here (mame-handheld.ts) for many levels of the pins that the chip drives. From what they do follows the
// pin of each plate, grid and contact, and those of the sounder; a game where one of them is no single pin's is refused.

import { ALWAYS, boardOf, INVERTED, KEY, PLACES, setting, type Board, type Contact } from '../checks/vfd-games-board.ts';
import type { Coat } from '../web/glass.ts';
import type { GameSet, Glass, Load, Sets } from '../web/sets.ts';
import { string, value } from './c-text.ts';
import { nodeEnv } from './corpus.ts';
import { Functions, KEYS, layoutOf, portsOf, random, Refused, tokensOf, type State } from './mame-handheld.ts';
import { addSelectAGame } from './mame-select-a-game.ts';
import { gated, MAME_REVISION } from './mame.ts';

const [WIDTH, HEIGHT] = [960, 720]; // of the machine's picture, in dots

// The drivers: for each of a chip's names in MAME the component and MODEL, and the first pin of each port that it drives or reads.
type Driver = { path: string; base: string; root: string; models: Record<string, number>; port: (name: string) => { first: number; bits: number; number: number } };
const DRIVERS: Driver[] = [
  {
    path: 'src/mame/handheld/hh_hmcs40.cpp', base: 'hh_hmcs40_state', root: 'hmcs40_game', models: { HD38750: 0, HD38800: 1, HD38820: 2 },
    port: (name) => (name === 'd' ? { first: 32, bits: 16, number: 0 } : { first: 4 * Number(name.slice(2, -1)), bits: 4, number: Number(name.slice(2, -1)) }), // r<n>
  },
  {
    path: 'src/mame/handheld/hh_ucom4.cpp', base: 'hh_ucom4_state', root: 'ucom4_game', models: { NEC_D553: 0, NEC_D650: 0, NEC_D557L: 1, NEC_D552: 2 },
    port: (name) => ({ first: 4 * (name.charCodeAt(0) - 97), bits: 4, number: name.charCodeAt(0) - 97 }), // a to i, all from A on; those that it drives are numbered from C on
  },
  {
    path: 'src/mame/handheld/hh_tms1k.cpp', base: 'hh_tms1k_state', root: 'tms1000_tabletop_game', models: { TMS1070: 0, TMS1100: 1, TMS1370: 1, TMS1470: 2, TMS1670: 2 },
    port: (name) => ({ first: name === 'o' ? 16 : 0, bits: { k: 4, r: 16, o: 8 }[name]!, number: 0 }),
  },
];
const PINS = 48;
const CASES = 1500;

export async function vfdGames(say: (line: string) => void = () => {}): Promise<Sets> {
  const roms: Sets['roms'] = [], data: Sets['data'] = [], sets: GameSet[] = [];
  const place = (name: string, size: number, sha1: string): number => { const known = roms.findIndex((r) => r[2] === sha1); return known >= 0 ? known : roms.push([name, size, sha1]) - 1; };
  const file = (path: string): Promise<string> => nodeEnv.fetch(`https://raw.githubusercontent.com/mamedev/mame/${MAME_REVISION}/${path}`).then((b) => new TextDecoder().decode(b));
  const next = random(0x2545f491);
  const cases = Array.from({ length: CASES }, () => Array.from({ length: PINS }, (_, p) => (p % 2 === 0 ? next() >>> 9 : next() >>> 20) & 1));

  for (const driver of DRIVERS) {
    if ((await gated(driver.path)).text === null) throw new Error(`${driver.path} is not under the gate's licence`);
    const text = (await file(driver.path)).replace(/\/\*[^]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    for (const m of text.matchAll(/^SYST\(\s*([\w?]+),\s*(\w+),\s*(\w+),\s*\w+,\s*(\w+),\s*(\w+),\s*(\w+),\s*\w+,\s*("[^"]*"),\s*("[^"]*"),\s*([^)]*)\)/gm)) {
      const [, year, name, parent, configured, ports, cls, maker, title, flags] = m;
      try {
        if (/NOT_WORKING/.test(flags)) throw new Refused('does not work in MAME');
        // A class has the functions of the one that it is made from, and a configuration begins with another's where it names it.
        const classes = [cls];
        for (let c; (c = new RegExp(`class ${classes[0]} : public (\\w+)`).exec(text)?.[1]) && c !== driver.base;) classes.unshift(c);
        const configurationOf = (n: string): string => {
          const own = new RegExp(`^void \\w+::${n}\\(machine_config &config\\)\\s*\\{([^]*?)^\\}`, 'm').exec(text)![1];
          const from = /^\s*(\w+)\(config\);/.exec(own)?.[1];
          return (from ? configurationOf(from) : '') + own;
        };
        const configuration = configurationOf(configured);
        const last = (what: RegExp): RegExpMatchArray | undefined => [...configuration.matchAll(what)].at(-1);
        const chip = last(/(\w+)\(config, m_maincpu, (\d+)(_kHz_XTAL)?\);/g);
        if (!chip || !(chip[1] in driver.models)) throw new Refused('has another chip');
        const devices = [...configuration.matchAll(/(\w+)\(config[,.]/g)].map((d) => d[1]).filter((d) => !['PWM_DISPLAY', 'SPEAKER', 'SPEAKER_SOUND', 'SCREEN', chip[1]].includes(d));
        const bodies = new Map(classes.flatMap((c) => [...text.matchAll(new RegExp(`^(?:void|u8|u16) ${c}::(\\w+)\\(([^)]*)\\)\\s*\\{([^]*?)^\\}`, 'gm'))].map((f) => [f[1], { parameters: f[2].split(',').map((p) => p.trim().split(' ').at(-1)!), body: tokensOf(f[3]) }] as const)));
        // The circuit of two games that lets a sound die away is what the board's `loud` says.
        const decays = devices.join() === 'FILTER_VOLUME,TIMER' && new RegExp(`${cls}::speaker_decay_sim\\)\\s*\\{\\s*speaker_update\\(\\);\\s*m_speaker_volume /= 1\\.02;\\s*\\}`).test(text)
          && /TIMER\(config, "speaker_decay"\)\.configure_periodic\(FUNC\(\w+::speaker_decay_sim\), attotime::from_msec\(1\)\);/.test(configuration);
        if (devices.length > 0 && !decays) throw new Refused(`has ${devices.join(', ')}`);
        const functions = new Functions(bodies, decays);
        const levels = /speaker_levels\[\d*\] =\s*\{([^}]*)\}/.exec(configuration)?.[1].split(',').map((v) => v.trim().split('/').map(Number).reduce((a, b) => a / b)) ?? null;

        // The ports that the game's functions are joined to.
        const joined = [...configuration.matchAll(/m_maincpu->(read|write)_(r<\d>|\w)\(\)\.set(?:_ioport\("IN\.(\d+)"\)|\(FUNC\(\w+::(\w+)\)\));/g)].map((j) => ({ reads: j[1] === 'read', port: driver.port(j[2]), input: j[3] === undefined ? null : Number(j[3]), does: j[4] }));
        if (joined.length !== [...configuration.matchAll(/m_maincpu->/g)].length) throw new Refused('has a port that is joined in its own way');
        const drives = driver.root === 'ucom4_game' ? 8 : 0; // the first of the pins that the chip drives, which are numbered from 0 on
        const states = cases.map((pins): State => {
          const s: State = { vars: new Map(), levels, lamps: new Set(), speaker: 0, inputs: () => 0 };
          for (let k = 0; k < 2; k++) for (const { reads, port, does } of joined) {
            const given = Array.from({ length: port.bits }, (_, i) => pins[port.first - drives + i] << i).reduce((a, b) => a | b, 0);
            if (!reads) functions.call(does!, port.bits === 16 ? [given] : bodies.get(does!)!.parameters.length === 1 ? [given] : [port.number, given], s);
          }
          return s;
        });
        // The line that is the same in all the cases; `known` lines are tried first.
        const lineOf = (on: (k: number) => number, what: string): number => {
          const all = cases.map((_, k) => on(k));
          if (all.every((v) => v === 1)) return ALWAYS;
          if (all.every((v) => v === 0)) return ALWAYS | INVERTED;
          for (let p = 0; p < PINS; p++) {
            if (cases.every((c, k) => c[p] === all[k])) return p;
            if (cases.every((c, k) => c[p] !== all[k])) return p | INVERTED;
          }
          throw new Refused(`has ${what} that is no single line`);
        };
        const size = last(/PWM_DISPLAY\(config, m_display\)\.set_size\((\d+), (\d+)\);/g);
        if (!size || Number(size[1]) > 16 || Number(size[2]) > 32) throw new Refused('has no display, or a larger one');
        const bit = (k: number, name: string, n: number): number => ((states[k].vars.get(name) ?? 0) >>> n) & 1;
        const plates = Array.from({ length: Number(size[2]) }, (_, n) => lineOf((k) => bit(k, 'plates', n), `the plate ${n}`));
        const grids = Array.from({ length: Number(size[1]) }, (_, n) => lineOf((k) => bit(k, 'grids', n), `the grid ${n}`));
        const sounder: Board['sounder'] = [];
        if (states.some((s) => s.speaker !== 0)) {
          // Each pin's own level, from two cases that differ in it alone, and then all together.
          for (let p = 0; p < PINS; p++) {
            const heard = [0, 1].map((v) => {
              const s: State = { vars: new Map(), levels, lamps: new Set(), speaker: 0, inputs: () => 0 };
              for (const { reads, port, does } of joined) if (!reads) functions.call(does!, bodies.get(does!)!.parameters.length === 1 ? [p >= port.first - drives && p < port.first - drives + port.bits ? v << (p - port.first + drives) : 0] : [port.number, p >= port.first - drives && p < port.first - drives + port.bits ? v << (p - port.first + drives) : 0], s);
              return s.speaker;
            });
            if (heard[1] !== heard[0]) sounder.push({ line: p, level: heard[1] - heard[0] });
          }
          if (states.some((s, k) => Math.abs(sounder.reduce((sum, x) => sum + cases[k][x.line] * x.level, 0) - s.speaker) > 0.01)) throw new Refused('has a sounder that is no sum of lines');
        }
        const loud = decays ? lineOf((k) => { const s = states[k]; s.vars.set('m_speaker_volume', 0); functions.call('speaker_update', [], s); return s.vars.get('m_speaker_volume')!; }, 'the loudness') : ALWAYS;

        // The levels of the chip's inputs in a case, by their places, while `closed` is what a port of the game's has closed.
        const levelsOf = (k: number, port: number, closed: number): Map<number, number> => {
          const s: State = { ...states[k], vars: new Map(states[k].vars), inputs: (p) => (p === port ? closed : 0) };
          const out = new Map<number, number>();
          for (const { reads, port: at, input, does } of joined) {
            if (!reads) continue;
            const got = input === null ? functions.call(does!, bodies.get(does!)!.parameters.length === 1 && bodies.get(does!)!.parameters[0] !== '' ? [at.number] : [], s) : s.inputs(input);
            for (let i = 0; i < at.bits; i++) out.set(at.first + i, (got >>> i) & 1);
          }
          for (const f of ['update_int0', 'update_int1']) if (bodies.has(f)) functions.call(f, [], s);
          for (const n of [0, 1]) if (s.vars.has(`INT${n}`)) out.set(n ? PLACES.INT1 : PLACES.INT0, s.vars.get(`INT${n}`)!);
          return out;
        };
        const quiet = levelsOf(0, -1, 0);
        for (let k = 0; k < CASES; k += 50) for (const [p, v] of levelsOf(k, -1, 0)) if (quiet.get(p) !== v) throw new Refused('has an input that is no contact\'s');
        const idle = [...quiet].filter(([, v]) => v === 1).map(([p]) => p);
        const contacts: Contact[] = [];
        // What the bits of a port that something closes do: each is a contact with one line for each input.
        const close = (key: number, port: number, mask: number): void => {
          for (let b = 1; b <= mask; b *= 2) {
            if (!(mask & b)) continue;
            const got = cases.map((_, k) => levelsOf(k, port, b));
            for (const [p, was] of quiet) {
              const line = lineOf((k) => got[k].get(p)! ^ was, `the contact IN.${port}, ${b}`);
              if (line !== (ALWAYS | INVERTED)) contacts.push({ key, line, place: p });
            }
          }
        };
        const switches: { name: string; values: number[]; first: number }[] = [];
        const inputs = portsOf(text, ports);
        const later: (() => void)[] = [];
        for (const [tag, port] of inputs) {
          const at = tag === 'FAKE' ? -2 : Number(/^IN\.(\d+)$/.exec(tag)?.[1] ?? NaN);
          if (Number.isNaN(at)) throw new Refused(`has the inputs ${tag}`);
          for (const c of port.matchAll(/PORT_CONFNAME\( *(\w+), *(\w+), *([^\n]*?) *\)([^\n]*)((?:\s*PORT_CONFSETTING[^\n]*)*)/g)) {
            const [first, label] = [value(c[2]), /"([^"]*)"|DEF_STR\( (\w+)/.exec(c[3])!];
            const values = [...c[5].matchAll(/PORT_CONFSETTING\( *(\w+)/g)].map((v) => value(v[1]));
            if (label[1] === 'Factory Test') { if (first !== 0) throw new Refused('is made to be tested'); continue; }
            const n = switches.push({ name: label[1] ?? label[2], values, first: values.indexOf(first) }) - 1;
            if (n > 1 || values.length > 8) throw new Refused('has more switches than a board');
            values.forEach((v, i) => { if (v !== 0 && at >= 0) later.push(() => close(setting(n, i), at, v)); });
            // A switch that changes plates.
            const own = /PORT_CHANGED_MEMBER\(DEVICE_SELF, \w+, (\w+), /.exec(c[4])?.[1];
            if (own === undefined) continue;
            const changed = new RegExp(`INPUT_CHANGED_MEMBER\\(\\w+::${own}\\)\\s*\\{([^]*?)^\\}`, 'm').exec(text);
            if (!changed) throw new Refused(`has a switch that does ${own}`);
            bodies.set(own, { parameters: ['newval'], body: tokensOf(changed[1]) });
            const seen = values.map((v) => { const s: State = { vars: new Map(), levels, lamps: new Set(), speaker: 0, inputs: () => 0 }; functions.call(own, [v], s); return s.vars.get('plates') ?? 0; });
            for (let p = 0; p < 32; p++) {
              const on = seen.flatMap((v, i) => ((v >>> p) & 1 ? [i] : []));
              if (on.length === 1 && plates[p] === (ALWAYS | INVERTED)) plates[p] = KEY | setting(n, on[0]);
              else if (on.length > 0) throw new Refused('has a switch that does more than to light plates');
            }
          }
          for (const b of port.matchAll(/PORT_BIT\( *(\w+), *(\w+), *IPT_(\w+) *\)([^\n]*)/g)) {
            const [mask, type, rest] = [value(b[1]), b[3], b[4]];
            if (type === 'UNUSED') continue;
            if (type === 'CUSTOM') {
              const c = /PORT_CONDITION\("(IN\.\d+|FAKE)", *(\w+), *EQUALS, *(\w+)\)/.exec(rest);
              if (!c) throw new Refused('has a contact of its own kind');
              const [what, is] = [value(c[2]), value(c[3])];
              if (c[1] === 'FAKE') later.push(() => { const n = switches.length - 1; switches[n].values.forEach((v, i) => { if ((v & what) === is) close(setting(n, i), at, mask); }); });
              else {
                // Closed while none of some other contacts is: those open it.
                if (is !== 0 || c[1] !== tag) throw new Refused('has a contact with another condition');
                later.push(() => {
                  const from = contacts.length;
                  close(0, at, mask);
                  const made = contacts.splice(from);
                  if (made.some((x) => x.line !== ALWAYS)) throw new Refused('has a contact with a condition and a line');
                  for (const x of made) {
                    idle.push(x.place);
                    for (const o of port.matchAll(/PORT_BIT\( *(\w+), *IP_ACTIVE_HIGH, *IPT_(\w+) *\)/g)) if (value(o[1]) & what) contacts.push({ ...x, key: KEYS[o[2]] });
                  }
                });
              }
              continue;
            }
            if (b[2] !== 'IP_ACTIVE_HIGH' || !(type in KEYS)) throw new Refused(`has an input ${type}`);
            const key = KEYS[type] + (/PORT_PLAYER\(2\)|PORT_COCKTAIL/.test(rest) ? 16 : 0);
            const changes = /PORT_CHANGED_MEMBER\(DEVICE_SELF, \w+, (\w+), (\d+)\)/.exec(rest);
            if (changes?.[1] === 'single_interrupt_line') contacts.push({ key, line: ALWAYS, place: changes[2] === '0' ? PLACES.INT0 : PLACES.INT1 });
            else if (changes && !(changes[1] === 'input_changed' && new RegExp(`DECLARE_INPUT_CHANGED_MEMBER\\(input_changed\\) \\{ update_int[01]\\(\\); \\}`).test(new RegExp(`class ${cls} [^]*?^\\};`, 'm').exec(text)![0]))) throw new Refused(`has a button that does ${changes[1]}`);
            later.push(() => close(key, at, mask));
          }
        }
        for (const f of later) f();
        const seen = new Set<string>();
        const board = boardOf({
          plates, grids, idle, switches: switches.map((s) => ({ settings: s.values.length, first: s.first })), loud, sounder,
          contacts: contacts.filter((c) => { const id = Object.values(c).join(); return !seen.has(id) && seen.add(id); }),
        });

        const loads: Load[] = [];
        let region = '', drawing = -1;
        for (const l of new RegExp(`ROM_START\\( ${name} \\)([^]*?)ROM_END`).exec(text)![1].matchAll(/ROM_REGION\(\s*\w+,\s*"([^"]*)"|ROM_CONTINUE\(\s*(\w+),\s*(\w+) *\)|(ROM_\w+)\(\s*"([^"]*)",\s*(\w+),\s*(\w+),([^\n]*)/g)) {
          if (l[1]) { region = l[1]; continue; }
          if (l[2]) { const was = loads.at(-1)!; loads.push([was[0], 'rom', value(l[2]), was[3] + was[4], value(l[3]), 1, 0, 0]); continue; }
          const sha1 = /SHA1\((\w+)\)/.exec(l[8])?.[1];
          if (l[4] !== 'ROM_LOAD' || sha1 === undefined) throw new Refused(`has ${l[5]}, which nobody has read`);
          const bytes = value(l[7]);
          const storage = { maincpu: 'rom', 'maincpu:mpla': 'micro', 'maincpu:opla': 'output' }[region];
          if (storage) loads.push([place(l[5], 0, sha1), storage, value(l[6]), 0, bytes, 1, 0, 0]);
          else if (region === 'screen') drawing = place(l[5], bytes, sha1);
          else throw new Refused(`has ${l[5]} in ${region}`);
        }
        for (const l of loads) roms[l[0]][1] = Math.max(roms[l[0]][1], l[3] + l[4]);
        const shape = last(/screen(?:\.|->)set_size\((\d+), (\d+)\);/g);
        if (drawing < 0 || !shape) throw new Refused('has no drawing of its display');
        const [w, h] = [Number(shape[1]), Number(shape[2])];
        const scale = Math.min(WIDTH / w, HEIGHT / h);
        const [columns, rows] = [Math.floor(w * scale), Math.floor(h * scale)];

        // The films and the lines over the display. Words, discs and what is beside the display are left out.
        const coats: Coat[] = [];
        const layoutName = last(/set_default_layout\(layout_(\w+)\)/g)?.[1];
        if (layoutName) {
          const layoutText = await file(`src/mame/layout/${layoutName}.lay`);
          if (!/^license:CC0-1\.0$/m.test(layoutText)) throw new Refused(`${layoutName}.lay does not state CC0-1.0`);
          const { shapes, screen } = layoutOf(layoutText, [w, h]);
          if (!screen) throw new Refused('has a layout without its display');
          for (const s of shapes) {
            if (s.kind !== 'rectangle') continue;
            const [left, right] = [s.x, s.x + s.w].map((x) => Math.round(Math.min(1, Math.max(0, (x - screen.x) / screen.w)) * columns));
            const [top, bottom] = [s.y, s.y + s.h].map((y) => Math.round(Math.min(1, Math.max(0, (y - screen.y) / screen.h)) * rows));
            const outside = s.x + s.w <= screen.x || s.x >= screen.x + screen.w || s.y + s.h <= screen.y || s.y >= screen.y + screen.h;
            if (!outside) coats.push({ red: s.colour[0], green: s.colour[1], blue: s.colour[2], covers: !s.film, x: Math.min(left, columns - 1), y: Math.min(top, rows - 1), width: Math.max(1, right - left), height: Math.max(1, bottom - top) });
          }
        }
        const bright = Number(/set_bri_levels\(([\d.]+)/.exec(configuration)?.[1] ?? 0.01);
        const clock = Number(chip[2]) * (chip[3] ? 1000 : 1);
        const wired = data.findIndex((d) => d[1].join() === board.join());
        const glass: Glass = { columns, rows, number: [32, 1, 0], drawings: [[drawing, 0, 0, columns, rows]], coats };
        sets.push({
          name, title: string(title), year, maker: string(maker), parent: parent === '0' ? null : parent, root: `${driver.root}(MODEL = ${driver.models[chip[1]]}, CLOCK = ${clock}${bright === 0.01 ? '' : `, FULL = ${Math.round(4000 * bright)}`})`,
          wiring: [], names: {}, data: [wired >= 0 ? wired : data.push(['board', [...board]]) - 1], fill: {}, loads, glass,
        });
        say(`${name}: ${board.length} bytes, ${switches.map((s) => `${s.name} ${s.values.length}`).join(', ')}, ${coats.length} coats, plates ${plates.join(' ')}, grids ${grids.join(' ')}, sound ${sounder.map((s) => `${s.line}:${s.level}`).join(' ')}, loud ${loud}, idle ${idle.join(' ')}`);
      } catch (e) {
        if (!(e instanceof Refused)) throw new Error(`${name}: ${(e as Error).stack}`);
        say(`(${name}: ${e.message})`);
      }
    }
  }
  // A ROM that only a refused game has is not listed.
  const used = [...new Set(sets.flatMap((s) => [...s.loads, ...s.glass!.drawings].map((l) => l[0])))].sort((a, b) => a - b);
  for (const s of sets) {
    s.loads = s.loads.map(([rom, ...rest]) => [used.indexOf(rom), ...rest]);
    s.glass!.drawings = s.glass!.drawings.map(([rom, ...rest]) => [used.indexOf(rom), ...rest]);
  }
  const all: Sets = { machine: 'vfd-games', wiring: null, glass: 'glass', roms: used.map((r) => roms[r]), data, sets };
  await addSelectAGame(all);
  return all;
}
