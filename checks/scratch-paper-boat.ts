// Paper Boat, a small game for Scratch's player made here (scratch-projects.ts): a paper boat goes down a river at night, gathers the
// lanterns that float there and keeps away from the rocks. It uses what Scratch games use: drawn costumes with gradients and letters,
// clones, messages, blocks of its own, the pen, effects, variables that are shown, sounds, the mouse and the keyboard.

import { project, wav, type Block, type Costume, type Monitor, type Sprite, type Value } from './scratch-projects.ts';

// ----- words for blocks ------------------------------------------------------------------------------------------------------------

const the = (name: string): Block => ['data_variable', { $VARIABLE: name }];
const set = (name: string, VALUE: Value): Block => ['data_setvariableto', { $VARIABLE: name, VALUE }];
const more = (name: string, VALUE: Value): Block => ['data_changevariableby', { $VARIABLE: name, VALUE }];
const op = (a: Value, sign: '+' | '-' | '*' | '/' | '<' | '>' | '=', b: Value): Block => {
  const kind = { '+': 'add', '-': 'subtract', '*': 'multiply', '/': 'divide', '<': 'lt', '>': 'gt', '=': 'equals' }[sign];
  return '<>='.includes(sign) ? [`operator_${kind}`, { OPERAND1: a, OPERAND2: b }] : [`operator_${kind}`, { NUM1: a, NUM2: b }];
};
const and = (a: Block, b: Block): Block => ['operator_and', { OPERAND1: a, OPERAND2: b }];
const chance = (from: Value, to: Value): Block => ['operator_random', { FROM: from, TO: to }];
const sine = (NUM: Value): Block => ['operator_mathop', { $OPERATOR: 'sin', NUM }];
const both = (STRING1: Value, STRING2: Value): Block => ['operator_join', { STRING1, STRING2 }];
const when = (CONDITION: Block, SUBSTACK: Block[], otherwise?: Block[]): Block =>
  (otherwise ? ['control_if_else', { CONDITION, SUBSTACK, SUBSTACK2: otherwise }] : ['control_if', { CONDITION, SUBSTACK }]);
const until = (CONDITION: Block, ...SUBSTACK: Block[]): Block => ['control_repeat_until', { CONDITION, SUBSTACK }];
const times = (TIMES: Value, ...SUBSTACK: Block[]): Block => ['control_repeat', { TIMES, SUBSTACK }];
const always = (...SUBSTACK: Block[]): Block => ['control_forever', { SUBSTACK }];
const wait = (DURATION: Value): Block => ['control_wait', { DURATION }];
const goTo = (X: Value, Y: Value): Block => ['motion_gotoxy', { X, Y }];
const send = (BROADCAST_INPUT: string): Block => ['event_broadcast', { BROADCAST_INPUT }];
const effect = (name: string, VALUE: Value): Block => ['looks_seteffectto', { $EFFECT: name, VALUE }];
const fade = (CHANGE: Value): Block => ['looks_changeeffectby', { $EFFECT: 'GHOST', CHANGE }];
const play = (SOUND_MENU: string): Block => ['sound_play', { SOUND_MENU }];
const touches = (TOUCHINGOBJECTMENU: string): Block => ['sensing_touchingobject', { TOUCHINGOBJECTMENU }];
const key = (KEY_OPTION: string): Block => ['sensing_keypressed', { KEY_OPTION }];
const [x, y, show, hide, gone]: Block[] = [['motion_xposition'], ['motion_yposition'], ['looks_show'], ['looks_hide'], ['control_delete_this_clone']];
const cloneItself: Block = ['control_create_clone_of', { CLONE_OPTION: '_myself_' }];
const flag: Block = ['event_whenflagclicked'];
const cloned: Block = ['control_start_as_clone'];
const told = (BROADCAST_OPTION: string): Block => ['event_whenbroadcastreceived', { $BROADCAST_OPTION: BROADCAST_OPTION }];

// ----- pictures ---------------------------------------------------------------------------------------------------------------------

const drawn = (name: string, w: number, h: number, inside: string): Costume =>
  ({ name, x: w / 2, y: h / 2, svg: `<svg version="1.1" xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${inside}</svg>` });
const shades = (id: string, round: boolean, ...at: [place: number, colour: string, opacity?: number][]): string => {
  const kind = round ? 'radialGradient' : 'linearGradient';
  return `<${kind} id="${id}"${round ? ' cx="0.5" cy="0.5" r="0.5"' : ' x1="0" y1="0" x2="0" y2="1"'}>${at.map(([o, c, a = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join('')}</${kind}>`;
};
const bank = (side: 1 | -1): string => {
  const edge = Array.from({ length: 19 }, (_, i) => `${240 + side * (190 + 9 * Math.sin(i * 1.3) + 5 * Math.sin(i * 2.9))},${i * 20}`);
  const out = side === 1 ? 480 : 0;
  return `<polygon points="${out},0 ${edge.join(' ')} ${out},360" fill="#0d2a26"/>`;
};
const RIVER = drawn('river', 480, 360, `<defs>${shades('w', false, [0, '#12305a'], [0.55, '#1c4a72'], [1, '#2a6585'])}${shades('m', true, [0, '#fff3c4', 0.5], [1, '#fff3c4', 0])}</defs>
<rect width="480" height="360" fill="url(#w)"/><ellipse cx="300" cy="70" rx="90" ry="34" fill="url(#m)"/><ellipse cx="300" cy="66" rx="30" ry="9" fill="#fff3c4" fill-opacity="0.55"/>${bank(-1)}${bank(1)}`);
const BOAT = drawn('boat', 70, 60, `<path d="M35 4L52 40H18Z" fill="#ffffff"/><path d="M35 4L52 40H35Z" fill="#d5dceb"/>
<path d="M4 30L18 40H52L66 30L52 55H18Z" fill="#f4f6fb"/><path d="M4 30L35 40L18 55Z" fill="#dfe5f1"/><path d="M66 30L35 40L52 55Z" fill="#c4cde0"/>`);
const rock = (name: string, corners: [number, number][]): Costume => {
  const points = (by: number, dx: number, dy: number) => corners.map(([px, py]) => `${32 + px * by + dx},${28 + py * by + dy}`).join(' ');
  return drawn(name, 64, 56, `<polygon points="${points(1, 0, 0)}" fill="#39434f"/><polygon points="${points(0.72, -3, -4)}" fill="#566372"/><polygon points="${points(0.36, -8, -9)}" fill="#7c8b9b"/>`);
};
const ROCKS = [
  rock('round', [[-28, 4], [-22, -16], [-4, -24], [16, -20], [28, -4], [24, 16], [4, 24], [-18, 20]]),
  rock('sharp', [[-24, 14], [-18, -10], [-6, -26], [8, -12], [22, -8], [28, 12], [10, 22], [-12, 24]]),
  rock('flat', [[-30, 8], [-24, -6], [-6, -14], [18, -12], [30, 0], [26, 12], [6, 18], [-20, 16]]),
];
const LANTERN = drawn('lantern', 80, 80, `<defs>${shades('g', true, [0, '#ffd27a', 0.75], [0.5, '#ffb347', 0.3], [1, '#ff9d2e', 0])}${shades('p', false, [0, '#ffe9a8'], [1, '#ff9a3c'])}</defs>
<circle cx="40" cy="40" r="40" fill="url(#g)"/><path d="M28 28Q40 22 52 28L55 52Q40 59 25 52Z" fill="url(#p)"/><path d="M34 26L33 55M40 25V56M46 26L47 55" stroke="#d9772b" stroke-width="1.2" fill="none"/>
<path d="M18 54Q40 66 62 54L56 62Q40 69 24 62Z" fill="#7a4526"/>`);
const RIPPLE = drawn('ripple', 60, 12, '<path d="M2 8Q16 1 30 6T58 5" stroke="#a9d4ea" stroke-width="2.5" stroke-linecap="round" fill="none"/>');
const REEDS = drawn('reeds', 60, 80, `<g stroke="#1f5a45" stroke-width="3" stroke-linecap="round" fill="none"><path d="M14 78Q12 40 6 22"/><path d="M26 78Q27 38 24 8"/><path d="M38 78Q42 42 50 20"/></g>
<rect x="20" y="4" width="7" height="22" rx="3.5" fill="#6b4a2b"/><rect x="46" y="14" width="7" height="20" rx="3.5" transform="rotate(16 49 24)" fill="#6b4a2b"/>`);
const letters = (font: string, size: number, row: number, words: string, colour = '#ffffff'): string =>
  `<text x="170" y="${row}" text-anchor="middle" font-family="${font}" font-size="${size}" fill="${colour}">${words}</text>`;
const panel = (name: string, title: string, ...rows: string[]): Costume => drawn(name, 340, 190, `<rect x="2" y="2" width="336" height="186" rx="16" fill="#0a1c33" fill-opacity="0.85" stroke="#ffd27a" stroke-width="2"/>
${letters('Curly', 38, 50, title, '#ffd27a')}${rows.map((r, i) => letters('Handwriting', 18, 86 + i * 24, r)).join('')}${letters('Handwriting', 20, 170, 'Click here to sail', '#ffe9a8')}`);

// ----- sounds ------------------------------------------------------------------------------------------------------------------------

const RATE = 11025;
const samples = (seconds: number, of: (t: number, part: number) => number): Float64Array => {
  const n = Math.round(seconds * RATE);
  return Float64Array.from({ length: n }, (_, i) => of(i / RATE, i / n));
};
const wave = (hz: number, t: number): number => Math.sin(2 * Math.PI * hz * t);
const NOTE = 0.3;                                      // seconds
// Halves of a tone above the lowest note, or a rest.
const TUNE = [0, 7, 12, 14, 16, -1, 14, 12, 9, -1, 12, 7, 4, -1, 7, -1, 5, 9, 12, 16, 14, -1, 12, 9, 7, -1, 2, 4, 7, -1, -1, -1];
const tune = (): Float64Array => {
  const out = new Float64Array(Math.round(TUNE.length * NOTE * RATE));
  TUNE.forEach((half, k) => {
    if (half < 0) return;
    const hz = 220 * 2 ** (half / 12);
    for (let i = 0; i < RATE * 1.5; i++) {
      const t = i / RATE;
      out[(Math.round(k * NOTE * RATE) + i) % out.length] += (wave(hz, t) * Math.exp(-3 * t) + 0.3 * wave(hz * 3, t) * Math.exp(-9 * t)) * Math.min(1, t * 200) * 0.16;
    }
  });
  return out;
};

// ----- the river ----------------------------------------------------------------------------------------------------------------------

// Scratch leaves a part of every sprite on the stage, so nothing goes far beyond its edges.
const [TOP, BOTTOM] = [215, 170];
const down: Block = ['motion_changeyby', { DY: op(0, '-', the('speed')) }];
const sailing = op(the('sailing'), '=', 1);
// Clones of a sprite that go down the river, made while the boat sails or, with `also`, always.
const drifting = (gap: Value, from: Block[], each: Block[], also = false): Block[][] => [
  [flag, hide, ...(also ? [always(wait(gap), cloneItself)] : [])],
  ...(also ? [] : [[told('sail'), until(op(the('sailing'), '=', 0), wait(gap), when(sailing, [cloneItself]))], [told('sail'), gone]] as Block[][]),
  [cloned, ...from, show, until(op(y, '<', -BOTTOM), down, ...each), times(6, down, fade(16)), gone],
];

const stage: Sprite = {
  name: 'Stage', costumes: [RIVER], sounds: [{ name: 'tune', wav: wav(tune(), RATE) }],
  variables: { Lanterns: 0, Boats: 3, Most: 0, speed: 1.5, sailing: 0, aim: 0 }, lists: { wake: [] },
  scripts: [
    [flag, set('Lanterns', 0), set('Boats', 3), set('Most', 0), set('speed', 1.5), set('sailing', 0)],
    [flag, ['sound_setvolumeto', { VOLUME: 60 }], always(['sound_playuntildone', { SOUND_MENU: 'tune' }])],
    [told('sail'), set('Lanterns', 0), set('Boats', 3), set('speed', 3.5)],
    [told('struck'), more('Boats', -1), when(op(the('Boats'), '<', 1), [
      set('sailing', 0), set('speed', 1.5), when(op(the('Lanterns'), '>', the('Most')), [set('Most', the('Lanterns'))]), send('over'),
    ])],
  ],
};
const ripples: Sprite = {
  name: 'Ripples', costumes: [RIPPLE], visible: false,
  scripts: drifting(op(0.9, '/', the('speed')), [goTo(chance(-165, 165), TOP), effect('GHOST', chance(45, 85)), ['looks_setsizeto', { SIZE: chance(50, 120) }]], [], true),
};
const reeds: Sprite = {
  name: 'Reeds', costumes: [REEDS], visible: false,
  scripts: drifting(op(2.2, '/', the('speed')), [goTo(op(op(op(chance(0, 1), '*', 2), '-', 1), '*', chance(196, 232)), TOP), ['looks_setsizeto', { SIZE: chance(70, 110) }]], [], true),
};
const rocks: Sprite = {
  name: 'Rock', costumes: ROCKS, visible: false,
  scripts: drifting(op(chance(2.4, 4.2), '/', the('speed')), [['looks_switchcostumeto', { COSTUME: chance(1, 3) }], ['looks_setsizeto', { SIZE: chance(75, 120) }], goTo(chance(-150, 150), TOP)], []),
};
const lanterns: Sprite = {
  name: 'Lantern', costumes: [LANTERN], visible: false, variables: { middle: 0, turn: 0 },
  sounds: [{ name: 'chime', wav: wav(samples(0.6, (t, part) => (wave(t < 0.08 ? 880 : 1319, t) + 0.3 * wave(t < 0.08 ? 1760 : 2637, t)) * (1 - part) ** 2 * 0.35), RATE) }],
  scripts: drifting(op(chance(3.5, 6.5), '/', the('speed')), [
    set('middle', chance(-130, 130)), set('turn', chance(0, 360)), goTo(the('middle'), TOP), effect('COLOR', chance(-12, 14)), ['looks_setsizeto', { SIZE: 70 }],
  ], [
    more('turn', 4),
    ['motion_setx', { X: op(the('middle'), '+', op(sine(the('turn')), '*', 16)) }],
    when(and(sailing, touches('Boat')), [
      more('Lanterns', 1), more('speed', 0.08), play('chime'),
      times(12, ['motion_changeyby', { DY: 9 }], ['looks_changesizeby', { CHANGE: 5 }], fade(8)),
      gone,
    ]),
  ]),
};
const WAKE = 14;                                       // how many places of the boat are kept
const at = (INDEX: Value): Block => ['data_itemoflist', { $LIST: 'wake', INDEX }];
const boat: Sprite = {
  name: 'Boat', costumes: [BOAT], y: -115, variables: { seen: 0, bob: 0, i: 0 },
  sounds: [{ name: 'knock', wav: wav(samples(0.3, (t, part) => (wave(150 - 260 * t, t) + 0.5 * wave(83, t)) * (1 - part) ** 2 * 0.6), RATE) }],
  scripts: [
    [flag, goTo(0, -115), ['motion_pointindirection', { DIRECTION: 90 }], ['looks_cleargraphiceffects'], ['looks_gotofrontback', { $FRONT_BACK: 'front' }],
      ['data_deletealloflist', { $LIST: 'wake' }], times(WAKE, ['data_addtolist', { $LIST: 'wake', ITEM: 0 }]), set('aim', 0), set('seen', ['sensing_mousex']),
      always(
        when(['operator_not', { OPERAND: op(the('seen'), '=', ['sensing_mousex']) }], [set('seen', ['sensing_mousex']), set('aim', the('seen'))]),
        when(key('left arrow'), [set('aim', op(x, '-', 40))]),
        when(key('right arrow'), [set('aim', op(x, '+', 40))]),
        when(op(the('aim'), '>', 155), [set('aim', 155)]),
        when(op(the('aim'), '<', -155), [set('aim', -155)]),
        more('bob', 5),
        ['motion_pointindirection', { DIRECTION: op(op(90, '+', op(op(the('aim'), '-', x), '*', 0.18)), '+', op(sine(the('bob')), '*', 3)) }],
        goTo(op(x, '+', op(op(the('aim'), '-', x), '*', 0.18)), op(-115, '+', op(sine(op(the('bob'), '*', 1.3)), '*', 2))),
        ['procedures_call', { name: 'draw the wake', warp: true }],
      )],
    [['procedures_definition', { name: 'draw the wake', warp: true }],
      ['data_deleteoflist', { $LIST: 'wake', INDEX: 'last' }], ['data_insertatlist', { $LIST: 'wake', INDEX: 1, ITEM: x }],
      ['pen_clear'], ['pen_setPenColorToColor', { COLOR: '#bfe3f2' }],
      ...[-1, 1].flatMap((side): Block[] => [
        set('i', 1), ['pen_penUp'],
        times(WAKE, ['procedures_call', { name: 'to %s down %s', 0: op(at(the('i')), '+', op(op(the('i'), '+', 6), '*', side * 1.6)), 1: op(-132, '-', op(op(the('i'), '-', 1), '*', 3.4)), warp: true }], more('i', 1)),
      ]),
      ['pen_penUp'], goTo(at(1), op(-115, '+', op(sine(op(the('bob'), '*', 1.3)), '*', 2)))],
    [['procedures_definition', { name: 'to %s down %s', warp: true }],
      ['pen_setPenColorParamTo', { COLOR_PARAM: 'transparency', VALUE: op(40, '+', op(the('i'), '*', 4)) }], ['pen_setPenSizeTo', { SIZE: op(4, '-', op(the('i'), '*', 0.2)) }],
      goTo(['argument_reporter_string_number', { $VALUE: 'to' }], ['argument_reporter_string_number', { $VALUE: 'down' }]), ['pen_penDown']],
    [told('sail'), ['looks_say', { MESSAGE: '' }], until(op(the('sailing'), '=', 0), when(touches('Rock'), [
      play('knock'), send('struck'), times(8, effect('GHOST', 70), wait(0.08), effect('GHOST', 0), wait(0.08)),
    ]))],
    [told('over'), ['looks_sayforsecs', { MESSAGE: both(the('Lanterns'), ' lanterns gathered'), SECS: 5 }]],
  ],
};
const sign: Sprite = {
  name: 'Sign', y: 60,
  costumes: [
    panel('begin', 'Paper Boat', 'Steer with the mouse or the arrow keys.', 'Gather the lanterns and keep off the rocks.'),
    panel('over', 'The boat is soaked', 'Three knocks are too many for paper.', 'Fold another one?'),
  ],
  scripts: [
    [flag, ['looks_switchcostumeto', { COSTUME: 'begin' }], effect('GHOST', 0), ['looks_gotofrontback', { $FRONT_BACK: 'front' }], show],
    [['event_whenthisspriteclicked'], when(op(the('sailing'), '=', 0), [set('sailing', 1), send('sail')])],
    [told('sail'), times(8, fade(12)), hide],
    [told('over'), wait(0.6), ['looks_switchcostumeto', { COSTUME: 'over' }], ['looks_gotofrontback', { $FRONT_BACK: 'front' }], show, times(8, fade(-12)), effect('GHOST', 0)],
  ],
};

const shown = (name: string, left: number): Monitor => ({
  id: `0v${name}`, mode: 'default', opcode: 'data_variable', params: { VARIABLE: name }, spriteName: null, value: 0, width: 0, height: 0, x: left, y: 5, visible: true, sliderMin: 0, sliderMax: 100, isDiscrete: true,
});

export const paperBoat = (): Uint8Array =>
  project([stage, ripples, reeds, rocks, lanterns, boat, sign], { monitors: [shown('Lanterns', 5), shown('Boats', 126), shown('Most', 380)] });
