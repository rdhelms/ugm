// Makes Scratch projects at random, always the same ones for the same number: sprites whose scripts use the blocks of Scratch in
// ways that a person would hardly think of. Each is run on Scratch's own program and on UGM, and what the two do is compared
// (scratch-recorded.ts).

import { png } from './scratch-pictures.ts';
import { project, type Block, type Costume, type Script, type Sprite, type Value } from './scratch-projects.ts';

// What a person does while a project runs, by the frame before which it happens: the mouse in whole dots of the stage from its upper
// left corner, and keys as browsers name them.
export type Deed = { frame: number; mouse?: [x: number, y: number, down: boolean]; key?: [name: string, down: boolean] };

const picture = (inside: string, w: number, h: number) =>
  `<svg version="1.1" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg">${inside}</svg>`;
// Their edges lie between dots, because browsers do not agree on how much of a dot a slanted edge covers.
const COSTUMES: Costume[] = [
  { name: 'cross', svg: picture('<path d="M16 2H44V16H58V44H44V58H16V44H2V16H16Z" fill="#ff8a3d"/><rect x="20" y="10" width="12" height="16" fill="#2040c0"/>', 60, 60), x: 30, y: 30 },
  { name: 'corner', svg: picture('<path d="M0 0H60V20H20V50H0Z" fill="#30a050"/>', 60, 50), x: 10, y: 40 },
  { name: 'tile', png: png(48, 32, (x, y) => (x < 4 || y < 4 ? [20, 40, 120, 255] : x + y > 60 ? [0, 0, 0, 0] : ((x >> 3) + (y >> 3)) & 1 ? [240, 80, 60, 255] : [250, 230, 90, 255])), x: 24, y: 16, double: true },
  { name: '3', svg: picture('<rect width="24" height="70" fill="#8040a0"/>', 24, 70), x: 12, y: 35 },
];
const BACKDROPS: Costume[] = [
  { name: 'sky', svg: picture('<rect width="480" height="360" fill="#a8d8ff"/><rect y="250" width="480" height="110" fill="#7bc86c"/>', 480, 360), x: 240, y: 180 },
  { name: 'night', svg: picture('<rect width="480" height="360" fill="#202040"/><rect x="300" y="40" width="60" height="60" fill="#ffd84d"/>', 480, 360), x: 240, y: 180 },
];

// 'values': one script that computes values and keeps each in a list. 'steps': one script whose every step is followed by a look at the
// sprite. 'all': several sprites whose scripts run side by side, and what a person does.
export type Kind = 'values' | 'steps' | 'all';

export function randomProject(kind: Kind, seed: number): { bytes: Uint8Array; deeds: Deed[]; sprites: Sprite[] } {
  let state = seed * 2654435761 >>> 0;
  const below = (n: number): number => {
    state = state + 0x6D2B79F5 >>> 0;
    let t = Math.imul(state ^ state >>> 15, 1 | state);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) % n;
  };
  const one = <T>(from: readonly T[]): T => from[below(from.length)];
  const often = (part: number) => below(100) < part;

  const NUMBERS: Value[] = [0, 1, 2, 3, 5, 10, -1, -7, 45, 90, 100, 0.5, -0.25, 3.7, 1e21, 1e-7, '', ' 12 ', '0x1F', '-0', '1e3', 'Infinity', '-Infinity', 'abc', '007', '.5', '5.', 'NaN', 'true', '1,5'];
  const TEXTS: Value[] = ['', ' ', 'a', 'Apple', 'apple', 'aPPle pie', '10', '9', '010', 'true', 'false', 'é', '日本', '😀b', '-', 'last', 'Infinity', '1e2', '0'];
  const SMALL: Value[] = [0, 1, 2, 3, 4, 7, 10, 15, 20, -5, -12, 33.3];
  let locals: string[] = [];
  const sprites_n = 3;
  const names = ['Ann', 'Bob', '12'];
  const variables = ['v', 'w', 'mine'];
  const lists = ['l', 'own'];

  const small = (deep = 0): Value => (deep > 1 || often(60) ? one(SMALL) : number(deep + 1));
  // The last digit of a logarithm (ln and log) differs from one browser to another, so they are not here.
  function number(deep = 0): Value {
    if (deep > 2) return often(70) ? one(NUMBERS) : ['data_variable', { $VARIABLE: one(variables) }];
    switch (below(17)) {
      case 0: case 1: return one(NUMBERS);
      case 2: case 3: return ['data_variable', { $VARIABLE: one(variables) }];
      case 4: case 5: return [one(['operator_add', 'operator_subtract', 'operator_multiply', 'operator_divide', 'operator_mod']), { NUM1: number(deep + 1), NUM2: number(deep + 1) }];
      case 6: return ['operator_round', { NUM: number(deep + 1) }];
      case 7: return ['operator_mathop', { $OPERATOR: one(['abs', 'floor', 'ceiling', 'sqrt', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'e ^', '10 ^']), NUM: number(deep + 1) }];
      case 8: return ['operator_random', { FROM: number(deep + 1), TO: number(deep + 1) }];
      case 9: return ['operator_length', { STRING: text(deep + 1) }];
      case 10: return ['data_lengthoflist', { $LIST: one(lists) }];
      case 11: return ['data_itemnumoflist', { $LIST: one(lists), ITEM: any(deep + 1) }];
      case 12: return [one(['motion_xposition', 'motion_yposition', 'motion_direction', 'looks_size', 'sound_volume'])];
      case 13: return ['data_itemoflist', { $LIST: one(lists), INDEX: index(deep + 1) }];
      case 14: return ['sensing_of', { $PROPERTY: one(['x position', 'y position', 'direction', 'costume #', 'size', 'volume', 'v', 'mine', 'backdrop #']), OBJECT: one([...names, '_stage_']) }];
      case 15: return ['sensing_distanceto', { DISTANCETOMENU: one([...names, '_mouse_']) }];
      default: return [one(['sensing_mousex', 'sensing_mousey'])];
    }
  }
  function text(deep = 0): Value {
    if (deep > 2) return one(TEXTS);
    switch (below(8)) {
      case 0: case 1: return one(TEXTS);
      case 2: return ['operator_join', { STRING1: any(deep + 1), STRING2: any(deep + 1) }];
      case 3: return ['operator_letter_of', { LETTER: number(deep + 1), STRING: any(deep + 1) }];
      case 4: return ['data_itemoflist', { $LIST: one(lists), INDEX: index(deep + 1) }];
      case 5: return [one(['looks_costumenumbername', 'looks_backdropnumbername']), { $NUMBER_NAME: one(['number', 'name']) }];
      case 6: return ['data_listcontents', { $LIST: one(lists) }];
      default: return ['data_variable', { $VARIABLE: one(variables) }];
    }
  }
  function index(deep: number): Value { return often(75) ? one<Value>([1, 2, 3, 'last', 'random', 0, 1.9, -1, 'all', 'x', '2']) : number(deep); }
  function any(deep = 0): Value {
    if (locals.length && often(20)) return ['argument_reporter_string_number', { $VALUE: one(locals) }];
    return often(45) ? number(deep) : often(75) ? text(deep) : truth(deep);
  }
  function truth(deep = 0): Block {
    if (deep > 2) return ['operator_equals', { OPERAND1: one(TEXTS), OPERAND2: one(NUMBERS) }];
    switch (below(10)) {
      case 0: case 1: case 2: return [one(['operator_equals', 'operator_lt', 'operator_gt']), { OPERAND1: any(deep + 1), OPERAND2: any(deep + 1) }];
      case 3: return [one(['operator_and', 'operator_or']), { OPERAND1: truth(deep + 1), OPERAND2: truth(deep + 1) }];
      case 4: return ['operator_not', { OPERAND: truth(deep + 1) }];
      case 5: return ['operator_contains', { STRING1: any(deep + 1), STRING2: any(deep + 1) }];
      case 6: return ['data_listcontainsitem', { $LIST: one(lists), ITEM: any(deep + 1) }];
      case 7: return ['sensing_touchingobject', { TOUCHINGOBJECTMENU: one([...names, '_edge_', '_mouse_']) }];
      case 8: return ['sensing_keypressed', { KEY_OPTION: one(['space', 'a', 'any', 'left arrow', '1']) }];
      default: return ['sensing_mousedown'];
    }
  }

  const PLACES: Value[] = [-250, -200, -120, -60, -20, 0, 15, 40, 90, 150, 210, 300];
  function motion(): Block {
    switch (below(12)) {
      case 0: return ['motion_movesteps', { STEPS: small() }];
      case 1: return [one(['motion_turnright', 'motion_turnleft']), { DEGREES: small() }];
      case 2: return ['motion_goto', { TO: one([...names, '_random_', '_mouse_']) }];
      case 3: return ['motion_gotoxy', { X: one(PLACES), Y: one(PLACES) }];
      case 4: return ['motion_pointindirection', { DIRECTION: one<Value>([0, 90, -90, 180, 45, 135.5, 1000, number(1)]) }];
      case 5: return ['motion_pointtowards', { TOWARDS: one([...names, '_mouse_']) }];
      case 6: return ['motion_changexby', { DX: small() }];
      case 7: return ['motion_changeyby', { DY: small() }];
      case 8: return often(50) ? ['motion_setx', { X: number(1) }] : ['motion_sety', { Y: number(1) }];
      case 9: case 10: return ['motion_ifonedgebounce'];
      default: return ['motion_setrotationstyle', { $STYLE: one(['left-right', "don't rotate", 'all around']) }];
    }
  }
  function looks(): Block {
    switch (below(13)) {
      case 0: return ['looks_say', { MESSAGE: any() }];
      case 1: return ['looks_think', { MESSAGE: any() }];
      case 2: return ['looks_switchcostumeto', { COSTUME: often(60) ? one<Value>(['cross', 'corner', 'tile', '3', 'next costume', 'previous costume', 'none']) : any(1) }];
      case 3: return ['looks_nextcostume'];
      case 4: return ['looks_switchbackdropto', { BACKDROP: one(['sky', 'night', 'next backdrop', 'previous backdrop', 'random backdrop']) }];
      case 5: return ['looks_setsizeto', { SIZE: one<Value>([100, 50, 20, 150, 0, 1000, number(1)]) }];
      case 6: return ['looks_changesizeby', { CHANGE: small() }];
      case 7: return ['looks_changeeffectby', { $EFFECT: one(['COLOR', 'GHOST', 'BRIGHTNESS', 'PIXELATE', 'MOSAIC', 'FISHEYE', 'WHIRL']), CHANGE: small() }];
      case 8: return ['looks_seteffectto', { $EFFECT: one(['COLOR', 'GHOST', 'BRIGHTNESS']), VALUE: number(1) }];
      case 9: return ['looks_cleargraphiceffects'];
      case 10: return [often(75) ? 'looks_show' : 'looks_hide'];
      case 11: return ['looks_gotofrontback', { $FRONT_BACK: one(['front', 'back']) }];
      default: return ['looks_goforwardbackwardlayers', { $FORWARD_BACKWARD: one(['forward', 'backward']), NUM: small() }];
    }
  }
  function data(): Block {
    switch (below(9)) {
      case 0: case 1: return ['data_setvariableto', { $VARIABLE: one(variables), VALUE: any() }];
      case 2: return ['data_changevariableby', { $VARIABLE: one(variables), VALUE: number() }];
      case 3: case 4: return ['data_addtolist', { $LIST: one(lists), ITEM: any() }];
      case 5: return ['data_deleteoflist', { $LIST: one(lists), INDEX: index(1) }];
      case 6: return ['data_insertatlist', { $LIST: one(lists), INDEX: index(1), ITEM: any() }];
      case 7: return ['data_replaceitemoflist', { $LIST: one(lists), INDEX: index(1), ITEM: any() }];
      default: return often(20) ? ['data_deletealloflist', { $LIST: one(lists) }] : [one(['sound_setvolumeto', 'sound_changevolumeby']), { VOLUME: number(1) }];
    }
  }
  const PEN: (() => Block)[] = [
    () => ['pen_penDown'], () => ['pen_penUp'], () => ['pen_stamp'], () => ['pen_setPenColorToColor', { COLOR: one<Value>(['#ff0000', '#00a0ff', '#102030']) }],
    () => ['pen_changePenColorParamBy', { COLOR_PARAM: one(['color', 'saturation', 'brightness', 'transparency']), VALUE: small() }],
    () => ['pen_setPenSizeTo', { SIZE: small() }], () => ['pen_changePenSizeBy', { SIZE: small() }],
  ];
  // What can be done in a script. `calls` are the blocks that the project makes and that may be used there: a block uses only those after
  // it, so that every script comes to an end.
  function steps(n: number, deep: number, can: { calls: string[]; sends: string[]; clones: boolean; waits: boolean }): Block[] {
    const all: Block[] = [];
    for (let i = 0; i < n; i++) {
      const k = below(100);
      const inner = (m = 3) => steps(1 + below(m), deep + 1, { ...can, clones: false });
      if (k < 28) all.push(motion());
      else if (k < 46) all.push(looks());
      else if (k < 66) all.push(data());
      else if (k < 71) all.push(one(PEN)());
      else if (k < 77 && deep < 3) all.push(['control_repeat', { TIMES: one<Value>([2, 3, 5, 1.5, '2']), SUBSTACK: inner() }]);
      else if (k < 83 && deep < 3) all.push(often(50) ? ['control_if', { CONDITION: truth(), SUBSTACK: inner() }] : ['control_if_else', { CONDITION: truth(), SUBSTACK: inner(), SUBSTACK2: inner() }]);
      else if (k < 85 && deep < 2) all.push(['control_for_each', { $VARIABLE: 'w', VALUE: one([2, 3, 4]), SUBSTACK: inner(2) }]);
      else if (k < 87 && can.sends.length) all.push([can.waits && often(50) ? 'event_broadcastandwait' : 'event_broadcast', { BROADCAST_INPUT: one(can.sends) }]);
      else if (k < 89 && can.clones) all.push(['control_create_clone_of', { CLONE_OPTION: one([...names, '_myself_']) }]);
      else if (k < 92 && can.waits) all.push(['control_wait', { DURATION: one([0, 0.05, 0.12, 0.21]) }]);
      else if (k < 97 && can.calls.length) {
        const name = one(can.calls);
        all.push(['procedures_call', { name, 0: any(), 1: any(), warp: name.startsWith('fast') } as Record<string, Value>]);
      } else if (k < 98 && deep > 0) all.push(['control_stop', { $STOP_OPTION: one(['this script', 'other scripts in sprite']) }]);
      else all.push(motion());
    }
    return all;
  }

  const sprites: Sprite[] = [];
  for (let i = 0; i < sprites_n; i++) {
    const procs = ['do a %s b %s', 'fast c %s d %s', 'go e %s f %s'];
    const scripts: Script[] = [];
    const can = { calls: procs, sends: ['m1', 'm2'], clones: true, waits: true };
    scripts.push([['event_whenflagclicked'], ...steps(8, 0, can), ['control_repeat', { TIMES: 6, SUBSTACK: [...steps(3, 1, { ...can, clones: false }), ['control_wait', { DURATION: 0 }]] }], ...steps(3, 0, can)]);
    if (often(60)) scripts.push([['event_whenflagclicked'], ...steps(5, 0, can)]);
    scripts.push([['event_whenbroadcastreceived', { $BROADCAST_OPTION: 'm1' }], ...steps(4, 1, { ...can, sends: ['m2'], clones: false })]);
    scripts.push([['event_whenbroadcastreceived', { $BROADCAST_OPTION: 'm2' }], ...steps(3, 1, { ...can, sends: [], clones: false })]);
    scripts.push([['control_start_as_clone'], ...steps(4, 1, { ...can, sends: [], clones: false }), ...(often(50) ? [['control_wait', { DURATION: 0.21 }], ['control_delete_this_clone']] as Block[] : [])]);
    scripts.push([['event_whenkeypressed', { $KEY_OPTION: one(['space', 'a', 'any', 'left arrow']) }], ...steps(3, 1, { ...can, sends: [], clones: false })]);
    scripts.push([['event_whenthisspriteclicked'], ...steps(3, 1, { ...can, sends: [], clones: false })]);
    procs.forEach((name, k) => {
      const w = name.split(' ');
      locals = [w[1], w[3]];
      scripts.push([['procedures_definition', { name, warp: name.startsWith('fast') }], ...steps(4, 1, { calls: procs.slice(k + 1), sends: [], clones: false, waits: k === 0 })]);
      locals = [];
    });
    sprites.push({
      name: names[i], x: below(300) - 150, y: below(200) - 100, size: one([100, 60, 140]), direction: one([90, 0, -45, 150]), turns: one(['all around', 'all around', 'left-right', "don't rotate"] as const),
      draggable: often(25), costumes: COSTUMES, variables: { mine: one(NUMBERS) as number | string }, lists: { own: [1, 'two', 'Apple'] }, scripts,
    });
  }
  const stage: Sprite = {
    name: 'Stage', costumes: BACKDROPS, variables: { v: 0, w: '' }, lists: { l: ['a', 'B', 3, '4', 'true'] },
    scripts: [
      [['event_whenbackdropswitchesto', { $BACKDROP: 'night' }], ['data_changevariableby', { $VARIABLE: 'v', VALUE: 1 }]],
      [['event_whenstageclicked'], ['data_addtolist', { $LIST: 'l', ITEM: 'clicked' }]],
    ],
  };
  const seen = (item: Value): Block => ['data_addtolist', { $LIST: 'seen', ITEM: item }];
  if (kind === 'values') sprites[0].scripts = [[['event_whenflagclicked'], ...Array.from({ length: 80 }, () => seen(any()))]];
  if (kind === 'steps') {
    const look = [['motion_xposition'], ['motion_yposition'], ['motion_direction'], ['looks_size'], ['looks_costumenumbername', { $NUMBER_NAME: 'number' }], ['sound_volume'], ['data_variable', { $VARIABLE: 'v' }], ['data_variable', { $VARIABLE: 'mine' }], ['data_listcontents', { $LIST: 'own' }], ['data_variable', { $VARIABLE: 'w' }], ['data_listcontents', { $LIST: 'l' }]] as Block[];
    const all = look.reduce<Value>((so_far, b) => ['operator_join', { STRING1: so_far, STRING2: ['operator_join', { STRING1: ' ', STRING2: b }] }], '');
    sprites[0].scripts = [[['event_whenflagclicked'], ...Array.from({ length: 60 }, () => [steps(1, 3, { calls: [], sends: [], clones: false, waits: false })[0], seen(all)]).flat()]];
  }
  // Before the mouse has moved, Scratch's own program has no place for it.
  const first: Deed = { frame: 0, mouse: [240, 180, false] };
  if (kind !== 'all') {
    sprites[0].lists!.seen = [];
    for (const s of sprites.slice(1)) s.scripts = [];
    stage.scripts = [];
    return { bytes: project([stage, ...sprites]), deeds: [first], sprites };
  }
  const deeds: Deed[] = [first];
  const keys = [' ', 'a', 'ArrowLeft', '1', 'Enter'];
  for (let frame = 3; frame < 40; frame += 1 + below(4)) {
    if (often(65)) {
      const at: [number, number] = [1 + below(478), 1 + below(358)];
      deeds.push({ frame, mouse: [...at, false] }, ...(often(60) ? [{ frame, mouse: [...at, true] } as Deed, { frame: frame + below(3), mouse: [...at, false] } as Deed] : []));
    } else {
      const key = one(keys);
      deeds.push({ frame, key: [key, true] }, { frame: frame + 1 + below(3), key: [key, false] });
    }
  }
  return { bytes: project([stage, ...sprites]), deeds: deeds.map((d, i) => ({ d, i })).sort((a, b) => a.d.frame - b.d.frame || a.i - b.i).map(({ d }) => d), sprites };
}
