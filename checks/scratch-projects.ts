// Writes Scratch projects (.sb3): https://en.scratch-wiki.info/wiki/Scratch_File_Format. A script is a list of blocks, the first
// one its hat. A block is the name of its kind and what its inputs hold: a number, a text, another block, or, for the branches of a
// block such as an if, a list of blocks. The names of fields, which hold a choice and not a value, begin with a $.

import { crc32, zip } from '../web/zip.ts';

export type Block = [kind: string, inputs?: Record<string, Value>];
export type Value = number | string | boolean | Block | Block[];
export type Script = Block[];
export type Costume = { name?: string; svg: string; x: number; y: number } | { name?: string; png: Uint8Array; x: number; y: number; double?: boolean };
export type Sound = { name: string; wav: Uint8Array };
export type Sprite = {
  name: string; x?: number; y?: number; size?: number; direction?: number; visible?: boolean; turns?: 'all around' | 'left-right' | "don't rotate"; draggable?: boolean;
  costumes: Costume[]; sounds?: Sound[]; variables?: Record<string, number | string>; lists?: Record<string, (number | string)[]>; scripts: Script[];
};
export type Monitor = Record<string, unknown>;

const isBlock = (v: Value): v is Block => Array.isArray(v) && typeof v[0] === 'string';
// The kinds of the values that a person types into an input, by the input's name: 4 a number, 9 a colour, 10 a text.
const TEXTS = new Set(['MESSAGE', 'STRING1', 'STRING2', 'STRING', 'LETTER', 'OPERAND1', 'OPERAND2', 'QUESTION', 'ITEM', 'VALUE']);
// Inputs that hold a menu: the kind of the menu's block and its field.
const MENUS: Record<string, [kind: string, field: string]> = {
  'looks_switchcostumeto COSTUME': ['looks_costume', 'COSTUME'], 'looks_switchbackdropto BACKDROP': ['looks_backdrops', 'BACKDROP'],
  'looks_switchbackdroptoandwait BACKDROP': ['looks_backdrops', 'BACKDROP'],
  'sound_play SOUND_MENU': ['sound_sounds_menu', 'SOUND_MENU'], 'sound_playuntildone SOUND_MENU': ['sound_sounds_menu', 'SOUND_MENU'],
  'motion_goto TO': ['motion_goto_menu', 'TO'], 'motion_glideto TO': ['motion_glideto_menu', 'TO'], 'motion_pointtowards TOWARDS': ['motion_pointtowards_menu', 'TOWARDS'],
  'sensing_touchingobject TOUCHINGOBJECTMENU': ['sensing_touchingobjectmenu', 'TOUCHINGOBJECTMENU'],
  'sensing_distanceto DISTANCETOMENU': ['sensing_distancetomenu', 'DISTANCETOMENU'], 'sensing_of OBJECT': ['sensing_of_object_menu', 'OBJECT'],
  'sensing_keypressed KEY_OPTION': ['sensing_keyoptions', 'KEY_OPTION'], 'control_create_clone_of CLONE_OPTION': ['control_create_clone_of_menu', 'CLONE_OPTION'],
  'pen_changePenColorParamBy COLOR_PARAM': ['pen_menu_colorParam', 'colorParam'], 'pen_setPenColorParamTo COLOR_PARAM': ['pen_menu_colorParam', 'colorParam'],
};

const hash = (b: Uint8Array): string => [0, 1, 2, 3].map((k) => crc32(Uint8Array.from([...b.subarray(0, 4096), b.length & 255, b.length >> 8 & 255, k])).toString(16).padStart(8, '0')).join('');

export function project(sprites: Sprite[], { monitors = [], tempo = 60 }: { monitors?: Monitor[]; tempo?: number } = {}): Uint8Array {
  const files = new Map<string, Uint8Array>();
  const keep = (bytes: Uint8Array, form: string) => {
    const id = hash(bytes);
    files.set(`${id}.${form}`, bytes);
    return { assetId: id, md5ext: `${id}.${form}`, dataFormat: form };
  };
  const messages: Record<string, string> = {};
  const targets = sprites.map((s, place) => {
    const blocks: Record<string, unknown> = {};
    let n = 0;
    const id = () => `${place}b${n++}`;
    const variable = (name: string, list: boolean): string => `${name in ((list ? s.lists : s.variables) ?? {}) ? place : 0}${list ? 'l' : 'v'}${name}`;
    const taken = new Map<string, string[]>();     // the names of what each block that the project makes is given
    const add = (block: Block, parent: string | null, top: boolean, next: string | null, me = id()): string => {
      const [kind, given = {}] = block;
      const b = { opcode: kind, next, parent, inputs: {} as Record<string, unknown>, fields: {} as Record<string, unknown>, shadow: false, topLevel: top, ...(top ? { x: 0, y: 0 } : {}), mutation: undefined as unknown };
      blocks[me] = b;
      if (kind === 'procedures_definition') {
        const p = id();
        const name = String(given.name);
        const args = name.split(' ').flatMap((w, i, all) => (w === '%s' || w === '%b' ? [all[i - 1]] : []));
        taken.set(name, args);
        b.inputs.custom_block = [1, p];
        blocks[p] = { opcode: 'procedures_prototype', next: null, parent: me, inputs: {}, fields: {}, shadow: true, topLevel: false, mutation: { tagName: 'mutation', children: [], proccode: name, argumentids: JSON.stringify(args.map((_, i) => `a${i}`)), argumentnames: JSON.stringify(args), argumentdefaults: JSON.stringify(args.map(() => '')), warp: String(given.warp === true) } };
        return me;
      }
      if (kind === 'procedures_call') {
        const name = String(given.name);
        const args = name.split(' ').filter((w) => w === '%s' || w === '%b');
        b.mutation = { tagName: 'mutation', children: [], proccode: name, argumentids: JSON.stringify(args.map((_, i) => `a${i}`)), warp: String(given.warp === true) };
        args.forEach((_, i) => { input(b, me, kind, `a${i}`, given[i]); });
        return me;
      }
      for (const [name, v] of Object.entries(given)) {
        if (name.startsWith('$')) {
          const f = name.slice(1);
          const w = String(v);
          b.fields[f] = f === 'VARIABLE' ? [w, variable(w, false)] : f === 'LIST' ? [w, variable(w, true)] : f === 'BROADCAST_OPTION' ? [w, message(w)] : [w, null];
        } else input(b, me, kind, name, v);
      }
      return me;
    };
    const message = (name: string): string => { messages[`m${name}`] = name; return `m${name}`; };
    const input = (b: { inputs: Record<string, unknown> }, me: string, kind: string, name: string, v: Value): void => {
      if (Array.isArray(v) && !isBlock(v)) {
        if (v.length) b.inputs[name] = [2, chain(v as Block[], me)];
      } else if (isBlock(v)) {
        if (v[0] === 'data_variable') b.inputs[name] = [3, [12, String(v[1]?.$VARIABLE), variable(String(v[1]?.$VARIABLE), false)], [10, '']];
        else b.inputs[name] = [2, add(v, me, false, null)];
      } else if (name === 'BROADCAST_INPUT') b.inputs[name] = [1, [11, String(v), message(String(v))]];
      else if (MENUS[`${kind} ${name}`]) {
        const [menu, field] = MENUS[`${kind} ${name}`];
        const m = id();
        blocks[m] = { opcode: menu, next: null, parent: me, inputs: {}, fields: { [field]: [String(v), null] }, shadow: true, topLevel: false };
        b.inputs[name] = [1, m];
      } else b.inputs[name] = [1, [typeof v === 'string' && v.startsWith('#') && name.startsWith('COLOR') ? 9 : TEXTS.has(name) || name.length === 2 ? 10 : 4, String(v)]];
    };
    const chain = (list: Block[], parent: string | null, top = false): string => {
      const ids = list.map(() => id());
      list.forEach((b, i) => add(b, i ? ids[i - 1] : parent, top && i === 0, ids[i + 1] ?? null, ids[i]));
      return ids[0];
    };
    for (const script of s.scripts) chain(script, null, true);
    return {
      isStage: place === 0, name: place === 0 ? 'Stage' : s.name,
      variables: Object.fromEntries(Object.entries(s.variables ?? {}).map(([k, v]) => [`${place}v${k}`, [k, v]])),
      lists: Object.fromEntries(Object.entries(s.lists ?? {}).map(([k, v]) => [`${place}l${k}`, [k, v]])),
      broadcasts: {} as Record<string, string>, blocks, comments: {}, currentCostume: 0,
      costumes: s.costumes.map((c, i) => ({
        name: c.name ?? `costume${i + 1}`, bitmapResolution: 'png' in c && c.double ? 2 : 1, ...('svg' in c ? keep(new TextEncoder().encode(c.svg), 'svg') : keep(c.png, 'png')),
        rotationCenterX: c.x, rotationCenterY: c.y,
      })),
      sounds: (s.sounds ?? []).map((o) => {
        const d = new DataView(o.wav.buffer, o.wav.byteOffset);
        return { name: o.name, ...keep(o.wav, 'wav'), format: '', rate: d.getUint32(24, true), sampleCount: (o.wav.length - 44) / d.getUint16(32, true) };
      }),
      volume: 100, layerOrder: place,
      ...(place === 0 ? { tempo, videoTransparency: 50, videoState: 'on', textToSpeechLanguage: null }
        : { visible: s.visible ?? true, x: s.x ?? 0, y: s.y ?? 0, size: s.size ?? 100, direction: s.direction ?? 90, draggable: s.draggable ?? false, rotationStyle: s.turns ?? 'all around' }),
    };
  });
  targets[0].broadcasts = messages;
  const json = { targets, monitors, extensions: ['pen'], meta: { semver: '3.0.0', vm: '4.8.115', agent: '' } };
  return zip([{ name: 'project.json', bytes: new TextEncoder().encode(JSON.stringify(json)) }, ...[...files].map(([name, bytes]) => ({ name, bytes }))]);
}

// A sound: samples from -1 to 1 as a .wav file of 16 bits.
export function wav(samples: ArrayLike<number>, rate: number): Uint8Array {
  const b = new Uint8Array(44 + samples.length * 2);
  const d = new DataView(b.buffer);
  const word = (at: number, s: string) => b.set(new TextEncoder().encode(s), at);
  word(0, 'RIFF');
  d.setUint32(4, b.length - 8, true);
  word(8, 'WAVEfmt ');
  d.setUint32(16, 16, true);
  d.setUint16(20, 1, true);
  d.setUint16(22, 1, true);
  d.setUint32(24, rate, true);
  d.setUint32(28, rate * 2, true);
  d.setUint16(32, 2, true);
  d.setUint16(34, 16, true);
  word(36, 'data');
  d.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) d.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), true);
  return b;
}
