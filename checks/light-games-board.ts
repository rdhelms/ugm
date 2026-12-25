// What the storage `board` of machines/light-games holds: the records that say how a game's lamps, contacts and sounder are wired
// to its chip, and what its front looks like. The description says what each of them means.

export const BOARD_SIZE = 512; // the picture's width and height
export const LAMPS = 160;      // how many colours can be those of lamps, from 0 on
export const BEEP = 62;        // a line: the tone of the beeper
export const ALWAYS = 63;      // the line that is always 1
export const KEY = 64;         // and a key: the line that is 1 while it is held
export type Box = { x: number; y: number; w: number; h: number };
export type Colour = readonly [number, number, number];

const two = (v: number): number[] => { const n = Math.round(v) & 0xffff; return [n & 255, n >> 8]; };
const place = (b: Box): number[] => [...two(b.x), ...two(b.y), ...two(b.w), ...two(b.h)];
const byte = (v: number | undefined): number => v ?? ALWAYS;

export const record = {
  end: (): number[] => [0],
  colour: (index: number, c: Colour): number[] => [1, index, ...c],
  lamp: (index: number, lines: number[], c: Colour): number[] => [2, index, byte(lines[0]), byte(lines[1]), byte(lines[2]), ...c],
  contact: (key: number, lines: number[], input: number): number[] => [3, key, byte(lines[0]), byte(lines[1]), input],
  sounder: (lines: number[], level: number): number[] => [4, byte(lines[0]), byte(lines[1]), Math.round(level * 100) & 255],
  setting: (key: number, group: number, first: boolean): number[] => [5, key, group | (first ? 128 : 0)],
  speed: (key: number, share: number): number[] => [11, key, share],
  rectangle: (index: number, b: Box): number[] => [6, index, ...place(b)],
  ellipse: (index: number, b: Box): number[] => [7, index, ...place(b)],
  rhombus: (index: number, b: Box): number[] => [10, index, ...place(b)],
  // The characters from the space to ~, of 8 x 8 dots, fill the box; turns: quarter turns to the right.
  text: (index: number, b: Box, text: string, turns = 0): number[] => {
    const [long, tall] = (turns % 2 === 0 ? [b.w, b.h] : [b.h, b.w]).map((v) => Math.max(1, Math.round(v)));
    return [8, index, turns, ...place(b), ...two(text.length * 2048 / long), ...two(2048 / tall), text.length, ...[...text].map((c) => c.charCodeAt(0))];
  },
  touch: (index: number, key: number): number[] => [9, index, key],
};
