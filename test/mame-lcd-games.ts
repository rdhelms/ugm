// The handheld games of MAME's hh_sm510.cpp (BSD-3-Clause) that are one of Sharp's chips, buttons, a sounder and a display whose
// glass MAME has as a drawing, as data for machines/lcd-games: how the buttons and the sounder are wired, and where the drawings
// go, read out of the text of the driver. A game with more than those is refused.

import { BOARD_SIZE, PLACES, type Contact, boardOf } from '../checks/lcd-games-board.ts';
import type { GameSet, Glass, Load, Sets } from '../web/sets.ts';
import { string, value } from './c-text.ts';
import { nodeEnv } from './corpus.ts';
import { KEYS, portsOf, Refused } from './mame-handheld.ts';
import { gated, MAME_REVISION } from './mame.ts';

const DRIVER = 'src/mame/handheld/hh_sm510.cpp';
const [WIDTH, HEIGHT, GAP] = [960, 720, 12]; // of the machine's picture, and between two displays, in dots
const WHITE = { red: 179, green: 181, blue: 184 }; // what white in a drawing is on such a glass, which has no light behind it; as MAME's layouts for such displays (CC0-1.0) have it

export async function lcdGames(say: (line: string) => void = () => {}): Promise<Sets> {
  if ((await gated(DRIVER)).text === null) throw new Error(`${DRIVER} is not under the gate's licence`);
  const driver = new TextDecoder().decode(await nodeEnv.fetch(`https://raw.githubusercontent.com/mamedev/mame/${MAME_REVISION}/${DRIVER}`));
  const text = driver.replace(/\/\*[^]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  const roms: Sets['roms'] = [], data: Sets['data'] = [], sets: GameSet[] = [];
  const place = (name: string, size: number, sha1: string): number => { const known = roms.findIndex((r) => r[2] === sha1); return known >= 0 ? known : roms.push([name, size, sha1]) - 1; };

  // The functions of the configuration that a game's own calls, and all of their text.
  const configurationOf = (cls: string, name: string): { own: string; calls: [string, number[]][] } => {
    const own = new RegExp(`void ${cls}::${name}\\(machine_config &config\\)\\s*\\{([^]*?)^\\}`, 'm').exec(text)?.[1];
    if (own === undefined) throw new Refused(`has its configuration in another class than ${cls}`);
    return { own, calls: [...own.matchAll(/(\w+)\(config(?:, ([\d\s,/]*))?\);/g)].map((m) => [m[1], (m[2] ?? '').split(',').filter((v) => v.trim() !== '').map((v) => v.split('/').map(Number).reduce((a, b) => a / b))]) };
  };

  for (const m of text.matchAll(/^SYST\(\s*([\w?]+),\s*(\w+),\s*(\w+),\s*\w+,\s*(\w+),\s*(\w+),\s*(\w+),\s*\w+,\s*("[^"]*"),\s*("[^"]*"),\s*([^)]*)\)/gm)) {
    const [, year, name, parent, configured, ports, cls, maker, title, flags] = m;
    try {
      const { own, calls } = configurationOf(cls, configured);
      const body = new RegExp(`class ${cls} : public (\\w+)([^]*?)^\\};`, 'm').exec(text)!;
      if (calls.length !== 1) throw new Refused(`has ${calls.map((c) => c[0]).join(', ') || 'no preset'} in its configuration`);
      const [preset, sizes] = calls[0];
      const kind = /^(?:(sm5a|kb1013vk12|sm510|sm511|sm512)_(common|dualv|dualh|tiger|tiger1bit|tiger2bit))$/.exec(preset);
      if (!kind || /NOT_WORKING/.test(flags) || body[1] !== 'hh_sm510_state') throw new Refused(`is not one of the plain games (${preset})`);
      // What the configuration does besides the preset.
      const more = own.replace(/\w+\(config[^;]*;/, '').replace(/\s+/g, ' ').trim();
      const second = /^m_maincpu->write_r\(\)\.set\(FUNC\(\w+::piezo_r2_w\)\);$/.test(more);
      const lamp = /^m_maincpu->write_r\(\)\.append\(FUNC\(\w+::led_w\)\);$/.test(more); // a lamp behind the display, which the machine does not have
      if (more !== '' && !second && !lamp) throw new Refused(`has "${more}"`);
      const tied = /input_w\(u8 data\) override/.test(body[2]);
      if (tied && !new RegExp(`void ${cls}::input_w\\(u8 data\\)\\s*\\{\\s*hh_sm510_state::input_w\\(\\(data & 0x1f\\) \\| \\(data >> 1 & 0x10\\)\\);\\s*\\}`).test(text)) throw new Refused('selects its columns in its own way');

      const [chip, way] = [kind[1], kind[2]];
      const model = { sm510: 0, sm511: 1, sm512: 2, sm5a: 3, kb1013vk12: 3 }[chip]!;
      const inputs = portsOf(text, ports);
      const columns = [...inputs.keys()].filter((k) => k.startsWith('IN.')).length;
      const contacts: Contact[] = [];
      let idle = 3;
      for (const [tag, port] of inputs) {
        const from = tag.startsWith('IN.') ? 4 * Number(tag.slice(3)) : { BA: PLACES.BA, B: PLACES.B, ACL: PLACES.ACL }[tag];
        if (from === undefined) throw new Refused(`has the inputs ${tag}`);
        // Of the bits that a later line names again, the later counts.
        const bits = new Map<number, { key: number | null; high: boolean }>();
        for (const b of port.matchAll(/PORT_BIT\(\s*(\w+),\s*(\w+),\s*IPT_(\w+)\s*\)([^\n]*)|PORT_CONFNAME\(\s*(\w+),\s*(\w+),/g)) {
          const [mask, type] = [value(b[1] ?? b[5]), b[3] ?? 'UNUSED'];
          const high = b[5] ? (value(b[6]) & mask) !== 0 : b[2] === 'IP_ACTIVE_LOW';
          const key = type === 'UNUSED' ? null : KEYS[type];
          if (key === undefined) throw new Refused(`has an input ${type}`);
          const player = /PORT_PLAYER\((\d)\)/.exec(b[4] ?? '')?.[1] === '2' ? 16 : 0;
          for (let k = 0; k < 8; k++) if ((mask >> k) & 1) bits.set(k, { key: key === null ? null : key + player, high });
        }
        for (const [k, { key, high }] of bits) {
          if (from < 36 ? high || k > 3 : k > 0) throw new Refused(`has an input of its own kind in ${tag}`);
          if (key !== null) contacts.push({ place: from + k, key });
          if (from === PLACES.BA || from === PLACES.B) idle = high ? idle | (1 << (from - 36)) : idle & ~(1 << (from - 36));
        }
      }
      const types = new Map<number, string>();
      for (const [, type, rest] of [...inputs.values()].join('\n').matchAll(/IPT_(\w+) \)([^\n]*)/g)) {
        if (!(type in KEYS)) continue;
        const key = KEYS[type] + (/PLAYER\(2\)/.test(rest) ? 16 : 0);
        if ((types.get(key) ?? type) !== type) throw new Refused(`has ${type} and ${types.get(key)}, which are one key here`);
        types.set(key, type);
      }
      const board = boardOf({
        direct: model !== 0 || way === 'tiger', columnsInR: model === 3, sounder: way === 'tiger2bit' ? 'both' : second ? 'R2' : 'R1', tied,
        fixed: /inp_fixed_last\(\)/.test(body[2]) ? columns - 1 : null, idle, contacts,
      });

      const loads: Load[] = [], drawings = new Map<string, number>();
      let region = '';
      for (const l of new RegExp(`ROM_START\\( ${name} \\)([^]*?)ROM_END`).exec(text)![1].matchAll(/ROM_REGION\(\s*\w+,\s*"([^"]*)"|(ROM_\w+)\(\s*"([^"]*)",\s*(\w+),\s*(\w+),([^\n]*)/g)) {
        if (l[1]) { region = l[1]; continue; }
        const sha1 = /SHA1\((\w+)\)/.exec(l[6])?.[1], size = value(l[5]);
        if (l[2] !== 'ROM_LOAD' || sha1 === undefined) throw new Refused(`has ${l[3]}, which nobody has read`);
        const rom = place(l[3], size, sha1);
        const storage = { maincpu: 'rom', 'maincpu:melody': 'melody' }[region];
        if (storage) loads.push([rom, storage, value(l[4]), 0, size, 1, 0, 0]);
        else if (/^screen/.test(region)) drawings.set(region, rom);
        else throw new Refused(`has ${l[3]} in ${region}`);
      }
      if (loads.some((l) => l[1] === 'melody') !== (model === 1 || model === 2)) throw new Refused('has no melody');
      const tags = { dualv: ['screen_top', 'screen_bottom'], dualh: ['screen_left', 'screen_right'] }[way as 'dualv'] ?? ['screen'];
      if (drawings.size !== tags.length || tags.some((t) => !drawings.has(t)) || sizes.length !== 2 * tags.length) throw new Refused('has other displays');
      const [across, down] = [way === 'dualh', way === 'dualv'];
      const of = (k: 0 | 1): number[] => tags.map((_, i) => sizes[2 * i + k]);
      const sum = (v: number[], added: boolean): number => (added ? v.reduce((a, b) => a + b) : Math.max(...v));
      const scale = Math.min((WIDTH - (across ? GAP : 0)) / sum(of(0), across), (HEIGHT - (down ? GAP : 0)) / sum(of(1), down));
      let [x, y] = [0, 0];
      const placed = tags.map((t, i): Glass['drawings'][0] => {
        const [w, h] = [Math.floor(sizes[2 * i] * scale), Math.floor(sizes[2 * i + 1] * scale)];
        const at: Glass['drawings'][0] = [drawings.get(t)!, x, y, w, h];
        if (across) x += w + GAP;
        if (down) y += h + GAP;
        return at;
      });
      const wired = data.findIndex((d) => d[1].join() === board.join());
      const [wide, high] = [Math.max(...placed.map((d) => d[1] + d[3])), Math.max(...placed.map((d) => d[2] + d[4]))];
      sets.push({
        name, title: string(title), year, maker: string(maker), parent: parent === '0' ? null : parent, root: `lcd_game(MODEL = ${model})`, wiring: [], names: {},
        data: [wired >= 0 ? wired : data.push(['board', [...board]]) - 1], fill: {}, loads,
        glass: { columns: wide, rows: high, number: model === 3 ? [16, 2, 1] : [4, 16, 1], drawings: placed, coats: [{ ...WHITE, covers: false, x: 0, y: 0, width: wide, height: high }] },
      });
      say(`${name}: ${contacts.length} contacts`);
    } catch (e) {
      if (!(e instanceof Refused)) throw new Error(`${name}: ${(e as Error).stack}`);
      say(`(${name}: ${e.message})`);
    }
  }
  if (data.some((d) => d[1].length > BOARD_SIZE)) throw new Error('a board is too long');
  // A ROM that only a refused game has is not listed.
  const used = [...new Set(sets.flatMap((s) => [...s.loads, ...s.glass!.drawings].map((l) => l[0])))].sort((a, b) => a - b);
  const now = (rom: number): number => used.indexOf(rom);
  for (const s of sets) {
    s.loads = s.loads.map(([rom, ...rest]) => [now(rom), ...rest]);
    s.glass!.drawings = s.glass!.drawings.map(([rom, ...rest]) => [now(rom), ...rest]);
  }
  return { machine: 'lcd-games', wiring: null, glass: 'glass', roms: used.map((r) => roms[r]), data, sets };
}
