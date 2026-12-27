// What MAME gives for a run of a check of a whole board (checks/mame-board.ts).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BOARDS } from '../checks/arcade-boards.ts';
import { closed, dataOf, filesOf, setOf, setsPath, turned, type BoardCheck, type BoardRun, type Gave, inSteps } from '../checks/mame-board.ts';
import { parseSets, type Sets } from '../web/sets.ts';
import { root } from './load.ts';
import { recordBoard } from './mame.ts';

export const setsFor = (board: BoardCheck): Sets => parseSets(JSON.parse(readFileSync(join(root, setsPath(board)), 'utf8')), setsPath(board));

export function mameGives(exe: string, board: BoardCheck, all: Sets, run: BoardRun): Gave {
  const set = setOf(all, run.set);
  const how = run.motion && BOARDS.find((b) => b.machine === board.machine)!.axes;
  const axes = how && turned(Uint8Array.from(dataOf(all, set, typeof how === 'string' ? how : how.name)), run.motion!, run.held);
  const pressed = Array.from({ length: run.frames }, (_, k) => closed(board.ports, set, run.held[k] ?? [], axes ? axes[k] : undefined));
  const got = recordBoard(exe, run.set, filesOf(all, set, run.storages), {
    frames: run.frames,
    inputs: Object.fromEntries(Object.keys(pressed[0]).map((tag) => [`:${tag}`, pressed.map((p) => p[tag])])),
    turns: axes !== undefined, memory: board.memory(set, all), rate: run.sound?.rate ?? 48000, right: run.sound?.right,
  });
  const { every = 1, at = 0, skip = 0 } = run.sound ?? {};
  return { pictures: board.lines ? [] : got.pictures, memory: got.memory, sound: run.sound ? inSteps(got.sound.filter((_, i) => i % every === at).slice(skip, skip + run.sound.samples), run.sound.steps) : null };
}
