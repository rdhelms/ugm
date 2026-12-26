// Bubbles, a small game for the Flash Player made here (checks/flash-movies.ts): click the bubbles before they float away.
// It uses what Flash games use: outlines with gradients, clips that a script attaches, moves and removes, a timeline that
// changes sizes and opacity, buttons, sounds, text fields, and a number that is kept.

import {
  actions, box, call, chance, circle, clip, field, fn, font, frame, local, make, move, movie, names, not, op, place, polygon, run, set, setMember, shape, sound, stop,
  the, when, type Bytes, type Code, type Colour, type Fill, type Outline,
} from './flash-movies.ts';

const [WIDTH, HEIGHT, RATE] = [480, 360, 30];
const SECONDS = 40;
const WHITE: Colour = [255, 255, 255, 255];
const [WATER, RAYS, SAND, SKIN, SHINE, STAR, SPIKES, SEA, PANEL_BACK, PANEL_TEXT, SCORE, TIME, POP, CHIME, THUD, PANEL, PLAIN, GOLD, URCHIN, LETTERS] = Array.from({ length: 20 }, (_, i) => i + 1);

const down = (from: number, to: number, ...at: [number, Colour][]): Fill => ({ round: false, at, x: WIDTH / 2, y: (from + to) / 2, size: (to - from) / 2 });
const star = (points: number, outer: number, inner: number): [number, number][] =>
  Array.from({ length: points * 2 }, (_, i) => [Math.sin((i * Math.PI) / points) * (i % 2 ? inner : outer), -Math.cos((i * Math.PI) / points) * (i % 2 ? inner : outer)]);
const ray = (x: number, wide: number): Outline => polygon(down(0, 260, [0, [255, 255, 255, 60]], [1, [255, 255, 255, 0]]), [x, 0], [x + wide, 0], [x + wide * 2 - 90, 260], [x - 120, 260]);
const ground = (): [number, number][] => Array.from({ length: 25 }, (_, i) => [i * 20, 326 + Math.sin(i * 0.9) * 7]);

const samples = (seconds: number, of: (t: number, part: number) => number): number[] => {
  const n = Math.round(seconds * 22050);
  return Array.from({ length: n }, (_, i) => of(i / 22050, i / n));
};
const wave = (hz: number, t: number): number => Math.sin(2 * Math.PI * hz * t);

// A bubble that holds something: it waits in its first frame, and bursts in the others.
const FRAMES = 7;
const bubble = (id: number, inside: number | null): Bytes => clip(id,
  place(1, SKIN), ...(inside === null ? [] : [place(2, inside)]), place(3, SHINE, { x: -9, y: -11 }), actions(stop), frame,
  ...Array.from({ length: FRAMES }, (_, i) => {
    const part = (i + 1) / FRAMES;
    const fade = [1, 1, 1, 1 - part];
    return [move(1, { scale: 1 + part * 0.7 }, fade), ...(inside === null ? [] : [move(2, { y: -30 * part, scale: 1 + part * 0.3 }, fade)]), move(3, { x: -9 - 14 * part, y: -11 - 16 * part }, fade), frame];
  }).flat(),
  actions(run('this.removeMovieClip')), frame);

const say = (name: string, of: Code): Code => set(`${name}.text`, of);
const both = (a: string, b: Code | string): Code => op(a, '+', b);

const begin: Code[] = [
  set('score', 0),
  set('time', SECONDS * RATE),
  set('panel._visible', false),
  set('playing', true),
];
const end: Code[] = [
  set('playing', false),
  when(op(the('score'), '>', the('kept.data.best')), [set('kept.data.best', the('score')), run('kept.flush')]),
  set('panel._visible', true),
  say('panel.words', both('Time is up.\n\nPoints: ', op(the('score'), '+', both('\nThe most so far: ', op(the('kept.data.best'), '+', '\n\nClick here to play again.'))))),
];
// What a bubble does in each frame, and when it is clicked.
const rise = fn([],
  set('this.age', op(the('this.age'), '+', 1)),
  set('this._y', op(the('this._y'), '-', the('this.speed'))),
  set('this._x', op(the('this.from'), '+', op(call('Math.sin', op(the('this.age'), '/', 14)), '*', the('this.sway')))),
  when(op(the('this._y'), '<', -40), [run('this.removeMovieClip')]),
);
const burst = fn([],
  when(the('_root.playing'), [
    run('_root.clicked', the('this')),
    set('this.onPress', null),
    set('this.enabled', false),
    run('this.gotoAndPlay', 2),
  ]),
);
const clicked = fn(['which'],
  when(op(the('which.kind'), '==', 'urchin'), [
    set('_root.time', op(the('_root.time'), '-', 5 * RATE)),
    run('_root.thud.start'),
  ], [when(op(the('which.kind'), '==', 'gold'), [
    set('_root.score', op(the('_root.score'), '+', 5)),
    set('_root.time', op(the('_root.time'), '+', 2 * RATE)),
    run('_root.chime.start'),
  ], [
    set('_root.score', op(the('_root.score'), '+', 1)),
    run('_root.pop.start'),
  ])]),
);
const appear = fn([],
  local('n', chance(10)),
  local('kind', 'plain'),
  when(op(the('n'), '==', 0), [set('kind', 'gold')]),
  when(op(the('n'), '>', 7), [set('kind', 'urchin')]),
  set('_root.made', op(the('_root.made'), '+', 1)),
  local('b', call('_root.sea.attachMovie', the('kind'), op('b', '+', the('_root.made')), the('_root.made'))),
  set('b.kind', the('kind')),
  set('b.age', chance(60)),
  set('b.from', op(40, '+', chance(WIDTH - 80))),
  set('b.sway', op(4, '+', chance(18))),
  set('b.speed', op(1.6, '+', op(chance(30), '/', 14))),
  set('b._y', HEIGHT + 30),
  set('b._xscale', op(80, '+', chance(60))),
  set('b._yscale', the('b._xscale')),
  set('b.onEnterFrame', the('_root.rise')),
  set('b.onPress', the('_root.burst')),
);
const eachFrame = fn([],
  set('wait', op(the('wait'), '-', 1)),
  when(op(the('wait'), '<', 1), [run('appear'), set('wait', op(5, '+', chance(12)))]),
  when(the('playing'), [
    set('time', op(the('time'), '-', 1)),
    when(op(the('time'), '<', 0), [set('time', 0)]),
    say('points', both('Points: ', the('score'))),
    say('left', both('Time: ', call('Math.ceil', op(the('time'), '/', RATE)))),
    when(op(the('time'), '<', 1), end),
  ]),
);
const attach = (name: string): Code[] => [set(name, make('Sound')), run(`${name}.attachSound`, name)];

export const bubbles = (): Uint8Array => movie(WIDTH, HEIGHT, RATE, [20, 90, 130],
  shape(WATER, [box(down(0, HEIGHT, [0, [90, 200, 220, 255]], [0.5, [30, 120, 170, 255]], [1, [10, 45, 90, 255]]), 0, 0, WIDTH, HEIGHT)]),
  shape(RAYS, [ray(150, 40), ray(280, 24), ray(390, 60)]),
  shape(SAND, [polygon(down(318, HEIGHT, [0, [226, 200, 140, 255]], [1, [150, 120, 80, 255]]), ...ground(), [WIDTH, HEIGHT], [0, HEIGHT])]),
  shape(SKIN, [circle({ round: true, x: 0, y: 0, size: 24, at: [[0, [255, 255, 255, 20]], [0.75, [190, 240, 255, 70]], [0.95, [230, 250, 255, 200]], [1, [255, 255, 255, 230]]] }, 0, 0, 24)]),
  shape(SHINE, [circle([255, 255, 255, 190], 0, 0, 5, 3.5)]),
  shape(STAR, [polygon({ round: true, x: 0, y: -2, size: 15, at: [[0, [255, 250, 180, 255]], [1, [245, 170, 20, 255]]] }, ...star(5, 14, 6))]),
  shape(SPIKES, [polygon({ round: true, x: 0, y: 0, size: 17, at: [[0, [130, 60, 130, 255]], [1, [40, 10, 50, 255]]] }, ...star(14, 17, 9))]),
  clip(SEA, frame),
  shape(PANEL_BACK, [box([10, 40, 70, 190], 0, 0, 340, 190), box([255, 255, 255, 60], 0, -3, 340, 0)]),
  font(LETTERS, '_sans'),
  field(PANEL_TEXT, { at: [12, 14, 328, 180], font: LETTERS, size: 18, colour: WHITE, align: 'center',
    words: 'Bubbles\n\nClick the bubbles before they float away. A star gives five points and more time. An urchin takes time away.\n\nClick here to begin.' }),
  field(SCORE, { at: [10, 6, 200, 34], font: LETTERS, size: 18, colour: WHITE, words: '' }),
  field(TIME, { at: [280, 6, 470, 34], font: LETTERS, size: 18, colour: WHITE, align: 'right', words: '' }),
  sound(POP, samples(0.09, (t, part) => wave(500 + 9000 * t, t) * (1 - part) ** 2 * 0.5)),
  sound(CHIME, samples(0.5, (t, part) => (wave(t < 0.09 ? 988 : 1319, t) + 0.3 * wave(t < 0.09 ? 1976 : 2637, t)) * (1 - part) ** 2 * 0.3)),
  sound(THUD, samples(0.3, (t, part) => (wave(130 - 200 * t, t) + 0.4 * wave(67, t)) * (1 - part) ** 2 * 0.6)),
  clip(PANEL, place(1, PANEL_BACK), place(2, PANEL_TEXT, {}, { name: 'words' }), frame),
  bubble(PLAIN, null), bubble(GOLD, STAR), bubble(URCHIN, SPIKES),
  names({ plain: PLAIN, gold: GOLD, urchin: URCHIN, pop: POP, chime: CHIME, thud: THUD }),
  place(1, WATER), place(2, RAYS), place(3, SAND), place(4, SEA, {}, { name: 'sea' }),
  place(5, SCORE, {}, { name: 'points' }), place(6, TIME, {}, { name: 'left' }), place(7, PANEL, { x: 70, y: 85 }, { name: 'panel' }),
  actions(
    set('kept', call('SharedObject.getLocal', 'bubbles')),
    when(not(op(the('kept.data.best'), '>', 0)), [set('kept.data.best', 0)]),
    ...['pop', 'chime', 'thud'].flatMap(attach),
    set('made', 0), set('wait', 1), set('playing', false),
    set('clicked', clicked), set('rise', rise), set('burst', burst), set('appear', appear),
    setMember(the('panel'), 'onPress', fn([], ...begin)),
    set('onEnterFrame', eachFrame),
    stop,
  ),
  frame);
